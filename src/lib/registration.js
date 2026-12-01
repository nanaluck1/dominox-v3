// Aturan pendaftaran: kuota, cadangan, biaya daftar, kedaluwarsa
import { nowIso } from './http.js';
import { parseJson } from './validate.js';

export function feeOf(t) {
  const f = typeof t.fee_json === 'string' ? parseJson(t.fee_json) : (t.fee || {});
  return { on: !!f.on && Number(f.amount) > 0, amount: Number(f.amount) || 0, hours: Number(f.hours) || 6, pay_info: f.pay_info || '' };
}

export function dueFrom(hours) {
  return new Date(Date.now() + hours * 3600e3).toISOString();
}

export async function countMain(db, tid) {
  const r = await db.prepare('SELECT COUNT(*) AS n FROM registrants WHERE tournament_id = ? AND dropped = 0 AND is_reserve = 0').bind(tid).first();
  return r ? r.n : 0;
}

// Naikkan cadangan (urut waktu daftar) sampai kuota terisi. Dipanggil setelah ada yang gugur/dihapus.
export async function promoteReserves(db, t) {
  if (!t.reg_quota) return 0;
  const fee = feeOf(t);
  const free = t.reg_quota - (await countMain(db, t.id));
  if (free <= 0) return 0;
  const { results } = await db.prepare(
    'SELECT id FROM registrants WHERE tournament_id = ? AND dropped = 0 AND is_reserve = 1 ORDER BY created_at ASC LIMIT ?'
  ).bind(t.id, free).all();
  if (!results.length) return 0;
  const stmts = results.map((r) => fee.on
    ? db.prepare("UPDATE registrants SET is_reserve = 0, fee_status = CASE WHEN fee_status IN ('paid','waived') THEN fee_status ELSE 'unpaid' END, fee_due = ? WHERE id = ?").bind(dueFrom(fee.hours), r.id)
    : db.prepare('UPDATE registrants SET is_reserve = 0 WHERE id = ?').bind(r.id));
  await db.batch(stmts);
  return results.length;
}

// Pendaftar utama yang belum bayar sampai batas waktu → gugur, lalu cadangan naik.
// Dijalankan setiap kali daftar pendaftar dibaca (tanpa cron).
export async function expireUnpaid(db, t) {
  if (t.status !== 'registration' || !feeOf(t).on) return 0;
  const r = await db.prepare(
    "UPDATE registrants SET dropped = 1, fee_status = 'expired' WHERE tournament_id = ? AND dropped = 0 AND is_reserve = 0 AND fee_status = 'unpaid' AND fee_due IS NOT NULL AND fee_due < ?"
  ).bind(t.id, nowIso()).run();
  const n = r.meta ? r.meta.changes : 0;
  if (n) await promoteReserves(db, t);
  return n;
}

export const FEE_LABEL = {
  none: '', unpaid: 'Belum bayar', claimed: 'Menunggu verifikasi', paid: 'Lunas', waived: 'Gratis', expired: 'Kedaluwarsa',
};
