import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../public/js/share-text.js';
import { computePrize } from '../src/lib/prize.js';

const t = { name: 'PORDI Depok X-Series #2', series_name: 'PORDI Depok X-Series', series_no: 2, starts_at: '2026-12-12T13:00:00.000Z', play_time: '20.00 WIB', reg_quota: 64,
  fee: { on: true, amount: 10000 }, online: { gardu_on: true, gardu_id: '10000235', gardu_link: 'https://s.topinterface.net/x', play_time: '20.00 WIB', auto_double_wo: true } };

test('teks info pendaftaran tanpa link gardu', () => {
  const s = S.infoText(t, 'https://v3.dominox.my.id/#/t/abc/daftar');
  assert.match(s, /\*PORDI DEPOK X-SERIES #2\*/); assert.match(s, /Seri #2/); assert.match(s, /Rp10\.000/);
  assert.match(s, /64 pemain/); assert.match(s, /#\/t\/abc\/daftar/);
  assert.equal(s.includes('topinterface'), false, 'link gardu tidak ikut di pesan pendaftaran');
  assert.match(s, /Sabtu, 12 Desember 2026, 20\.00 WIB/);
});

test('teks rekap donasi sama dengan pengumuman Xseries #1', () => {
  const amounts = [50000, 50000, 25000, 20000, 50000, 50000, 10000, 20000, 20000, 25250, 100000, 20000, 20000, 50000, 20000, 10000, 20000, 25000, 20000, 30000, 20000, 20000, 10000, 15000, 50000, 50000, 39750, 50000, 20000, 20000];
  const confirmed = amounts.map((a, i) => ({ name: i === 14 ? 'Hamba Allah' : 'D' + i, amount: a }));
  const total = amounts.reduce((x, y) => x + y, 0);
  assert.equal(total, 930000);
  const s = S.donationText(t, { confirmed, pending: [{ name: 'Anang', amount: 50000 }], totals: { confirmed: total, pending: 50000 }, settings: { open: false, show_amounts: true }, prize: computePrize(total, {}) });
  assert.match(s, /Total terverifikasi: Rp930\.000/);
  for (const x of ['Kas PORDI 5% – Rp46.500', 'Juara 1 (40%) – *Rp334.000*', 'Juara 4 (10%) – *Rp83.000*', 'sisa pembulatan Rp2.000']) assert.ok(s.includes(x), x);
  assert.match(s, /Hamba Allah/);
});

test('teks klasemen, jadwal, bagan, juara, pengingat', () => {
  const gs = { complete: true, group_mode: 'single', qualification: { qualified: [{ id: 'p1' }] },
    groups: [{ name: 'Grup 1', pairs: [{ id: 'p1', name: 'Andre / Kiki' }, { id: 'p2', name: 'Capunk / Eddy' }],
      standings: [{ id: 'p1', rank: 1, name: 'Andre / Kiki', pts: 3, won: 1, drawn: 0, lost: 0, diff: 3, accounts: ['AndreHGI', 'KikiHGI'] }, { id: 'p2', rank: 2, name: 'Capunk / Eddy', pts: 0, won: 0, drawn: 0, lost: 1, diff: -3, accounts: [] }],
      matches: [{ round: 1, a: 'p1', b: 'p2', status: 'walkover', score_a: 7, score_b: 0, note: 'WO — Capunk / Eddy tidak bermain', deadline: '2026-12-14T16:59:00.000Z' }] }] };
  const st = S.standingsText(t, gs);
  assert.match(st, /1\. \*Andre \/ Kiki\* ✅ — 3 poin/); assert.match(st, /_AndreHGI \/ KikiHGI_/);
  const sc = S.scheduleText(t, gs, 'Grup 1');
  assert.match(sc, /Andre \/ Kiki \*7-0\* Capunk \/ Eddy \(WO — Capunk \/ Eddy tidak bermain\)/); assert.match(sc, /Senin, 14 Desember 2026, 23\.59 WIB/);
  const ko = { rounds: [{ name: 'Final', deadline: null, matches: [{ a: { name: 'Andre / Kiki' }, b: { name: 'Capunk / Eddy' }, status: 'finished', score_a: 7, score_b: 5 }] }], third: null,
    podium: [{ place: 1, pair: { name: 'Andre / Kiki', accounts: ['AndreHGI', 'KikiHGI'] }, prize: 334000 }, { place: 2, pair: { name: 'Capunk / Eddy', accounts: [] }, prize: 251000 }] };
  assert.match(S.bracketText(t, ko), /\*Final\*\n• Andre \/ Kiki \*7-5\* Capunk \/ Eddy/);
  const ch = S.championsText(t, ko);
  assert.match(ch, /🥇 \*Juara 1\*: Andre \/ Kiki — \*Rp334\.000\*/);
  const rm = S.reminderText(t, { stage: 'group', deadline: '2026-12-14T16:59:00.000Z' });
  assert.match(rm, /PENGINGAT FASE GRUP/); assert.match(rm, /Penghitung kartu: Tidak pakai/); assert.match(rm, /Auto main: Larang/); assert.match(rm, /Wajib kirim screenshot hasil/); assert.equal(/gardu_link|Join gardu|ID gardu/i.test(rm), false, 'gardu tidak diwajibkan'); assert.match(rm, /otomatis \*WO ganda\*/);
  assert.match(rm, /Senin, 14 Desember 2026, 23\.59 WIB/);
});
