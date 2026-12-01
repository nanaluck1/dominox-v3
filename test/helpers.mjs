import { makeD1 } from './d1-shim.mjs';
import worker from '../src/worker.js';
import { hashPassword } from '../src/lib/auth.js';

export const BASE = 'https://v3.dominox.test';
export async function makeEnv() {
  const env = { DB: makeD1(new URL('../migrations/0001_init.sql', import.meta.url).pathname), ASSETS: { fetch: async () => new Response('asset') } };
  for (const [id, email, role] of [['a1', 'admin@x.com', 'super_admin'], ['o1', 'op@x.com', 'operator']]) {
    const { hash, salt } = await hashPassword('Rahasia123', null);
    await env.DB.prepare('INSERT INTO users (id,email,name,role,pass_hash,pass_salt) VALUES (?,?,?,?,?,?)').bind(id, email, id, role, hash, salt).run();
  }
  return env;
}
export function client(env) {
  let cookie = '';
  async function call(path, { method = 'GET', body } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (cookie) headers.Cookie = cookie;
    const res = await worker.fetch(new Request(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, {});
    const sc = res.headers.get('Set-Cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => null) };
  }
  call.login = (email) => call('/api/auth/login', { method: 'POST', body: { email, password: 'Rahasia123' } });
  return call;
}
