// Piagam juara desain "Modern" — A4 mendatar 1754×1240 (150 dpi), sama untuk cetak & kirim WA
import { loadImg, rr } from './flyer.js';

const SANS = 'Arial, Helvetica, sans-serif';
const SERIF = 'Georgia, "Times New Roman", serif';
export const roman = (l) => String(l).replace(/\b(\d)\b/, (_, d) => ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'][+d] || d);
function spaced(c, text, x, y, sp) { for (const ch of text) { c.fillText(ch, x, y); x += c.measureText(ch).width + sp; } return x; }
function spacedW(c, text, sp) { let w = 0; for (const ch of text) w += c.measureText(ch).width + sp; return w - sp; }
function fit(c, text, weight, family, max, min, w) { let s = max; do { c.font = `${weight} ${s}px ${family}`; if (c.measureText(text).width <= w) return s; s -= 2; } while (s > min); return min; }

// Daftar penerima dari teks "Juara 1 | Nama A / Nama B"
export function parseRecipients(text, mode) {
  const out = [];
  String(text || '').split('\n').map((l) => l.split('|').map((x) => x.trim())).filter((x) => x[0] && x[1]).forEach(([rank, who, extra]) => {
    const names = mode === 'player' && who.includes('/') ? who.split('/').map((x) => x.trim()).filter(Boolean) : [who];
    names.forEach((n) => out.push({ rank, name: n, partner: names.length > 1 ? names.filter((x) => x !== n).join(' & ') : '', extra: extra || '' }));
  });
  return out;
}

// o: { rank, name, partner, title, event, place, logo, sigs:[{role,name,img}] }
export async function certCanvas(o) {
  const W = 1754; const H = 1240; const k = W / 297; const pt = 2.083;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d');
  c.fillStyle = '#fffdf8'; c.fillRect(0, 0, W, H);
  // Panel kiri merah-emas
  const sw = 78 * k; const g = c.createLinearGradient(0, 0, sw * 1.2, H);
  g.addColorStop(0, '#5c0f15'); g.addColorStop(0.55, '#8e1b23'); g.addColorStop(1, '#b8862a'); c.fillStyle = g; c.fillRect(0, 0, sw, H);
  const x0 = sw - 9 * k; const gs = c.createLinearGradient(0, 0, 0, H);
  gs.addColorStop(0, '#d5a323'); gs.addColorStop(0.5, '#f3d27a'); gs.addColorStop(1, '#d5a323');
  c.beginPath(); c.moveTo(x0, 0); c.lineTo(x0 + 9 * k, 0); c.lineTo(x0 + 18 * k, H / 2); c.lineTo(x0 + 9 * k, H); c.lineTo(x0, H); c.closePath(); c.fillStyle = gs; c.fill();
  // Bingkai tipis
  c.strokeStyle = '#e8cf8a'; c.lineWidth = 3; c.strokeRect(sw + 14 * k, 8 * k, W - sw - 22 * k, H - 16 * k);
  const cx = sw / 2;
  const lg = await loadImg(o.logo || '/icons/icon-192.png');
  if (lg) { const ls = 34 * k; rr(c, cx - ls / 2, 18 * k, ls, ls, 6 * k); c.fillStyle = '#fff'; c.fill(); const s = Math.min((ls - 6 * k) / lg.width, (ls - 6 * k) / lg.height); c.drawImage(lg, cx - (lg.width * s) / 2, 18 * k + ls / 2 - (lg.height * s) / 2, lg.width * s, lg.height * s); }
  // Medali
  const my = H / 2; const mr = 22 * k;
  c.save(); c.shadowColor = 'rgba(0,0,0,.3)'; c.shadowBlur = 4 * k; c.shadowOffsetY = 2 * k; c.beginPath(); c.arc(cx, my, mr, 0, Math.PI * 2);
  const mg = c.createRadialGradient(cx - mr * 0.3, my - mr * 0.4, 0, cx, my, mr); mg.addColorStop(0, '#fff3c4'); mg.addColorStop(0.55, '#d5a323'); mg.addColorStop(1, '#9c6d12'); c.fillStyle = mg; c.fill(); c.restore();
  c.lineWidth = 2 * k; c.strokeStyle = '#f6e3a6'; c.beginPath(); c.arc(cx, my, mr - k, 0, Math.PI * 2); c.stroke();
  const dg = String(o.rank).match(/(\d+)/); c.fillStyle = '#5c0f15'; c.textAlign = 'center';
  if (dg) { c.font = `bold ${Math.round(30 * pt)}px ${SANS}`; c.fillText(dg[1], cx, my + 12); c.font = `800 ${Math.round(9 * pt)}px ${SANS}`; c.fillText('J U A R A', cx, my + 48); }
  else { c.font = `bold 60px ${SANS}`; c.fillText('🏆', cx, my + 20); }
  c.fillStyle = 'rgba(255,255,255,.85)'; c.font = `${Math.round(8 * pt)}px ${SANS}`; c.fillText('DOMINOX · TURNAMEN DOMINO', cx, H - 18 * k); c.textAlign = 'left';

  // Isi
  const X = sw + 28 * k; const R = W - 24 * k; const w = R - X; let y = 22 * k + 30;
  const tw = String(o.title || 'SERTIFIKAT PENGHARGAAN').trim().split(/\s+/); const kick = tw.length > 1 ? tw.shift() : ''; const big = tw.join(' ');
  if (kick) { c.fillStyle = '#b8862a'; c.font = `bold ${Math.round(11 * pt)}px ${SANS}`; spaced(c, kick.toUpperCase(), X, y, 10); y += 18; }
  const fs = fit(c, big, '900', SANS, Math.round(34 * pt), 40, w); c.fillStyle = '#781720'; c.font = `900 ${fs}px ${SANS}`; y += fs; c.fillText(big, X, y); y += 8 * k;
  c.fillStyle = '#776b68'; c.font = `${Math.round(11 * pt)}px ${SANS}`; y += 22; c.fillText('Dengan bangga diberikan kepada', X, y);
  const nf = fit(c, o.name, 'bold', SERIF, Math.round(36 * pt), 40, w); c.fillStyle = '#2b1d1a'; c.font = `bold ${nf}px ${SERIF}`; y += 2 * k + nf; c.fillText(o.name, X, y);
  y += 2 * k + 8; c.fillStyle = '#d5a323'; c.fillRect(X, y, w, 0.6 * k); y += 2 * k + 24;
  c.fillStyle = '#5b4a44'; c.font = `${Math.round(11 * pt)}px ${SANS}`;
  const sub = [o.partner ? 'berpasangan dengan ' + o.partner : '', o.extra || ''].filter(Boolean).join(' · ');
  if (sub) c.fillText(sub, X, y);
  // Pita peringkat
  y += 7 * k + 10; c.font = `900 ${Math.round(20 * pt)}px ${SANS}`; const rk = roman(o.rank).toUpperCase(); const pad = 8 * k;
  const rw = Math.min(spacedW(c, rk, 6) + pad * 2, w); const rh = 42 + 5 * k;
  rr(c, X, y, rw, rh, 2 * k); c.fillStyle = '#781720'; c.fill(); c.fillStyle = '#fff'; spaced(c, rk, X + pad, y + 42 + 1.2 * k, 6); y += rh + 3 * k + 28;
  c.fillStyle = '#2b1d1a'; c.font = `${Math.round(12.5 * pt)}px ${SANS}`; c.fillText('dalam ', X, y); const dw = c.measureText('dalam ').width;
  c.fillStyle = '#781720'; c.font = `bold ${Math.round(12.5 * pt)}px ${SANS}`; let tn = String(o.event || 'Turnamen Domino');
  while (c.measureText(tn).width > w - dw && tn.length > 4) tn = tn.slice(0, -2); c.fillText(tn, X + dw, y);
  if (o.place) { y += 2 * k + 22; c.fillStyle = '#776b68'; c.font = `${Math.round(10 * pt)}px ${SANS}`; c.fillText(o.place, X, y); }

  // Tanda tangan
  const sy = H - 16 * k; const sw2 = 70 * k; const gap = 20 * k;
  for (let j = 0; j < 2; j++) {
    const sx = X + j * (sw2 + gap); const sg = (o.sigs || [])[j] || {};
    if (!sg.role && !sg.name && !sg.img) continue;
    c.fillStyle = '#2b1d1a'; c.fillRect(sx, sy - 30, sw2, 0.4 * k);
    c.font = `800 ${Math.round(11 * pt)}px ${SANS}`; c.fillText(sg.name || '....................................', sx, sy - 4);
    const im = await loadImg(sg.img);
    if (im) { let ih = 19 * k; let iw = (im.width * ih) / im.height; if (iw > 66 * k) { iw = 66 * k; ih = (im.height * iw) / im.width; } c.drawImage(im, sx, sy - 32 - ih, iw, ih); }
    c.fillStyle = '#5b4a44'; c.font = `${Math.round(10 * pt)}px ${SANS}`; c.fillText(sg.role || '', sx, sy - 32 - 20 * k - 10);
  }
  return cv;
}

// Tanda tangan: latar putih/terang jadi transparan, hasil PNG
export async function cleanSignature(file, max = 700) {
  const url = URL.createObjectURL(file);
  try {
    const im = await loadImg(url); if (!im) throw new Error('Gambar tanda tangan tidak bisa dibaca.');
    const s = Math.min(1, max / Math.max(im.width, im.height));
    const cv = document.createElement('canvas'); cv.width = Math.round(im.width * s); cv.height = Math.round(im.height * s);
    const x = cv.getContext('2d'); x.drawImage(im, 0, 0, cv.width, cv.height);
    const d = x.getImageData(0, 0, cv.width, cv.height); const a = d.data;
    for (let i = 0; i < a.length; i += 4) { const l = (a[i] + a[i + 1] + a[i + 2]) / 3; if (l > 200) a[i + 3] = 0; else if (l > 150) a[i + 3] = Math.round((a[i + 3] * (200 - l)) / 50); }
    x.putImageData(d, 0, 0);
    return await new Promise((ok) => cv.toBlob((b) => ok(new File([b], 'ttd.png', { type: 'image/png' })), 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}
