// /api/admin/tournaments/:id/(logo|flyer|cert|cert/sig/:n) — logo penyelenggara, flyer, pengaturan piagam
import { HttpError, json, readJson, str, nowIso } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { int, oneOf, parseJson } from '../lib/validate.js';
import { readImage, putImage, getFileResponse } from '../lib/files.js';
import { audit } from '../lib/audit.js';

export const fileUrl = (key) => (key ? '/files/' + key : null);

export const DEFAULT_CERT = {
  title: 'SERTIFIKAT PENGHARGAAN', place: '', mode: 'player', max_place: 3,
  s1_role: 'Ketua Panitia', s1_name: '', s1_sig: null, s2_role: 'Ketua PORDI', s2_name: '', s2_sig: null,
};
export const certOf = (t) => ({ ...DEFAULT_CERT, ...parseJson(t.cert_json) });

async function removeFile(env, key) {
  try { if (key && env.FILES && env.FILES.delete) await env.FILES.delete(key); } catch { /* biarkan */ }
}

async function getT(db, id) {
  const t = await db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(id).first();
  if (!t) throw new HttpError(404, 'Turnamen tidak ditemukan.', 'not_found');
  return t;
}

export async function handleMedia(request, env, path) {
  const db = env.DB;
  const method = request.method;
  const m = path.match(/^\/api\/admin\/tournaments\/([0-9a-f-]{36})\/(logo|flyer|cert|room-img)(?:\/sig\/([12]))?$/);
  if (!m) throw new HttpError(404, 'Alamat API tidak ditemukan.', 'not_found');
  const [, tid, kind, sigN] = m;

  // Ambil gambar tanda tangan (tidak publik)
  if (kind === 'cert' && sigN && method === 'GET') {
    await requireUser(db, request, 'operator');
    const c = certOf(await getT(db, tid));
    return getFileResponse(env, c['s' + sigN + '_sig']);
  }
  if (kind === 'cert' && !sigN && method === 'GET') {
    await requireUser(db, request, 'operator');
    const c = certOf(await getT(db, tid));
    return json({ ok: true, cert: { ...c, s1_sig: !!c.s1_sig, s2_sig: !!c.s2_sig } });
  }

  const user = await requireUser(db, request, 'admin');
  const t = await getT(db, tid);

  if (kind === 'logo' || kind === 'flyer') {
    const col = kind === 'logo' ? 'organizer_logo_key' : 'flyer_key';
    if (sigN || !['POST', 'DELETE'].includes(method)) throw new HttpError(405, 'Metode tidak didukung.', 'bad_method');
    let key = null;
    if (method === 'POST') {
      const img = await readImage((await request.formData()).get('photo'));
      key = await putImage(env, `pub/${kind}/${t.id}-${Date.now()}.${img.ext}`, img);
    }
    await db.prepare(`UPDATE tournaments SET ${col} = ?, updated_at = ? WHERE id = ?`).bind(key, nowIso(), t.id).run();
    if (t[col] && t[col] !== key) await removeFile(env, t[col]);
    await audit(db, { user_id: user.id, tournament_id: t.id, action: `${kind}.${key ? 'upload' : 'delete'}`, entity: 'tournament', entity_id: t.id });
    return json({ ok: true, url: fileUrl(key) });
  }

  // Contoh screenshot setting kamar HGI (publik) — disimpan di online_json.room_img
  if (kind === 'room-img') {
    if (sigN || !['POST', 'DELETE'].includes(method)) throw new HttpError(405, 'Metode tidak didukung.', 'bad_method');
    const on = parseJson(t.online_json); const old = on.room_img || null;
    let key = null;
    if (method === 'POST') {
      const img = await readImage((await request.formData()).get('photo'));
      key = await putImage(env, `pub/room/${t.id}-${Date.now()}.${img.ext}`, img);
    }
    on.room_img = key;
    await db.prepare('UPDATE tournaments SET online_json = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(on), nowIso(), t.id).run();
    // Gambar bisa dipakai bersama turnamen lain dalam satu seri: hapus file hanya bila tidak dipakai lagi
    if (old && old !== key) {
      const used = await db.prepare("SELECT COUNT(*) AS n FROM tournaments WHERE id <> ? AND online_json LIKE ?").bind(t.id, `%${old}%`).first();
      if (!used || !used.n) await removeFile(env, old);
    }
    await audit(db, { user_id: user.id, tournament_id: t.id, action: `room_img.${key ? 'upload' : 'delete'}`, entity: 'tournament', entity_id: t.id });
    return json({ ok: true, url: fileUrl(key) });
  }

  const c = certOf(t);
  if (sigN) { // Tanda tangan: PNG transparan dari HP admin
    if (!['POST', 'DELETE'].includes(method)) throw new HttpError(405, 'Metode tidak didukung.', 'bad_method');
    const k = 's' + sigN + '_sig'; const old = c[k];
    if (method === 'POST') {
      const img = await readImage((await request.formData()).get('photo'));
      c[k] = await putImage(env, `cert/${t.id}-${sigN}-${Date.now()}.${img.ext}`, img);
    } else c[k] = null;
    await db.prepare('UPDATE tournaments SET cert_json = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(c), nowIso(), t.id).run();
    if (old && old !== c[k]) await removeFile(env, old);
    await audit(db, { user_id: user.id, tournament_id: t.id, action: 'cert.sig', entity: 'tournament', entity_id: t.id, data: { n: sigN } });
    return json({ ok: true });
  }
  if (method === 'PUT') {
    const b = await readJson(request);
    const next = {
      ...c,
      title: str(b.title, { max: 60, label: 'Judul piagam' }) || DEFAULT_CERT.title,
      place: str(b.place, { max: 80, label: 'Tempat & tanggal' }) || '',
      mode: oneOf(b.mode, ['player', 'pair'], { label: 'Cetak untuk', fallback: 'player' }),
      max_place: int(b.max_place, { min: 1, max: 8, label: 'Juara sampai' }) || 3,
      s1_role: str(b.s1_role, { max: 60 }) || '', s1_name: str(b.s1_name, { max: 60 }) || '',
      s2_role: str(b.s2_role, { max: 60 }) || '', s2_name: str(b.s2_name, { max: 60 }) || '',
    };
    await db.prepare('UPDATE tournaments SET cert_json = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(next), nowIso(), t.id).run();
    await audit(db, { user_id: user.id, tournament_id: t.id, action: 'cert.settings', entity: 'tournament', entity_id: t.id });
    return json({ ok: true, cert: { ...next, s1_sig: !!next.s1_sig, s2_sig: !!next.s2_sig } });
  }
  throw new HttpError(405, 'Metode tidak didukung.', 'bad_method');
}
