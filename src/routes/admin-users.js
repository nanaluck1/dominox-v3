// /api/admin/users* — kelola akun panitia (admin & operator)
// Akun baru / reset → kode aktivasi sekali pakai (ditampilkan sekali); pemilik akun membuat password sendiri.
import { HttpError, json, readJson, str, uuid, nowIso } from '../lib/http.js';
import { requireUser, sha256 } from '../lib/auth.js';
import { oneOf, bool } from '../lib/validate.js';
import { audit } from '../lib/audit.js';

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // tanpa 0/O/1/I agar tidak salah baca
export function activationCode() {
  const b = crypto.getRandomValues(new Uint8Array(8));
  const s = [...b].map((x) => ALPHA[x % ALPHA.length]).join('');
  return `DX-${s.slice(0, 4)}-${s.slice(4)}`;
}
const ROLES = ['operator', 'admin', 'super_admin'];
const view = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, active: !!u.active, pending: String(u.pass_hash || '').startsWith('SETUP:'), created_at: u.created_at, last_login: u.last_login || null });

async function guard(db, me, target, { roleChange = null } = {}) {
  if (target.role === 'super_admin' && me.role !== 'super_admin') throw new HttpError(403, 'Hanya Super Admin yang bisa mengubah akun Super Admin.', 'forbidden');
  if (roleChange === 'super_admin' && me.role !== 'super_admin') throw new HttpError(403, 'Hanya Super Admin yang bisa memberi peran Super Admin.', 'forbidden');
}
async function lastSuper(db, id) {
  const r = await db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'super_admin' AND active = 1 AND id <> ?").bind(id).first();
  return !r || r.n === 0;
}

export async function handleAdminUsers(request, env, path) {
  const db = env.DB;
  const method = request.method;
  const m = path.match(/^\/api\/admin\/users(?:\/([0-9a-zA-Z-]{1,40})(?:\/(reset))?)?$/);
  if (!m) throw new HttpError(404, 'Alamat API tidak ditemukan.', 'not_found');
  const [, id, action] = m;
  const me = await requireUser(db, request, 'admin');

  if (!id && method === 'GET') {
    const { results } = await db.prepare(
      `SELECT u.*, (SELECT MAX(at) FROM audit_log a WHERE a.user_id = u.id AND a.action IN ('auth.login','auth.setup')) AS last_login
         FROM users u ORDER BY CASE u.role WHEN 'super_admin' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, u.active DESC, u.name`
    ).all();
    return json({ ok: true, users: results.map(view), me: me.id });
  }

  if (!id && method === 'POST') {
    const b = await readJson(request);
    const email = str(b.email, { max: 120, required: true, label: 'Email' }).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Format email tidak valid.', 'invalid');
    const name = str(b.name, { max: 60, required: true, label: 'Nama' });
    const role = oneOf(b.role, ROLES, { label: 'Peran', fallback: 'operator' });
    await guard(db, me, { role: 'operator' }, { roleChange: role });
    if (await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first()) throw new HttpError(409, 'Email ini sudah terdaftar.', 'duplicate');
    const code = activationCode(); const nid = uuid();
    await db.prepare('INSERT INTO users (id, email, name, role, pass_hash, pass_salt) VALUES (?, ?, ?, ?, ?, ?)').bind(nid, email, name, role, 'SETUP:' + (await sha256(code)), '').run();
    await audit(db, { user_id: me.id, action: 'user.create', entity: 'user', entity_id: nid, data: { email, role } });
    return json({ ok: true, user: view(await db.prepare('SELECT * FROM users WHERE id = ?').bind(nid).first()), code }, 201);
  }

  const u = id && await db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
  if (!u) throw new HttpError(404, 'Akun tidak ditemukan.', 'not_found');

  // Reset: kode aktivasi baru, password lama & semua sesi dihapus
  if (action === 'reset' && method === 'POST') {
    if (u.id === me.id) throw new HttpError(400, 'Untuk akun sendiri, pakai Ganti Password.', 'self');
    await guard(db, me, u);
    const code = activationCode();
    await db.batch([
      db.prepare('UPDATE users SET pass_hash = ?, pass_salt = ?, updated_at = ? WHERE id = ?').bind('SETUP:' + (await sha256(code)), '', nowIso(), u.id),
      db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id),
    ]);
    await audit(db, { user_id: me.id, action: 'user.reset', entity: 'user', entity_id: u.id });
    return json({ ok: true, code });
  }

  if (!action && method === 'PUT') {
    const b = await readJson(request);
    const name = str(b.name, { max: 60, required: true, label: 'Nama' });
    const role = oneOf(b.role, ROLES, { label: 'Peran', fallback: u.role });
    const active = b.active === undefined ? !!u.active : bool(b.active);
    await guard(db, me, u, { roleChange: role !== u.role ? role : null });
    if (u.id === me.id && (role !== u.role || !active)) throw new HttpError(400, 'Peran / status akun sendiri tidak bisa diubah.', 'self');
    if (u.role === 'super_admin' && u.active && (role !== 'super_admin' || !active) && await lastSuper(db, u.id)) throw new HttpError(409, 'Harus ada minimal 1 Super Admin aktif.', 'last_super');
    const stmts = [db.prepare('UPDATE users SET name = ?, role = ?, active = ?, updated_at = ? WHERE id = ?').bind(name, role, active ? 1 : 0, nowIso(), u.id)];
    if (!active || role !== u.role) stmts.push(db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id)); // berlaku langsung
    await db.batch(stmts);
    await audit(db, { user_id: me.id, action: 'user.update', entity: 'user', entity_id: u.id, data: { role, active } });
    return json({ ok: true, user: view(await db.prepare('SELECT * FROM users WHERE id = ?').bind(u.id).first()) });
  }

  if (!action && method === 'DELETE') {
    if (u.id === me.id) throw new HttpError(400, 'Akun sendiri tidak bisa dihapus.', 'self');
    await guard(db, me, u);
    if (u.role === 'super_admin' && await lastSuper(db, u.id)) throw new HttpError(409, 'Harus ada minimal 1 Super Admin aktif.', 'last_super');
    const used = await db.prepare('SELECT COUNT(*) AS n FROM audit_log WHERE user_id = ? AND action NOT LIKE \'auth.%\'').bind(u.id).first();
    if (used && used.n > 0) throw new HttpError(409, 'Akun ini sudah pernah bekerja (tercatat di riwayat). Nonaktifkan saja.', 'in_use');
    try { await db.prepare('DELETE FROM users WHERE id = ?').bind(u.id).run(); }
    catch { throw new HttpError(409, 'Akun ini masih terhubung dengan data. Nonaktifkan saja.', 'in_use'); }
    await audit(db, { user_id: me.id, action: 'user.delete', entity: 'user', entity_id: u.id, data: { email: u.email } });
    return json({ ok: true });
  }
  throw new HttpError(405, 'Metode tidak didukung.', 'bad_method');
}
