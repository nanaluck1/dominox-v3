// /api/admin/... pendaftar: daftar, verifikasi bayar, cadangan, hapus, lihat bukti
import { HttpError, json, readJson, str, nowIso } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { oneOf } from '../lib/validate.js';
import { feeOf, dueFrom, countMain, promoteReserves, expireUnpaid } from '../lib/registration.js';
import { getFileResponse } from '../lib/files.js';
import { audit } from '../lib/audit.js';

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
      `SELECT id, nickname, account_name, domicile, is_reserve, dropped, fee_status, fee_due, fee_method,
              fee_proof_key IS NOT NULL AS has_proof, fee_claim_at, fee_paid_at, fee_reject_count, fee_reject_note, created_at
         FROM registrants WHERE tournament_id = ? ORDER BY dropped ASC, is_reserve ASC, created_at ASC`
    ).bind(t.id).all();
    return json({ ok: true, fee: feeOf(t), quota: t.reg_quota, status: t.status, registrants: results.map((r) => ({ ...r, is_reserve: !!r.is_reserve, dropped: !!r.dropped, has_proof: !!r.has_proof })) });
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
      await db.prepare('DELETE FROM registrants WHERE id = ?').bind(reg.id).run();
      const promoted = reg.is_reserve || reg.dropped ? 0 : await promoteReserves(db, t);
      await audit(db, { user_id: user.id, tournament_id: t.id, action: 'registrant.delete', entity: 'registrant', entity_id: reg.id, data: { account: reg.account_name, promoted } });
      return json({ ok: true, promoted });
    }

    const body = await readJson(request);
    const action = oneOf(body.action, ['paid', 'cash', 'waive', 'reject', 'unpaid', 'to_reserve', 'to_main', 'restore'], { label: 'Tindakan' });
    let sql; let args; let promoted = 0;
    switch (action) {
      case 'paid': // bukti transfer diterima
      case 'cash': // bayar tunai langsung ke panitia
        sql = "UPDATE registrants SET fee_status = 'paid', fee_paid_at = ?, fee_method = COALESCE(?, fee_method), fee_reject_note = NULL WHERE id = ?";
        args = [now, action === 'cash' ? 'Cash' : null, reg.id];
        break;
      case 'waive':
        sql = "UPDATE registrants SET fee_status = 'waived', fee_reject_note = NULL WHERE id = ?"; args = [reg.id];
        break;
      case 'reject': {
        const note = str(body.note, { max: 200, label: 'Alasan' }) || 'Bukti transfer tidak sesuai.';
        // Beri waktu tambahan minimal 2 jam untuk mengunggah ulang
        const due = reg.fee_due && reg.fee_due > dueFrom(2) ? reg.fee_due : dueFrom(2);
        sql = "UPDATE registrants SET fee_status = 'unpaid', fee_reject_count = fee_reject_count + 1, fee_reject_note = ?, fee_due = ? WHERE id = ?";
        args = [note, due, reg.id];
        break;
      }
      case 'unpaid':
        sql = "UPDATE registrants SET fee_status = 'unpaid', fee_paid_at = NULL, fee_due = ? WHERE id = ?"; args = [dueFrom(fee.hours), reg.id];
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
      case 'restore': // pulihkan pendaftar yang gugur/kedaluwarsa (masuk sebagai cadangan)
        sql = "UPDATE registrants SET dropped = 0, is_reserve = 1, fee_status = 'none', fee_due = NULL WHERE id = ?"; args = [reg.id];
        break;
    }
    if (['paid', 'cash', 'waive', 'reject', 'unpaid'].includes(action) && (reg.is_reserve || reg.dropped)) {
      throw new HttpError(409, 'Status bayar hanya untuk pemain utama yang aktif.', 'bad_state');
    }
    await db.prepare(sql).bind(...args).run();
    if (action === 'to_reserve') promoted = await promoteReserves(db, t);
    await audit(db, { user_id: user.id, tournament_id: t.id, action: 'registrant.' + action, entity: 'registrant', entity_id: reg.id, data: { account: reg.account_name } });
    const fresh = await db.prepare('SELECT * FROM registrants WHERE id = ?').bind(reg.id).first();
    return json({ ok: true, registrant: fresh, promoted });
  }

  throw new HttpError(404, 'Alamat API tidak ditemukan.', 'not_found');
}
