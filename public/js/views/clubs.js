// Menu Klub / Gardu (admin): setujui klub baru dari form daftar, tambah, ubah nama, gabung, hapus
import { api } from '../api.js';
import { $, esc, toast, loading } from '../ui.js';

export async function renderClubs(app, ctx) {
  loading(app);
  const d = await api('/api/admin/clubs');
  const A = ctx.isAdmin;
  let q = '';
  app.innerHTML = `
  <section class="page-head"><h1>Klub / Gardu</h1>${A ? '<button type="button" class="btn sm" id="clAdd">＋ Tambah klub</button>' : ''}</section>
  <div id="clAddBox"></div>
  ${d.pending.length ? `<section class="card cl-pend">
    <div class="page-head"><h2 class="h2">Klub baru menunggu persetujuan <span class="badge hot">${d.pending.length}</span></h2></div>
    <p class="small muted">Diketik peserta di form daftar karena belum ada di daftar. Gabungkan ke klub yang benar bila salah ketik, atau setujui supaya muncul di dropdown.</p>
    ${d.pending.map((p) => `<article class="cl-p" data-id="${p.id}">
      <div><b>${esc(p.name)}</b><small class="muted">${p.n} pemain${p.regs.length ? ' · ' + p.regs.map((r) => `${esc(r.nickname)} (${esc(r.account_name)}) · ${esc(r.tname)}`).join('; ') : ''}</small></div>
      ${p.similar.length ? `<div class="cl-mirip">Mirip: ${p.similar.map((s) => `<b>${esc(s.name)}</b>`).join(', ')}</div>` : ''}
      ${A ? `<div class="t-actions">
        ${p.similar[0] ? `<button type="button" class="btn sm" data-merge="${p.similar[0].id}" data-mname="${esc(p.similar[0].name)}">Gabung ke ${esc(p.similar[0].name)}</button>` : ''}
        <button type="button" class="btn sm ${p.similar[0] ? 'alt' : 'ok'}" data-approve>Setujui</button>
        <select class="inline-sel" data-mergesel aria-label="Gabung ke klub lain"><option value="">Gabung ke…</option>${d.approved.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select>
      </div>` : ''}
    </article>`).join('')}
  </section>` : ''}
  <section class="card">
    <div class="page-head"><h2 class="h2">Daftar klub resmi <small class="muted">${d.approved.length} klub · muncul di dropdown form daftar</small></h2></div>
    <input type="search" id="clQ" class="search" placeholder="Cari klub…" autocomplete="off">
    <div id="clList"></div>
    <p class="small muted">Ubah nama atau gabung klub ikut membetulkan data pendaftar lama, jadi pemisahan klub saat drawing tetap akurat. Hapus hanya mengeluarkan klub dari dropdown.</p>
  </section>`;

  const drawList = () => {
    const rows = d.approved.filter((c) => !q || c.name.toLowerCase().includes(q));
    $('clList').innerHTML = rows.length ? `<ul class="plist cl-ok">${rows.map((c) => `<li data-id="${c.id}"><span class="nm"><b>${esc(c.name)}</b><small>${c.n} pemain · ${c.t} turnamen</small></span>
      ${A ? `<span class="cl-act"><button type="button" class="linkbtn" data-rename>Ubah</button><button type="button" class="linkbtn" data-mergeok>Gabung</button><button type="button" class="linkbtn" data-del>Hapus</button></span>` : ''}</li>`).join('')}</ul>`
      : `<p class="muted">${q ? 'Tidak ditemukan.' : 'Belum ada klub. Tambah klub, atau klub otomatis tercatat dari form daftar.'}</p>`;
  };
  $('clQ').oninput = () => { q = $('clQ').value.trim().toLowerCase(); drawList(); };
  drawList();
  const reload = () => renderClubs(app, ctx);
  const call = async (fn, msg) => { try { await fn(); if (msg) toast(msg); reload(); } catch (e) { toast(e.message, 5000); } };

  if ($('clAdd')) $('clAdd').onclick = () => {
    const box = $('clAddBox');
    box.innerHTML = `<form class="card row-inline" id="clAddF"><input id="clAddN" maxlength="60" placeholder="Nama klub / gardu" style="flex:1;min-width:0"><button class="btn sm" type="submit">Simpan</button></form>`;
    $('clAddN').focus();
    $('clAddF').onsubmit = (e) => { e.preventDefault(); const name = $('clAddN').value.trim(); if (!name) return; call(() => api('/api/admin/clubs', { method: 'POST', body: { name } }), `Klub "${name}" ditambahkan.`); };
  };
  app.onchange = (e) => {
    const sel = e.target.closest('[data-mergesel]'); if (!sel || !sel.value) return;
    const card = sel.closest('[data-id]'); const name = sel.options[sel.selectedIndex].text;
    if (!confirm(`Gabungkan ke "${name}"? Data pendaftar ikut dipindah.`)) { sel.value = ''; return; }
    call(() => api(`/api/admin/clubs/${card.dataset.id}`, { method: 'POST', body: { action: 'merge', into: sel.value } }), `Digabung ke ${name}.`);
  };
  app.onclick = (e) => {
    const card = e.target.closest('[data-id]'); if (!card) return;
    const id = card.dataset.id;
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.merge) {
      call(() => api(`/api/admin/clubs/${id}`, { method: 'POST', body: { action: 'merge', into: b.dataset.merge } }), `Digabung ke ${b.dataset.mname}.`);
    } else if (b.hasAttribute('data-approve')) {
      call(() => api(`/api/admin/clubs/${id}`, { method: 'POST', body: { action: 'approve' } }), 'Klub disetujui, muncul di dropdown.');
    } else if (b.hasAttribute('data-rename')) {
      const c = d.approved.find((x) => x.id === id);
      const name = prompt('Nama klub yang benar:', c.name); if (!name || name.trim() === c.name) return;
      call(() => api(`/api/admin/clubs/${id}`, { method: 'POST', body: { action: 'rename', name } }), 'Nama klub diubah.');
    } else if (b.hasAttribute('data-mergeok')) {
      const c = d.approved.find((x) => x.id === id);
      const others = d.approved.filter((x) => x.id !== id);
      const pick = prompt(`Gabungkan "${c.name}" ke klub mana? Ketik nama persis:\n\n${others.slice(0, 30).map((x) => x.name).join('\n')}`);
      if (!pick) return;
      const into = others.find((x) => x.name.toLowerCase() === pick.trim().toLowerCase());
      if (!into) { toast('Nama klub tidak ditemukan di daftar.', 4000); return; }
      call(() => api(`/api/admin/clubs/${id}`, { method: 'POST', body: { action: 'merge', into: into.id } }), `Digabung ke ${into.name}.`);
    } else if (b.hasAttribute('data-del')) {
      const c = d.approved.find((x) => x.id === id);
      if (!confirm(`Hapus "${c.name}" dari dropdown? Data pendaftar lama tidak berubah.`)) return;
      call(() => api(`/api/admin/clubs/${id}`, { method: 'DELETE' }), 'Klub dihapus dari dropdown.');
    }
  };
}
