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

// Gambar bracket (pohon babak gugur) — dipakai di halaman publik & share WA
export async function renderBracket(t, ko) {
  const logo = await loadLogo();
  const R = ko.rounds.length; const M0 = Math.max(1, ko.rounds[0].matches.length);
  const M = 48; const colW = 330; const gapX = 64; const boxH = 88; const slotH = 116; const champW = 300;
  const HEAD = 170; const top = HEAD + 70; const bodyH = Math.max(M0 * slotH, 300);
  const thirdH = ko.third ? 190 : 0; const FOOT = 90;
  const Wd = M * 2 + R * (colW + gapX) + champW; const Hd = top + bodyH + thirdH + FOOT;
  const cv = document.createElement('canvas'); cv.width = Wd; cv.height = Hd;
  const c = cv.getContext('2d');
  c.fillStyle = C.bg; c.fillRect(0, 0, Wd, Hd);
  // header
  const g = c.createLinearGradient(0, 0, Wd, HEAD); g.addColorStop(0, C.red); g.addColorStop(1, C.red2);
  c.fillStyle = g; c.fillRect(0, 0, Wd, HEAD); c.fillStyle = C.gold; c.fillRect(0, HEAD, Wd, 8);
  if (logo) c.drawImage(logo, M, 34, 100, 100);
  const tx = M + (logo ? 128 : 0);
  c.fillStyle = '#fff'; c.font = F(800, 46); c.fillText(fit(c, t.name, Wd - tx - M), tx, 88);
  c.fillStyle = C.goldSoft; c.font = F(700, 28); c.fillText(`Bagan Babak Gugur · ${ko.done}/${ko.total} laga`, tx, 132);
  const DONE = ['finished', 'walkover', 'double_wo'];
  const colX = (r) => M + r * (colW + gapX);
  const yc = (r, j) => top + ((j + 0.5) * bodyH) / ko.rounds[r].matches.length;
  // judul babak
  ko.rounds.forEach((rd, r) => {
    c.fillStyle = C.red; c.font = F(800, 26); c.fillText(fit(c, rd.name, colW), colX(r), top - 30);
    if (rd.deadline) { c.fillStyle = C.muted; c.font = F(500, 18); c.fillText('batas ' + new Date(rd.deadline).toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short' }), colX(r), top - 8); }
  });
  const box = (m, x, y) => {
    const done = DONE.includes(m.status); const bye = m.note && m.note.startsWith('Bye');
    c.save(); c.shadowColor = 'rgba(0,0,0,.08)'; c.shadowBlur = 8; c.shadowOffsetY = 2;
    c.fillStyle = '#fff'; c.beginPath(); c.roundRect(x, y - boxH / 2, colW, boxH, 12); c.fill(); c.restore();
    c.strokeStyle = C.line; c.lineWidth = 2; c.beginPath(); c.roundRect(x, y - boxH / 2, colW, boxH, 12); c.stroke();
    ['a', 'b'].forEach((s, k) => {
      const ry = y - boxH / 2 + k * (boxH / 2); const p = m[s];
      const win = done && m.winner === s; const lose = done && m.winner && m.winner !== s;
      if (win) { c.fillStyle = '#fbf1d6'; c.beginPath(); c.roundRect(x + 2, ry + 2, colW - 4, boxH / 2 - 4, 9); c.fill(); c.fillStyle = C.gold; c.fillRect(x, ry + 6, 6, boxH / 2 - 12); }
      c.fillStyle = lose || m.status === 'double_wo' ? '#a89a8e' : C.ink; c.font = F(win ? 800 : 600, 22);
      const hasSets = m.sets && m.sets.length && m.status === 'finished';
      const setTxt = hasSets ? m.sets.map((x) => x[k]).join(' ') : '';
      let setW = 0;
      if (hasSets) { c.save(); c.font = F(600, 15); setW = c.measureText(setTxt).width + 12; c.restore(); }
      c.fillText(fit(c, p ? p.name : (bye && !p ? 'bye' : '—'), colW - 70 - setW), x + 18, ry + boxH / 4 + 8);
      if (hasSets) { // skor tiap set (kecil, abu-abu) sebelum jumlah set yang dimenangkan
        c.save(); c.textAlign = 'right'; c.font = F(600, 15); c.fillStyle = '#9a8c80';
        c.fillText(setTxt, x + colW - 46, ry + boxH / 4 + 7); c.restore();
        c.fillStyle = lose || m.status === 'double_wo' ? '#a89a8e' : C.ink; c.font = F(win ? 800 : 600, 22);
      }
      const sc = m.status === 'double_wo' ? 'WO' : m.status === 'walkover' && m.score_a == null ? (win ? 'W' : 'WO') : done && m['score_' + s] != null ? String(m['score_' + s]) : '';
      if (sc) { c.textAlign = 'right'; c.fillStyle = win ? C.win : '#a89a8e'; c.font = F(800, 24); c.fillText(sc, x + colW - 16, ry + boxH / 4 + 9); c.textAlign = 'left'; }
      if (k === 0) { c.fillStyle = C.line; c.fillRect(x + 10, y - 1, colW - 20, 2); }
    });
  };
  // garis penghubung
  c.strokeStyle = '#cdb68a'; c.lineWidth = 3;
  ko.rounds.forEach((rd, r) => {
    if (r === R - 1) return;
    rd.matches.forEach((m, j) => {
      const x1 = colX(r) + colW; const y1 = yc(r, j); const x2 = colX(r + 1); const y2 = yc(r + 1, Math.floor(j / 2)); const mx = x1 + gapX / 2;
      c.beginPath(); c.moveTo(x1, y1); c.lineTo(mx, y1); c.lineTo(mx, y2); c.lineTo(x2, y2); c.stroke();
    });
  });
  ko.rounds.forEach((rd, r) => rd.matches.forEach((m, j) => box(m, colX(r), yc(r, j))));
  // juara
  const fin = ko.rounds[R - 1].matches[0]; const fx = colX(R - 1) + colW; const fy = yc(R - 1, 0);
  c.beginPath(); c.moveTo(fx, fy); c.lineTo(fx + gapX, fy); c.stroke();
  const champ = fin && DONE.includes(fin.status) && (fin.winner === 'a' || fin.winner === 'b') ? fin[fin.winner] : null;
  const cx = fx + gapX; const cw = champW - 20; const ch = 150;
  const cg = c.createLinearGradient(cx, fy - ch / 2, cx + cw, fy + ch / 2); cg.addColorStop(0, '#f6d77a'); cg.addColorStop(1, '#d5a323');
  c.fillStyle = cg; c.beginPath(); c.roundRect(cx, fy - ch / 2, cw, ch, 18); c.fill();
  c.textAlign = 'center'; c.fillStyle = C.red2; c.font = F(800, 40); c.fillText('🏆', cx + cw / 2, fy - 22);
  c.font = F(900, 22); c.fillText('JUARA 1', cx + cw / 2, fy + 10);
  c.font = F(800, 24); c.fillText(fit(c, champ ? champ.name : 'Menunggu final', cw - 24), cx + cw / 2, fy + 46); c.textAlign = 'left';
  // perebutan juara 3
  if (ko.third) {
    const y3 = top + bodyH + 100; const x3 = colX(R - 1);
    c.fillStyle = C.red; c.font = F(800, 24); c.fillText('Perebutan Juara 3', x3, y3 - boxH / 2 - 16);
    box(ko.third, x3, y3);
  }
  // footer
  c.fillStyle = C.red; c.font = F(800, 24); c.fillText('DOMINOX · Platform Turnamen Domino', M, Hd - 38);
  c.fillStyle = '#8b6b3a'; c.font = F(500, 20); c.textAlign = 'right'; c.fillText('by Nana', Wd - M, Hd - 38); c.textAlign = 'left';
  return cv;
}
