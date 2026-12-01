// Perhitungan potongan & pembagian hadiah dari donasi terkonfirmasi
// Contoh (Xseries #1): total 930.000; Kas PORDI 5% + Tabungan 5% = 93.000; dana hadiah 837.000;
// 40/30/20/10% dibulatkan ke bawah per 1.000 → 334.000/251.000/167.000/83.000; sisa 2.000.

export const DEFAULT_PRIZE = {
  round: 1000,
  deductions: [
    { label: 'Kas PORDI', mode: 'pct', value: 5 },
    { label: 'Tabungan Juara Umum', mode: 'pct', value: 5 },
  ],
  items: [
    { label: 'Juara 1', pct: 40 }, { label: 'Juara 2', pct: 30 }, { label: 'Juara 3', pct: 20 }, { label: 'Juara 4', pct: 10 },
  ],
  big: {
    on: false, min: 1000000,
    items: [
      { label: 'Juara 1', pct: 30 }, { label: 'Juara 2', pct: 20 }, { label: 'Juara 3', pct: 15 }, { label: 'Juara 4', pct: 10 },
      { label: 'Juara 5', pct: 7.5 }, { label: 'Juara 6', pct: 7.5 }, { label: 'Juara 7', pct: 5 }, { label: 'Juara 8', pct: 5 },
    ],
  },
};

export function normalizePrize(p) {
  const x = p && typeof p === 'object' ? p : {};
  return {
    round: [1, 500, 1000, 5000, 10000].includes(Number(x.round)) ? Number(x.round) : DEFAULT_PRIZE.round,
    deductions: Array.isArray(x.deductions) ? x.deductions : DEFAULT_PRIZE.deductions,
    items: Array.isArray(x.items) && x.items.length ? x.items : DEFAULT_PRIZE.items,
    big: x.big && typeof x.big === 'object'
      ? { on: !!x.big.on, min: Number(x.big.min) || 0, items: Array.isArray(x.big.items) && x.big.items.length ? x.big.items : DEFAULT_PRIZE.big.items }
      : DEFAULT_PRIZE.big,
  };
}

export function computePrize(total, prizeSettings) {
  const p = normalizePrize(prizeSettings);
  const t = Math.max(0, Math.floor(Number(total) || 0));
  const deductions = p.deductions.map((d) => {
    const amount = d.mode === 'fixed' ? Math.min(t, Math.floor(Number(d.value) || 0)) : Math.floor(t * (Number(d.value) || 0) / 100);
    return { label: d.label, mode: d.mode === 'fixed' ? 'fixed' : 'pct', value: Number(d.value) || 0, amount };
  });
  const dedTotal = deductions.reduce((s, d) => s + d.amount, 0);
  const net = Math.max(0, t - dedTotal);
  const bigMode = p.big.on && t >= p.big.min;
  const list = bigMode ? p.big.items : p.items;
  const items = list.map((i) => ({
    label: i.label, pct: Number(i.pct) || 0,
    amount: Math.floor(net * (Number(i.pct) || 0) / 100 / p.round) * p.round,
  }));
  const paid = items.reduce((s, i) => s + i.amount, 0);
  const pctSum = Math.round(list.reduce((s, i) => s + (Number(i.pct) || 0), 0) * 100) / 100;
  return { total: t, deductions, ded_total: dedTotal, net, items, rest: net - paid, round: p.round, big_mode: bigMode, pct_sum: pctSum };
}

// Validasi pengaturan hadiah dari form admin
export function validatePrize(body, HttpError) {
  const num = (v, label, max = 1e9) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > max) throw new HttpError(400, `${label} tidak valid.`, 'invalid');
    return n;
  };
  const label = (v, what) => {
    const s = String(v == null ? '' : v).replace(/[\u0000-\u001f]+/g, ' ').trim();
    if (!s || s.length > 40) throw new HttpError(400, `Nama ${what} wajib diisi (maks 40 karakter).`, 'invalid');
    return s;
  };
  const items = (arr, what) => {
    if (!Array.isArray(arr) || !arr.length || arr.length > 16) throw new HttpError(400, `Daftar ${what} harus 1–16 baris.`, 'invalid');
    const out = arr.map((i) => ({ label: label(i.label, 'juara'), pct: num(i.pct, 'Persentase', 100) }));
    const sum = out.reduce((s, i) => s + i.pct, 0);
    if (sum > 100.0001) throw new HttpError(400, `Jumlah persentase ${what} lebih dari 100%.`, 'invalid');
    return out;
  };
  const deductions = (Array.isArray(body.deductions) ? body.deductions : []).slice(0, 8).map((d) => ({
    label: label(d.label, 'potongan'),
    mode: d.mode === 'fixed' ? 'fixed' : 'pct',
    value: num(d.value, 'Nilai potongan', d.mode === 'fixed' ? 1e9 : 100),
  }));
  const big = body.big || {};
  return {
    round: [1, 500, 1000, 5000, 10000].includes(Number(body.round)) ? Number(body.round) : 1000,
    deductions,
    items: items(body.items, 'hadiah'),
    big: { on: !!big.on, min: num(big.min || 0, 'Batas donasi mode besar'), items: big.on ? items(big.items, 'hadiah mode besar') : (Array.isArray(big.items) && big.items.length ? items(big.items, 'hadiah mode besar') : DEFAULT_PRIZE.big.items) },
  };
}
