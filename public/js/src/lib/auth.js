// Login, password & sesi untuk DominoX v3
// - Password di-hash dengan PBKDF2-SHA256 (100.000 iterasi, batas maksimum Workers)
// - Token sesi acak 32 byte di cookie HttpOnly; di database hanya disimpan hash SHA-256-nya

import { HttpError, nowIso } from './http.js';

const PBKDF2_ITER = 100000;
const SESSION_DAYS = 30;
export const SESSION_COOKIE = 'dx_session';

const enc = new TextEncoder();

function b64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function randomBytes(n) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return a;
}

export function randomToken(n = 32) {
  return b64(randomBytes(n)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sha256(text) {
  return b64(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}

export async function hashPassword(password, saltB64) {
  const salt = saltB64 ? Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0)) : randomBytes(16);
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITER }, key, 256);
  return { hash: b64(bits), salt: b64(salt) };
}

// Perbandingan waktu-konstan agar tidak bocor lewat lama proses
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export function validatePassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8) throw new HttpError(400, 'Password minimal 8 karakter.', 'weak_password');
  if (pw.length > 128) throw new HttpError(400, 'Password terlalu panjang.', 'weak_password');
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) throw new HttpError(400, 'Password harus berisi huruf dan angka.', 'weak_password');
}

export function getCookie(request, name) {
  const h = request.headers.get('Cookie') || '';
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

export function sessionCookie(token, maxAgeSec) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSec}`;
}

export async function createSession(db, userId) {
  const token = randomToken(32);
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  await db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256(token), userId, expires).run();
  return { token, cookie: sessionCookie(token, SESSION_DAYS * 86400) };
}

export async function destroySession(db, request) {
  const token = getCookie(request, SESSION_COOKIE);
  if (token) await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  return sessionCookie('', 0);
}

// Mengembalikan user yang sedang login, atau null
export async function currentUser(db, request) {
  const token = getCookie(request, SESSION_COOKIE);
  if (!token || token.length > 100) return null;
  const row = await db.prepare(
    `SELECT u.id, u.email, u.name, u.role, u.active, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?`
  ).bind(await sha256(token)).first();
  if (!row) return null;
  if (!row.active || row.expires_at < nowIso()) {
    await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
    return null;
  }
  return { id: row.id, email: row.email, name: row.name, role: row.role };
}

const ROLE_LEVEL = { operator: 1, admin: 2, super_admin: 2 }; // super admin = hak sama dengan admin

export async function requireUser(db, request, minRole = 'operator') {
  const user = await currentUser(db, request);
  if (!user) throw new HttpError(401, 'Silakan login terlebih dahulu.', 'unauthorized');
  if ((ROLE_LEVEL[user.role] || 0) < (ROLE_LEVEL[minRole] || 0)) {
    throw new HttpError(403, 'Anda tidak punya akses untuk tindakan ini.', 'forbidden');
  }
  return user;
}

// Batasi percobaan login gagal: maks 8 per email per 15 menit
export async function checkLoginRate(db, email) {
  const since = new Date(Date.now() - 15 * 60000).toISOString();
  const r = await db.prepare(
    `SELECT COUNT(*) AS n FROM audit_log WHERE action = 'auth.login_failed' AND entity_id = ? AND at > ?`
  ).bind(email.toLowerCase(), since).first();
  if (r && r.n >= 8) throw new HttpError(429, 'Terlalu banyak percobaan login. Coba lagi 15 menit lagi.', 'rate_limited');
}
