import { makeD1 } from './d1-shim.mjs';
import worker from '../src/worker.js';
import { hashPassword } from '../src/lib/auth.js';

export function memR2() {
  const m = new Map();
  return {
    _map: m,
    async put(k, v, o) { m.set(k, { body: v, httpMetadata: (o && o.httpMetadata) || {} }); },
    async delete(k) { m.delete(k); },
    async get(k) { const x = m.get(k); return x ? { body: x.body, httpMetadata: x.httpMetadata } : null; },
  };
}
export const BASE = 'https://v3.dominox.test';
export async function makeEnv() {
  const env = { DB: makeD1(new URL('../migrations/', import.meta.url).pathname), ASSETS: { fetch: async () => new Response('asset') }, FILES: memR2() };
  for (const [id, email, role] of [['a1', 'admin@x.com', 'super_admin'], ['o1', 'op@x.com', 'operator']]) {
    const { hash, salt } = await hashPassword('Rahasia123', null);
    await env.DB.prepare('INSERT INTO users (id,email,name,role,pass_hash,pass_salt) VALUES (?,?,?,?,?,?)').bind(id, email, id, role, hash, salt).run();
  }
  return env;
}
export function client(env) {
  let cookie = '';
  async function call(path, { method = 'GET', body, form } = {}) {
    // Klub wajib sejak langkah 37: tes lama tanpa klub dianggap memilih "Tanpa klub"
    if (/\/register$/.test(path) && body && !form && body.club === undefined && body.no_club === undefined && !body.strictClub) body = { ...body, no_club: '1' };
    if (body && body.strictClub) { body = { ...body }; delete body.strictClub; }
    // Daftar: kirim multipart + bukti transfer (seperti form publik), kecuali noProof
    if (/\/register$/.test(path) && body && !form && !body.noProof) {
      form = new FormData();
      for (const [k, v] of Object.entries(body)) form.set(k, String(v));
      if (!form.has('method')) form.set('method', 'BCA');
      form.set('photo', new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9, 9])], 'b.jpg', { type: 'image/jpeg' }));
      body = undefined;
    }
    if (body && body.noProof) { body = { ...body }; delete body.noProof; }
    const headers = { 'CF-Connecting-IP': '1.2.3.' + (call.ip || 4) };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (cookie) headers.Cookie = cookie;
    const res = await worker.fetch(new Request(BASE + path, { method, headers, body: form || (body === undefined ? undefined : JSON.stringify(body)) }), env, {});
    if ((res.headers.get('Content-Type') || '').startsWith('image/')) return { status: res.status, image: new Uint8Array(await res.arrayBuffer()) };
    const sc = res.headers.get('Set-Cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => null) };
  }
  call.login = (email) => call('/api/auth/login', { method: 'POST', body: { email, password: 'Rahasia123' } });
  return call;
}
