// Pemisahan klub/domisili saat acak pasangan & bagi grup
// Acak yang adil (crypto), bukan Math.random
export function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const r = new Uint32Array(1); crypto.getRandomValues(r);
    const j = r[0] % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const SEP_MODES = ['club', 'club_dom', 'none'];
export const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Kunci pemisah satu pemain (null = bebas)
export function regKey(r, mode) {
  if (mode === 'none') return null;
  const c = norm(r.club);
  if (c) return 'c:' + c;
  if (mode === 'club_dom') { const d = norm(r.domicile); if (d) return 'd:' + d; }
  return null;
}

// Pasangkan pemain: pemain dengan kunci sama diusahakan tidak berpasangan. Dicoba berulang, ambil yang terbaik.
export function pairUp(regs, mode, tries = 250) {
  let best = null;
  for (let t = 0; t < (mode === 'none' ? 1 : tries); t++) {
    const pool = shuffle(regs); const out = []; let conflicts = 0;
    while (pool.length > 1) {
      const a = pool.shift(); const ka = regKey(a, mode);
      let j = ka ? pool.findIndex((b) => regKey(b, mode) !== ka) : 0;
      if (j < 0) { j = 0; conflicts++; }
      out.push([a, pool.splice(j, 1)[0]]);
    }
    if (!best || conflicts < best.conflicts) best = { pairs: out, left: pool, conflicts };
    if (best.conflicts === 0) break;
  }
  return best;
}

// Hitung bentrok di satu grup: tiap kunci yang muncul di >1 pasangan
function groupConflicts(keysList) {
  const cnt = {}; keysList.forEach((ks) => ks.forEach((k) => { cnt[k] = (cnt[k] || 0) + 1; }));
  return Object.values(cnt).reduce((s, n) => s + (n > 1 ? n - 1 : 0), 0);
}

// Bagi pasangan (masing-masing {id, keys:Set}) ke `count` grup: jumlah rata, kunci sama disebar
export function spreadGroups(pairs, count, mode, tries = 250) {
  let best = null;
  for (let t = 0; t < (mode === 'none' ? 1 : tries); t++) {
    const groups = Array.from({ length: count }, () => []);
    for (const p of shuffle(pairs)) {
      const min = Math.min(...groups.map((g) => g.length));
      const cand = shuffle(groups.map((g, i) => i).filter((i) => groups[i].length === min));
      let pick = cand[0]; let low = Infinity;
      for (const i of cand) {
        const overlap = groups[i].reduce((s, q) => s + [...p.keys].filter((k) => q.keys.has(k)).length, 0);
        if (overlap < low) { low = overlap; pick = i; }
      }
      groups[pick].push(p);
    }
    const conflicts = groups.reduce((s, g) => s + groupConflicts(g.map((p) => p.keys)), 0);
    if (!best || conflicts < best.conflicts) best = { groups, conflicts };
    if (best.conflicts === 0) break;
  }
  return best;
}
