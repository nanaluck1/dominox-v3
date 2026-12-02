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

test('setting kamar HGI: bawaan, pilihan form, contoh gambar & salin dalam seri', async () => {
  const env = await makeEnv();
  const admin = client(env); await admin.login('admin@x.com');
  const sid = (await admin('/api/admin/series', { method: 'POST', body: { name: 'Xseries' } })).data.series.id;
  const t1 = (await admin('/api/admin/tournaments', { method: 'POST', body: { name: 'Xseries #3', series_id: sid } })).data.tournament;
  assert.deepEqual(t1.online.room, { kategori: 'ganda', peraturan: '7poin', counter: false, chat: false, auto: false, sandi: 'none', note: '' });
  assert.match(t1.online.room_rules, /Auto main: Larang/);
  // Ubah lewat form
  let r = await admin(`/api/admin/tournaments/${t1.id}`, { method: 'PUT', body: { name: 'Xseries #3', series_id: sid, room_kategori: 'ganda', room_peraturan: '8ronde', room_counter: '0', room_chat: '1', room_auto: '0', room_sandi: 'none', room_note: 'Wajib foto layar PERHITUNGAN' } });
  assert.equal(r.status, 200);
  assert.equal(r.data.tournament.online.room.peraturan, '8ronde'); assert.equal(r.data.tournament.online.room.chat, true);
  assert.match(r.data.tournament.online.room_rules, /Peraturan: 8 Ronde/); assert.match(r.data.tournament.online.room_rules, /Wajib foto/);
  // Contoh gambar
  r = await admin(`/api/admin/tournaments/${t1.id}/room-img`, { method: 'POST', form: png() });
  assert.equal(r.status, 200); assert.match(r.data.url, /^\/files\/pub\/room\//);
  const key = r.data.url.slice(7);
  await admin(`/api/admin/tournaments/${t1.id}/status`, { method: 'POST', body: { status: 'registration' } });
  const pub = client(env);
  const pt = (await pub(`/api/public/tournaments/${t1.id}/registrants`)).data.tournament;
  assert.equal(pt.room.peraturan, '8ronde'); assert.equal(pt.room_img_url, r.data.url);
  // Turnamen berikutnya di seri yang sama: gambar ikut tersalin
  const t2 = (await admin('/api/admin/tournaments', { method: 'POST', body: { name: 'Xseries #4', series_id: sid } })).data.tournament;
  assert.equal(t2.online.room_img, key); assert.equal(t2.room_img_url, '/files/' + key);
  // Hapus di turnamen lama: file tetap ada karena masih dipakai #4
  await admin(`/api/admin/tournaments/${t1.id}/room-img`, { method: 'DELETE' });
  assert.ok(env.FILES._map.has(key), 'masih dipakai turnamen lain');
  await admin(`/api/admin/tournaments/${t2.id}/room-img`, { method: 'DELETE' });
  assert.ok(!env.FILES._map.has(key), 'dihapus setelah tidak dipakai');
  // Turnamen lain tanpa seri: tidak ikut
  const t3 = (await admin('/api/admin/tournaments', { method: 'POST', body: { name: 'Lepas' } })).data.tournament;
  assert.equal(t3.online.room_img, undefined);
});
