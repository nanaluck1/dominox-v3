// Donasi hadiah: API publik, API admin, file publik (QRIS)
import { HttpError, json, readJson, str, uuid, nowIso } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { bool, int, oneOf, parseJson } from '../lib/validate.js';
import { computePrize, normalizePrize, validatePrize } from '../lib/prize.js';
import { readImage, putImage, getFileResponse } from '../lib/files.js';
import { audit } from '../lib/audit.js';

const METHODS = ['BCA', 'DANA', 'QRIS', 'Cash', 'Lainnya'];
const ANON = 'Hamba Allah';

function settingsOf(t) {
  const d = parseJson(t.donation_json);
  return {
    open: !!d.open, show_amounts: d.show_amounts !== false,
    bca: d.bca || '', dana: d.dana || '', info: d.info || '', qris_key: d.qris_key || null,
  };
}
const qrisUrl = (key) => (key ? '/files/' + key : null);

async function tournamentOf(db, id, { publicOnly = false } = {}) {
  const t = await db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(id).first();
  if (!t || (publicOnly && (t.archived || !['registration', 'ongoing', 'completed'].includes(t.status)))) {
    throw new HttpError(404, 'Turnamen tidak ditemukan.', 'not_found');
  }
  return t;
}

async function listDonations(db, tid) {
  const { results } = await db.prepare(
    `SELECT id, donor_name, amount, method, is_anonymous, status, proof_key IS NOT NULL AS has_proof, note, created_by, created_at, source
       FROM donations WHERE tournament_id = ? ORDER BY created_at ASC`
  ).bind(tid).all();
  return results.map((d) => ({ ...d, is_anonymous: !!d.is_anonymous, has_proof: !!d.has_proof }));
}

function totals(list) {
  const sum = (s) => list.filter((d) => d.status === s).reduce((a, d) => a + d.amount, 0);
  return {
    confirmed: sum('confirmed'), pending: sum('pending'),
    confirmed_count: list.filter((d) => d.status === 'confirmed').length,
    pending_count: list.filter((d) => d.status === 'pending').length,
  };
}

async function ipLimit(db, request, action, max, minutes) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const since = new Date(Date.now() - minutes * 60000).toISOString();
  const r = await db.prepare('SELECT COUNT(*) AS n FROM audit_log WHERE action = ? AND entity_id = ? AND at > ?').bind(action, ip, since).first();
  if (r && r.n >= max) throw new HttpError(429, 'Terlalu banyak percobaan. Coba lagi beberapa menit lagi.', 'rate_limited');
  return ip;
}

function donorFields(src, { requireMethod = true } = {}) {
  const anonymous = bool(src.is_anonymous);
  return {
    donor_name: str(src.donor_name, { max: 60, required: true, label: 'Nama donatur' }),
    amount: int(src.amount, { min: 1000, max: 50000000, label: 'Nominal donasi', required: true }),
    method: requireMethod ? oneOf(String(src.method || ''), METHODS, { label: 'Metode' }) : (METHODS.includes(src.method) ? src.method : null),
    is_anonymous: anonymous ? 1 : 0,
  };
}

// ---------------- PUBLIK ----------------
export async function handlePublicDonations(request, env, path) {
  const db = env.DB;
  let m;
  if ((m = path.match(/^\/api\/public\/tournaments\/([0-9a-f-]{36})\/donations$/)) && request.method === 'GET') {
    const t = await tournamentOf(db, m[1], { publicOnly: true });
    const s = settingsOf(t);
    const list = await listDonations(db, t.id);
    const tot = totals(list);
    const show = (d) => ({ name: d.is_anonymous ? ANON : d.donor_name, amount: s.show_amounts ? d.amount : null, from_fee: d.source === 'fee_extra' });
    return json({
      ok: true,
      settings: { open: s.open && t.status !== 'completed', show_amounts: s.show_amounts, bca: s.bca, dana: s.dana, info: s.info, qris_url: qrisUrl(s.qris_key) },
      confirmed: list.filter((d) => d.status === 'confirmed').map(show),
      pending: list.filter((d) => d.status === 'pending').map(show),
      totals: tot,
      prize: computePrize(tot.confirmed, parseJson(t.prize_json)),
    });
  }

  if ((m = path.match(/^\/api\/public\/tournaments\/([0-9a-f-]{36})\/donate$/)) && request.method === 'POST') {
    const t = await tournamentOf(db, m[1], { publicOnly: true });
    if (!settingsOf(t).open || t.status === 'completed') throw new HttpError(409, 'Donasi untuk turnamen ini sudah ditutup.', 'closed');
    const ip = await ipLimit(db, request, 'public.donate', 10, 10);
    if (!(request.headers.get('Content-Type') || '').includes('multipart/form-data')) throw new HttpError(415, 'Format tidak valid.', 'bad_type');
    const form = await request.formData();
    const f = donorFields(Object.fromEntries(['donor_name', 'amount', 'method', 'is_anonymous'].map((k) => [k, form.get(k)])));
    if (f.method === 'Cash') throw new HttpError(400, 'Donasi tunai dicatat langsung oleh panitia.', 'invalid');
    const id = uuid();
    let proofKey = null;
    const photo = form.get('photo');
    if (photo && typeof photo !== 'string' && photo.size) {
      const img = await readImage(photo);
      proofKey = await putImage(env, `donation/${t.id}/${id}.${img.ext}`, img);
    }
    // Hubungkan ke pendaftar bila donasi dikirim dari halaman "Pendaftaran saya"
    let regId = null;
    const rid = String(form.get('registrant_id') || '');
    if (/^[0-9a-f-]{36}$/.test(rid)) {
      const r = await db.prepare('SELECT id, account_name FROM registrants WHERE id = ? AND tournament_id = ?').bind(rid, t.id).first();
      if (r && r.account_name.toLowerCase() === String(form.get('account') || '').trim().toLowerCase()) regId = r.id;
    }
    await db.prepare(
      `INSERT INTO donations (id, tournament_id, registrant_id, donor_name, amount, method, is_anonymous, status, proof_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
    ).bind(id, t.id, regId, f.donor_name, f.amount, f.method, f.is_anonymous, proofKey, nowIso()).run();
    await audit(db, { tournament_id: t.id, action: 'public.donate', entity: 'ip', entity_id: ip, data: { donation: id, amount: f.amount } });
    return json({ ok: true, donation: { id, status: 'pending', amount: f.amount, name: f.is_anonymous ? ANON : f.donor_name } }, 201);
  }
  throw new HttpError(404, 'Alamat API tidak ditemukan.', 'not_found');
}

// File publik (mis. gambar QRIS) — hanya folder pub/
export async function handlePublicFile(env, url) {
  const key = decodeURIComponent(url.pathname.slice('/files/'.length));
  if (!/^pub\/[A-Za-z0-9/_.-]+$/.test(key)) throw new HttpError(404, 'File tidak ditemukan.', 'not_found');
  return getFileResponse(env, key, { cacheSeconds: 31536000 }) // nama file selalu baru tiap unggah;
}

// ---------------- ADMIN ----------------
export async function handleAdminDonations(request, env, path) {
  const db = env.DB;
  const method = request.method;
  let m;

  if ((m = path.match(/^\/api\/admin\/tournaments\/([0-9a-f-]{36})\/donations$/))) {
    const tid = m[1];
    if (method === 'GET') {
      await requireUser(db, request, 'operator');
      const t = await tournamentOf(db, tid);
      const list = await listDonations(db, tid);
      // Tandai nama donatur yang tercatat lebih dari sekali (cek kemungkinan dobel)
      const seen = {};
      list.forEach((d) => { if (d.status !== 'rejected' && d.source !== 'fee_extra') { const k = d.donor_name.trim().toLowerCase(); seen[k] = (seen[k] || 0) + 1; } });
      list.forEach((d) => { d.maybe_duplicate = d.status !== 'rejected' && d.source !== 'fee_extra' && seen[d.donor_name.trim().toLowerCase()] > 1; });
      const tot = totals(list);
      const s = settingsOf(t);
      return json({
        ok: true, settings: { ...s, qris_url: qrisUrl(s.qris_key) }, prize_settings: normalizePrize(parseJson(t.prize_json)),
        donations: list, totals: tot,
        prize: computePrize(tot.confirmed, parseJson(t.prize_json)),
        prize_if_all: computePrize(tot.confirmed + tot.pending, parseJson(t.prize_json)),
      });
    }
    if (method === 'POST') { // donasi dicatat admin (tunai/transfer yang sudah dicek) → langsung terkonfirmasi
      const user = await requireUser(db, request, 'admin');
      await tournamentOf(db, tid);
      const body = await readJson(request);
      const f = donorFields(body);
      const id = uuid();
      await db.prepare(
        `INSERT INTO donations (id, tournament_id, donor_name, amount, method, is_anonymous, status, note, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'confirmed', ?, ?, ?)`
      ).bind(id, tid, f.donor_name, f.amount, f.method, f.is_anonymous, str(body.note, { max: 200, label: 'Catatan' }) || null, user.id, nowIso()).run();
      await audit(db, { user_id: user.id, tournament_id: tid, action: 'donation.add', entity: 'donation', entity_id: id, data: { amount: f.amount } });
      return json({ ok: true, id }, 201);
    }
  }

  if ((m = path.match(/^\/api\/admin\/tournaments\/([0-9a-f-]{36})\/donation-settings$/)) && method === 'PUT') {
    const user = await requireUser(db, request, 'admin');
    const t = await tournamentOf(db, m[1]);
    const body = await readJson(request);
    const old = settingsOf(t);
    const next = {
      open: bool(body.open), show_amounts: bool(body.show_amounts),
      bca: str(body.bca, { max: 120, label: 'Rekening BCA' }), dana: str(body.dana, { max: 120, label: 'Nomor DANA' }),
      info: str(body.info, { max: 500, label: 'Keterangan donasi', multiline: true }), qris_key: old.qris_key,
    };
    await db.prepare('UPDATE tournaments SET donation_json = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(next), nowIso(), t.id).run();
    await audit(db, { user_id: user.id, tournament_id: t.id, action: next.open ? 'donation.settings_open' : 'donation.settings_closed', entity: 'tournament', entity_id: t.id });
    return json({ ok: true, settings: { ...next, qris_url: qrisUrl(next.qris_key) } });
  }

  if ((m = path.match(/^\/api\/admin\/tournaments\/([0-9a-f-]{36})\/qris$/)) && (method === 'POST' || method === 'DELETE')) {
    const user = await requireUser(db, request, 'admin');
    const t = await tournamentOf(db, m[1]);
    const s = settingsOf(t);
    if (method === 'POST') {
      const form = await request.formData();
      const img = await readImage(form.get('photo'));
      s.qris_key = await putImage(env, `pub/qris/${t.id}-${Date.now()}.${img.ext}`, img);
    } else {
      s.qris_key = null;
    }
    await db.prepare('UPDATE tournaments SET donation_json = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(s), nowIso(), t.id).run();
    await audit(db, { user_id: user.id, tournament_id: t.id, action: 'donation.qris', entity: 'tournament', entity_id: t.id });
    return json({ ok: true, qris_url: qrisUrl(s.qris_key) });
  }

  if ((m = path.match(/^\/api\/admin\/tournaments\/([0-9a-f-]{36})\/prize$/)) && method === 'PUT') {
    const user = await requireUser(db, request, 'admin');
    const t = await tournamentOf(db, m[1]);
    const p = validatePrize(await readJson(request), HttpError);
    await db.prepare('UPDATE tournaments SET prize_json = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(p), nowIso(), t.id).run();
    await audit(db, { user_id: user.id, tournament_id: t.id, action: 'prize.update', entity: 'tournament', entity_id: t.id });
    return json({ ok: true, prize_settings: p });
  }

  if ((m = path.match(/^\/api\/admin\/donations\/([0-9a-f-]{36})(\/proof)?$/))) {
    const did = m[1];
    const d = await db.prepare('SELECT * FROM donations WHERE id = ?').bind(did).first();
    if (m[2]) {
      await requireUser(db, request, 'operator');
      if (!d || !d.proof_key) throw new HttpError(404, 'Bukti tidak ada.', 'not_found');
      return getFileResponse(env, d.proof_key);
    }
    const user = await requireUser(db, request, 'admin');
    if (!d) throw new HttpError(404, 'Donasi tidak ditemukan.', 'not_found');
    if (d.source === 'fee_extra') throw new HttpError(409, 'Donasi ini dari kelebihan biaya daftar — atur lewat menu Pendaftar (terima / tolak / koreksi jumlah bayar).', 'fee_extra');
    if (method === 'DELETE') {
      await db.prepare('DELETE FROM donations WHERE id = ?').bind(did).run();
      await audit(db, { user_id: user.id, tournament_id: d.tournament_id, action: 'donation.delete', entity: 'donation', entity_id: did, data: { name: d.donor_name, amount: d.amount } });
      return json({ ok: true });
    }
    if (method === 'PUT') {
      const f = donorFields(await readJson(request), { requireMethod: false });
      await db.prepare('UPDATE donations SET donor_name = ?, amount = ?, method = COALESCE(?, method), is_anonymous = ? WHERE id = ?')
        .bind(f.donor_name, f.amount, f.method, f.is_anonymous, did).run();
      await audit(db, { user_id: user.id, tournament_id: d.tournament_id, action: 'donation.edit', entity: 'donation', entity_id: did, data: { from: d.amount, to: f.amount } });
      return json({ ok: true });
    }
    if (method === 'POST') {
      const body = await readJson(request);
      const to = { confirm: 'confirmed', reject: 'rejected', pending: 'pending' }[oneOf(body.action, ['confirm', 'reject', 'pending'], { label: 'Tindakan' })];
      await db.prepare('UPDATE donations SET status = ? WHERE id = ?').bind(to, did).run();
      await audit(db, { user_id: user.id, tournament_id: d.tournament_id, action: 'donation.' + body.action, entity: 'donation', entity_id: did, data: { amount: d.amount } });
      return json({ ok: true, status: to });
    }
  }

  throw new HttpError(404, 'Alamat API tidak ditemukan.', 'not_found');
}
