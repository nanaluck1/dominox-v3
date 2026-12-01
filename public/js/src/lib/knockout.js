// Bagan babak gugur: unggulan, posisi standar, bye, hindari tim satu grup di babak pertama

export function nextPow2(n) { let b = 1; while (b < n) b *= 2; return b; }

// Urutan posisi unggulan standar. Contoh 8 → [1,8,4,5,2,7,3,6] (1 vs 8, 4 vs 5, 2 vs 7, 3 vs 6)
export function seedOrder(size) {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

export function roundName(teamsInRound) {
  if (teamsInRound === 2) return 'Final';
  if (teamsInRound === 4) return 'Semifinal';
  if (teamsInRound === 8) return 'Perempat final';
  return `${teamsInRound} besar`;
}

// Urutkan tim lolos menjadi unggulan: peringkat grup dulu (juara grup → runner-up → dst),
// lalu rata-rata poin per laga, rata-rata selisih, rata-rata skor masuk.
export function seedEntries(entries) {
  const avg = (r, k) => (r.played ? r[k] / r.played : 0);
  return entries.slice().sort((a, b) => (a.rank || 99) - (b.rank || 99)
    || avg(b, 'pts') - avg(a, 'pts') || avg(b, 'diff') - avg(a, 'diff') || avg(b, 'scored') - avg(a, 'scored')
    || String(a.name).localeCompare(String(b.name), 'id'));
}

// entries: unggulan berurutan [{id, group}]; hasil: daftar laga babak 1 [{a, b}] (null = bye)
export function firstRound(entries) {
  const size = nextPow2(Math.max(2, entries.length));
  const pos = seedOrder(size).map((s) => entries[s - 1] || null);
  const ms = [];
  for (let i = 0; i < size; i += 2) ms.push({ a: pos[i], b: pos[i + 1] });
  // Hindari tim satu grup bertemu di babak pertama: tukar lawan (posisi b) antar laga
  const clash = (m) => m.a && m.b && m.a.group && m.a.group === m.b.group;
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < ms.length; i++) {
      if (!clash(ms[i])) continue;
      for (let j = 0; j < ms.length; j++) {
        if (i === j || !ms[j].b || !ms[i].b) continue;
        const ok1 = !(ms[i].a.group && ms[j].b.group === ms[i].a.group);
        const ok2 = !(ms[j].a && ms[j].a.group && ms[i].b.group === ms[j].a.group);
        if (ok1 && ok2) { const tmp = ms[i].b; ms[i].b = ms[j].b; ms[j].b = tmp; break; }
      }
    }
  }
  return { size, matches: ms };
}
