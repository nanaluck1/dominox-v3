// OCR layar "PERHITUNGAN" HGI — berjalan di HP (Tesseract.js), gambar tidak dikirim ke server untuk dibaca
import { parseHeader } from './ocr-parse.js';

const CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
let workerP = null;

function loadScript(src) {
  return new Promise((ok, no) => {
    if (window.Tesseract) return ok();
    const s = document.createElement('script'); s.src = src; s.async = true;
    s.onload = () => ok(); s.onerror = () => no(new Error('Mesin pembaca gambar gagal dimuat. Cek koneksi internet, atau isi skor manual.'));
    document.head.appendChild(s);
  });
}
async function getWorker(onStatus) {
  if (!workerP) {
    workerP = (async () => {
      onStatus && onStatus('Menyiapkan pembaca gambar (sekali saja)…');
      await loadScript(CDN);
      const w = await window.Tesseract.createWorker('eng');
      await w.setParameters({ tessedit_pageseg_mode: '6' });
      return w;
    })().catch((e) => { workerP = null; throw e; });
  }
  return workerP;
}

export function loadImage(file) {
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(file); const im = new Image();
    im.onload = () => { ok(im); setTimeout(() => URL.revokeObjectURL(url), 1000); };
    im.onerror = () => no(new Error('Gambar tidak bisa dibuka.'));
    im.src = url;
  });
}

// Potong bagian gambar → hitam-putih tajam (teks gelap di latar terang) agar mudah dibaca
function region(im, x0, y0, x1, y1, { scale = 3, th = 110 } = {}) {
  const W = im.naturalWidth; const H = im.naturalHeight;
  const sx = Math.round(W * x0); const sy = Math.round(H * y0); const sw = Math.round(W * (x1 - x0)); const sh = Math.round(H * (y1 - y0));
  const cv = document.createElement('canvas'); cv.width = sw * scale; cv.height = sh * scale;
  const c = cv.getContext('2d', { willReadFrequently: true });
  c.imageSmoothingQuality = 'high'; c.drawImage(im, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
  const d = c.getImageData(0, 0, cv.width, cv.height); const a = d.data;
  // Kanal paling terang (teks oranye/abu tetap terbaca), lalu regangkan kontras (persentil 2%–99,5%)
  const v = new Uint8ClampedArray(a.length / 4); const hist = new Uint32Array(256);
  for (let i = 0, j = 0; i < a.length; i += 4, j++) { const m = Math.max(a[i], a[i + 1], a[i + 2]); v[j] = m; hist[m]++; }
  const pct = (p) => { let acc = 0; const lim = v.length * p; for (let k = 0; k < 256; k++) { acc += hist[k]; if (acc >= lim) return k; } return 255; };
  const lo = pct(0.02); const span = Math.max(1, pct(0.995) - lo);
  for (let i = 0, j = 0; i < a.length; i += 4, j++) { const s = ((v[j] - lo) * 255) / span; const o = s > th ? 0 : 255; a[i] = a[i + 1] = a[i + 2] = o; a[i + 3] = 255; }
  c.putImageData(d, 0, 0);
  return cv;
}

// Baca satu screenshot: { room, left, right, left_text, right_text }
export async function readScreenshot(file, onStatus) {
  if (window.DX_OCR_MOCK) return window.DX_OCR_MOCK(file);
  const im = await loadImage(file);
  if (im.naturalWidth < im.naturalHeight) throw new Error('Gunakan screenshot layar mendatar (landscape) dari layar PERHITUNGAN.');
  const w = await getWorker(onStatus);
  onStatus && onStatus('Membaca skor…');
  const head = (await w.recognize(region(im, 0.13, 0.035, 0.29, 0.16))).data.text;
  const h = parseHeader(head);
  if (h.left === null) { // cadangan: angka besar di tengah
    const big = (await w.recognize(region(im, 0.43, 0.38, 0.57, 0.56, { scale: 1, th: 150 }))).data.text;
    const mm = big.match(/(\d{1,2})\s*[:;.]?\s*(\d{1,2})/);
    if (mm) { h.left = Number(mm[1]); h.right = Number(mm[2]); }
  }
  onStatus && onStatus('Membaca nama pemain…');
  const left = (await w.recognize(region(im, 0.1, 0.27, 0.5, 0.38, { scale: 2, th: 120 }))).data.text;
  const right = (await w.recognize(region(im, 0.5, 0.27, 0.9, 0.38, { scale: 2, th: 120 }))).data.text;
  return { ...h, left_text: left.replace(/\s+/g, ' ').trim().slice(0, 300), right_text: right.replace(/\s+/g, ' ').trim().slice(0, 300) };
}

// Kecilkan screenshot untuk bukti laporan (±100 KB)
export async function shrinkShot(file, max = 1100) {
  const im = await loadImage(file);
  const s = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
  const cv = document.createElement('canvas'); cv.width = Math.round(im.naturalWidth * s); cv.height = Math.round(im.naturalHeight * s);
  cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
  return new Promise((ok) => cv.toBlob((b) => ok(new File([b], 'hasil.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.72));
}
export { region as _region };
