// Babak gugur: buat bagan, maju otomatis, WO/WO ganda berantai, batas waktu per babak, juara
import { HttpError, json, readJson, uuid, nowIso } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { parseJson, dateTime } from '../lib/validate.js';
import { firstRound, roundName, nextPow2 } from '../lib/knockout.js';
import { computePrize } from '../lib/prize.js';
import { DONE, computeQualification } from '../lib/standings.js';
import { loadGroupStage } from './matches.js';
import { shuffle } from './drawing.js';
import { audit } from '../lib/audit.js';

const KO = "stage IN ('ko','third')";
const BYE_NOTE = 'Bye — lolos otomatis';
const DEAD_NOTE = 'Lolos otomatis — lawan WO ganda';

async function koCount(db, tid) {
  const r = await db.prepare(`SELECT COUNT(*) AS n FROM matches WHERE tournament_id = ? AND ${KO}`).bind(tid).first();
  return r ? r.n : 0;
}

// Bisa dibuat? → { ok, reason, entries }
async function knockoutEntries(db, t) {
  if (await koCount(db, t.id)) return { ok: false, reason: 'Bagan babak gugur sudah dibuat.' };
  if (t.status !== 'ongoing') return { ok: false, reason: 'Turnamen harus berstatus Berjalan.' };
  if (t.format === 'knockout') {
    if (t.draw_status === 'none') return { ok: false, reason: 'Acak pasangan dulu di menu Drawing.' };
    const { results } = await db.prepare('SELECT id, name FROM pairs WHERE tournament_id = ?').bind(t.id).all();
    if (results.length < 2) return { ok: false, reason: 'Minimal 2 pasangan.' };
    return { ok: true, entries: shuffle(results).map((p) => ({ id: p.id, name: p.name, group: null })) };
  }
  if (t.draw_status !== 'locked') return { ok: false, reason: 'Drawing grup belum dikunci.' };
  const gs = await loadGroupStage(db, t);
  if (!gs.complete) return { ok: false, reason: `Fase grup belum selesai (${gs.done}/${gs.total} laga).` };
  if (gs.qualification.lot_needed) return { ok: false, reason: `Ada ${gs.qualification.lot_needed.teams.length} tim peringkat ${gs.qualification.per_group + 1} dengan hasil sama persis. Lakukan undian dulu di menu Fase Grup.` };
  // Urutan unggulan sudah dihitung di computeQualification (hasil melawan juru kunci grup besar tidak dihitung)
  const entries = gs.qualification.qualified.map((q) => ({ id: q.id, name: q.name, group: q.group, rank: q.rank }));
  if (entries.length < 2) return { ok: false, reason: 'Tim lolos kurang dari 2.' };
  return { ok: true, entries };
}

export async function generateKnockout(db, t, userId = null) {
  const chk = await knockoutEntries(db, t);
  if (!chk.ok) throw new HttpError(409, chk.reason, 'cannot_generate');
  // Kunci agar tidak dibuat dua kali bila dua perangkat bersamaan
  const lock = await db.prepare("UPDATE tournaments SET draw_status = 'ko', updated_at = ? WHERE id = ? AND draw_status <> 'ko'").bind(nowIso(), t.id).run();
  if (!lock.meta || lock.meta.changes !== 1) throw new HttpError(409, 'Bagan sedang/sudah dibuat.', 'conflict');
  try {
    const { size, matches: r1 } = firstRound(chk.entries);
    const R = Math.log2(size);
    const onj = parseJson(t.online_json);
    const byTeams = onj.ko_deadlines_by_teams || {};
    // Batas waktu per babak: yang diatur setelah bagan (per nomor babak) atau dari pengaturan turnamen (per jumlah tim)
    const dlOf = (r) => (onj.ko_deadlines || {})[r] || byTeams[String(size / 2 ** (r - 1))] || null;
    const rounds = [];
    for (let r = 1; r <= R; r++) {
      rounds.push(Array.from({ length: size / 2 ** r }, (_, k) => ({ id: uuid(), round: r, no: k + 1, a: null, b: null, status: 'waiting', winner: null, note: null, deadline: dlOf(r) })));
    }
    r1.forEach((m, k) => { rounds[0][k].a = m.a ? m.a.id : null; rounds[0][k].b = m.b ? m.b.id : null; });
    const third = R >= 2 ? { id: uuid(), round: R, no: 1, a: null, b: null, status: 'waiting', winner: null, note: null, deadline: dlOf(R) } : null;
    // Bye di babak 1 → lolos otomatis dan langsung maju
    rounds[0].forEach((m, k) => {
      if (m.a && m.b) m.status = 'ready';
      else if (m.a || m.b) {
        m.status = 'walkover'; m.winner = m.a ? 'a' : 'b'; m.note = BYE_NOTE;
        if (R > 1) { const nx = rounds[1][Math.floor(k / 2)]; nx[k % 2 ? 'b' : 'a'] = m.a || m.b; }
      }
    });
    if (R > 1) rounds[1].forEach((m) => { if (m.a && m.b) m.status = 'ready'; });
    const seedOf = Object.fromEntries(chk.entries.map((e, i) => [e.id, i + 1]));
    const now = nowIso();
    const stmts = [];
    rounds.forEach((list, ri) => list.forEach((m, k) => {
      const nx = ri + 1 < rounds.length ? rounds[ri + 1][Math.floor(k / 2)] : null;
      const toThird = third && ri === R - 2; // semifinal → kalah ke perebutan Juara 3
      stmts.push(db.prepare(
        `INSERT INTO matches (id, tournament_id, stage, round_no, match_no, pair_a, pair_b, winner, status, result_note, deadline,
                              next_match_id, next_slot, loser_next_match_id, loser_next_slot, finished_at, updated_at)
         VALUES (?, ?, 'ko', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(m.id, t.id, m.round, m.no, m.a, m.b, m.winner, m.status, m.note, m.deadline,
        nx ? nx.id : null, nx ? (k % 2 ? 'b' : 'a') : null, toThird ? third.id : null, toThird ? (k % 2 ? 'b' : 'a') : null,
        m.status === 'walkover' ? now : null, now));
    }));
    // Masukkan perebutan Juara 3 lebih dulu agar referensi loser_next valid
    if (third) {
      stmts.unshift(db.prepare(
        `INSERT INTO matches (id, tournament_id, stage, round_no, match_no, status, deadline, updated_at) VALUES (?, ?, 'third', ?, 1, 'waiting', ?, ?)`
      ).bind(third.id, t.id, third.round, third.deadline, now));
    }
    // Final & babak akhir dibuat lebih dulu (dibalik) agar next_match_id selalu menunjuk baris yang sudah ada
    const inserts = third ? [stmts[0], ...stmts.slice(1).reverse()] : stmts.slice().reverse();
    for (const [id, seed] of Object.entries(seedOf)) inserts.push(db.prepare('UPDATE pairs SET seed = ? WHERE id = ?').bind(seed, id));
    await db.batch(inserts);
    await audit(db, { user_id: userId, tournament_id: t.id, action: 'knockout.generate', entity: 'tournament', entity_id: t.id, data: { teams: chk.entries.length, size } });
  } catch (e) {
    await db.prepare(`DELETE FROM matches WHERE tournament_id = ? AND ${KO}`).bind(t.id).run();
    await db.prepare("UPDATE tournaments SET draw_status = ? WHERE id = ?").bind(t.format === 'knockout' ? 'paired' : 'locked', t.id).run();
    throw e;
  }
}

// Dipanggil setelah laga grup terakhir selesai: buat bagan otomatis (diam-diam bila belum bisa)
export async function maybeAutoKnockout(db, tid) {
  const t = await db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(tid).first();
  if (!t || t.format !== 'group_knockout' || t.draw_status !== 'locked') return false;
  try { await generateKnockout(db, t, null); return true; } catch { return false; }
}

// ----- Maju otomatis & WO ganda berantai -----
async function refreshMatch(db, id) {
  const m = await db.prepare('SELECT * FROM matches WHERE id = ?').bind(id).first();
  if (!m || DONE.includes(m.status)) return;
  const { results: feeders } = await db.prepare(
    'SELECT id, status, winner, next_match_id, next_slot, loser_next_match_id, loser_next_slot FROM matches WHERE next_match_id = ? OR loser_next_match_id = ?'
  ).bind(id, id).all();
  const dead = (slot) => {
    if (m['pair_' + slot]) return false;
    const f = feeders.find((x) => (x.next_match_id === id && x.next_slot === slot) || (x.loser_next_match_id === id && x.loser_next_slot === slot));
    if (!f) return m.round_no === 1; // babak 1 tanpa tim = bye
    if (!DONE.includes(f.status)) return false;
    // Feeder selesai tapi tidak mengirim tim: WO ganda, atau yang kalah memang tidak ada (bye/WO otomatis)
    return true;
  };
  const now = nowIso();
  if (m.pair_a && m.pair_b) {
    if (m.status !== 'ready') await db.prepare("UPDATE matches SET status = 'ready', updated_at = ? WHERE id = ?").bind(now, id).run();
    return;
  }
  const da = dead('a'); const db_ = dead('b');
  if ((m.pair_a && db_) || (m.pair_b && da)) {
    const w = m.pair_a ? 'a' : 'b';
    await db.prepare("UPDATE matches SET status = 'walkover', winner = ?, result_note = ?, finished_at = ?, updated_at = ? WHERE id = ?").bind(w, DEAD_NOTE, now, now, id).run();
    await advance(db, id);
  } else if (da && db_) {
    await db.prepare("UPDATE matches SET status = 'double_wo', winner = NULL, result_note = 'WO ganda — tidak ada tim', finished_at = ?, updated_at = ? WHERE id = ?").bind(now, now, id).run();
    await advance(db, id);
  }
}

export async function advance(db, id) {
  const m = await db.prepare('SELECT * FROM matches WHERE id = ?').bind(id).first();
  if (!m || !DONE.includes(m.status)) return;
  const win = m.winner === 'a' ? m.pair_a : m.winner === 'b' ? m.pair_b : null;
  const lose = m.winner === 'a' ? m.pair_b : m.winner === 'b' ? m.pair_a : null;
  const now = nowIso();
  if (m.next_match_id) {
    await db.prepare(`UPDATE matches SET pair_${m.next_slot === 'b' ? 'b' : 'a'} = ?, updated_at = ? WHERE id = ?`).bind(win, now, m.next_match_id).run();
    await refreshMatch(db, m.next_match_id);
  }
  if (m.loser_next_match_id) {
    await db.prepare(`UPDATE matches SET pair_${m.loser_next_slot === 'b' ? 'b' : 'a'} = ?, updated_at = ? WHERE id = ?`).bind(lose, now, m.loser_next_match_id).run();
    await refreshMatch(db, m.loser_next_match_id);
  }
}

// Batalkan hasil KO: hanya bila laga berikutnya belum ada hasil
export async function clearKnockoutMatch(db, m) {
  if (m.result_note === BYE_NOTE || m.result_note === DEAD_NOTE) throw new HttpError(409, 'Hasil otomatis (bye) tidak bisa dibatalkan.', 'auto');
  for (const [nid, slot] of [[m.next_match_id, m.next_slot], [m.loser_next_match_id, m.loser_next_slot]]) {
    if (!nid) continue;
    const n = await db.prepare('SELECT status, result_note FROM matches WHERE id = ?').bind(nid).first();
    if (n && DONE.includes(n.status)) throw new HttpError(409, 'Laga berikutnya sudah ada hasil. Batalkan hasil laga berikutnya dulu.', 'locked');
  }
  const now = nowIso();
  const stmts = [db.prepare(
    `UPDATE matches SET status = 'ready', winner = NULL, score_a = NULL, score_b = NULL, sets_json = NULL, result_note = NULL, finished_at = NULL, room_no = NULL, auto_ok = 0, updated_at = ? WHERE id = ?`
  ).bind(now, m.id)];
  if (m.next_match_id) stmts.push(db.prepare(`UPDATE matches SET pair_${m.next_slot === 'b' ? 'b' : 'a'} = NULL, status = 'waiting', updated_at = ? WHERE id = ?`).bind(now, m.next_match_id));
  if (m.loser_next_match_id) stmts.push(db.prepare(`UPDATE matches SET pair_${m.loser_next_slot === 'b' ? 'b' : 'a'} = NULL, status = 'waiting', updated_at = ? WHERE id = ?`).bind(now, m.loser_next_match_id));
  await db.batch(stmts);
}

// WO ganda otomatis di babak gugur bila lewat batas waktu babak
async function autoDoubleWoKo(db, t) {
  if (!parseJson(t.online_json).auto_double_wo) return;
  const { results } = await db.prepare(`SELECT id FROM matches WHERE tournament_id = ? AND ${KO} AND status = 'ready' AND deadline IS NOT NULL AND deadline < ?`).bind(t.id, nowIso()).all();
  for (const r of results) {
    await db.prepare("UPDATE matches SET status = 'double_wo', winner = NULL, result_note = 'WO ganda — tidak ada hasil sampai batas waktu', finished_at = ?, updated_at = ? WHERE id = ? AND status = 'ready'").bind(nowIso(), nowIso(), r.id).run();
    await advance(db, r.id);
  }
}

export async function loadKnockout(db, t) {
  await autoDoubleWoKo(db, t);
  const { results: ms } = await db.prepare(`SELECT * FROM matches WHERE tournament_id = ? AND ${KO} ORDER BY round_no, match_no`).bind(t.id).all();
  if (!ms.length) return { exists: false, ko_mode: t.ko_mode || 'single' };
  const { results: ps } = await db.prepare(
    `SELECT p.id, p.name, p.seed, r1.account_name AS a1, r2.account_name AS a2 FROM pairs p
       LEFT JOIN registrants r1 ON r1.id = p.reg1_id LEFT JOIN registrants r2 ON r2.id = p.reg2_id WHERE p.tournament_id = ?`
  ).bind(t.id).all();
  const pair = Object.fromEntries(ps.map((p) => [p.id, { id: p.id, name: p.name, seed: p.seed, accounts: [p.a1, p.a2].filter(Boolean) }]));
  const R = Math.max(...ms.filter((m) => m.stage === 'ko').map((m) => m.round_no));
  const view = (m) => ({
    id: m.id, stage: m.stage, round: m.round_no, no: m.match_no, status: m.status, winner: m.winner,
    a: m.pair_a ? pair[m.pair_a] : null, b: m.pair_b ? pair[m.pair_b] : null,
    score_a: m.score_a, score_b: m.score_b, sets: parseJson(m.sets_json, null), note: m.result_note, deadline: m.deadline, finished_at: m.finished_at || null, room_no: m.room_no, auto_ok: !!m.auto_ok,
  });
  const rounds = [];
  for (let r = 1; r <= R; r++) {
    const list = ms.filter((m) => m.stage === 'ko' && m.round_no === r).map(view);
    rounds.push({ round: r, name: roundName(list.length * 2), deadline: (list.find((x) => x.deadline) || {}).deadline || null, matches: list });
  }
  const thirdRow = ms.find((m) => m.stage === 'third');
  const third = thirdRow ? view(thirdRow) : null;
  const final = rounds[R - 1].matches[0];
  // Hasil akhir
  const podium = [];
  const side = (m, w) => (m && DONE.includes(m.status) ? (w ? (m.winner === 'a' ? m.a : m.winner === 'b' ? m.b : null) : (m.winner === 'a' ? m.b : m.winner === 'b' ? m.a : null)) : undefined);
  const complete = DONE.includes(final.status) && (!third || DONE.includes(third.status));
  if (complete) {
    podium.push({ place: 1, pair: side(final, true) || null }, { place: 2, pair: side(final, false) || null });
    if (third) podium.push({ place: 3, pair: side(third, true) || null }, { place: 4, pair: side(third, false) || null });
    if (R >= 3) { // Juara 5–8: yang kalah di perempat final, urut unggulan
      rounds[R - 3].matches.map((m) => side(m, false)).filter(Boolean).sort((a, b) => (a.seed || 99) - (b.seed || 99))
        .forEach((p, i) => podium.push({ place: 5 + i, pair: p }));
    }
  }
  const total = ms.length; const done = ms.filter((m) => DONE.includes(m.status)).length;
  return { exists: true, ko_mode: t.ko_mode || 'single', size: rounds[0].matches.length * 2, rounds, third, complete, podium, total, done };
}

export async function withPrize(db, t, ko) {
  if (!ko.exists) return ko;
  const r = await db.prepare("SELECT COALESCE(SUM(amount),0) AS s FROM donations WHERE tournament_id = ? AND status = 'confirmed'").bind(t.id).first();
  const prize = computePrize(r ? r.s : 0, parseJson(t.prize_json));
  ko.prize = prize;
  // Juara 5–8 hanya ditampilkan bila pembagian hadiah memang sampai juara tersebut (mode hadiah besar)
  const maxPlace = Math.max(4, prize.items.length);
  ko.podium = ko.podium.filter((p) => p.place <= maxPlace).map((p) => ({ ...p, prize: prize.items[p.place - 1] ? prize.items[p.place - 1].amount : null }));
  return ko;
}

// ---------- API ----------
export async function handleKnockout(request, env, path) {
  const db = env.DB;
  let m;
  if ((m = path.match(/^\/api\/public\/tournaments\/([0-9a-f-]{36})\/knockout$/)) && request.method === 'GET') {
    const t = await db.prepare('SELECT * FROM tournaments WHERE id = ? AND archived = 0').bind(m[1]).first();
    if (!t || !['ongoing', 'completed'].includes(t.status)) return json({ ok: true, exists: false });
    return json({ ok: true, ...(await withPrize(db, t, await loadKnockout(db, t))) });
  }

  m = path.match(/^\/api\/admin\/tournaments\/([0-9a-f-]{36})\/(knockout|ko-deadlines|group-deadline|qualify-lot)$/);
  if (!m) throw new HttpError(404, 'Alamat API tidak ditemukan.', 'not_found');
  const t = await db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(m[1]).first();
  if (!t) throw new HttpError(404, 'Turnamen tidak ditemukan.', 'not_found');

  if (m[2] === 'knockout' && request.method === 'GET') {
    await requireUser(db, request, 'operator');
    const ko = await withPrize(db, t, await loadKnockout(db, t));
    const chk = ko.exists ? { ok: false } : await knockoutEntries(db, t);
    return json({ ok: true, ...ko, can_generate: !!chk.ok, reason: chk.reason || null, teams: chk.entries ? chk.entries.length : null,
      bracket_size: ko.exists ? ko.size : chk.entries ? nextPow2(chk.entries.length) : (t.ko_size ? nextPow2(t.ko_size) : null),
      deadlines_by_teams: ko.exists ? Object.fromEntries(ko.rounds.map((r) => [ko.size / 2 ** (r.round - 1), r.deadline])) : parseJson(t.online_json).ko_deadlines_by_teams || {},
      deadlines: ko.exists ? Object.fromEntries(ko.rounds.map((r) => [r.round, r.deadline])) : parseJson(t.online_json).ko_deadlines || {}, status: t.status });
  }
  if (m[2] === 'knockout' && request.method === 'POST') {
    const user = await requireUser(db, request, 'admin');
    await generateKnockout(db, t, user.id);
    return json({ ok: true });
  }
  if (m[2] === 'knockout' && request.method === 'DELETE') { // hapus bagan selama belum ada hasil (selain bye)
    const user = await requireUser(db, request, 'admin');
    const r = await db.prepare(`SELECT COUNT(*) AS n FROM matches WHERE tournament_id = ? AND ${KO} AND status IN ('finished','walkover','double_wo') AND COALESCE(result_note,'') NOT IN (?, ?)`).bind(t.id, BYE_NOTE, DEAD_NOTE).first();
    if (r && r.n) throw new HttpError(409, 'Sudah ada hasil babak gugur. Bagan tidak bisa dihapus.', 'played');
    await db.batch([
      db.prepare(`UPDATE matches SET next_match_id = NULL, loser_next_match_id = NULL WHERE tournament_id = ? AND ${KO}`).bind(t.id),
      db.prepare(`DELETE FROM matches WHERE tournament_id = ? AND ${KO}`).bind(t.id),
      db.prepare('UPDATE tournaments SET draw_status = ? WHERE id = ?').bind(t.format === 'knockout' ? 'paired' : 'locked', t.id),
    ]);
    await audit(db, { user_id: user.id, tournament_id: t.id, action: 'knockout.delete', entity: 'tournament', entity_id: t.id });
    return json({ ok: true });
  }
  // Undian panitia: peringkat 3 (dst.) dengan hasil sama persis di batas lolos
  if (m[2] === 'qualify-lot' && request.method === 'PUT') {
    const user = await requireUser(db, request, 'admin');
    if (t.draw_status !== 'locked') throw new HttpError(409, t.draw_status === 'ko' ? 'Bagan sudah dibuat. Hapus bagan dulu bila undian perlu diulang.' : 'Fase grup belum berjalan.', 'bad_state');
    const body = await readJson(request);
    const ids = Array.isArray(body.winners) ? body.winners.map(String) : [];
    const gs = await loadGroupStage(db, t);
    if (!gs.complete) throw new HttpError(409, 'Fase grup belum selesai.', 'bad_state');
    const q = parseJson(t.qualify_json);
    const need = computeQualification(gs.groups, { perGroup: Number(q.per_group) || 2, koSize: t.ko_size || null, lot: [] }).lot_needed;
    if (!need) throw new HttpError(409, 'Tidak ada hasil sama persis yang perlu diundi.', 'bad_state');
    const allowed = new Set(need.teams.map((x) => x.id));
    if (ids.length !== need.slots || ids.some((x) => !allowed.has(x)) || new Set(ids).size !== ids.length) throw new HttpError(400, `Pilih tepat ${need.slots} tim pemenang undian.`, 'invalid');
    q.lot = ids;
    await db.prepare('UPDATE tournaments SET qualify_json = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(q), nowIso(), t.id).run();
    await audit(db, { user_id: user.id, tournament_id: t.id, action: 'group.lot', entity: 'tournament', entity_id: t.id, data: { winners: ids, tied: need.teams.map((x) => x.name) } });
    await maybeAutoKnockout(db, t.id);
    return json({ ok: true });
  }
  // Batas waktu fase grup (menu Fase Grup): disimpan & langsung dipasang ke laga grup yang belum selesai
  if (m[2] === 'group-deadline' && request.method === 'PUT') {
    const user = await requireUser(db, request, 'admin');
    const body = await readJson(request);
    const iso = dateTime(body.deadline, { label: 'Batas waktu fase grup' });
    const on = parseJson(t.online_json); on.group_deadline = iso;
    await db.batch([
      db.prepare('UPDATE tournaments SET online_json = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(on), nowIso(), t.id),
      db.prepare("UPDATE matches SET deadline = ? WHERE tournament_id = ? AND stage = 'group' AND status IN ('waiting','ready')").bind(iso, t.id),
    ]);
    await audit(db, { user_id: user.id, tournament_id: t.id, action: 'group.deadline', entity: 'tournament', entity_id: t.id, data: { deadline: iso } });
    return json({ ok: true, deadline: iso });
  }
  if (m[2] === 'ko-deadlines' && request.method === 'PUT') {
    const user = await requireUser(db, request, 'admin');
    const body = await readJson(request);
    // Sebelum bagan dibuat: batas waktu per jumlah tim (16, 8, 4, 2)
    if (body.by_teams && typeof body.by_teams === 'object') {
      const bt = {};
      for (const [k, v] of Object.entries(body.by_teams)) {
        if (!/^(2|4|8|16|32|64|128)$/.test(k)) continue;
        const iso = dateTime(v, { label: `Batas waktu babak ${k} tim` }); if (iso) bt[k] = iso;
      }
      const on = parseJson(t.online_json); on.ko_deadlines_by_teams = bt;
      const stmts = [];
      // Bagan sudah ada → langsung pasang ke laga yang belum selesai (babak r = size / 2^(r-1) tim)
      const r1 = await db.prepare("SELECT COUNT(*) AS n FROM matches WHERE tournament_id = ? AND stage = 'ko' AND round_no = 1").bind(t.id).first();
      if (r1 && r1.n) {
        const size = r1.n * 2; const R = Math.log2(size); on.ko_deadlines = {};
        for (let r = 1; r <= R; r++) {
          const v = bt[String(size / 2 ** (r - 1))] || null; if (v) on.ko_deadlines[r] = v;
          stmts.push(db.prepare(`UPDATE matches SET deadline = ? WHERE tournament_id = ? AND ${KO} AND round_no = ? AND status IN ('waiting','ready')`).bind(v, t.id, r));
        }
      }
      stmts.unshift(db.prepare('UPDATE tournaments SET online_json = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(on), nowIso(), t.id));
      await db.batch(stmts);
      await audit(db, { user_id: user.id, tournament_id: t.id, action: 'knockout.deadlines', entity: 'tournament', entity_id: t.id, data: { by_teams: bt } });
      return json({ ok: true, by_teams: bt });
    }
    const src = body.deadlines && typeof body.deadlines === 'object' ? body.deadlines : {};
    const dl = {};
    for (const [k, v] of Object.entries(src)) {
      if (!/^\d{1,2}$/.test(k)) continue;
      const iso = dateTime(v, { label: `Batas waktu babak ${k}` });
      if (iso) dl[k] = iso;
    }
    const on = parseJson(t.online_json); on.ko_deadlines = dl;
    const stmts = [db.prepare('UPDATE tournaments SET online_json = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(on), nowIso(), t.id)];
    const R = (await db.prepare("SELECT MAX(round_no) AS r FROM matches WHERE tournament_id = ? AND stage = 'ko'").bind(t.id).first() || {}).r || 0;
    for (let r = 1; r <= R; r++) {
      stmts.push(db.prepare(`UPDATE matches SET deadline = ? WHERE tournament_id = ? AND ${KO} AND round_no = ? AND status IN ('waiting','ready')`).bind(dl[r] || null, t.id, r));
    }
    await db.batch(stmts);
    await audit(db, { user_id: user.id, tournament_id: t.id, action: 'knockout.deadlines', entity: 'tournament', entity_id: t.id });
    return json({ ok: true, deadlines: dl });
  }
  throw new HttpError(405, 'Metode tidak didukung.', 'bad_method');
}
