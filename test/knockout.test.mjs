import test from 'node:test';
import assert from 'node:assert/strict';
import { seedOrder, firstRound, roundName } from '../src/lib/knockout.js';
import { makeEnv, client } from './helpers.mjs';

test('posisi unggulan standar, bye & hindari satu grup', () => {
  assert.deepEqual(seedOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
  assert.deepEqual(seedOrder(4), [1, 4, 2, 3]);
  assert.equal(roundName(2), 'Final'); assert.equal(roundName(8), 'Perempat final'); assert.equal(roundName(16), '16 besar');
  // 6 tim → bagan 8, unggulan 1 & 2 dapat bye
  const e = ['A1', 'B1', 'C1', 'A2', 'B2', 'C2'].map((id) => ({ id, group: id[0] }));
  const r = firstRound(e);
  assert.equal(r.size, 8);
  const byes = r.matches.filter((m) => !m.a || !m.b).map((m) => (m.a || m.b).id).sort();
  assert.deepEqual(byes, ['A1', 'B1'], 'unggulan teratas dapat bye');
  for (const m of r.matches) if (m.a && m.b) assert.notEqual(m.a.group, m.b.group, 'tim satu grup tidak bertemu di babak 1');
  // 8 tim dari 4 grup: juara grup vs runner-up grup lain
  const e8 = ['A1', 'B1', 'C1', 'D1', 'A2', 'B2', 'C2', 'D2'].map((id) => ({ id, group: id[0] }));
  for (const m of firstRound(e8).matches) assert.notEqual(m.a.group, m.b.group);
});

async function play(admin, mid, a, b) { return admin(`/api/admin/matches/${mid}/result`, { method: 'POST', body: { type: 'score', score_a: a, score_b: b } }); }

async function groupTournament(players, groups, extra = {}) {
  const env = await makeEnv();
  const admin = client(env); await admin.login('admin@x.com');
  let r = await admin('/api/admin/tournaments', { method: 'POST', body: { name: 'KO', per_group: 2, ...extra } });
  const tid = r.data.tournament.id;
  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'registration' } });
  const pub = client(env);
  for (let i = 0; i < players; i++) await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'P' + i, account_name: 'a' + i, domicile: 'x' } });
  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'ongoing' } });
  await admin(`/api/admin/tournaments/${tid}/drawing/pair`, { method: 'POST', body: {} });
  await admin(`/api/admin/tournaments/${tid}/drawing/groups`, { method: 'POST', body: { count: groups } });
  await admin(`/api/admin/tournaments/${tid}/drawing/lock`, { method: 'POST', body: {} });
  return { env, admin, pub, tid };
}

test('alur penuh: grup selesai → bagan otomatis → juara & hadiah', async () => {
  const { admin, pub, tid } = await groupTournament(12, 2, { ko_size: 4 });
  await admin(`/api/admin/tournaments/${tid}/donation-settings`, { method: 'PUT', body: { open: true, show_amounts: true } });
  await admin(`/api/admin/tournaments/${tid}/donations`, { method: 'POST', body: { donor_name: 'Elwindra', amount: 930000, method: 'Cash' } });
  let r = await admin(`/api/admin/tournaments/${tid}/matches`);
  const gm = r.data.groups.flatMap((g) => g.matches);
  for (const x of gm.slice(0, -1)) await play(admin, x.id, 7, 3);
  r = await admin(`/api/admin/tournaments/${tid}/knockout`);
  assert.equal(r.data.exists, false); assert.match(r.data.reason, /belum selesai/);
  await play(admin, gm.at(-1).id, 7, 2);
  r = await admin(`/api/admin/tournaments/${tid}/knockout`);
  assert.equal(r.data.exists, true, 'bagan dibuat otomatis setelah laga grup terakhir');
  assert.equal(r.data.size, 4); assert.equal(r.data.rounds[0].name, 'Semifinal'); assert.ok(r.data.third);
  const gsr = await admin(`/api/admin/tournaments/${tid}/matches`);
  const groupOf = Object.fromEntries(gsr.data.groups.flatMap((g) => g.pairs.map((p) => [p.id, g.name])));
  for (const m of r.data.rounds[0].matches) assert.notEqual(groupOf[m.a.id], groupOf[m.b.id], 'semifinal bukan sesama grup');
  r = await admin(`/api/admin/matches/${gm[0].id}/clear`, { method: 'POST', body: {} });
  assert.equal(r.status, 409, 'hasil grup terkunci setelah bagan dibuat');

  const [s1, s2] = r = (await admin(`/api/admin/tournaments/${tid}/knockout`)).data.rounds[0].matches;
  r = await admin(`/api/admin/matches/${s1.id}/result`, { method: 'POST', body: { type: 'score', sets: [[7, 1], [7, 1]] } });
  assert.equal(r.status, 400, 'babak gugur 1 set');
  await play(admin, s1.id, 7, 5);
  let ko = (await admin(`/api/admin/tournaments/${tid}/knockout`)).data;
  assert.equal(ko.rounds[1].matches[0].a.id, s1.a.id, 'pemenang semifinal 1 maju ke final');
  assert.equal(ko.third.a.id, s1.b.id, 'kalah semifinal ke perebutan Juara 3');
  r = await admin(`/api/admin/matches/${s1.id}/clear`, { method: 'POST', body: {} }); assert.equal(r.status, 200, 'boleh batal sebelum final dimainkan');
  ko = (await admin(`/api/admin/tournaments/${tid}/knockout`)).data;
  assert.equal(ko.rounds[1].matches[0].a, null, 'tim ditarik kembali dari final');
  await play(admin, s1.id, 3, 7);
  await admin(`/api/admin/matches/${s2.id}/result`, { method: 'POST', body: { type: 'wo', winner: 'a' } });
  ko = (await admin(`/api/admin/tournaments/${tid}/knockout`)).data;
  assert.equal(ko.rounds[1].matches[0].status, 'ready');
  await play(admin, ko.rounds[1].matches[0].id, 7, 6);
  r = await admin(`/api/admin/matches/${s1.id}/clear`, { method: 'POST', body: {} }); assert.equal(r.status, 409, 'final sudah dimainkan');
  await play(admin, ko.third.id, 7, 4);
  const p = (await pub(`/api/public/tournaments/${tid}/knockout`)).data;
  assert.equal(p.complete, true);
  assert.deepEqual(p.podium.map((x) => x.place), [1, 2, 3, 4]);
  assert.equal(p.podium[0].pair.id, s1.b.id, 'juara 1 = pemenang final');
  assert.deepEqual(p.podium.map((x) => x.prize), [334000, 251000, 167000, 83000], 'hadiah sesuai donasi');
  const g = (await pub(`/api/public/tournaments/${tid}/groups`)).data;
  assert.equal(g.ko_started, true, 'publik tahu babak gugur berjalan (fase grup dilipat)'); assert.equal(g.ready, true, 'fase grup tetap tersedia di publik');
});

test('bye & WO ganda berantai', async () => {
  const { admin, tid, env } = await groupTournament(18, 3, { auto_double_wo: true });
  let r = await admin(`/api/admin/tournaments/${tid}/matches`);
  for (const x of r.data.groups.flatMap((g) => g.matches)) await play(admin, x.id, 7, 4);
  let ko = (await admin(`/api/admin/tournaments/${tid}/knockout`)).data;
  assert.equal(ko.size, 8, '6 tim lolos → bagan 8');
  const r1 = ko.rounds[0].matches;
  assert.equal(r1.filter((m) => m.status === 'walkover' && m.note.startsWith('Bye')).length, 2);
  const semis = ko.rounds[1].matches;
  const playable = r1.filter((m) => m.status === 'ready');
  // laga babak 1 → WO ganda: lawan di semifinal otomatis lolos
  await admin(`/api/admin/matches/${playable[0].id}/result`, { method: 'POST', body: { type: 'double_wo' } });
  await play(admin, playable[1].id, 7, 1);
  ko = (await admin(`/api/admin/tournaments/${tid}/knockout`)).data;
  const auto = ko.rounds[1].matches.find((m) => m.note && m.note.includes('lawan WO ganda'));
  assert.ok(auto, 'semifinal lolos otomatis karena lawannya WO ganda');
  assert.equal(auto.status, 'walkover');
  // batas waktu babak & WO ganda otomatis
  r = await admin(`/api/admin/tournaments/${tid}/ko-deadlines`, { method: 'PUT', body: { deadlines: { 2: '2020-01-01T20:00' } } });
  assert.equal(r.status, 200);
  ko = (await admin(`/api/admin/tournaments/${tid}/knockout`)).data;
  const other = ko.rounds[1].matches.find((m) => m !== auto && m.id !== auto.id);
  assert.equal(other.status, 'double_wo', 'semifinal tanpa hasil lewat batas → WO ganda');
  assert.equal(ko.rounds[2].matches[0].status, 'walkover', 'final: pemenang semifinal lain lolos otomatis');
  // Kedua semifinal tidak menghasilkan tim kalah (WO ganda & lolos otomatis) → perebutan Juara 3 ikut WO ganda
  assert.equal(ko.third.status, 'double_wo');
  assert.equal(ko.complete, true);
  assert.equal(ko.podium[0].pair.id, ko.rounds[2].matches[0].a ? ko.rounds[2].matches[0].a.id : ko.rounds[2].matches[0].b.id, 'juara 1 = yang lolos otomatis di final');
  r = await admin(`/api/admin/tournaments/${tid}/knockout`, { method: 'DELETE' });
  assert.equal(r.status, 409, 'bagan tidak bisa dihapus setelah ada hasil');
  void env; void semis;
});

test('format langsung babak gugur', async () => {
  const env = await makeEnv(); const admin = client(env); await admin.login('admin@x.com');
  let r = await admin('/api/admin/tournaments', { method: 'POST', body: { name: 'KO murni', format: 'knockout' } });
  const tid = r.data.tournament.id;
  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'registration' } });
  const pub = client(env);
  for (let i = 0; i < 10; i++) await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'K' + i, account_name: 'k' + i, domicile: 'x' } });
  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'ongoing' } });
  r = await admin(`/api/admin/tournaments/${tid}/knockout`); assert.equal(r.data.can_generate, false);
  await admin(`/api/admin/tournaments/${tid}/drawing/pair`, { method: 'POST', body: {} });
  r = await admin(`/api/admin/tournaments/${tid}/knockout`); assert.equal(r.data.can_generate, true); assert.equal(r.data.bracket_size, 8);
  r = await admin(`/api/admin/tournaments/${tid}/knockout`, { method: 'POST', body: {} }); assert.equal(r.status, 200);
  r = await admin(`/api/admin/tournaments/${tid}/knockout`, { method: 'POST', body: {} }); assert.equal(r.status, 409, 'tidak bisa dibuat dua kali');
  r = await admin(`/api/admin/tournaments/${tid}/knockout`, { method: 'DELETE' }); assert.equal(r.status, 200, 'hapus sebelum ada hasil (bye diabaikan)');
  r = await admin(`/api/admin/tournaments/${tid}/knockout`); assert.equal(r.data.exists, false);
});

test('juara 5–8 hanya saat mode hadiah besar', async () => {
  const { admin, pub, tid } = await groupTournament(18, 3, {});
  let r = await admin(`/api/admin/tournaments/${tid}/matches`);
  for (const x of r.data.groups.flatMap((g) => g.matches)) await play(admin, x.id, 7, 4);
  const finish = async () => {
    for (;;) {
      const ko = (await admin(`/api/admin/tournaments/${tid}/knockout`)).data;
      const m = [...ko.rounds.flatMap((x) => x.matches), ko.third].find((x) => x && x.status === 'ready');
      if (!m) return ko; await play(admin, m.id, 7, 3);
    }
  };
  await finish();
  let p = (await pub(`/api/public/tournaments/${tid}/knockout`)).data;
  assert.equal(p.podium.length, 4, 'hadiah sampai Juara 4 → podium 4');
  await admin(`/api/admin/tournaments/${tid}/donations`, { method: 'POST', body: { donor_name: 'X', amount: 2000000, method: 'Cash' } });
  await admin(`/api/admin/tournaments/${tid}/prize`, { method: 'PUT', body: { round: 1000, deductions: [], items: [{ label: 'Juara 1', pct: 100 }], big: { on: true, min: 1000000, items: [30, 20, 15, 10, 7.5, 7.5, 5, 5].map((pct, i) => ({ label: 'Juara ' + (i + 1), pct })) } } });
  p = (await pub(`/api/public/tournaments/${tid}/knockout`)).data;
  assert.equal(p.podium.length, 6, 'mode besar: tampil sampai Juara 6 (2 kalah perempat final, sisanya bye)');
  assert.equal(p.podium[4].prize, 150000);
});

test('undian panitia bila peringkat terbaik sama persis', async () => {
  const { admin, pub, tid } = await groupTournament(8, 2, { ko_size: 3, per_group: 1 });
  let g = (await admin(`/api/admin/tournaments/${tid}/matches`)).data;
  for (const m of g.groups.flatMap((x) => x.matches)) await play(admin, m.id, 7, 5);
  g = (await admin(`/api/admin/tournaments/${tid}/matches`)).data;
  assert.equal(g.qualification.lot_needed.slots, 1);
  let r = await admin(`/api/admin/tournaments/${tid}/knockout`);
  assert.equal(r.data.can_generate, false); assert.match(r.data.reason, /undian/);
  const ids = g.qualification.lot_needed.teams.map((x) => x.id);
  assert.equal((await admin(`/api/admin/tournaments/${tid}/qualify-lot`, { method: 'PUT', body: { winners: ids } })).status, 400, 'harus tepat 1');
  r = await admin(`/api/admin/tournaments/${tid}/qualify-lot`, { method: 'PUT', body: { winners: [ids[1]] } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const ko = (await pub(`/api/public/tournaments/${tid}/knockout`)).data;
  assert.equal(ko.exists, true, 'bagan dibuat otomatis setelah undian');
  const inKo = ko.rounds[0].matches.flatMap((m) => [m.a, m.b]).filter(Boolean).map((p) => p.id);
  assert.ok(inKo.includes(ids[1])); assert.ok(!inKo.includes(ids[0]));
});
