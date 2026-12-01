// Menu Babak Gugur (admin): buat bagan, input skor, batas waktu per babak, juara
import { api } from '../api.js';
import { $, esc, toast, fmtDate, loading, toLocalInput, bracketHtml, podiumHtml } from '../ui.js';
import { openShare } from '../share.js';
import { renderReportsPanel, pickAndRead } from './reports-admin.js';

const DONE = ['finished', 'walkover', 'double_wo'];

export async function renderKnockout(app, ctx, tid) {
  loading(app);
  const { tournaments } = await api('/api/admin/tournaments');
  const usable = tournaments.filter((t) => !t.archived && ['ongoing', 'completed'].includes(t.status));
  if (!tid) {
    const pick = usable.find((t) => t.status === 'ongoing') || usable[0];
    if (pick) { location.replace('#/gugur/' + pick.id); return; }
    app.innerHTML = '<section class="page-head"><h1>Babak Gugur</h1></section><div class="empty card"><b>Belum ada turnamen berjalan</b></div>';
    return;
  }
  const t = tournaments.find((x) => x.id === tid);
  const ko = await api(`/api/admin/tournaments/${tid}/knockout`);
  const A = ctx.isAdmin; const canEdit = ko.status === 'ongoing';
  const all = ko.exists ? [...ko.rounds.flatMap((r) => r.matches.map((m) => ({ ...m, rname: r.name }))), ...(ko.third ? [{ ...ko.third, rname: 'Perebutan Juara 3' }] : [])] : [];
  const todo = all.filter((m) => m.status === 'ready');
  const done = all.filter((m) => DONE.includes(m.status) && m.a && m.b && !String(m.note || '').startsWith('Bye'));

  app.innerHTML = `
  <section class="page-head"><h1>Babak Gugur</h1>${ko.exists ? `<button type="button" class="btn sm ok" id="koShare">📲 ${ko.complete ? 'Bagikan Juara' : 'Bagikan Bagan'}</button>` : ''}</section>
  <div class="field"><label for="koT">Turnamen</label><select id="koT">${usable.map((x) => `<option value="${x.id}"${x.id === tid ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
  ${!ko.exists ? `
  <section class="card">
    <h2 class="h2">Bagan belum dibuat</h2>
    ${ko.can_generate
      ? `<p>${ko.teams} tim siap → bagan <b>${ko.bracket_size} tim</b>${ko.bracket_size > ko.teams ? ` (${ko.bracket_size - ko.teams} unggulan teratas dapat bye)` : ''}. Unggulan: juara grup → runner-up → peringkat berikutnya terbaik; tim satu grup tidak bertemu di babak pertama.</p>
         ${A ? '<button type="button" class="btn" id="koGen">🏆 Buat bagan babak gugur</button>' : ''}`
      : `<p class="muted">${esc(ko.reason || 'Belum bisa dibuat.')}</p><p class="small muted">Untuk format Grup + Babak Gugur, bagan dibuat <b>otomatis</b> begitu laga grup terakhir selesai.</p>`}
  </section>
  ${A && ko.bracket_size >= 2 ? `<section class="card"><h2 class="h2">⏳ Batas waktu tiap babak</h2>
    <form id="dlTeams">${(() => { const out = []; for (let k = ko.bracket_size; k >= 2; k /= 2) out.push(k); return out; })().map((k) => `<div class="field row-inline"><label for="dt${k}" style="min-width:130px"><b>${k === 2 ? 'Final &amp; Juara 3' : k === 4 ? 'Semifinal' : k === 8 ? 'Perempat final' : k + ' besar'}</b></label><input id="dt${k}" name="${k}" type="datetime-local" value="${toLocalInput((ko.deadlines_by_teams || {})[k])}"></div>`).join('')}
    <p class="small muted">Bagan ${ko.bracket_size} tim. Batas waktu dipasang otomatis saat bagan dibuat, dan tetap bisa diubah setelahnya.</p>
    <button class="btn sm" type="submit">Simpan batas waktu</button></form></section>` : ''}` : `
  <div class="sum-row">
    <div><b>${ko.done}/${ko.total}</b><span>Laga selesai</span></div>
    <div><b>${ko.size}</b><span>Tim di bagan</span></div>
    <div><b>${ko.complete ? 'Selesai' : 'Berjalan'}</b><span>Babak gugur</span></div>
  </div>
  ${ko.complete ? `<section class="card"><h2 class="h2">🏆 Juara</h2>${podiumHtml(ko)}${t && t.status === 'ongoing' && A ? '<p class="small muted">Semua laga selesai. Ubah status turnamen menjadi <b>Selesai</b> di menu Turnamen.</p>' : ''}</section>` : ''}
  ${canEdit ? '<div id="repPanel"></div>' : ''}
  ${canEdit ? `<section class="card"><h2 class="h2">Input hasil <small class="muted">${todo.length} laga siap main</small></h2>
    ${todo.length ? todo.map((m) => inputCard(m)).join('') : '<p class="muted">Tidak ada laga yang siap dimainkan saat ini.</p>'}</section>` : ''}
  <section class="card"><h2 class="h2">Bagan</h2>${bracketHtml(ko)}</section>
  ${done.length ? `<section class="card"><h2 class="h2">Hasil</h2>${done.map((m) => doneCard(m, canEdit && A)).join('')}</section>` : ''}
  ${A ? `<section class="card"><h2 class="h2">⏳ Batas waktu tiap babak</h2>
    <form id="dlForm">${ko.rounds.map((r) => `<div class="field row-inline"><label for="dl${r.round}" style="min-width:120px"><b>${esc(r.name)}</b></label><input id="dl${r.round}" name="${r.round}" type="datetime-local" value="${toLocalInput(ko.deadlines[r.round])}"></div>`).join('')}
    <p class="small muted">Laga tanpa hasil sampai batas waktu otomatis WO ganda bila opsi itu aktif di pengaturan turnamen. Perebutan Juara 3 mengikuti batas waktu Final.</p>
    <button class="btn sm" type="submit">Simpan batas waktu</button></form>
    ${!ko.done || ko.done === all.filter((m) => String(m.note || '').startsWith('Bye')).length ? '<p class="small" style="margin-top:12px"><button type="button" class="btn link" id="koDel">Hapus bagan (buat ulang)</button></p>' : ''}
  </section>` : ''}`}`;

  $('koT').onchange = () => { location.hash = '#/gugur/' + $('koT').value; };
  if ($('dlTeams')) $('dlTeams').onsubmit = async (e) => {
    e.preventDefault();
    const by_teams = {}; new FormData($('dlTeams')).forEach((v, k) => { if (v) by_teams[k] = v; });
    try { await api(`/api/admin/tournaments/${tid}/ko-deadlines`, { method: 'PUT', body: { by_teams } }); toast('Batas waktu disimpan.'); } catch (err) { toast(err.message, 5000); }
  };
  if ($('koShare')) $('koShare').onclick = () => openShare(tid, { kind: ko.complete ? 'juara' : 'bagan' });
  const reload = async () => { const y = window.scrollY; await renderKnockout(app, ctx, tid); window.scrollTo(0, y); };
  if ($('koGen')) $('koGen').onclick = async () => {
    if (!confirm('Buat bagan babak gugur sekarang?')) return;
    try { await api(`/api/admin/tournaments/${tid}/knockout`, { method: 'POST', body: {} }); toast('Bagan dibuat.'); reload(); } catch (e) { toast(e.message, 5000); }
  };
  if ($('koDel')) $('koDel').onclick = async () => {
    if (!confirm('Hapus bagan babak gugur? Bisa dibuat ulang setelahnya.')) return;
    try { await api(`/api/admin/tournaments/${tid}/knockout`, { method: 'DELETE' }); toast('Bagan dihapus.'); reload(); } catch (e) { toast(e.message, 5000); }
  };
  if ($('dlForm')) $('dlForm').onsubmit = async (e) => {
    e.preventDefault();
    const deadlines = {}; new FormData($('dlForm')).forEach((v, k) => { if (v) deadlines[k] = v; });
    try { await api(`/api/admin/tournaments/${tid}/ko-deadlines`, { method: 'PUT', body: { deadlines } }); toast('Batas waktu disimpan.'); reload(); } catch (err) { toast(err.message, 5000); }
  };
  if ($('repPanel')) renderReportsPanel($('repPanel'), tid, ctx, { onChange: reload, stages: ['ko', 'third'] });
  app.onclick = async (e) => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    const card = b.closest('[data-id]'); const id = card.dataset.id;
    const m = all.find((x) => x.id === id); const a = b.dataset.a;
    const NA = m.a ? m.a.name : '?'; const NB = m.b ? m.b.name : '?';
    let body; let path = 'result';
    if (a === 'save') {
      const sa = card.querySelector('[data-sa]').value; const sb = card.querySelector('[data-sb]').value;
      if (sa === '' || sb === '') return toast('Isi skor kedua pasangan.');
      body = { type: 'score', score_a: +sa, score_b: +sb };
      if (card.dataset.room) body.room_no = card.dataset.room;
    } else if (a === 'ocr') {
      try {
        const r = await pickAndRead([...((m.a && m.a.accounts) || []), ...NA.split(' / ')], [...((m.b && m.b.accounts) || []), ...NB.split(' / ')]);
        card.querySelector('[data-sa]').value = r.a; card.querySelector('[data-sb]').value = r.b;
        if (r.room) card.dataset.room = r.room;
        toast(`Terbaca ${NA} ${r.a} – ${r.b} ${NB}${r.room ? ' · kamar ' + r.room : ''}${r.nameOk ? '' : ' · ⚠ nama tidak terbaca jelas'}. Periksa lalu Simpan.`, 6000);
      } catch (err) { toast(err.message, 5000); }
      return;
    } else if (a === 'wo-a' || a === 'wo-b') {
      if (!confirm(`WO: ${a === 'wo-a' ? NA : NB} MENANG?`)) return;
      body = { type: 'wo', winner: a === 'wo-a' ? 'a' : 'b' };
    } else if (a === 'dwo') {
      if (!confirm(`WO GANDA: ${NA} dan ${NB} sama-sama gugur?`)) return;
      body = { type: 'double_wo' };
    } else if (a === 'clear') {
      if (!confirm(`Batalkan hasil ${NA} vs ${NB}?`)) return;
      path = 'clear'; body = {};
    }
    const note = card.querySelector('[data-note]'); if (note && note.value.trim() && body.type) body.note = note.value.trim();
    b.disabled = true;
    try { await api(`/api/admin/matches/${id}/${path}`, { method: 'POST', body }); toast(path === 'clear' ? 'Hasil dibatalkan.' : 'Hasil tersimpan.'); reload(); }
    catch (err) { b.disabled = false; toast(err.message, 5000); }
  };
}

function inputCard(m) {
  const NA = esc(m.a.name); const NB = esc(m.b.name);
  return `<article class="mcard" data-id="${m.id}">
    <div class="mc-head"><span>${esc(m.rname)}${m.stage === 'ko' ? ` · Laga ${m.no}` : ''}</span>${m.deadline ? `<span>batas ${esc(fmtDate(m.deadline, false))}</span>` : ''}</div>
    <div class="single"><span class="pn">${NA}</span><input data-sa type="number" min="0" max="99" inputmode="numeric" aria-label="Skor ${NA}"><span class="dash">–</span><input data-sb type="number" min="0" max="99" inputmode="numeric" aria-label="Skor ${NB}"><span class="pn r">${NB}</span></div>
    <input data-note class="note-in" maxlength="200" placeholder="Catatan (opsional, tampil di publik)">
    <div class="t-actions"><button type="button" class="btn sm" data-a="save">Simpan skor</button><button type="button" class="btn sm alt" data-a="ocr">📷 Baca dari screenshot</button><button type="button" class="btn sm alt" data-a="wo-a">WO: ${NA} menang</button><button type="button" class="btn sm alt" data-a="wo-b">WO: ${NB} menang</button><button type="button" class="btn sm ghost-d" data-a="dwo">WO ganda</button></div>
  </article>`;
}

function doneCard(m, canClear) {
  const sc = m.status === 'double_wo' ? 'WO ganda' : m.score_a != null ? `${m.score_a} – ${m.score_b}` : 'WO';
  return `<article class="mcard done" data-id="${m.id}">
    <div class="mc-head"><span>${esc(m.rname)}</span></div>
    <div class="mc-res"><span class="${m.winner === 'a' ? 'w' : ''}">${esc(m.a ? m.a.name : '—')}</span><b>${esc(sc)}</b><span class="${m.winner === 'b' ? 'w' : ''}">${esc(m.b ? m.b.name : '—')}</span></div>
    ${m.note ? `<div class="mnote">${esc(m.note)}</div>` : ''}
    ${canClear && !String(m.note || '').startsWith('Lolos otomatis') ? '<div class="t-actions"><button type="button" class="btn sm alt" data-a="clear">Batalkan hasil</button></div>' : ''}
  </article>`;
}
