// /api/admin/tournaments/:id/report — data lengkap Laporan Turnamen (satu kali ambil)
import { HttpError, json } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { parseJson } from '../lib/validate.js';
import { feeOf } from '../lib/registration.js';
import { computePrize } from '../lib/prize.js';
import { computeSeries, PLACE_LABEL } from '../lib/series.js';
import { loadGroupStage } from './matches.js';
import { loadKnockout, withPrize } from './knockout.js';
import { certOf } from './media.js';

export async function handleReport(request, env, path) {
  const db = env.DB;
  const m = path.match(/^\/api\/admin\/tournaments\/([0-9a-f-]{36})\/report$/);
  if (!m || request.method !== 'GET') throw new HttpError(404, 'Alamat API tidak ditemukan.', 'not_found');
  await requireUser(db, request, 'operator');
  const t = await db.prepare('SELECT t.*, s.name AS series_name, s.season_name FROM tournaments t LEFT JOIN series s ON s.id = t.series_id WHERE t.id = ?').bind(m[1]).first();
  if (!t) throw new HttpError(404, 'Turnamen tidak ditemukan.', 'not_found');

  const regs = (await db.prepare(
    'SELECT id, nickname, account_name, domicile, club, is_reserve, dropped, fee_status, fee_method, pair_id, created_at FROM registrants WHERE tournament_id = ? ORDER BY created_at'
  ).bind(t.id).all()).results;
  const fee = feeOf(t);
  const paid = regs.filter((r) => r.fee_status === 'paid');
  const dons = (await db.prepare('SELECT donor_name, amount, method, is_anonymous, status, created_at, source FROM donations WHERE tournament_id = ? AND status <> \'rejected\' ORDER BY created_at').bind(t.id).all()).results;
  const conf = dons.filter((d) => d.status === 'confirmed');
  const donTotal = conf.reduce((s, d) => s + d.amount, 0);
  const prize = computePrize(donTotal, parseJson(t.prize_json));

  const gs = t.draw_status === 'locked' || t.draw_status === 'ko' ? await loadGroupStage(db, t) : null;
  let ko = await loadKnockout(db, t);
  if (ko.exists) ko = await withPrize(db, t, ko);

  const pairName = Object.fromEntries((await db.prepare('SELECT id, name FROM pairs WHERE tournament_id = ?').bind(t.id).all()).results.map((p) => [p.id, p.name]));
  const all = (await db.prepare('SELECT stage, round_no, pair_a, pair_b, winner, status, result_note FROM matches WHERE tournament_id = ?').bind(t.id).all()).results;
  const wo = all.filter((x) => x.status === 'walkover' || x.status === 'double_wo').map((x) => ({
    stage: x.stage, round: x.round_no, a: pairName[x.pair_a] || '-', b: pairName[x.pair_b] || '-', winner: x.winner, double: x.status === 'double_wo', note: x.result_note,
  }));
  const subs = (await db.prepare(
    `SELECT s.reason, s.created_at, p.name AS pair_name, o.nickname AS old_name, o.account_name AS old_acc, n.nickname AS new_name, n.account_name AS new_acc
       FROM substitutions s JOIN pairs p ON p.id = s.pair_id LEFT JOIN registrants o ON o.id = s.old_reg_id LEFT JOIN registrants n ON n.id = s.new_reg_id
      WHERE p.tournament_id = ? ORDER BY s.created_at`
  ).bind(t.id).all()).results;
  const corrections = (await db.prepare(
    `SELECT a.at, a.data_json, u.name AS by_name, x.stage, x.round_no, x.pair_a, x.pair_b FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
       LEFT JOIN matches x ON x.id = a.entity_id
      WHERE a.tournament_id = ? AND a.action = 'match.clear' ORDER BY a.at`
  ).bind(t.id).all()).results.map((c) => {
    const o = parseJson(c.data_json).old || {};
    return { at: c.at, by: c.by_name, stage: c.stage, round: c.round_no, a: pairName[c.pair_a] || '-', b: pairName[c.pair_b] || '-',
      old: o.status === 'double_wo' ? 'WO ganda' : o.status === 'walkover' ? 'WO' : `${o.a ?? '-'}–${o.b ?? '-'}` };
  });

  // Poin Juara Umum yang didapat di turnamen ini
  let seriesPts = null;
  if (t.series_id && t.status === 'completed') {
    const s = await db.prepare('SELECT * FROM series WHERE id = ?').bind(t.series_id).first();
    if (s) {
      const sc = await computeSeries(db, s);
      seriesPts = sc.list.map((p) => ({ name: p.name, accounts: p.accounts, h: p.history.find((h) => h.tournament_id === t.id), rank: p.rank, pts: p.pts }))
        .filter((p) => p.h).map((p) => ({ name: p.name, accounts: p.accounts, place: PLACE_LABEL[p.h.place], points: p.h.points, season_rank: p.rank, season_pts: p.pts }))
        .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name, 'id'));
    }
  }
  const cert = certOf(t);
  const pairs = Object.keys(pairName).length;
  return json({
    ok: true,
    tournament: {
      id: t.id, name: t.name, status: t.status, series_name: t.series_name, season_name: t.season_name, series_no: t.series_no,
      organizer_name: t.organizer_name, starts_at: t.starts_at, format: t.format, group_mode: t.group_mode, ko_size: t.ko_size, reg_quota: t.reg_quota,
      logo_url: t.organizer_logo_key ? '/files/' + t.organizer_logo_key : null, play_time: parseJson(t.online_json).play_time || null,
    },
    sign: { place: cert.place, s1_role: cert.s1_role, s1_name: cert.s1_name, s1_sig: !!cert.s1_sig, s2_role: cert.s2_role, s2_name: cert.s2_name, s2_sig: !!cert.s2_sig },
    stats: {
      registrants: regs.filter((r) => !r.dropped).length, main: regs.filter((r) => !r.dropped && !r.is_reserve).length,
      reserve: regs.filter((r) => !r.dropped && r.is_reserve).length, dropped: regs.filter((r) => r.dropped).length,
      pairs, groups: gs ? gs.groups.length : 0, matches: all.length,
      finished: all.filter((x) => ['finished', 'walkover', 'double_wo'].includes(x.status)).length,
      wo: wo.filter((x) => !x.double).length, double_wo: wo.filter((x) => x.double).length, subs: subs.length,
    },
    fee: fee.on ? {
      amount: fee.amount, paid: paid.length, cash: paid.filter((r) => String(r.fee_method || '').toLowerCase() === 'cash').length,
      waived: regs.filter((r) => r.fee_status === 'waived').length, total: paid.length * fee.amount,
    } : null,
    donations: {
      confirmed: conf.map((d) => ({ name: d.is_anonymous ? 'Hamba Allah' : d.donor_name, amount: d.amount, method: d.method, at: d.created_at, from_fee: d.source === 'fee_extra' })),
      from_fee: conf.filter((d) => d.source === 'fee_extra').reduce((s, d) => s + d.amount, 0),
      pending: dons.filter((d) => d.status === 'pending').length, total: donTotal,
    },
    prize,
    groups: gs ? { mode: gs.group_mode, complete: gs.complete, qualified: (gs.qualification && gs.qualification.qualified || []).map((q) => q.id), list: gs.groups.map((g) => ({ name: g.name, standings: g.standings, matches: g.matches.map((x) => ({ round: x.round_no, a: pairName[x.pair_a], b: pairName[x.pair_b], score_a: x.score_a, score_b: x.score_b, sets: x.sets, winner: x.winner, status: x.status })) })) } : null,
    knockout: ko.exists ? { rounds: ko.rounds, third: ko.third, complete: ko.complete, podium: ko.podium } : null,
    wo, subs, corrections, series_points: seriesPts,
    registrants: regs.map((r) => ({ nickname: r.nickname, account_name: r.account_name, domicile: r.domicile, club: r.club, status: r.dropped ? 'gugur/diganti' : r.is_reserve ? 'cadangan' : 'utama', fee_status: r.fee_status, fee_method: r.fee_method, pair: pairName[r.pair_id] || null })),
  });
}
