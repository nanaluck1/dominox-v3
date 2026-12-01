// Jendela Bagikan ke WhatsApp: cukup 2 tombol — Kirim Teks & Kirim Gambar
import { api } from './api.js';
import { esc, toast } from './ui.js';
import * as T from './share-text.js';
import { renderCard, canvasToFile, renderBracket } from './share-image.js';

const DONE = ['finished', 'walkover', 'double_wo'];
const KINDS = {
  info: 'Info & link pendaftaran', klasemen: 'Klasemen grup', jadwal: 'Jadwal & hasil grup', pengingat: 'Pengingat batas waktu',
  bagan: 'Bagan babak gugur (gambar bracket)', bagan_list: 'Bagan babak gugur (daftar)', juara: 'Juara & hadiah', donasi: 'Rekap donasi & hadiah', peserta: 'Daftar peserta', drawing: 'Hasil drawing (pasangan & grup)',
};

async function loadData(tid) {
  const { tournaments } = await api('/api/admin/tournaments');
  const t = tournaments.find((x) => x.id === tid);
  if (!t) throw new Error('Turnamen tidak ditemukan.');
  const pub = ['registration', 'ongoing', 'completed'].includes(t.status) && !t.archived;
  const safe = (p) => (pub ? api(p).catch(() => null) : Promise.resolve(null));
  const [gs, ko, don, regs, ds] = await Promise.all([safe(`/api/public/tournaments/${tid}/groups`), safe(`/api/public/tournaments/${tid}/knockout`), safe(`/api/public/tournaments/${tid}/donations`),
    safe(`/api/public/tournaments/${tid}/registrants`), api(`/api/admin/tournaments/${tid}/drawing`).catch(() => null)]);
  return { t, gs: gs && gs.ready ? gs : null, ko: ko && ko.exists ? ko : null, don, regs, ds: ds && ds.pairs && ds.pairs.length ? ds : null };
}

function reminders(d) {
  const out = [];
  if (d.gs && !d.gs.complete) {
    const dl = (d.t.online || {}).group_deadline;
    if (dl) out.push({ key: 'group', label: 'Fase grup', stage: 'group', deadline: dl });
  }
  if (d.ko) d.ko.rounds.forEach((r) => { if (r.deadline && r.matches.some((m) => !DONE.includes(m.status))) out.push({ key: 'r' + r.round, label: r.name, stage: 'ko', roundName: r.name, deadline: r.deadline }); });
  return out;
}

function available(d) {
  const k = ['info'];
  if (d.regs && d.regs.main.length) k.push('peserta');
  if (d.ds) k.push('drawing');
  if (d.gs) k.push('klasemen', 'jadwal');
  if (reminders(d).length) k.push('pengingat');
  if (d.ko) k.push('bagan', 'bagan_list');
  if (d.ko && d.ko.complete) k.push('juara');
  if (d.don) k.push('donasi');
  return k;
}

function build(d, kind, opt) {
  const t = d.t; const link = `${location.origin}/#/t/${t.id}/daftar`;
  const sub = t.series_name ? `${t.series_name}${t.series_no ? ' · Seri #' + t.series_no : ''}` : 'Platform Turnamen Domino';
  const groups = d.gs ? d.gs.groups.filter((g) => !opt.group || g.name === opt.group) : [];
  switch (kind) {
    case 'info': return {
      text: T.infoText(t, link),
      card: { title: t.name, subtitle: sub, sections: [
        { type: 'heading', text: t.status === 'registration' ? 'Pendaftaran dibuka' : 'Info turnamen' },
        { type: 'list', items: [
          { label: 'Mulai', value: t.starts_at ? T.tgl(t.starts_at) : '-', valueColor: '#30262a' },
          { label: 'Patokan main', value: (t.online && t.online.play_time) || '20.00 WIB', valueColor: '#30262a' },
          ...(t.reg_quota ? [{ label: 'Kuota', value: `${t.reg_quota} pemain`, valueColor: '#30262a' }] : []),
          { label: 'Biaya daftar', value: t.fee && t.fee.on ? T.rp(t.fee.amount) : 'Gratis', bold: true },
        ] },
        { type: 'text', text: 'Daftar perorangan, pasangan diacak panitia. Siapa cepat dia dapat, sisanya jadi cadangan.', color: '#7d6f64' },
        { type: 'text', text: link, bold: true, size: 24, color: '#861b25' },
      ] },
    };
    case 'klasemen': {
      const q = new Set(((d.gs.qualification && d.gs.qualification.qualified) || []).map((x) => x.id));
      const two = d.gs.group_mode === 'two_sets';
      return {
        text: T.standingsText(t, d.gs, opt.group),
        card: { title: t.name, subtitle: `Klasemen ${opt.group || 'Fase Grup'}${d.gs.complete ? '' : ' (sementara)'}`, sections: groups.flatMap((g) => [
          { type: 'heading', text: g.name, right: `${g.matches.filter((m) => DONE.includes(m.status)).length}/${g.matches.length} laga` },
          { type: 'table', columns: two ? ['M', 'Mn', 'S', 'K', '+/-', 'Poin'] : ['M', 'Mn', 'K', '+/-', 'Poin'],
            rows: g.standings.map((r) => ({ rank: r.rank, name: r.name, sub: (r.accounts || []).join(' / '), hi: q.has(r.id),
              cells: two ? [r.played, r.won, r.drawn, r.lost, (r.diff > 0 ? '+' : '') + r.diff, r.pts] : [r.played, r.won, r.lost, (r.diff > 0 ? '+' : '') + r.diff, r.pts] })) },
          { type: 'gap', h: 10 },
        ]).concat(d.gs.complete ? [{ type: 'text', text: '✓ = lolos ke babak gugur', color: '#1f6b4a', size: 22 }] : []) },
      };
    }
    case 'jadwal': return {
      text: T.scheduleText(t, d.gs, opt.group),
      card: { title: t.name, subtitle: `Jadwal & Hasil ${opt.group || 'Fase Grup'}`, sections: groups.flatMap((g) => {
        const nm = Object.fromEntries(g.pairs.map((p) => [p.id, p.name])); let r0 = null;
        return [{ type: 'heading', text: g.name }, { type: 'matches', items: g.matches.map((m) => {
          const label = m.round !== r0 ? `Putaran ${(r0 = m.round)}` : null; const done = DONE.includes(m.status);
          return { label, a: nm[m.a] || '?', b: nm[m.b] || '?', winner: m.winner, note: m.note,
            score: done ? (m.status === 'double_wo' ? 'WO' : m.sets ? m.sets.map((s) => s.join('-')).join(' · ') : `${m.score_a}–${m.score_b}`) : null };
        }) }];
      }).concat((() => { const dl = groups[0] && groups[0].matches[0] && groups[0].matches[0].deadline; return dl ? [{ type: 'text', text: `Batas waktu fase grup: ${T.tgl(dl)}`, bold: true, size: 24 }] : []; })()) },
    };
    case 'bagan': return { text: T.bracketText(t, d.ko), canvas: () => renderBracket(t, d.ko) };
    case 'bagan_list': {
      const it = (m) => ({ a: m.a ? m.a.name : '—', b: m.b ? m.b.name : '—', winner: m.winner, note: m.note && !m.note.startsWith('Bye') ? m.note : null,
        score: m.note && m.note.startsWith('Bye') ? 'bye' : DONE.includes(m.status) ? (m.status === 'double_wo' ? 'WO' : m.score_a != null ? `${m.score_a}–${m.score_b}` : 'WO') : null });
      return {
        text: T.bracketText(t, d.ko),
        card: { title: t.name, subtitle: 'Bagan Babak Gugur', sections: d.ko.rounds.flatMap((r) => [
          { type: 'heading', text: r.name, right: r.deadline ? 'batas ' + T.tgl(r.deadline, false) : '' }, { type: 'matches', items: r.matches.map(it) },
        ]).concat(d.ko.third ? [{ type: 'heading', text: 'Perebutan Juara 3' }, { type: 'matches', items: [it(d.ko.third)] }] : []) },
      };
    }
    case 'juara': {
      const medal = ['🥇', '🥈', '🥉'];
      return {
        text: T.championsText(t, d.ko),
        card: { title: t.name, subtitle: 'Juara & Hadiah', sections: [
          { type: 'heading', text: '🏆 Para Juara' },
          { type: 'list', items: d.ko.podium.filter((p) => p.pair).map((p) => ({ label: `${medal[p.place - 1] || '🏅'}  Juara ${p.place} · ${p.pair.name}`, sub: (p.pair.accounts || []).join(' / '), value: p.prize ? T.rp(p.prize) : '', hi: p.place === 1, bold: true, big: p.place === 1 })) },
          { type: 'text', text: 'Selamat kepada para juara! Terima kasih untuk semua peserta & donatur.', color: '#7d6f64' },
        ] },
      };
    }
    case 'donasi': {
      const dn = d.don; const p = dn.prize;
      return {
        text: T.donationText(t, dn),
        card: { title: t.name, subtitle: 'Rekap Donasi Hadiah', sections: [
          { type: 'heading', text: 'Donatur terverifikasi', right: T.rp(dn.totals.confirmed) },
          { type: 'list', items: dn.confirmed.map((x, i) => ({ label: `${i + 1}. ${x.name}`, value: x.amount != null ? T.rp(x.amount) : '', valueColor: '#30262a' })) },
          ...(dn.pending.length ? [{ type: 'heading', text: 'Menunggu verifikasi', right: dn.settings.show_amounts ? T.rp(dn.totals.pending) : '' }, { type: 'list', items: dn.pending.map((x, i) => ({ label: `${i + 1}. ${x.name}`, value: x.amount != null ? T.rp(x.amount) : '', muted: true, valueColor: '#7d6f64' })) }] : []),
          { type: 'heading', text: 'Hadiah' },
          { type: 'list', items: [
            { label: 'Total donasi terverifikasi', value: T.rp(p.total), valueColor: '#30262a', bold: true },
            ...p.deductions.map((x) => ({ label: `− ${x.label}${x.mode === 'pct' ? ` (${x.value}%)` : ''}`, value: T.rp(x.amount), muted: true, valueColor: '#7d6f64' })),
            { label: 'Dana hadiah', value: T.rp(p.net), valueColor: '#30262a', bold: true },
            ...p.items.map((i) => ({ label: `🏆 ${i.label} (${i.pct}%)`, value: T.rp(i.amount), bold: true })),
            ...(p.rest ? [{ label: 'Sisa pembulatan', value: T.rp(p.rest), muted: true, valueColor: '#7d6f64' }] : []),
          ] },
        ] },
      };
    }
    case 'pengingat': {
      const r = reminders(d).find((x) => x.key === opt.reminder) || reminders(d)[0];
      const text = T.reminderText(t, r);
      return { text, card: { title: t.name, subtitle: `Pengingat ${r.label}`, sections: [
        { type: 'heading', text: `⏰ Batas waktu ${r.label}` }, { type: 'text', text: T.tgl(r.deadline), bold: true, size: 34, color: '#861b25' },
        { type: 'text', text: text.split('\n').filter((l) => l.startsWith('• ')).map((l) => l.replace(/\*/g, '')).join('\n'), size: 25 },
      ] } };
    }
    case 'peserta': {
      const li = (r, pre, i) => ({ label: `${pre}${i + 1}. ${r.nickname}`, sub: [r.account_name, r.club].filter(Boolean).join(' · '), value: '' });
      return { text: T.participantsText(t, d.regs, link), card: { title: t.name, subtitle: 'Daftar Peserta', sections: [
        { type: 'heading', text: 'Pemain utama', right: `${d.regs.main.length}${t.reg_quota ? '/' + t.reg_quota : ''}` },
        { type: 'list', items: d.regs.main.map((r, i) => li(r, '', i)) },
        ...(d.regs.reserve.length ? [{ type: 'heading', text: 'Cadangan', right: String(d.regs.reserve.length) }, { type: 'list', items: d.regs.reserve.map((r, i) => ({ ...li(r, 'C', i), muted: true })) }] : []),
      ] } };
    }
    case 'drawing': {
      const ds = d.ds; const it = (p, i) => ({ label: `${i + 1}. ${p.name}`, sub: p.players.map((x) => x.account_name + (x.club ? ` (${x.club})` : '')).join(' / ') });
      const secs = ds.groups.length
        ? ds.groups.flatMap((g) => [{ type: 'heading', text: g.name, right: `${ds.pairs.filter((p) => p.group_id === g.id).length} pasangan` }, { type: 'list', items: ds.pairs.filter((p) => p.group_id === g.id).map(it) }])
        : [{ type: 'heading', text: 'Daftar pasangan', right: `${ds.pairs.length}` }, { type: 'list', items: ds.pairs.map(it) }];
      return { text: T.drawingText(t, ds), card: { title: t.name, subtitle: 'Hasil Drawing', sections: secs } };
    }
    default: throw new Error('Jenis tidak dikenal.');
  }
}

export async function openShare(tid, { kind = null, group = null } = {}) {
  let d;
  try { d = await loadData(tid); } catch (e) { toast(e.message, 5000); return; }
  const kinds = available(d);
  const st = { kind: kind && kinds.includes(kind) ? kind : kinds[0], group, reminder: null };
  const dlg = document.createElement('dialog');
  dlg.className = 'share-dlg';
  document.body.appendChild(dlg);
  dlg.addEventListener('close', () => dlg.remove());

  const draw = async () => {
    const rem = reminders(d);
    dlg.innerHTML = `
      <div class="proof-head"><b>📲 Bagikan ke WhatsApp</b><button type="button" class="btn sm alt" data-x>Tutup</button></div>
      <div class="field"><label for="shK">Isi</label><select id="shK">${kinds.map((k) => `<option value="${k}"${k === st.kind ? ' selected' : ''}>${esc(KINDS[k])}</option>`).join('')}</select></div>
      ${['klasemen', 'jadwal'].includes(st.kind) ? `<div class="field"><label for="shG">Grup</label><select id="shG"><option value="">Semua grup</option>${d.gs.groups.map((g) => `<option${g.name === st.group ? ' selected' : ''}>${esc(g.name)}</option>`).join('')}</select></div>` : ''}
      ${st.kind === 'pengingat' ? `<div class="field"><label for="shR">Batas waktu</label><select id="shR">${rem.map((r) => `<option value="${r.key}"${r.key === st.reminder ? ' selected' : ''}>${esc(r.label)} — ${esc(T.tgl(r.deadline))}</option>`).join('')}</select></div>` : ''}
      <div class="sh-prev"><div class="sh-img muted">Menyiapkan gambar…</div><pre class="sh-text"></pre></div>
      <div class="sh-btns"><button type="button" class="btn" data-text>💬 Kirim Teks</button><button type="button" class="btn ok" data-img>🖼️ Kirim Gambar</button></div>`;
    dlg.querySelector('[data-x]').onclick = () => dlg.close();
    dlg.querySelector('#shK').onchange = (e) => { st.kind = e.target.value; draw(); };
    if (dlg.querySelector('#shG')) dlg.querySelector('#shG').onchange = (e) => { st.group = e.target.value || null; draw(); };
    if (dlg.querySelector('#shR')) dlg.querySelector('#shR').onchange = (e) => { st.reminder = e.target.value; draw(); };
    let out;
    try { out = build(d, st.kind, st); } catch (e) { dlg.querySelector('.sh-img').textContent = e.message; return; }
    dlg.querySelector('.sh-text').textContent = out.text;
    await wire(dlg, out, `DominoX-${st.kind}${st.group ? '-' + st.group.replace(/\s+/g, '') : ''}.png`);
  };
  dlg.showModal();
  draw();
}

// Tombol Kirim Teks & Kirim Gambar (dipakai semua jenis share)
async function wire(dlg, out, name) {
  dlg.querySelector('[data-text]').onclick = () => {
    window.open('https://wa.me/?text=' + encodeURIComponent(out.text), '_blank', 'noopener');
  };
  const cv = out.canvas ? await out.canvas() : await renderCard(out.card);
  const img = new Image(); img.alt = 'Pratinjau gambar'; img.src = cv.toDataURL('image/png');
  const box = dlg.querySelector('.sh-img'); box.textContent = ''; box.appendChild(img);
  dlg.querySelector('[data-img]').onclick = async () => {
    const file = await canvasToFile(cv, name);
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    toast('Gambar diunduh. Kirim lewat WhatsApp dari galeri.', 4500);
  };
}

// Klasemen Juara Umum seri
export function seriesCard(sc, top = 16) {
  const s = sc.series; const champ = new Set(sc.champions.map((c) => c.key));
  return {
    title: s.name, subtitle: `Klasemen Juara Umum${s.season_name ? ' · ' + s.season_name : ''}`,
    sections: [
      { type: 'heading', text: '🏅 Juara Umum', right: `${sc.done}${s.season_size ? '/' + s.season_size : ''} seri selesai` },
      { type: 'table', nameLabel: 'Pemain', columns: ['Ikut', 'J1', 'Poin'],
        rows: sc.list.slice(0, top).map((p) => ({ rank: p.rank, name: p.name + (p.eligible ? '' : p.wo_blocked ? ' ⛔' : ' ⏳'), sub: p.accounts.join(' / '), hi: champ.has(p.key), cells: [p.events, p.counts.j1 || 0, p.pts] })) },
      ...(sc.list.length > top ? [{ type: 'text', text: `… dan ${sc.list.length - top} pemain lain`, color: '#7d6f64', size: 22 }] : []),
      ...(sc.fund ? [{ type: 'heading', text: `Dana ${sc.cfg.fund || 'Juara Umum'}`, right: T.rp(sc.fund) },
        { type: 'list', items: sc.champions.map((c, i) => ({ label: `${['🥇', '🥈', '🥉'][i]}  ${c.name} (${c.pct}%)`, value: T.rp(c.amount), bold: true, hi: i === 0 })) }] : []),
      { type: 'text', text: '✓ = 3 besar sementara' + (sc.list.some((p) => !p.eligible) ? ' · ⏳ = belum memenuhi minimal ikut' : ''), color: '#1f6b4a', size: 22 },
    ],
  };
}

export async function openSeriesShare(sc) {
  const dlg = document.createElement('dialog');
  dlg.className = 'share-dlg';
  document.body.appendChild(dlg);
  dlg.addEventListener('close', () => dlg.remove());
  const st = { top: 16, explain: true };
  const draw = async () => {
    dlg.innerHTML = `
      <div class="proof-head"><b>📲 Bagikan Juara Umum</b><button type="button" class="btn sm alt" data-x>Tutup</button></div>
      <div class="row2">
        <div class="field"><label for="shTop">Tampilkan</label><select id="shTop">${[10, 16, 30, 999].map((n) => `<option value="${n}"${n === st.top ? ' selected' : ''}>${n === 999 ? 'Semua pemain' : n + ' teratas'}</option>`).join('')}</select></div>
        <label class="check"><input type="checkbox" id="shEx"${st.explain ? ' checked' : ''}><span>Sertakan penjelasan poin (teks)</span></label>
      </div>
      <div class="sh-prev"><div class="sh-img muted">Menyiapkan gambar…</div><pre class="sh-text"></pre></div>
      <div class="sh-btns"><button type="button" class="btn" data-text>💬 Kirim Teks</button><button type="button" class="btn ok" data-img>🖼️ Kirim Gambar</button></div>`;
    dlg.querySelector('[data-x]').onclick = () => dlg.close();
    dlg.querySelector('#shTop').onchange = (e) => { st.top = Number(e.target.value); draw(); };
    dlg.querySelector('#shEx').onchange = (e) => { st.explain = e.target.checked; draw(); };
    const out = { text: T.seriesText(sc, st), card: seriesCard(sc, Math.min(st.top, 30)) };
    dlg.querySelector('.sh-text').textContent = out.text;
    await wire(dlg, out, 'DominoX-juara-umum.png');
  };
  dlg.showModal();
  draw();
}
