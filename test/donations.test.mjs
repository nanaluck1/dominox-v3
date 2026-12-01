import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, client } from './helpers.mjs';
import { computePrize } from '../src/lib/prize.js';
import worker from '../src/worker.js';

test('hitungan hadiah sama dengan Xseries #1', () => {
  const p = computePrize(930000, {});
  assert.deepEqual(p.deductions.map((d) => d.amount), [46500, 46500]);
  assert.equal(p.net, 837000);
  assert.deepEqual(p.items.map((i) => i.amount), [334000, 251000, 167000, 83000]);
  assert.equal(p.rest, 2000);
  const all = computePrize(1160000, {});
  assert.deepEqual(all.items.map((i) => i.amount), [417000, 313000, 208000, 104000]);
  const big = computePrize(1200000, { big: { on: true, min: 1000000 } });
  assert.equal(big.big_mode, true); assert.equal(big.items.length, 8);
  assert.equal(computePrize(900000, { big: { on: true, min: 1000000 } }).items.length, 4);
  const fixed = computePrize(100000, { deductions: [{ label: 'Admin', mode: 'fixed', value: 20000 }], items: [{ label: 'J1', pct: 100 }] });
  assert.equal(fixed.net, 80000); assert.equal(fixed.items[0].amount, 80000);
});

test('donasi: publik kirim, admin konfirmasi, rekap & hadiah', async () => {
  const env = await makeEnv();
  const admin = client(env); await admin.login('admin@x.com');
  const pub = client(env);
  let r = await admin('/api/admin/tournaments', { method: 'POST', body: { name: 'Seri D' } });
  const tid = r.data.tournament.id;
  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'registration' } });

  const donate = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return pub(`/api/public/tournaments/${tid}/donate`, { method: 'POST', form: f }); };
  r = await donate({ donor_name: 'Elwindra', amount: '50000', method: 'QRIS' });
  assert.equal(r.status, 409, 'donasi belum dibuka');

  r = await admin(`/api/admin/tournaments/${tid}/donation-settings`, { method: 'PUT', body: { open: true, show_amounts: true, bca: 'BCA 123 a.n. Nana', dana: '0812', info: 'Seikhlasnya\nTerima kasih' } });
  assert.equal(r.data.settings.open, true);
  const q = new FormData(); q.set('photo', new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0])], 'q.png'));
  r = await admin(`/api/admin/tournaments/${tid}/qris`, { method: 'POST', form: q });
  assert.match(r.data.qris_url, /^\/files\/pub\/qris\//);
  const img = await worker.fetch(new Request('https://x.test' + r.data.qris_url), env, {});
  assert.equal(img.status, 200, 'QRIS bisa dibuka publik'); assert.match(img.headers.get('Cache-Control'), /max-age/);
  const priv = await worker.fetch(new Request('https://x.test/files/proof/abc.jpg'), env, {});
  assert.equal(priv.status, 404, 'file non-publik tidak bisa dibuka lewat /files/');

  r = await donate({ donor_name: 'Elwindra', amount: '50000', method: 'QRIS' }); assert.equal(r.status, 201);
  const d1 = r.data.donation.id;
  r = await donate({ donor_name: 'Yoga', amount: '20000', method: 'BCA', is_anonymous: 'true' }); const d2 = r.data.donation.id;
  r = await donate({ donor_name: 'X', amount: '500', method: 'BCA' }); assert.equal(r.status, 400, 'minimal Rp1.000');
  r = await donate({ donor_name: 'X', amount: '5000', method: 'Cash' }); assert.equal(r.status, 400, 'cash hanya lewat admin');

  r = await admin(`/api/admin/tournaments/${tid}/donations`, { method: 'POST', body: { donor_name: 'ELWINDRA', amount: 50000, method: 'Cash' } });
  assert.equal(r.status, 201);
  r = await admin(`/api/admin/tournaments/${tid}/donations`);
  assert.equal(r.data.totals.confirmed, 50000); assert.equal(r.data.totals.pending, 70000);
  assert.equal(r.data.donations.filter((d) => d.maybe_duplicate).length, 2, 'nama dobel ditandai');

  r = await pub(`/api/admin/donations/${d1}`, { method: 'POST', body: { action: 'confirm' } }); assert.equal(r.status, 401);
  await admin(`/api/admin/donations/${d1}`, { method: 'POST', body: { action: 'confirm' } });
  await admin(`/api/admin/donations/${d2}`, { method: 'POST', body: { action: 'confirm' } });

  r = await pub(`/api/public/tournaments/${tid}/donations`);
  assert.equal(r.data.totals.confirmed, 120000);
  assert.ok(r.data.confirmed.some((d) => d.name === 'Hamba Allah'), 'anonim tampil Hamba Allah');
  assert.equal(JSON.stringify(r.data).includes('Yoga'), false, 'nama asli anonim tidak bocor');
  assert.equal(r.data.prize.net, 108000);

  r = await admin(`/api/admin/tournaments/${tid}/prize`, { method: 'PUT', body: { round: 1000, deductions: [], items: [{ label: 'Juara 1', pct: 60 }, { label: 'Juara 2', pct: 50 }] } });
  assert.equal(r.status, 400, 'lebih dari 100% ditolak');
  r = await admin(`/api/admin/tournaments/${tid}/prize`, { method: 'PUT', body: { round: 1000, deductions: [{ label: 'Kas PORDI', mode: 'pct', value: 5 }], items: [{ label: 'Juara 1', pct: 60 }, { label: 'Juara 2', pct: 40 }] } });
  assert.equal(r.status, 200);
  await admin(`/api/admin/tournaments/${tid}/donation-settings`, { method: 'PUT', body: { open: true, show_amounts: false } });
  r = await pub(`/api/public/tournaments/${tid}/donations`);
  assert.equal(r.data.prize.items.length, 2); assert.equal(r.data.confirmed[0].amount, null, 'nominal disembunyikan');

  r = await admin(`/api/admin/donations/${d2}`, { method: 'PUT', body: { donor_name: 'Yoga', amount: 25000, is_anonymous: true } });
  assert.equal(r.status, 200);
  r = await admin(`/api/admin/donations/${d2}`, { method: 'DELETE' }); assert.equal(r.status, 200);
  r = await admin(`/api/admin/tournaments/${tid}/donations`); assert.equal(r.data.totals.confirmed, 100000);
});
