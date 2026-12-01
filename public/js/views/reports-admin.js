// Panel "Laporan masuk" (menu Skor & Babak Gugur) + tombol "Baca dari screenshot" untuk input panitia
import { api } from '../api.js';
import { esc, toast, fmtDate } from '../ui.js';
import { matchSides } from '../ocr-parse.js';

const STAGE = { group: 'Grup', ko: 'Babak gugur', third: 'Perebutan Juara 3' };
const sc = (r) => (r.sets ? r.sets.map((s) => s.join('–')).join(', ') : `${r.score_a}–${r.score_b}`);

export async function renderReportsPanel(el, tid, ctx, { onChange, stages = null } = {}) {
  let d;
  try { d = await api(`/api/admin/tournaments/${tid}/reports`); } catch { el.innerHTML = ''; return; }
  const pend = d.pending.filter((r) => !stages || stages.includes(r.stage));
  const recent = d.recent.filter((r) => !stages || stages.includes(r.stage)).slice(0, 8);
  el.innerHTML = `
  <section class="card rep-panel">
    <div class="page-head"><h2 class="h2">📥 Laporan masuk <span class="badge${pend.length ? ' hot' : ''}">${pend.length}</span></h2></div>
    ${ctx.isAdmin ? `<label class="check"><input type="checkbox" id="repAuto"${d.auto ? ' checked' : ''}><span>Setujui otomatis bila laporan kedua pasangan cocok <small class="muted">(skor &amp; kamar sama, nama cocok, tidak diubah manual; laga grup terakhir, final &amp; perebutan Juara 3 tetap manual)</small></span></label>` : ''}
    ${pend.length ? pend.map((r) => `
      <article class="rep-card" data-id="${r.id}">
        <div class="mc-head"><span>${esc(STAGE[r.stage] || '')}${r.stage === 'group' ? ' · Putaran ' + r.round : ''}</span><span>${esc(fmtDate(r.created_at))}</span></div>
        <div class="mc-res"><span>${esc(r.a)}</span><b>${esc(sc(r))}</b><span>${esc(r.b)}</span></div>
        <div class="small muted">Dilapor <b>${esc(r.by)}</b>${r.room_no ? ` · Kamar <b>${esc(r.room_no)}</b>` : ''}</div>
        ${r.flags.length ? `<ul class="rep-flags">${r.flags.map((f) => `<li>⚠ ${esc(f)}</li>`).join('')}</ul>` : '<p class="ok-text small">✓ Tidak ada peringatan</p>'}
        ${r.photos ? `<div class="rep-shots">${Array.from({ length: r.photos }, (_, i) => `<img loading="lazy" src="/api/admin/reports/${r.id}/photo/${i + 1}" alt="Screenshot ${i + 1}" data-big>`).join('')}</div>` : ''}
        <div class="t-actions"><button type="button" class="btn sm ok" data-rok>✓ Setujui</button><button type="button" class="btn sm ghost-d" data-rno>Tolak</button></div>
      </article>`).join('') : '<p class="muted small">Belum ada laporan dari peserta.</p>'}
    ${recent.length ? `<details class="fold"><summary>Riwayat laporan (3 hari)</summary><ul class="plist">${recent.map((r) => `<li><span class="nm"><b>${esc(r.a)} ${esc(sc(r))} ${esc(r.b)}</b><small>${esc(r.by)}${r.note ? ' · ' + esc(r.note) : ''}</small></span><span class="status ${r.status === 'accepted' ? 'st-live' : 'st-cancel'}">${r.status === 'accepted' ? 'Disetujui' : 'Ditolak'}</span></li>`).join('')}</ul></details>` : ''}
  </section>`;
  const auto = el.querySelector('#repAuto');
  if (auto) auto.onchange = async () => { try { await api(`/api/admin/tournaments/${tid}/report-settings`, { method: 'PUT', body: { auto: auto.checked } }); toast(auto.checked ? 'Setujui otomatis aktif.' : 'Setujui otomatis dimatikan.'); } catch (e) { toast(e.message, 5000); auto.checked = !auto.checked; } };
  el.onclick = async (e) => {
    const img = e.target.closest('[data-big]');
    if (img) { const w = window.open(); if (w) w.document.write(`<title>Screenshot</title><body style="margin:0;background:#111"><img src="${img.src}" style="width:100%">`); return; }
    const card = e.target.closest('.rep-card'); if (!card) return;
    const ok = e.target.closest('[data-rok]'); const no = e.target.closest('[data-rno]'); if (!ok && !no) return;
    const r = pend.find((x) => x.id === card.dataset.id);
    try {
      if (ok) {
        if (!confirm(`Setujui hasil ${r.a} ${sc(r)} ${r.b}?${r.flags.length ? '\n\nAda peringatan:\n- ' + r.flags.join('\n- ') : ''}`)) return;
        await api(`/api/admin/reports/${r.id}`, { method: 'POST', body: { action: 'approve' } });
        toast('Hasil disetujui & tercatat.');
      } else {
        const note = prompt('Alasan laporan ditolak (tampil ke peserta):', 'Screenshot tidak sesuai.');
        if (note === null) return;
        await api(`/api/admin/reports/${r.id}`, { method: 'POST', body: { action: 'reject', note } });
        toast('Laporan ditolak.');
      }
      if (onChange) onChange(); else renderReportsPanel(el, tid, ctx, { stages });
    } catch (err) { toast(err.message, 5000); }
  };
}

// Panitia: baca screenshot → isi kolom skor (gambar tidak diunggah)
export function pickAndRead(accountsA, accountsB) {
  return new Promise((ok, no) => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return;
      try {
        toast('Membaca screenshot…', 6000);
        const { readScreenshot } = await import('../ocr.js');
        const r = await readScreenshot(f, (s) => toast(s, 6000));
        if (r.left === null) throw new Error('Skor tidak terbaca. Isi manual.');
        const side = matchSides(r.left_text, r.right_text, accountsA, accountsB);
        const aLeft = side.mineSide !== 'right';
        ok({ a: aLeft ? r.left : r.right, b: aLeft ? r.right : r.left, room: r.room, nameOk: side.nameOk });
      } catch (e) { no(e); }
    };
    inp.click();
  });
}
