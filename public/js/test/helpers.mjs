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
