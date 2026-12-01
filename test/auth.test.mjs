import test from 'node:test';
import assert from 'node:assert/strict';
import { makeD1 } from './d1-shim.mjs';
import worker from '../src/worker.js';
import { sha256 } from '../src/lib/auth.js';

const BASE = 'https://v3.dominox.test';
const env = { DB: makeD1(new URL('../migrations/0001_init.sql', import.meta.url).pathname), ASSETS: { fetch: async () => new Response('asset') } };
let cookie = '';
async function call(path, { method = 'GET', body, origin, ck = cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (ck) headers.Cookie = ck;
  if (origin) headers.Origin = origin;
  const res = await worker.fetch(new Request(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, {});
  const sc = res.headers.get('Set-Cookie');
  return { status: res.status, data: await res.json().catch(() => null), setCookie: sc };
}
const takeCookie = (sc) => (sc ? sc.split(';')[0] : '');

test('setup → login → me → logout', async () => {
  const code = 'DX-TEST-1234';
  await env.DB.prepare("INSERT INTO users (id,email,name,role,pass_hash,pass_salt) VALUES ('u1','ghambank@gmail.com','Nana','super_admin',?, '')")
    .bind('SETUP:' + (await sha256(code))).run();

  let r = await call('/api/health');
  assert.equal(r.status, 200); assert.equal(r.data.tables, 16);

  r = await call('/api/auth/login', { method: 'POST', body: { email: 'ghambank@gmail.com', password: 'apa saja1' } });
  assert.equal(r.status, 401); assert.equal(r.data.code, 'needs_setup');

  r = await call('/api/auth/setup', { method: 'POST', body: { email: 'GHAMBANK@gmail.com', code: 'dx-test-9999', password: 'Rahasia123' } });
  assert.equal(r.status, 401, 'kode salah ditolak');

  r = await call('/api/auth/setup', { method: 'POST', body: { email: 'ghambank@gmail.com', code: code, password: 'pendek' } });
  assert.equal(r.status, 400, 'password lemah ditolak');

  r = await call('/api/auth/setup', { method: 'POST', body: { email: 'ghambank@gmail.com', code: ' dx-test-1234 ', password: 'Rahasia123' } });
  assert.equal(r.status, 200); assert.equal(r.data.user.role, 'super_admin');
  assert.match(r.setCookie, /HttpOnly; Secure; SameSite=Lax/);

  r = await call('/api/auth/setup', { method: 'POST', body: { email: 'ghambank@gmail.com', code, password: 'LainLagi99' } });
  assert.equal(r.status, 401, 'kode aktivasi tidak bisa dipakai dua kali');

  r = await call('/api/auth/login', { method: 'POST', body: { email: 'ghambank@gmail.com', password: 'Salah12345' } });
  assert.equal(r.status, 401); assert.equal(r.data.code, 'bad_login');

  r = await call('/api/auth/login', { method: 'POST', body: { email: 'Ghambank@Gmail.com', password: 'Rahasia123' } });
  assert.equal(r.status, 200);
  cookie = takeCookie(r.setCookie);

  r = await call('/api/auth/me'); assert.equal(r.data.user.email, 'ghambank@gmail.com');
  const row = env.DB.raw.prepare('SELECT token_hash FROM sessions LIMIT 1').get();
  assert.notEqual(row.token_hash, cookie.split('=')[1], 'token asli tidak disimpan di DB');

  r = await call('/api/auth/logout', { method: 'POST', body: {}, origin: 'https://jahat.example' });
  assert.equal(r.status, 403, 'permintaan dari situs lain ditolak');

  r = await call('/api/auth/password', { method: 'POST', body: { old_password: 'Rahasia123', new_password: 'BaruLagi456' } });
  assert.equal(r.status, 200);
  const old = cookie; cookie = takeCookie(r.setCookie);
  r = await call('/api/auth/me', { ck: old }); assert.equal(r.data.user, null, 'sesi lama dihapus setelah ganti password');
  r = await call('/api/auth/me'); assert.equal(r.data.user.name, 'Nana');

  r = await call('/api/auth/logout', { method: 'POST', body: {} });
  assert.match(r.setCookie, /Max-Age=0/);
  r = await call('/api/auth/me'); assert.equal(r.data.user, null);
});

test('batas percobaan login', async () => {
  let last;
  for (let i = 0; i < 10; i++) last = await call('/api/auth/login', { method: 'POST', body: { email: 'orang@x.com', password: 'Salah12345' }, ck: '' });
  assert.equal(last.status, 429);
});

test('API tidak dikenal & bukan JSON', async () => {
  let r = await call('/api/entah'); assert.equal(r.status, 404);
  const res = await worker.fetch(new Request(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'x' }), env, {});
  assert.equal(res.status, 415);
  const a = await worker.fetch(new Request(BASE + '/'), env, {}); assert.equal(await a.text(), 'asset');
});
