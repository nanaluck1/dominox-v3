// Flyer otomatis (1080×1350) dari data turnamen — digambar di HP, tidak disimpan di server
import QR from './qr.js';

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
export function loadImg(src) {
  return new Promise((ok) => { if (!src) return ok(null); const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
}
export function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function fitFont(c, text, weight, max, min, width) { let s = max; do { c.font = `${weight} ${s}px ${FONT}`; if (c.measureText(text).width <= width) return s; s -= 2; } while (s > min); return min; }
function wrap(c, text, x, y, w, lh, maxLines = 3) {
  const words = String(text).split(/\s+/); let line = ''; let n = 0;
  for (const wd of words) {
    const t = line ? line + ' ' + wd : wd;
    if (c.measureText(t).width > w && line) { c.fillText(line, x, y); y += lh; line = wd; if (++n >= maxLines) return y; } else line = t;
  }
  if (line) { c.fillText(line, x, y); y += lh; }
  return y;
}
// Kartu domino hiasan
export function tile(c, x, y, w, rot, top, bot) {
  const h = w * 2; c.save(); c.translate(x + w / 2, y + h / 2); c.rotate((rot * Math.PI) / 180); c.translate(-w / 2, -h / 2);
  c.shadowColor = 'rgba(0,0,0,.45)'; c.shadowBlur = 22; c.shadowOffsetY = 12; rr(c, 0, 0, w, h, w * 0.14); c.fillStyle = '#fffaf0'; c.fill(); c.shadowColor = 'transparent';
  c.lineWidth = w * 0.05; c.strokeStyle = '#d5a323'; c.stroke(); c.beginPath(); c.moveTo(w * 0.12, h / 2); c.lineTo(w * 0.88, h / 2); c.lineWidth = w * 0.04; c.stroke();
  const P = { 1: [[50, 50]], 2: [[28, 28], [72, 72]], 3: [[28, 28], [50, 50], [72, 72]], 4: [[28, 28], [72, 28], [28, 72], [72, 72]], 5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]], 6: [[28, 25], [72, 25], [28, 50], [72, 50], [28, 75], [72, 75]] };
  c.fillStyle = '#781720';
  [[top, 0], [bot, w]].forEach(([n, oy]) => (P[n] || []).forEach(([px, py]) => { c.beginPath(); c.arc((px / 100) * w, oy + (py / 100) * w, w * 0.09, 0, Math.PI * 2); c.fill(); }));
  c.restore();
}
export function drawQr(c, text, x, y, size) {
  let q = null;
  for (let t = 2; t <= 14 && !q; t++) { try { q = new QR(t, 1); q.addData(text); q.make(); } catch { q = null; } }
  if (!q) return false;
  const n = q.getModuleCount(); const m = 2; const cell = size / (n + 2 * m);
  c.fillStyle = '#fff'; c.fillRect(x, y, size, size); c.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) c.fillRect(Math.floor(x + (k + m) * cell), Math.floor(y + (r + m) * cell), Math.ceil(cell), Math.ceil(cell));
  return true;
}
const rp = (n) => 'Rp' + Math.round(Number(n || 0)).toLocaleString('id-ID');
const fdate = (v) => (v ? new Date(v).toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' }) : 'Segera diumumkan');
const ftime = (v) => (v ? new Date(v).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }) + ' WIB' : '-');

// t: data turnamen publik; link: alamat pendaftaran (untuk QR)
export async function makeFlyer(t, link) {
  const W = 1080; const H = 1350;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d');
  const bg = c.createRadialGradient(W * 0.75, H * 0.18, 0, W * 0.75, H * 0.18, H * 1.05);
  bg.addColorStop(0, '#a3242e'); bg.addColorStop(0.45, '#6f1219'); bg.addColorStop(1, '#3b080c'); c.fillStyle = bg; c.fillRect(0, 0, W, H);
  const gl = c.createRadialGradient(W - 100, 90, 0, W - 100, 90, 380); gl.addColorStop(0, 'rgba(245,200,90,.35)'); gl.addColorStop(1, 'rgba(245,200,90,0)'); c.fillStyle = gl; c.fillRect(0, 0, W, H);
  tile(c, W - 300, 90, 104, -14, 5, 5); tile(c, W - 160, 46, 104, 9, 6, 3); tile(c, W - 228, 276, 104, -3, 4, 2);

  // Logo + penyelenggara
  const logo = await loadImg(t.logo_url || '/icons/icon-192.png');
  if (logo) {
    c.save(); c.beginPath(); c.arc(126, 124, 56, 0, Math.PI * 2); c.fillStyle = '#fff'; c.fill(); c.lineWidth = 6; c.strokeStyle = 'rgba(246,215,122,.9)'; c.stroke(); c.clip();
    const s = Math.min(112 / logo.width, 112 / logo.height); c.drawImage(logo, 126 - (logo.width * s) / 2, 124 - (logo.height * s) / 2, logo.width * s, logo.height * s); c.restore();
  }
  c.fillStyle = '#f6d77a'; c.font = `800 26px ${FONT}`;
  let org = String(t.organizer_name || 'DominoX').toUpperCase(); while (c.measureText(org).width > 480 && org.length > 4) org = org.slice(0, -2);
  c.fillText(org, 200, 118);
  c.fillStyle = '#fbe9c4'; c.font = `600 20px ${FONT}`; c.fillText(String(t.series_name || 'Turnamen Domino').slice(0, 46), 200, 148);

  // Judul (+ lencana SERI #n)
  const name = String(t.name || 'Turnamen'); const mm = name.match(/^(.*?)\s*(#\s*\d+|seri\s*#?\s*\d+)\s*$/i);
  const big = (mm ? mm[1] : name).trim().toUpperCase();
  let badge = t.series_no ? '#' + t.series_no : mm ? mm[2].replace(/^seri\s*/i, '').replace(/\s+/g, '') : '';
  if (badge && badge[0] !== '#') badge = '#' + badge;
  c.fillStyle = '#f6d77a'; c.font = `800 30px ${FONT}`; c.fillText('TURNAMEN DOMINO ONLINE', 70, 240);
  // Judul besar: maks 3 baris selebar 640px (tidak menabrak gambar domino)
  const wrapTitle = (size) => {
    c.font = `900 ${size}px ${FONT}`; const out = []; let line = '';
    for (const w of big.split(/\s+/)) { const tt = line ? line + ' ' + w : w; if (c.measureText(tt).width > 640 && line) { out.push(line); line = w; } else line = tt; }
    if (line) out.push(line);
    return out;
  };
  let fs = 128; let lines = wrapTitle(fs);
  while (fs > 36 && (lines.length > (fs > 80 ? 1 : 3) || lines.some((l) => { c.font = `900 ${fs}px ${FONT}`; return c.measureText(l).width > 640; }))) { fs -= 4; lines = wrapTitle(fs); }
  let y = 250 + fs * 0.95; let last = y;
  for (const l of lines) { c.font = `900 ${fs}px ${FONT}`; c.fillStyle = 'rgba(0,0,0,.25)'; c.fillText(l, 70, y + 6); c.fillStyle = '#fff'; c.fillText(l, 70, y); last = y; y += fs * 0.98; }
  y = last + 30;
  if (badge) {
    c.font = `900 46px ${FONT}`; const bw = c.measureText('SERI ' + badge).width + 68;
    const g = c.createLinearGradient(70, 0, 70 + bw, 0); g.addColorStop(0, '#b8862a'); g.addColorStop(0.5, '#f6d77a'); g.addColorStop(1, '#b8862a');
    rr(c, 70, y, bw, 74, 14); c.fillStyle = g; c.fill(); c.fillStyle = '#3b080c'; c.fillText('SERI ' + badge, 104, y + 54); y += 74;
  }
  y += 30;
  if (t.reg_quota) {
    const full = t.main_count >= t.reg_quota;
    const qt = `KUOTA ${t.reg_quota} PEMAIN · ${Math.floor(t.reg_quota / 2)} PASANG · ${full ? 'PENUH' : 'SISA ' + (t.reg_quota - (t.main_count || 0))}`;
    c.font = `800 28px ${FONT}`; const qw = Math.min(c.measureText(qt).width + 52, W - 140);
    rr(c, 70, y, qw, 58, 29); c.fillStyle = full ? '#5b4b48' : '#1F6B4A'; c.fill(); c.lineWidth = 2; c.strokeStyle = '#f6d77a'; c.stroke(); c.fillStyle = '#fff'; c.fillText(qt, 96, y + 39); y += 70;
  } else if (t.series_name) {
    c.fillStyle = '#fbe9c4'; c.font = `700 30px ${FONT}`; c.fillText('Kumpulkan poin seri — rebut Juara Umum!', 70, y + 30); y += 50;
  }
  y = Math.max(y + 14, 560);

  // Kotak info
  const boxes = [['📅 TANGGAL', fdate(t.starts_at)], ['⏰ JAM MAIN', t.play_time || ftime(t.starts_at)], ['🎮 MAIN', 'Online · HGI'], ['💳 BIAYA DAFTAR', t.fee && t.fee.on ? 'Mulai ' + rp(t.fee.amount) : 'Gratis']];
  boxes.forEach(([k, v], i) => {
    const bx = 70 + (i % 2) * 480; const by = y + Math.floor(i / 2) * 112;
    rr(c, bx, by, 460, 98, 22); c.fillStyle = 'rgba(255,250,240,.1)'; c.fill(); c.lineWidth = 2; c.strokeStyle = 'rgba(246,215,122,.55)'; c.stroke();
    c.fillStyle = '#f6d77a'; c.font = `700 20px ${FONT}`; c.fillText(k, bx + 24, by + 36);
    c.fillStyle = '#fff'; c.font = `800 ${fitFont(c, v, '800', 34, 20, 415)}px ${FONT}`; c.fillText(v, bx + 24, by + 78);
  });
  y += 238;

  // Cara ikut + QR (alamat web di bawah garis, tidak menimpa langkah)
  const ph = 268; let host = ''; try { host = new URL(link).host; } catch { /* abaikan */ }
  rr(c, 70, y, W - 140, ph, 26); c.fillStyle = '#fffaf0'; c.fill(); c.fillStyle = '#d5a323'; rr(c, 70, y + ph - 8, W - 140, 8, 4); c.fill();
  c.fillStyle = '#781720'; c.font = `800 26px ${FONT}`; c.fillText('CARA IKUT', 98, y + 46);
  const elig = String(t.eligibility || '').trim();
  const steps = [['Scan QR', ' / buka web, tekan DAFTAR'], ['Daftar perorangan', ' — pasangan diacak'], elig ? [elig, ''] : ['Siapa cepat', ' dia dapat']];
  const textW = W - 70 - 28 - 176 - 30 - 156; // sampai sebelum QR
  steps.forEach(([a, b], i) => {
    const sy = y + 88 + i * 46;
    c.fillStyle = '#781720'; c.beginPath(); c.arc(121, sy - 9, 20, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#fff'; c.font = `900 21px ${FONT}`; c.textAlign = 'center'; c.fillText(String(i + 1), 121, sy - 1); c.textAlign = 'left';
    const fa = fitFont(c, a, '800', 24, 16, textW); c.font = `800 ${fa}px ${FONT}`; c.fillStyle = '#781720'; c.fillText(a, 156, sy); const aw = c.measureText(a).width;
    if (b) { c.font = `${fa}px ${FONT}`; c.fillStyle = '#2b1d1a'; let rest = b; while (c.measureText(rest).width > textW - aw && rest.length > 3) rest = rest.slice(0, -2); c.fillText(rest, 156 + aw, sy); }
  });
  if (host && !/^(localhost|127\.)/.test(host)) {
    c.strokeStyle = 'rgba(120,23,32,.18)'; c.lineWidth = 2; c.beginPath(); c.moveTo(98, y + 206); c.lineTo(98 + textW + 58, y + 206); c.stroke();
    c.font = `700 ${fitFont(c, host, '700', 24, 16, textW + 20)}px ${FONT}`; c.fillStyle = '#5b4a44'; c.fillText('Web:', 98, y + 242);
    const lw = c.measureText('Web: ').width; c.font = `800 ${fitFont(c, host, '800', 24, 16, textW + 40 - lw)}px ${FONT}`; c.fillStyle = '#8b1016'; c.fillText(host, 98 + lw, y + 242);
  }
  if (link) { drawQr(c, link, W - 70 - 28 - 176, y + 26, 176); c.fillStyle = '#781720'; c.font = `800 16px ${FONT}`; c.textAlign = 'center'; c.fillText('SCAN UNTUK DAFTAR', W - 70 - 28 - 88, y + 230); c.textAlign = 'left'; }
  y += ph + 22;

  // Hadiah & poin seri
  const cards = [['🏆 Hadiah', 'Dari donasi peserta' + (t.fee && t.fee.on ? ' & kelebihan biaya daftar' : '') + '. Rincian di web.'],
    t.series_name ? ['🏅 Poin Seri', 'Kumpulkan poin, rebut Juara Umum musim ini'] : ['💝 Donasi', 'Bisa sekalian saat mendaftar di web']];
  cards.forEach(([k, v], i) => {
    const bx = 70 + i * 480; const bh = Math.max(110, H - 86 - 26 - y);
    rr(c, bx, y, 460, bh, 20); c.fillStyle = 'rgba(0,0,0,.25)'; c.fill(); c.setLineDash([8, 6]); c.lineWidth = 2; c.strokeStyle = 'rgba(246,215,122,.7)'; c.stroke(); c.setLineDash([]);
    c.fillStyle = '#f6d77a'; c.font = `800 28px ${FONT}`; c.fillText(k, bx + 22, y + 44);
    c.fillStyle = '#fff'; c.font = `23px ${FONT}`; wrap(c, v, bx + 22, y + 78, 416, 28, 2);
  });

  // Footer
  c.fillStyle = '#1e0406'; c.fillRect(0, H - 86, W, 86);
  const ic = await loadImg('/icons/icon-192.png'); if (ic) { c.fillStyle = '#fff'; rr(c, 70, H - 60, 34, 34, 8); c.fill(); c.drawImage(ic, 72, H - 58, 30, 30); }
  c.fillStyle = '#f6d77a'; c.font = `800 22px ${FONT}`; c.fillText('DOMINOX', 116, H - 35); const dw = c.measureText('DOMINOX').width;
  c.fillStyle = '#cfc3b8'; c.font = `22px ${FONT}`; c.fillText(' · Platform Turnamen Domino', 116 + dw, H - 35);
  c.fillText('by Nana', W - 70 - c.measureText('by Nana').width, H - 35);
  return cv;
}
