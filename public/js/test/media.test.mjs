import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, client } from './helpers.mjs';

const png = () => { const f = new FormData(); f.set('photo', new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4])], 'x.png')); return f; };

test('logo, flyer & pengaturan piagam', async () => {
  const env = await makeEnv();
  const admin = client(env); await admin.login('admin@x.com');
  const tid = (await admin('/api/admin/tournaments', { method: 'POST', body: { name: 'Xseries #3' } })).data.tournament.id;
  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'registration' } });

  let r = await admin(`/api/admin/tournaments/${tid}/flyer`, { method: 'POST', form: png() });
  assert.equal(r.status, 200); assert.match(r.data.url, /^\/files\/pub\/flyer\//);
  const first = r.data.url.slice(7);
  r = await admin(`/api/admin/tournaments/${tid}/flyer`, { method: 'POST', form: png() });
  assert.ok(!env.FILES._map.has(first), 'flyer lama dihapus dari penyimpanan');
  r = await admin(`/api/admin/tournaments/${tid}/logo`, { method: 'POST', form: png() });
  assert.equal(r.status, 200);
  const pub = client(env);
  r = await pub(`/api/public/tournaments/${tid}/registrants`);
  assert.match(r.data.tournament.flyer_url, /flyer/); assert.match(r.data.tournament.logo_url, /logo/);
  r = await pub(r.data.tournament.flyer_url); assert.equal(r.status, 200); assert.ok(r.image);
  r = await admin(`/api/admin/tournaments/${tid}/flyer`, { method: 'DELETE' });
  assert.equal(r.data.url, null);

  // Piagam
  r = await admin(`/api/admin/tournaments/${tid}/cert`);
  assert.equal(r.data.cert.title, 'SERTIFIKAT PENGHARGAAN'); assert.equal(r.data.cert.max_place, 3);
  r = await admin(`/api/admin/tournaments/${tid}/cert`, { method: 'PUT', body: { title: 'PIAGAM JUARA', place: 'Depok, 1 Desember 2026', mode: 'pair', max_place: 4, s1_name: 'Nana', s2_name: 'Pak Ketua' } });
  assert.equal(r.status, 200); assert.equal(r.data.cert.mode, 'pair');
  r = await admin(`/api/admin/tournaments/${tid}/cert/sig/1`, { method: 'POST', form: png() });
  assert.equal(r.status, 200);
  r = await admin(`/api/admin/tournaments/${tid}/cert`);
  assert.equal(r.data.cert.s1_sig, true, 'kunci file tanda tangan tidak dibocorkan'); assert.equal(r.data.cert.s2_sig, false);
  r = await admin(`/api/admin/tournaments/${tid}/cert/sig/1`);
  assert.equal(r.status, 200); assert.ok(r.image);
  // tanda tangan tidak bisa diambil publik
  const key = [...env.FILES._map.keys()].find((k) => k.startsWith('cert/'));
  assert.equal((await pub('/files/' + key)).status, 404);
  assert.equal((await pub(`/api/admin/tournaments/${tid}/cert/sig/1`)).status, 401);
  // operator hanya boleh melihat
  const op = client(env); await op.login('op@x.com');
  assert.equal((await op(`/api/admin/tournaments/${tid}/cert`)).status, 200);
  assert.equal((await op(`/api/admin/tournaments/${tid}/cert`, { method: 'PUT', body: {} })).status, 403);
  assert.equal((await op(`/api/admin/tournaments/${tid}/flyer`, { method: 'POST', form: png() })).status, 403);
});
