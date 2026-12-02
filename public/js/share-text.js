import { roomOf, roomLines, roomShort } from './room.js';
// Penyusun teks pesan WhatsApp DominoX (tanpa DOM — bisa diuji di Node)
// Format WA: *tebal*, _miring_

const DONE = ['finished', 'walkover', 'double_wo'];
const FOOT = '_DOMINOX · Platform Turnamen Domino_';

export function rp(n) { return 'Rp' + Number(n || 0).toLocaleString('id-ID'); }
export function tgl(iso, withTime = true) {
  if (!iso) return '-';
  const d = new Date(iso);
  let s = d.toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  if (withTime) s += ', ' + d.toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }) + ' WIB';
  return s;
}
const head = (t, sub) => `📢 *${String(t.name).toUpperCase()}*${sub ? `\n${sub}` : ''}`;
const seriesLine = (t) => (t.series_name ? `${t.series_name}${t.series_no ? ' · Seri #' + t.series_no : ''}` : '');
const scoreOf = (m) => (m.status === 'double_wo' ? 'WO ganda' : m.sets ? m.sets.map((s) => s.join('-')).join(', ') : `${m.score_a ?? '-'}-${m.score_b ?? '-'}`);

// 1. Info & link pendaftaran (tanpa link gardu — sesuai keputusan)
export function infoText(t, link) {
  const L = [head(t, seriesLine(t)), ''];
  if (t.starts_at) L.push(`🗓️ Mulai: *${tgl(t.starts_at)}*`);
  if (t.play_time) L.push(`⏰ Patokan main: ${t.play_time}`);
  if (t.reg_quota) L.push(`👥 Kuota: *${t.reg_quota} pemain* (siapa cepat dia dapat, sisanya cadangan)`);
  L.push(`💳 Biaya daftar: *${t.fee && t.fee.on ? rp(t.fee.amount) : 'Gratis'}*`);
  if ((t.online || {}).eligibility) L.push(`✅ *${t.online.eligibility}*`);
  L.push('🎲 Daftar perorangan, pasangan diacak panitia.');
  const rules = roomShort(roomOf(t.online || {}));
  if (rules) L.push(`⚙️ Setting kamar: *${rules}*`);
  if ((t.online || {}).report_required ?? true) L.push('📷 Wajib kirim screenshot hasil tanding.');
  if (t.description) L.push('', t.description);
  L.push('', '📝 *Daftar di sini:*', link, '', FOOT);
  return L.join('\n');
}

// 2. Klasemen grup (dengan akun HGI)
export function standingsText(t, gs, groupName = null) {
  const groups = gs.groups.filter((g) => !groupName || g.name === groupName);
  const q = new Set(((gs.qualification && gs.qualification.qualified) || []).map((x) => x.id));
  const L = [head(t, `Klasemen ${groupName || 'Fase Grup'}${gs.complete ? ' — final' : ' sementara'}`)];
  for (const g of groups) {
    L.push('', `*${g.name}*`);
    g.standings.forEach((r) => {
      L.push(`${r.rank}. *${r.name}*${q.has(r.id) ? ' ✅' : ''} — ${r.pts} poin (${r.won}M ${gs.group_mode === 'two_sets' ? r.drawn + 'S ' : ''}${r.lost}K, ${r.diff > 0 ? '+' : ''}${r.diff})`);
      if (r.accounts && r.accounts.length) L.push(`    _${r.accounts.join(' / ')}_`);
    });
  }
  const bq = gs.qualification || gs.best_preview;
  if (!groupName && bq && bq.best_needed && bq.best_candidates && bq.best_candidates.length) {
    L.push('', `*Peringkat ${bq.per_group + 1} terbaik* (${bq.best_needed} lolos${gs.complete ? '' : ', sementara'})`);
    bq.best_candidates.forEach((c, i) => L.push(`${i + 1}. ${c.name} _(${c.group})_ — ${c.pts} poin, ${c.diff > 0 ? '+' : ''}${c.diff}, masuk ${c.scored}${gs.complete && c.qualified ? ' ✅' : ''}`));
    if (bq.uneven) L.push(`_Grup ${bq.dropped.map((x) => x.group.replace(/^Grup /, '')).join(', ')} lebih besar: hasil melawan juru kunci tidak dihitung._`);
  }
  if (gs.complete) L.push('', '✅ = lolos ke babak gugur');
  L.push('', FOOT);
  return L.join('\n');
}

// 3. Jadwal & hasil fase grup
export function scheduleText(t, gs, groupName = null) {
  const groups = gs.groups.filter((g) => !groupName || g.name === groupName);
  const L = [head(t, `Jadwal & Hasil ${groupName || 'Fase Grup'}`)];
  for (const g of groups) {
    const nm = Object.fromEntries(g.pairs.map((p) => [p.id, p.name]));
    L.push('', `*${g.name}*`);
    let r0 = null;
    g.matches.forEach((m) => {
      if (m.round !== r0) { r0 = m.round; L.push(`_Putaran ${m.round}_`); }
      const done = DONE.includes(m.status);
      L.push(`• ${nm[m.a] || '?'} ${done ? `*${scoreOf(m)}*` : 'vs'} ${nm[m.b] || '?'}${m.note ? ` (${m.note})` : ''}`);
    });
  }
  const dl = (groups[0] && groups[0].matches[0] && groups[0].matches[0].deadline) || null;
  if (dl) L.push('', `⏳ Batas waktu fase grup: *${tgl(dl)}*`);
  L.push('', FOOT);
  return L.join('\n');
}

// 4. Bagan babak gugur
export function bracketText(t, ko) {
  const L = [head(t, 'Bagan Babak Gugur')];
  const line = (m) => {
    const a = m.a ? m.a.name : '—'; const b = m.b ? m.b.name : '—';
    if (m.note && m.note.startsWith('Bye')) return `• ${m.a ? a : b} _(bye)_`;
    const st = m.sets && m.sets.length && m.status === 'finished' ? ` _(${m.sets.map((x) => x.join('-')).join(', ')})_` : '';
    return `• ${a} ${DONE.includes(m.status) ? `*${m.status === 'double_wo' ? 'WO ganda' : m.score_a != null ? `${m.score_a}-${m.score_b}` : 'WO'}*` : 'vs'} ${b}${st}`;
  };
  if (ko.ko_mode === 'bo3') L.push('_Sistem: best of three (menang 2 set)_');
  ko.rounds.forEach((r) => {
    L.push('', `*${r.name}*${r.deadline ? ` _(batas ${tgl(r.deadline)})_` : ''}`);
    r.matches.forEach((m) => L.push(line(m)));
  });
  if (ko.third) L.push('', '*Perebutan Juara 3*', line(ko.third));
  L.push('', FOOT);
  return L.join('\n');
}

// 5. Juara & hadiah
export function championsText(t, ko) {
  const medal = ['🥇', '🥈', '🥉'];
  const L = [`🏆 *JUARA ${String(t.name).toUpperCase()}*`, ''];
  ko.podium.filter((p) => p.pair).forEach((p) => {
    L.push(`${medal[p.place - 1] || '🏅'} *Juara ${p.place}*: ${p.pair.name}${p.prize ? ` — *${rp(p.prize)}*` : ''}`);
    if (p.pair.accounts && p.pair.accounts.length) L.push(`    _${p.pair.accounts.join(' / ')}_`);
  });
  L.push('', 'Selamat kepada para juara dan terima kasih untuk semua peserta & donatur! 🙏', '', FOOT);
  return L.join('\n');
}

// 6. Rekap donasi & hadiah (anonim = Hamba Allah)
export function donationText(t, d) {
  const L = [head(t, 'Rekap Donasi Hadiah'), '', '💝 *DONASI TERVERIFIKASI*'];
  d.confirmed.forEach((x, i) => L.push(`${i + 1}. ${x.name}${x.amount != null ? ` – ${rp(x.amount)}` : ''}`));
  if (!d.confirmed.length) L.push('_Belum ada_');
  L.push(`✅ *Total terverifikasi: ${rp(d.totals.confirmed)}*`);
  if (d.pending.length) {
    L.push('', '⏳ *MENUNGGU VERIFIKASI*');
    d.pending.forEach((x, i) => L.push(`${i + 1}. ${x.name}${x.amount != null ? ` – ${rp(x.amount)}` : ''}`));
    if (d.settings.show_amounts) L.push(`⏳ *Total menunggu: ${rp(d.totals.pending)}*`);
  }
  const p = d.prize;
  if (p.deductions.length) {
    L.push('', `➖ *POTONGAN* (dari ${rp(p.total)})`);
    p.deductions.forEach((x) => L.push(`• ${x.label}${x.mode === 'pct' ? ` ${x.value}%` : ''} – ${rp(x.amount)}`));
  }
  L.push('', `🏆 *HADIAH* (dana hadiah ${rp(p.net)})`);
  p.items.forEach((i) => L.push(`• ${i.label} (${i.pct}%) – *${rp(i.amount)}*`));
  if (p.rest) L.push(`_Dibulatkan per ${rp(p.round)}; sisa pembulatan ${rp(p.rest)}._`);
  if (d.settings.open) L.push('', 'Donasi masih dibuka, seikhlasnya 🙏');
  L.push('', 'Terima kasih untuk seluruh donatur! 🙏', '', FOOT);
  return L.join('\n');
}

// 7. Pengingat batas waktu (tanggal otomatis dari pengaturan)
export function reminderText(t, { stage, roundName = null, deadline }) {
  const on = t.online || {};
  const what = stage === 'group' ? 'FASE GRUP' : String(roundName || 'BABAK GUGUR').toUpperCase();
  const L = [`⏰ *PENGINGAT ${what}*`, `*${t.name}*`, ''];
  L.push(`Batas waktu: *${tgl(deadline)}*`, '');
  L.push('Mohon segera selesaikan pertandingan sebelum batas waktu. Ketentuan:');
  if (stage !== 'group' && t.ko_mode === 'bo3') L.push('• Sistem *best of three*: menang 2 set lebih dulu; set 3 hanya bila 1–1. Kirim screenshot *tiap set*.');
  L.push('• *Setting kamar HGI:*'); roomLines(roomOf(on)).forEach((x) => L.push(`   ▫️ ${x}`));
  if (on.report_required ?? true) L.push('• *Wajib kirim screenshot hasil* (layar PERHITUNGAN) lewat halaman turnamen → "Pendaftaran saya" → Lapor hasil.');
  L.push(`• Patokan main ${on.play_time || '20.00 WIB'} atau sesuai kesepakatan peserta.`);
  L.push('• Batas waktu tidak bisa diganggu gugat. Tim yang sulit bermain di-WO; bila kedua tim sama-sama sulit main jadi *WO ganda* (sama-sama tidak dapat poin).');
  if (on.auto_double_wo) L.push('• Pertandingan yang belum ada hasil saat batas waktu otomatis *WO ganda*.');
  L.push('• Gangguan aplikasi game boleh diulang melanjutkan skor sebelumnya.', '• Bermain sportif dan saling menghargai 🤝', '', FOOT);
  return L.join('\n');
}

// 8. Klasemen Juara Umum seri
export const PLACE_SHORT = { j1: 'J1', j2: 'J2', j3: 'J3', j4: 'J4', qf: '8B', r16: '16B', play: 'Ikut' };
export function seriesText(sc, { top = 20, explain = true } = {}) {
  const s = sc.series;
  const L = [`🏅 *KLASEMEN JUARA UMUM*`, `*${s.name}*${s.season_name ? ' · ' + s.season_name : ''}`,
    `Seri selesai: ${sc.done}${s.season_size ? ' dari ' + s.season_size : ''}`, ''];
  sc.list.slice(0, top).forEach((p) => {
    const flag = !p.eligible ? (p.wo_blocked ? ' ⛔' : ' ⏳') : '';
    L.push(`${p.rank}. *${p.name}* — *${p.pts}* poin (${p.events}×)${flag}`);
  });
  if (sc.list.length > top) L.push(`… dan ${sc.list.length - top} pemain lain`);
  if (sc.list.some((p) => !p.eligible)) L.push('', `⏳ = belum memenuhi minimal ikut${sc.cfg.wo_limit ? ' · ⛔ = melewati batas kalah WO' : ''}`);
  if (sc.fund) {
    L.push('', `💰 *Dana ${sc.cfg.fund || 'Juara Umum'}: ${rp(sc.fund)}*`);
    sc.champions.forEach((c, i) => L.push(`${['🥇', '🥈', '🥉'][i]} ${c.name} (${c.pct}%) — ${rp(c.amount)}`));
  }
  if (explain && sc.explain && sc.explain.length) { L.push('', '📌 *Sistem poin*'); sc.explain.forEach((x) => L.push('• ' + x)); }
  L.push('', FOOT);
  return L.join('\n');
}

// 9. Daftar peserta (tanpa status bayar)
export function participantsText(t, list, link) {
  const L = [head(t, seriesLine(t)), '', `👥 *DAFTAR PESERTA* — ${list.main.length}${t.reg_quota ? '/' + t.reg_quota : ''} pemain utama`];
  list.main.forEach((r, i) => L.push(`${i + 1}. ${r.nickname} — _${r.account_name}_${r.club ? ' · ' + r.club : ''}`));
  if (list.reserve.length) { L.push('', `🔁 *CADANGAN* (${list.reserve.length})`); list.reserve.forEach((r, i) => L.push(`C${i + 1}. ${r.nickname} — _${r.account_name}_${r.club ? ' · ' + r.club : ''}`)); }
  L.push('', 'Mohon cek nama & akun HGI. Bila ada yang salah, hubungi panitia.');
  if (link && t.status === 'registration') L.push('', '📝 Daftar / cek status:', link);
  L.push('', FOOT);
  return L.join('\n');
}

// 10. Hasil drawing: pasangan per grup
export function drawingText(t, ds) {
  const L = [head(t, seriesLine(t)), '', '🎲 *HASIL DRAWING*'];
  const line = (p, i) => `${i + 1}. *${p.name}* — _${p.players.map((x) => x.account_name).join(' / ')}_`;
  if (ds.groups.length) {
    ds.groups.forEach((g) => { L.push('', `📌 *${g.name.toUpperCase()}*`); ds.pairs.filter((p) => p.group_id === g.id).forEach((p, i) => L.push(line(p, i))); });
  } else {
    L.push('', '*Daftar pasangan:*'); ds.pairs.forEach((p, i) => L.push(line(p, i)));
  }
  if (ds.group_deadline) L.push('', `⏳ Batas fase grup: *${tgl(ds.group_deadline)}*`);
  L.push('', 'Link grup WA dikirim ke masing-masing peserta lewat halaman "Pendaftaran saya".', '', FOOT);
  return L.join('\n');
}
