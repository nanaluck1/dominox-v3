import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, client } from './helpers.mjs';

test('kelola akun: buat, aktivasi, ubah peran, nonaktif, reset, hapus', async () => {
  const env = await makeEnv();
  const sa = client(env); await sa.login('admin@x.com'); // super_admin
  const op = client(env); await op.login('op@x.com');
  assert.equal((await op('/api/admin/users')).status, 403, 'operator tidak boleh');

  let r = await sa('/api/admin/users', { method: 'POST', body: { email: 'Budi@Mail.com', name: 'Budi', role: 'admin' } });
  assert.equal(r.status, 201); assert.match(r.data.code, /^DX-[A-Z2-9]{4}-[A-Z2-9]{4}$/); assert.equal(r.data.user.pending, true);
  const budiId = r.data.user.id; const code = r.data.code;
  assert.equal((await sa('/api/admin/users', { method: 'POST', body: { email: 'budi@mail.com', name: 'X' } })).status, 409, 'email ganda');

  const budi = client(env);
  r = await budi('/api/auth/setup', { method: 'POST', body: { email: 'budi@mail.com', code, password: 'Rahasia123' } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  r = await budi('/api/admin/users'); assert.equal(r.status, 200, 'admin boleh kelola akun');
  // admin biasa tidak bisa membuat / mengubah super admin
  assert.equal((await budi('/api/admin/users', { method: 'POST', body: { email: 's@x.com', name: 'S', role: 'super_admin' } })).status, 403);
  assert.equal((await budi('/api/admin/users/a1', { method: 'PUT', body: { name: 'a1', role: 'operator' } })).status, 403);
  // tidak bisa ubah peran sendiri; super admin terakhir terlindungi
  assert.equal((await budi(`/api/admin/users/${budiId}`, { method: 'PUT', body: { name: 'Budi', role: 'operator' } })).status, 400);
  assert.equal((await sa('/api/admin/users/a1', { method: 'PUT', body: { name: 'a1', role: 'admin' } })).status, 400);

  // nonaktifkan operator → sesinya langsung putus
  r = await budi('/api/admin/users/o1', { method: 'PUT', body: { name: 'Operator', role: 'operator', active: false } });
  assert.equal(r.status, 200); assert.equal(r.data.user.active, false);
  assert.equal((await op('/api/admin/tournaments')).status, 401);
  // reset → kode baru, login lama tidak bisa
  await budi('/api/admin/users/o1', { method: 'PUT', body: { name: 'Operator', role: 'operator', active: true } });
  r = await budi('/api/admin/users/o1/reset', { method: 'POST', body: {} });
  assert.match(r.data.code, /^DX-/);
  assert.notEqual((await client(env).login('op@x.com')).status, 200);
  const op2 = client(env);
  assert.equal((await op2('/api/auth/setup', { method: 'POST', body: { email: 'op@x.com', code: r.data.code, password: 'Baru12345' } })).status, 200);
  // hapus: akun yang belum bekerja boleh, yang sudah bekerja tidak
  r = await sa('/api/admin/users', { method: 'POST', body: { email: 'c@x.com', name: 'C' } });
  assert.equal((await sa(`/api/admin/users/${r.data.user.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await sa(`/api/admin/users/${budiId}`, { method: 'DELETE' })).status, 409);
  r = await sa('/api/admin/users');
  assert.equal(r.data.users[0].role, 'super_admin'); assert.ok(r.data.users.every((u) => u.pass_hash === undefined));
});

test('laporan turnamen', async () => {
  const env = await makeEnv();
  const admin = client(env); await admin.login('admin@x.com');
  const tid = (await admin('/api/admin/tournaments', { method: 'POST', body: { name: 'Lap', per_group: 2, ko_size: 4 } })).data.tournament.id;
  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'registration' } });
  const pub = client(env);
  for (let i = 0; i < 12; i++) await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'P' + i, account_name: 'a' + i, domicile: 'x' } });
  await admin(`/api/admin/tournaments/${tid}/donations`, { method: 'POST', body: { donor_name: 'Elwindra', amount: 930000, method: 'Cash' } });
  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'ongoing' } });
  for (const a of ['pair', 'groups', 'lock']) await admin(`/api/admin/tournaments/${tid}/drawing/${a}`, { method: 'POST', body: { count: 2 } });
  let r = await admin(`/api/admin/tournaments/${tid}/matches`);
  const gm = r.data.groups.flatMap((g) => g.matches);
  await admin(`/api/admin/matches/${gm[0].id}/result`, { method: 'POST', body: { type: 'wo', winner: 'a' } });
  await admin(`/api/admin/matches/${gm[1].id}/result`, { method: 'POST', body: { type: 'score', score_a: 7, score_b: 2 } });
  await admin(`/api/admin/matches/${gm[1].id}/clear`, { method: 'POST', body: {} });
  const op = client(env); await op.login('op@x.com');
  r = await op(`/api/admin/tournaments/${tid}/report`);
  assert.equal(r.status, 200);
  const d = r.data;
  assert.equal(d.stats.registrants, 12); assert.equal(d.stats.pairs, 6); assert.equal(d.stats.groups, 2); assert.equal(d.stats.wo, 1);
  assert.equal(d.donations.total, 930000); assert.equal(d.prize.items[0].amount, 334000);
  assert.equal(d.groups.list.length, 2); assert.equal(d.corrections.length, 1); assert.equal(d.corrections[0].old, '7–2');
  assert.equal(d.registrants.length, 12); assert.equal(d.knockout, null);
  assert.equal((await pub(`/api/admin/tournaments/${tid}/report`)).status, 401);
});
