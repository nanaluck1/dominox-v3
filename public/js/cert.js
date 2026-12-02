// Piagam juara desain "X-Series" — A4 mendatar 1754×1240 (150 dpi), sama untuk cetak & kirim WA
import { loadImg, rr, drawQr, tile } from './flyer.js';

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

// Piagam desain "X-Series" (A4 mendatar 1754×1240) — selaras flyer X-Series: panel merah tua bergradasi + kartu domino, kartu krem di kanan
// o: { rank, name, partner, title, event, place, logo, sigs:[{role,name,img}], achievement, certNo, verifyUrl, stamp, stampAt (0 kiri / 1 kanan), seriesName, seriesNo, seasonName }
export async function certCanvas(o) {
  const W = 1754; const H = 1240;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d');
  // Latar merah tua seperti flyer
  const bg = c.createRadialGradient(W * 0.2, H * 0.2, 0, W * 0.2, H * 0.2, H * 1.3);
  bg.addColorStop(0, '#a3242e'); bg.addColorStop(0.45, '#6f1219'); bg.addColorStop(1, '#3b080c'); c.fillStyle = bg; c.fillRect(0, 0, W, H);
  const gl = c.createRadialGradient(150, H - 160, 0, 150, H - 160, 520); gl.addColorStop(0, 'rgba(245,200,90,.28)'); gl.addColorStop(1, 'rgba(245,200,90,0)'); c.fillStyle = gl; c.fillRect(0, 0, W, H);
  const PW = 600; // lebar panel kiri
  // Kartu domino hiasan
  const rnk = Number((String(o.rank).match(/(\d+)/) || [])[1]) || 0;
  if (rnk >= 1 && rnk <= 6 && /^juara\s*\d/i.test(String(o.rank))) { // balak sesuai peringkat (Juara I = 1-1, II = 2-2, III = 3-3) di depan balak 5-5 ciri DominoX
    tile(c, 440, 640, 118, 10, 5, 5); tile(c, 330, 760, 130, -14, rnk, rnk);
  } else { tile(c, 330, 690, 110, -16, 6, 3); tile(c, 455, 640, 120, 8, 5, 5); tile(c, 395, 900, 104, 22, 4, 2); }
  // Logo penyelenggara: lencana bundar krem bercincin emas
  const cx = 150; const lg = await loadImg(o.logo || '/icons/icon-192.png');
  if (lg) {
    const r0 = 74; const ly = 140;
    c.save(); c.shadowColor = 'rgba(0,0,0,.4)'; c.shadowBlur = 18; c.shadowOffsetY = 6;
    const gr = c.createLinearGradient(cx - r0, ly - r0, cx + r0, ly + r0); gr.addColorStop(0, '#f6e3a6'); gr.addColorStop(0.5, '#d5a323'); gr.addColorStop(1, '#9c6d12');
    c.beginPath(); c.arc(cx, ly, r0, 0, Math.PI * 2); c.fillStyle = gr; c.fill(); c.restore();
    c.beginPath(); c.arc(cx, ly, r0 - 8, 0, Math.PI * 2); c.fillStyle = '#fffaf0'; c.fill();
    const inner = (r0 - 14) * 2 * 0.9; const s = Math.min(inner / lg.width, inner / lg.height); c.drawImage(lg, cx - (lg.width * s) / 2, ly - (lg.height * s) / 2, lg.width * s, lg.height * s);
  }
  // Judul seri
  const L = 76;
  c.fillStyle = '#f6d77a'; c.font = `800 22px ${SANS}`; spaced(c, 'TURNAMEN DOMINO ONLINE', L, 290, 3);
  const sname = String(o.seriesName || '').replace(/\s*·.*$/, '');
  const mm = sname.match(/(X-?SERIES)/i);
  const head = mm ? 'X-SERIES' : (String(o.event || 'TURNAMEN').split('·')[0].trim().toUpperCase());
  c.font = `900 ${fit(c, head, '900', SANS, 118, 60, PW - L - 40)}px ${SANS}`;
  c.fillStyle = 'rgba(0,0,0,.28)'; c.fillText(head, L, 404); c.fillStyle = '#fff'; c.fillText(head, L, 398);
  let y = 430;
  if (o.seriesNo) {
    const bt = 'SERI #' + o.seriesNo; c.font = `900 40px ${SANS}`; const bw = c.measureText(bt).width + 56;
    const g = c.createLinearGradient(L, 0, L + bw, 0); g.addColorStop(0, '#b8862a'); g.addColorStop(0.5, '#f6d77a'); g.addColorStop(1, '#b8862a');
    rr(c, L, y, bw, 64, 12); c.fillStyle = g; c.fill(); c.fillStyle = '#3b080c'; c.fillText(bt, L + 28, y + 47); y += 64;
  }
  const sub = [sname.replace(/X-?SERIES/i, '').replace(/\s+/g, ' ').trim(), o.seasonName].filter(Boolean).join(' · ');
  if (sub) { c.fillStyle = '#fbe9c4'; c.font = `600 26px ${SANS}`; c.fillText(sub.slice(0, 40), L, y + 50); }
  c.fillStyle = 'rgba(251,233,196,.75)'; c.font = `700 18px ${SANS}`; spaced(c, 'DOMINOX · PLATFORM TURNAMEN DOMINO', L, H - 60, 2);

  // Kartu krem kanan
  const CX = PW; const CY = 48; const CW = W - PW - 48; const CH = H - 96;
  c.save(); c.shadowColor = 'rgba(0,0,0,.35)'; c.shadowBlur = 30; c.shadowOffsetY = 10; rr(c, CX, CY, CW, CH, 26); c.fillStyle = '#fffdf8'; c.fill(); c.restore();
  rr(c, CX + 16, CY + 16, CW - 32, CH - 32, 18); c.lineWidth = 3; c.strokeStyle = '#e8cf8a'; c.stroke();
  // Domino samar di pojok kartu (watermark)
  c.save(); c.globalAlpha = 0.07; tile(c, CX + CW - 250, CY + 70, 120, 18, 5, 5); c.restore();
  const X = CX + 90; const R = CX + CW - 80; const w = R - X; y = CY + 120;
  const tw = String(o.title || 'SERTIFIKAT PENGHARGAAN').trim().split(/\s+/); const kick = tw.length > 1 ? tw.shift() : ''; const big = tw.join(' ');
  if (kick) { c.fillStyle = '#b8862a'; c.font = `bold 24px ${SANS}`; spaced(c, kick.toUpperCase(), X, y, 10); y += 14; }
  const fs = fit(c, big, '900', SANS, 76, 40, w); c.fillStyle = '#781720'; c.font = `900 ${fs}px ${SANS}`; y += fs; c.fillText(big, X, y);
  y += 56; c.fillStyle = '#776b68'; c.font = `24px ${SANS}`; c.fillText('Dengan bangga diberikan kepada', X, y);
  const nf = fit(c, o.name, 'bold', SERIF, 84, 40, w); c.fillStyle = '#2b1d1a'; c.font = `bold ${nf}px ${SERIF}`; y += 14 + nf; c.fillText(o.name, X, y);
  y += 20; c.fillStyle = '#d5a323'; c.fillRect(X, y, w, 3); y += 42;
  c.fillStyle = '#5b4a44'; c.font = `24px ${SANS}`; if (o.partner) c.fillText('berpasangan dengan ' + o.partner, X, y);
  // Pita peringkat berwarna emas / perak / perunggu
  const rn = Number((String(o.rank).match(/(\d+)/) || [])[1]) || 1;
  const RC = rn === 2 ? ['#8e979f', '#eef1f4', '#8e979f', '#2f3a44'] : rn === 3 ? ['#9a5a26', '#f0c08f', '#9a5a26', '#3d1c06'] : ['#b8862a', '#f6d77a', '#b8862a', '#3b080c'];
  y += 34; c.font = `900 44px ${SANS}`; const rk = roman(o.rank).toUpperCase(); const rw = spacedW(c, rk, 8) + 70; const rh = 76;
  const rg = c.createLinearGradient(X, 0, X + rw, 0); rg.addColorStop(0, RC[0]); rg.addColorStop(0.5, RC[1]); rg.addColorStop(1, RC[2]);
  c.save(); c.shadowColor = 'rgba(0,0,0,.18)'; c.shadowBlur = 8; c.shadowOffsetY = 3; rr(c, X, y, rw, rh, 12); c.fillStyle = rg; c.fill(); c.restore();
  c.fillStyle = RC[3]; spaced(c, rk, X + 35, y + 55, 8); y += rh + 54;
  c.fillStyle = '#2b1d1a'; c.font = `26px ${SANS}`; c.fillText('dalam ', X, y); const dw = c.measureText('dalam ').width;
  c.fillStyle = '#781720'; c.font = `bold 26px ${SANS}`; let tn = String(o.event || 'Turnamen Domino'); while (c.measureText(tn).width > w - dw && tn.length > 4) tn = tn.slice(0, -2); c.fillText(tn, X + dw, y);
  if (o.place) { y += 38; c.fillStyle = '#776b68'; c.font = `21px ${SANS}`; c.fillText(o.place, X, y); }
  if (o.achievement) { y += 54; c.fillStyle = '#b8862a'; c.fillRect(X, y - 24, 4, 32); c.fillStyle = '#5b4a44'; c.font = `italic 24px ${SERIF}`; c.fillText(o.achievement, X + 18, y); }
  // QR verifikasi
  const by = CY + CH - 70;
  if (o.verifyUrl) {
    const qs = 150; const qx = R - qs; const qy = by - qs - 22;
    drawQr(c, o.verifyUrl, qx, qy, qs);
    c.fillStyle = '#776b68'; c.font = `15px ${SANS}`; c.textAlign = 'center'; c.fillText('Scan untuk verifikasi', qx + qs / 2, qy + qs + 20);
    if (o.certNo) { c.font = `bold 15px ${SANS}`; c.fillText('No. ' + o.certNo, qx + qs / 2, qy - 10); }
    c.textAlign = 'left';
  }
  // Tanda tangan + stempel
  const sw2 = 300; const gap = 50; const stamp = await loadImg(o.stamp);
  for (let j = 0; j < 2; j++) {
    const sx = X + j * (sw2 + gap); const sg = (o.sigs || [])[j] || {};
    if (!sg.role && !sg.name && !sg.img) continue;
    if (stamp && j === (o.stampAt ?? 1)) { const st = 170; c.save(); c.globalAlpha = 0.85; c.drawImage(stamp, sx + sw2 * 0.6, by - 30 - st * 0.72, st, st * (stamp.height / stamp.width)); c.restore(); }
    c.fillStyle = '#5b4a44'; c.font = `21px ${SANS}`; c.fillText(sg.role || '', sx, by - 160);
    const im = await loadImg(sg.img);
    if (im) { let ih = 100; let iw = (im.width * ih) / im.height; if (iw > sw2) { iw = sw2; ih = (im.height * iw) / im.width; } c.drawImage(im, sx, by - 34 - ih, iw, ih); }
    c.fillStyle = '#2b1d1a'; c.fillRect(sx, by - 30, sw2, 2); c.font = `800 23px ${SANS}`; c.fillText(sg.name || '....................................', sx, by);
  }
  return cv;
}
