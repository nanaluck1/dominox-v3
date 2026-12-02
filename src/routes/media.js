// /api/admin/tournaments/:id/(logo|flyer|cert|cert/sig/:n|cert/stamp|cert/numbers) — logo penyelenggara, flyer, pengaturan & nomor piagam
import { HttpError, json, readJson, str, nowIso } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { int, oneOf, parseJson } from '../lib/validate.js';
import { readImage, putImage, getFileResponse } from '../lib/files.js';
import { audit } from '../lib/audit.js';

export const fileUrl = (key) => (key ? '/files/' + key : null);

export const DEFAULT_CERT = {
  title: 'SERTIFIKAT PENGHARGAAN', place: '', mode: 'player', max_place: 3,
  s1_role: 'Ketua Panitia', s1_name: '', s1_sig: null, s2_role: 'Ketua PORDI', s2_name: '', s2_sig: null,
  stamp: null, stamp_at: 2, show_ach: true, show_qr: true,
};
const certOut = (c) => ({ ...c, s1_sig: !!c.s1_sig, s2_sig: !!c.s2_sig, stamp: !!c.stamp });

// Nomor piagam: XS1-2026-001 (X-Series seri 1) atau inisial turnamen, tahun, urutan
function certPrefix(t) {
  const isX = /x-?series/i.test(`${t.name} ${t.series_name || ''}`);
  if (isX && t.series_no) return 'XS' + t.series_no;
  const ini = String(t.name || 'DX').replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean).map((w) => (/^\d+$/.test(w) ? w : w[0])).join('').toUpperCase().slice(0, 5);
  return ini || 'DX';
}
const certYear = (t) => new Date(new Date(t.starts_at || t.created_at || Date.now()).getTime() + 7 * 3600e3).getUTCFullYear();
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
  const m = path.match(/^\/api\/admin\/tournaments\/([0-9a-f-]{36})\/(logo|flyer|cert|room-img)(?:\/sig\/([12])|\/(stamp|numbers))?$/);
  if (!m) throw new HttpError(404, 'Alamat API tidak ditemukan.', 'not_found');
  const [, tid, kind, sigN, sub] = m;
  if (sub && kind !== 'cert') throw new HttpError(404, 'Alamat API tidak ditemukan.', 'not_found');
  const fileKey = sigN ? 's' + sigN + '_sig' : sub === 'stamp' ? 'stamp' : null;

  // Ambil gambar tanda tangan (tidak publik)
  if (kind === 'cert' && fileKey && method === 'GET') {
    await requireUser(db, request, 'operator');
    const c = certOf(await getT(db, tid));
    return getFileResponse(env, c[fileKey]);
  }
  if (kind === 'cert' && !sigN && !sub && method === 'GET') {
    await requireUser(db, request, 'operator');
    const c = certOf(await getT(db, tid));
    return json({ ok: true, cert: certOut(c) });
  }
  // Nomor piagam untuk daftar penerima (dibuat sekali, tetap sama saat dicetak ulang)
  if (kind === 'cert' && sub === 'numbers' && method === 'POST') {
    const op = await requireUser(db, request, 'operator');
    const t = await db.prepare('SELECT t.*, s.name AS series_name FROM tournaments t LEFT JOIN series s ON s.id = t.series_id WHERE t.id = ?').bind(tid).first();
    if (!t) throw new HttpError(404, 'Turnamen tidak ditemukan.', 'not_found');
    const b = await readJson(request);
    const list = Array.isArray(b.people) ? b.people.slice(0, 64) : [];
    const pre = `${certPrefix(t)}-${certYear(t)}-`;
    const rows = (await db.prepare('SELECT no, rank, name FROM certificates WHERE tournament_id = ?').bind(t.id).all()).results;
    const have = Object.fromEntries(rows.map((r) => [`${r.rank}|${r.name}`.toLowerCase(), r.no]));
    let seq = rows.reduce((mx, r) => Math.max(mx, Number(String(r.no).split('-').pop()) || 0), 0);
    const out = []; const stmts = [];
    for (const p of list) {
      const rank = str(p.rank, { max: 40, required: true, label: 'Peringkat' }); const name = str(p.name, { max: 60, required: true, label: 'Nama' });
      const partner = str(p.partner, { max: 80 }) || null; const k = `${rank}|${name}`.toLowerCase();
      if (!have[k]) {
        let no; do { seq++; no = pre + String(seq).padStart(3, '0'); } while (rows.some((r) => r.no === no));
        have[k] = no;
        stmts.push(db.prepare('INSERT OR IGNORE INTO certificates (no, tournament_id, rank, name, partner, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(no, t.id, rank, name, partner, op.id, nowIso()));
      } else stmts.push(db.prepare('UPDATE certificates SET partner = ? WHERE no = ?').bind(partner, have[k]));
      out.push(have[k]);
    }
    if (stmts.length) await db.batch(stmts);
    return json({ ok: true, numbers: out });
  }

  if (sub === 'numbers') throw new HttpError(405, 'Metode tidak didukung.', 'bad_method');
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
  if (fileKey) { // Tanda tangan / stempel: PNG transparan dari HP admin
    if (!['POST', 'DELETE'].includes(method)) throw new HttpError(405, 'Metode tidak didukung.', 'bad_method');
    const k = fileKey; const old = c[k];
    if (method === 'POST') {
      const img = await readImage((await request.formData()).get('photo'));
      c[k] = await putImage(env, `cert/${t.id}-${sigN || 'stamp'}-${Date.now()}.${img.ext}`, img);
    } else c[k] = null;
    await db.prepare('UPDATE tournaments SET cert_json = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(c), nowIso(), t.id).run();
    if (old && old !== c[k]) await removeFile(env, old);
    await audit(db, { user_id: user.id, tournament_id: t.id, action: sigN ? 'cert.sig' : 'cert.stamp', entity: 'tournament', entity_id: t.id, data: { n: sigN || 'stamp' } });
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
      stamp_at: Number(b.stamp_at) === 1 ? 1 : 2,
      show_ach: !(b.show_ach === false || b.show_ach === '0' || b.show_ach === 0),
      show_qr: !(b.show_qr === false || b.show_qr === '0' || b.show_qr === 0),
    };
    await db.prepare('UPDATE tournaments SET cert_json = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(next), nowIso(), t.id).run();
    await audit(db, { user_id: user.id, tournament_id: t.id, action: 'cert.settings', entity: 'tournament', entity_id: t.id });
    return json({ ok: true, cert: certOut(next) });
  }
  throw new HttpError(405, 'Metode tidak didukung.', 'bad_method');
}
