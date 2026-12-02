// Peserta melapor hasil tanding: screenshot PERHITUNGAN → dibaca di HP → cek → kirim
import { api } from './api.js';
import { esc, toast, fmtDate } from './ui.js';
import { matchSides } from './ocr-parse.js';
import { roomCardHtml, bindRoomImg } from './room.js';

const STAGE = { group: 'Fase grup', ko: 'Babak gugur', third: 'Perebutan Juara 3' };
const ST = { pending: ['Menunggu panitia', 'st-reg'], accepted: ['Disetujui', 'st-live'], rejected: ['Ditolak', 'st-cancel'] };

export async function renderReportBox(el, mine) {
  let d;
  try { d = await api(`/api/public/registrants/${mine.id}/matches?account=${encodeURIComponent(mine.account)}`); }
  catch { el.innerHTML = ''; return; }
  if (!d.can_report || (!d.matches.length && !d.reports.length)) { el.innerHTML = ''; return; }
  el.innerHTML = `
  <section class="card">
    <h2 class="h2">📷 Lapor hasil pertandingan</h2>
    <p class="small muted">${d.report_required ? '<b>Wajib:</b> kirim' : 'Kirim'} screenshot layar <b>PERHITUNGAN</b> di HGI setelah selesai main. Skor &amp; nomor kamar dibaca otomatis, lalu panitia menyetujui.</p>
    ${d.matches.length ? `<ul class="plist rep-list">${d.matches.map((m) => `
      <li><span class="nm"><b>vs ${esc(m.opp.name)}</b><small>${esc(STAGE[m.stage] || '')}${m.stage === 'group' ? ' · Putaran ' + m.round : ''}${m.deadline ? ' · batas ' + esc(fmtDate(m.deadline, false)) : ''}${m.mode === 'two_sets' ? ' · 2 set' : m.mode === 'bo3' ? ' · best of three' : ''}</small></span>
        <button type="button" class="btn sm" data-rep="${m.id}">Lapor</button></li>`).join('')}</ul>` : '<p class="muted small">Tidak ada pertandingan yang menunggu hasil.</p>'}
    ${d.reports.length ? `<h3 class="h3">Laporan saya</h3><ul class="plist">${d.reports.map((r) => `
      <li><span class="nm"><b>${r.sets ? r.sets.map((s) => s.join('–')).join(', ') : `${r.score_a}–${r.score_b}`}</b><small>${r.room_no ? 'Kamar ' + esc(r.room_no) + ' · ' : ''}${esc(fmtDate(r.created_at))}${r.note ? ' · ' + esc(r.note) : ''}</small></span>
        <span class="status ${ST[r.status][1]}">${ST[r.status][0]}</span></li>`).join('')}</ul>` : ''}
  </section>`;
  el.querySelectorAll('[data-rep]').forEach((b) => { b.onclick = () => openDialog(d.matches.find((m) => m.id === b.dataset.rep), mine, () => renderReportBox(el, mine), d); });
}

function openDialog(m, mine, done, d = {}) {
  const two = m.mode === 'two_sets'; const bo3 = m.mode === 'bo3'; const multi = two || bo3;
  const reads = [null, null, null]; const files = [null, null, null];
  const dlg = document.createElement('dialog'); dlg.className = 'share-dlg';
  const slot = (i) => `
    <div class="rep-slot" data-slot="${i}"${i === 2 ? ' hidden' : ''}>
      <label class="btn alt block file-btn">📷 Pilih screenshot${multi ? ' set ' + (i + 1) : ''}${i === 2 ? ' (penentu)' : ''}<input type="file" accept="image/*" data-file="${i}" hidden></label>
      <div class="small muted" data-st="${i}"></div>
      <div class="row2 rep-scores">
        <div class="field"><label>Skor ${esc(m.mine.name)}</label><input type="number" min="0" max="99" inputmode="numeric" data-mine="${i}"></div>
        <div class="field"><label>Skor ${esc(m.opp.name)}</label><input type="number" min="0" max="99" inputmode="numeric" data-opp="${i}"></div>
      </div>
    </div>`;
  dlg.innerHTML = `
    <div class="proof-head"><b>Lapor: vs ${esc(m.opp.name)}</b><button type="button" class="btn sm alt" data-x>Tutup</button></div>
    ${d.room ? `<details class="fold room-fold"><summary>🎮 Pastikan kamar sesuai setting turnamen</summary>${roomCardHtml(d.room, d.room_img_url, { compact: true })}</details>` : ''}
    ${bo3 ? '<p class="small muted">Best of three: menang 2 set lebih dulu. Set 3 hanya bila set 1 &amp; 2 berakhir 1–1.</p>' : ''}
    ${slot(0)}${multi ? slot(1) : ''}${bo3 ? slot(2) : ''}
    <div class="msg"></div>
    <div class="sh-btns"><button type="button" class="btn ok" data-send>Kirim laporan</button></div>`;
  document.body.appendChild(dlg); dlg.addEventListener('close', () => dlg.remove()); bindRoomImg(dlg);
  dlg.querySelector('[data-x]').onclick = () => dlg.close();
  const q = (s) => dlg.querySelector(s);
  // Best of three: tampilkan set 3 hanya bila set 1 & 2 berakhir 1–1
  const split = () => {
    if (!bo3) return false;
    const w = [0, 1].map((i) => { const a = q(`[data-mine="${i}"]`).value; const b = q(`[data-opp="${i}"]`).value; return a === '' || b === '' ? null : Number(a) > Number(b); });
    return w[0] !== null && w[1] !== null && w[0] !== w[1];
  };
  const sync = () => { if (bo3) q('[data-slot="2"]').hidden = !split(); };
  dlg.addEventListener('input', sync);

  dlg.querySelectorAll('[data-file]').forEach((inp) => {
    inp.onchange = async () => {
      const i = Number(inp.dataset.file); const f = inp.files[0]; if (!f) return;
      files[i] = f; reads[i] = null;
      const st = q(`[data-st="${i}"]`);
      st.textContent = 'Membaca screenshot…';
      try {
        const { readScreenshot } = await import('./ocr.js');
        const r = await readScreenshot(f, (s) => { st.textContent = s; });
        const side = matchSides(r.left_text, r.right_text, m.mine.names, m.opp.names);
        const mineSide = side.mineSide || 'left';
        reads[i] = { ...r, mine_side: side.mineSide };
        if (r.left !== null) {
          q(`[data-mine="${i}"]`).value = mineSide === 'left' ? r.left : r.right;
          q(`[data-opp="${i}"]`).value = mineSide === 'left' ? r.right : r.left;
        }
        sync();
        st.innerHTML = [
          r.room ? `Kamar <b>${esc(r.room)}</b>` : '⚠ Nomor kamar tidak terbaca',
          r.left !== null ? `skor terbaca <b>${r.left} : ${r.right}</b>` : '⚠ skor tidak terbaca — isi manual',
          side.nameOk ? '✓ nama pemain cocok' : '⚠ nama pemain tidak terbaca jelas — pastikan skor milik pasangan yang benar',
        ].join(' · ');
      } catch (e) { st.textContent = `⚠ ${e.message} Isi skor manual.`; }
    };
  });

  q('[data-send]').onclick = async () => {
    const msg = q('.msg'); msg.className = 'msg'; msg.textContent = '';
    try {
      const n = bo3 ? (split() ? 3 : 2) : two ? 2 : 1;
      for (let i = 0; i < n; i++) if (!files[i]) throw new Error(`Pilih screenshot${multi ? ' set ' + (i + 1) : ''} dulu.`);
      const sc = [0, 1, 2].slice(0, n).map((i) => [q(`[data-mine="${i}"]`).value, q(`[data-opp="${i}"]`).value]);
      if (sc.some(([a, b]) => a === '' || b === '')) throw new Error('Isi skor kedua pasangan.');
      if (sc.some(([a, b]) => Number(a) === Number(b))) throw new Error('Skor tidak boleh sama.');
      const mineTotal = sc.reduce((s, x) => s + Number(x[0]), 0); const oppTotal = sc.reduce((s, x) => s + Number(x[1]), 0);
      if (!confirm(`Kirim hasil: ${m.mine.name} ${multi ? sc.map((x) => x[0]).join(', ') : mineTotal} – ${multi ? sc.map((x) => x[1]).join(', ') : oppTotal} ${m.opp.name}?`)) return;
      const { shrinkShot } = await import('./ocr.js');
      const f = new FormData();
      f.set('account', mine.account); f.set('match_id', m.id);
      if (multi) f.set('sets', JSON.stringify(sc.map(([a, b]) => [Number(a), Number(b)])));
      else { f.set('score_mine', sc[0][0]); f.set('score_opp', sc[0][1]); }
      const room = (reads.find((r) => r && r.room) || {}).room || '';
      f.set('room_no', room);
      f.set('ocr', JSON.stringify({ reads: reads.slice(0, n).map((r) => (r ? { room: r.room, left: r.left, right: r.right, mine_side: r.mine_side, left_text: r.left_text, right_text: r.right_text } : {})) }));
      f.set('photo', await shrinkShot(files[0]), 'hasil1.jpg');
      if (n >= 2) f.set('photo2', await shrinkShot(files[1]), 'hasil2.jpg');
      if (n >= 3) f.set('photo3', await shrinkShot(files[2]), 'hasil3.jpg');
      q('[data-send]').disabled = true;
      const out = await api(`/api/public/registrants/${mine.id}/report`, { method: 'POST', form: f });
      toast(out.auto ? 'Hasil tercatat (cocok dengan laporan lawan). Terima kasih!' : 'Laporan terkirim. Menunggu persetujuan panitia.', 4500);
      dlg.close(); done();
    } catch (e) { q('[data-send]').disabled = false; msg.className = 'msg err'; msg.textContent = e.message; }
  };
  dlg.showModal();
}

// Buka form lapor untuk satu laga (dari kartu "Laga saya" / tombol bawah)
export async function openReportFor(mine, matchId, done) {
  const d = await api(`/api/public/registrants/${mine.id}/matches?account=${encodeURIComponent(mine.account)}`);
  const m = d.matches.find((x) => x.id === matchId);
  if (!d.can_report || !m) { toast('Laga ini sudah ada hasilnya atau belum bisa dilaporkan.', 4500); return; }
  openDialog(m, mine, done, d);
}
