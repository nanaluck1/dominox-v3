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
  const A = ctx.isAdmin; const canEdit = ko.status === 'ongoing'; const bo3 = ko.ko_mode === 'bo3';
  const all = ko.exists ? [...ko.rounds.flatMap((r) => r.matches.map((m) => ({ ...m, rname: r.name }))), ...(ko.third ? [{ ...ko.third, rname: 'Perebutan Juara 3' }] : [])] : [];
  const todo = all.filter((m) => m.status === 'ready');
  const done = all.filter((m) => DONE.includes(m.status) && m.a && m.b && !String(m.note || '').startsWith('Bye'));
  const hasDl = Object.values(ko.deadlines_by_teams || {}).some(Boolean);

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
` : `
  <div class="sum-row">
    <div><b>${ko.done}/${ko.total}</b><span>Laga selesai</span></div>
    <div><b>${ko.size}</b><span>Tim di bagan</span></div>
    <div><b>${bo3 ? 'Best of 3' : '1 set'}</b><span>Sistem laga</span></div>
  </div>
  ${ko.complete ? `<section class="card"><h2 class="h2">🏆 Juara</h2>${podiumHtml(ko)}${t && t.status === 'ongoing' && A ? '<p class="small muted">Semua laga selesai. Ubah status turnamen menjadi <b>Selesai</b> di menu Turnamen.</p>' : ''}</section>` : ''}
  ${canEdit ? `<section class="card ko-input"><h2 class="h2">Input hasil <small class="muted">${todo.length} laga siap main</small></h2>
    <div class="toolbar">
      <input id="koQ" type="search" placeholder="Cari nama pasangan / akun…" autocomplete="off">
      <div class="row-inline">
        <select id="koR" aria-label="Babak"><option value="all">Semua babak</option>${ko.rounds.map((r) => `<option value="${esc(r.name)}">${esc(r.name)}</option>`).join('')}${ko.third ? '<option value="Perebutan Juara 3">Perebutan Juara 3</option>' : ''}</select>
        <div class="chips" id="koF"><button type="button" class="chip on" data-f="todo">Siap main (${todo.length})</button><button type="button" class="chip" data-f="done">Selesai (${done.length})</button><button type="button" class="chip" data-f="all">Semua</button></div>
      </div>
    </div>
    ${bo3 ? '<p class="small muted">Best of three: menang 2 set lebih dulu. Kolom set 3 terbuka bila set 1 &amp; 2 berakhir 1–1.</p>' : ''}
    <div id="koList"></div></section>` : ''}
  ${canEdit ? '<div id="repPanel"></div>' : ''}
  <section class="card"><h2 class="h2">Bagan <small class="muted">ketuk laga untuk input</small></h2><div id="koBr">${bracketHtml(ko)}</div></section>
  ${!canEdit && done.length ? `<section class="card"><h2 class="h2">Hasil</h2>${done.map((m) => doneCard(m, false)).join('')}</section>` : ''}
  ${A && (!ko.done || ko.done === all.filter((m) => String(m.note || '').startsWith('Bye')).length) ? '<p class="small"><button type="button" class="btn link" id="koDel">Hapus bagan (buat ulang)</button></p>' : ''}`}
  ${A && ko.bracket_size >= 2 ? `<details class="card dl-fold"${hasDl ? '' : ' open'}><summary><b>⏳ Batas waktu tiap babak</b><small class="muted">${hasDl ? 'sudah diatur · ketuk untuk ubah' : 'belum diatur'}</small></summary><form class="dl-card" id="dlTeams">
    ${(() => { const out = []; for (let k = ko.bracket_size; k >= 2; k /= 2) out.push(k); return out; })().map((k) => `
      <div class="dl-row"><label for="dt${k}">${k === 2 ? 'Final &amp; Juara 3' : k === 4 ? 'Semifinal' : k === 8 ? 'Perempat final' : k + ' besar'}</label>
        <input id="dt${k}" name="${k}" type="datetime-local" value="${toLocalInput((ko.deadlines_by_teams || {})[k])}"></div>`).join('')}
    <div class="dl-foot"><small class="muted">${ko.exists ? 'Berlaku untuk laga yang belum selesai.' : `Bagan ${ko.bracket_size} tim · dipasang otomatis saat bagan dibuat.`} Tampil di halaman publik &amp; pengingat WA.</small><button class="btn sm" type="submit">Simpan</button></div>
  </form></details>` : ''}`;

  $('koT').onchange = () => { location.hash = '#/gugur/' + $('koT').value; };
  let filter = 'todo'; let rsel = 'all'; let q = '';
  const hay = (m) => [m.a && m.a.name, m.b && m.b.name, ...((m.a && m.a.accounts) || []), ...((m.b && m.b.accounts) || []), m.rname].filter(Boolean).join(' ').toLowerCase();
  const draw = () => {
    if (!$('koList')) return;
    const rows = all.filter((m) => m.a && m.b && !String(m.note || '').startsWith('Bye'))
      .filter((m) => filter === 'all' || (filter === 'done' ? DONE.includes(m.status) : m.status === 'ready'))
      .filter((m) => rsel === 'all' || m.rname === rsel)
      .filter((m) => !q || hay(m).includes(q));
    $('koList').innerHTML = rows.length ? rows.map((m) => (m.status === 'ready' ? inputCard(m, bo3) : doneCard(m, A))).join('')
      : `<p class="muted">${q ? 'Tidak ada laga yang cocok.' : filter === 'todo' ? 'Tidak ada laga yang siap dimainkan saat ini.' : 'Tidak ada laga.'}</p>`;
  };
  if ($('koQ')) {
    $('koQ').oninput = () => { q = $('koQ').value.trim().toLowerCase(); if (q && filter === 'todo' && !all.some((m) => m.status === 'ready' && hay(m).includes(q))) { filter = 'all'; $('koF').querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c.dataset.f === 'all')); } draw(); };
    $('koR').onchange = () => { rsel = $('koR').value; draw(); };
    $('koF').onclick = (e) => { const b = e.target.closest('button[data-f]'); if (!b) return; filter = b.dataset.f; $('koF').querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === b)); draw(); };
    draw();
  }
  // Ketuk laga di bagan → lompat ke kartu input laga itu
  if ($('koBr') && $('koList')) $('koBr').onclick = (e) => {
    const bm = e.target.closest('[data-mid]'); if (!bm) return;
    const m = all.find((x) => x.id === bm.dataset.mid); if (!m || !m.a || !m.b) return;
    filter = 'all'; rsel = 'all'; q = ''; $('koQ').value = ''; $('koR').value = 'all';
    $('koF').querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c.dataset.f === 'all')); draw();
    const card = $('koList').querySelector(`[data-id="${m.id}"]`);
    if (card) { card.scrollIntoView({ behavior: 'smooth', block: 'center' }); card.classList.add('flash'); setTimeout(() => card.classList.remove('flash'), 1600); const i = card.querySelector('input'); if (i) setTimeout(() => i.focus({ preventScroll: true }), 400); }
  };
  if ($('dlTeams')) $('dlTeams').onsubmit = async (e) => {
    e.preventDefault();
    const by_teams = {}; new FormData($('dlTeams')).forEach((v, k) => { if (v) by_teams[k] = v; });
    try { await api(`/api/admin/tournaments/${tid}/ko-deadlines`, { method: 'PUT', body: { by_teams } }); toast('Batas waktu disimpan.'); reload(); } catch (err) { toast(err.message, 5000); }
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
  app.oninput = (e) => { const c = e.target.closest('.mcard'); if (c && bo3) syncSet3(c); };
  app.onclick = async (e) => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    const card = b.closest('[data-id]'); const id = card.dataset.id;
    const m = all.find((x) => x.id === id); const a = b.dataset.a;
    const NA = m.a ? m.a.name : '?'; const NB = m.b ? m.b.name : '?';
    let body; let path = 'result';
    if (a === 'save') {
      if (bo3) {
        const v = setVals(card);
        const n = isSplit(v) ? 3 : 2;
        if (v.slice(0, n).some(([x, y]) => x === '' || y === '')) return toast(n === 3 ? 'Skor 1–1: isi juga set 3.' : 'Isi skor set 1 dan set 2.');
        body = { type: 'score', sets: v.slice(0, n).map(([x, y]) => [+x, +y]) };
      } else {
        const sa = card.querySelector('[data-sa]').value; const sb = card.querySelector('[data-sb]').value;
        if (sa === '' || sb === '') return toast('Isi skor kedua pasangan.');
        body = { type: 'score', score_a: +sa, score_b: +sb };
      }
      if (card.dataset.room) body.room_no = card.dataset.room;
    } else if (a === 'ocr') {
      try {
        const r = await pickAndRead([...((m.a && m.a.accounts) || []), ...NA.split(' / ')], [...((m.b && m.b.accounts) || []), ...NB.split(' / ')]);
        if (bo3) { // isi set pertama yang masih kosong
          const v = setVals(card); const k = v.findIndex(([x, y]) => x === '' && y === '');
          const i = k < 0 ? 0 : k;
          card.querySelector(`[data-s="${i}a"]`).value = r.a; card.querySelector(`[data-s="${i}b"]`).value = r.b; syncSet3(card);
        } else { card.querySelector('[data-sa]').value = r.a; card.querySelector('[data-sb]').value = r.b; }
        if (r.room && !card.dataset.room) card.dataset.room = r.room;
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

// Best of three: nilai [a, b] tiap set (string), set 3 dipakai bila set 1 & 2 berakhir 1–1
function setVals(card) { return [0, 1, 2].map((i) => [card.querySelector(`[data-s="${i}a"]`).value, card.querySelector(`[data-s="${i}b"]`).value]); }
function isSplit(v) {
  const w = v.slice(0, 2).map(([x, y]) => (x === '' || y === '' || x === y ? null : Number(x) > Number(y)));
  return w[0] !== null && w[1] !== null && w[0] !== w[1];
}
function syncSet3(card) {
  const on = isSplit(setVals(card));
  card.querySelectorAll('[data-s3]').forEach((el) => { el.disabled = !on; el.placeholder = on ? '' : '–'; if (!on) el.value = ''; });
}
export function setsText(m) {
  return m.sets && m.sets.length ? m.sets.map((x) => x.join('-')).join(' · ') : '';
}

function inputCard(m, bo3 = false) {
  const NA = esc(m.a.name); const NB = esc(m.b.name);
  const inp = (k, label, s3 = false) => `<input data-s="${k}"${s3 ? ' data-s3 disabled placeholder="–"' : ''} type="number" min="0" max="99" inputmode="numeric" aria-label="${label}">`;
  const scores = bo3
    ? `<div class="sets sets3"><span></span><small>Set 1</small><small>Set 2</small><small>Set 3</small>
        <span class="pn">${NA}</span>${inp('0a', NA + ' set 1')}${inp('1a', NA + ' set 2')}${inp('2a', NA + ' set 3', true)}
        <span class="pn">${NB}</span>${inp('0b', NB + ' set 1')}${inp('1b', NB + ' set 2')}${inp('2b', NB + ' set 3', true)}</div>`
    : `<div class="single"><span class="pn">${NA}</span><input data-sa type="number" min="0" max="99" inputmode="numeric" aria-label="Skor ${NA}"><span class="dash">–</span><input data-sb type="number" min="0" max="99" inputmode="numeric" aria-label="Skor ${NB}"><span class="pn r">${NB}</span></div>`;
  return `<article class="mcard" data-id="${m.id}">
    <div class="mc-head"><span>${esc(m.rname)}${m.stage === 'ko' ? ` · Laga ${m.no}` : ''}</span>${m.deadline ? `<span>batas ${esc(fmtDate(m.deadline, false))}</span>` : ''}</div>
    ${scores}
    <input data-note class="note-in" maxlength="200" placeholder="Catatan (opsional, tampil di publik)">
    <div class="t-actions"><button type="button" class="btn sm" data-a="save">Simpan skor</button><button type="button" class="btn sm alt" data-a="ocr">📷 Baca dari screenshot</button><button type="button" class="btn sm alt" data-a="wo-a">WO: ${NA} menang</button><button type="button" class="btn sm alt" data-a="wo-b">WO: ${NB} menang</button><button type="button" class="btn sm ghost-d" data-a="dwo">WO ganda</button></div>
  </article>`;
}

function doneCard(m, canClear) {
  const sc = m.status === 'double_wo' ? 'WO ganda' : m.score_a != null ? `${m.score_a} – ${m.score_b}` : 'WO';
  return `<article class="mcard done" data-id="${m.id}">
    <div class="mc-head"><span>${esc(m.rname)}</span></div>
    <div class="mc-res"><span class="${m.winner === 'a' ? 'w' : ''}">${esc(m.a ? m.a.name : '—')}</span><b>${esc(sc)}</b><span class="${m.winner === 'b' ? 'w' : ''}">${esc(m.b ? m.b.name : '—')}</span></div>
    ${m.sets && m.status === 'finished' ? `<div class="mc-sets">${esc(setsText(m))}</div>` : ''}
    ${m.note ? `<div class="mnote">${esc(m.note)}</div>` : ''}
    ${canClear && !String(m.note || '').startsWith('Lolos otomatis') ? '<div class="t-actions"><button type="button" class="btn sm alt" data-a="clear">Batalkan hasil</button></div>' : ''}
  </article>`;
}
