import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, client } from './helpers.mjs';
import { roundRobin } from '../src/routes/drawing.js';

test('jadwal setengah kompetisi: semua bertemu tepat sekali', () => {
  for (let n = 2; n <= 9; n++) {
    const ids = Array.from({ length: n }, (_, i) => 'p' + i);
    const ms = roundRobin(ids);
    assert.equal(ms.length, n * (n - 1) / 2, `jumlah laga n=${n}`);
    const seen = new Set();
    for (const x of ms) {
      assert.notEqual(x.a, x.b);
      const k = [x.a, x.b].sort().join('-'); assert.ok(!seen.has(k), 'tidak ada laga ganda'); seen.add(k);
    }
    // tidak ada tim yang main 2x di putaran yang sama
    const byRound = {};
    for (const x of ms) { byRound[x.round] = byRound[x.round] || new Set(); assert.ok(!byRound[x.round].has(x.a) && !byRound[x.round].has(x.b)); byRound[x.round].add(x.a).add(x.b); }
  }
});

test('drawing: acak pasangan, tukar, grup, kunci, reset', async () => {
  const env = await makeEnv();
  const admin = client(env); await admin.login('admin@x.com');
  let r = await admin('/api/admin/tournaments', { method: 'POST', body: { name: 'Seri G', fee_on: true, fee_amount: 10000, group_deadline: '2026-12-14T23:59' } });
  const tid = r.data.tournament.id;
  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'registration' } });
  const pub = client(env); const own = [];
  for (let i = 0; i < 12; i++) {
    r = await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'P' + i, account_name: 'acc' + i, domicile: 'Depok' } });
    own.push(r.data.registrant);
    if (i < 11) await admin(`/api/admin/registrants/${r.data.registrant.id}`, { method: 'POST', body: { action: 'cash' } });
  }
  r = await admin(`/api/admin/tournaments/${tid}/drawing`);
  assert.equal(r.data.eligible_count, 11); assert.equal(r.data.unpaid.length, 1, 'yang belum lunas tidak ikut');

  r = await admin(`/api/admin/tournaments/${tid}/drawing/groups`, { method: 'POST', body: { count: 2 } });
  assert.equal(r.status, 409, 'harus acak pasangan dulu');
  r = await admin(`/api/admin/tournaments/${tid}/drawing/pair`, { method: 'POST', body: {} });
  assert.equal(r.data.pairs.length, 5); assert.equal(r.data.unpaired.length, 1, '11 pemain → 1 belum berpasangan');
  const all = r.data.pairs.flatMap((p) => p.players.map((x) => x.id));
  assert.equal(new Set(all).size, 10, 'tidak ada pemain dobel');

  const [p0, p1] = r.data.pairs;
  r = await admin(`/api/admin/tournaments/${tid}/drawing/swap-players`, { method: 'POST', body: { reg_a: p0.players[0].id, reg_b: p1.players[1].id } });
  const np0 = r.data.pairs.find((p) => p.id === p0.id);
  assert.ok(np0.players.some((x) => x.id === p1.players[1].id)); assert.equal(np0.name.includes(p1.players[1].nickname), true, 'nama pasangan ikut berubah');

  r = await admin(`/api/admin/tournaments/${tid}/drawing/groups`, { method: 'POST', body: { count: 3 } });
  assert.equal(r.status, 400, '5 pasangan tidak cukup untuk 3 grup');
  r = await admin(`/api/admin/tournaments/${tid}/drawing/groups`, { method: 'POST', body: { count: 2 } });
  const sizes = r.data.groups.map((g) => r.data.pairs.filter((p) => p.group_id === g.id).length).sort();
  assert.deepEqual(sizes, [2, 3], 'jumlah tim per grup boleh tidak sama');
  const g1 = r.data.groups[0]; const g2 = r.data.groups[1];
  const inG2 = r.data.pairs.find((p) => p.group_id === g2.id);
  r = await admin(`/api/admin/tournaments/${tid}/drawing/move-pair`, { method: 'POST', body: { pair_id: inG2.id, group_id: g1.id } });
  assert.equal(r.data.pairs.find((p) => p.id === inG2.id).group_id, g1.id);
  r = await admin(`/api/admin/tournaments/${tid}/drawing/move-pair`, { method: 'POST', body: { pair_id: inG2.id, group_id: g2.id } });

  let pubG = await pub(`/api/public/tournaments/${tid}/groups`); assert.equal(pubG.data.ready, false, 'grup belum tampil sebelum dikunci');
  r = await admin(`/api/admin/groups/${g1.id}`, { method: 'PUT', body: { wa_link: 'https://contoh.com/x' } }); assert.equal(r.status, 400);
  r = await admin(`/api/admin/groups/${g1.id}`, { method: 'PUT', body: { wa_link: 'https://chat.whatsapp.com/ABC123' } }); assert.equal(r.status, 200);

  r = await admin(`/api/admin/tournaments/${tid}/drawing/lock`, { method: 'POST', body: {} });
  assert.equal(r.data.draw_status, 'locked'); assert.equal(r.data.match_count, 3 + 1, 'grup 3 tim = 3 laga, grup 2 tim = 1 laga');
  r = await admin(`/api/admin/tournaments/${tid}/drawing/pair`, { method: 'POST', body: {} }); assert.equal(r.status, 409, 'terkunci');

  pubG = await pub(`/api/public/tournaments/${tid}/groups`);
  assert.equal(pubG.data.groups.length, 2); assert.ok(pubG.data.groups[0].pairs[0].accounts.length === 2, 'akun HGI ikut tampil');
  assert.equal(JSON.stringify(pubG.data).includes('chat.whatsapp.com'), false, 'link WA tidak tampil di publik');
  assert.equal(pubG.data.groups[0].matches[0].deadline, '2026-12-14T16:59:00.000Z');

  const g1pairIds = pubG.data.groups[0].pairs.map((p) => p.id);
  const ownPaired = [];
  for (const o of own) { const x = await pub(`/api/public/registrants/${o.id}?account=${o.account_name}`); if (x.data.registrant.pair) ownPaired.push(x.data.registrant); }
  assert.equal(ownPaired.length, 10);
  const someG1 = ownPaired.find((x) => x.pair.group_name === 'Grup 1');
  assert.equal(someG1.pair.group_wa_link, 'https://chat.whatsapp.com/ABC123', 'peserta grup 1 melihat link WA grupnya');
  assert.ok(someG1.pair.partner.nickname, 'peserta tahu pasangannya');
  assert.ok(g1pairIds.length >= 2);

  r = await admin(`/api/admin/tournaments/${tid}/drawing/reset`, { method: 'POST', body: { stage: 'groups' } });
  assert.equal(r.data.draw_status, 'grouped'); assert.equal(r.data.match_count, 0);
  await admin(`/api/admin/tournaments/${tid}/drawing/lock`, { method: 'POST', body: {} });
  await env.DB.prepare("UPDATE matches SET status = 'finished' WHERE tournament_id = ? AND rowid = (SELECT MIN(rowid) FROM matches WHERE tournament_id = ?)").bind(tid, tid).run();
  r = await admin(`/api/admin/tournaments/${tid}/drawing/reset`, { method: 'POST', body: { stage: 'all' } });
  assert.equal(r.status, 409, 'sudah ada hasil → tidak bisa reset');
  const pairedId = ownPaired[0].id;
  r = await admin(`/api/admin/registrants/${pairedId}`, { method: 'DELETE' });
  assert.equal(r.status, 409, 'pemain berpasangan tidak bisa dihapus');
});
