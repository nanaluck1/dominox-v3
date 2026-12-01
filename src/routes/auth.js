// /api/auth/* — login, logout, akun saya, aktivasi akun pertama kali
import { HttpError, json, readJson, str, nowIso } from '../lib/http.js';
import {
  hashPassword, safeEqual, sha256, validatePassword, createSession, destroySession,
  currentUser, requireUser, checkLoginRate,
} from '../lib/auth.js';
import { audit } from '../lib/audit.js';

// Akun baru dibuat dengan pass_hash = 'SETUP:<sha256 kode aktivasi>'.
// Pemilik akun mengaktifkan dengan email + kode aktivasi + password baru.
const SETUP_PREFIX = 'SETUP:';

export async function handleAuth(request, env, path) {
  const db = env.DB;
  const method = request.method;

  if (path === '/api/auth/me' && method === 'GET') {
    const user = await currentUser(db, request);
    return json({ ok: true, user });
  }

  if (path === '/api/auth/login' && method === 'POST') {
    const body = await readJson(request);
    const email = str(body.email, { max: 120, required: true, label: 'Email' }).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    await checkLoginRate(db, email);
    const u = await db.prepare('SELECT id, email, name, role, active, pass_hash, pass_salt FROM users WHERE email = ?').bind(email).first();
    let ok = false;
    if (u && u.active && !String(u.pass_hash).startsWith(SETUP_PREFIX) && password) {
      const { hash } = await hashPassword(password, u.pass_salt);
      ok = safeEqual(hash, u.pass_hash);
    } else {
      await hashPassword(password || 'x', null); // samakan waktu proses
    }
    if (!ok) {
      await audit(db, { action: 'auth.login_failed', entity: 'user', entity_id: email });
      const needsSetup = u && String(u.pass_hash).startsWith(SETUP_PREFIX);
      throw new HttpError(401, needsSetup ? 'Akun belum diaktifkan. Gunakan menu Aktivasi Akun.' : 'Email atau password salah.', needsSetup ? 'needs_setup' : 'bad_login');
    }
    const s = await createSession(db, u.id);
    await audit(db, { user_id: u.id, action: 'auth.login', entity: 'user', entity_id: u.id });
    return json({ ok: true, user: { id: u.id, email: u.email, name: u.name, role: u.role } }, 200, { 'Set-Cookie': s.cookie });
  }

  if (path === '/api/auth/setup' && method === 'POST') {
    const body = await readJson(request);
    const email = str(body.email, { max: 120, required: true, label: 'Email' }).toLowerCase();
    const code = str(body.code, { max: 64, required: true, label: 'Kode aktivasi' }).toUpperCase().replace(/\s+/g, '');
    const password = typeof body.password === 'string' ? body.password : '';
    validatePassword(password);
    await checkLoginRate(db, email);
    const u = await db.prepare('SELECT id, email, name, role, active, pass_hash FROM users WHERE email = ?').bind(email).first();
    const expected = u && String(u.pass_hash).startsWith(SETUP_PREFIX) ? String(u.pass_hash).slice(SETUP_PREFIX.length) : null;
    const given = await sha256(code);
    if (!u || !u.active || !expected || !safeEqual(given, expected)) {
      await audit(db, { action: 'auth.login_failed', entity: 'user', entity_id: email, data: { setup: true } });
      throw new HttpError(401, 'Email atau kode aktivasi salah, atau akun sudah aktif.', 'bad_setup');
    }
    const { hash, salt } = await hashPassword(password, null);
    // Hanya berhasil bila masih berstatus SETUP (mencegah dipakai dua kali)
    const r = await db.prepare(
      `UPDATE users SET pass_hash = ?, pass_salt = ?, updated_at = ? WHERE id = ? AND pass_hash = ?`
    ).bind(hash, salt, nowIso(), u.id, u.pass_hash).run();
    if (!r.meta || r.meta.changes !== 1) throw new HttpError(409, 'Akun sudah diaktifkan.', 'already_setup');
    const s = await createSession(db, u.id);
    await audit(db, { user_id: u.id, action: 'auth.setup', entity: 'user', entity_id: u.id });
    return json({ ok: true, user: { id: u.id, email: u.email, name: u.name, role: u.role } }, 200, { 'Set-Cookie': s.cookie });
  }

  if (path === '/api/auth/logout' && method === 'POST') {
    const cookie = await destroySession(db, request);
    return json({ ok: true }, 200, { 'Set-Cookie': cookie });
  }

  if (path === '/api/auth/password' && method === 'POST') {
    const user = await requireUser(db, request);
    const body = await readJson(request);
    validatePassword(body.new_password);
    const u = await db.prepare('SELECT pass_hash, pass_salt FROM users WHERE id = ?').bind(user.id).first();
    const { hash: oldHash } = await hashPassword(String(body.old_password || ''), u.pass_salt);
    if (!safeEqual(oldHash, u.pass_hash)) throw new HttpError(400, 'Password lama salah.', 'bad_password');
    const { hash, salt } = await hashPassword(body.new_password, null);
    await db.batch([
      db.prepare('UPDATE users SET pass_hash = ?, pass_salt = ?, updated_at = ? WHERE id = ?').bind(hash, salt, nowIso(), user.id),
      db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),
    ]);
    const s = await createSession(db, user.id);
    await audit(db, { user_id: user.id, action: 'auth.password_changed', entity: 'user', entity_id: user.id });
    return json({ ok: true }, 200, { 'Set-Cookie': s.cookie });
  }

  throw new HttpError(404, 'Alamat API tidak ditemukan.', 'not_found');
}
