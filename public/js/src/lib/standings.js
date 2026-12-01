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
// koSize: jumlah tim babak gugur; bila lolos langsung kurang dari koSize, kekurangannya diambil dari
// peringkat berikutnya (mis. peringkat 3) terbaik antar grup — dibandingkan dengan rata-rata poin per laga,
// lalu rata-rata selisih skor, lalu rata-rata skor masuk.
export function computeQualification(groups, { perGroup = 2, koSize = null } = {}) {
  const direct = []; const candidates = [];
  groups.forEach((g) => {
    g.standings.forEach((r) => {
      if (r.rank <= perGroup) direct.push({ ...r, group: g.name, how: 'direct' });
      else if (r.rank === perGroup + 1) candidates.push({ ...r, group: g.name });
    });
  });
  const need = koSize ? Math.max(0, koSize - direct.length) : 0;
  const avg = (r, k) => (r.played ? r[k] / r.played : 0);
  candidates.sort((a, b) => avg(b, 'pts') - avg(a, 'pts') || avg(b, 'diff') - avg(a, 'diff') || avg(b, 'scored') - avg(a, 'scored')
    || String(a.name).localeCompare(String(b.name), 'id'));
  const best = candidates.slice(0, need).map((r) => ({ ...r, how: 'best' }));
  return {
    per_group: perGroup, ko_size: koSize, direct_count: direct.length, best_needed: need,
    qualified: [...direct, ...best].map((r) => ({ id: r.id, name: r.name, group: r.group, rank: r.rank, how: r.how })),
    best_candidates: candidates.map((r) => ({
      id: r.id, name: r.name, group: r.group, played: r.played, pts: r.pts, diff: r.diff,
      avg_pts: Math.round(avg(r, 'pts') * 100) / 100, qualified: best.some((b) => b.id === r.id),
    })),
  };
}
