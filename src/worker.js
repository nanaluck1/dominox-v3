// DominoX Online v3 — Cloudflare Worker
// /api/*  → API (D1 + R2)
// lainnya → file aplikasi di folder public/ (ASSETS)

import { HttpError, json, errorResponse } from './lib/http.js';
import { handleAuth } from './routes/auth.js';
import { handleAdminTournaments } from './routes/admin-tournaments.js';
import { handleAdminSeries } from './routes/admin-series.js';
import { handleAdminRegistrants } from './routes/admin-registrants.js';
import { handleAdminClubs } from './routes/admin-clubs.js';
import { handlePublic } from './routes/public.js';
import { handlePublicDonations, handleAdminDonations, handlePublicFile } from './routes/donations.js';
import { handleDrawing } from './routes/drawing.js';
import { handleMatches } from './routes/matches.js';
import { handleKnockout } from './routes/knockout.js';
import { handleMedia } from './routes/media.js';
import { handleReport } from './routes/report.js';
import { handleAdminUsers } from './routes/admin-users.js';
import { handleReports } from './routes/reports.js';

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
  if (/^\/api\/public\/tournaments\/[0-9a-f-]{36}\/(donations|donate)$/.test(path)) return handlePublicDonations(request, env, path);
  if (/^\/api\/(public|admin)\/tournaments\/[0-9a-f-]{36}\/(knockout|ko-deadlines|group-deadline|qualify-lot)$/.test(path)) return handleKnockout(request, env, path);
  if (/^\/api\/public\/registrants\/[0-9a-f-]{36}\/(matches|report)$/.test(path)) return handleReports(request, env, path);
  if (/^\/api\/admin\/(tournaments\/[0-9a-f-]{36}\/(reports|report-settings)$|reports\/)/.test(path)) return handleReports(request, env, path);
  if (path.startsWith('/api/public/')) return handlePublic(request, env, path);
  if (/^\/api\/admin\/(tournaments\/[0-9a-f-]{36}\/(donations|donation-settings|qris|prize)|donations\/)/.test(path)) return handleAdminDonations(request, env, path);
  if (/^\/api\/admin\/clubs(\/[0-9a-f-]+)?$/.test(path)) return handleAdminClubs(request, env, path);
  if (/^\/api\/admin\/(tournaments\/[0-9a-f-]{36}\/(registrants|clubs)$|registrants\/|club-hidden$)/.test(path)) return handleAdminRegistrants(request, env, path);
  if (/^\/api\/admin\/(tournaments\/[0-9a-f-]{36}\/drawing|groups\/)/.test(path)) return handleDrawing(request, env, path);
  if (/^\/api\/admin\/(tournaments\/[0-9a-f-]{36}\/matches|matches\/)/.test(path)) return handleMatches(request, env, path);
  if (/^\/api\/admin\/tournaments\/[0-9a-f-]{36}\/(logo|flyer|cert|room-img)(\/|$)/.test(path)) return handleMedia(request, env, path);
  if (/^\/api\/admin\/tournaments\/[0-9a-f-]{36}\/report$/.test(path)) return handleReport(request, env, path);
  if (path.startsWith('/api/admin/users')) return handleAdminUsers(request, env, path);
  if (path.startsWith('/api/admin/tournaments')) return handleAdminTournaments(request, env, path);
  if (path.startsWith('/api/admin/series')) return handleAdminSeries(request, env, path);

  throw new HttpError(404, 'Alamat API tidak ditemukan.', 'not_found');
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/files/') && request.method === 'GET') {
      try { return await handlePublicFile(env, url); } catch (err) { return errorResponse(err); }
    }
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
