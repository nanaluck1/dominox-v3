import test from 'node:test';
import assert from 'node:assert/strict';
import { computeStandings, computeQualification } from '../src/lib/standings.js';
import { makeEnv, client } from './helpers.mjs';

const P = (ids) => ids.map((id) => ({ id, name: id }));
const M = (a, b, sa, sb, extra = {}) => ({ pair_a: a, pair_b: b, score_a: sa, score_b: sb, winner: sa > sb ? 'a' : sb > sa ? 'b' : 'draw', status: 'finished', ...extra });

test('klasemen: poin, selisih, skor masuk, head-to-head', () => {
  // A,B,C sama-sama 1 menang; selisih & skor masuk sama → head-to-head (mini-klasemen) memutuskan
  const ms = [M('A', 'B', 7, 5), M('B', 'C', 7, 5), M('C', 'A', 7, 5), M('A', 'D', 0, 7), M('B', 'D', 0, 7), M('C', 'D', 0, 7)];
  const s = computeStandings(P(['A', 'B', 'C', 'D']), ms);
  assert.equal(s[0].id, 'D'); assert.equal(s[0].pts, 9);
  assert.deepEqual(s.map((r) => r.pts), [9, 3, 3, 3]);
  // A, B, C sama persis termasuk H2H (melingkar) → urut jumlah menang lalu nama
  assert.deepEqual(s.slice(1).map((r) => r.id), ['A', 'B', 'C']);
  // H2H memutuskan: E dan F sama poin/selisih/skor masuk, tapi E menang atas F
  const s2 = computeStandings(P(['F', 'E', 'G']), [M('E', 'F', 7, 6), M('F', 'G', 7, 6), M('G', 'E', 7, 6)].concat([]));
  assert.equal(s2.length, 3);
  const s3 = computeStandings(P(['F', 'E', 'X', 'Y']), [M('E', 'F', 7, 3), M('F', 'X', 7, 3), M('E', 'Y', 3, 7), M('X', 'Y', 7, 3)]);
  const e = s3.find((r) => r.id === 'E'); const f = s3.find((r) => r.id === 'F');
  assert.equal(e.pts, f.pts); assert.equal(e.diff, f.diff); assert.equal(e.scored, f.scored);
  assert.ok(e.rank < f.rank, 'E di atas F karena menang head-to-head');
});

test('WO ganda & format 2 set', () => {
  const s = computeStandings(P(['A', 'B', 'C']), [
    { pair_a: 'A', pair_b: 'B', status: 'double_wo', winner: null },
    { pair_a: 'A', pair_b: 'C', score_a: 10, score_b: 12, winner: 'draw', status: 'finished' }, // 2 set 1–1
  ]);
  const a = s.find((r) => r.id === 'A'); const b = s.find((r) => r.id === 'B');
  assert.equal(a.played, 2); assert.equal(a.lost, 1); assert.equal(a.drawn, 1); assert.equal(a.pts, 1);
  assert.equal(b.played, 1); assert.equal(b.pts, 0); assert.equal(b.lost, 1);
});

test('peringkat 3 terbaik pakai rata-rata poin per laga (grup beda ukuran)', () => {
  const g1 = { name: 'Grup 1', standings: [{ id: 'a', rank: 1 }, { id: 'b', rank: 2 }, { id: 'c', rank: 3, played: 3, pts: 3, diff: 0, scored: 15 }] };
  const g2 = { name: 'Grup 2', standings: [{ id: 'd', rank: 1 }, { id: 'e', rank: 2 }, { id: 'f', rank: 3, played: 2, pts: 3, diff: -1, scored: 10 }] };
  const g3 = { name: 'Grup 3', standings: [{ id: 'g', rank: 1 }, { id: 'h', rank: 2 }, { id: 'i', rank: 3, played: 3, pts: 4, diff: 2, scored: 16 }] };
  const q = computeQualification([g1, g2, g3], { perGroup: 2, koSize: 8 });
  assert.equal(q.direct_count, 6); assert.equal(q.best_needed, 2);
  // f: 3 poin dari 2 laga = 1,5 per laga > i: 4/3 = 1,33 > c: 1,0
  assert.deepEqual(q.qualified.filter((x) => x.how === 'best').map((x) => x.id), ['f', 'i']);
  assert.equal(computeQualification([g1, g2], { perGroup: 2 }).qualified.length, 4, 'tanpa ukuran bagan: hanya lolos langsung');
});

async function setup(mode = 'single', extra = {}) {
  const env = await makeEnv();
  const admin = client(env); await admin.login('admin@x.com');
  const op = client(env); await op.login('op@x.com');
  let r = await admin('/api/admin/tournaments', { method: 'POST', body: { name: 'S', group_mode: mode, ko_size: 4, per_group: 2, ...extra } });
  const tid = r.data.tournament.id;
  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'registration' } });
  const pub = client(env);
  for (let i = 0; i < 12; i++) await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'P' + i, account_name: 'a' + i, domicile: 'x' } });
  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'ongoing' } });
  await admin(`/api/admin/tournaments/${tid}/drawing/pair`, { method: 'POST', body: {} });
  await admin(`/api/admin/tournaments/${tid}/drawing/groups`, { method: 'POST', body: { count: 2 } });
  await admin(`/api/admin/tournaments/${tid}/drawing/lock`, { method: 'POST', body: {} });
  return { env, admin, op, pub, tid };
}

test('input skor, WO, WO ganda, batalkan, klasemen publik & lolos', async () => {
  const { admin, op, pub, tid } = await setup('single');
  let r = await op(`/api/admin/tournaments/${tid}/matches`);
  assert.equal(r.data.total, 6, '2 grup × 3 pasangan = 6 laga');
  const ms = r.data.groups.flatMap((g) => g.matches);
  r = await op(`/api/admin/matches/${ms[0].id}/result`, { method: 'POST', body: { type: 'score', score_a: 7, score_b: 7 } });
  assert.equal(r.status, 400, 'tidak boleh seri di 1 set');
  r = await op(`/api/admin/matches/${ms[0].id}/result`, { method: 'POST', body: { type: 'score', score_a: 7, score_b: 4 } });
  assert.equal(r.status, 200, 'operator boleh input skor');
  r = await op(`/api/admin/matches/${ms[0].id}/result`, { method: 'POST', body: { type: 'score', score_a: 7, score_b: 1 } });
  assert.equal(r.status, 409, 'tidak bisa ditimpa');
  r = await op(`/api/admin/matches/${ms[0].id}/clear`, { method: 'POST', body: {} }); assert.equal(r.status, 403, 'operator tidak boleh membatalkan hasil');
  r = await admin(`/api/admin/matches/${ms[0].id}/clear`, { method: 'POST', body: {} }); assert.equal(r.status, 200);
  await op(`/api/admin/matches/${ms[0].id}/result`, { method: 'POST', body: { type: 'score', score_a: 3, score_b: 7 } });
  r = await op(`/api/admin/matches/${ms[1].id}/result`, { method: 'POST', body: { type: 'wo', winner: 'a' } });
  assert.equal(r.status, 200);
  await op(`/api/admin/matches/${ms[2].id}/result`, { method: 'POST', body: { type: 'double_wo' } });
  r = await pub(`/api/public/tournaments/${tid}/groups`);
  const all = r.data.groups.flatMap((g) => g.matches);
  const wo = all.find((x) => x.status === 'walkover');
  assert.equal(wo.score_a, 7); assert.equal(wo.score_b, 0); assert.match(wo.note, /^WO — .+ tidak bermain$/);
  assert.equal(all.find((x) => x.status === 'double_wo').note, 'WO ganda — kedua pasangan tidak bermain');
  assert.equal(r.data.complete, false); assert.equal(r.data.qualification, null, 'lolos belum diumumkan sebelum fase grup selesai');
  for (const x of ms.slice(3)) await op(`/api/admin/matches/${x.id}/result`, { method: 'POST', body: { type: 'score', score_a: 7, score_b: 5 } });
  r = await pub(`/api/public/tournaments/${tid}/groups`);
  assert.equal(r.data.complete, true); assert.equal(r.data.qualification.qualified.length, 4);
  assert.ok(r.data.groups[0].standings[0].accounts.length === 2, 'akun HGI di klasemen publik');
  r = await admin(`/api/admin/tournaments/${tid}/drawing/reset`, { method: 'POST', body: { stage: 'groups' } });
  assert.equal(r.status, 409, 'drawing terkunci setelah ada hasil');
});

test('format 2 set & WO ganda otomatis lewat batas waktu', async () => {
  const { env, admin, op, pub, tid } = await setup('two_sets', { auto_double_wo: true, group_deadline: '2030-01-01T20:00' });
  let r = await op(`/api/admin/tournaments/${tid}/matches`);
  const ms = r.data.groups.flatMap((g) => g.matches);
  r = await op(`/api/admin/matches/${ms[0].id}/result`, { method: 'POST', body: { type: 'score', sets: [[7, 5], [4, 7]] } });
  assert.equal(r.status, 200);
  r = await op(`/api/admin/matches/${ms[1].id}/result`, { method: 'POST', body: { type: 'score', sets: [[7, 7], [7, 3]] } });
  assert.equal(r.status, 400, 'skor set tidak boleh sama');
  r = await op(`/api/admin/matches/${ms[1].id}/result`, { method: 'POST', body: { type: 'wo', winner: 'b' } });
  r = await pub(`/api/public/tournaments/${tid}/groups`);
  const m0 = r.data.groups.flatMap((g) => g.matches).find((x) => x.sets && x.winner === 'draw');
  assert.deepEqual(m0.sets, [[7, 5], [4, 7]]); assert.equal(m0.score_a, 11); assert.equal(m0.score_b, 12);
  const st = r.data.groups.flatMap((g) => g.standings).filter((x) => x.drawn === 1);
  assert.equal(st.length, 2); assert.ok(st.every((x) => x.pts === 1), 'seri 1–1 = 1 poin');
  // lewati batas waktu
  await env.DB.prepare("UPDATE matches SET deadline = '2020-01-01T00:00:00.000Z' WHERE tournament_id = ?").bind(tid).run();
  r = await pub(`/api/public/tournaments/${tid}/groups`);
  const dwo = r.data.groups.flatMap((g) => g.matches).filter((x) => x.status === 'double_wo');
  assert.equal(dwo.length, 4, 'laga tanpa hasil jadi WO ganda'); assert.match(dwo[0].note, /batas waktu/);
  assert.equal(r.data.complete, true);
  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'completed' } });
  r = await admin(`/api/admin/matches/${ms[0].id}/clear`, { method: 'POST', body: {} });
  assert.equal(r.status, 409, 'turnamen selesai: hasil terkunci');
});
