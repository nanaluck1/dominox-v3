// Juara Umum seri (aturan sama dengan aplikasi lama)
// - Poin per seri menurut posisi akhir: j1, j2, j3, j4, qf (8 besar/Juara 5–8), r16 (16 besar), play (ikut)
// - Poin musim = jumlah N hasil terbaik (best; 0 = semua); syarat Juara Umum: minimal ikut (min) seri
// - Urutan: poin → jumlah J1 → J2 → J3 → J4 → 8 besar → 16 besar → ikut lebih sedikit → nama
// - Batas WO (wo_limit): pemain yang kalah WO/WO ganda ≥ batas tidak bisa jadi Juara Umum
// - Dana Juara Umum = potongan berlabel dana (mis. "Tabungan Juara Umum") di semua seri; dibagi 3 besar (split %)
import { parseJson } from './validate.js';
import { computePrize } from './prize.js';
import { loadKnockout } from '../routes/knockout.js';

export const DEFAULT_POINTS = { j1: 10, j2: 7, j3: 5, j4: 4, qf: 3, r16: 2, play: 1 };
export const ORDER = ['j1', 'j2', 'j3', 'j4', 'qf', 'r16', 'play'];
export const PLACE_LABEL = { j1: 'Juara 1', j2: 'Juara 2', j3: 'Juara 3', j4: 'Juara 4', qf: '8 besar', r16: '16 besar', play: 'Ikut' };
export const DEFAULT_CFG = { best: 0, min: 0, split: [50, 30, 20], fund: 'Tabungan Juara Umum', wo_limit: 0 };

export const accountKey = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

export function seriesConfig(series) {
  const p = parseJson(series.points_json);
  return { points: { ...DEFAULT_POINTS, ...Object.fromEntries(ORDER.filter((k) => p[k] !== undefined).map((k) => [k, Number(p[k])])) }, cfg: { ...DEFAULT_CFG, ...(p.cfg || {}) } };
}

// Posisi akhir tiap pasangan dalam satu turnamen selesai
async function placements(db, t) {
  const out = {};
  const ko = await loadKnockout(db, t);
  if (ko.exists && ko.complete) {
    const R = ko.rounds.length;
    ko.podium.forEach((p) => { if (p.pair) out[p.pair.id] = p.place <= 4 ? 'j' + p.place : 'qf'; });
    ko.rounds.forEach((r, i) => {
      const teams = 2 ** (R - i);
      r.matches.forEach((m) => {
        const loser = m.winner === 'a' ? m.b : m.winner === 'b' ? m.a : null;
        if (loser && !out[loser.id]) out[loser.id] = teams === 16 ? 'r16' : teams === 8 ? 'qf' : 'play';
        if (m.status === 'double_wo') [m.a, m.b].forEach((x) => { if (x && !out[x.id]) out[x.id] = teams === 16 ? 'r16' : teams === 8 ? 'qf' : 'play'; });
      });
    });
  }
  return out; // pasangan lain = 'play'
}

export async function computeSeries(db, series) {
  const { points, cfg } = seriesConfig(series);
  const tours = (await db.prepare(
    "SELECT * FROM tournaments WHERE series_id = ? AND status IN ('ongoing','completed') AND archived = 0 ORDER BY COALESCE(series_no, 999), starts_at, created_at"
  ).bind(series.id).all()).results;
  const accMap = Object.fromEntries((await db.prepare('SELECT a.account_key, a.player_id, p.display_name FROM player_accounts a JOIN players p ON p.id = a.player_id').all()).results.map((r) => [r.account_key, r]));
  const players = {};
  const keyOf = (acc) => { const k = accountKey(acc); return accMap[k] ? 'p:' + accMap[k].player_id : 'a:' + k; };
  const get = (key, nick, acc, display = null) => {
    if (!players[key]) players[key] = { key, player_id: key.startsWith('p:') ? key.slice(2) : null, name: nick || '-', accounts: [], arr: [], events: 0, counts: {}, history: [], wo: 0, adjust: 0, adjust_notes: [] };
    const o = players[key];
    if (acc && !o.accounts.some((x) => accountKey(x) === accountKey(acc))) o.accounts.push(acc);
    const disp = display || (acc && accMap[accountKey(acc)] ? accMap[accountKey(acc)].display_name : null);
    if (disp && !(nick && accountKey(disp) === accountKey(acc))) { o.name = disp; o.fixed = true; } else if (nick && !o.fixed) o.name = nick;
    return o;
  };
  let fund = 0; const fundBy = [];
  // Riwayat seri dari luar v3 (impor) — dihitung sama seperti turnamen selesai
  const events = (await db.prepare('SELECT * FROM series_events WHERE series_id = ? ORDER BY COALESCE(series_no, 999), created_at').bind(series.id).all()).results;
  for (const ev of events) {
    if (ev.fund) { fund += ev.fund; fundBy.push({ name: ev.name, amount: ev.fund }); }
    const res = (await db.prepare('SELECT account_name, nickname, place, wo FROM series_event_results WHERE event_id = ?').bind(ev.id).all()).results;
    for (const r of res) {
      const o = get(keyOf(r.account_name), r.nickname, r.account_name);
      if (o.history.some((h) => h.tournament_id === 'imp:' + ev.id)) continue;
      o.events++; o.counts[r.place] = (o.counts[r.place] || 0) + 1; o.arr.push(points[r.place] || 0); o.wo += r.wo || 0;
      o.history.push({ tournament_id: 'imp:' + ev.id, name: ev.name, series_no: ev.series_no, place: r.place, points: points[r.place] || 0, imported: true });
    }
  }
  for (const t of tours) {
    // Dana Juara Umum dari potongan setiap seri
    const don = await db.prepare("SELECT COALESCE(SUM(amount),0) AS s FROM donations WHERE tournament_id = ? AND status = 'confirmed'").bind(t.id).first();
    const pz = computePrize(don ? don.s : 0, parseJson(t.prize_json));
    const fk = accountKey(cfg.fund);
    const ded = fk ? pz.deductions.filter((d) => accountKey(d.label) === fk) : [];
    const amt = ded.reduce((s, d) => s + d.amount, 0);
    if (amt) { fund += amt; fundBy.push({ name: t.name, amount: amt }); }
    if (t.status !== 'completed') continue;
    const place = await placements(db, t);
    const regs = (await db.prepare('SELECT id, nickname, account_name, pair_id FROM registrants WHERE tournament_id = ? AND pair_id IS NOT NULL AND dropped = 0').bind(t.id).all()).results;
    // Pengganti (substitusi) dapat posisi akhir pasangannya; yang digantikan hanya poin "ikut"
    const subs = (await db.prepare('SELECT s.old_reg_id, s.new_reg_id FROM substitutions s JOIN pairs p ON p.id = s.pair_id WHERE p.tournament_id = ?').bind(t.id).all()).results;
    const replaced = new Set(subs.map((s) => s.old_reg_id));
    const wo = {};
    (await db.prepare("SELECT pair_a, pair_b, winner, status FROM matches WHERE tournament_id = ? AND status IN ('walkover','double_wo')").bind(t.id).all()).results.forEach((m) => {
      if (m.status === 'double_wo') { [m.pair_a, m.pair_b].forEach((p) => { if (p) wo[p] = (wo[p] || 0) + 1; }); }
      else { const l = m.winner === 'a' ? m.pair_b : m.pair_a; if (l) wo[l] = (wo[l] || 0) + 1; }
    });
    const oldRegs = subs.length ? (await db.prepare(`SELECT id, nickname, account_name FROM registrants WHERE id IN (${subs.map(() => '?').join(',')})`).bind(...subs.map((s) => s.old_reg_id)).all()).results : [];
    for (const r of [...regs, ...oldRegs.filter((o) => !regs.some((x) => x.id === o.id))]) {
      const pl = replaced.has(r.id) ? 'play' : (place[r.pair_id] || 'play');
      const o = get(keyOf(r.account_name), r.nickname, r.account_name);
      if (o.history.some((h) => h.tournament_id === t.id)) continue;
      o.events++; o.counts[pl] = (o.counts[pl] || 0) + 1; o.arr.push(points[pl] || 0);
      o.wo += r.pair_id && !replaced.has(r.id) ? (wo[r.pair_id] || 0) : 0;
      o.history.push({ tournament_id: t.id, name: t.name, series_no: t.series_no, place: pl, points: points[pl] || 0 });
    }
  }
  // Sponsor musim menambah dana Juara Umum
  for (const sp of parseJson(series.sponsors_json, [])) {
    const a = Math.max(0, Number(sp && sp.amount) || 0);
    if (a) { fund += a; fundBy.push({ name: 'Sponsor: ' + (sp.name || '-'), amount: a }); }
  }
  // Revisi poin manual
  const adj = (await db.prepare('SELECT a.id, a.player_id, a.points, a.note, a.created_at, p.display_name FROM series_adjustments a JOIN players p ON p.id = a.player_id WHERE a.series_id = ?').bind(series.id).all()).results;
  adj.forEach((a) => { const o = players['p:' + a.player_id] || get('p:' + a.player_id, null, null, a.display_name); o.adjust += a.points; o.adjust_notes.push({ id: a.id, points: a.points, note: a.note }); });

  const list = Object.values(players).map((o) => {
    const sorted = o.arr.slice().sort((x, y) => y - x);
    const base = (cfg.best > 0 ? sorted.slice(0, cfg.best) : sorted).reduce((s, v) => s + v, 0);
    const blocked = cfg.wo_limit > 0 && o.wo >= cfg.wo_limit;
    return { ...o, pts: base + o.adjust, eligible: (!(cfg.min > 0) || o.events >= cfg.min) && !blocked, wo_blocked: blocked };
  });
  list.sort((a, b) => b.pts - a.pts || ORDER.slice(0, -1).reduce((d, k) => d || (b.counts[k] || 0) - (a.counts[k] || 0), 0)
    || a.events - b.events || String(a.name).localeCompare(String(b.name), 'id'));
  let rank = 0; let prev = null;
  list.forEach((p, i) => { const sig = [p.pts, ...ORDER.map((k) => p.counts[k] || 0)].join('|'); if (sig !== prev) rank = i + 1; prev = sig; p.rank = rank; delete p.arr; delete p.fixed; });
  const elig = list.filter((p) => p.eligible);
  const champs = elig.slice(0, 3).map((p, i) => ({ key: p.key, name: p.name, accounts: p.accounts, pts: p.pts, pct: cfg.split[i] || 0, amount: Math.floor(fund * (cfg.split[i] || 0) / 100 / 1000) * 1000 }));
  return {
    series: { id: series.id, name: series.name, season_name: series.season_name, season_size: series.season_size, description: series.description },
    points, cfg, tours: tours.map((t) => ({ id: t.id, name: t.name, series_no: t.series_no, status: t.status })),
    events: events.map((e) => ({ id: e.id, name: e.name, series_no: e.series_no, fund: e.fund, source: e.source })),
    done: tours.filter((t) => t.status === 'completed').length + events.length, list, fund, fund_by: fundBy, champions: champs,
  };
}

// Penjelasan sistem seri untuk peserta (otomatis dari pengaturan)
export function explainLines(sc) {
  const p = sc.points; const c = sc.cfg;
  const L = [
    `Poin tiap seri: Juara 1 = ${p.j1}, Juara 2 = ${p.j2}, Juara 3 = ${p.j3}, Juara 4 = ${p.j4}, 8 besar = ${p.qf}, 16 besar = ${p.r16}, ikut bermain = ${p.play}.`,
    c.best > 0 ? `Poin musim dihitung dari ${c.best} hasil seri terbaik.` : 'Poin musim = jumlah poin semua seri yang diikuti.',
  ];
  if (c.min > 0) L.push(`Syarat Juara Umum: minimal ikut ${c.min} seri.`);
  L.push('Bila poin sama: dibandingkan jumlah Juara 1, lalu Juara 2, dan seterusnya.');
  L.push('Poin tercatat per akun HGI — pastikan nama akun ditulis sama di setiap seri.');
  if (c.wo_limit > 0) L.push(`Pemain dengan ${c.wo_limit}× kalah WO atau lebih tidak bisa menjadi Juara Umum.`);
  if (c.split && c.split.some(Boolean)) L.push(`Dana ${c.fund || 'Juara Umum'} dibagi untuk 3 besar Juara Umum: ${c.split.map((x, i) => `${i + 1}. ${x}%`).join(', ')}.`);
  if (sc.series.description) L.push(sc.series.description);
  return L;
}

// "J1", "Juara 1", "8 besar", "16B", "ikut" → kode posisi
export function parsePlace(v) {
  const s = String(v || '').toLowerCase().replace(/\s+/g, '');
  const m = { j1: 'j1', juara1: 'j1', '1': 'j1', j2: 'j2', juara2: 'j2', '2': 'j2', j3: 'j3', juara3: 'j3', '3': 'j3', j4: 'j4', juara4: 'j4', '4': 'j4',
    qf: 'qf', '8b': 'qf', '8besar': 'qf', perempat: 'qf', perempatfinal: 'qf', r16: 'r16', '16b': 'r16', '16besar': 'r16', play: 'play', ikut: 'play', ikutbermain: 'play' };
  return m[s] || null;
}
