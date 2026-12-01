import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, client } from './helpers.mjs';

const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const proof = (account, amount) => { const f = new FormData(); f.set('account', account); f.set('method', 'DANA'); if (amount !== undefined) f.set('amount', String(amount)); f.set('photo', new File([JPG], 'b.jpg', { type: 'image/jpeg' })); return f; };

async function setup() {
  const env = await makeEnv();
  const admin = client(env); await admin.login('admin@x.com');
  const tid = (await admin('/api/admin/tournaments', { method: 'POST', body: { name: 'Fee', reg_quota: 3, fee_on: true, fee_amount: 10000, fee_hours: 6 } })).data.tournament.id;
  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'registration' } });
  return { env, admin, tid, pub: client(env) };
}
const dons = async (pub, tid) => (await pub(`/api/public/tournaments/${tid}/donations`)).data;

test('biaya daftar minimal: kelebihan bayar jadi donasi (menunggu → terkonfirmasi / batal)', async () => {
  const { admin, tid, pub } = await setup();
  await admin(`/api/admin/tournaments/${tid}/donation-settings`, { method: 'PUT', body: { open: true, show_amounts: true } });
  const a = (await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'Andi', account_name: 'andi', domicile: 'x' } })).data.registrant;
  let r = await pub(`/api/public/registrants/${a.id}/proof`, { method: 'POST', form: proof('andi', 5000) });
  assert.equal(r.status, 400, 'kurang dari biaya daftar ditolak');
  r = await pub(`/api/public/registrants/${a.id}/proof`, { method: 'POST', form: proof('andi', 25000) });
  assert.equal(r.status, 200); assert.equal(r.data.registrant.fee_paid_amount, 25000);
  let d = await dons(pub, tid);
  assert.equal(d.pending.length, 1); assert.equal(d.pending[0].amount, 15000); assert.equal(d.pending[0].name, 'Andi'); assert.equal(d.pending[0].from_fee, true);
  // kirim ulang bukti → tidak dobel
  await pub(`/api/public/registrants/${a.id}/proof`, { method: 'POST', form: proof('andi', 30000) });
  d = await dons(pub, tid); assert.equal(d.pending.length, 1); assert.equal(d.pending[0].amount, 20000);
  // tolak → donasi batal
  await admin(`/api/admin/registrants/${a.id}`, { method: 'POST', body: { action: 'reject', note: 'buram' } });
  d = await dons(pub, tid); assert.equal(d.pending.length, 0);
  // kirim lagi, admin terima dengan koreksi jumlah
  await pub(`/api/public/registrants/${a.id}/proof`, { method: 'POST', form: proof('andi', 30000) });
  r = await admin(`/api/admin/registrants/${a.id}`, { method: 'POST', body: { action: 'paid', amount: 20000 } });
  assert.equal(r.status, 200); assert.equal(r.data.registrant.fee_paid_amount, 20000);
  d = await dons(pub, tid); assert.equal(d.pending.length, 0); assert.equal(d.confirmed[0].amount, 10000); assert.equal(d.prize.total, 10000);
  // donasi ini tidak bisa diubah dari menu Donasi
  const list = (await admin(`/api/admin/tournaments/${tid}/donations`)).data.donations || (await admin(`/api/admin/tournaments/${tid}/donations`)).data.list;
  const fe = list.find((x) => x.source === 'fee_extra');
  assert.equal((await admin(`/api/admin/donations/${fe.id}`, { method: 'DELETE' })).status, 409);
  // batalkan lunas → donasi hilang
  await admin(`/api/admin/registrants/${a.id}`, { method: 'POST', body: { action: 'unpaid' } });
  d = await dons(pub, tid); assert.equal(d.confirmed.length, 0);
  // tanpa isian jumlah = tepat biaya daftar, tidak ada donasi
  const b = (await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'Budi', account_name: 'budi', domicile: 'x' } })).data.registrant;
  await pub(`/api/public/registrants/${b.id}/proof`, { method: 'POST', form: proof('budi') });
  await admin(`/api/admin/registrants/${b.id}`, { method: 'POST', body: { action: 'paid' } });
  d = await dons(pub, tid); assert.equal(d.confirmed.length, 0);
  // tunai lebih
  r = await admin(`/api/admin/registrants/${a.id}`, { method: 'POST', body: { action: 'cash', amount: 50000 } });
  d = await dons(pub, tid); assert.equal(d.confirmed[0].amount, 40000);
  const rep = (await admin(`/api/admin/tournaments/${tid}/report`)).data;
  assert.equal(rep.donations.from_fee, 40000); assert.equal(rep.fee.total, 20000);
});

test('admin mendaftarkan peserta', async () => {
  const { admin, tid, pub, env } = await setup();
  let r = await admin(`/api/admin/tournaments/${tid}/registrants`, { method: 'POST', body: { nickname: 'Cici', account_name: 'cici', pay: 'cash', amount: '20.000' } });
  assert.equal(r.status, 201, JSON.stringify(r.data)); assert.equal(r.data.registrant.fee_status, 'paid'); assert.equal(r.data.extra, 10000); assert.equal(r.data.position, 1);
  assert.equal((await dons(pub, tid)).confirmed[0].amount, 10000);
  r = await admin(`/api/admin/tournaments/${tid}/registrants`, { method: 'POST', body: { nickname: 'C2', account_name: ' CICI ' } });
  assert.equal(r.status, 409, 'akun dobel');
  // pembayaran kurang dari biaya ditolak
  assert.equal((await admin(`/api/admin/tournaments/${tid}/registrants`, { method: 'POST', body: { nickname: 'G', account_name: 'g', pay: 'transfer', amount: 5000 } })).status, 400);
  r = await admin(`/api/admin/tournaments/${tid}/registrants`, { method: 'POST', body: { nickname: 'Dodi', account_name: 'dodi', pay: 'unpaid' } });
  assert.equal(r.data.registrant.fee_status, 'unpaid'); assert.ok(r.data.registrant.fee_due);
  // operator juga boleh
  const op = client(env); await op.login('op@x.com');
  r = await op(`/api/admin/tournaments/${tid}/registrants`, { method: 'POST', body: { nickname: 'Eko', account_name: 'eko', pay: 'waived' } });
  assert.equal(r.data.registrant.fee_status, 'waived');
  // kuota penuh → cadangan otomatis; "utama" ditolak
  assert.equal((await admin(`/api/admin/tournaments/${tid}/registrants`, { method: 'POST', body: { nickname: 'F', account_name: 'f', place: 'main' } })).status, 409);
  r = await admin(`/api/admin/tournaments/${tid}/registrants`, { method: 'POST', body: { nickname: 'F', account_name: 'f', pay: 'cash', amount: 10000 } });
  assert.equal(r.data.registrant.is_reserve, true); assert.equal(r.data.registrant.fee_status, 'none', 'cadangan belum bayar');
  // pendaftaran ditutup tetap bisa, ditandai didaftarkan admin
  const list = (await admin(`/api/admin/tournaments/${tid}/registrants`)).data.registrants;
  assert.ok(list.find((x) => x.account_name === 'cici').by_admin);
});

test('daftar online: bukti transfer opsional saat daftar', async () => {
  const { tid, pub } = await setup(); // kuota 3, biaya 10.000
  let r = await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'Z', account_name: 'z', domicile: 'x', noProof: true } });
  assert.equal(r.status, 201, 'tanpa bukti tetap bisa daftar'); assert.equal(r.data.registrant.fee_status, 'unpaid'); assert.ok(r.data.registrant.fee_due);
  r = await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'A', account_name: 'a', domicile: 'x', amount: 9000 } });
  assert.equal(r.status, 400, 'kurang dari biaya daftar');
  r = await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'A', account_name: 'a', domicile: 'x', amount: 15000 } });
  assert.equal(r.status, 201); assert.equal(r.data.registrant.fee_status, 'claimed'); assert.equal(r.data.registrant.fee_paid_amount, 15000);
  assert.equal((await dons(pub, tid)).pending[0].amount, 5000, 'kelebihan langsung tercatat menunggu verifikasi');
  for (const n of ['b']) await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: n, account_name: n, domicile: 'x' } });
  r = await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'D', account_name: 'd', domicile: 'x', noProof: true } });
  assert.equal(r.status, 201, 'cadangan tanpa bukti'); assert.equal(r.data.registrant.is_reserve, true); assert.equal(r.data.registrant.fee_status, 'none');
});

test('syarat peserta: wajib centang pernyataan', async () => {
  const env = await makeEnv();
  const admin = client(env); await admin.login('admin@x.com');
  const tid = (await admin('/api/admin/tournaments', { method: 'POST', body: { name: 'Member', eligibility: 'Khusus member grup online PORDI Depok' } })).data.tournament.id;
  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'registration' } });
  const pub = client(env);
  let r = await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'A', account_name: 'a', domicile: 'x' } });
  assert.equal(r.status, 400); assert.equal(r.data.code, 'not_eligible');
  r = await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'A', account_name: 'a', domicile: 'x', eligible: '1' } });
  assert.equal(r.status, 201);
  r = await pub(`/api/public/tournaments/${tid}/registrants`);
  assert.equal(r.data.tournament.eligibility, 'Khusus member grup online PORDI Depok');
});

test('batas waktu fase grup & tiap babak diatur dari menu masing-masing', async () => {
  const env = await makeEnv();
  const admin = client(env); await admin.login('admin@x.com');
  const tid = (await admin('/api/admin/tournaments', { method: 'POST', body: { name: 'DL', per_group: 2, ko_size: 4 } })).data.tournament.id;
  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'registration' } });
  const pub = client(env);
  for (let i = 0; i < 8; i++) await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'P' + i, account_name: 'p' + i, domicile: 'x' } });
  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'ongoing' } });
  for (const a of ['pair', 'groups', 'lock']) await admin(`/api/admin/tournaments/${tid}/drawing/${a}`, { method: 'POST', body: { count: 2 } });
  let r = await admin(`/api/admin/tournaments/${tid}/group-deadline`, { method: 'PUT', body: { deadline: '2026-12-05T22:00' } });
  assert.equal(r.status, 200);
  const g = (await admin(`/api/admin/tournaments/${tid}/matches`)).data;
  assert.ok(g.groups[0].matches.every((m) => m.deadline === r.data.deadline), 'laga grup ikut berubah');
  // form turnamen tidak menghapus batas waktu
  await admin(`/api/admin/tournaments/${tid}`, { method: 'PUT', body: { name: 'DL2', per_group: 2, ko_size: 4 } });
  r = await admin(`/api/admin/tournaments/${tid}/knockout`);
  assert.equal(r.data.bracket_size, 4);
  r = await admin(`/api/admin/tournaments/${tid}/ko-deadlines`, { method: 'PUT', body: { by_teams: { 4: '2026-12-08T22:00', 2: '2026-12-10T22:00' } } });
  assert.equal(r.status, 200);
  for (const m of g.groups.flatMap((x) => x.matches)) await admin(`/api/admin/matches/${m.id}/result`, { method: 'POST', body: { type: 'score', score_a: 7, score_b: 1 } });
  const ko = (await admin(`/api/admin/tournaments/${tid}/knockout`)).data;
  assert.ok(ko.exists); assert.equal(ko.rounds[0].name, 'Semifinal');
  assert.match(ko.rounds[0].deadline, /2026-12-08T15:00/); assert.match(ko.rounds[1].deadline, /2026-12-10T15:00/);
  const t = (await admin(`/api/admin/tournaments/${tid}`)).data.tournament;
  assert.ok(t.online.group_deadline, 'batas waktu grup tetap ada setelah ubah turnamen');
});
