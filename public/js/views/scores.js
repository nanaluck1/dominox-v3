// Menu Skor (admin/operator): input hasil cepat fase grup + klasemen
import { api } from '../api.js';
import { toLocalInput, $, esc, toast, fmtDate, loading, standingsTable, bestTable } from '../ui.js';
import { openShare } from '../share.js';
import { renderReportsPanel, pickAndRead } from './reports-admin.js';

const DONE = ['finished', 'walkover', 'double_wo'];

export async function renderScores(app, ctx, tid) {
  loading(app);
  const { tournaments } = await api('/api/admin/tournaments');
  const usable = tournaments.filter((t) => !t.archived && ['ongoing', 'completed'].includes(t.status));
  if (!tid) {
    const pick = usable.find((t) => t.status === 'ongoing') || usable[0];
    if (pick) { location.replace('#/skor/' + pick.id); return; }
    app.innerHTML = '<section class="page-head"><h1>Fase Grup</h1></section><div class="empty card"><b>Belum ada turnamen berjalan</b><p class="muted">Mulai turnamen dan kunci drawing dulu.</p></div>';
    return;
  }
  const t = tournaments.find((x) => x.id === tid);
  const d = await api(`/api/admin/tournaments/${tid}/matches`);
  let filter = 'todo'; let gsel = 'all'; let q = '';

  app.innerHTML = `
  <section class="page-head"><h1>Fase Grup</h1>${d.draw_status === 'locked' || d.draw_status === 'ko' ? '<button type="button" class="btn sm ok" id="scShare">📲 Bagikan Grup ke WA</button>' : ''}</section>
  <div class="field"><label for="scT">Turnamen</label><select id="scT">${usable.map((x) => `<option value="${x.id}"${x.id === tid ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
  ${ctx.isAdmin && t && t.format !== 'knockout' ? `<form class="card dl-card" id="gdlForm">
    <b class="dl-title">⏳ Batas waktu fase grup</b>
    <div class="dl-row"><label for="gdl">Fase grup</label><input id="gdl" type="datetime-local" value="${toLocalInput((t.online || {}).group_deadline)}"></div>
    <div class="dl-foot"><small class="muted">Berlaku untuk laga grup yang belum selesai. Tampil di halaman publik &amp; pengingat WA.</small><button class="btn sm" type="submit">Simpan</button></div>
  </form>` : ''}
  ${d.draw_status !== 'locked' && d.draw_status !== 'ko' ? '<div class="empty card"><b>Drawing belum dikunci</b><p class="muted">Kunci drawing di menu Drawing untuk membuat jadwal.</p></div>' : `
  <div class="sum-row">
    <div><b>${d.done}/${d.total}</b><span>Laga selesai</span></div>
    <div><b>${d.total - d.done}</b><span>Belum ada hasil</span></div>
    <div><b>${d.group_mode === 'two_sets' ? '2 set' : '1 set'}</b><span>Format grup</span></div>
  </div>
  ${t && t.status !== 'ongoing' ? '<div class="note">Turnamen tidak berstatus Berjalan — skor tidak bisa diubah.</div>' : ''}
  <div id="repPanel"></div>
  <section class="card">
    <div class="toolbar">
      <input id="scQ" type="search" placeholder="Cari nama pasangan…" autocomplete="off">
      <div class="row-inline">
        <select id="scG" aria-label="Grup"><option value="all">Semua grup</option>${d.groups.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join('')}</select>
        <div class="chips" id="scF"><button type="button" class="chip on" data-f="todo">Belum ada hasil</button><button type="button" class="chip" data-f="done">Selesai</button><button type="button" class="chip" data-f="all">Semua</button></div>
      </div>
    </div>
    <div id="scList"></div>
  </section>
  <section class="card">
    <h2 class="h2">Klasemen</h2>
    ${d.complete ? '<p class="ok-text small"><b>Fase grup selesai.</b> Tim yang lolos ditandai ✓.</p>' : '<p class="small muted">Klasemen sementara. Tim lolos ditentukan setelah semua laga grup selesai.</p>'}
    <div class="groups">${d.groups.map((g) => `<div class="group"><div class="gh"><b>${esc(g.name)}</b><small class="muted">${g.done}/${g.matches.length} laga</small></div>${standingsTable(g.standings, { twoSets: d.group_mode === 'two_sets', qualified: d.qualification && d.qualification.qualified })}</div>`).join('')}</div>
    ${bestTable(d.qualification || d.best_preview, { complete: !!d.qualification })}
    ${d.qualification && d.qualification.lot_needed && ctx.isAdmin && d.draw_status === 'locked' ? `<form class="card lot-card" id="lotForm">
      <b class="dl-title">🎲 Undian panitia</b>
      <p class="small">Tim berikut punya poin, selisih &amp; skor masuk <b>sama persis</b>. Lakukan undian (mis. lempar koin), lalu pilih <b>${d.qualification.lot_needed.slots} tim</b> yang lolos. Bagan dibuat otomatis setelah disimpan.</p>
      ${d.qualification.lot_needed.teams.map((x) => `<label class="check"><input type="checkbox" name="w" value="${x.id}"><span><b>${esc(x.name)}</b> <small class="muted">${esc(x.group)}</small></span></label>`).join('')}
      <div class="dl-foot"><small class="muted">Tercatat di log aktivitas.</small><button class="btn sm" type="submit">Simpan hasil undian</button></div>
    </form>` : ''}
  </section>`}`;
  $('scT').onchange = () => { location.hash = '#/skor/' + $('scT').value; };
  if ($('lotForm')) $('lotForm').onsubmit = async (e) => {
    e.preventDefault();
    const winners = [...$('lotForm').querySelectorAll('input[name=w]:checked')].map((x) => x.value);
    try { await api(`/api/admin/tournaments/${tid}/qualify-lot`, { method: 'PUT', body: { winners } }); toast('Hasil undian disimpan.'); renderScores(app, ctx, tid); }
    catch (err) { toast(err.message, 5000); }
  };
  if ($('gdlForm')) $('gdlForm').onsubmit = async (e) => {
    e.preventDefault();
    try { await api(`/api/admin/tournaments/${tid}/group-deadline`, { method: 'PUT', body: { deadline: $('gdl').value } }); toast($('gdl').value ? 'Batas waktu fase grup disimpan.' : 'Batas waktu fase grup dihapus.'); renderScores(app, ctx, tid); }
    catch (err) { toast(err.message, 5000); }
  };
  if ($('scShare')) $('scShare').onclick = () => openShare(tid, { kind: 'klasemen', group: gsel !== 'all' ? (d.groups.find((g) => g.id === gsel) || {}).name : null });
  if (d.draw_status !== 'locked' && d.draw_status !== 'ko') return;

  const pairName = Object.fromEntries(d.groups.flatMap((g) => g.pairs.map((p) => [p.id, p.name])));
  const pairAcc = Object.fromEntries(d.groups.flatMap((g) => g.pairs.map((p) => [p.id, [...(p.accounts || []), ...String(p.name).split(' / ')]])));
  if (t && t.status === 'ongoing') {
    const reload = async () => { const y = window.scrollY; await renderScores(app, ctx, tid); window.scrollTo(0, y); };
    renderReportsPanel($('repPanel'), tid, ctx, { onChange: reload, stages: ['group'] });
  }
  const canEdit = t && t.status === 'ongoing';
  const draw = () => {
    const rows = d.groups.filter((g) => gsel === 'all' || g.id === gsel).flatMap((g) => g.matches.map((m) => ({ ...m, gname: g.name })))
      .filter((m) => filter === 'all' || (filter === 'done' ? DONE.includes(m.status) : !DONE.includes(m.status)))
      .filter((m) => !q || `${pairName[m.pair_a]} ${pairName[m.pair_b]}`.toLowerCase().includes(q));
    $('scList').innerHTML = rows.length ? rows.map((m) => matchRow(m, pairName, d.group_mode, canEdit, ctx)).join('') : `<p class="muted">${filter === 'todo' ? 'Semua laga sudah ada hasil. 🎉' : 'Tidak ada laga.'}</p>`;
  };
  $('scQ').oninput = () => { q = $('scQ').value.trim().toLowerCase(); draw(); };
  $('scG').onchange = () => { gsel = $('scG').value; draw(); };
  $('scF').onclick = (e) => {
    const b = e.target.closest('button[data-f]'); if (!b) return;
    filter = b.dataset.f; $('scF').querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === b)); draw();
  };
  draw();

  $('scList').onclick = async (e) => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    const box = b.closest('.mcard'); const id = box.dataset.id;
    const m = d.groups.flatMap((g) => g.matches).find((x) => x.id === id);
    const A = pairName[m.pair_a]; const B = pairName[m.pair_b];
    const a = b.dataset.a;
    let body;
    if (a === 'save') {
      if (d.group_mode === 'two_sets') {
        const v = [...box.querySelectorAll('input[data-s]')].map((i) => i.value);
        if (v.some((x) => x === '')) return toast('Isi skor kedua set.');
        body = { type: 'score', sets: [[+v[0], +v[2]], [+v[1], +v[3]]] }; // urutan input: A set1, A set2, B set1, B set2
      } else {
        const sa = box.querySelector('[data-sa]').value; const sb = box.querySelector('[data-sb]').value;
        if (sa === '' || sb === '') return toast('Isi skor kedua pasangan.');
        body = { type: 'score', score_a: +sa, score_b: +sb };
      }
      const note = box.querySelector('[data-note]').value.trim(); if (note) body.note = note;
      if (box.dataset.room) body.room_no = box.dataset.room;
    } else if (a === 'ocr') {
      try {
        const r = await pickAndRead(pairAcc[m.pair_a] || [], pairAcc[m.pair_b] || []);
        if (d.group_mode === 'two_sets') {
          const ins = [...box.querySelectorAll('input[data-s]')]; const setIdx = ins[0].value === '' ? 0 : 1;
          ins[setIdx].value = r.a; ins[setIdx + 2].value = r.b;
        } else { box.querySelector('[data-sa]').value = r.a; box.querySelector('[data-sb]').value = r.b; }
        if (r.room) box.dataset.room = r.room;
        toast(`Terbaca ${A} ${r.a} – ${r.b} ${B}${r.room ? ' · kamar ' + r.room : ''}${r.nameOk ? '' : ' · ⚠ nama tidak terbaca jelas, cek posisi skor'}. Periksa lalu Simpan.`, 6000);
      } catch (err) { toast(err.message, 5000); }
      return;
    } else if (a === 'wo-a' || a === 'wo-b') {
      const winner = a === 'wo-a' ? A : B; const loser = a === 'wo-a' ? B : A;
      if (!confirm(`WO: ${winner} MENANG karena ${loser} tidak bermain?`)) return;
      body = { type: 'wo', winner: a === 'wo-a' ? 'a' : 'b' };
      const note = box.querySelector('[data-note]').value.trim(); if (note) body.note = note;
    } else if (a === 'dwo') {
      if (!confirm(`WO GANDA: ${A} dan ${B} sama-sama tidak bermain (keduanya kalah, 0 poin)?`)) return;
      body = { type: 'double_wo' };
      const note = box.querySelector('[data-note]').value.trim(); if (note) body.note = note;
    } else if (a === 'clear') {
      if (!confirm(`Batalkan hasil ${A} vs ${B}? Laga kembali belum ada hasil.`)) return;
    }
    b.disabled = true;
    try {
      if (a === 'clear') await api(`/api/admin/matches/${id}/clear`, { method: 'POST', body: {} });
      else await api(`/api/admin/matches/${id}/result`, { method: 'POST', body });
      toast(a === 'clear' ? 'Hasil dibatalkan.' : 'Hasil tersimpan.');
      const y = window.scrollY;
      await renderScores(app, ctx, tid);
      window.scrollTo(0, y);
    } catch (err) { b.disabled = false; toast(err.message, 5000); }
  };
}

function scoreText(m) {
  if (m.status === 'double_wo') return 'WO ganda';
  if (m.sets) return m.sets.map((s) => s.join('–')).join(', ');
  return `${m.score_a ?? '-'} – ${m.score_b ?? '-'}`;
}

function matchRow(m, pn, mode, canEdit, ctx) {
  const done = DONE.includes(m.status);
  const A = esc(pn[m.pair_a] || '?'); const B = esc(pn[m.pair_b] || '?');
  const head = `<div class="mc-head"><span>${esc(m.gname)} · Putaran ${m.round_no}</span>${m.deadline && !done ? `<span>batas ${esc(fmtDate(m.deadline, false))}</span>` : ''}</div>`;
  if (done) {
    return `<article class="mcard done" data-id="${m.id}">${head}
      <div class="mc-res"><span class="${m.winner === 'a' ? 'w' : ''}">${A}</span><b>${esc(scoreText(m))}</b><span class="${m.winner === 'b' ? 'w' : ''}">${B}</span></div>
      ${m.result_note || m.room_no || m.auto_ok ? `<div class="mnote">${m.auto_ok ? '<span class="status st-done">otomatis</span> ' : ''}${esc(m.result_note || '')}${m.room_no && !(m.result_note || '').includes(m.room_no) ? ' · kamar ' + esc(m.room_no) : ''}</div>` : ''}
      ${canEdit && ctx.isAdmin ? '<div class="t-actions"><button type="button" class="btn sm alt" data-a="clear">Batalkan hasil</button></div>' : ''}
    </article>`;
  }
  if (!canEdit) return `<article class="mcard" data-id="${m.id}">${head}<div class="mc-res"><span>${A}</span><b>vs</b><span>${B}</span></div></article>`;
  const inputs = mode === 'two_sets'
    ? `<div class="sets"><span></span><small>Set 1</small><small>Set 2</small>
        <span class="pn">${A}</span><input data-s type="number" min="0" max="99" inputmode="numeric" aria-label="${A} set 1"><input data-s type="number" min="0" max="99" inputmode="numeric" aria-label="${A} set 2">
        <span class="pn">${B}</span><input data-s type="number" min="0" max="99" inputmode="numeric" aria-label="${B} set 1"><input data-s type="number" min="0" max="99" inputmode="numeric" aria-label="${B} set 2"></div>`
    : `<div class="single"><span class="pn">${A}</span><input data-sa type="number" min="0" max="99" inputmode="numeric" aria-label="Skor ${A}"><span class="dash">–</span><input data-sb type="number" min="0" max="99" inputmode="numeric" aria-label="Skor ${B}"><span class="pn r">${B}</span></div>`;
  return `<article class="mcard" data-id="${m.id}">${head}
    ${inputs}
    <input data-note class="note-in" maxlength="200" placeholder="Catatan (opsional, tampil di publik)">
    <div class="t-actions">
      <button type="button" class="btn sm" data-a="save">Simpan skor</button>
      <button type="button" class="btn sm alt" data-a="ocr">📷 Baca dari screenshot</button>
      <button type="button" class="btn sm alt" data-a="wo-a">WO: ${A} menang</button>
      <button type="button" class="btn sm alt" data-a="wo-b">WO: ${B} menang</button>
      <button type="button" class="btn sm ghost-d" data-a="dwo">WO ganda</button>
    </div>
  </article>`;
}
