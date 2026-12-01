// Validasi isian dari form admin
import { HttpError } from './http.js';

export function int(v, { min = 0, max = 1e9, label = 'Angka', required = false } = {}) {
  if (v === '' || v == null) {
    if (required) throw new HttpError(400, `${label} wajib diisi.`, 'invalid');
    return null;
  }
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${label} harus angka bulat ${min}–${max}.`, 'invalid');
  return n;
}

export function oneOf(v, list, { label = 'Pilihan', fallback } = {}) {
  if ((v === '' || v == null) && fallback !== undefined) return fallback;
  if (!list.includes(v)) throw new HttpError(400, `${label} tidak valid.`, 'invalid');
  return v;
}

export function bool(v) {
  return v === true || v === 1 || v === '1' || v === 'true' || v === 'on';
}

// Tanggal-waktu ISO; menerima "2026-12-05T20:00" (dianggap WIB) atau ISO lengkap
export function dateTime(v, { label = 'Tanggal', required = false } = {}) {
  if (v === '' || v == null) {
    if (required) throw new HttpError(400, `${label} wajib diisi.`, 'invalid');
    return null;
  }
  let s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) s += ':00+07:00';
  else if (/^\d{4}-\d{2}-\d{2}$/.test(s)) s += 'T00:00:00+07:00';
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw new HttpError(400, `${label} tidak valid.`, 'invalid');
  return d.toISOString();
}

export function url(v, { label = 'Tautan', max = 500 } = {}) {
  if (v === '' || v == null) return null;
  const s = String(v).trim();
  if (s.length > max) throw new HttpError(400, `${label} terlalu panjang.`, 'invalid');
  let u;
  try { u = new URL(s); } catch { throw new HttpError(400, `${label} tidak valid.`, 'invalid'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new HttpError(400, `${label} harus diawali https://`, 'invalid');
  return u.toString();
}

export function parseJson(text, fallback = {}) {
  try { const v = JSON.parse(text || ''); return v && typeof v === 'object' ? v : fallback; } catch { return fallback; }
}
