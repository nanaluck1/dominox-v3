// Daftar klub / gardu: resmi (muncul di dropdown) & baru (menunggu persetujuan panitia)
import { uuid, nowIso } from './http.js';
import { clubKey } from '../../public/js/club-match.js';

// Nama klub yang dipakai pendaftar → nama baku. Klub yang belum dikenal dicatat:
// dari form publik sebagai "menunggu persetujuan", dari panitia langsung resmi.
export async function ensureClub(db, name, { userId = null } = {}) {
  if (!name) return null;
  const key = clubKey(name);
  const ex = await db.prepare('SELECT name, status FROM clubs WHERE key = ?').bind(key).first();
  if (ex) {
    if (userId && ex.status === 'pending') await db.prepare("UPDATE clubs SET status = 'approved', decided_at = ? WHERE key = ?").bind(nowIso(), key).run();
    return ex.name;
  }
  await db.prepare('INSERT OR IGNORE INTO clubs (id, name, key, status, created_by, created_at, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(uuid(), name, key, userId ? 'approved' : 'pending', userId, nowIso(), userId ? nowIso() : null).run();
  return name;
}

// Jumlah pendaftar per klub (kunci huruf kecil)
export async function clubCounts(db) {
  const rows = (await db.prepare(
    `SELECT lower(trim(club)) AS k, COUNT(*) AS n, COUNT(DISTINCT tournament_id) AS t FROM registrants
      WHERE club IS NOT NULL AND trim(club) <> '' GROUP BY lower(trim(club))`
  ).all()).results;
  return Object.fromEntries(rows.map((r) => [r.k, { n: r.n, t: r.t }]));
}
