// DominoX Online v3 — aplikasi admin: login, navigasi & halaman
import { api } from './api.js';
import { $, esc, toast, bindForm } from './ui.js';
import { renderTournamentList, renderTournamentForm } from './views/tournaments.js';
import { renderSeries, renderSeriesStandings } from './views/series.js';
import { renderMedia } from './views/media.js';
import { renderReport } from './views/report.js';
import { renderUsers } from './views/users.js';
import { renderRegistrants } from './views/registrants.js';
import { renderDonations } from './views/donations.js';
import { renderDrawing } from './views/drawing.js';
import { renderScores } from './views/scores.js';
import { renderKnockout } from './views/knockout.js';
import { renderClubs } from './views/clubs.js';

const app = $('app');
const ROLE_LABEL = { super_admin: 'Super Admin', admin: 'Admin', operator: 'Operator' };
const LAST_ROUTE_KEY = 'dx3.lastRoute';
let me = null;

const NAV = [
  { hash: '#/', label: 'Beranda', match: /^#\/$/ },
  { hash: '#/turnamen', label: 'Turnamen', match: /^#\/turnamen/ },
  { hash: '#/pendaftar', label: 'Pendaftar', match: /^#\/pendaftar/ },
  { hash: '#/klub', label: 'Klub / Gardu', match: /^#\/klub/ },
  { hash: '#/drawing', label: 'Drawing', match: /^#\/drawing/ },
  { hash: '#/skor', label: 'Fase Grup', match: /^#\/skor/ },
  { hash: '#/gugur', label: 'Babak Gugur', match: /^#\/gugur/ },
  { hash: '#/donasi', label: 'Donasi', match: /^#\/donasi/ },
  { hash: '#/media', label: 'Flyer & Piagam', match: /^#\/media/ },
  { hash: '#/seri', label: 'Seri', match: /^#\/seri/ },
  { hash: '#/laporan', label: 'Laporan', match: /^#\/laporan/ },
  { hash: '#/akun', label: 'Akun', match: /^#\/akun/, admin: true },
];

function ctx() {
  return { me, isAdmin: !!me && (me.role === 'admin' || me.role === 'super_admin') };
}

function setUser(user) {
  me = user;
  $('userBox').hidden = !user;
  $('userName').textContent = user ? user.name : '';
  $('userRole').textContent = user ? (ROLE_LABEL[user.role] || user.role) : '';
  $('nav').hidden = !user;
}

function drawNav(hash) {
  $('nav').innerHTML = NAV.filter((n) => !n.admin || ctx().isAdmin).map((n) => `<a href="${n.hash}"${n.match.test(hash) ? ' aria-current="page"' : ''}>${esc(n.label)}</a>`).join('');
  const cur = $('nav').querySelector('[aria-current]');
  if (cur) cur.scrollIntoView({ block: 'nearest', inline: 'center' });
}

// ---------- Login & aktivasi ----------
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
      onLoggedIn(r.user);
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
    onLoggedIn(r.user);
  });
  $('toLogin').onclick = () => showLogin($('sEmail').value);
}

// Setelah login: buka menu terakhir yang dibuka (bukan selalu Beranda)
function onLoggedIn(user) {
  setUser(user);
  let last = '';
  try { last = localStorage.getItem(LAST_ROUTE_KEY) || ''; } catch { /* abaikan */ }
  const target = !location.hash || location.hash === '#' ? (last || '#/') : location.hash;
  if (location.hash !== target) location.hash = target;
  else route();
}

// ---------- Halaman ----------
async function renderHome() {
  const { tournaments } = await api('/api/admin/tournaments');
  const active = tournaments.filter((t) => !t.archived && ['registration', 'ongoing'].includes(t.status));
  app.innerHTML = `
  <section class="card">
    <span class="badge">DominoX Online v3</span>
    <h2 style="margin:8px 0 4px;color:var(--red)">Halo, ${esc(me.name)}</h2>
    <p class="muted" style="margin:0">${active.length ? `${active.length} turnamen sedang aktif.` : 'Belum ada turnamen aktif.'}</p>
    <div class="grid">
      <a class="tile link-tile" href="#/turnamen"><b>Turnamen</b><span class="muted">${tournaments.length} turnamen</span></a>
      <a class="tile link-tile" href="#/seri"><b>Seri &amp; Juara Umum</b><span class="muted">Klasemen &amp; aturan poin</span></a>
      <a class="tile link-tile" href="#/pendaftar"><b>Pendaftar</b><span class="muted">Verifikasi bayar &amp; cadangan</span></a>
      <a class="tile link-tile" href="#/drawing"><b>Drawing</b><span class="muted">Acak pasangan &amp; grup</span></a>
      <a class="tile link-tile" href="#/skor"><b>Fase Grup</b><span class="muted">Skor, klasemen &amp; batas waktu</span></a>
      <a class="tile link-tile" href="#/gugur"><b>Babak Gugur</b><span class="muted">Bagan, skor, batas waktu &amp; juara</span></a>
      <a class="tile link-tile" href="#/media"><b>Flyer &amp; Piagam</b><span class="muted">Flyer otomatis, piagam juara</span></a>
      <a class="tile link-tile" href="#/laporan"><b>Laporan</b><span class="muted">Cetak/PDF, Excel, ringkasan WA</span></a>
      ${ctx().isAdmin ? '<a class="tile link-tile" href="#/akun"><b>Akun Panitia</b><span class="muted">Tambah operator, reset password</span></a>' : ''}
      <a class="tile link-tile" href="#/donasi"><b>Donasi &amp; Hadiah</b><span class="muted">Rekap, potongan, hadiah</span></a>
    </div>
  </section>`;
}

async function route() {
  if (!me) return;
  const hash = location.hash || '#/';
  drawNav(hash);
  // Ingat menu (tanpa id/form) agar dibuka lagi saat aplikasi dibuka ulang
  try { localStorage.setItem(LAST_ROUTE_KEY, /^#\/(pendaftar|donasi|drawing|skor|gugur|media|laporan)\//.test(hash) ? hash : hash.replace(/\/([0-9a-f-]{36}|baru)$/, '')); } catch { /* abaikan */ }
  const c = ctx();
  let m;
  try {
    if (hash === '#/') await renderHome();
    else if (hash === '#/turnamen') await renderTournamentList(app, c);
    else if (hash === '#/turnamen/baru') await renderTournamentForm(app, c, null);
    else if ((m = hash.match(/^#\/turnamen\/([0-9a-f-]{36})$/))) await renderTournamentForm(app, c, m[1]);
    else if (hash === '#/pendaftar') await renderRegistrants(app, c, null);
    else if ((m = hash.match(/^#\/pendaftar\/([0-9a-f-]{36})$/))) await renderRegistrants(app, c, m[1]);
    else if (hash === '#/klub') await renderClubs(app, c);
    else if (hash === '#/drawing') await renderDrawing(app, c, null);
    else if ((m = hash.match(/^#\/drawing\/([0-9a-f-]{36})$/))) await renderDrawing(app, c, m[1]);
    else if (hash === '#/skor') await renderScores(app, c, null);
    else if ((m = hash.match(/^#\/skor\/([0-9a-f-]{36})$/))) await renderScores(app, c, m[1]);
    else if (hash === '#/gugur') await renderKnockout(app, c, null);
    else if ((m = hash.match(/^#\/gugur\/([0-9a-f-]{36})$/))) await renderKnockout(app, c, m[1]);
    else if (hash === '#/donasi') await renderDonations(app, c, null);
    else if ((m = hash.match(/^#\/donasi\/([0-9a-f-]{36})$/))) await renderDonations(app, c, m[1]);
    else if (hash === '#/media') await renderMedia(app, c, null);
    else if ((m = hash.match(/^#\/media\/([0-9a-f-]{36})$/))) await renderMedia(app, c, m[1]);
    else if (hash === '#/laporan') await renderReport(app, c, null);
    else if ((m = hash.match(/^#\/laporan\/([0-9a-f-]{36})$/))) await renderReport(app, c, m[1]);
    else if (hash === '#/akun') await renderUsers(app, c);
    else if (hash === '#/seri') await renderSeries(app, c, null);
    else if ((m = hash.match(/^#\/seri\/(baru|[0-9a-f-]{36})$/))) await renderSeries(app, c, m[1]);
    else if ((m = hash.match(/^#\/seri\/([0-9a-f-]{36})\/klasemen$/))) await renderSeriesStandings(app, c, m[1]);
    else { location.hash = '#/'; return; }
    window.scrollTo(0, 0);
  } catch (err) {
    if (err.status === 401) return showLogin();
    app.innerHTML = `<section class="card"><h2>Gagal memuat</h2><p class="muted">${esc(err.message)}</p><button class="btn" onclick="location.reload()">Muat ulang</button></section>`;
  }
}

window.addEventListener('hashchange', route);

$('logoutBtn').onclick = async () => {
  try { await api('/api/auth/logout', { method: 'POST', body: {} }); } catch { /* abaikan */ }
  toast('Anda sudah keluar.');
  showLogin();
};

async function boot() {
  try {
    const r = await api('/api/auth/me');
    if (r.user) onLoggedIn(r.user); else showLogin();
  } catch (err) {
    app.innerHTML = `<section class="card auth"><h1>Tidak bisa terhubung</h1><p class="muted">${esc(err.message)}</p><button class="btn" onclick="location.reload()">Coba lagi</button></section>`;
  }
}

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').then((r) => r.update()).catch(() => {}));
  // Versi baru aktif → muat ulang sekali agar langsung memakai tampilan terbaru
  const hadSw = !!navigator.serviceWorker.controller; let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadSw && !reloaded) { reloaded = true; location.reload(); } });
}

boot();
