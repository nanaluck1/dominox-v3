// DominoX Online v3 — aplikasi admin (tahap 1: login & aktivasi akun)
import { api } from './api.js';

const $ = (id) => document.getElementById(id);
const app = $('app');
let me = null;

function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function toast(text, ms = 3200) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

const ROLE_LABEL = { super_admin: 'Super Admin', admin: 'Admin', operator: 'Operator' };

function setUser(user) {
  me = user;
  $('userBox').hidden = !user;
  $('userName').textContent = user ? user.name : '';
  $('userRole').textContent = user ? (ROLE_LABEL[user.role] || user.role) : '';
}

function bindForm(form, handler) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    const msg = form.querySelector('.msg');
    msg.className = 'msg';
    msg.textContent = '';
    btn.disabled = true;
    try {
      await handler(new FormData(form), msg);
    } catch (err) {
      msg.className = 'msg err';
      msg.textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });
}

function showLogin(prefillEmail = '') {
  setUser(null);
  app.innerHTML = `
  <section class="card auth">
    <h1>Masuk Admin</h1>
    <p class="muted">Khusus panitia dan operator turnamen.</p>
    <form id="loginForm" novalidate>
      <div class="field"><label for="lEmail">Email</label>
        <input id="lEmail" name="email" type="email" autocomplete="username" required value="${esc(prefillEmail)}"></div>
      <div class="field"><label for="lPass">Password</label>
        <input id="lPass" name="password" type="password" autocomplete="current-password" required></div>
      <div class="msg"></div>
      <button class="btn block" type="submit">Masuk</button>
    </form>
    <div class="switch">Akun baru? <button type="button" class="btn link" id="toSetup">Aktivasi akun</button></div>
  </section>`;
  bindForm($('loginForm'), async (fd) => {
    try {
      const r = await api('/api/auth/login', { method: 'POST', body: { email: fd.get('email'), password: fd.get('password') } });
      showHome(r.user);
    } catch (err) {
      if (err.code === 'needs_setup') return showSetup(fd.get('email'));
      throw err;
    }
  });
  $('toSetup').onclick = () => showSetup($('lEmail').value);
}

function showSetup(prefillEmail = '') {
  setUser(null);
  app.innerHTML = `
  <section class="card auth">
    <h1>Aktivasi Akun</h1>
    <p class="muted">Masukkan kode aktivasi dari pengelola, lalu buat password Anda.</p>
    <form id="setupForm" novalidate>
      <div class="field"><label for="sEmail">Email</label>
        <input id="sEmail" name="email" type="email" autocomplete="username" required value="${esc(prefillEmail)}"></div>
      <div class="field"><label for="sCode">Kode aktivasi</label>
        <input id="sCode" name="code" autocomplete="one-time-code" required placeholder="Contoh: DX-ABCD-EFGH"></div>
      <div class="field"><label for="sPass">Password baru</label>
        <input id="sPass" name="password" type="password" autocomplete="new-password" required>
        <small>Minimal 8 karakter, berisi huruf dan angka.</small></div>
      <div class="field"><label for="sPass2">Ulangi password</label>
        <input id="sPass2" name="password2" type="password" autocomplete="new-password" required></div>
      <div class="msg"></div>
      <button class="btn block" type="submit">Aktifkan &amp; Masuk</button>
    </form>
    <div class="switch">Sudah punya password? <button type="button" class="btn link" id="toLogin">Masuk</button></div>
  </section>`;
  bindForm($('setupForm'), async (fd) => {
    if (fd.get('password') !== fd.get('password2')) throw new Error('Ulangi password tidak sama.');
    const r = await api('/api/auth/setup', { method: 'POST', body: { email: fd.get('email'), code: fd.get('code'), password: fd.get('password') } });
    toast('Akun aktif. Selamat datang!');
    showHome(r.user);
  });
  $('toLogin').onclick = () => showLogin($('sEmail').value);
}

function showHome(user) {
  setUser(user);
  app.innerHTML = `
  <section class="card">
    <span class="badge">DominoX Online v3 · tahap pembangunan</span>
    <h2 style="margin:8px 0 4px;color:var(--red)">Halo, ${esc(user.name)}</h2>
    <p class="muted" style="margin:0">Login berhasil. Menu admin akan muncul di sini bertahap.</p>
    <div class="grid">
      <div class="tile"><b>Turnamen</b><span class="muted">Segera</span></div>
      <div class="tile"><b>Pendaftaran</b><span class="muted">Segera</span></div>
      <div class="tile"><b>Pertandingan &amp; Skor</b><span class="muted">Segera</span></div>
      <div class="tile"><b>Donasi &amp; Hadiah</b><span class="muted">Segera</span></div>
      <div class="tile"><b>Seri &amp; Juara Umum</b><span class="muted">Segera</span></div>
    </div>
  </section>`;
}

$('logoutBtn').onclick = async () => {
  try { await api('/api/auth/logout', { method: 'POST', body: {} }); } catch { /* abaikan */ }
  toast('Anda sudah keluar.');
  showLogin();
};

async function boot() {
  try {
    const r = await api('/api/auth/me');
    if (r.user) showHome(r.user); else showLogin();
  } catch (err) {
    app.innerHTML = `<section class="card auth"><h1>Tidak bisa terhubung</h1><p class="muted">${esc(err.message)}</p><button class="btn" onclick="location.reload()">Coba lagi</button></section>`;
  }
}

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

boot();
