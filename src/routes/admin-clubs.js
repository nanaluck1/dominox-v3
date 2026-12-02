// /api/admin/clubs — kelola daftar klub / gardu: setujui klub baru, tambah, ubah nama, gabung, hapus
import { HttpError, json, readJson, uuid, nowIso } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { audit } from '../lib/audit.js';
import { cleanClub } from './public.js';
import { clubCounts } from '../lib/clubs.js';
import { clubKey, similarClubs } from '../../public/js/club-match.js';

async function clubOf(db, id) {
  const c = await db.prepare('SELECT * FROM clubs WHERE id = ?').bind(id).first();
  if (!c) throw new HttpError(404, 'Klub tidak ditemukan.', 'not_found');
  return c;
}
// Pindahkan semua pendaftar dari satu nama klub ke nama lain
const moveRegs = (db, fromKey, toName) => db.prepare("UPDATE registrants SET club = ? WHERE club IS NOT NULL AND lower(trim(club)) = ?").bind(toName, fromKey);

export async function handleAdminClubs(request, env, path) {
  const db = env.DB;
  const method = request.method;
  let m;

  if (path === '/api/admin/clubs' && method === 'GET') {
    await requireUser(db, request, 'operator');
    const counts = await clubCounts(db);
    const rows = (await db.prepare('SELECT id, name, key, status, created_at FROM clubs ORDER BY name').all()).results;
    const approved = rows.filter((r) => r.status === 'approved');
    const pending = [];
    for (const r of rows.filter((x) => x.status === 'pending')) {
      const regs = (await db.prepare(
        `SELECT r.nickname, r.account_name, t.name AS tname FROM registrants r JOIN tournaments t ON t.id = r.tournament_id
          WHERE r.club IS NOT NULL AND lower(trim(r.club)) = ? ORDER BY r.created_at DESC LIMIT 5`
      ).bind(r.key).all()).results;
      pending.push({ id: r.id, name: r.name, n: (counts[r.key] || {}).n || 0, regs, created_at: r.created_at,
        similar: similarClubs(r.name, approved.map((a) => ({ id: a.id, name: a.name }))) });
    }
    return json({ ok: true, pending, approved: approved.map((r) => ({ id: r.id, name: r.name, n: (counts[r.key] || {}).n || 0, t: (counts[r.key] || {}).t || 0 }))
      .sort((x, y) => y.n - x.n || x.name.localeCompare(y.name, 'id')) });
  }

  if (path === '/api/admin/clubs' && method === 'POST') { // tambah klub resmi
    const user = await requireUser(db, request, 'admin');
    const name = cleanClub((await readJson(request)).name);
    if (!name) throw new HttpError(400, 'Isi nama klub.', 'invalid');
    const ex = await db.prepare('SELECT id, status FROM clubs WHERE key = ?').bind(clubKey(name)).first();
    if (ex && ex.status === 'approved') throw new HttpError(409, `Klub "${name}" sudah ada.`, 'duplicate');
    if (ex) await db.prepare("UPDATE clubs SET status = 'approved', name = ?, decided_at = ? WHERE id = ?").bind(name, nowIso(), ex.id).run();
    else await db.prepare("INSERT INTO clubs (id, name, key, status, created_by, created_at, decided_at) VALUES (?, ?, ?, 'approved', ?, ?, ?)").bind(uuid(), name, clubKey(name), user.id, nowIso(), nowIso()).run();
    await audit(db, { user_id: user.id, action: 'club.add', entity: 'club', entity_id: clubKey(name) });
    return json({ ok: true }, 201);
  }

  if ((m = path.match(/^\/api\/admin\/clubs\/([0-9a-f]{32}|[0-9a-f-]{36})$/))) {
    const user = await requireUser(db, request, 'admin');
    const c = await clubOf(db, m[1]);
    if (method === 'DELETE') { // hilang dari dropdown; nama di data pendaftar tetap
      await db.prepare('DELETE FROM clubs WHERE id = ?').bind(c.id).run();
      await audit(db, { user_id: user.id, action: 'club.delete', entity: 'club', entity_id: c.key });
      return json({ ok: true });
    }
    if (method !== 'POST') throw new HttpError(405, 'Metode tidak didukung.', 'bad_method');
    const body = await readJson(request);
    if (body.action === 'approve') {
      await db.prepare("UPDATE clubs SET status = 'approved', decided_at = ? WHERE id = ?").bind(nowIso(), c.id).run();
      await audit(db, { user_id: user.id, action: 'club.approve', entity: 'club', entity_id: c.key });
      return json({ ok: true });
    }
    if (body.action === 'rename') {
      const name = cleanClub(body.name);
      if (!name) throw new HttpError(400, 'Isi nama klub.', 'invalid');
      const key = clubKey(name);
      const other = key !== c.key ? await db.prepare('SELECT id FROM clubs WHERE key = ?').bind(key).first() : null;
      if (other) throw new HttpError(409, `Nama "${name}" sudah dipakai klub lain. Pakai Gabung.`, 'duplicate');
      await db.batch([
        db.prepare('UPDATE clubs SET name = ?, key = ? WHERE id = ?').bind(name, key, c.id),
        moveRegs(db, c.key, name),
      ]);
      await audit(db, { user_id: user.id, action: 'club.rename', entity: 'club', entity_id: c.key, data: { to: name } });
      return json({ ok: true });
    }
    if (body.action === 'merge') { // gabung ke klub lain: data pendaftar ikut dibetulkan
      const into = await clubOf(db, String(body.into || ''));
      if (into.id === c.id) throw new HttpError(400, 'Pilih klub lain.', 'invalid');
      const r = await db.prepare('SELECT COUNT(*) AS n FROM registrants WHERE club IS NOT NULL AND lower(trim(club)) = ?').bind(c.key).first();
      await db.batch([
        moveRegs(db, c.key, into.name),
        db.prepare('DELETE FROM clubs WHERE id = ?').bind(c.id),
        db.prepare("UPDATE clubs SET status = 'approved', decided_at = COALESCE(decided_at, ?) WHERE id = ?").bind(nowIso(), into.id),
      ]);
      await audit(db, { user_id: user.id, action: 'club.merge', entity: 'club', entity_id: c.key, data: { into: into.name, n: r.n } });
      return json({ ok: true, moved: r.n });
    }
    throw new HttpError(400, 'Tindakan tidak dikenal.', 'invalid');
  }
  throw new HttpError(404, 'Alamat API tidak ditemukan.', 'not_found');
}
