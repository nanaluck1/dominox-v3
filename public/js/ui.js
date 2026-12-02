// Alat bantu tampilan DominoX v3
export const $ = (id) => document.getElementById(id);

export function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function toast(text, ms = 3200) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

const WIB = 7 * 3600e3;
// ISO → "2026-12-10T20:00" (WIB) untuk <input type=datetime-local>
export function toLocalInput(iso) {
  if (!iso) return '';
  return new Date(new Date(iso).getTime() + WIB).toISOString().slice(0, 16);
}
// ISO → "Kam, 10 Des 2026 · 20.00 WIB"
export function fmtDate(iso, withTime = true) {
  if (!iso) return '—';
  const d = new Date(iso);
  const opt = { timeZone: 'Asia/Jakarta', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' };
  let s = d.toLocaleDateString('id-ID', opt);
  if (withTime) s += ' · ' + d.toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }) + ' WIB';
  return s;
}
export function rupiah(n) {
  return 'Rp' + Number(n || 0).toLocaleString('id-ID');
}

export const STATUS = {
  draft: { label: 'Draft', cls: 'st-draft' },
  registration: { label: 'Pendaftaran', cls: 'st-reg' },
  ongoing: { label: 'Berjalan', cls: 'st-live' },
  completed: { label: 'Selesai', cls: 'st-done' },
  cancelled: { label: 'Dibatalkan', cls: 'st-cancel' },
};
export function statusBadge(s) {
  const x = STATUS[s] || { label: s, cls: '' };
  return `<span class="status ${x.cls}">${esc(x.label)}</span>`;
}

// Kirim form dengan tombol terkunci & pesan error di .msg
export function bindForm(form, handler) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    const msg = form.querySelector('.msg');
    if (msg) { msg.className = 'msg'; msg.textContent = ''; }
    if (btn) btn.disabled = true;
    try {
      await handler(new FormData(form));
    } catch (err) {
      if (msg) { msg.className = 'msg err'; msg.textContent = err.message; msg.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
      else toast(err.message, 5000);
    } finally {
      if (btn) btn.disabled = false;
    }
  });
}

// Ubah FormData jadi objek; checkbox yang tidak dicentang = false
export function formObject(form, fd) {
  const o = {};
  for (const [k, v] of fd.entries()) o[k] = v;
  form.querySelectorAll('input[type=checkbox][name]').forEach((c) => { o[c.name] = c.checked; });
  return o;
}

export function loading(el, text = 'Memuat…') {
  el.innerHTML = `<p class="muted">${esc(text)}</p>`;
}

// Tabel potongan & hadiah (dipakai admin dan publik)
export function prizeTable(p) {
  return `
  <table class="ptable">
    <tbody>
      <tr><td>Total donasi terkonfirmasi</td><td class="r"><b>${esc(rupiah(p.total))}</b></td></tr>
      ${p.deductions.map((x) => `<tr class="minus"><td>− ${esc(x.label)} ${x.mode === 'pct' ? `(${x.value}%)` : ''}</td><td class="r">${esc(rupiah(x.amount))}</td></tr>`).join('')}
      <tr class="sub"><td>Dana hadiah</td><td class="r"><b>${esc(rupiah(p.net))}</b></td></tr>
      ${p.items.map((i) => `<tr><td>🏆 ${esc(i.label)} <small class="muted">${i.pct}%</small></td><td class="r"><b>${esc(rupiah(i.amount))}</b></td></tr>`).join('')}
      ${p.rest ? `<tr class="minus"><td>Sisa pembulatan</td><td class="r">${esc(rupiah(p.rest))}</td></tr>` : ''}
    </tbody>
  </table>
  ${p.big_mode ? '<p class="small ok-text">Mode hadiah besar aktif (sampai Juara 8).</p>' : ''}`;
}

// Tabel klasemen grup ringkas (admin & publik). qualified: daftar {id} tim lolos (setelah fase grup selesai)
export function standingsTable(rows, { twoSets = false, qualified = null } = {}) {
  const q = new Set((qualified || []).map((x) => x.id));
  return `
  <div class="st-wrap"><table class="st">
    <thead><tr><th>#</th><th class="l">Pasangan</th><th title="Main">M</th><th title="Menang">Mn</th>${twoSets ? '<th title="Seri">S</th>' : ''}<th title="Kalah">K</th><th title="Selisih skor">+/-</th><th title="Poin">Poin</th></tr></thead>
    <tbody>${rows.map((r) => `
      <tr class="${q.has(r.id) ? 'q' : ''}">
        <td>${r.rank}</td>
        <td class="l"><b>${esc(r.name)}</b>${q.has(r.id) ? ' <span class="qb" title="Lolos">✓</span>' : ''}${r.accounts && r.accounts.length ? `<small>${r.accounts.map(esc).join(' / ')}</small>` : ''}</td>
        <td>${r.played}</td><td>${r.won}</td>${twoSets ? `<td>${r.drawn}</td>` : ''}<td>${r.lost}</td>
        <td>${r.diff > 0 ? '+' : ''}${r.diff}</td><td class="pts">${r.pts}</td>
      </tr>`).join('')}</tbody>
  </table></div>`;
}

const KO_DONE = ['finished', 'walkover', 'double_wo'];
// Bagan babak gugur (kolom per babak, kotak rapat) — dipakai publik & admin
export function bracketHtml(ko) {
  const team = (m, s) => {
    const p = m[s];
    const w = KO_DONE.includes(m.status) && m.winner === s;
    const l = KO_DONE.includes(m.status) && m.winner && m.winner !== s;
    const sc = m.status === 'finished' || (m.status === 'walkover' && m.score_a != null) ? m['score_' + s] : '';
    return `<div class="bt${w ? ' w' : ''}${l ? ' l' : ''}"><span class="bn">${p ? esc(p.name) : '<i>—</i>'}${p && p.accounts && p.accounts.length ? `<small>${p.accounts.map(esc).join(' / ')}</small>` : ''}</span><b>${sc ?? ''}</b></div>`;
  };
  const sets = (m) => (m.sets && m.sets.length && m.status === 'finished' ? `<div class="bnote bsets">Set: ${m.sets.map((x) => x.join('-')).join(' · ')}</div>` : '');
  const box = (m) => `<div class="bm${m.status === 'double_wo' ? ' dwo' : ''}${m.status === 'ready' ? ' rdy' : ''}" data-mid="${m.id}">${team(m, 'a')}${team(m, 'b')}${sets(m)}${m.note ? `<div class="bnote">${esc(m.note)}</div>` : ''}</div>`;
  return `
  <div class="bracket">${ko.rounds.map((r) => `
    <div class="bcol">
      <div class="bh">${esc(r.name)}${r.deadline ? `<small>batas ${esc(fmtDate(r.deadline, false))}</small>` : ''}</div>
      <div class="bms">${r.matches.map(box).join('')}</div>
    </div>`).join('')}
  </div>
  ${ko.third ? `<div class="bthird"><div class="bh">Perebutan Juara 3</div>${box(ko.third)}</div>` : ''}`;
}

export function podiumHtml(ko) {
  if (!ko.complete || !ko.podium.length) return '';
  const medal = ['🥇', '🥈', '🥉'];
  return `<div class="podium">${ko.podium.filter((p) => p.pair).map((p) => `
    <div class="pd pd${p.place}"><span class="pm">${medal[p.place - 1] || '🏅'}</span><div><small>Juara ${p.place}</small><b>${esc(p.pair.name)}</b>${p.pair.accounts && p.pair.accounts.length ? `<small>${p.pair.accounts.map(esc).join(' / ')}</small>` : ''}</div>${p.prize ? `<span class="pp">${esc(rupiah(p.prize))}</span>` : ''}</div>`).join('')}</div>`;
}

// Klasemen Juara Umum seri (publik & admin). Ketuk nama → riwayat per seri.
const PLACE = { j1: 'Juara 1', j2: 'Juara 2', j3: 'Juara 3', j4: 'Juara 4', qf: '8 besar', r16: '16 besar', play: 'Ikut' };
export function seriesTable(sc, { admin = false } = {}) {
  if (!sc.list.length) return '<p class="muted">Belum ada seri yang selesai.</p>';
  const champ = new Set(sc.champions.map((c) => c.key));
  return `
  <div class="st-wrap"><table class="st ju">
    <thead><tr>${admin ? '<th></th>' : ''}<th>#</th><th class="l">Pemain</th><th title="Ikut seri">Ikut</th><th>J1</th><th>J2</th><th>J3</th><th title="Poin">Poin</th></tr></thead>
    <tbody>${sc.list.map((p) => `
      <tr class="${champ.has(p.key) ? 'q' : ''}${p.eligible ? '' : ' inel'}">
        ${admin ? `<td><input type="checkbox" data-pick="${esc(p.key)}" aria-label="Pilih ${esc(p.name)}"></td>` : ''}
        <td>${p.rank}</td>
        <td class="l"><details class="ju-d"><summary><b>${esc(p.name)}</b>${champ.has(p.key) ? ' <span class="qb">✓</span>' : ''}${p.eligible ? '' : p.wo_blocked ? ' <span title="Melewati batas kalah WO">⛔</span>' : ' <span title="Belum memenuhi minimal ikut">⏳</span>'}<small>${p.accounts.map(esc).join(' / ')}</small></summary>
          <ul class="ju-h">${p.history.map((h) => `<li>${esc(h.series_no ? 'Seri #' + h.series_no : h.name)} · ${esc(PLACE[h.place])} <b>+${h.points}</b></li>`).join('')}
          ${(p.adjust_notes || []).map((a) => `<li class="adj">Revisi: ${esc(a.note)} <b>${a.points > 0 ? '+' : ''}${a.points}</b>${admin ? ` <button type="button" class="linkbtn" data-unadj="${a.id}">hapus</button>` : ''}</li>`).join('')}
          ${!p.adjust_notes && p.adjust ? `<li class="adj">Revisi panitia <b>${p.adjust > 0 ? '+' : ''}${p.adjust}</b></li>` : ''}
          ${p.wo ? `<li class="adj">Kalah WO: ${p.wo}×</li>` : ''}
          ${admin && p.player_id ? p.accounts.map((a) => `<li class="adj">Akun ${esc(a)} <button type="button" class="linkbtn" data-unlink="${esc(a)}">lepas</button></li>`).join('') : ''}</ul></details></td>
        <td>${p.events}</td><td>${p.counts.j1 || 0}</td><td>${p.counts.j2 || 0}</td><td>${p.counts.j3 || 0}</td><td class="pts">${p.pts}</td>
      </tr>`).join('')}</tbody>
  </table></div>
  <p class="small muted">✓ = 3 besar sementara${sc.list.some((p) => !p.eligible) ? ' · ⏳ = belum memenuhi minimal ikut' : ''}${sc.list.some((p) => p.wo_blocked) ? ' · ⛔ = melewati batas kalah WO' : ''} · ketuk nama untuk riwayat</p>
  ${sc.fund ? `<table class="ptable"><tbody>
    <tr class="sub"><td>Dana ${esc(sc.cfg.fund || 'Juara Umum')}</td><td class="r"><b>${esc(rupiah(sc.fund))}</b></td></tr>
    ${sc.champions.map((c, i) => `<tr><td>${['🥇', '🥈', '🥉'][i]} ${esc(c.name)} <small class="muted">${c.pct}%</small></td><td class="r"><b>${esc(rupiah(c.amount))}</b></td></tr>`).join('')}
  </tbody></table>` : ''}`;
}

// Tabel peringkat 3 (dst.) terbaik antar grup. q: qualification / best_preview dari API.
export function bestTable(q, { complete = false } = {}) {
  if (!q || !q.best_needed || !q.best_candidates || !q.best_candidates.length) return '';
  const sg = (n) => (n > 0 ? '+' + n : String(n));
  return `<div class="best-box">
    <div class="best-h"><b>Peringkat ${q.per_group + 1} terbaik</b><small>${q.best_needed} tim lolos${complete ? '' : ' · sementara'}</small></div>
    <div class="tbl-wrap"><table class="best-tbl"><thead><tr><th>#</th><th>Pasangan</th><th>Grup</th><th>Laga</th><th>Poin</th><th>+/-</th><th>Masuk</th></tr></thead><tbody>
    ${q.best_candidates.map((c, i) => `<tr class="${i < q.best_needed ? 'in' : ''}${c.tied ? ' tie' : ''}"><td>${i + 1}</td><td><b>${esc(c.name)}</b>${complete && c.qualified ? ' <span class="ok-text">✓</span>' : ''}${c.tied ? ' <small class="tie-tag">undian</small>' : ''}</td><td>${esc(String(c.group).replace(/^Grup /, ''))}</td><td>${c.played}</td><td><b>${c.pts}</b></td><td>${sg(c.diff)}</td><td>${c.scored}</td></tr>`).join('')}
    </tbody></table></div>
    <p class="small muted">Urutan: poin → selisih skor → skor masuk → undian panitia.${q.uneven ? ` Grup ${q.dropped.map((x) => esc(String(x.group).replace(/^Grup /, ''))).join(', ')} lebih besar, jadi hasil melawan juru kunci (${q.dropped.map((x) => esc(x.teams.join(', '))).join('; ')}) tidak dihitung agar jumlah laga sama.` : ''}</p>
  </div>`;
}

// Lihat gambar besar di halaman yang sama (tanpa tab baru — tombol Kembali/Tutup tetap jalan).
// Ketuk gambar: pas layar ↔ ukuran penuh (geser untuk melihat bagian lain).
export function openImage(src, { title = 'Gambar', download = null, dark = false } = {}) {
  const dlg = document.createElement('dialog'); dlg.className = 'img-view' + (dark ? ' dark' : '');
  dlg.innerHTML = `<div class="iv-bar"><b>${esc(title)}</b><span class="iv-tools">${download ? `<a class="btn sm alt" href="${esc(src)}" download="${esc(download)}">⬇ Unduh</a>` : ''}<button type="button" class="btn sm" data-x autofocus>✕ Tutup</button></span></div>
    <div class="iv-body"><img src="${esc(src)}" alt="${esc(title)}"></div><p class="iv-hint">Ketuk gambar untuk memperbesar / memperkecil</p>`;
  document.body.appendChild(dlg);
  const body = dlg.querySelector('.iv-body'); const img = dlg.querySelector('img');
  img.onclick = (e) => {
    const r = img.getBoundingClientRect(); const fx = (e.clientX - r.left) / r.width; const fy = (e.clientY - r.top) / r.height;
    body.classList.toggle('zoom');
    if (body.classList.contains('zoom')) requestAnimationFrame(() => { body.scrollLeft = fx * body.scrollWidth - body.clientWidth / 2; body.scrollTop = fy * body.scrollHeight - body.clientHeight / 2; });
  };
  // Tombol Kembali di HP/browser menutup gambar, bukan meninggalkan halaman
  let popped = false;
  const onPop = () => { popped = true; dlg.close(); };
  try { history.pushState({ dxImg: 1 }, ''); window.addEventListener('popstate', onPop, { once: true }); } catch { /* abaikan */ }
  dlg.addEventListener('close', () => { window.removeEventListener('popstate', onPop); if (!popped) { try { history.back(); } catch { /* abaikan */ } } dlg.remove(); });
  dlg.querySelector('[data-x]').onclick = () => dlg.close();
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.showModal();
}
