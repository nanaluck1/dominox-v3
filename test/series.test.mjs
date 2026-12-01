import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, client } from './helpers.mjs';

const play = (admin, id, a, b) => admin(`/api/admin/matches/${id}/result`, { method: 'POST', body: { type: 'score', score_a: a, score_b: b } });

async function runTournament(env, admin, sid, no, accounts, { beforePlay } = {}) {
  let r = await admin('/api/admin/tournaments', { method: 'POST', body: { name: 'Seri ' + no, series_id: sid, series_no: no, per_group: 2, ko_size: 4 } });
  const tid = r.data.tournament.id;
  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'registration' } });
  const pub = client(env); pub.ip = 10 + no;
  for (const [i, a] of accounts.entries()) await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'N' + a, account_name: a, domicile: 'x' + i } });
  await admin(`/api/admin/tournaments/${tid}/donations`, { method: 'POST', body: { donor_name: 'D', amount: 930000, method: 'Cash' } });
  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'ongoing' } });
  await admin(`/api/admin/tournaments/${tid}/drawing/pair`, { method: 'POST', body: {} });
  await admin(`/api/admin/tournaments/${tid}/drawing/groups`, { method: 'POST', body: { count: 2 } });
  await admin(`/api/admin/tournaments/${tid}/drawing/lock`, { method: 'POST', body: {} });
  if (beforePlay) await beforePlay(tid);
  r = await admin(`/api/admin/tournaments/${tid}/matches`);
  for (const m of r.data.groups.flatMap((g) => g.matches)) await play(admin, m.id, 7, 3);
  for (let k = 0; k < 3; k++) {
    const ko = (await admin(`/api/admin/tournaments/${tid}/knockout`)).data;
    for (const m of [...ko.rounds.flatMap((x) => x.matches), ko.third].filter((m) => m && m.status === 'ready')) await play(admin, m.id, 7, 5);
  }
  r = await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'completed' } });
  assert.equal(r.status, 200);
  return tid;
}

test('Juara Umum: poin otomatis, pengganti, gabung akun, revisi, dana', async () => {
  const env = await makeEnv();
  const admin = client(env); await admin.login('admin@x.com');
  let r = await admin('/api/admin/series', { method: 'POST', body: { name: 'X-Series', season_name: 'Musim 2', is_public: true, cfg: { min: 2, split: [50, 30, 20] }, sponsors: [{ name: 'Toko A', amount: 10000 }] } });
  assert.equal(r.status, 201); const sid = r.data.series.id;
  assert.equal(r.data.series.cfg.min, 2);
  const acc = Array.from({ length: 12 }, (_, i) => 'a' + i);
  await runTournament(env, admin, sid, 1, acc);
  let sub;
  await runTournament(env, admin, sid, 2, ['a0new', ...acc.slice(1)], {
    beforePlay: async (tid) => {
      const d = (await admin(`/api/admin/tournaments/${tid}/drawing`)).data;
      const pair = d.pairs.find((p) => !p.players.some((x) => x.account_name === 'a0new'));
      sub = pair.players[0].account_name;
      r = await admin(`/api/admin/tournaments/${tid}/drawing/substitute`, { method: 'POST', body: { pair_id: pair.id, slot: 1, nickname: 'Zed', account_name: 'zz', reason: 'sakit' } });
      assert.equal(r.status, 200, JSON.stringify(r.data));
      assert.equal(r.data.subs.length, 1);
    },
  });
  r = await admin(`/api/admin/series/${sid}/standings`);
  let s = r.data;
  assert.equal(s.done, 2);
  assert.equal(s.list.length, 14, '12 akun + a0new + pengganti');
  const total = s.list.reduce((x, p) => x + p.pts, 0);
  assert.equal(total, 56 + 57, 'J1–J4 + ikut; pemain yang diganti tetap dapat poin ikut');
  const replaced = s.list.find((p) => p.accounts.includes(sub));
  assert.equal(replaced.history.find((h) => h.name === 'Seri 2').place, 'play');
  const zz = s.list.find((p) => p.accounts.includes('zz'));
  assert.equal(zz.eligible, false, 'baru ikut 1 seri, belum memenuhi minimal');
  assert.equal(s.fund, 46500 * 2 + 10000, 'Tabungan Juara Umum 5% tiap seri + sponsor');
  assert.equal(s.champions.length, 3);
  assert.equal(s.champions[0].amount, Math.floor(103000 * 0.5 / 1000) * 1000);
  for (let i = 1; i < s.list.length; i++) assert.ok(s.list[i - 1].pts >= s.list[i].pts, 'urut poin');

  // Gabung akun lama & baru
  r = await admin(`/api/admin/series/${sid}/merge`, { method: 'POST', body: { accounts: ['a0', 'a0new'], name: 'Nol' } });
  assert.equal(r.status, 200);
  s = (await admin(`/api/admin/series/${sid}/standings`)).data;
  assert.equal(s.list.length, 13);
  const nol = s.list.find((p) => p.name === 'Nol');
  assert.equal(nol.events, 2); assert.equal(nol.eligible, true);

  // Revisi manual & impor poin musim lama
  const before = s.list.find((p) => p.accounts.includes('a3')).pts;
  r = await admin(`/api/admin/series/${sid}/adjust`, { method: 'POST', body: { account: 'a3', points: 5, note: 'koreksi hasil seri 1' } });
  assert.equal(r.status, 201);
  r = await admin(`/api/admin/series/${sid}/import`, { method: 'POST', body: { text: 'a3;2;Musim 1\nrusak\nbaru;4' } });
  assert.equal(r.data.added, 2); assert.equal(r.data.errors.length, 1);
  s = (await admin(`/api/admin/series/${sid}/standings`)).data;
  const a3 = s.list.find((p) => p.accounts.includes('a3'));
  assert.equal(a3.pts, before + 7); assert.equal(a3.adjust_notes.length, 2);
  assert.ok(s.list.find((p) => p.name === 'baru' && p.pts === 4), 'pemain dari impor ikut tampil');
  r = await admin(`/api/admin/series/${sid}/adjust/${a3.adjust_notes[0].id}`, { method: 'DELETE' });
  assert.equal(r.status, 200);

  // Operator tidak boleh mengubah; publik bisa melihat
  const op = client(env); await op.login('op@x.com');
  assert.equal((await op(`/api/admin/series/${sid}/standings`)).status, 200);
  assert.equal((await op(`/api/admin/series/${sid}/adjust`, { method: 'POST', body: { account: 'a1', points: 1, note: 'x' } })).status, 403);
  const pub = client(env);
  r = await pub(`/api/public/series/${sid}`);
  assert.equal(r.status, 200); assert.ok(r.data.explain.some((l) => /minimal ikut 2 seri/.test(l)));
  assert.equal(r.data.list[0].adjust_notes, undefined);
  // Batas WO
  await admin(`/api/admin/series/${sid}`, { method: 'PUT', body: { name: 'X-Series', is_public: false, cfg: { wo_limit: 1 } } });
  assert.equal((await pub(`/api/public/series/${sid}`)).status, 404, 'seri tidak publik');
});

test('riwayat seri dari aplikasi lama dihitung seperti seri biasa', async () => {
  const env = await makeEnv();
  const admin = client(env); await admin.login('admin@x.com');
  const sid = (await admin('/api/admin/series', { method: 'POST', body: { name: 'X', is_public: true, cfg: { min: 2, best: 8 } } })).data.series.id;
  let r = await admin(`/api/admin/series/${sid}/history`, { method: 'POST', body: { name: 'Xseries #1', series_no: 1, fund: 46500, source: 'aplikasi lama',
    text: 'eccik88; Eccik; J1\nprilly88; Prilly; Juara 1\nivan88; Ivan; 8 besar\nrusak\nnana88; Nana; ikut\neccik88; X; J2' } });
  assert.equal(r.status, 201); assert.equal(r.data.added, 4); assert.equal(r.data.errors.length, 2);
  let s = (await admin(`/api/admin/series/${sid}/standings`)).data;
  assert.equal(s.done, 1); assert.equal(s.fund, 46500);
  const e = s.list.find((p) => p.accounts.includes('eccik88'));
  assert.equal(e.pts, 10); assert.equal(e.events, 1); assert.equal(e.counts.j1, 1); assert.equal(e.eligible, false, 'baru 1 seri (min 2)');
  assert.equal(s.list[0].pts, 10); assert.equal(s.list.find((p) => p.name === 'Ivan').pts, 3);
  // seri kedua (main di v3 atau impor lagi) → poin menyambung & syarat minimal terpenuhi
  await admin(`/api/admin/series/${sid}/history`, { method: 'POST', body: { name: 'Xseries #2', series_no: 2, rows: [{ account_name: 'ECCIK88', nickname: 'Eccik', place: 'j3' }] } });
  s = (await admin(`/api/admin/series/${sid}/standings`)).data;
  const e2 = s.list.find((p) => p.accounts.some((a) => a.toLowerCase() === 'eccik88'));
  assert.equal(e2.pts, 15); assert.equal(e2.events, 2); assert.equal(e2.eligible, true);
  r = await admin(`/api/admin/series/${sid}/history/${s.events[1].id}`, { method: 'DELETE' });
  assert.equal(r.status, 200);
  s = (await admin(`/api/admin/series/${sid}/standings`)).data; assert.equal(s.done, 1);
});
