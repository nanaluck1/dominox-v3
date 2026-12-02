// Laporan hasil tanding dari peserta (screenshot dibaca OCR di HP) & persetujuan panitia
// Database hanya menyimpan angka; screenshot disimpan sementara di R2 lalu dihapus setelah diputuskan.
import { HttpError, json, readJson, str, uuid, nowIso } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { parseJson, bool } from '../lib/validate.js';
import { readImage, putImage, getFileResponse } from '../lib/files.js';
import { audit } from '../lib/audit.js';
import { DONE } from '../lib/standings.js';
import { applyResult, readScores } from './matches.js';
import { ipLimit, getOwnReg, getTournament } from './public.js';
import { matchSides } from '../../public/js/ocr-parse.js';
import { roomOf, roomText, ROOM_DEFAULT } from '../../public/js/room.js';

const DEFAULT_ROOM_RULES = roomText(ROOM_DEFAULT);

const num = (v) => { const n = Number(v); return Number.isInteger(n) && n >= 0 && n <= 99 ? n : null; };

async function pairNames(db, pairId) {
  const p = await db.prepare(
    `SELECT p.id, p.name, r1.nickname AS n1, r1.account_name AS a1, r2.nickname AS n2, r2.account_name AS a2
       FROM pairs p LEFT JOIN registrants r1 ON r1.id = p.reg1_id LEFT JOIN registrants r2 ON r2.id = p.reg2_id WHERE p.id = ?`
  ).bind(pairId).first();
  return p ? { id: p.id, name: p.name, accounts: [p.a1, p.a2].filter(Boolean), names: [p.a1, p.a2, p.n1, p.n2].filter(Boolean) } : null;
}

function modeOf(t, match) { return match.stage === 'group' ? t.group_mode : (t.ko_mode === 'bo3' ? 'bo3' : 'single'); }
// Skor laporan → format hasil yang sama dengan input panitia (pemenang dihitung dengan aturan yang sama)
const scoresOf = (r, t, match) => readScores({ score_a: r.score_a, score_b: r.score_b, sets: parseJson(r.sets_json, null) }, modeOf(t, match));

// Hapus screenshot laporan dari R2 (kosongkan kuncinya di database)
export async function purgeReportPhotos(env, db, where, ...args) {
  const rows = (await db.prepare(`SELECT id, photo_key, photo2_key, photo3_key FROM match_reports WHERE (photo_key IS NOT NULL OR photo2_key IS NOT NULL OR photo3_key IS NOT NULL) AND ${where}`).bind(...args).all()).results;
  for (const r of rows) {
    for (const k of [r.photo_key, r.photo2_key, r.photo3_key]) { try { if (k && env.FILES && env.FILES.delete) await env.FILES.delete(k); } catch { /* biarkan */ } }
  }
  if (rows.length) await db.batch(rows.map((r) => db.prepare('UPDATE match_reports SET photo_key = NULL, photo2_key = NULL, photo3_key = NULL WHERE id = ?').bind(r.id)));
  return rows.length;
}

// Tutup semua laporan satu pertandingan setelah hasil ditetapkan
async function closeReports(env, db, match, keepId, userId) {
  const now = nowIso();
  const fresh = await db.prepare('SELECT score_a, score_b, sets_json FROM matches WHERE id = ?').bind(match.id).first();
  const others = (await db.prepare("SELECT id, score_a, score_b, sets_json FROM match_reports WHERE match_id = ? AND status = 'pending'").bind(match.id).all()).results;
  const stmts = others.map((o) => {
    const same = o.score_a === fresh.score_a && o.score_b === fresh.score_b && (o.sets_json || null) === (fresh.sets_json || null);
    return db.prepare('UPDATE match_reports SET status = ?, note = COALESCE(note, ?), decided_by = ?, decided_at = ? WHERE id = ?')
      .bind(same || o.id === keepId ? 'accepted' : 'rejected', same || o.id === keepId ? null : 'Hasil sudah ditetapkan panitia dengan skor lain.', userId, now, o.id);
  });
  if (stmts.length) await db.batch(stmts);
  await purgeReportPhotos(env, db, 'match_id = ?', match.id);
}

// Laga "penentu" tetap wajib disetujui panitia: laga grup terakhir (memicu bagan), final, perebutan Juara 3
async function isCritical(db, match) {
  if (match.stage === 'third') return true;
  if (match.stage === 'ko') return !match.next_match_id;
  const r = await db.prepare(`SELECT COUNT(*) AS n FROM matches WHERE tournament_id = ? AND stage = 'group' AND id <> ? AND status NOT IN ('finished','walkover','double_wo')`).bind(match.tournament_id, match.id).first();
  return r.n === 0;
}
async function roomUsedElsewhere(db, tid, room, matchId) {
  if (!room) return false;
  const a = await db.prepare('SELECT COUNT(*) AS n FROM matches WHERE tournament_id = ? AND room_no = ? AND id <> ?').bind(tid, room, matchId).first();
  const b = await db.prepare("SELECT COUNT(*) AS n FROM match_reports WHERE tournament_id = ? AND room_no = ? AND match_id <> ? AND status <> 'rejected'").bind(tid, room, matchId).first();
  return a.n + b.n > 0;
}

async function tryAutoApprove(env, db, t, match) {
  if (!t.report_auto || match.status !== 'ready' || await isCritical(db, match)) return false;
  const reps = (await db.prepare("SELECT * FROM match_reports WHERE match_id = ? AND status = 'pending' ORDER BY created_at DESC").bind(match.id).all()).results;
  const a = reps.find((r) => r.pair_id === match.pair_a); const b = reps.find((r) => r.pair_id === match.pair_b);
  if (!a || !b) return false;
  const ok = (r) => !r.edited && r.room_no && parseJson(r.ocr_json).name_ok;
  if (!ok(a) || !ok(b) || a.room_no !== b.room_no) return false;
  if (a.score_a !== b.score_a || a.score_b !== b.score_b || (a.sets_json || null) !== (b.sets_json || null)) return false;
  if (await roomUsedElsewhere(db, t.id, a.room_no, match.id)) return false;
  await applyResult(db, t, match, scoresOf(a, t, match),
    { note: `Laporan peserta · kamar ${a.room_no} · disetujui otomatis`, roomNo: a.room_no, auto: true, type: 'report' });
  await closeReports(env, db, match, a.id, null);
  return true;
}

function reportView(r, extra = {}) {
  const o = parseJson(r.ocr_json);
  return {
    id: r.id, match_id: r.match_id, pair_id: r.pair_id, by: r.account_name, status: r.status, note: r.note,
    score_a: r.score_a, score_b: r.score_b, sets: parseJson(r.sets_json, null), room_no: r.room_no, edited: !!r.edited,
    name_ok: !!o.name_ok, photos: [r.photo_key, r.photo2_key, r.photo3_key].filter(Boolean).length, created_at: r.created_at, decided_at: r.decided_at, ...extra,
  };
}

export async function handleReports(request, env, path) {
  const db = env.DB;
  const method = request.method;
  let m;

  // ---------- PESERTA ----------
  if ((m = path.match(/^\/api\/public\/registrants\/([0-9a-f-]{36})\/matches$/)) && method === 'GET') {
    const url = new URL(request.url);
    const reg = await getOwnReg(db, m[1], url.searchParams.get('account'));
    const t = await getTournament(db, reg.tournament_id);
    if (!reg.pair_id || reg.dropped) return json({ ok: true, matches: [], reports: [] });
    const ms = (await db.prepare(
      `SELECT * FROM matches WHERE tournament_id = ? AND (pair_a = ? OR pair_b = ?) AND status = 'ready' AND pair_a IS NOT NULL AND pair_b IS NOT NULL ORDER BY stage, round_no, match_no`
    ).bind(t.id, reg.pair_id, reg.pair_id).all()).results;
    const out = [];
    for (const x of ms) {
      const mineIsA = x.pair_a === reg.pair_id;
      out.push({ id: x.id, stage: x.stage, round: x.round_no, mode: modeOf(t, x), deadline: x.deadline,
        mine: await pairNames(db, reg.pair_id), opp: await pairNames(db, mineIsA ? x.pair_b : x.pair_a) });
    }
    const reps = (await db.prepare('SELECT * FROM match_reports WHERE registrant_id = ? ORDER BY created_at DESC LIMIT 10').bind(reg.id).all()).results;
    const on = parseJson(t.online_json);
    return json({ ok: true, can_report: t.status === 'ongoing', room_rules: on.room_rules ?? DEFAULT_ROOM_RULES, room: roomOf(on), room_img_url: on.room_img ? '/files/' + on.room_img : null, report_required: on.report_required ?? true, matches: out, reports: reps.map((r) => reportView(r)) });
  }

  if ((m = path.match(/^\/api\/public\/registrants\/([0-9a-f-]{36})\/report$/)) && method === 'POST') {
    const ip = await ipLimit(db, request, 'public.report', 30, 60);
    if (!(request.headers.get('Content-Type') || '').includes('multipart/form-data')) throw new HttpError(415, 'Format unggahan tidak valid.', 'bad_type');
    const form = await request.formData();
    const reg = await getOwnReg(db, m[1], form.get('account'));
    const t = await getTournament(db, reg.tournament_id);
    if (t.status !== 'ongoing') throw new HttpError(409, 'Laporan hasil hanya saat turnamen berjalan.', 'bad_state');
    if (reg.dropped || !reg.pair_id) throw new HttpError(403, 'Anda tidak terdaftar di pasangan mana pun.', 'forbidden');
    const match = await db.prepare('SELECT * FROM matches WHERE id = ? AND tournament_id = ?').bind(String(form.get('match_id') || ''), t.id).first();
    if (!match || (match.pair_a !== reg.pair_id && match.pair_b !== reg.pair_id)) throw new HttpError(404, 'Pertandingan tidak ditemukan.', 'not_found');
    if (match.status !== 'ready') throw new HttpError(409, 'Pertandingan ini sudah ada hasilnya.', 'done');
    const mineIsA = match.pair_a === reg.pair_id;
    const mode = modeOf(t, match);
    const ocr = parseJson(String(form.get('ocr') || '{}'));
    // Skor dari sudut pandang pelapor → a/b sesuai jadwal
    const toAB = (mine, opp) => (mineIsA ? [mine, opp] : [opp, mine]);
    let sa; let sb; let sets = null; let edited = false;
    const readList = Array.isArray(ocr.reads) ? ocr.reads : [];
    // Angka hasil baca dari sudut pandang pelapor (kiri/kanan layar → saya/lawan)
    const readOf = (rd) => (rd.mine_side === 'right' ? { mine: num(rd.right), opp: num(rd.left) } : rd.mine_side === 'left' ? { mine: num(rd.left), opp: num(rd.right) } : {});
    if (mode !== 'single') {
      const raw = parseJson(String(form.get('sets') || '[]'), []);
      const nSets = Array.isArray(raw) ? raw.length : 0;
      if (mode === 'two_sets' ? nSets !== 2 : nSets < 2 || nSets > 3) throw new HttpError(400, 'Isi skor tiap set.', 'invalid');
      sets = raw.map((x, i) => {
        const mn = num(x && x[0]); const op = num(x && x[1]);
        if (mn === null || op === null || mn === op) throw new HttpError(400, `Skor set ${i + 1} tidak valid (tidak boleh sama).`, 'invalid');
        const rd = readOf(readList[i] || {});
        if (rd.mine !== mn || rd.opp !== op) edited = true;
        return toAB(mn, op);
      });
      const r = readScores({ sets }, mode); // cek aturan (mis. best of three: set 3 hanya bila 1–1)
      sa = r.score_a; sb = r.score_b;
    } else {
      const mn = num(form.get('score_mine')); const op = num(form.get('score_opp'));
      if (mn === null || op === null || mn === op) throw new HttpError(400, 'Skor tidak valid (harus angka dan tidak boleh sama).', 'invalid');
      const rd = readOf(readList[0] || {});
      if (rd.mine !== mn || rd.opp !== op) edited = true;
      [sa, sb] = toAB(mn, op);
    }
    const room = (String(form.get('room_no') || '').match(/^\d{3,10}$/) || [null])[0];
    // Cek nama di server dari teks yang dibaca HP
    const mine = await pairNames(db, reg.pair_id); const opp = await pairNames(db, mineIsA ? match.pair_b : match.pair_a);
    const nameOk = readList.length > 0 && readList.every((rd) => {
      const s = matchSides(String(rd.left_text || '').slice(0, 300), String(rd.right_text || '').slice(0, 300), mine.names, opp.names);
      return s.nameOk && s.mineSide === rd.mine_side;
    });
    const nPhotos = sets ? sets.length : 1;
    const photos = [form.get('photo'), nPhotos >= 2 ? form.get('photo2') : null, nPhotos >= 3 ? form.get('photo3') : null];
    const okFile = (f) => f && typeof f !== 'string' && f.size;
    if (!okFile(photos[0])) throw new HttpError(400, 'Lampirkan screenshot hasil pertandingan.', 'need_photo');
    for (let i = 1; i < nPhotos; i++) if (!okFile(photos[i])) throw new HttpError(400, `Lampirkan screenshot set ${i + 1}.`, 'need_photo');
    const id = uuid();
    const keys = [];
    for (const [i, ph] of photos.entries()) {
      if (!ph) { keys.push(null); continue; }
      const img = await readImage(ph);
      keys.push(await putImage(env, `report/${t.id}/${id}-${i + 1}.${img.ext}`, img));
    }
    // Laporan lama (masih menunggu) dari orang yang sama untuk laga ini diganti
    const old = (await db.prepare("SELECT id FROM match_reports WHERE match_id = ? AND registrant_id = ? AND status = 'pending'").bind(match.id, reg.id).all()).results;
    if (old.length) { await purgeReportPhotos(env, db, `id IN (${old.map(() => '?').join(',')})`, ...old.map((o) => o.id)); await db.batch(old.map((o) => db.prepare('DELETE FROM match_reports WHERE id = ?').bind(o.id))); }
    await db.prepare(
      `INSERT INTO match_reports (id, tournament_id, match_id, registrant_id, account_name, score_a, score_b, photo_key, photo2_key, photo3_key, status, pair_id, sets_json, room_no, ocr_json, edited, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?)`
    ).bind(id, t.id, match.id, reg.id, reg.account_name, sa, sb, keys[0], keys[1], keys[2], reg.pair_id, sets ? JSON.stringify(sets) : null, room,
      JSON.stringify({ name_ok: nameOk, reads: readList.slice(0, 3).map((r) => ({ room: r.room || null, left: r.left ?? null, right: r.right ?? null, mine_side: r.mine_side || null })) }), edited ? 1 : 0, nowIso()).run();
    await audit(db, { tournament_id: t.id, action: 'public.report', entity: 'ip', entity_id: ip, data: { report: id, match: match.id } });
    const auto = await tryAutoApprove(env, db, t, match);
    const rep = await db.prepare('SELECT * FROM match_reports WHERE id = ?').bind(id).first();
    return json({ ok: true, auto, report: reportView(rep) }, 201);
  }

  // ---------- PANITIA ----------
  if ((m = path.match(/^\/api\/admin\/tournaments\/([0-9a-f-]{36})\/reports$/)) && method === 'GET') {
    await requireUser(db, request, 'operator');
    const t = await db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(m[1]).first();
    if (!t) throw new HttpError(404, 'Turnamen tidak ditemukan.', 'not_found');
    const rows = (await db.prepare(
      `SELECT r.*, x.stage, x.round_no, x.pair_a, x.pair_b, x.status AS match_status FROM match_reports r JOIN matches x ON x.id = r.match_id
        WHERE r.tournament_id = ? AND (r.status = 'pending' OR r.decided_at > ?) ORDER BY r.created_at`
    ).bind(t.id, new Date(Date.now() - 3 * 86400e3).toISOString()).all()).results;
    const names = Object.fromEntries((await db.prepare('SELECT id, name FROM pairs WHERE tournament_id = ?').bind(t.id).all()).results.map((p) => [p.id, p.name]));
    const out = [];
    for (const r of rows) {
      const flags = [];
      if (!parseJson(r.ocr_json).name_ok) flags.push('Nama di screenshot tidak cocok dengan pasangan di jadwal');
      if (!r.room_no) flags.push('Nomor kamar tidak terbaca');
      else if (await roomUsedElsewhere(db, t.id, r.room_no, r.match_id)) flags.push(`Kamar ${r.room_no} sudah dipakai untuk pertandingan lain`);
      if (r.edited) flags.push('Angka diubah manual oleh pelapor (beda dengan hasil bacaan)');
      if (r.status === 'pending' && rows.some((o) => o.match_id === r.match_id && o.id !== r.id && o.status === 'pending' && o.pair_id !== r.pair_id && (o.score_a !== r.score_a || o.score_b !== r.score_b)))
        flags.push('Laporan pasangan lawan berbeda');
      out.push(reportView(r, { stage: r.stage, round: r.round_no, a: names[r.pair_a] || '-', b: names[r.pair_b] || '-', match_status: r.match_status, flags }));
    }
    return json({ ok: true, auto: !!t.report_auto, pending: out.filter((x) => x.status === 'pending'), recent: out.filter((x) => x.status !== 'pending').reverse() });
  }

  if ((m = path.match(/^\/api\/admin\/tournaments\/([0-9a-f-]{36})\/report-settings$/)) && method === 'PUT') {
    const user = await requireUser(db, request, 'admin');
    const body = await readJson(request);
    const r = await db.prepare('UPDATE tournaments SET report_auto = ?, updated_at = ? WHERE id = ?').bind(bool(body.auto) ? 1 : 0, nowIso(), m[1]).run();
    if (!r.meta || r.meta.changes !== 1) throw new HttpError(404, 'Turnamen tidak ditemukan.', 'not_found');
    await audit(db, { user_id: user.id, tournament_id: m[1], action: 'report.settings', entity: 'tournament', entity_id: m[1], data: { auto: bool(body.auto) } });
    return json({ ok: true, auto: bool(body.auto) });
  }

  if ((m = path.match(/^\/api\/admin\/reports\/([0-9a-f-]{36})\/photo\/([123])$/)) && method === 'GET') {
    await requireUser(db, request, 'operator');
    const r = await db.prepare('SELECT photo_key, photo2_key, photo3_key FROM match_reports WHERE id = ?').bind(m[1]).first();
    const key = r && (m[2] === '1' ? r.photo_key : m[2] === '2' ? r.photo2_key : r.photo3_key);
    if (!key) throw new HttpError(404, 'Screenshot sudah dihapus atau tidak ada.', 'not_found');
    return getFileResponse(env, key);
  }

  if ((m = path.match(/^\/api\/admin\/reports\/([0-9a-f-]{36})$/)) && method === 'POST') {
    const user = await requireUser(db, request, 'operator');
    const rep = await db.prepare('SELECT * FROM match_reports WHERE id = ?').bind(m[1]).first();
    if (!rep) throw new HttpError(404, 'Laporan tidak ditemukan.', 'not_found');
    if (rep.status !== 'pending') throw new HttpError(409, 'Laporan ini sudah diputuskan.', 'done');
    const body = await readJson(request);
    const match = await db.prepare('SELECT * FROM matches WHERE id = ?').bind(rep.match_id).first();
    const t = await db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(rep.tournament_id).first();
    if (body.action === 'reject') {
      const note = str(body.note, { max: 200, label: 'Alasan' }) || 'Laporan ditolak panitia.';
      await db.prepare("UPDATE match_reports SET status = 'rejected', note = ?, decided_by = ?, decided_at = ? WHERE id = ?").bind(note, user.id, nowIso(), rep.id).run();
      await purgeReportPhotos(env, db, 'id = ?', rep.id);
      await audit(db, { user_id: user.id, tournament_id: t.id, action: 'report.reject', entity: 'match', entity_id: match.id, data: { report: rep.id, note } });
      return json({ ok: true });
    }
    if (body.action !== 'approve') throw new HttpError(400, 'Tindakan tidak dikenal.', 'invalid');
    if (t.status !== 'ongoing') throw new HttpError(409, 'Skor hanya bisa diinput saat turnamen berstatus Berjalan.', 'bad_state');
    if (DONE.includes(match.status)) throw new HttpError(409, 'Pertandingan sudah ada hasil. Batalkan hasil dulu bila perlu diubah.', 'already');
    await applyResult(db, t, match, scoresOf(rep, t, match),
      { note: `Laporan ${rep.account_name}${rep.room_no ? ' · kamar ' + rep.room_no : ''}`, roomNo: rep.room_no, userId: user.id, type: 'report' });
    await db.prepare("UPDATE match_reports SET status = 'accepted', decided_by = ?, decided_at = ? WHERE id = ?").bind(user.id, nowIso(), rep.id).run();
    await closeReports(env, db, match, rep.id, user.id);
    return json({ ok: true });
  }

  throw new HttpError(404, 'Alamat API tidak ditemukan.', 'not_found');
}
