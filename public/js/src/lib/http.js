// Utilitas respons HTTP & error untuk API DominoX v3

export class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code || 'error';
  }
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...SECURITY_HEADERS,
      ...headers,
    },
  });
}

export function errorResponse(err) {
  if (err instanceof HttpError) {
    return json({ ok: false, error: err.message, code: err.code }, err.status);
  }
  console.error('[DominoX]', err && err.stack ? err.stack : err);
  return json({ ok: false, error: 'Terjadi kesalahan di server.', code: 'server_error' }, 500);
}

export async function readJson(request, maxBytes = 64 * 1024) {
  const ct = request.headers.get('Content-Type') || '';
  if (!ct.includes('application/json')) throw new HttpError(415, 'Format permintaan harus JSON.', 'bad_type');
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > maxBytes) throw new HttpError(413, 'Data terlalu besar.', 'too_large');
  const text = await request.text();
  if (text.length > maxBytes) throw new HttpError(413, 'Data terlalu besar.', 'too_large');
  try {
    const v = JSON.parse(text || '{}');
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('bukan objek');
    return v;
  } catch {
    throw new HttpError(400, 'Data JSON tidak valid.', 'bad_json');
  }
}

export function str(v, { max = 200, required = false, label = 'Isian', multiline = false } = {}) {
  let s = v == null ? '' : String(v);
  s = multiline
    ? s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
    : s.replace(/[\u0000-\u001f]+/g, ' ').trim();
  if (required && !s) throw new HttpError(400, `${label} wajib diisi.`, 'invalid');
  if (s.length > max) throw new HttpError(400, `${label} terlalu panjang (maks ${max} karakter).`, 'invalid');
  return s;
}

export function uuid() {
  return crypto.randomUUID();
}

export function nowIso() {
  return new Date().toISOString();
}
