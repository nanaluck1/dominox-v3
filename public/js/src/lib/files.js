// Unggah & ambil file gambar di R2 (binding FILES)
import { HttpError } from './http.js';

const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
export const MAX_IMAGE_BYTES = 2.5 * 1024 * 1024;

// Cek tanda tangan file agar benar-benar gambar (bukan sekadar nama .jpg)
function sniff(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45) return 'image/webp';
  return null;
}

export async function readImage(file) {
  if (!file || typeof file === 'string' || typeof file.arrayBuffer !== 'function') throw new HttpError(400, 'Foto wajib dilampirkan.', 'invalid');
  if (file.size > MAX_IMAGE_BYTES) throw new HttpError(413, 'Ukuran foto maksimal 2,5 MB.', 'too_large');
  const buf = new Uint8Array(await file.arrayBuffer());
  const type = sniff(buf);
  if (!type) throw new HttpError(400, 'File harus berupa foto (JPG, PNG, atau WEBP).', 'invalid');
  return { buf, type, ext: TYPES[type] };
}

export async function putImage(env, key, img) {
  if (!env.FILES) throw new HttpError(503, 'Penyimpanan file belum aktif.', 'no_storage');
  await env.FILES.put(key, img.buf, { httpMetadata: { contentType: img.type } });
  return key;
}

export async function getFileResponse(env, key, { cacheSeconds = 0 } = {}) {
  if (!env.FILES || !key || key.includes('..')) throw new HttpError(404, 'File tidak ditemukan.', 'not_found');
  const obj = await env.FILES.get(key);
  if (!obj) throw new HttpError(404, 'File tidak ditemukan.', 'not_found');
  const headers = new Headers();
  headers.set('Content-Type', (obj.httpMetadata && obj.httpMetadata.contentType) || 'application/octet-stream');
  headers.set('Cache-Control', cacheSeconds ? `public, max-age=${cacheSeconds}` : 'private, no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(obj.body, { headers });
}
