import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, client } from './helpers.mjs';
import { pairUp, spreadGroups, regKey } from '../src/lib/separate.js';
import { parseHeader, matchSides } from '../public/js/ocr-parse.js';

test('pemisahan klub: acak pasangan & bagi grup', () => {
  const regs = [];
  for (let i = 0; i < 8; i++) regs.push({ id: 'p' + i, club: i < 4 ? 'PCC Depok' : 'Garuda', domicile: 'Depok' });
  for (let k = 0; k < 20; k++) {
    const r = pairUp(regs, 'club');
    assert.equal(r.conflicts, 0);
    r.pairs.forEach(([a, b]) => assert.notEqual(regKey(a, 'club'), regKey(b, 'club'), 'satu klub tidak dipasangkan'));
  }
  // 6 dari 8 satu klub → minimal 2 pasangan tetap satu klub
  const heavy = regs.map((r, i) => ({ ...r, club: i < 6 ? 'PCC' : null }));
  assert.equal(pairUp(heavy, 'club').conflicts, 2);
  // domisili dipakai bila klub kosong
  const dom = regs.map((r, i) => ({ id: r.id, club: null, domicile: i % 2 ? 'Depok' : 'Bogor' }));
  assert.equal(pairUp(dom, 'club_dom').conflicts, 0);
  assert.equal(regKey({ club: '', domicile: 'Depok' }, 'club'), null, 'mode klub saja: domisili diabaikan');
  assert.equal(regKey({ club: ' pcc  DEPOK ' }, 'club'), regKey({ club: 'PCC Depok' }, 'club'), 'ejaan disamakan');
  // grup: 8 pasangan, 4 klub @2 → 2 grup tanpa bentrok
  const pairs = Array.from({ length: 8 }, (_, i) => ({ id: 'q' + i, keys: new Set(['c:' + (i % 4)]) }));
  const g = spreadGroups(pairs, 2, 'club');
  assert.equal(g.conflicts, 0); assert.deepEqual(g.groups.map((x) => x.length), [4, 4]);
});

test('pembacaan screenshot PERHITUNGAN (teks hasil OCR contoh asli)', () => {
  assert.deepEqual(parseHeader('a\nKamar: 912321\n| Skor: 4:7 |'), { room: '912321', left: 4, right: 7 });
  assert.deepEqual(parseHeader('ae\nKamar: 269913\nSkor: 3: 7'), { room: '269913', left: 3, right: 7 });
  assert.deepEqual(parseHeader('ae\nKamar: 561064\nSkor: 7:1'), { room: '561064', left: 7, right: 1 });
  const L = 'G) Agus Be .. Me Sukhaeri'; const R = 'é) Rudi 1 gy ItpanAy..';
  assert.deepEqual(matchSides(L, R, ['Rudi', 'Irpan Arjuna'], ['Agus Bentar', 'Sukhaeri']), { mineSide: 'right', nameOk: true });
  assert.deepEqual(matchSides(L, R, ['Agus Bentar', 'Sukhaeri'], ['Rudi', 'Irpan Arjuna']), { mineSide: 'left', nameOk: true });
  assert.equal(matchSides(L, R, ['Budi', 'Cecep'], ['Dodi', 'Eko']).nameOk, false);
});

const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
async function ongoing(players = 8, extra = {}) {
  const env = await makeEnv();
  const admin = client(env); await admin.login('admin@x.com');
  const tid = (await admin('/api/admin/tournaments', { method: 'POST', body: { name: 'Lap', per_group: 2, ko_size: 2, ...extra } })).data.tournament.id;
  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'registration' } });
  const pub = client(env); const regs = [];
  for (let i = 0; i < players; i++) {
    const r = await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'N' + i, account_name: 'akun' + i, domicile: 'Depok', club: i % 2 ? 'PCC' : 'Garuda' } });
    regs.push(r.data.registrant);
  }
  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'ongoing' } });
  return { env, admin, pub, tid, regs };
}

test('klub, pairing manual, pisah klub di drawing', async () => {
  const { admin, tid, regs, env } = await ongoing(8);
  assert.equal(regs[1].club, 'PCC');
  let r = await admin(`/api/admin/tournaments/${tid}/drawing/manual-pair`, { method: 'POST', body: { reg_a: regs[0].id, reg_b: regs[1].id } });
  assert.equal(r.status, 200); assert.equal(r.data.pairs.length, 1); assert.equal(r.data.pairs[0].manual, true); assert.equal(r.data.pairs[0].same, false);
  assert.equal(r.data.unpaired.length, 6);
  r = await admin(`/api/admin/tournaments/${tid}/drawing/pair`, { method: 'POST', body: { keep_manual: true } });
  assert.equal(r.data.pairs.length, 4); assert.ok(r.data.pairs.some((p) => p.manual), 'pasangan manual dipertahankan');
  assert.equal(r.data.pairs.filter((p) => !p.manual && p.same).length, 0, 'acak sisa memisahkan klub');
  r = await admin(`/api/admin/tournaments/${tid}/drawing/unpair`, { method: 'POST', body: { pair_id: r.data.pairs.find((p) => p.manual).id } });
  assert.equal(r.data.pairs.length, 3); assert.equal(r.data.unpaired.length, 2);
  r = await admin(`/api/admin/tournaments/${tid}/drawing/settings`, { method: 'POST', body: { sep: 'club_dom' } });
  assert.equal(r.data.sep, 'club_dom');
  r = await admin(`/api/admin/tournaments/${tid}/drawing/pair`, { method: 'POST', body: {} });
  assert.equal(r.data.pairs.length, 4);
  r = await admin(`/api/admin/tournaments/${tid}/drawing/groups`, { method: 'POST', body: { count: 2 } });
  assert.equal(r.status, 200);
  assert.equal((await admin(`/api/admin/tournaments/${tid}/drawing/manual-pair`, { method: 'POST', body: { reg_a: regs[0].id, reg_b: regs[1].id } })).status, 409, 'grup sudah dibagi');
  r = await admin(`/api/admin/tournaments/${tid}/drawing/reset`, { method: 'POST', body: { stage: 'ungroup' } });
  assert.equal(r.data.draw_status, 'paired'); assert.equal(r.data.groups.length, 0);
  // rapikan klub
  r = await admin(`/api/admin/tournaments/${tid}/clubs`, { method: 'POST', body: { from: ['pcc', 'garuda'], to: 'Gabungan' } });
  assert.equal(r.data.changed, 8);
  r = await admin(`/api/admin/registrants/${regs[0].id}`, { method: 'POST', body: { action: 'set_club', club: '  Elang  Jaya ' } });
  assert.equal(r.data.registrant.club, 'Elang Jaya');
  // koreksi akun HGI salah tulis
  assert.equal((await admin(`/api/admin/registrants/${regs[0].id}`, { method: 'POST', body: { action: 'edit', nickname: 'N0', account_name: 'AKUN1' } })).status, 409, 'akun milik pendaftar lain');
  r = await admin(`/api/admin/registrants/${regs[0].id}`, { method: 'POST', body: { action: 'edit', nickname: 'Nol', account_name: 'akun0_benar', domicile: 'Bogor', club: 'PCC' } });
  assert.equal(r.status, 200); assert.equal(r.data.registrant.account_name, 'akun0_benar'); assert.equal(r.data.registrant.account_prev, 'akun0');
  const pub2 = client(env);
  assert.equal((await pub2(`/api/public/registrants/${regs[0].id}?account=akun0`)).status, 200, 'HP peserta (akun lama) tetap bisa membuka');
  assert.equal((await pub2(`/api/public/registrants/${regs[0].id}?account=akun0_benar`)).status, 200);
  const ds = (await admin(`/api/admin/tournaments/${tid}/drawing`)).data;
  assert.ok(ds.pairs.some((p) => p.name.includes('Nol')), 'nama pasangan ikut diperbarui');
});

test('lapor hasil: peserta → setujui / tolak, kamar & foto dihapus, setujui otomatis', async () => {
  const { env, admin, pub, tid, regs } = await ongoing(8);
  await admin(`/api/admin/tournaments/${tid}/drawing/pair`, { method: 'POST', body: {} });
  await admin(`/api/admin/tournaments/${tid}/drawing/groups`, { method: 'POST', body: { count: 1 } });
  await admin(`/api/admin/tournaments/${tid}/drawing/lock`, { method: 'POST', body: {} });
  const acc = Object.fromEntries(regs.map((r) => [r.id, r.account_name]));
  const mine = async (reg) => (await pub(`/api/public/registrants/${reg.id}/matches?account=${acc[reg.id]}`)).data;
  let d = await mine(regs[0]);
  assert.equal(d.matches.length, 3, '4 pasangan satu grup → 3 laga');
  const m0 = d.matches[0];
  const send = (reg, match, mineScore, oppScore, { room = '912321', read = [mineScore, oppScore], left, right } = {}) => {
    const f = new FormData();
    f.set('account', acc[reg.id]); f.set('match_id', match.id); f.set('score_mine', String(mineScore)); f.set('score_opp', String(oppScore)); f.set('room_no', room);
    f.set('ocr', JSON.stringify({ reads: [{ room, left: read[0], right: read[1], mine_side: 'left', left_text: left ?? match.mine.accounts.join(' '), right_text: right ?? match.opp.accounts.join(' ') }] }));
    f.set('photo', new File([JPG], 's.jpg', { type: 'image/jpeg' }));
    return pub(`/api/public/registrants/${reg.id}/report`, { method: 'POST', form: f });
  };
  let r = await send(regs[0], m0, 7, 7);
  assert.equal(r.status, 400, 'skor sama ditolak');
  r = await send(regs[0], m0, 7, 4);
  assert.equal(r.status, 201, JSON.stringify(r.data)); assert.equal(r.data.auto, false); assert.equal(r.data.report.name_ok, true);
  assert.equal([...env.FILES._map.keys()].filter((k) => k.startsWith('report/')).length, 1);
  // laporan ulang dari orang yang sama menggantikan, tidak dobel
  r = await send(regs[0], m0, 7, 4, { read: [7, 3] });
  assert.equal(r.data.report.edited, true, 'angka diubah dari hasil bacaan');
  assert.equal([...env.FILES._map.keys()].filter((k) => k.startsWith('report/')).length, 1);
  // panitia
  let ad = (await admin(`/api/admin/tournaments/${tid}/reports`)).data;
  assert.equal(ad.pending.length, 1); assert.ok(ad.pending[0].flags.some((f) => /diubah manual/.test(f)));
  assert.equal((await pub(`/api/admin/reports/${ad.pending[0].id}/photo/1`)).status, 401, 'screenshot tidak publik');
  assert.equal((await admin(`/api/admin/reports/${ad.pending[0].id}/photo/1`)).status, 200);
  const op = client(env); await op.login('op@x.com');
  r = await op(`/api/admin/reports/${ad.pending[0].id}`, { method: 'POST', body: { action: 'approve' } });
  assert.equal(r.status, 200, 'operator boleh menyetujui');
  const gs = (await admin(`/api/admin/tournaments/${tid}/matches`)).data;
  const done = gs.groups[0].matches.find((x) => x.id === m0.id);
  assert.equal(done.status, 'finished');
  const mineIsA = done.pair_a === m0.mine.id;
  assert.deepEqual(mineIsA ? [done.score_a, done.score_b] : [done.score_b, done.score_a], [7, 4], 'skor sesuai sudut pandang pelapor');
  assert.equal([...env.FILES._map.keys()].filter((k) => k.startsWith('report/')).length, 0, 'screenshot dihapus setelah disetujui');
  assert.equal((await send(regs[0], m0, 7, 4)).status, 409, 'laga sudah ada hasil');

  // tolak
  d = await mine(regs[0]); const m1 = d.matches[0];
  await send(regs[0], m1, 2, 7, { room: '555555' });
  ad = (await admin(`/api/admin/tournaments/${tid}/reports`)).data;
  r = await admin(`/api/admin/reports/${ad.pending[0].id}`, { method: 'POST', body: { action: 'reject', note: 'Screenshot bukan laga ini' } });
  assert.equal(r.status, 200);
  d = await mine(regs[0]); assert.equal(d.reports[0].status, 'rejected'); assert.equal(d.reports[0].note, 'Screenshot bukan laga ini');

  // setujui otomatis: kedua pasangan lapor sama, kamar sama. Kamar yang sudah dipakai → tidak otomatis
  await admin(`/api/admin/tournaments/${tid}/report-settings`, { method: 'PUT', body: { auto: true } });
  const oppReg = regs.find((x) => m1.opp.accounts.includes(x.account_name));
  const oppView = (await mine(oppReg)).matches.find((x) => x.id === m1.id);
  await send(regs[0], m1, 2, 7, { room: '912321' });
  r = await send(oppReg, oppView, 7, 2, { room: '912321' });
  assert.equal(r.data.auto, false, 'kamar 912321 sudah dipakai laga lain');
  ad = (await admin(`/api/admin/tournaments/${tid}/reports`)).data;
  assert.ok(ad.pending.some((p) => p.flags.some((f) => /sudah dipakai/.test(f))));
  await send(regs[0], m1, 2, 7, { room: '777777' });
  r = await send(oppReg, oppView, 7, 2, { room: '777777' });
  assert.equal(r.data.auto, true, 'cocok semua → disetujui otomatis');
  // laga grup terakhir (pemicu bagan) tetap manual
  d = await mine(regs[0]); const last = d.matches[0];
  const oppReg2 = regs.find((x) => last.opp.accounts.includes(x.account_name));
  const oppLast = (await mine(oppReg2)).matches.find((x) => x.id === last.id);
  // selesaikan laga lain di grup agar `last` menjadi laga terakhir
  const others = (await admin(`/api/admin/tournaments/${tid}/matches`)).data.groups[0].matches.filter((x) => x.status === 'ready' && x.id !== last.id);
  for (const x of others) await admin(`/api/admin/matches/${x.id}/result`, { method: 'POST', body: { type: 'score', score_a: 7, score_b: 1 } });
  await send(regs[0], last, 7, 5, { room: '888888' });
  r = await send(oppReg2, oppLast, 5, 7, { room: '888888' });
  assert.equal(r.data.auto, false, 'laga grup terakhir wajib disetujui panitia');
  // turnamen selesai → semua screenshot dihapus
  assert.ok([...env.FILES._map.keys()].some((k) => k.startsWith('report/')));
  const rep = await env.DB.prepare('SELECT COUNT(*) AS n FROM match_reports WHERE photo_key IS NOT NULL').first();
  assert.ok(rep.n > 0);
  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'completed' } });
  assert.equal([...env.FILES._map.keys()].filter((k) => k.startsWith('report/')).length, 0);
});

test('babak gugur best of three: input panitia, WO, laporan 3 screenshot, terkunci setelah bagan', async () => {
  const { env, admin, pub, tid, regs } = await ongoing(8, { format: 'knockout', ko_mode: 'bo3' });
  let r = await admin(`/api/admin/tournaments/${tid}`);
  assert.equal(r.data.tournament.ko_mode, 'bo3');
  assert.equal((await pub(`/api/public/tournaments/${tid}/registrants`)).data.tournament.ko_mode, 'bo3');
  await admin(`/api/admin/tournaments/${tid}/drawing/pair`, { method: 'POST', body: {} });
  await admin(`/api/admin/tournaments/${tid}/knockout`, { method: 'POST', body: {} });
  // Tidak bisa diubah setelah bagan dibuat
  const tv = r.data.tournament;
  r = await admin(`/api/admin/tournaments/${tid}`, { method: 'PUT', body: { name: tv.name, format: 'knockout', ko_mode: 'single', per_group: 2, ko_size: 2 } });
  assert.equal(r.status, 409);
  let ko = (await admin(`/api/admin/tournaments/${tid}/knockout`)).data;
  assert.equal(ko.ko_mode, 'bo3');
  const [m1, m2] = ko.rounds[0].matches;
  const res = (m, body) => admin(`/api/admin/matches/${m.id}/result`, { method: 'POST', body });
  assert.equal((await res(m1, { type: 'score', score_a: 7, score_b: 3 })).status, 400, 'perlu skor per set');
  assert.equal((await res(m1, { type: 'score', sets: [[7, 5], [3, 7]] })).status, 400, '1–1 wajib set 3');
  assert.equal((await res(m1, { type: 'score', sets: [[7, 5], [7, 3], [7, 1]] })).status, 400, '2–0 tidak boleh ada set 3');
  assert.equal((await res(m1, { type: 'score', sets: [[7, 5], [3, 7], [7, 7]] })).status, 400, 'skor set sama');
  assert.equal((await res(m1, { type: 'score', sets: [[7, 5], [3, 7], [2, 7], [] ] })).status, 200);
  assert.equal((await res(m2, { type: 'wo', winner: 'a' })).status, 200);
  ko = (await admin(`/api/admin/tournaments/${tid}/knockout`)).data;
  const d1 = ko.rounds[0].matches[0]; const d2 = ko.rounds[0].matches[1];
  assert.equal(d1.winner, 'b'); assert.equal(d1.score_a, 1); assert.equal(d1.score_b, 2); assert.equal(d1.sets.length, 3);
  assert.equal(d2.score_a, 2); assert.equal(d2.score_b, 0); assert.deepEqual(d2.sets, [[7, 0], [7, 0]]);
  // Final (laga kritis): laporan peserta dengan 3 screenshot
  const fin = ko.rounds[1].matches[0];
  const acc = Object.fromEntries(regs.map((x) => [x.id, x.account_name]));
  let reg = null; let mm = null;
  for (const x of regs) { const d = (await pub(`/api/public/registrants/${x.id}/matches?account=${acc[x.id]}`)).data; const f = d.matches.find((y) => y.id === fin.id); if (f) { reg = x; mm = f; break; } }
  assert.ok(reg, 'ada peserta final'); assert.equal(mm.mode, 'bo3');
  const send = (sets, photos) => {
    const f = new FormData();
    f.set('account', acc[reg.id]); f.set('match_id', mm.id); f.set('sets', JSON.stringify(sets)); f.set('room_no', '555111');
    f.set('ocr', JSON.stringify({ reads: sets.map((s) => ({ room: '555111', left: s[0], right: s[1], mine_side: 'left', left_text: mm.mine.accounts.join(' '), right_text: mm.opp.accounts.join(' ') })) }));
    ['photo', 'photo2', 'photo3'].slice(0, photos).forEach((k) => f.set(k, new File([JPG], 's.jpg', { type: 'image/jpeg' })));
    return pub(`/api/public/registrants/${reg.id}/report`, { method: 'POST', form: f });
  };
  assert.equal((await send([[7, 5], [3, 7], [7, 2]], 2)).status, 400, 'butuh 3 screenshot');
  assert.equal((await send([[7, 5], [7, 3], [7, 2]], 3)).status, 400, 'set 3 hanya bila 1–1');
  r = await send([[7, 5], [3, 7], [7, 2]], 3);
  assert.equal(r.status, 201, JSON.stringify(r.data)); assert.equal(r.data.report.photos, 3);
  const ad = (await admin(`/api/admin/tournaments/${tid}/reports`)).data;
  assert.equal((await admin(`/api/admin/reports/${ad.pending[0].id}/photo/3`)).status, 200);
  r = await admin(`/api/admin/reports/${ad.pending[0].id}`, { method: 'POST', body: { action: 'approve' } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  ko = (await admin(`/api/admin/tournaments/${tid}/knockout`)).data;
  const f2 = ko.rounds[1].matches[0];
  const mineIsA = f2.a.accounts.includes(reg.account_name);
  assert.equal(f2.winner, mineIsA ? 'a' : 'b'); assert.equal(Math.max(f2.score_a, f2.score_b), 2);
  assert.equal([...env.FILES._map.keys()].filter((k) => k.startsWith('report/')).length, 0, 'screenshot dihapus');
});

test('default babak gugur 1 set', async () => {
  const { admin, tid } = await ongoing(4);
  assert.equal((await admin(`/api/admin/tournaments/${tid}`)).data.tournament.ko_mode, 'single');
});

test('kartu Laga saya: perjalanan peserta (journey)', async () => {
  const { admin, pub, tid, regs } = await ongoing(8, { ko_size: 2, per_group: 1 });
  const j = async (r) => (await pub(`/api/public/registrants/${r.id}?account=${r.account_name}`)).data.registrant.journey;
  assert.equal((await j(regs[0])).state, 'wait_draw');
  await admin(`/api/admin/tournaments/${tid}/drawing/pair`, { method: 'POST', body: {} });
  await admin(`/api/admin/tournaments/${tid}/drawing/groups`, { method: 'POST', body: { count: 2 } });
  await admin(`/api/admin/tournaments/${tid}/drawing/lock`, { method: 'POST', body: {} });
  let x = await j(regs[0]);
  assert.equal(x.state, 'play'); assert.match(x.next.round_name, /Fase grup/); assert.ok(x.next.opp); assert.equal(x.next.mode, 'single');
  const g = (await admin(`/api/admin/tournaments/${tid}/matches`)).data;
  for (const m of g.groups.flatMap((y) => y.matches)) await admin(`/api/admin/matches/${m.id}/result`, { method: 'POST', body: { type: 'score', score_a: 7, score_b: 3 } });
  const states = await Promise.all(regs.map(j));
  assert.equal(states.filter((s) => s.state === 'play').length, 4, '2 pasangan lolos ke final');
  assert.equal(states.filter((s) => s.state === 'out_group').length, 4);
  assert.equal(states.find((s) => s.state === 'play').next.round_name, 'Final');
  const ko = (await admin(`/api/admin/tournaments/${tid}/knockout`)).data;
  await admin(`/api/admin/matches/${ko.rounds[0].matches[0].id}/result`, { method: 'POST', body: { type: 'score', score_a: 7, score_b: 5 } });
  const fin = await Promise.all(regs.map(j));
  assert.deepEqual(fin.filter((s) => s.state === 'place').map((s) => s.place).sort(), [1, 1, 2, 2]);
  const t = (await pub(`/api/public/tournaments/${tid}/registrants`)).data.tournament;
  assert.equal(t.contact_wa, '');
});

test('klub/gardu: wajib pilih (atau Tidak punya klub), klub baru menunggu persetujuan, gabung & ubah nama', async () => {
  const env = await makeEnv();
  const admin = client(env); await admin.login('admin@x.com');
  const tid = (await admin('/api/admin/tournaments', { method: 'POST', body: { name: 'K' } })).data.tournament.id;
  await admin(`/api/admin/tournaments/${tid}/status`, { method: 'POST', body: { status: 'registration' } });
  assert.equal((await admin('/api/admin/clubs', { method: 'POST', body: { name: 'PCC Depok' } })).status, 201);
  await admin('/api/admin/clubs', { method: 'POST', body: { name: 'PCC Cinere' } });
  const pub = client(env);
  let r = await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'A', account_name: 'a1', strictClub: 1 } });
  assert.equal(r.status, 400); assert.equal(r.data.code, 'need_club');
  r = await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'A', account_name: 'a1', club: 'pcc  depok' } });
  assert.equal(r.status, 201); assert.equal(r.data.registrant.club, 'PCC Depok', 'nama baku dari daftar resmi'); assert.equal(r.data.registrant.domicile, null);
  r = await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'B', account_name: 'b1', club: 'PCC Dpk' } });
  assert.equal(r.data.registrant.club, 'PCC Dpk');
  await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'C', account_name: 'c1', club: 'Gardu Cimanggis' } });
  r = await pub(`/api/public/tournaments/${tid}/register`, { method: 'POST', body: { nickname: 'D', account_name: 'd1', no_club: '1' } });
  assert.equal(r.data.registrant.club, null);
  r = await pub('/api/public/clubs');
  assert.deepEqual(r.data.clubs.map((c) => c.name), ['PCC Depok', 'PCC Cinere'], 'klub baru belum tampil sebelum disetujui');
  let ad = (await admin('/api/admin/clubs')).data;
  assert.deepEqual(ad.pending.map((p) => p.name).sort(), ['Gardu Cimanggis', 'PCC Dpk']);
  const dpk = ad.pending.find((p) => p.name === 'PCC Dpk');
  assert.equal(dpk.similar[0].name, 'PCC Depok'); assert.equal(dpk.regs[0].account_name, 'b1');
  r = await admin(`/api/admin/clubs/${dpk.id}`, { method: 'POST', body: { action: 'merge', into: dpk.similar[0].id } });
  assert.equal(r.data.moved, 1);
  const gc = ad.pending.find((p) => p.name === 'Gardu Cimanggis');
  await admin(`/api/admin/clubs/${gc.id}`, { method: 'POST', body: { action: 'approve' } });
  ad = (await admin('/api/admin/clubs')).data;
  assert.equal(ad.pending.length, 0);
  assert.equal(ad.approved.find((c) => c.name === 'PCC Depok').n, 2, 'B ikut pindah ke PCC Depok');
  // Ubah nama: data pendaftar ikut
  const cim = ad.approved.find((c) => c.name === 'Gardu Cimanggis');
  await admin(`/api/admin/clubs/${cim.id}`, { method: 'POST', body: { action: 'rename', name: 'Gardu Cimanggis Raya' } });
  const regs = (await admin(`/api/admin/tournaments/${tid}/registrants`)).data.registrants;
  assert.equal(regs.find((x) => x.account_name === 'c1').club, 'Gardu Cimanggis Raya');
  assert.equal((await admin(`/api/admin/clubs/${cim.id}`, { method: 'POST', body: { action: 'rename', name: 'pcc depok' } })).status, 409);
  assert.deepEqual((await pub('/api/public/clubs')).data.clubs.map((c) => c.name), ['PCC Depok', 'Gardu Cimanggis Raya', 'PCC Cinere']);
});
