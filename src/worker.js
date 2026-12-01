// DominoX Online v3 — Cloudflare Worker
// /api/*  → API (D1 + R2)
// lainnya → file aplikasi di folder public/ (ASSETS)

import { HttpError, json, errorResponse } from './lib/http.js';
import { handleAuth } from './routes/auth.js';
import { handleAdminTournaments } from './routes/admin-tournaments.js';
import { handleAdminSeries } from './routes/admin-series.js';

const VERSION = '3.0.0-dev';

async function handleApi(request, env, url) {
  const path = url.pathname.replace(/\/+$/, '') || '/';

  // Tolak permintaan tulis dari situs lain (perlindungan CSRF)
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const origin = request.headers.get('Origin');
    if (origin && origin !== url.origin) throw new HttpError(403, 'Permintaan dari situs lain ditolak.', 'bad_origin');
  }

  if (path === '/api/health') {
    const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = ? AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations'").bind('table').first();
    return json({ ok: true, app: 'DominoX Online', version: VERSION, tables: r ? r.n : 0 });
  }
  if (path.startsWith('/api/auth/')) return handleAuth(request, env, path);
  if (path.startsWith('/api/admin/tournaments')) return handleAdminTournaments(request, env, path);
  if (path.startsWith('/api/admin/series')) return handleAdminSeries(request, env, path);

  throw new HttpError(404, 'Alamat API tidak ditemukan.', 'not_found');
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, url);
      } catch (err) {
        return errorResponse(err);
      }
    }
    return env.ASSETS.fetch(request);
  },
};
