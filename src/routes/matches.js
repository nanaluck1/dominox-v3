// Pertandingan fase grup: input skor, WO, WO ganda, klasemen
import { HttpError, json, readJson, str, nowIso } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { oneOf, parseJson } from '../lib/validate.js';
import { computeStandings, computeQualification, DONE } from '../lib/standings.js';
import { audit } from '../lib/audit.js';
import { advance, clearKnockoutMatch, maybeAutoKnockout } from './knockout.js';

const AUTO_DWO_NOTE = 'WO ganda — tidak ada hasil sampai batas waktu';

// Laga grup yang belum ada hasil sampai batas waktu → WO ganda (bila diaktifkan). Tanpa cron: dijalankan saat data dibaca.
export async function autoDoubleWo(db, t) {
  if (!['locked', 'ko'].includes(t.draw_status) || !parseJson(t.online_json).auto_double_wo) return 0;
  const r = await db.prepare(
    `UPDATE matches SET status = 'double_wo', winner = NULL, score_a = NULL, score_b = NULL, sets_json = NULL,
            result_note = ?, finished_at = ?, updated_at = ?
      WHERE tournament_id = ? AND stage = 'group' AND status = 'ready' AND deadline IS NOT NULL AND deadline < ?`
  ).bind(AUTO_DWO_NOTE, nowIso(), nowIso(), t.id, nowIso()).run();
  return r.meta ? r.meta.changes : 0;
}

// Grup + pasangan + laga + klasemen (+ siapa lolos bila fase grup selesai)
export async function loadGroupStage(db, t) {
  await autoDoubleWo(db, t);
  const groups = (await db.prepare('SELECT id, group_no, name, wa_link FROM groups WHERE tournament_id = ? ORDER BY group_no').bind(t.id).all()).results;
  const pairs = (await db.prepare(
    `SELECT p.id, p.group_id, p.name, r1.account_name AS a1, r2.account_name AS a2
       FROM pairs p LEFT JOIN registrants r1 ON r1.id = p.reg1_id LEFT JOIN registrants r2 ON r2.id = p.reg2_id
      WHERE p.tournament_id = ? ORDER BY p.draw_pos, p.created_at`
  ).bind(t.id).all()).results.map((p) => ({ id: p.id, group_id: p.group_id, name: p.name, accounts: [p.a1, p.a2].filter(Boolean) }));
  const matches = (await db.prepare(
    `SELECT id, group_id, round_no, match_no, pair_a, pair_b, score_a, score_b, sets_json, winner, status, result_note, deadline, finished_at, room_no, auto_ok
       FROM matches WHERE tournament_id = ? AND stage = 'group' ORDER BY round_no, match_no`
  ).bind(t.id).all()).results.map((m) => ({ ...m, sets: parseJson(m.sets_json, null) }));
  const out = groups.map((g) => {
    const gp = pairs.filter((p) => p.group_id === g.id);
    const gm = matches.filter((m) => m.group_id === g.id);
    return { id: g.id, name: g.name, wa_link: g.wa_link, pairs: gp, matches: gm, standings: computeStandings(gp, gm), done: gm.filter((m) => DONE.includes(m.status)).length };
  });
  const total = matches.length; const done = matches.filter((m) => DONE.includes(m.status)).length;
  const q = parseJson(t.qualify_json);
  const complete = total > 0 && done === total;
  return {
    group_mode: t.group_mode, draw_status: t.draw_status, total, done, complete, ko_started: t.draw_status === 'ko',
    groups: out,
    ...(() => {
      const qq = computeQualification(out, { perGroup: Number(q.per_group) || 2, koSize: t.ko_size || null, lot: q.lot || [] });
      // Selama fase grup berjalan: hanya pratinjau peringkat 3 terbaik (sementara)
      return { qualification: complete ? qq : null, best_preview: !complete && qq.best_needed ? { best_needed: qq.best_needed, per_group: qq.per_group, uneven: qq.uneven, dropped: qq.dropped, best_candidates: qq.best_candidates } : null };
    })(),
  };
}

export function readScores(body, mode) {
  const n = (v, label) => {
    const x = Number(v);
    if (!Number.isInteger(x) || x < 0 || x > 99) throw new HttpError(400, `${label} harus angka 0–99.`, 'invalid');
    return x;
  };
  if (mode === 'two_sets') {
    const sets = Array.isArray(body.sets) ? body.sets : [];
    if (sets.length !== 2) throw new HttpError(400, 'Isi skor set 1 dan set 2.', 'invalid');
    const s = sets.map((x, i) => {
      const a = n(x && x[0], `Skor set ${i + 1}`); const b = n(x && x[1], `Skor set ${i + 1}`);
      if (a === b) throw new HttpError(400, `Skor set ${i + 1} tidak boleh sama.`, 'invalid');
      return [a, b];
    });
    const wa = s.filter(([a, b]) => a > b).length; const wb = 2 - wa;
    return { score_a: s[0][0] + s[1][0], score_b: s[0][1] + s[1][1], sets: s, winner: wa > wb ? 'a' : wb > wa ? 'b' : 'draw' };
  }
  if (mode === 'bo3') { // best of three: menang 2 set lebih dulu; set 3 hanya bila 1–1
    const sets = Array.isArray(body.sets) ? body.sets.filter((x) => x && !(x[0] === '' && x[1] === '') && !(x[0] == null && x[1] == null)) : [];
    if (sets.length < 2) throw new HttpError(400, 'Isi skor set 1 dan set 2.', 'invalid');
    const s = sets.slice(0, 3).map((x, i) => {
      const a = n(x[0], `Skor set ${i + 1}`); const b = n(x[1], `Skor set ${i + 1}`);
      if (a === b) throw new HttpError(400, `Skor set ${i + 1} tidak boleh sama.`, 'invalid');
      return [a, b];
    });
    const win2 = (arr) => arr.filter(([a, b]) => a > b).length;
    const w12 = win2(s.slice(0, 2));
    if (w12 !== 1 && s.length === 3) throw new HttpError(400, 'Set 3 hanya dimainkan bila set 1 dan set 2 berakhir 1–1.', 'invalid');
    if (w12 === 1 && s.length < 3) throw new HttpError(400, 'Skor 1–1: isi skor set 3 (penentu).', 'invalid');
    const wa = win2(s); const wb = s.length - wa;
    return { score_a: wa, score_b: wb, sets: s, winner: wa > wb ? 'a' : 'b' };
  }
  const a = n(body.score_a, 'Skor'); const b = n(body.score_b, 'Skor');
  if (a === b) throw new HttpError(400, 'Skor tidak boleh sama (tidak ada seri dalam 1 set).', 'invalid');
  return { score_a: a, score_b: b, sets: null, winner: a > b ? 'a' : 'b' };
}

export async function handleMatches(request, env, path) {
  const db = env.DB;
  let m;

  if ((m = path.match(/^\/api\/admin\/tournaments\/([0-9a-f-]{36})\/matches$/)) && request.method === 'GET') {
    await requireUser(db, request, 'operator');
    const t = await db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(m[1]).first();
    if (!t) throw new HttpError(404, 'Turnamen tidak ditemukan.', 'not_found');
    const gs = await loadGroupStage(db, t);
    if (gs.complete && t.draw_status === 'locked') await maybeAutoKnockout(db, t.id);
    return json({ ok: true, ...gs });
  }

  m = path.match(/^\/api\/admin\/matches\/([0-9a-f-]{36})\/(result|clear)$/);
  if (!m || request.method !== 'POST') throw new HttpError(404, 'Alamat API tidak ditemukan.', 'not_found');
  const [, mid, action] = m;
  const match = await db.prepare('SELECT * FROM matches WHERE id = ?').bind(mid).first();
  if (!match) throw new HttpError(404, 'Pertandingan tidak ditemukan.', 'not_found');
  const t = await db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(match.tournament_id).first();
  if (t.status !== 'ongoing') throw new HttpError(409, 'Skor hanya bisa diinput saat turnamen berstatus Berjalan.', 'bad_state');
  const isKo = match.stage !== 'group';
  const mode = isKo ? (t.ko_mode === 'bo3' ? 'bo3' : 'single') : t.group_mode;
  const names = Object.fromEntries((await db.prepare('SELECT id, name FROM pairs WHERE id IN (?, ?)').bind(match.pair_a, match.pair_b).all()).results.map((p) => [p.id, p.name]));

  if (action === 'clear') { // batalkan hasil (kembali belum main)
    const user = await requireUser(db, request, 'admin');
    if (!DONE.includes(match.status)) throw new HttpError(409, 'Pertandingan belum ada hasil.', 'bad_state');
    if (isKo) {
      await clearKnockoutMatch(db, match);
      await audit(db, { user_id: user.id, tournament_id: t.id, action: 'match.clear', entity: 'match', entity_id: mid,
        data: { old: { status: match.status, a: match.score_a, b: match.score_b, winner: match.winner } } });
      return json({ ok: true });
    }
    const ko = await db.prepare("SELECT COUNT(*) AS n FROM matches WHERE tournament_id = ? AND stage <> 'group'").bind(t.id).first();
    if (ko && ko.n) throw new HttpError(409, 'Babak gugur sudah dibuat. Hasil fase grup tidak bisa dibatalkan.', 'locked');
    await db.prepare(
      `UPDATE matches SET status = 'ready', winner = NULL, score_a = NULL, score_b = NULL, sets_json = NULL, result_note = NULL,
              finished_at = NULL, room_no = NULL, auto_ok = 0, updated_by = ?, updated_at = ? WHERE id = ?`
    ).bind(user.id, nowIso(), mid).run();
    await audit(db, { user_id: user.id, tournament_id: t.id, action: 'match.clear', entity: 'match', entity_id: mid,
      data: { old: { status: match.status, a: match.score_a, b: match.score_b, winner: match.winner } } });
    return json({ ok: true });
  }

  // Input hasil — operator & admin
  const user = await requireUser(db, request, 'operator');
  if (DONE.includes(match.status)) throw new HttpError(409, 'Pertandingan sudah ada hasil. Batalkan hasil dulu bila perlu diubah.', 'already');
  if (!match.pair_a || !match.pair_b) throw new HttpError(409, 'Pasangan pertandingan belum lengkap.', 'bad_state');
  const body = await readJson(request);
  const type = oneOf(body.type, ['score', 'wo', 'double_wo'], { label: 'Jenis hasil' });
  let r; let status = 'finished';
  let note = str(body.note, { max: 200, label: 'Catatan' }) || null;
  if (type === 'score') {
    r = readScores(body, mode);
  } else if (type === 'wo') {
    const w = oneOf(body.winner, ['a', 'b'], { label: 'Pemenang WO' });
    const hasScore = mode !== 'single' ? Array.isArray(body.sets) : body.score_a !== undefined && body.score_a !== '';
    if (hasScore) {
      r = readScores(body, mode);
      if (r.winner !== w) throw new HttpError(400, 'Skor WO tidak sesuai dengan pemenang WO.', 'invalid');
    } else {
      r = mode === 'bo3'
        ? { sets: w === 'a' ? [[7, 0], [7, 0]] : [[0, 7], [0, 7]], score_a: w === 'a' ? 2 : 0, score_b: w === 'a' ? 0 : 2, winner: w }
        : mode === 'two_sets'
        ? { sets: w === 'a' ? [[7, 0], [7, 0]] : [[0, 7], [0, 7]], score_a: w === 'a' ? 14 : 0, score_b: w === 'a' ? 0 : 14, winner: w }
        : { score_a: w === 'a' ? 7 : 0, score_b: w === 'a' ? 0 : 7, sets: null, winner: w };
    }
    status = 'walkover';
    note = note || `WO — ${names[w === 'a' ? match.pair_b : match.pair_a] || 'lawan'} tidak bermain`;
  } else {
    r = { score_a: null, score_b: null, sets: null, winner: null };
    status = 'double_wo';
    note = note || 'WO ganda — kedua pasangan tidak bermain';
  }
  const roomNo = (String(body.room_no || '').match(/^\d{3,10}$/) || [null])[0];
  await applyResult(db, t, match, r, { status, note, userId: user.id, type, names, roomNo });
  return json({ ok: true });
}

// Simpan hasil + maju babak gugur / bagan otomatis. Dipakai input admin & laporan peserta yang disetujui.
export async function applyResult(db, t, match, r, { status = 'finished', note = null, userId = null, type = 'score', names = null, roomNo = null, auto = false } = {}) {
  const isKo = match.stage !== 'group';
  const res = await db.prepare(
    `UPDATE matches SET score_a = ?, score_b = ?, sets_json = ?, winner = ?, status = ?, result_note = ?, finished_at = ?, updated_by = ?, updated_at = ?,
            room_no = COALESCE(?, room_no), auto_ok = ?
      WHERE id = ? AND status = 'ready'`
  ).bind(r.score_a, r.score_b, r.sets ? JSON.stringify(r.sets) : null, r.winner, status, note, nowIso(), userId, nowIso(), roomNo, auto ? 1 : 0, match.id).run();
  if (!res.meta || res.meta.changes !== 1) throw new HttpError(409, 'Hasil sudah diinput di perangkat lain. Muat ulang.', 'conflict');
  if (!names) names = Object.fromEntries((await db.prepare('SELECT id, name FROM pairs WHERE id IN (?, ?)').bind(match.pair_a, match.pair_b).all()).results.map((p) => [p.id, p.name]));
  await audit(db, { user_id: userId, tournament_id: t.id, action: 'match.' + type, entity: 'match', entity_id: match.id,
    data: { a: names[match.pair_a], b: names[match.pair_b], score_a: r.score_a, score_b: r.score_b, sets: r.sets, winner: r.winner, room: roomNo, auto } });
  if (isKo) await advance(db, match.id);
  else await maybeAutoKnockout(db, t.id); // laga grup terakhir selesai → bagan babak gugur otomatis
}
