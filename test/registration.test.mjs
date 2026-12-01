import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, client } from './helpers.mjs';

const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
function proofForm(account, bytes = JPG, method = 'BCA') {
  const f = new FormData();
  f.set('account', account); f.set('method', method);
  f.set('photo', new File([bytes], 'bukti.jpg', { type: 'image/jpeg' }));
  return f;
}

test('pendaftaran: kuota, cadangan, biaya, bukti, verifikasi, kedaluwarsa', async () => {
  const env = await makeEnv();
  const admin = client(env); await admin.login('admin@x.com');
  const pub = client(env);
  let r = await admin('/api/admin/tournaments', { method: 'POST', body: { name: 'X-Series #9', reg_quota: 3, fee_on: true, fee_amount: 10000, fee_hours: 6, pay_info: 'BCA 123 a.n. Nana', gardu_on: true, gardu_id: '10000235', gardu_link: 'https://s.topinterface.net/g' } });
  const tid = r.data.tournament.id;

  r = await pub('/api/public/tournaments'); assert.equal(r.data.tournaments.length, 0, 'Draft tidak tampil di publik');
  r = await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'A', account_name: 'a', domicile: 'Depok' } });
  assert.equal(r.status, 404, 'Draft tidak bisa didaftar');

  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'registration' } });
  r = await pub('/api/public/tournaments');
  assert.equal(r.data.tournaments[0].reg_open, true); assert.equal(r.data.tournaments[0].fee.amount, 10000);
  assert.equal(JSON.stringify(r.data).includes('topinterface'), false, 'link gardu tidak tampil di publik');

  const regs = [];
  for (const [n, acc] of [['Andi', 'AndiHGI'], ['Budi', 'budi_x'], ['Cici', 'CiciGG'], ['Dodi', 'dodi99'], ['Eko', 'eko.k']]) {
    r = await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: n, account_name: acc, domicile: 'Depok' } });
    assert.equal(r.status, 201); regs.push(r.data.registrant);
    await new Promise((ok) => setTimeout(ok, 3));
  }
  assert.equal(regs[0].is_reserve, false); assert.equal(regs[0].position, 1); assert.equal(regs[0].fee_status, 'claimed', 'bukti dilampirkan saat daftar');
  assert.equal(regs[0].gardu.id, '10000235', 'peserta terdaftar melihat info gardu');
  assert.equal(regs[3].is_reserve, true); assert.equal(regs[3].position, 1); assert.equal(regs[3].fee_status, 'none', 'cadangan belum bayar');
  assert.equal(regs[4].position, 2);

  r = await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'X', account_name: '  ANDIhgi ', domicile: 'Bogor' } });
  assert.equal(r.status, 409, 'akun ganda (beda huruf besar/kecil) ditolak');
  r = await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: '', account_name: 'z', domicile: 'x' } });
  assert.equal(r.status, 400);

  r = await pub(`/api/public/registrants/${regs[0].id}?account=salah`); assert.equal(r.status, 404, 'harus cocok akun');
  r = await pub(`/api/public/registrants/${regs[0].id}?account=andihgi`); assert.equal(r.data.registrant.pay_info, 'BCA 123 a.n. Nana');

  // Bukti transfer
  r = await pub(`/api/public/registrants/${regs[0].id}/proof`, { method: 'POST', form: proofForm('AndiHGI', new TextEncoder().encode('<script>alert(1)</script>')) });
  assert.equal(r.status, 400, 'file palsu ditolak');
  r = await pub(`/api/public/registrants/${regs[3].id}/proof`, { method: 'POST', form: proofForm('dodi99') });
  assert.equal(r.status, 409, 'cadangan tidak perlu bayar');
  r = await pub(`/api/public/registrants/${regs[0].id}/proof`, { method: 'POST', form: proofForm('AndiHGI') });
  assert.equal(r.status, 200); assert.equal(r.data.registrant.fee_status, 'claimed');
  assert.equal(env.FILES._map.size, 4, '3 bukti saat daftar + 1 kirim ulang');

  // Admin lihat & verifikasi
  r = await pub(`/api/admin/registrants/${regs[0].id}/proof`); assert.equal(r.status, 401, 'bukti tidak bisa dibuka publik');
  r = await admin(`/api/admin/registrants/${regs[0].id}/proof`); assert.equal(r.status, 200); assert.deepEqual([...r.image.slice(0, 3)], [0xff, 0xd8, 0xff]);
  r = await admin(`/api/admin/registrants/${regs[0].id}`, { method: 'POST', body: { action: 'reject', note: 'Nominal kurang' } });
  assert.equal(r.data.registrant.fee_status, 'unpaid'); assert.equal(r.data.registrant.fee_reject_note, 'Nominal kurang');
  r = await admin(`/api/admin/registrants/${regs[0].id}`, { method: 'POST', body: { action: 'paid' } });
  assert.equal(r.data.registrant.fee_status, 'paid');
  r = await admin(`/api/admin/registrants/${regs[1].id}`, { method: 'POST', body: { action: 'cash' } });
  assert.equal(r.data.registrant.fee_method, 'Cash');
  r = await admin(`/api/admin/registrants/${regs[3].id}`, { method: 'POST', body: { action: 'paid' } });
  assert.equal(r.status, 409, 'cadangan tidak bisa ditandai lunas');

  // Cici: bukti ditolak, lalu tidak bayar sampai lewat batas → gugur, Dodi (cadangan 1) naik
  await admin(`/api/admin/registrants/${regs[2].id}`, { method: 'POST', body: { action: 'reject', note: 'buram' } });
  await env.DB.prepare("UPDATE registrants SET fee_due = '2020-01-01T00:00:00.000Z' WHERE id = ?").bind(regs[2].id).run();
  r = await pub(`/api/public/tournaments/${tid}/registrants`);
  assert.deepEqual(r.data.main.map((x) => x.nickname), ['Andi', 'Budi', 'Dodi']);
  assert.deepEqual(r.data.reserve.map((x) => x.nickname), ['Eko']);
  assert.equal(r.data.main[2].fee_status, 'unpaid', 'cadangan yang naik wajib bayar');
  r = await pub(`/api/public/registrants/${regs[2].id}?account=CiciGG`);
  assert.equal(r.data.registrant.dropped, true); assert.equal(r.data.registrant.fee_status, 'expired');

  // Hapus pemain utama → cadangan naik; jadikan cadangan
  r = await admin(`/api/admin/registrants/${regs[1].id}`, { method: 'DELETE' });
  assert.equal(r.data.promoted, 1);
  r = await admin(`/api/admin/registrants/${regs[0].id}`, { method: 'POST', body: { action: 'to_main' } });
  assert.equal(r.status, 409, 'kuota penuh');
  r = await admin(`/api/admin/tournaments/${tid}/registrants`);
  assert.equal(r.data.registrants.filter((x) => !x.is_reserve && !x.dropped).length, 3);

  // Tutup pendaftaran
  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'ongoing' } });
  r = await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'F', account_name: 'f', domicile: 'x' } });
  assert.equal(r.status, 409);
});

test('batas pendaftaran per IP', async () => {
  const env = await makeEnv();
  const admin = client(env); await admin.login('admin@x.com');
  let r = await admin('/api/admin/tournaments', { method: 'POST', body: { name: 'Spam test' } });
  const tid = r.data.tournament.id;
  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'registration' } });
  const pub = client(env); pub.ip = 9;
  let last;
  for (let i = 0; i < 62; i++) last = await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'n' + i, account_name: 'acc' + i, domicile: 'x' } });
  assert.equal(last.status, 429);
});
