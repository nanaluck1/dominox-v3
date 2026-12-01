// Server lokal untuk mencoba v3 tanpa Cloudflare: node test/dev-server.mjs
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { makeD1 } from './d1-shim.mjs';
import worker from '../src/worker.js';
import { sha256 } from '../src/lib/auth.js';
import { memR2 } from './helpers.mjs';

const root = new URL('../public/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const DB = makeD1(new URL('../migrations/', import.meta.url).pathname);
await DB.prepare("INSERT INTO users (id,email,name,role,pass_hash,pass_salt) VALUES ('u1','ghambank@gmail.com','Nana','super_admin',?, '')").bind('SETUP:' + (await sha256('DX-DEV-0001'))).run();
const FILES = memR2();
const ASSETS = { async fetch(req) {
  let p = new URL(req.url).pathname; if (p.endsWith('/')) p += 'index.html';
  const f = normalize(join(root, p)); if (!f.startsWith(root)) return new Response('no', { status: 403 });
  try { return new Response(await readFile(f), { headers: { 'Content-Type': TYPES[extname(f)] || 'application/octet-stream' } }); }
  catch { return new Response('Not found', { status: 404 }); }
} };
const port = Number(process.env.PORT || 8787);
http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const r = await worker.fetch(new Request(`http://localhost:${port}${req.url}`, { method: req.method, headers: { ...req.headers, 'cf-connecting-ip': req.socket.remoteAddress }, body: ['GET','HEAD'].includes(req.method) ? undefined : body }), { DB, ASSETS, FILES }, {});
  const h = {}; r.headers.forEach((v, k) => { h[k] = v; }); res.writeHead(r.status, h); res.end(Buffer.from(await r.arrayBuffer()));
}).listen(port, () => console.log('DominoX v3 lokal: http://localhost:' + port + '  (kode aktivasi uji: DX-DEV-0001)'));
