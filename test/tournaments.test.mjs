import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, client } from './helpers.mjs';

test('turnamen: buat, ubah, status, batal, arsip, hapus', async () => {
  const env = await makeEnv();
  const admin = client(env); const op = client(env); const anon = client(env);
  assert.equal((await admin.login('admin@x.com')).status, 200);
  assert.equal((await op.login('op@x.com')).status, 200);

  assert.equal((await anon('/api/admin/tournaments')).status, 401);

  let r = await admin('/api/admin/series', { method: 'POST', body: { name: 'PORDI Depok X-Series', season_name: 'Musim 2', season_size: 12, points: { j1: 12 } } });
  assert.equal(r.status, 201); const sid = r.data.series.id;
  assert.equal(r.data.series.points.j1, 12); assert.equal(r.data.series.points.j2, 7);

  r = await admin('/api/admin/tournaments', { method: 'POST', body: { name: '' } });
  assert.equal(r.status, 400);
  r = await admin('/api/admin/tournaments', { method: 'POST', body: { name: 'X-Series #1', fee_on: true, fee_amount: '' } });
  assert.equal(r.status, 400, 'biaya aktif tanpa nominal ditolak');
  r = await op('/api/admin/tournaments', { method: 'POST', body: { name: 'Coba' } });
  assert.equal(r.status, 403, 'operator tidak boleh membuat turnamen');

  r = await admin('/api/admin/tournaments', { method: 'POST', body: {
    name: 'X-Series #1', series_id: sid, series_no: 1, starts_at: '2026-12-10T20:00', reg_quota: 64,
    fee_on: true, fee_amount: 10000, fee_hours: 6, group_mode: 'two_sets', gardu_on: true, gardu_link: 'https://s.topinterface.net/x', group_deadline: '2026-12-14' } });
  assert.equal(r.status, 201);
  const t = r.data.tournament; const id = t.id;
  assert.equal(t.status, 'draft'); assert.equal(t.starts_at, '2026-12-10T13:00:00.000Z', 'jam WIB dikonversi ke UTC');
  assert.equal(t.fee.amount, 10000); assert.equal(t.group_mode, 'two_sets'); assert.equal(t.online.gardu_on, true);

  r = await admin(`/api/admin/tournaments/${id}`, { method: 'PUT', body: { ...t, name: 'X-Series #1 (ubah)', fee_on: true, fee_amount: 15000, gardu_on: false, group_deadline: '' } });
  assert.equal(r.status, 200); assert.equal(r.data.tournament.fee.amount, 15000); assert.equal(r.data.tournament.online.gardu_on, false);

  r = await admin(`/api/admin/tournaments/${id}/status`, { method: 'POST', body: { status: 'completed' } });
  assert.equal(r.status, 409, 'Draft tidak bisa langsung Selesai');
  r = await admin(`/api/admin/tournaments/${id}/status`, { method: 'POST', body: { status: 'registration' } });
  assert.equal(r.data.tournament.status, 'registration'); assert.equal(r.data.tournament.reg_open, true);

  // 2 turnamen aktif sekaligus boleh
  r = await admin('/api/admin/tournaments', { method: 'POST', body: { name: 'X-Series #2' } });
  const id2 = r.data.tournament.id;
  r = await admin(`/api/admin/tournaments/${id2}/status`, { method: 'POST', body: { status: 'ongoing' } });
  assert.equal(r.status, 200);

  r = await admin(`/api/admin/tournaments/${id}`, { method: 'DELETE' });
  assert.equal(r.status, 409, 'turnamen pendaftaran tidak bisa dihapus');

  for (let i = 0; i < 3; i++) await env.DB.prepare('INSERT INTO registrants (id,tournament_id,nickname,account_name) VALUES (?,?,?,?)').bind('r' + i, id, 'N' + i, 'acc' + i).run();
  r = await admin('/api/admin/tournaments');
  assert.equal(r.data.tournaments.find((x) => x.id === id).main_count, 3);
  assert.equal(r.data.tournaments[0].id, id2, 'Berjalan di urutan teratas');

  r = await admin(`/api/admin/tournaments/${id}/status`, { method: 'POST', body: { status: 'cancelled' } });
  assert.equal(r.data.removed_registrants, 3);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM registrants WHERE tournament_id=?').bind(id).first()).n, 0, 'pendaftar ikut terhapus');
  r = await admin(`/api/admin/tournaments/${id}`, { method: 'PUT', body: { name: 'x' } });
  assert.equal(r.status, 409, 'turnamen batal terkunci');

  r = await admin(`/api/admin/tournaments/${id2}/archive`, { method: 'POST', body: { archived: true } });
  assert.equal(r.status, 409, 'turnamen berjalan tidak bisa diarsip');
  r = await admin(`/api/admin/tournaments/${id}/archive`, { method: 'POST', body: { archived: true } });
  assert.equal(r.data.tournament.archived, true);

  r = await admin(`/api/admin/series/${sid}`, { method: 'DELETE' });
  assert.equal(r.status, 409, 'seri dipakai turnamen tidak bisa dihapus');
  r = await admin(`/api/admin/tournaments/${id}`, { method: 'DELETE' });
  assert.equal(r.status, 200);
  r = await op(`/api/admin/tournaments/${id2}`); assert.equal(r.status, 200, 'operator boleh melihat');
  r = await op(`/api/admin/tournaments/${id2}/status`, { method: 'POST', body: { status: 'completed' } });
  assert.equal(r.status, 403);
  const log = await env.DB.prepare("SELECT COUNT(*) n FROM audit_log WHERE action LIKE 'tournament.%'").first();
  assert.ok(log.n >= 6, 'aktivitas tercatat');
});

test('teks banyak baris tetap tersimpan', async () => {
  const env = await makeEnv(); const admin = client(env); await admin.login('admin@x.com');
  const r = await admin('/api/admin/tournaments', { method: 'POST', body: { name: 'T\nX', fee_on: true, fee_amount: 5000, pay_info: 'BCA 1\r\nDANA 2\n\n\n\nQRIS', description: 'baris1\nbaris2' } });
  assert.equal(r.data.tournament.name, 'T X', 'nama tetap satu baris');
  assert.equal(r.data.tournament.fee.pay_info, 'BCA 1\nDANA 2\n\nQRIS');
  assert.equal(r.data.tournament.description, 'baris1\nbaris2');
});

test('turnamen: pilih satu turnamen tampil utama di beranda publik', async () => {
  const env = await makeEnv();
  const admin = client(env); const anon = client(env);
  await admin.login('admin@x.com');
  const mk = async (name, starts_at) => {
    const t = (await admin('/api/admin/tournaments', { method: 'POST', body: { name, starts_at } })).data.tournament;
    await admin(`/api/admin/tournaments/${t.id}/status`, { method: 'POST', body: { status: 'registration' } });
    await admin(`/api/admin/tournaments/${t.id}/status`, { method: 'POST', body: { status: 'ongoing' } });
    return t.id;
  };
  const a = await mk('Lama', '2026-11-27T20:00'); const b = await mk('Baru', '2026-12-01T20:00');
  let r = await anon('/api/public/tournaments');
  assert.equal(r.data.tournaments[0].id, b, 'tanpa pilihan: yang mulai paling baru di atas');
  r = await admin(`/api/admin/tournaments/${a}/feature`, { method: 'POST', body: { on: true } });
  assert.equal(r.status, 200); assert.equal(r.data.tournament.featured, true);
  r = await anon('/api/public/tournaments');
  assert.equal(r.data.tournaments[0].id, a); assert.equal(r.data.tournaments[0].featured, true);
  await admin(`/api/admin/tournaments/${b}/feature`, { method: 'POST', body: { on: true } });
  r = await admin('/api/admin/tournaments');
  assert.deepEqual(r.data.tournaments.filter((t) => t.featured).map((t) => t.id), [b], 'hanya satu yang dipilih');
  await admin(`/api/admin/tournaments/${b}/feature`, { method: 'POST', body: { on: false } });
  r = await admin('/api/admin/tournaments');
  assert.equal(r.data.tournaments.filter((t) => t.featured).length, 0);
});
