// /api/admin/... pendaftar: daftar, verifikasi bayar, cadangan, hapus, lihat bukti
import { HttpError, json, readJson, str, nowIso, uuid } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { oneOf } from '../lib/validate.js';
import { feeOf, dueFrom, countMain, promoteReserves, expireUnpaid } from '../lib/registration.js';
import { getFileResponse } from '../lib/files.js';
import { audit } from '../lib/audit.js';
import { paidAmount, feeExtraStmts } from '../lib/fee-extra.js';
import { cleanClub } from './public.js';
import { norm } from '../lib/separate.js';
import { ensureClub } from '../lib/clubs.js';

const accountKey = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

async function tournamentOf(db, id) {
  const t = await db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(id).first();
  if (!t) throw new HttpError(404, 'Turnamen tidak ditemukan.', 'not_found');
  return t;
}

export async function handleAdminRegistrants(request, env, path) {
  const db = env.DB;
  const method = request.method;
  let m;

  // Daftar pendaftar satu turnamen (lengkap untuk admin)
  if ((m = path.match(/^\/api\/admin\/tournaments\/([0-9a-f-]{36})\/registrants$/)) && method === 'GET') {
    await requireUser(db, request, 'operator');
    const t = await tournamentOf(db, m[1]);
    await expireUnpaid(db, t);
    const { results } = await db.prepare(
      `SELECT id, nickname, account_name, domicile, club, is_reserve, dropped, fee_status, fee_due, fee_method,
              fee_proof_key IS NOT NULL AS has_proof, fee_claim_at, fee_paid_at, fee_reject_count, fee_reject_note, fee_paid_amount, added_by IS NOT NULL AS by_admin, created_at
         FROM registrants WHERE tournament_id = ? ORDER BY dropped ASC, is_reserve ASC, created_at ASC`
    ).bind(t.id).all();
    return json({ ok: true, fee: feeOf(t), quota: t.reg_quota, status: t.status, registrants: results.map((r) => ({ ...r, is_reserve: !!r.is_reserve, dropped: !!r.dropped, has_proof: !!r.has_proof, by_admin: !!r.by_admin })) });
  }

  // Admin/operator mendaftarkan peserta
  if ((m = path.match(/^\/api\/admin\/tournaments\/([0-9a-f-]{36})\/registrants$/)) && method === 'POST') {
    const user = await requireUser(db, request, 'operator');
    const t = await tournamentOf(db, m[1]);
    if (!['registration', 'ongoing'].includes(t.status)) throw new HttpError(409, 'Peserta hanya bisa didaftarkan saat pendaftaran dibuka / turnamen berjalan.', 'bad_state');
    if (['locked', 'ko'].includes(t.draw_status)) throw new HttpError(409, 'Drawing sudah dikunci. Gunakan Pemain pengganti di menu Drawing.', 'locked');
    const body = await readJson(request);
    const nickname = str(body.nickname, { max: 40, required: true, label: 'Nama panggilan' });
    const account = str(body.account_name, { max: 40, required: true, label: 'Nama akun HGI' }).replace(/\s+/g, ' ');
    const domicile = str(body.domicile, { max: 60, label: 'Domisili' }) || null;
    const club = await ensureClub(db, cleanClub(body.club), { userId: user.id });
    const place = oneOf(body.place, ['auto', 'main', 'reserve'], { label: 'Posisi', fallback: 'auto' });
    const fee = feeOf(t);
    const pay = fee.on ? oneOf(body.pay, ['unpaid', 'cash', 'transfer', 'waived'], { label: 'Pembayaran', fallback: 'unpaid' }) : 'none';
    await expireUnpaid(db, t);
    const dup = await db.prepare('SELECT id FROM registrants WHERE tournament_id = ? AND dropped = 0 AND lower(account_name) = ?').bind(t.id, accountKey(account)).first();
    if (dup) throw new HttpError(409, `Akun HGI "${account}" sudah terdaftar di turnamen ini.`, 'duplicate');
    const full = t.reg_quota ? (await countMain(db, t.id)) >= t.reg_quota : false;
    if (place === 'main' && full) throw new HttpError(409, 'Kuota pemain utama sudah penuh. Pilih cadangan.', 'full');
    const isReserve = place === 'reserve' || (place === 'auto' && full);
    let status = 'none'; let due = null; let amount = null; let methodName = null; let paidAt = null;
    if (fee.on && !isReserve) {
      if (pay === 'unpaid') { status = 'unpaid'; due = dueFrom(fee.hours); }
      else if (pay === 'waived') status = 'waived';
      else { status = 'paid'; amount = paidAmount(body.amount, fee); methodName = pay === 'cash' ? 'Cash' : 'Transfer'; paidAt = nowIso(); }
    }
    const id = uuid();
    const pa = await db.prepare('SELECT player_id FROM player_accounts WHERE account_key = ?').bind(accountKey(account)).first();
    await db.prepare(
      `INSERT INTO registrants (id, tournament_id, player_id, nickname, account_name, domicile, club, is_reserve, fee_status, fee_due, fee_method, fee_paid_at, fee_paid_amount, added_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, t.id, pa ? pa.player_id : null, nickname, account, domicile, club, isReserve ? 1 : 0, status, due, methodName, paidAt, amount, user.id, nowIso()).run();
    const reg = await db.prepare('SELECT * FROM registrants WHERE id = ?').bind(id).first();
    if (amount) await db.batch(feeExtraStmts(db, t, reg, { amount, status: 'confirmed', method: methodName, userId: user.id }));
    const pos = await db.prepare('SELECT COUNT(*) AS n FROM registrants WHERE tournament_id = ? AND dropped = 0 AND is_reserve = ? AND created_at <= ?').bind(t.id, isReserve ? 1 : 0, reg.created_at).first();
    await audit(db, { user_id: user.id, tournament_id: t.id, action: 'registrant.add', entity: 'registrant', entity_id: id, data: { account, pay, amount } });
    return json({ ok: true, registrant: { ...reg, is_reserve: !!reg.is_reserve }, position: pos.n, extra: amount ? amount - fee.amount : 0 }, 201);
  }

  // Rapikan nama klub: gabungkan beberapa ejaan menjadi satu
  if ((m = path.match(/^\/api\/admin\/tournaments\/([0-9a-f-]{36})\/clubs$/)) && method === 'POST') {
    const user = await requireUser(db, request, 'admin');
    const t = await tournamentOf(db, m[1]);
    const body = await readJson(request);
    const to = cleanClub(body.to);
    const from = new Set((Array.isArray(body.from) ? body.from : []).map(norm).filter(Boolean));
    if (!from.size) throw new HttpError(400, 'Pilih klub yang akan dirapikan.', 'invalid');
    const rows = (await db.prepare('SELECT id, club FROM registrants WHERE tournament_id = ? AND club IS NOT NULL').bind(t.id).all()).results.filter((r) => from.has(norm(r.club)));
    if (rows.length) await db.batch(rows.map((r) => db.prepare('UPDATE registrants SET club = ? WHERE id = ?').bind(to, r.id)));
    await audit(db, { user_id: user.id, tournament_id: t.id, action: 'registrant.clubs', entity: 'tournament', entity_id: t.id, data: { from: [...from], to, n: rows.length } });
    return json({ ok: true, changed: rows.length });
  }

  // Saran klub di form daftar: daftar yang disembunyikan & sembunyikan/tampilkan satu nama
  if (path === '/api/admin/club-hidden' && method === 'GET') {
    await requireUser(db, request, 'operator');
    return json({ ok: true, hidden: (await db.prepare('SELECT key, name FROM club_hidden ORDER BY name').all()).results });
  }
  if (path === '/api/admin/club-hidden' && method === 'PUT') {
    const user = await requireUser(db, request, 'admin');
    const body = await readJson(request);
    const name = cleanClub(body.name);
    if (!name) throw new HttpError(400, 'Nama klub kosong.', 'invalid');
    const key = name.toLowerCase();
    if (body.hidden === false) await db.prepare('DELETE FROM club_hidden WHERE key = ?').bind(key).run();
    else await db.prepare('INSERT OR REPLACE INTO club_hidden (key, name, hidden_by, hidden_at) VALUES (?, ?, ?, ?)').bind(key, name, user.id, nowIso()).run();
    await audit(db, { user_id: user.id, action: body.hidden === false ? 'club.unhide' : 'club.hide', entity: 'club', entity_id: key });
    return json({ ok: true });
  }

  // Bukti transfer (hanya admin/operator yang login)
  if ((m = path.match(/^\/api\/admin\/registrants\/([0-9a-f-]{36})\/proof$/)) && method === 'GET') {
    await requireUser(db, request, 'operator');
    const r = await db.prepare('SELECT fee_proof_key FROM registrants WHERE id = ?').bind(m[1]).first();
    if (!r || !r.fee_proof_key) throw new HttpError(404, 'Bukti transfer tidak ada.', 'not_found');
    return getFileResponse(env, r.fee_proof_key);
  }

  // Tindakan admin pada satu pendaftar
  if ((m = path.match(/^\/api\/admin\/registrants\/([0-9a-f-]{36})$/)) && (method === 'POST' || method === 'DELETE')) {
    const user = await requireUser(db, request, 'admin');
    const reg = await db.prepare('SELECT * FROM registrants WHERE id = ?').bind(m[1]).first();
    if (!reg) throw new HttpError(404, 'Pendaftar tidak ditemukan.', 'not_found');
    const t = await tournamentOf(db, reg.tournament_id);
    const fee = feeOf(t);
    const now = nowIso();

    if (method === 'DELETE') {
      if (reg.pair_id) throw new HttpError(409, 'Pendaftar sudah berpasangan. Gunakan substitusi pemain.', 'paired');
      await db.batch([
        db.prepare("DELETE FROM donations WHERE registrant_id = ? AND source = 'fee_extra'").bind(reg.id),
        db.prepare('DELETE FROM registrants WHERE id = ?').bind(reg.id),
      ]);
      const promoted = reg.is_reserve || reg.dropped ? 0 : await promoteReserves(db, t);
      await audit(db, { user_id: user.id, tournament_id: t.id, action: 'registrant.delete', entity: 'registrant', entity_id: reg.id, data: { account: reg.account_name, promoted } });
      return json({ ok: true, promoted });
    }

    const body = await readJson(request);
    const action = oneOf(body.action, ['paid', 'cash', 'waive', 'reject', 'unpaid', 'to_reserve', 'to_main', 'restore', 'set_club', 'edit'], { label: 'Tindakan' });
    let sql; let args; let promoted = 0; let extra = null; const extraStmts = [];
    switch (action) {
      case 'paid': // bukti transfer diterima (admin boleh mengoreksi jumlah yang benar-benar masuk)
      case 'cash': { // bayar tunai langsung ke panitia
        const amount = paidAmount(body.amount !== undefined && body.amount !== '' ? body.amount : (action === 'paid' ? reg.fee_paid_amount : ''), fee);
        sql = "UPDATE registrants SET fee_status = 'paid', fee_paid_at = ?, fee_method = COALESCE(?, fee_method), fee_reject_note = NULL, fee_paid_amount = ? WHERE id = ?";
        args = [now, action === 'cash' ? 'Cash' : null, amount, reg.id];
        extra = { amount, status: 'confirmed', method: action === 'cash' ? 'Cash' : reg.fee_method, proofKey: action === 'cash' ? null : reg.fee_proof_key, userId: user.id };
        break;
      }
      case 'waive':
        sql = "UPDATE registrants SET fee_status = 'waived', fee_reject_note = NULL, fee_paid_amount = NULL WHERE id = ?"; args = [reg.id];
        extra = { status: null };
        break;
      case 'reject': {
        const note = str(body.note, { max: 200, label: 'Alasan' }) || 'Bukti transfer tidak sesuai.';
        // Beri waktu tambahan minimal 2 jam untuk mengunggah ulang
        const due = reg.fee_due && reg.fee_due > dueFrom(2) ? reg.fee_due : dueFrom(2);
        sql = "UPDATE registrants SET fee_status = 'unpaid', fee_reject_count = fee_reject_count + 1, fee_reject_note = ?, fee_due = ?, fee_paid_amount = NULL WHERE id = ?";
        args = [note, due, reg.id]; extra = { status: null };
        break;
      }
      case 'unpaid':
        sql = "UPDATE registrants SET fee_status = 'unpaid', fee_paid_at = NULL, fee_due = ?, fee_paid_amount = NULL WHERE id = ?"; args = [dueFrom(fee.hours), reg.id];
        extra = { status: null };
        break;
      case 'to_reserve':
        if (reg.pair_id) throw new HttpError(409, 'Pendaftar sudah berpasangan.', 'paired');
        sql = "UPDATE registrants SET is_reserve = 1, fee_due = NULL, fee_status = CASE WHEN fee_status = 'unpaid' THEN 'none' ELSE fee_status END WHERE id = ?";
        args = [reg.id];
        break;
      case 'to_main':
        if (t.reg_quota && (await countMain(db, t.id)) >= t.reg_quota) throw new HttpError(409, 'Kuota pemain utama sudah penuh.', 'full');
        sql = `UPDATE registrants SET is_reserve = 0, fee_status = CASE WHEN ? AND fee_status = 'none' THEN 'unpaid' ELSE fee_status END,
                      fee_due = CASE WHEN ? AND fee_status IN ('none','unpaid') THEN ? ELSE fee_due END WHERE id = ?`;
        args = [fee.on ? 1 : 0, fee.on ? 1 : 0, dueFrom(fee.hours), reg.id];
        break;
      case 'edit': { // koreksi nama / akun HGI / domisili / klub (mis. peserta salah tulis)
        const nickname = str(body.nickname, { max: 40, required: true, label: 'Nama panggilan' });
        const account = str(body.account_name, { max: 40, required: true, label: 'Nama akun HGI' }).replace(/\s+/g, ' ');
        const dup = await db.prepare('SELECT id FROM registrants WHERE tournament_id = ? AND dropped = 0 AND lower(account_name) = ? AND id <> ?').bind(t.id, accountKey(account), reg.id).first();
        if (dup) throw new HttpError(409, `Akun HGI "${account}" sudah dipakai pendaftar lain di turnamen ini.`, 'duplicate');
        const changedAcc = accountKey(account) !== accountKey(reg.account_name);
        sql = 'UPDATE registrants SET nickname = ?, account_name = ?, account_prev = ?, domicile = ?, club = ? WHERE id = ?';
        args = [nickname, account, changedAcc ? reg.account_name : reg.account_prev, body.domicile === undefined ? reg.domicile : (str(body.domicile, { max: 60, label: 'Domisili' }) || null), await ensureClub(db, cleanClub(body.club), { userId: user.id }), reg.id];
        if (reg.pair_id && nickname !== reg.nickname) { // nama pasangan ikut diperbarui
          const p = await db.prepare('SELECT reg1_id, reg2_id FROM pairs WHERE id = ?').bind(reg.pair_id).first();
          const other = await db.prepare('SELECT nickname FROM registrants WHERE id = ?').bind(p.reg1_id === reg.id ? p.reg2_id : p.reg1_id).first();
          const name = p.reg1_id === reg.id ? `${nickname} / ${other ? other.nickname : '-'}` : `${other ? other.nickname : '-'} / ${nickname}`;
          extraStmts.push(db.prepare('UPDATE pairs SET name = ? WHERE id = ?').bind(name, reg.pair_id));
        }
        if (nickname !== reg.nickname) extraStmts.push(db.prepare("UPDATE donations SET donor_name = ? WHERE registrant_id = ? AND source = 'fee_extra'").bind(nickname, reg.id));
        break;
      }
      case 'set_club':
        sql = 'UPDATE registrants SET club = ? WHERE id = ?'; args = [await ensureClub(db, cleanClub(body.club), { userId: user.id }), reg.id];
        break;
      case 'restore': // pulihkan pendaftar yang gugur/kedaluwarsa (masuk sebagai cadangan)
        sql = "UPDATE registrants SET dropped = 0, is_reserve = 1, fee_status = 'none', fee_due = NULL WHERE id = ?"; args = [reg.id];
        break;
    }
    if (['paid', 'cash', 'waive', 'reject', 'unpaid'].includes(action) && (reg.is_reserve || reg.dropped)) {
      throw new HttpError(409, 'Status bayar hanya untuk pemain utama yang aktif.', 'bad_state');
    }
    await db.batch([db.prepare(sql).bind(...args), ...(extra ? feeExtraStmts(db, t, reg, extra) : []), ...extraStmts]);
    if (action === 'to_reserve') promoted = await promoteReserves(db, t);
    await audit(db, { user_id: user.id, tournament_id: t.id, action: 'registrant.' + action, entity: 'registrant', entity_id: reg.id, data: { account: reg.account_name, ...(action === 'edit' ? { new_account: body.account_name, new_nickname: body.nickname } : {}) } });
    const fresh = await db.prepare('SELECT * FROM registrants WHERE id = ?').bind(reg.id).first();
    return json({ ok: true, registrant: fresh, promoted });
  }

  throw new HttpError(404, 'Alamat API tidak ditemukan.', 'not_found');
}
