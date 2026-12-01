// Menu Akun Panitia (Admin & Super Admin): tambah akun, peran, nonaktif, reset kode aktivasi
import { api } from '../api.js';
import { $, esc, toast, bindForm, loading, fmtDate } from '../ui.js';

const ROLE = { super_admin: 'Super Admin', admin: 'Admin', operator: 'Operator' };
const ROLE_INFO = {
  operator: 'Input skor & WO, lihat semua data. Tidak bisa mengubah pengaturan.',
  admin: 'Semua menu: turnamen, pendaftar, drawing, donasi, seri, akun panitia.',
  super_admin: 'Sama dengan Admin, plus mengelola akun Super Admin.',
};

function showCode(user, code) {
  const link = `${location.origin}/admin/`;
  const text = `Halo ${user.name}, akun panitia DominoX kamu sudah dibuat (${ROLE[user.role]}).\n\n1. Buka ${link}\n2. Pilih *Aktivasi Akun*\n3. Email: ${user.email}\n4. Kode aktivasi: *${code}*\n5. Buat password sendiri (min. 8 karakter)\n\nKode hanya bisa dipakai sekali. Jangan dibagikan ke orang lain.`;
  const dlg = document.createElement('dialog'); dlg.className = 'share-dlg';
  dlg.innerHTML = `
    <div class="proof-head"><b>🔑 Kode aktivasi ${esc(user.name)}</b><button type="button" class="btn sm alt" data-x>Tutup</button></div>
    <p class="code-big">${esc(code)}</p>
    <p class="small muted">Kode ini <b>hanya tampil sekali</b>. Kirim ke ${esc(user.name)} lewat WA pribadi (bukan grup).</p>
    <pre class="sh-text">${esc(text)}</pre>
    <div class="sh-btns"><button type="button" class="btn alt" data-copy>📋 Salin</button><button type="button" class="btn ok" data-wa>💬 Kirim WA</button></div>`;
  document.body.appendChild(dlg);
  dlg.addEventListener('close', () => dlg.remove());
  dlg.querySelector('[data-x]').onclick = () => dlg.close();
  dlg.querySelector('[data-copy]').onclick = async () => { try { await navigator.clipboard.writeText(text); toast('Tersalin.'); } catch { toast('Tidak bisa menyalin otomatis.'); } };
  dlg.querySelector('[data-wa]').onclick = () => window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
  dlg.showModal();
}

export async function renderUsers(app, ctx) {
  if (!ctx.isAdmin) { app.innerHTML = '<div class="card empty"><b>Hanya Admin</b><p class="muted">Menu ini khusus Admin & Super Admin.</p></div>'; return; }
  loading(app);
  const { users, me } = await api('/api/admin/users');
  const isSuper = ctx.me.role === 'super_admin';
  const canEdit = (u) => u.id !== me && (u.role !== 'super_admin' || isSuper);
  const roleOpts = (cur) => Object.entries(ROLE).filter(([k]) => k !== 'super_admin' || isSuper || cur === 'super_admin')
    .map(([k, v]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${v}</option>`).join('');

  app.innerHTML = `
  <section class="page-head"><h1>Akun Panitia</h1></section>
  <form id="uForm" class="card form" novalidate>
    <h2 class="form-title">Tambah akun</h2>
    <div class="row2">
      <div class="field"><label for="uName">Nama *</label><input id="uName" name="name" maxlength="60" required></div>
      <div class="field"><label for="uEmail">Email *</label><input id="uEmail" name="email" type="email" maxlength="120" required autocomplete="off"></div>
    </div>
    <div class="field"><label for="uRole">Peran</label><select id="uRole" name="role">${roleOpts('operator')}</select><small class="muted" id="uRoleInfo">${ROLE_INFO.operator}</small></div>
    <div class="msg"></div>
    <div class="form-actions"><button class="btn" type="submit">＋ Buat akun &amp; kode aktivasi</button></div>
  </form>
  <section class="card">
    <h2 class="h2">Daftar akun <small class="muted">${users.length}</small></h2>
    <ul class="ulist">${users.map((u) => `
      <li class="${u.active ? '' : 'off'}" data-id="${u.id}">
        <div class="u-top"><div><b>${esc(u.name)}</b>${u.id === me ? ' <span class="badge">Anda</span>' : ''}<small>${esc(u.email)}</small></div>
          <span class="status ${u.role === 'operator' ? 'st-reg' : 'st-live'}">${ROLE[u.role]}</span></div>
        <div class="small muted">${!u.active ? '⛔ Nonaktif' : u.pending ? '⏳ Belum aktivasi' : '✓ Aktif'}${u.last_login ? ' · terakhir masuk ' + esc(fmtDate(u.last_login)) : ''}</div>
        ${canEdit(u) ? `<div class="t-actions">
          <select class="u-role" aria-label="Peran ${esc(u.name)}">${roleOpts(u.role)}</select>
          <button type="button" class="btn sm alt" data-act="toggle">${u.active ? 'Nonaktifkan' : 'Aktifkan'}</button>
          <button type="button" class="btn sm alt" data-act="reset">${u.pending ? 'Kode baru' : 'Reset password'}</button>
          <button type="button" class="btn sm ghost-d" data-act="del">Hapus</button>
        </div>` : ''}
      </li>`).join('')}</ul>
    <p class="small muted">Nonaktifkan / ubah peran berlaku langsung (akun otomatis keluar). Reset password = akun dibuat ulang dengan kode aktivasi baru.</p>
  </section>`;

  $('uRole').onchange = () => { $('uRoleInfo').textContent = ROLE_INFO[$('uRole').value]; };
  const reload = () => renderUsers(app, ctx);
  bindForm($('uForm'), async (fd) => {
    const r = await api('/api/admin/users', { method: 'POST', body: Object.fromEntries(fd.entries()) });
    await reload(); showCode(r.user, r.code);
  });
  const userOf = (el) => users.find((u) => u.id === el.closest('li').dataset.id);
  const save = async (u, patch, msg) => {
    try { await api(`/api/admin/users/${u.id}`, { method: 'PUT', body: { name: u.name, role: u.role, active: u.active, ...patch } }); toast(msg); reload(); }
    catch (e) { toast(e.message, 5000); reload(); }
  };
  app.querySelectorAll('.u-role').forEach((s) => {
    s.onchange = () => { const u = userOf(s); if (confirm(`Ubah peran ${u.name} menjadi ${ROLE[s.value]}?`)) save(u, { role: s.value }, 'Peran diubah.'); else s.value = u.role; };
  });
  app.querySelector('.ulist').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return; const u = userOf(b);
    try {
      if (b.dataset.act === 'toggle') { if (!u.active || confirm(`Nonaktifkan ${u.name}? Ia langsung keluar dan tidak bisa masuk.`)) save(u, { active: !u.active }, u.active ? 'Akun dinonaktifkan.' : 'Akun diaktifkan.'); }
      if (b.dataset.act === 'reset') { if (!confirm(`Buat kode aktivasi baru untuk ${u.name}? Password lama tidak berlaku lagi.`)) return; const r = await api(`/api/admin/users/${u.id}/reset`, { method: 'POST', body: {} }); await reload(); showCode(u, r.code); }
      if (b.dataset.act === 'del') { if (!confirm(`Hapus akun ${u.name}?`)) return; await api(`/api/admin/users/${u.id}`, { method: 'DELETE' }); toast('Akun dihapus.'); reload(); }
    } catch (err) { toast(err.message, 5000); }
  });
}
