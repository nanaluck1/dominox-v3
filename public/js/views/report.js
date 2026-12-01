// Menu Laporan Turnamen: ringkasan, keuangan, jalannya turnamen, catatan, lampiran, tanda tangan
// Keluaran: cetak / simpan PDF (A4), unduh CSV untuk Excel, ringkasan teks WA
import { api } from '../api.js';
import { $, esc, toast, loading, fmtDate, rupiah } from '../ui.js';

const DONE = ['finished', 'walkover', 'double_wo'];
const FEE = { none: '-', unpaid: 'belum bayar', claimed: 'menunggu cek', paid: 'lunas', waived: 'gratis', expired: 'kedaluwarsa' };
const STAT = { draft: 'Draft', registration: 'Pendaftaran', ongoing: 'Berjalan', completed: 'Selesai', cancelled: 'Dibatalkan' };
const LAST = 'dx3.reportTid';

const CSS = `
.rp{font:13px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#2b1d1a}
.rp h2{font-size:15px;color:#781720;margin:18px 0 6px;padding-bottom:4px;border-bottom:2px solid #e8cf8a}
.rp h3{font-size:13px;margin:10px 0 4px;color:#5b4a44}
.rp table{width:100%;border-collapse:collapse;margin:4px 0 8px;font-size:12px}
.rp th{background:#f6ecd7;color:#5b4a44;font-weight:700;text-align:left;padding:4px 6px;border:1px solid #e7d6b4}
.rp td{padding:4px 6px;border:1px solid #efe3c8;vertical-align:top}
.rp td.n,.rp th.n{text-align:right;white-space:nowrap}.rp td.c,.rp th.c{text-align:center}
.rp tr.q td{background:#eef7f1}.rp tr.tot td{font-weight:800;background:#fbf5e8}.rp tr.minus td{color:#7d6f64}
.rp .rp-head{display:flex;gap:12px;align-items:center;border-bottom:3px solid #781720;padding-bottom:10px}
.rp .rp-head img{width:56px;height:56px;object-fit:contain}
.rp .rp-head h1{font-size:20px;margin:0;color:#781720;line-height:1.2}.rp .rp-head small{display:block;color:#7d6f64}
.rp .tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:10px 0}
.rp .tiles div{border:1px solid #e7d6b4;border-radius:8px;padding:6px 8px;background:#fffaf0}
.rp .tiles b{display:block;font-size:18px;color:#781720}.rp .tiles span{font-size:11px;color:#7d6f64}
.rp .muted{color:#7d6f64}.rp .win{font-weight:800}
.rp .sigs{display:flex;gap:24px;margin-top:26px;page-break-inside:avoid}.rp .sig{flex:1;max-width:260px}
.rp .sig .ink{height:64px;display:flex;align-items:flex-end}.rp .sig img{max-height:60px;max-width:220px}
.rp .sig .nm{border-top:1px solid #2b1d1a;font-weight:800;padding-top:2px}
.rp .sec{page-break-inside:avoid}
@media (max-width:520px){.rp .tiles{grid-template-columns:repeat(2,1fr)}}
`;

const score = (m) => (m.status === 'double_wo' ? 'WO ganda' : m.status === 'walkover' ? 'WO' : m.sets ? m.sets.map((s) => s.join('–')).join(', ') : m.score_a != null ? `${m.score_a}–${m.score_b}` : '-');
const side = (name, me, w) => `<span class="${w === me ? 'win' : ''}">${esc(name || '—')}</span>`;

function reportHtml(d, tid) {
  const t = d.tournament; const s = d.stats; const p = d.prize;
  const sub = [t.series_name ? `${t.series_name}${t.series_no ? ' · Seri #' + t.series_no : ''}` : '', t.organizer_name].filter(Boolean).join(' · ');
  const H = [];
  H.push(`<div class="rp-head">${t.logo_url ? `<img src="${esc(t.logo_url)}" alt="">` : '<img src="/icons/icon-192.png" alt="">'}<div><small>LAPORAN TURNAMEN</small><h1>${esc(t.name)}</h1><small>${esc(sub)}</small><small>${esc(fmtDate(t.starts_at))} · Status: ${esc(STAT[t.status] || t.status)} · dicetak ${esc(fmtDate(new Date().toISOString()))}</small></div></div>`);
  H.push(`<div class="tiles">
    <div><b>${s.registrants}</b><span>pendaftar (${s.main} utama, ${s.reserve} cadangan)</span></div>
    <div><b>${s.pairs}</b><span>pasangan · ${s.groups} grup</span></div>
    <div><b>${s.finished}/${s.matches}</b><span>pertandingan selesai</span></div>
    <div><b>${s.wo + s.double_wo}</b><span>WO (${s.double_wo} WO ganda) · ${s.subs} pengganti</span></div></div>`);

  if (d.knockout && d.knockout.complete) {
    H.push(`<div class="sec"><h2>🏆 Juara</h2><table><tr><th>Peringkat</th><th>Pasangan</th><th>Akun HGI</th><th class="n">Hadiah</th></tr>
      ${d.knockout.podium.filter((x) => x.pair).map((x) => `<tr><td><b>Juara ${x.place}</b></td><td>${esc(x.pair.name)}</td><td>${esc((x.pair.accounts || []).join(' / '))}</td><td class="n">${x.prize ? esc(rupiah(x.prize)) : '-'}</td></tr>`).join('')}</table></div>`);
  }

  // Keuangan
  const F = [];
  if (d.fee) F.push(`<tr><td>Biaya daftar ${esc(rupiah(d.fee.amount))} × ${d.fee.paid} lunas${d.fee.cash ? ` (${d.fee.cash} tunai)` : ''}${d.fee.waived ? ` · ${d.fee.waived} gratis` : ''}</td><td class="n">${esc(rupiah(d.fee.total))}</td></tr>`);
  F.push(`<tr class="tot"><td>Donasi terverifikasi (${d.donations.confirmed.length} donatur)${d.donations.from_fee ? ` · termasuk ${esc(rupiah(d.donations.from_fee))} dari kelebihan biaya daftar` : ''}${d.donations.pending ? ` · ${d.donations.pending} belum dicek` : ''}</td><td class="n">${esc(rupiah(p.total))}</td></tr>`);
  p.deductions.forEach((x) => F.push(`<tr class="minus"><td>− ${esc(x.label)}${x.mode === 'pct' ? ` (${x.value}%)` : ''}</td><td class="n">${esc(rupiah(x.amount))}</td></tr>`));
  F.push(`<tr class="tot"><td>Dana hadiah</td><td class="n">${esc(rupiah(p.net))}</td></tr>`);
  p.items.forEach((i) => F.push(`<tr><td>${esc(i.label)} (${i.pct}%)</td><td class="n">${esc(rupiah(i.amount))}</td></tr>`));
  if (p.rest) F.push(`<tr class="minus"><td>Sisa pembulatan</td><td class="n">${esc(rupiah(p.rest))}</td></tr>`);
  H.push(`<div class="sec"><h2>💰 Keuangan &amp; hadiah</h2><table>${F.join('')}</table></div>`);

  // Fase grup
  if (d.groups) {
    const q = new Set(d.groups.qualified); const two = d.groups.mode === 'two_sets';
    H.push(`<h2>Fase grup${d.groups.complete ? '' : ' (belum selesai)'}</h2>`);
    d.groups.list.forEach((g) => {
      H.push(`<div class="sec"><h3>${esc(g.name)}</h3><table><tr><th class="c">#</th><th>Pasangan</th><th class="c">M</th><th class="c">Mn</th>${two ? '<th class="c">S</th>' : ''}<th class="c">K</th><th class="c">+/-</th><th class="c">Poin</th></tr>
        ${g.standings.map((r) => `<tr class="${q.has(r.id) ? 'q' : ''}"><td class="c">${r.rank}</td><td>${esc(r.name)}${q.has(r.id) ? ' ✓' : ''}</td><td class="c">${r.played}</td><td class="c">${r.won}</td>${two ? `<td class="c">${r.drawn}</td>` : ''}<td class="c">${r.lost}</td><td class="c">${r.diff > 0 ? '+' : ''}${r.diff}</td><td class="c"><b>${r.pts}</b></td></tr>`).join('')}</table>
        <table><tr><th class="c">Put.</th><th>Pertandingan</th><th class="c">Hasil</th></tr>${g.matches.map((m) => `<tr><td class="c">${m.round}</td><td>${side(m.a, 'a', m.winner)} <span class="muted">vs</span> ${side(m.b, 'b', m.winner)}</td><td class="c">${DONE.includes(m.status) ? esc(score(m)) : '<span class="muted">belum</span>'}</td></tr>`).join('')}</table></div>`);
    });
    if (d.groups.complete) H.push('<p class="muted">✓ = lolos ke babak gugur</p>');
  }
  // Babak gugur
  if (d.knockout) {
    const row = (m) => `<tr><td>${side(m.a && m.a.name, 'a', m.winner)} <span class="muted">vs</span> ${side(m.b && m.b.name, 'b', m.winner)}</td><td class="c">${m.note && m.note.startsWith('Bye') ? 'bye' : DONE.includes(m.status) ? esc(score(m)) : '<span class="muted">belum</span>'}</td></tr>`;
    H.push('<h2>Babak gugur</h2>');
    d.knockout.rounds.forEach((r) => H.push(`<div class="sec"><h3>${esc(r.name)}</h3><table>${r.matches.map(row).join('')}</table></div>`));
    if (d.knockout.third) H.push(`<div class="sec"><h3>Perebutan Juara 3</h3><table>${row(d.knockout.third)}</table></div>`);
  }
  // Catatan
  if (d.wo.length || d.subs.length || d.corrections.length) {
    H.push('<h2>Catatan pertandingan</h2>');
    if (d.wo.length) H.push(`<div class="sec"><h3>WO</h3><table><tr><th>Babak</th><th>Pertandingan</th><th>Keterangan</th></tr>${d.wo.map((w) => `<tr><td>${w.stage === 'group' ? 'Grup · put. ' + w.round : 'Babak gugur'}</td><td>${side(w.a, 'a', w.winner)} vs ${side(w.b, 'b', w.winner)}</td><td>${w.double ? 'WO ganda' : 'WO'}${w.note ? ' — ' + esc(w.note) : ''}</td></tr>`).join('')}</table></div>`);
    if (d.subs.length) H.push(`<div class="sec"><h3>Pemain pengganti</h3><table><tr><th>Pasangan</th><th>Keluar</th><th>Masuk</th><th>Alasan</th></tr>${d.subs.map((x) => `<tr><td>${esc(x.pair_name)}</td><td>${esc(x.old_name)} <span class="muted">${esc(x.old_acc)}</span></td><td>${esc(x.new_name)} <span class="muted">${esc(x.new_acc)}</span></td><td>${esc(x.reason)}</td></tr>`).join('')}</table></div>`);
    if (d.corrections.length) H.push(`<div class="sec"><h3>Hasil yang dibatalkan / dikoreksi</h3><table><tr><th>Waktu</th><th>Pertandingan</th><th>Hasil lama</th><th>Oleh</th></tr>${d.corrections.map((c) => `<tr><td>${esc(fmtDate(c.at))}</td><td>${esc(c.a)} vs ${esc(c.b)}</td><td>${esc(c.old)}</td><td>${esc(c.by || '-')}</td></tr>`).join('')}</table></div>`);
  }
  if (d.series_points && d.series_points.length) {
    H.push(`<div class="sec"><h2>🏅 Poin Juara Umum dari seri ini</h2><table><tr><th>Pemain</th><th>Posisi</th><th class="n">Poin</th><th class="n">Total musim (peringkat)</th></tr>
      ${d.series_points.map((x) => `<tr><td>${esc(x.name)} <span class="muted">${esc(x.accounts.join(' / '))}</span></td><td>${esc(x.place)}</td><td class="n">+${x.points}</td><td class="n">${x.season_pts} (#${x.season_rank})</td></tr>`).join('')}</table></div>`);
  }
  // Lampiran
  H.push(`<h2>Lampiran 1 · Peserta (${d.registrants.length})</h2><table><tr><th class="c">No</th><th>Nama</th><th>Akun HGI</th><th>Klub</th><th>Domisili</th><th>Status</th>${d.fee ? '<th>Biaya</th>' : ''}<th>Pasangan</th></tr>
    ${d.registrants.map((r, i) => `<tr><td class="c">${i + 1}</td><td>${esc(r.nickname)}</td><td>${esc(r.account_name)}</td><td>${esc(r.club || '')}</td><td>${esc(r.domicile || '')}</td><td>${esc(r.status)}</td>${d.fee ? `<td>${esc(FEE[r.fee_status] || r.fee_status)}${r.fee_method ? ' · ' + esc(r.fee_method) : ''}</td>` : ''}<td>${esc(r.pair || '')}</td></tr>`).join('')}</table>`);
  if (d.donations.confirmed.length) {
    H.push(`<h2>Lampiran 2 · Donatur terverifikasi</h2><table><tr><th class="c">No</th><th>Nama</th><th>Metode</th><th class="n">Jumlah</th></tr>
      ${d.donations.confirmed.map((x, i) => `<tr><td class="c">${i + 1}</td><td>${esc(x.name)}</td><td>${esc(x.method || '')}${x.from_fee ? ' · lewat biaya daftar' : ''}</td><td class="n">${esc(rupiah(x.amount))}</td></tr>`).join('')}
      <tr class="tot"><td colspan="3">Total</td><td class="n">${esc(rupiah(d.donations.total))}</td></tr></table>`);
  }
  // Tanda tangan (dari pengaturan Piagam)
  const g = d.sign; const sig = (n) => (g[`s${n}_role`] || g[`s${n}_name`] || g[`s${n}_sig`]) ? `<div class="sig"><div>${esc(g[`s${n}_role`] || '')}</div><div class="ink">${g[`s${n}_sig`] ? `<img src="/api/admin/tournaments/${tid}/cert/sig/${n}" alt="">` : ''}</div><div class="nm">${esc(g[`s${n}_name`] || '........................')}</div></div>` : '';
  if (sig(1) || sig(2)) H.push(`${g.place ? `<p style="margin-top:22px">${esc(g.place)}</p>` : ''}<div class="sigs">${sig(1)}${sig(2)}</div>`);
  H.push('<p class="muted" style="margin-top:18px;font-size:11px">DOMINOX · Platform Turnamen Domino · by Nana</p>');
  return `<div class="rp">${H.join('\n')}</div>`;
}

// CSV (titik koma, terbaca Excel Indonesia)
function csv(d) {
  const q = (v) => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const L = []; const row = (...a) => L.push(a.map(q).join(';'));
  row('LAPORAN', d.tournament.name); row('Tanggal', fmtDate(d.tournament.starts_at)); row('');
  if (d.knockout && d.knockout.complete) { row('JUARA'); row('Peringkat', 'Pasangan', 'Akun', 'Hadiah'); d.knockout.podium.filter((x) => x.pair).forEach((x) => row('Juara ' + x.place, x.pair.name, (x.pair.accounts || []).join(' / '), x.prize || '')); row(''); }
  row('KEUANGAN'); if (d.fee) row('Biaya daftar', d.fee.total); row('Donasi terverifikasi', d.prize.total);
  d.prize.deductions.forEach((x) => row('- ' + x.label, x.amount)); row('Dana hadiah', d.prize.net); d.prize.items.forEach((i) => row(i.label, i.amount)); row('Sisa', d.prize.rest); row('');
  if (d.groups) { row('KLASEMEN GRUP'); row('Grup', '#', 'Pasangan', 'Main', 'Menang', 'Seri', 'Kalah', 'Selisih', 'Poin'); d.groups.list.forEach((g) => g.standings.forEach((r) => row(g.name, r.rank, r.name, r.played, r.won, r.drawn || 0, r.lost, r.diff, r.pts))); row(''); }
  row('PESERTA'); row('No', 'Nama', 'Akun HGI', 'Klub', 'Domisili', 'Status', 'Biaya', 'Pasangan');
  d.registrants.forEach((r, i) => row(i + 1, r.nickname, r.account_name, r.club, r.domicile, r.status, FEE[r.fee_status] || r.fee_status, r.pair)); row('');
  row('DONATUR'); row('No', 'Nama', 'Metode', 'Jumlah'); d.donations.confirmed.forEach((x, i) => row(i + 1, x.name, x.method, x.amount));
  return '﻿' + L.join('\r\n');
}

function waText(d) {
  const t = d.tournament; const L = [`📋 *LAPORAN ${String(t.name).toUpperCase()}*`, ''];
  L.push(`👥 ${d.stats.registrants} pendaftar · ${d.stats.pairs} pasangan · ${d.stats.finished}/${d.stats.matches} laga selesai`);
  if (d.knockout && d.knockout.complete) { L.push('', '🏆 *Juara*'); d.knockout.podium.filter((x) => x.pair).forEach((x) => L.push(`Juara ${x.place}: ${x.pair.name}${x.prize ? ' — ' + rupiah(x.prize) : ''}`)); }
  L.push('', '💰 *Keuangan*'); if (d.fee) L.push(`Biaya daftar: ${rupiah(d.fee.total)} (${d.fee.paid} lunas)`);
  L.push(`Donasi: ${rupiah(d.prize.total)} (${d.donations.confirmed.length} donatur)`); d.prize.deductions.forEach((x) => L.push(`− ${x.label}: ${rupiah(x.amount)}`));
  L.push(`Dana hadiah: ${rupiah(d.prize.net)}`); if (d.prize.rest) L.push(`Sisa pembulatan: ${rupiah(d.prize.rest)}`);
  if (d.stats.wo + d.stats.double_wo || d.stats.subs) L.push('', `📝 ${d.stats.wo} WO · ${d.stats.double_wo} WO ganda · ${d.stats.subs} pemain pengganti`);
  L.push('', 'Terima kasih untuk semua peserta, donatur & panitia 🙏', '', '_DOMINOX · Platform Turnamen Domino_');
  return L.join('\n');
}

export async function renderReport(app, ctx, tid) {
  loading(app);
  const { tournaments } = await api('/api/admin/tournaments');
  const list = tournaments.filter((t) => t.status !== 'draft');
  if (!tid) {
    let last = null; try { last = localStorage.getItem(LAST); } catch { /* abaikan */ }
    const pick = list.find((t) => t.id === last) || list.find((t) => t.status === 'completed') || list[0];
    if (pick) { location.replace('#/laporan/' + pick.id); return; }
    app.innerHTML = '<section class="page-head"><h1>Laporan</h1></section><div class="empty card"><b>Belum ada turnamen</b></div>';
    return;
  }
  try { localStorage.setItem(LAST, tid); } catch { /* abaikan */ }
  const d = await api(`/api/admin/tournaments/${tid}/report`);
  const html = reportHtml(d, tid);
  app.innerHTML = `
  <style>${CSS}</style>
  <section class="page-head"><h1>Laporan</h1></section>
  <div class="field"><label for="rpT">Turnamen</label><select id="rpT">${list.map((t) => `<option value="${t.id}"${t.id === tid ? ' selected' : ''}>${esc(t.name)}${t.archived ? ' (arsip)' : ''}</option>`).join('')}</select></div>
  <div class="t-actions rp-btns"><button type="button" class="btn sm" id="rpPrint">🖨️ Cetak / PDF</button><button type="button" class="btn sm alt" id="rpCsv">📊 Unduh Excel (CSV)</button><button type="button" class="btn sm ok" id="rpWa">💬 Ringkasan WA</button></div>
  ${d.tournament.status !== 'completed' ? '<div class="note">Turnamen belum selesai — laporan berisi data sementara.</div>' : ''}
  <section class="card rp-card">${html}</section>`;
  $('rpT').onchange = () => { location.hash = '#/laporan/' + $('rpT').value; };
  const fname = 'Laporan_' + String(d.tournament.name).replace(/[^\w-]+/g, '_');
  $('rpPrint').onclick = () => {
    const w = window.open('', '_blank'); if (!w) return toast('Pop-up diblokir. Izinkan pop-up untuk mencetak.', 5000);
    w.document.write(`<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>${esc(fname)}</title><style>@page{size:A4;margin:12mm}body{margin:0}${CSS}</style></head><body>${html}<script>window.onload=function(){setTimeout(function(){window.print()},400)}<\/script></body></html>`);
    w.document.close();
  };
  $('rpCsv').onclick = () => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv(d)], { type: 'text/csv;charset=utf-8' })); a.download = fname + '.csv';
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  };
  $('rpWa').onclick = () => window.open('https://wa.me/?text=' + encodeURIComponent(waText(d)), '_blank', 'noopener');
}
