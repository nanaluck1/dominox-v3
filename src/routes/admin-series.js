// /api/admin/series* — kelola Seri & aturan poin Juara Umum
import { HttpError, json, readJson, str, uuid } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { int, bool, parseJson } from '../lib/validate.js';
import { audit } from '../lib/audit.js';

// Poin bawaan (sama dengan Musim 1)
export const DEFAULT_POINTS = { j1: 10, j2: 7, j3: 5, j4: 4, qf: 3, r16: 2, play: 1 };
const POINT_KEYS = Object.keys(DEFAULT_POINTS);

function toSeries(row) {
  if (!row) return null;
  const s = { ...row, points: { ...DEFAULT_POINTS, ...parseJson(row.points_json) }, sponsors: parseJson(row.sponsors_json, []) };
  delete s.points_json; delete s.sponsors_json;
  s.is_public = !!s.is_public; s.is_active = !!s.is_active;
  return s;
}

function readForm(body) {
  const points = {};
  const src = body.points && typeof body.points === 'object' ? body.points : {};
  for (const k of POINT_KEYS) {
    const v = src[k] === undefined || src[k] === '' ? DEFAULT_POINTS[k] : Number(src[k]);
    if (!Number.isFinite(v) || v < 0 || v > 1000) throw new HttpError(400, `Poin ${k} tidak valid.`, 'invalid');
    points[k] = v;
  }
  return {
    name: str(body.name, { max: 120, required: true, label: 'Nama seri' }),
    season_name: str(body.season_name, { max: 120, label: 'Nama musim' }) || null,
    season_size: int(body.season_size, { min: 1, max: 100, label: 'Jumlah seri per musim' }),
    description: str(body.description, { max: 4000, label: 'Penjelasan sistem seri' }) || null,
    points_json: JSON.stringify(points),
    is_public: bool(body.is_public) ? 1 : 0,
    is_active: body.is_active === undefined ? 1 : bool(body.is_active) ? 1 : 0,
  };
}

export async function handleAdminSeries(request, env, path) {
  const db = env.DB;
  const method = request.method;
  const m = path.match(/^\/api\/admin\/series(?:\/([0-9a-f-]{36}))?$/);
  if (!m) throw new HttpError(404, 'Alamat API tidak ditemukan.', 'not_found');
  const id = m[1];

  if (!id && method === 'GET') {
    await requireUser(db, request, 'operator');
    const { results } = await db.prepare(
      `SELECT s.*, (SELECT COUNT(*) FROM tournaments t WHERE t.series_id = s.id) AS tournament_count
         FROM series s ORDER BY s.is_active DESC, s.created_at DESC`
    ).all();
    return json({ ok: true, series: results.map(toSeries), default_points: DEFAULT_POINTS });
  }

  if (!id && method === 'POST') {
    const user = await requireUser(db, request, 'admin');
    const f = readForm(await readJson(request));
    const newId = uuid();
    await db.prepare(
      'INSERT INTO series (id, name, season_name, season_size, description, points_json, is_public, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(newId, f.name, f.season_name, f.season_size, f.description, f.points_json, f.is_public, f.is_active).run();
    await audit(db, { user_id: user.id, action: 'series.create', entity: 'series', entity_id: newId, data: { name: f.name } });
    const row = await db.prepare('SELECT * FROM series WHERE id = ?').bind(newId).first();
    return json({ ok: true, series: toSeries(row) }, 201);
  }

  if (id && method === 'PUT') {
    const user = await requireUser(db, request, 'admin');
    const f = readForm(await readJson(request));
    const r = await db.prepare(
      'UPDATE series SET name = ?, season_name = ?, season_size = ?, description = ?, points_json = ?, is_public = ?, is_active = ? WHERE id = ?'
    ).bind(f.name, f.season_name, f.season_size, f.description, f.points_json, f.is_public, f.is_active, id).run();
    if (!r.meta || r.meta.changes !== 1) throw new HttpError(404, 'Seri tidak ditemukan.', 'not_found');
    await audit(db, { user_id: user.id, action: 'series.update', entity: 'series', entity_id: id });
    const row = await db.prepare('SELECT * FROM series WHERE id = ?').bind(id).first();
    return json({ ok: true, series: toSeries(row) });
  }

  if (id && method === 'DELETE') {
    const user = await requireUser(db, request, 'admin');
    const c = await db.prepare('SELECT COUNT(*) AS n FROM tournaments WHERE series_id = ?').bind(id).first();
    if (c && c.n > 0) throw new HttpError(409, 'Seri masih dipakai turnamen, tidak bisa dihapus.', 'in_use');
    await db.prepare('DELETE FROM series WHERE id = ?').bind(id).run();
    await audit(db, { user_id: user.id, action: 'series.delete', entity: 'series', entity_id: id });
    return json({ ok: true });
  }

  throw new HttpError(405, 'Metode tidak didukung.', 'bad_method');
}
