// /api/public/* — halaman publik & pendaftaran online (tanpa login)
import { roomOf, roomText, ROOM_DEFAULT } from '../../public/js/room.js';
import { HttpError, json, readJson, str, uuid, nowIso } from '../lib/http.js';
import { parseJson, oneOf } from '../lib/validate.js';
import { feeOf, dueFrom, countMain, expireUnpaid } from '../lib/registration.js';
import { readImage, putImage } from '../lib/files.js';
import { paidAmount, feeExtraStmts } from '../lib/fee-extra.js';
import { audit } from '../lib/audit.js';
import { loadGroupStage } from './matches.js';
import { maybeAutoKnockout } from './knockout.js';
import { computeSeries, explainLines } from '../lib/series.js';
import { roundName } from '../lib/knockout.js';
import { ensureClub, clubCounts } from '../lib/clubs.js';

const DEFAULT_ROOM_RULES = roomText(ROOM_DEFAULT);
const DONE = ['finished', 'walkover', 'double_wo'];

const PUBLIC_CACHE = {}; // data publik selalu terbaru (tanpa simpanan browser)

function accountKey(s) {
  return String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

// Nama klub: spasi dirapikan, kosong = null
export function cleanClub(v) {
  const c = String(v || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return c || null;
}

function publicTournament(t) {
  const fee = feeOf(t);
  const on = parseJson(t.online_json);
  return {
    id: t.id, name: t.name, description: t.description, status: t.status, featured: !!t.featured && ['registration', 'ongoing'].includes(t.status),
    series_id: t.series_id || null, series_name: t.series_name || null, series_no: t.series_no, starts_at: t.starts_at,
    organizer_name: t.organizer_name, format: t.format, group_mode: t.group_mode, ko_mode: t.ko_mode || 'single', ko_size: t.ko_size || null,
    per_group: Number(parseJson(t.qualify_json).per_group) || 2,
    reg_open: t.status === 'registration' && !!t.reg_open,
    reg_quota: t.reg_quota, main_count: t.main_count || 0, reserve_count: t.reserve_count || 0,
    fee: { on: fee.on, amount: fee.amount, hours: fee.hours, pay_info: fee.on ? fee.pay_info : '' },
    play_time: on.play_time || null, group_deadline: on.group_deadline || null,
    room_rules: on.room_rules ?? DEFAULT_ROOM_RULES, report_required: on.report_required ?? true,
    room: roomOf(on), room_img_url: on.room_img ? '/files/' + on.room_img : null,
    eligibility: on.eligibility || '',
    contact_wa: on.contact_wa || '',
    ko_deadlines_by_teams: on.ko_deadlines_by_teams || {},
    logo_url: t.organizer_logo_key ? '/files/' + t.organizer_logo_key : null,
    flyer_url: t.flyer_key ? '/files/' + t.flyer_key : null,
  };
}

export async function getTournament(db, id) {
  const t = await db.prepare(
    `SELECT t.*, s.name AS series_name FROM tournaments t LEFT JOIN series s ON s.id = t.series_id WHERE t.id = ? AND t.archived = 0`
  ).bind(id).first();
  if (!t || !['registration', 'ongoing', 'completed'].includes(t.status)) throw new HttpError(404, 'Turnamen tidak ditemukan.', 'not_found');
  return t;
}

async function withCounts(db, t) {
  const c = await db.prepare(
    `SELECT SUM(CASE WHEN is_reserve = 0 THEN 1 ELSE 0 END) AS m, SUM(CASE WHEN is_reserve = 1 THEN 1 ELSE 0 END) AS r
       FROM registrants WHERE tournament_id = ? AND dropped = 0`
  ).bind(t.id).first();
  t.main_count = (c && c.m) || 0; t.reserve_count = (c && c.r) || 0;
  return t;
}

// Nomor urut utama/cadangan untuk satu pendaftar
async function positionOf(db, reg) {
  const r = await db.prepare(
    'SELECT COUNT(*) AS n FROM registrants WHERE tournament_id = ? AND dropped = 0 AND is_reserve = ? AND created_at <= ?'
  ).bind(reg.tournament_id, reg.is_reserve, reg.created_at).first();
  return r ? r.n : 0;
}

async function ownView(db, reg, t) {
  const fee = feeOf(t);
  const on = parseJson(t.online_json);
  const registered = !reg.dropped;
  return {
    id: reg.id, nickname: reg.nickname, account_name: reg.account_name, domicile: reg.domicile, club: reg.club || null,
    is_reserve: !!reg.is_reserve, dropped: !!reg.dropped, position: registered ? await positionOf(db, reg) : null,
    fee_status: reg.fee_status, fee_due: reg.fee_due, fee_amount: fee.on ? fee.amount : 0,
    fee_reject_note: reg.fee_reject_note, pay_info: fee.on ? fee.pay_info : '', has_proof: !!reg.fee_proof_key,
    fee_paid_amount: reg.fee_paid_amount || null,
    // Info khusus peserta terdaftar (tidak tampil di halaman publik)
    gardu: registered && on.gardu_on ? { id: on.gardu_id || '', link: on.gardu_link || '' } : null,
    room_rules: on.room_rules ?? DEFAULT_ROOM_RULES, report_required: on.report_required ?? true,
    room: roomOf(on), room_img_url: on.room_img ? '/files/' + on.room_img : null,
    pair: registered && reg.pair_id ? await pairInfo(db, reg) : null,
    journey: await journeyOf(db, reg, t, on),
    tournament: { id: t.id, name: t.name, status: t.status },
  };
}

// Perjalanan peserta di turnamen: laga berikutnya, menunggu, tersingkir, juara (untuk kartu "Laga saya")
async function journeyOf(db, reg, t, on) {
  if (reg.dropped) return { state: 'dropped' };
  if (reg.is_reserve) return { state: 'reserve' };
  if (t.status === 'registration' || t.status === 'draft') return { state: 'registered' };
  if (!reg.pair_id) return { state: t.status === 'completed' ? 'done' : 'wait_draw' };
  const pid = reg.pair_id;
  const ms = (await db.prepare('SELECT * FROM matches WHERE tournament_id = ? AND (pair_a = ? OR pair_b = ?) ORDER BY stage, round_no, match_no').bind(t.id, pid, pid).all()).results;
  const sizes = Object.fromEntries((await db.prepare("SELECT round_no, COUNT(*) AS n FROM matches WHERE tournament_id = ? AND stage = 'ko' GROUP BY round_no").bind(t.id).all()).results.map((x) => [x.round_no, x.n * 2]));
  const nameOf = (m) => (m.stage === 'group' ? `Fase grup · Putaran ${m.round_no}` : m.stage === 'third' ? 'Perebutan Juara 3' : roundName(sizes[m.round_no] || 2));
  const ko = ms.filter((m) => m.stage !== 'group');
  const grp = await db.prepare('SELECT g.wa_link FROM pairs p LEFT JOIN groups g ON g.id = p.group_id WHERE p.id = ?').bind(pid).first();
  const waLink = ko.length ? (on.ko_wa_link || null) : (grp && grp.wa_link) || null;
  const base = { pair_id: pid, wa_link: waLink };
  const ready = ms.find((m) => m.status === 'ready' && m.pair_a && m.pair_b);
  if (ready && t.status === 'ongoing') {
    const oppId = ready.pair_a === pid ? ready.pair_b : ready.pair_a;
    const opp = await db.prepare('SELECT name FROM pairs WHERE id = ?').bind(oppId).first();
    const mode = ready.stage === 'group' ? t.group_mode : (t.ko_mode === 'bo3' ? 'bo3' : 'single');
    return { ...base, state: 'play', next: { id: ready.id, stage: ready.stage, round_name: nameOf(ready), opp: opp ? opp.name : '?', deadline: ready.deadline, mode } };
  }
  const won = (m) => (m.winner === 'a' && m.pair_a === pid) || (m.winner === 'b' && m.pair_b === pid);
  const third = ko.find((m) => m.stage === 'third');
  const maxR = Math.max(0, ...Object.keys(sizes).map(Number));
  const final = ko.find((m) => m.stage === 'ko' && m.round_no === maxR);
  if (final && DONE.includes(final.status)) return { ...base, state: 'place', place: won(final) ? 1 : 2 };
  if (third && DONE.includes(third.status)) return { ...base, state: 'place', place: won(third) ? 3 : 4 };
  if (third || (final && !DONE.includes(final.status))) return { ...base, state: 'wait_opp', round_name: nameOf(third || final) };
  const lost = ko.filter((m) => m.stage === 'ko' && DONE.includes(m.status) && !won(m)).pop();
  if (lost) return { ...base, state: 'out', round_name: nameOf(lost) };
  const waiting = ko.find((m) => m.status === 'waiting');
  if (waiting) return { ...base, state: 'wait_opp', round_name: nameOf(waiting) };
  if (t.draw_status === 'ko' && !ko.length) return { ...base, state: 'out_group' };
  if (ms.length && ms.every((m) => DONE.includes(m.status))) return { ...base, state: t.status === 'completed' ? 'done' : 'wait_group' };
  return { ...base, state: t.status === 'completed' ? 'done' : 'wait_draw' };
}

async function pairInfo(db, reg) {
  const p = await db.prepare(
    `SELECT p.id, p.name, p.reg1_id, p.reg2_id, g.name AS group_name, g.wa_link
       FROM pairs p LEFT JOIN groups g ON g.id = p.group_id WHERE p.id = ?`
  ).bind(reg.pair_id).first();
  if (!p) return null;
  const partnerId = p.reg1_id === reg.id ? p.reg2_id : p.reg1_id;
  const partner = partnerId ? await db.prepare('SELECT nickname, account_name FROM registrants WHERE id = ?').bind(partnerId).first() : null;
  return { name: p.name, partner, group_name: p.group_name || null, group_wa_link: p.wa_link || null };
}

export async function ipLimit(db, request, action, max, minutes) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const since = new Date(Date.now() - minutes * 60000).toISOString();
  const r = await db.prepare('SELECT COUNT(*) AS n FROM audit_log WHERE action = ? AND entity_id = ? AND at > ?').bind(action, ip, since).first();
  if (r && r.n >= max) throw new HttpError(429, 'Terlalu banyak percobaan. Coba lagi beberapa menit lagi.', 'rate_limited');
  return ip;
}

export async function getOwnReg(db, rid, account) {
  const reg = await db.prepare('SELECT * FROM registrants WHERE id = ?').bind(rid).first();
  // Pemilik dibuktikan dengan id pendaftaran (acak) + nama akun yang sama
  if (!reg || (accountKey(reg.account_name) !== accountKey(account) && accountKey(reg.account_prev) !== accountKey(account))) throw new HttpError(404, 'Data pendaftaran tidak ditemukan.', 'not_found');
  return reg;
}

export async function handlePublic(request, env, path) {
  const db = env.DB;
  const method = request.method;
  let m;

  // Daftar turnamen yang tampil di publik
  if (path === '/api/public/tournaments' && method === 'GET') {
    const { results } = await db.prepare(
      `SELECT t.*, s.name AS series_name,
              (SELECT COUNT(*) FROM registrants r WHERE r.tournament_id = t.id AND r.dropped = 0 AND r.is_reserve = 0) AS main_count,
              (SELECT COUNT(*) FROM registrants r WHERE r.tournament_id = t.id AND r.dropped = 0 AND r.is_reserve = 1) AS reserve_count
         FROM tournaments t LEFT JOIN series s ON s.id = t.series_id
        WHERE t.archived = 0 AND t.status IN ('registration','ongoing','completed')
        ORDER BY CASE WHEN t.featured = 1 AND t.status IN ('registration','ongoing') THEN 0 ELSE 1 END, CASE t.status WHEN 'ongoing' THEN 0 WHEN 'registration' THEN 1 ELSE 2 END, COALESCE(t.starts_at, t.created_at) DESC`
    ).all();
    // Turnamen selesai terakhir tetap tampil sampai turnamen baru mulai
    const active = results.filter((t) => t.status !== 'completed');
    const lastDone = results.find((t) => t.status === 'completed');
    const show = active.some((t) => t.status === 'ongoing') || !lastDone ? active : [...active, lastDone];
    return json({ ok: true, tournaments: show.map(publicTournament) }, 200, PUBLIC_CACHE);
  }

  // Verifikasi piagam (QR di piagam): /api/public/cert/XS1-2026-001
  if ((m = path.match(/^\/api\/public\/cert\/([A-Za-z0-9-]{3,40})$/)) && method === 'GET') {
    const r = await db.prepare(
      `SELECT c.no, c.rank, c.name, c.partner, c.created_at, t.id AS tid, t.name AS tname, t.status, t.starts_at, t.organizer_name, t.series_no, t.archived, s.name AS series_name, s.season_name
         FROM certificates c JOIN tournaments t ON t.id = c.tournament_id LEFT JOIN series s ON s.id = t.series_id WHERE c.no = ?`
    ).bind(m[1].toUpperCase()).first();
    if (!r || r.status === 'cancelled') throw new HttpError(404, 'Piagam tidak ditemukan.', 'not_found');
    return json({ ok: true, cert: {
      no: r.no, rank: r.rank, name: r.name, partner: r.partner, issued_at: r.created_at,
      tournament: { id: r.tid, name: r.tname, starts_at: r.starts_at, organizer_name: r.organizer_name, series_name: r.series_name, season_name: r.season_name, series_no: r.series_no, link: !r.archived && ['registration', 'ongoing', 'completed'].includes(r.status) },
    } }, 200, PUBLIC_CACHE);
  }

  // Klasemen Juara Umum seri (publik)
  if ((m = path.match(/^\/api\/public\/series\/([0-9a-f-]{36})$/)) && method === 'GET') {
    const s = await db.prepare('SELECT * FROM series WHERE id = ? AND is_public = 1').bind(m[1]).first();
    if (!s) throw new HttpError(404, 'Seri tidak ditemukan.', 'not_found');
    const sc = await computeSeries(db, s);
    sc.list.forEach((p) => { delete p.adjust_notes; delete p.player_id; });
    return json({ ok: true, ...sc, explain: explainLines(sc) }, 200, PUBLIC_CACHE);
  }

  // Daftar pendaftar satu turnamen
  if ((m = path.match(/^\/api\/public\/tournaments\/([0-9a-f-]{36})\/registrants$/)) && method === 'GET') {
    const t = await getTournament(db, m[1]);
    await expireUnpaid(db, t);
    const { results } = await db.prepare(
      'SELECT nickname, account_name, domicile, club, is_reserve, fee_status FROM registrants WHERE tournament_id = ? AND dropped = 0 ORDER BY created_at ASC'
    ).bind(t.id).all();
    const pub = (r) => ({ nickname: r.nickname, account_name: r.account_name, domicile: r.domicile, club: r.club || null, fee_status: r.fee_status });
    return json({
      ok: true,
      tournament: publicTournament(await withCounts(db, t)),
      main: results.filter((r) => !r.is_reserve).map(pub),
      reserve: results.filter((r) => r.is_reserve).map(pub),
    });
  }

  // Grup, jadwal, hasil & klasemen fase grup (tampil setelah drawing dikunci)
  if ((m = path.match(/^\/api\/public\/tournaments\/([0-9a-f-]{36})\/groups$/)) && method === 'GET') {
    const t = await getTournament(db, m[1]);
    if (!['locked', 'ko'].includes(t.draw_status) || t.format === 'knockout') return json({ ok: true, ready: false, groups: [] });
    const gs = await loadGroupStage(db, t);
    if (gs.complete) await maybeAutoKnockout(db, t.id); // mis. laga terakhir selesai karena WO ganda otomatis
    const strip = (r) => ({ id: r.id, name: r.name, accounts: r.accounts, rank: r.rank, played: r.played, won: r.won, drawn: r.drawn, lost: r.lost, scored: r.scored, conceded: r.conceded, diff: r.diff, pts: r.pts });
    return json({
      ok: true, ready: true, group_mode: gs.group_mode, total: gs.total, done: gs.done, complete: gs.complete, ko_started: (await db.prepare('SELECT draw_status FROM tournaments WHERE id = ?').bind(t.id).first()).draw_status === 'ko',
      qualification: gs.qualification ? { qualified: gs.qualification.qualified, best_needed: gs.qualification.best_needed, per_group: gs.qualification.per_group, uneven: gs.qualification.uneven, dropped: gs.qualification.dropped, best_candidates: gs.qualification.best_needed ? gs.qualification.best_candidates : [], lot_needed: !!gs.qualification.lot_needed } : null,
      best_preview: gs.best_preview,
      groups: gs.groups.map((g) => ({
        name: g.name,
        pairs: g.pairs.map((p) => ({ id: p.id, name: p.name, accounts: p.accounts })),
        standings: g.standings.map(strip),
        matches: g.matches.map((x) => ({
          round: x.round_no, no: x.match_no, a: x.pair_a, b: x.pair_b, status: x.status, winner: x.winner,
          score_a: x.score_a, score_b: x.score_b, sets: x.sets, note: x.result_note, deadline: x.deadline, finished_at: x.finished_at || null,
        })),
      })),
    });
  }

  // Daftar (perorangan)
  // Daftar klub / gardu resmi untuk dropdown form daftar (klub baru tampil setelah disetujui panitia)
  if (path === '/api/public/clubs' && method === 'GET') {
    const counts = await clubCounts(db);
    const rows = (await db.prepare("SELECT name, key FROM clubs WHERE status = 'approved'").all()).results;
    const clubs = rows.map((r) => ({ name: r.name, n: (counts[r.key] || {}).n || 0 }))
      .sort((x, y) => y.n - x.n || x.name.localeCompare(y.name, 'id'));
    return json({ ok: true, clubs }, 200, PUBLIC_CACHE);
  }

  if ((m = path.match(/^\/api\/public\/tournaments\/([0-9a-f-]{36})\/register$/)) && method === 'POST') {
    const t = await getTournament(db, m[1]);
    if (t.status !== 'registration' || !t.reg_open) throw new HttpError(409, 'Pendaftaran turnamen ini sudah ditutup.', 'closed');
    // 60 per 10 menit per IP: banyak pelanggan seluler berbagi IP yang sama (CGNAT) saat berebut kuota
    const ip = await ipLimit(db, request, 'public.register', 60, 10);
    // JSON (tanpa biaya / cadangan) atau multipart (dengan bukti transfer)
    const ct = request.headers.get('Content-Type') || '';
    let body; let form = null;
    if (ct.includes('multipart/form-data')) { form = await request.formData(); body = Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === 'string')); }
    else body = await readJson(request, 8 * 1024);
    const nickname = str(body.nickname, { max: 40, required: true, label: 'Nama panggilan' });
    const account = str(body.account_name, { max: 40, required: true, label: 'Nama akun HGI' }).replace(/\s+/g, ' ');
    const domicile = str(body.domicile, { max: 60, label: 'Domisili' }) || null; // tidak ditanyakan lagi (langkah 37)
    const noClub = ['1', 'true', 'on', true].includes(body.no_club);
    const typed = noClub ? null : cleanClub(body.club);
    if (!typed && !noClub) throw new HttpError(400, 'Pilih klub / gardu, atau pilih "Tidak punya klub".', 'need_club');
    const elig = parseJson(t.online_json).eligibility;
    if (elig && !['1', 'true', 'on', true].includes(body.eligible)) throw new HttpError(400, `Pendaftaran ${elig.charAt(0).toLowerCase() + elig.slice(1)}. Centang pernyataan bila Anda memenuhi syarat.`, 'not_eligible');
    await expireUnpaid(db, t);
    const dup = await db.prepare('SELECT id FROM registrants WHERE tournament_id = ? AND dropped = 0 AND lower(account_name) = ?')
      .bind(t.id, accountKey(account)).first();
    if (dup) throw new HttpError(409, `Akun HGI "${account}" sudah terdaftar di turnamen ini.`, 'duplicate');
    const club = await ensureClub(db, typed); // klub baru → menunggu persetujuan panitia
    const fee = feeOf(t);
    const isReserve = t.reg_quota ? (await countMain(db, t.id)) >= t.reg_quota : false;
    // Bukti transfer boleh dilampirkan saat daftar (opsional). Tanpa bukti → "belum bayar" dengan batas waktu.
    let proof = null;
    const photo = form && form.get('photo');
    if (fee.on && !isReserve && photo && typeof photo !== 'string' && photo.size) {
      proof = {
        method: oneOf(String(body.method || ''), ['BCA', 'DANA', 'QRIS', 'Lainnya'], { label: 'Metode bayar' }),
        amount: paidAmount(body.amount, fee),
        img: await readImage(photo),
      };
    }
    const id = uuid();
    let proofKey = null;
    if (proof) { proofKey = `proof/${t.id}/${id}-${Date.now()}.${proof.img.ext}`; await putImage(env, proofKey, proof.img); }
    // Cari pemain lama dengan akun yang sama (untuk poin Juara Umum)
    const pa = await db.prepare('SELECT player_id FROM player_accounts WHERE account_key = ?').bind(accountKey(account)).first();
    const now = nowIso();
    await db.prepare(
      `INSERT INTO registrants (id, tournament_id, player_id, nickname, account_name, domicile, club, is_reserve, fee_status, fee_due, fee_method, fee_proof_key, fee_claim_at, fee_paid_amount, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, t.id, pa ? pa.player_id : null, nickname, account, domicile, club, isReserve ? 1 : 0,
      proof ? 'claimed' : fee.on && !isReserve ? 'unpaid' : 'none', fee.on && !isReserve ? dueFrom(fee.hours) : null, proof ? proof.method : null, proofKey, proof ? now : null, proof ? proof.amount : null, now).run();
    if (proof) {
      const reg0 = { id, nickname };
      await db.batch(feeExtraStmts(db, t, reg0, { amount: proof.amount, status: 'pending', method: proof.method, proofKey }));
    }
    await audit(db, { tournament_id: t.id, action: 'public.register', entity: 'ip', entity_id: ip, data: { registrant: id, account } });
    const reg = await db.prepare('SELECT * FROM registrants WHERE id = ?').bind(id).first();
    return json({ ok: true, registrant: await ownView(db, reg, t) }, 201);
  }

  // Status pendaftaran saya
  if ((m = path.match(/^\/api\/public\/registrants\/([0-9a-f-]{36})$/)) && method === 'GET') {
    const url = new URL(request.url);
    const reg0 = await getOwnReg(db, m[1], url.searchParams.get('account'));
    const t = await getTournament(db, reg0.tournament_id);
    await expireUnpaid(db, t);
    const reg = await db.prepare('SELECT * FROM registrants WHERE id = ?').bind(reg0.id).first();
    return json({ ok: true, registrant: await ownView(db, reg, t) });
  }

  // Unggah bukti transfer biaya daftar
  if ((m = path.match(/^\/api\/public\/registrants\/([0-9a-f-]{36})\/proof$/)) && method === 'POST') {
    const ip = await ipLimit(db, request, 'public.proof', 20, 10);
    const ct = request.headers.get('Content-Type') || '';
    if (!ct.includes('multipart/form-data')) throw new HttpError(415, 'Format unggahan tidak valid.', 'bad_type');
    const form = await request.formData();
    const reg = await getOwnReg(db, m[1], form.get('account'));
    const t = await getTournament(db, reg.tournament_id);
    if (reg.dropped) throw new HttpError(409, 'Pendaftaran Anda sudah gugur/kedaluwarsa. Silakan daftar ulang bila masih dibuka.', 'dropped');
    if (reg.is_reserve) throw new HttpError(409, 'Cadangan belum perlu membayar. Tunggu sampai naik menjadi pemain utama.', 'reserve');
    if (!['unpaid', 'claimed'].includes(reg.fee_status)) throw new HttpError(409, 'Pembayaran Anda sudah diproses.', 'done');
    const method_ = oneOf(String(form.get('method') || ''), ['BCA', 'DANA', 'QRIS', 'Lainnya'], { label: 'Metode bayar' });
    const amount = paidAmount(form.get('amount'), feeOf(t)); // minimal biaya daftar; kelebihan = donasi
    const img = await readImage(form.get('photo'));
    const key = `proof/${t.id}/${reg.id}-${Date.now()}.${img.ext}`;
    await putImage(env, key, img);
    await db.batch([
      db.prepare("UPDATE registrants SET fee_status = 'claimed', fee_method = ?, fee_proof_key = ?, fee_claim_at = ?, fee_paid_amount = ? WHERE id = ?")
        .bind(method_, key, nowIso(), amount, reg.id),
      ...feeExtraStmts(db, t, reg, { amount, status: 'pending', method: method_, proofKey: key }),
    ]);
    await audit(db, { tournament_id: t.id, action: 'public.proof', entity: 'ip', entity_id: ip, data: { registrant: reg.id } });
    const fresh = await db.prepare('SELECT * FROM registrants WHERE id = ?').bind(reg.id).first();
    return json({ ok: true, registrant: await ownView(db, fresh, t) });
  }

  throw new HttpError(404, 'Alamat API tidak ditemukan.', 'not_found');
}
