// Gambar share DominoX (canvas, tanpa library): header logo + nama turnamen, isi, footer 2 baris
const W = 1080; const PAD = 56;
const C = { red: '#861b25', red2: '#5e0f18', gold: '#e8b84a', goldSoft: '#f3d48a', ink: '#30262a', muted: '#7d6f64', line: '#eadbc0', bg: '#fffaf0', card: '#ffffff', ok: '#1f6b4a', hi: '#f0f8f3', win: '#861b25' };
const F = (w, s) => `${w} ${s}px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;

let logoImg = null;
function loadLogo() {
  if (logoImg) return Promise.resolve(logoImg);
  return new Promise((ok) => { const i = new Image(); i.onload = () => { logoImg = i; ok(i); }; i.onerror = () => ok(null); i.src = '/icons/icon-192.png'; });
}

function fit(ctx, text, max) {
  let s = String(text ?? '');
  if (ctx.measureText(s).width <= max) return s;
  while (s.length > 1 && ctx.measureText(s + '…').width > max) s = s.slice(0, -1);
  return s + '…';
}
function wrap(ctx, text, max) {
  const out = [];
  for (const para of String(text ?? '').split('\n')) {
    let line = '';
    for (const w of para.split(' ')) {
      const t = line ? line + ' ' + w : w;
      if (ctx.measureText(t).width > max && line) { out.push(line); line = w; } else line = t;
    }
    out.push(line);
  }
  return out;
}

// Setiap blok: { h(ctx) → tinggi, draw(ctx, y) }
const blocks = {
  heading(b) { return { h: () => 62, draw: (ctx, y) => {
    ctx.fillStyle = C.red; ctx.font = F(800, 34); ctx.fillText(b.text, PAD, y + 40);
    if (b.right) { ctx.font = F(600, 24); ctx.fillStyle = C.muted; ctx.textAlign = 'right'; ctx.fillText(b.right, W - PAD, y + 40); ctx.textAlign = 'left'; }
    ctx.fillStyle = C.gold; ctx.fillRect(PAD, y + 54, W - 2 * PAD, 4);
  } }; },
  text(b) {
    let lines = [];
    return { h: (ctx) => { ctx.font = F(b.bold ? 700 : 500, b.size || 26); lines = wrap(ctx, b.text, W - 2 * PAD); return lines.length * ((b.size || 26) + 12) + 10; },
      draw: (ctx, y) => { ctx.font = F(b.bold ? 700 : 500, b.size || 26); ctx.fillStyle = b.color || C.ink; lines.forEach((l, i) => ctx.fillText(l, PAD, y + (i + 1) * ((b.size || 26) + 12) - 4)); } };
  },
  // Tabel klasemen: kolom angka di kanan, nama + akun HGI di kiri
  table(b) {
    const rowH = b.rows.some((r) => r.sub) ? 78 : 56; const headH = 46;
    return { h: () => headH + b.rows.length * rowH + 8, draw: (ctx, y) => {
      const nums = b.columns.length; const numW = 74; const nameX = PAD + 56; const numX0 = W - PAD - nums * numW;
      ctx.font = F(800, 21); ctx.fillStyle = C.muted;
      ctx.fillText('#', PAD + 12, y + 30); ctx.fillText(b.nameLabel || 'Pasangan', nameX, y + 30);
      ctx.textAlign = 'center'; b.columns.forEach((c, i) => ctx.fillText(c, numX0 + i * numW + numW / 2, y + 30)); ctx.textAlign = 'left';
      ctx.fillStyle = C.line; ctx.fillRect(PAD, y + headH - 4, W - 2 * PAD, 3);
      b.rows.forEach((r, i) => {
        const ry = y + headH + i * rowH;
        if (r.hi) { ctx.fillStyle = C.hi; ctx.fillRect(PAD, ry, W - 2 * PAD, rowH); }
        ctx.fillStyle = C.ink; ctx.font = F(800, 26); ctx.fillText(String(r.rank), PAD + 12, ry + (r.sub ? 34 : 36));
        ctx.font = F(700, 27); ctx.fillText(fit(ctx, r.name + (r.hi ? '  ✓' : ''), numX0 - nameX - 10), nameX, ry + (r.sub ? 34 : 36));
        if (r.sub) { ctx.font = F(500, 21); ctx.fillStyle = C.muted; ctx.fillText(fit(ctx, r.sub, numX0 - nameX - 10), nameX, ry + 64); }
        ctx.textAlign = 'center';
        r.cells.forEach((v, k) => { ctx.font = F(k === r.cells.length - 1 ? 800 : 600, 26); ctx.fillStyle = k === r.cells.length - 1 ? C.red : C.ink; ctx.fillText(String(v), numX0 + k * numW + numW / 2, ry + (r.sub ? 46 : 36)); });
        ctx.textAlign = 'left';
        ctx.fillStyle = C.line; ctx.fillRect(PAD, ry + rowH - 1, W - 2 * PAD, 1);
      });
    } };
  },
  // Baris pertandingan: kiri – skor – kanan
  matches(b) {
    const h = (m) => (m.label ? 40 : 0) + 54 + (m.note ? 30 : 0);
    return { h: () => b.items.reduce((s, m) => s + h(m), 0) + 6, draw: (ctx, y0) => {
      let y = y0;
      for (const m of b.items) {
        if (m.label) { ctx.font = F(800, 20); ctx.fillStyle = '#8b6b3a'; ctx.fillText(m.label.toUpperCase(), PAD, y + 28); y += 40; }
        const mid = W / 2; const half = (W - 2 * PAD) / 2 - 80;
        ctx.font = F(m.winner === 'a' ? 800 : 500, 26); ctx.fillStyle = m.winner === 'b' ? C.muted : C.ink; ctx.fillText(fit(ctx, m.a, half), PAD, y + 36);
        ctx.textAlign = 'right'; ctx.font = F(m.winner === 'b' ? 800 : 500, 26); ctx.fillStyle = m.winner === 'a' ? C.muted : C.ink; ctx.fillText(fit(ctx, m.b, half), W - PAD, y + 36);
        ctx.textAlign = 'center'; ctx.font = F(800, 26); ctx.fillStyle = m.score ? C.red : C.muted; ctx.fillText(m.score || 'vs', mid, y + 36); ctx.textAlign = 'left';
        y += 54;
        if (m.note) { ctx.font = F(500, 20); ctx.fillStyle = '#a1141f'; ctx.fillText(fit(ctx, m.note, W - 2 * PAD), PAD, y + 18); y += 30; }
        ctx.fillStyle = '#f4ecd9'; ctx.fillRect(PAD, y - 2, W - 2 * PAD, 1);
      }
    } };
  },
  // Daftar label – nilai (podium, donasi, hadiah)
  list(b) {
    const rowH = (r) => (r.sub ? 76 : 52);
    return { h: () => b.items.reduce((s, r) => s + rowH(r), 0) + 6, draw: (ctx, y0) => {
      let y = y0;
      for (const r of b.items) {
        const hh = rowH(r);
        if (r.hi) { ctx.fillStyle = '#fff4d6'; ctx.fillRect(PAD, y, W - 2 * PAD, hh); }
        ctx.font = F(r.bold ? 800 : 600, r.big ? 30 : 26); ctx.fillStyle = r.muted ? C.muted : C.ink;
        const valW = r.value ? (ctx.font = F(800, r.big ? 30 : 26), ctx.measureText(r.value).width) : 0;
        ctx.font = F(r.bold ? 800 : 600, r.big ? 30 : 26);
        ctx.fillText(fit(ctx, r.label, W - 2 * PAD - valW - 24), PAD + 8, y + (r.sub ? 34 : 35));
        if (r.sub) { ctx.font = F(500, 21); ctx.fillStyle = C.muted; ctx.fillText(fit(ctx, r.sub, W - 2 * PAD - valW - 24), PAD + 8, y + 64); }
        if (r.value) { ctx.textAlign = 'right'; ctx.font = F(800, r.big ? 30 : 26); ctx.fillStyle = r.valueColor || C.ok; ctx.fillText(r.value, W - PAD - 8, y + (r.sub ? 44 : 35)); ctx.textAlign = 'left'; }
        ctx.fillStyle = '#f4ecd9'; ctx.fillRect(PAD, y + hh - 1, W - 2 * PAD, 1);
        y += hh;
      }
    } };
  },
  gap(b) { return { h: () => b.h || 24, draw: () => {} }; },
};

// spec: { title, subtitle, sections: [{type, ...}] } → canvas
export async function renderCard(spec) {
  const logo = await loadLogo();
  const probe = document.createElement('canvas').getContext('2d');
  const parts = spec.sections.map((s) => blocks[s.type](s));
  const heights = parts.map((p) => p.h(probe));
  const HEAD = 200; const FOOT = 130;
  const H = HEAD + 30 + heights.reduce((a, b) => a + b + 14, 0) + FOOT;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  // header
  const g = ctx.createLinearGradient(0, 0, W, HEAD); g.addColorStop(0, C.red); g.addColorStop(1, C.red2);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, HEAD); ctx.fillStyle = C.gold; ctx.fillRect(0, HEAD, W, 8);
  if (logo) ctx.drawImage(logo, PAD, 46, 108, 108);
  const tx = PAD + (logo ? 136 : 0);
  ctx.fillStyle = '#fff'; ctx.font = F(800, 44);
  wrap(ctx, spec.title, W - tx - PAD).slice(0, 2).forEach((l, i, a) => ctx.fillText(l, tx, (a.length > 1 ? 84 : 100) + i * 50));
  if (spec.subtitle) { ctx.fillStyle = C.goldSoft; ctx.font = F(700, 28); ctx.fillText(fit(ctx, spec.subtitle, W - tx - PAD), tx, 160); }
  // isi
  let y = HEAD + 38;
  parts.forEach((p, i) => { p.draw(ctx, y); y += heights[i] + 14; });
  // footer
  ctx.fillStyle = C.red; ctx.font = F(800, 26); ctx.textAlign = 'center';
  ctx.fillText('DOMINOX · Platform Turnamen Domino', W / 2, H - 70);
  ctx.fillStyle = '#8b6b3a'; ctx.font = F(500, 21); ctx.fillText('by Nana', W / 2, H - 38);
  ctx.textAlign = 'left';
  return cv;
}

export function canvasToFile(cv, name) {
  return new Promise((ok) => cv.toBlob((b) => ok(new File([b], name, { type: 'image/png' })), 'image/png'));
}
