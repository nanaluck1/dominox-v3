// Klasemen fase grup DominoX (sama dengan aturan aplikasi lama)
// Poin: menang 3, seri 1, kalah 0. WO ganda = kedua tim main & kalah, 0 poin.
// Urutan: poin → selisih skor (agregat) → skor masuk → head-to-head (antar tim yang masih sama) → jumlah menang → nama.

export const WIN = 3; export const DRAW = 1; export const LOSS = 0;
export const DONE = ['finished', 'walkover', 'double_wo'];

function apply(rowA, rowB, m) {
  if (m.status === 'double_wo') {
    rowA.played++; rowB.played++; rowA.lost++; rowB.lost++;
    return;
  }
  const sa = Number(m.score_a) || 0; const sb = Number(m.score_b) || 0;
  rowA.played++; rowB.played++;
  rowA.scored += sa; rowA.conceded += sb; rowB.scored += sb; rowB.conceded += sa;
  if (m.winner === 'a') { rowA.won++; rowB.lost++; rowA.pts += WIN; }
  else if (m.winner === 'b') { rowB.won++; rowA.lost++; rowB.pts += WIN; }
  else { rowA.drawn++; rowB.drawn++; rowA.pts += DRAW; rowB.pts += DRAW; }
}

// pairs: [{id, name, ...}], matches: [{pair_a, pair_b, status, winner, score_a, score_b}]
export function computeStandings(pairs, matches) {
  const rows = pairs.map((p) => ({ ...p, played: 0, won: 0, drawn: 0, lost: 0, scored: 0, conceded: 0, pts: 0 }));
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  const done = matches.filter((m) => DONE.includes(m.status) && byId[m.pair_a] && byId[m.pair_b]);
  done.forEach((m) => apply(byId[m.pair_a], byId[m.pair_b], m));
  rows.forEach((r) => { r.diff = r.scored - r.conceded; });

  rows.sort((a, b) => b.pts - a.pts || b.diff - a.diff || b.scored - a.scored);
  const same = (a, b) => a.pts === b.pts && a.diff === b.diff && a.scored === b.scored;
  for (let i = 0; i < rows.length;) {
    let j = i + 1;
    while (j < rows.length && same(rows[i], rows[j])) j++;
    if (j - i > 1) {
      // Head-to-head: mini-klasemen di antara tim yang masih sama persis
      const block = rows.slice(i, j); const ids = new Set(block.map((r) => r.id));
      const mini = Object.fromEntries(block.map((r) => [r.id, { pts: 0, diff: 0 }]));
      done.forEach((m) => {
        if (!ids.has(m.pair_a) || !ids.has(m.pair_b) || m.status === 'double_wo') return;
        const sa = Number(m.score_a) || 0; const sb = Number(m.score_b) || 0;
        mini[m.pair_a].diff += sa - sb; mini[m.pair_b].diff += sb - sa;
        if (m.winner === 'a') mini[m.pair_a].pts += WIN;
        else if (m.winner === 'b') mini[m.pair_b].pts += WIN;
        else { mini[m.pair_a].pts += DRAW; mini[m.pair_b].pts += DRAW; }
      });
      block.sort((a, b) => mini[b.id].pts - mini[a.id].pts || mini[b.id].diff - mini[a.id].diff
        || b.won - a.won || String(a.name).localeCompare(String(b.name), 'id'));
      for (let k = 0; k < block.length; k++) rows[i + k] = block[k];
    }
    i = j;
  }
  rows.forEach((r, i) => { r.rank = i + 1; });
  return rows;
}

// Tentukan siapa lolos ke babak gugur.
// perGroup: jumlah lolos langsung per grup (bawaan 2).
// koSize: jumlah tim babak gugur; bila lolos langsung kurang, kekurangannya diambil dari peringkat berikutnya
// (mis. peringkat 3) terbaik antar grup.
// Grup beda ukuran: untuk grup yang lebih besar, hasil melawan tim paling bawah (juru kunci) TIDAK dihitung,
// sehingga semua tim dibandingkan dari jumlah laga yang sama. Urutan: poin → selisih skor → skor masuk → undian panitia.
// lot: daftar id pasangan pemenang undian panitia (bila ada hasil yang sama persis di batas lolos).
export function computeQualification(groups, { perGroup = 2, koSize = null, lot = [] } = {}) {
  const sizes = groups.map((g) => (g.pairs ? g.pairs.length : g.standings.length)).filter((n) => n > 0);
  const minSize = sizes.length ? Math.min(...sizes) : 0;
  const adj = {}; const dropped = [];
  groups.forEach((g) => {
    const size = g.pairs ? g.pairs.length : g.standings.length;
    const k = Math.max(0, size - minSize);
    if (!k || !g.matches || !g.pairs) { g.standings.forEach((r) => { adj[r.id] = { ...r, counted: r.played }; }); return; }
    const bottom = new Set(g.standings.filter((r) => r.rank > size - k).map((r) => r.id));
    dropped.push({ group: g.name, size, teams: g.standings.filter((r) => bottom.has(r.id)).map((r) => r.name) });
    const sub = computeStandings(g.pairs.filter((p) => !bottom.has(p.id)), g.matches);
    const byId = Object.fromEntries(sub.map((r) => [r.id, r]));
    g.standings.forEach((r) => { const x = byId[r.id]; adj[r.id] = x ? { ...r, played: x.played, pts: x.pts, diff: x.diff, scored: x.scored, counted: x.played } : { ...r, counted: r.played }; });
  });
  const lotSet = new Set(lot || []);
  const same = (a, b) => a.pts === b.pts && a.diff === b.diff && a.scored === b.scored;
  const cmp = (a, b) => b.pts - a.pts || b.diff - a.diff || b.scored - a.scored
    || (lotSet.has(b.id) ? 1 : 0) - (lotSet.has(a.id) ? 1 : 0) || String(a.name).localeCompare(String(b.name), 'id');

  const direct = []; const candidates = [];
  groups.forEach((g) => {
    g.standings.forEach((r) => {
      const x = { ...adj[r.id], group: g.name };
      if (r.rank <= perGroup) direct.push({ ...x, how: 'direct' });
      else if (r.rank === perGroup + 1) candidates.push(x);
    });
  });
  const need = koSize ? Math.max(0, koSize - direct.length) : 0;
  candidates.sort(cmp);
  // Hasil sama persis tepat di batas lolos → perlu undian panitia
  let lotNeeded = null;
  if (need > 0 && need < candidates.length && same(candidates[need - 1], candidates[need])) {
    const pivot = candidates[need];
    const tied = candidates.filter((c) => same(c, pivot));
    const better = candidates.filter((c) => cmp(c, pivot) < 0 && !same(c, pivot)).length;
    const slots = need - better;
    const chosen = tied.filter((c) => lotSet.has(c.id));
    if (chosen.length !== slots) lotNeeded = { slots, teams: tied.map((c) => ({ id: c.id, name: c.name, group: c.group })) };
  }
  const best = candidates.slice(0, need).map((r) => ({ ...r, how: 'best' }));
  // Urutan unggulan bagan: peringkat di grup, lalu angka yang sudah disetarakan
  const seeded = [...direct, ...best].sort((a, b) => (a.rank || 99) - (b.rank || 99) || cmp(a, b));
  return {
    per_group: perGroup, ko_size: koSize, direct_count: direct.length, best_needed: need,
    uneven: dropped.length > 0, min_size: minSize, dropped, lot_needed: lotNeeded,
    qualified: seeded.map((r) => ({ id: r.id, name: r.name, group: r.group, rank: r.rank, how: r.how, pts: r.pts, diff: r.diff, scored: r.scored, played: r.played })),
    best_candidates: candidates.map((r) => ({
      id: r.id, name: r.name, group: r.group, played: r.counted, pts: r.pts, diff: r.diff, scored: r.scored,
      qualified: best.some((b) => b.id === r.id), tied: !!(lotNeeded && lotNeeded.teams.some((t) => t.id === r.id)),
    })),
  };
}
