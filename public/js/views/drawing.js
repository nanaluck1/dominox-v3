// Menu Drawing (admin): acak pasangan → bagi grup → kunci & buat jadwal
import { api } from '../api.js';
import { $, esc, toast, fmtDate, loading } from '../ui.js';
import { openShare } from '../share.js';

const STEP = { none: 1, paired: 2, grouped: 3, locked: 4, ko: 4 };
const SEP = { club: 'Klub saja', club_dom: 'Klub; bila kosong pakai domisili', none: 'Tidak dipisah (acak murni)' };
const SEP_HINT = { club: 'dari klub yang sama', club_dom: 'dari klub yang sama (atau domisili sama bila klub kosong)', none: '— (tidak ada pemisahan)' };

export async function renderDrawing(app, ctx, tid) {
  loading(app);
  const { tournaments } = await api('/api/admin/tournaments');
  const usable = tournaments.filter((t) => !t.archived && ['draft', 'registration', 'ongoing'].includes(t.status));
  if (!tid) {
    const pick = usable.find((t) => t.status === 'ongoing') || usable.find((t) => t.status === 'registration') || usable[0];
    if (pick) { location.replace('#/drawing/' + pick.id); return; }
    app.innerHTML = '<section class="page-head"><h1>Drawing</h1></section><div class="empty card"><b>Belum ada turnamen aktif</b></div>';
    return;
  }
  const s = await api(`/api/admin/tournaments/${tid}/drawing`);
  draw(app, ctx, tid, usable, s);
}

function draw(app, ctx, tid, usable, s) {
  const A = ctx.isAdmin;
  const step = STEP[s.draw_status] || 1;
  const locked = s.draw_status === 'locked' || s.draw_status === 'ko';
  const byGroup = (gid) => s.pairs.filter((p) => p.group_id === gid);
  const pairLine = (p, opts = {}) => `
    <li class="pair${opts.sel ? ' sel' : ''}" data-pair="${p.id}">
      <span class="nm"><b>${esc(p.name)}</b><small>${p.players.map((x) => esc(x.account_name)).join(' / ')}</small></span>
      ${opts.actions || ''}
    </li>`;

  app.innerHTML = `
  <section class="page-head"><h1>Drawing</h1>${s.pairs.length ? '<button type="button" class="btn sm ok" id="drShare">📲 Bagikan hasil drawing</button>' : ''}</section>
  <div class="field"><label for="drT">Turnamen</label><select id="drT">${usable.map((t) => `<option value="${t.id}"${t.id === tid ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select></div>
  <ol class="steps">
    <li class="${step > 1 ? 'done' : 'now'}">Acak pasangan</li>
    <li class="${step > 2 ? 'done' : step === 2 ? 'now' : ''}">Bagi grup</li>
    <li class="${step > 3 ? 'done' : step === 3 ? 'now' : ''}">Kunci &amp; jadwal</li>
  </ol>
  ${s.reg_open ? '<div class="note">⚠️ Pendaftaran masih <b>dibuka</b>. Sebaiknya mulai turnamen (status Berjalan) dulu agar tidak ada pendaftar baru setelah diacak.</div>' : ''}

  <section class="card">
    <div class="page-head"><h2 class="h2">1. Pasangan <small class="muted">${s.pairs.length} pasangan</small></h2>
      ${A && !locked ? `<button type="button" class="btn sm" id="btnPair">${s.pairs.length ? '🔀 Acak ulang semua' : '🔀 Acak pasangan'}</button>` : ''}</div>
    ${A && !locked ? `<div class="field row-inline"><label for="drSep" class="small"><b>Pisahkan berdasarkan</b></label>
      <select id="drSep" class="inline-sel">${Object.entries(SEP).map(([k, l]) => `<option value="${k}"${k === s.sep ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
      <p class="small muted">Pemain ${SEP_HINT[s.sep]} diusahakan tidak dipasangkan &amp; disebar ke grup berbeda.</p>` : ''}
    <p class="small muted">Diacak dari <b>${s.eligible_count}</b> pemain utama${s.unpaid.length ? ' yang sudah lunas' : ''}.</p>
    ${s.unpaid.length ? `<div class="note"><b>${s.unpaid.length} pemain utama belum lunas</b> tidak ikut diacak: ${s.unpaid.map((r) => esc(r.nickname)).join(', ')}. Tandai lunas/gratis di menu Pendaftar, atau jadikan cadangan.</div>` : ''}
    ${s.unpaired.length && (s.pairs.length || !A) ? `<div class="note"><div>⚠️ <b>Belum berpasangan (${s.unpaired.length}):</b> ${s.unpaired.map((r) => `${esc(r.nickname)}${r.club ? ' (' + esc(r.club) + ')' : ''}`).join(', ')}${s.unpaired.length % 2 ? ' — jumlah ganjil, jadikan 1 pemain cadangan atau naikkan 1 cadangan.' : ''}</div></div>` : ''}
    ${A && step < 3 && s.unpaired.length >= 2 ? `
      <details class="fold"${s.pairs.some((p) => p.manual) ? ' open' : ''}><summary>✋ Atur pasangan manual</summary>
        <p class="small muted">Ketuk 2 pemain untuk dijadikan satu pasangan. Sisanya bisa diacak dengan tombol di bawah.</p>
        <div class="pick-grid" id="manList">${s.unpaired.map((r) => `<button type="button" class="pl" data-man="${r.id}">${esc(r.nickname)}<small>${esc(r.club || r.domicile || r.account_name)}</small></button>`).join('')}</div>
        ${s.pairs.length ? '<div class="t-actions"><button type="button" class="btn sm" id="btnPairRest">🔀 Acak sisa pemain (pasangan manual tetap)</button></div>' : ''}
      </details>` : ''}
    ${s.pairs.length && step < 3 ? `
      ${A && !locked ? '<p class="small muted">Tukar pemain: ketuk satu pemain, lalu ketuk pemain di pasangan lain.</p>' : ''}
      <ol class="pairs" id="pairList">${s.pairs.map((p, i) => `
        <li class="pair"><span class="no">${i + 1}</span><span class="nm">${p.players.map((x) => `<button type="button" class="pl" data-reg="${x.id}" ${A && !locked ? '' : 'disabled'}>${esc(x.nickname)}<small>${esc(x.club || x.account_name)}</small></button>`).join('<span class="sep">/</span>')}</span>
          ${p.manual ? '<span class="status st-draft">manual</span>' : ''}${p.same ? `<span class="status st-cancel" title="Satu klub/domisili">⚠ sama</span>` : ''}
          ${A && !locked && step < 3 ? `<button type="button" class="btn sm ghost-d" data-unpair="${p.id}" title="Pisahkan pasangan">✕</button>` : ''}</li>`).join('')}</ol>` : ''}
  </section>

  ${step >= 2 ? `
  <section class="card">
    <div class="page-head"><h2 class="h2">2. Grup ${s.groups.length ? `<small class="muted">${s.groups.length} grup</small>` : ''}</h2></div>
    ${A && !locked ? `<form id="grpForm" class="row-inline">
      <label for="grpN" class="small"><b>Jumlah grup</b></label>
      <input id="grpN" name="count" type="number" min="1" max="64" inputmode="numeric" value="${s.groups.length || Math.max(1, Math.round(s.pairs.length / 4))}" class="inline-num">
      <button class="btn sm" type="submit">${s.groups.length ? '🔀 Acak ulang grup' : '🔀 Bagi grup acak'}</button>
      <small class="muted">± ${s.pairs.length ? (s.pairs.length / Math.max(1, s.groups.length || Math.round(s.pairs.length / 4))).toFixed(1) : 0} pasangan per grup</small>
    </form>` : ''}
    ${s.groups.length ? `<div class="groups">${s.groups.map((g) => `
      <div class="group">
        <div class="gh"><b>${esc(g.name)}</b><small class="muted">${byGroup(g.id).length} pasangan</small></div>
        <ul>${byGroup(g.id).map((p) => pairLine(p, { actions: A && !locked ? `<select class="mv" data-pair="${p.id}" aria-label="Pindah ke grup"><option value="">Pindah…</option>${s.groups.filter((x) => x.id !== g.id).map((x) => `<option value="${x.id}">→ ${esc(x.name)}</option>`).join('')}</select>` : '' })).join('')}</ul>
        ${A ? `<div class="wa"><input type="url" class="waIn" data-g="${g.id}" placeholder="Link grup WA ${esc(g.name)}" value="${esc(g.wa_link || '')}"><button type="button" class="btn sm alt waSave" data-g="${g.id}">Simpan</button></div>` : ''}
      </div>`).join('')}</div>
      ${s.size_warn ? `<div class="note">ℹ️ Ukuran grup tidak sama (${s.size_warn.map((x) => `${x.groups} grup isi ${x.size}`).join(', ')}). Peringkat 3 terbaik dihitung <b>tanpa hasil melawan juru kunci</b> grup yang lebih besar, agar jumlah laga sama.</div>` : ''}
      ${s.group_warn.length ? `<div class="note">⚠️ Masih ada klub/domisili sama dalam satu grup: ${s.group_warn.map((g) => `<b>${esc(g.group)}</b> (${g.dup.map((x) => `${esc(x.key)} ×${x.n}`).join(', ')})`).join('; ')}. Pindah/tukar pasangan bila perlu.</div>` : ''}
      ${A && !locked ? '<p class="small"><button type="button" class="btn link" id="btnUngroup">Hapus pembagian grup (pasangan tetap)</button></p>' : ''}
      <p class="small muted">Link grup WA hanya terlihat oleh peserta grup itu di kotak “Pendaftaran saya”, tidak tampil di halaman publik.</p>` : ''}
  </section>` : ''}

  ${step >= 3 ? `
  <section class="card">
    <h2 class="h2">3. Kunci &amp; jadwal fase grup</h2>
    ${locked
      ? `<p class="ok-text"><b>Drawing terkunci.</b> ${s.match_count} pertandingan grup sudah dibuat${s.group_deadline ? `, batas waktu ${esc(fmtDate(s.group_deadline))}` : ''}. Grup &amp; jadwal tampil di halaman publik.</p>
         ${A && !s.played ? '<div class="t-actions"><button type="button" class="btn sm alt" id="btnUnlock">Buka kunci (hapus jadwal)</button></div>' : ''}
         ${s.played ? '<p class="small muted">Sudah ada hasil pertandingan, drawing tidak bisa diubah lagi.</p>' : ''}`
      : `<p class="small muted">Setelah dikunci, setiap pasangan bertemu sekali dengan pasangan lain di grupnya. ${s.group_deadline ? `Batas waktu fase grup: <b>${esc(fmtDate(s.group_deadline))}</b>.` : 'Batas waktu fase grup bisa diatur di menu Fase Grup.'}</p>
         ${A ? '<button type="button" class="btn" id="btnLock">🔒 Kunci drawing &amp; buat jadwal</button>' : ''}`}
  </section>` : ''}

  ${locked ? `
  <section class="card">
    <h2 class="h2">Pemain pengganti ${s.subs.length ? `<small class="muted">${s.subs.length} penggantian</small>` : ''}</h2>
    ${s.subs.length ? `<ul class="small">${s.subs.map((x) => `<li><b>${esc(x.new_name)}</b> menggantikan ${esc(x.old_name)} di ${esc(x.pair_name)} — <span class="muted">${esc(x.reason)}</span></li>`).join('')}</ul>` : ''}
    <p class="small muted">Pengganti meneruskan hasil pasangan dan mendapat poin Juara Umum sesuai posisi akhir pasangan. Pemain yang digantikan hanya mendapat poin "ikut".</p>
    ${A && s.status === 'ongoing' ? `<form id="subForm" class="form" novalidate>
      <div class="field"><label for="subOld">Pemain yang diganti</label><select id="subOld" required><option value="">Pilih…</option>${s.pairs.map((p) => p.players.map((x, i) => `<option value="${p.id}|${i + 1}">${esc(x.nickname)} (${esc(x.account_name)}) — ${esc(p.name)}</option>`).join('')).join('')}</select></div>
      <div class="field"><label for="subNew">Pengganti</label><select id="subNew"><option value="">— Pemain baru (isi di bawah) —</option>${s.free.map((r) => `<option value="${r.id}">${esc(r.nickname)} (${esc(r.account_name)})${r.is_reserve ? ' · cadangan' : ''}</option>`).join('')}</select></div>
      <div class="row2" id="subNewFields">
        <div class="field"><label for="subNick">Nama panggilan</label><input id="subNick" maxlength="40"></div>
        <div class="field"><label for="subAcc">Akun HGI</label><input id="subAcc" maxlength="60"></div>
      </div>
      <div class="field"><label for="subWhy">Alasan *</label><input id="subWhy" maxlength="200" placeholder="mis. berhalangan, sakit"></div>
      <div class="msg"></div><div class="form-actions"><button class="btn" type="submit">Ganti Pemain</button></div>
    </form>` : ''}
  </section>` : ''}

  ${A && s.pairs.length && !s.played ? '<p class="small"><button type="button" class="btn link" id="btnResetAll">Reset semua drawing (hapus pasangan &amp; grup)</button></p>' : ''}`;

  $('drT').onchange = () => { location.hash = '#/drawing/' + $('drT').value; };
  if ($('drShare')) $('drShare').onclick = () => openShare(tid, { kind: 'drawing' });
  if (!A) return;

  const run = async (path, body, msg, confirmText) => {
    if (confirmText && !confirm(confirmText)) return;
    try {
      const out = await api(`/api/admin/tournaments/${tid}/drawing/${path}`, { method: 'POST', body: body || {} });
      if (out.notice) toast((msg ? msg + ' ' : '') + out.notice, 6000); else if (msg) toast(msg);
      draw(app, ctx, tid, usable, out);
    } catch (err) { toast(err.message, 5000); }
  };

  if ($('btnPair')) $('btnPair').onclick = () => run('pair', {}, 'Pasangan diacak.', s.pairs.length ? `Acak ulang SEMUA pasangan?${s.pairs.some((p) => p.manual) ? ' Pasangan manual ikut diacak.' : ''} Grup yang sudah dibagi akan dihapus.` : null);
  if ($('btnPairRest')) $('btnPairRest').onclick = () => run('pair', { keep_manual: true }, 'Sisa pemain diacak.', 'Acak semua pemain yang bukan pasangan manual?');
  if ($('drSep')) $('drSep').onchange = () => run('settings', { sep: $('drSep').value }, 'Pengaturan pemisahan disimpan. Berlaku saat acak berikutnya.');
  if ($('btnUngroup')) $('btnUngroup').onclick = () => run('reset', { stage: 'ungroup' }, 'Pembagian grup dihapus.', 'Hapus pembagian grup? Pasangan tetap.');
  let man = null;
  if ($('manList')) $('manList').onclick = (e) => {
    const b = e.target.closest('[data-man]'); if (!b) return;
    if (!man) { man = b; b.classList.add('sel'); return; }
    if (man === b) { b.classList.remove('sel'); man = null; return; }
    const a = man; man = null;
    run('manual-pair', { reg_a: a.dataset.man, reg_b: b.dataset.man }, 'Pasangan dibuat.');
  };
  app.querySelectorAll('[data-unpair]').forEach((b) => { b.onclick = () => run('unpair', { pair_id: b.dataset.unpair }, 'Pasangan dipisahkan.'); });
  if ($('btnLock')) $('btnLock').onclick = () => run('lock', {}, 'Drawing dikunci. Jadwal fase grup dibuat.', 'Kunci drawing dan buat jadwal pertandingan grup?\n\nGrup & jadwal langsung tampil di halaman publik.');
  if ($('btnUnlock')) $('btnUnlock').onclick = () => run('reset', { stage: 'groups' }, 'Kunci dibuka. Jadwal dihapus.', 'Buka kunci drawing? Jadwal pertandingan grup akan dihapus.');
  if ($('btnResetAll')) $('btnResetAll').onclick = () => run('reset', { stage: 'all' }, 'Drawing direset.', 'Reset SEMUA drawing? Pasangan, grup dan jadwal akan dihapus.');
  if ($('grpForm')) $('grpForm').onsubmit = (e) => { e.preventDefault(); run('groups', { count: $('grpN').value }, 'Grup dibagi acak.', s.groups.length ? 'Acak ulang grup?' : null); };

  if ($('subForm')) {
    $('subNew').onchange = () => { $('subNewFields').hidden = !!$('subNew').value; };
    $('subForm').onsubmit = (e) => {
      e.preventDefault();
      const [pair_id, slot] = $('subOld').value.split('|');
      if (!pair_id) return toast('Pilih pemain yang diganti.');
      const body = { pair_id, slot: Number(slot), reason: $('subWhy').value };
      if ($('subNew').value) body.new_reg_id = $('subNew').value; else { body.nickname = $('subNick').value; body.account_name = $('subAcc').value; }
      run('substitute', body, 'Pemain diganti.', `Ganti ${$('subOld').selectedOptions[0].textContent}?`);
    };
  }

  // Tukar pemain: pilih dua pemain dari pasangan berbeda
  let picked = null;
  const list = $('pairList');
  if (list) list.onclick = (e) => {
    const b = e.target.closest('button.pl'); if (!b) return;
    if (!picked) { picked = b; b.classList.add('sel'); return; }
    if (picked === b) { b.classList.remove('sel'); picked = null; return; }
    const a = picked; picked = null; a.classList.remove('sel');
    run('swap-players', { reg_a: a.dataset.reg, reg_b: b.dataset.reg }, 'Pemain ditukar.');
  };
  app.querySelectorAll('select.mv').forEach((sel) => {
    sel.onchange = () => { if (sel.value) run('move-pair', { pair_id: sel.dataset.pair, group_id: sel.value }, 'Pasangan dipindah.'); };
  });
  app.querySelectorAll('.waSave').forEach((b) => {
    b.onclick = async () => {
      const inp = app.querySelector(`.waIn[data-g="${b.dataset.g}"]`);
      try { await api(`/api/admin/groups/${b.dataset.g}`, { method: 'PUT', body: { wa_link: inp.value } }); toast('Link grup WA disimpan.'); }
      catch (err) { toast(err.message, 5000); }
    };
  });
}
