// Kelebihan bayar biaya daftar → donasi hadiah (satu baris per pendaftar, source = 'fee_extra')
import { HttpError, uuid, nowIso } from './http.js';
import { feeOf } from './registration.js';

export const FEE_EXTRA_NOTE = 'Kelebihan biaya daftar';

// Nominal bayar: bilangan bulat ≥ biaya daftar (kosong = tepat biaya daftar)
export function paidAmount(v, fee) {
  if (v === undefined || v === null || v === '') return fee.amount;
  const n = Number(String(v).replace(/[^\d]/g, ''));
  if (!Number.isInteger(n) || n < fee.amount) throw new HttpError(400, `Jumlah bayar minimal Rp${fee.amount.toLocaleString('id-ID')}.`, 'invalid');
  if (n > 100000000) throw new HttpError(400, 'Jumlah bayar terlalu besar.', 'invalid');
  return n;
}

// Samakan donasi kelebihan dengan status bayar. status: 'pending' | 'confirmed' | null (hapus)
export function feeExtraStmts(db, t, reg, { amount, status, method, proofKey, userId = null }) {
  const fee = feeOf(t).amount;
  const stmts = [db.prepare("DELETE FROM donations WHERE registrant_id = ? AND source = 'fee_extra'").bind(reg.id)];
  const extra = status && amount ? amount - fee : 0;
  if (extra > 0) {
    stmts.push(db.prepare(
      `INSERT INTO donations (id, tournament_id, registrant_id, donor_name, amount, method, is_anonymous, status, proof_key, note, created_by, created_at, source)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 'fee_extra')`
    ).bind(uuid(), t.id, reg.id, reg.nickname, extra, method || null, status, proofKey || null, FEE_EXTRA_NOTE, userId, nowIso()));
  }
  return stmts;
}
