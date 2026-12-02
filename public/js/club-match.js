// Pencocokan nama klub / gardu (dipakai server & browser): kunci unik & nama yang mirip
export const clubKey = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
const flat = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

function lev(a, b) {
  const m = a.length; const n = b.length;
  if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
// Skor kemiripan 0..1 (1 = sama persis setelah huruf & spasi dirapikan)
export function clubScore(a, b) {
  const x = flat(a); const y = flat(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const base = 1 - lev(x, y) / Math.max(x.length, y.length);
  // "pcc dpk" vs "pcc depok": huruf yang diketik berurutan ada di nama panjang → mirip
  const sub = (s, t) => { let k = 0; for (const ch of t) { if (ch === s[k]) k++; } return k === s.length; };
  const abbr = (x.length >= 3 && sub(x, y)) || (y.length >= 3 && sub(y, x)) ? 0.8 : 0;
  return Math.max(base, abbr);
}
// Nama-nama klub yang mirip (paling mirip dulu)
export function similarClubs(name, list, { min = 0.66, max = 3 } = {}) {
  return list.map((c) => ({ c, s: clubScore(name, typeof c === 'string' ? c : c.name) }))
    .filter((x) => x.s >= min && x.s < 1).sort((p, q) => q.s - p.s).slice(0, max).map((x) => x.c);
}
