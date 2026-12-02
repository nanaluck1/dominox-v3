// DominoX Online v3 — halaman publik: info turnamen & pendaftaran online
import { api } from './api.js';
import { roomCardHtml, bindRoomImg } from './room.js';
import { openImage, $, esc, toast, fmtDate, rupiah, bindForm, loading, prizeTable, standingsTable, bracketHtml, podiumHtml, seriesTable, bestTable } from './ui.js';

const app = $('app');
bindRoomImg(app);
const MY_KEY = 'dx3.myreg';

// Pendaftaran saya disimpan di HP ini: { [tournamentId]: { id, account } }
function myRegs() { try { return JSON.parse(localStorage.getItem(MY_KEY) || '{}') || {}; } catch { return {}; } }
function saveMyReg(tid, reg) { const all = myRegs(); all[tid] = { id: reg.id, account: reg.account_name }; try { localStorage.setItem(MY_KEY, JSON.stringify(all)); } catch { /* abaikan */ } }
function forgetMyReg(tid) { const all = myRegs(); delete all[tid]; try { localStorage.setItem(MY_KEY, JSON.stringify(all)); } catch { /* abaikan */ } }

const STATUS_PUB = { registration: ['Pendaftaran dibuka', 'st-reg'], ongoing: ['Sedang berjalan', 'st-live'], completed: ['Selesai', 'st-done'] };
const FEE_PUB = { unpaid: 'belum bayar', claimed: 'menunggu verifikasi', paid: 'lunas', waived: 'lunas' };

function badge(t) {
  const s = STATUS_PUB[t.status] || [t.status, ''];
  const full = t.status === 'registration' && t.reg_quota && t.main_count >= t.reg_quota;
  return `<span class="status ${s[1]}">${esc(full ? 'Kuota penuh · daftar cadangan' : s[0])}</span>`;
}

function seriesLine(t) {
  return t.series_name ? `${esc(t.series_name)}${t.series_no ? ' · Seri #' + t.series_no : ''}` : '';
}

const FORMAT_PUB = { group_knockout: 'Fase Grup + Babak Gugur', knockout: 'Babak Gugur', league: 'Liga' };
// Kepala turnamen (beranda & detail): judul, label, info babak berjalan, tombol kirim hasil
function heroHtml(t, { link = false } = {}) {
  const title = link ? `<a href="#/t/${t.id}">${esc(t.name)}</a>` : esc(t.name);
  return `
  <section class="hero">
    ${seriesLine(t) ? `<div class="hero-k">${seriesLine(t)}</div>` : ''}
    <h1 class="hero-t">${title}</h1>
    <div class="hero-chips"><span>${esc(FORMAT_PUB[t.format] || 'Turnamen')}</span>${badge(t)}<span>${t.main_count} pemain</span>${t.play_time ? `<span>Main ${esc(t.play_time)}</span>` : ''}</div>
    <div id="stage"></div>
  </section>`;
}
// Bagian berjudul pita merah
export function psec(title, meta, body, { id = '', fold = false, open = false } = {}) {
  if (fold) return `<details class="psec"${id ? ` id="${id}"` : ''}${open ? ' open' : ''}><summary class="psec-h"><h2>${title}</h2><span>${meta || ''} ⌄</span></summary><div class="psec-b">${body}</div></details>`;
  return `<section class="psec"${id ? ` id="${id}"` : ''}><div class="psec-h"><h2>${title}</h2>${meta ? `<span>${meta}</span>` : ''}</div><div class="psec-b">${body}</div></section>`;
}

// ---------- Beranda ----------
// Turnamen utama: kepala merah + pintasan tab + Laga saya (peserta) + laga babak ini.
// Turnamen lain: daftar ringkas. Lalu Juara Umum Top 5 & kontak panitia.
const SHORT_ICON = {
  bagan: '<path d="M4 5h5v4H4zM4 15h5v4H4zM15 10h5v4h-5zM9 7h3v10H9M12 12h3"/>',
  klasemen: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  peserta: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3 3-5 6-5s6 2 6 5M16 5a3 3 0 010 6M21 20c0-2-1.5-4-4-4.5"/>',
  hadiah: '<path d="M7 4h10v5a5 5 0 01-10 0zM12 14v4M8 20h8M7 6H4a3 3 0 003 4M17 6h3a3 3 0 01-3 4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
};
function shortcutsHtml(t, { ko, gs }) {
  const items = [['bagan', 'Bagan', !!ko], ['klasemen', 'Klasemen', !!gs], ['peserta', 'Peserta', true], ['hadiah', 'Hadiah', true], ['info', 'Info', true]].filter((x) => x[2]);
  return `<div class="shortcuts"><div class="sc-k">Lihat di halaman turnamen</div>
    <nav class="sc-row" style="grid-template-columns:repeat(${items.length},minmax(0,1fr))" aria-label="Pintasan halaman turnamen">${items.map(([k, l]) => `
      <a href="#/t/${t.id}/${k}"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${SHORT_ICON[k]}</svg><span>${l}</span></a>`).join('')}</nav></div>`;
}
// Kartu "Laga saya" versi beranda (ringkas): tombol lapor membuka form di halaman turnamen
function homeLagaHtml(t, r) {
  const j = r.journey || { state: 'registered' }; const n = j.next;
  const needPay = !r.dropped && !r.is_reserve && r.fee_amount > 0 && ['unpaid', 'claimed'].includes(r.fee_status);
  if (j.state === 'play' && n) {
    return `<section class="laga hot" aria-label="Laga saya">
      <div class="lg-top"><span class="lg-k">Laga saya berikutnya</span>${n.mode === 'bo3' ? '<span class="lg-tag">Best of 3</span>' : n.mode === 'two_sets' ? '<span class="lg-tag">2 set</span>' : ''}</div>
      <div class="lg-vs"><div><b>${esc(r.pair ? r.pair.name : r.nickname)}</b><small>Pasangan Anda</small></div><span>VS</span><div class="r"><b>${esc(n.opp)}</b><small>${esc(n.round_name)}</small></div></div>
      ${n.deadline ? `<div class="lg-when">Batas ${esc(fmtDate(n.deadline))} · ${esc(leftText(n.deadline))}</div>` : ''}
      <div class="lg-btns"><a class="btn gold" href="#/t/${t.id}/lapor">${ICON.up} Lapor hasil</a>${j.wa_link ? `<a class="btn alt wa" href="${esc(j.wa_link)}" target="_blank" rel="noopener">Grup WA</a>` : ''}</div>
    </section>`;
  }
  const txt = j.state === 'place' ? `Selamat! Anda <b>Juara ${j.place}</b>.`
    : j.state === 'wait_opp' ? `Lolos ke <b>${esc(j.round_name)}</b>. Menunggu lawan selesai bertanding.`
    : j.state === 'out' ? `Tersingkir di <b>${esc(j.round_name)}</b>. Terima kasih sudah bermain!`
    : j.state === 'registered' ? `Terdaftar sebagai <b>pemain utama nomor ${r.position}</b>.${needPay ? (r.fee_status === 'claimed' ? ' Bukti transfer menunggu verifikasi.' : ` <b class="err-text">Belum bayar</b>, batas ${esc(fmtDate(r.fee_due))}.`) : ''}`
    : esc(JOURNEY[j.state] || '');
  return `<section class="laga" aria-label="Status saya">
    <div class="lg-top"><span class="lg-k">Status saya</span></div>
    <p class="lg-msg">${txt}</p>
    <div class="lg-btns">${needPay && r.fee_status === 'unpaid' ? `<a class="btn" href="#/t/${t.id}">Kirim bukti transfer</a>` : `<a class="btn alt" href="#/t/${t.id}">Detail pendaftaran</a>`}${j.wa_link ? `<a class="btn alt wa" href="${esc(j.wa_link)}" target="_blank" rel="noopener">Grup WA</a>` : ''}</div>
  </section>`;
}
// Laga babak ini (babak gugur) atau klasemen ringkas (fase grup)
function homeStageBlock(t, { ko, gs }, myPair) {
  const isMine = (a, b) => myPair && (a === myPair || b === myPair);
  if (ko) {
    const open = (m) => m && (m.status === 'ready' || m.status === 'waiting');
    const lastR = ko.rounds[ko.rounds.length - 1];
    const cur = ko.rounds.find((r) => r.matches.some(open) || (r === lastR && open(ko.third))) || lastR;
    const ms = [...cur.matches, ...(cur === lastR && ko.third ? [{ ...ko.third, third: true }] : [])].filter((m) => m.a || m.b);
    const row = (m) => {
      const done = isDone(m); const mine = isMine(m.a && m.a.id, m.b && m.b.id);
      return `<div class="hm-row${mine ? ' mine' : ''}">${m.third ? '<small class="hm-tag">Juara 3</small>' : ''}<span class="${m.winner === 'a' ? 'w' : done ? 'l' : ''}">${esc(m.a ? m.a.name : 'menunggu')}</span><b class="sc">${done ? esc(scoreText(m)) : 'vs'}</b><span class="r ${m.winner === 'b' ? 'w' : done ? 'l' : ''}">${esc(m.b ? m.b.name : 'menunggu')}</span></div>`;
    };
    return `<section class="hm-card">
      <div class="hm-h"><b>${ko.complete ? 'Hasil akhir' : esc(cur === lastR && ko.third ? 'Final & Juara 3' : cur.name)}</b><small>${ko.ko_mode === 'bo3' ? 'best of 3' : `${ko.done}/${ko.total} laga`}</small></div>
      ${ko.complete ? `<div class="hm-pod">${podiumHtml(ko)}</div>` : ms.slice(0, 8).map(row).join('')}
      <a class="hm-more" href="#/t/${t.id}/bagan">Lihat semua laga ›</a></section>`;
  }
  if (gs) {
    const q = new Set(((gs.qualification && gs.qualification.qualified) || []).map((x) => x.id));
    return `<section class="hm-card">
      <div class="hm-h"><b>Klasemen grup</b><small>${gs.done}/${gs.total} laga</small></div>
      <div class="hm-groups">${gs.groups.slice(0, 4).map((g) => `<div class="hm-g"><div class="hm-gn">${esc(g.name)}</div>${g.standings.slice(0, 3).map((r) => `
        <div class="hm-st${r.id === myPair ? ' mine' : ''}"><span class="no">${r.rank}</span><span class="nm">${esc(r.name)}${q.has(r.id) ? ' <span class="ok-text">✓</span>' : ''}</span><b>${r.pts}</b></div>`).join('')}</div>`).join('')}</div>
      <a class="hm-more" href="#/t/${t.id}/klasemen">${gs.groups.length > 4 ? `Lihat ${gs.groups.length} grup lengkap ›` : 'Lihat klasemen lengkap ›'}</a></section>`;
  }
  return '';
}

async function renderHome() {
  loading(app);
  const { tournaments } = await api('/api/public/tournaments');
  if (!tournaments.length) {
    app.innerHTML = '<div class="empty card"><b>Belum ada turnamen</b><p class="muted">Pantau terus grup WhatsApp untuk info turnamen berikutnya.</p></div>';
    return;
  }
  const mine = myRegs();
  const feat = tournaments.find((t) => t.featured) || tournaments.find((t) => t.status === 'ongoing') || tournaments.find((t) => t.status === 'registration') || tournaments.find((t) => t.status === 'completed');
  const others = tournaments.filter((t) => t !== feat);
  const [gs, ko, reg] = await Promise.all([
    feat.status === 'registration' ? null : api(`/api/public/tournaments/${feat.id}/groups`).catch(() => null),
    feat.status === 'registration' ? null : api(`/api/public/tournaments/${feat.id}/knockout`).catch(() => null),
    mine[feat.id] ? api(`/api/public/registrants/${mine[feat.id].id}?account=${encodeURIComponent(mine[feat.id].account)}`).then((x) => x.registrant).catch((e) => { if (e.status === 404) forgetMyReg(feat.id); return null; }) : null,
  ]);
  const G = gs && gs.ready && gs.groups.length ? gs : null; const K = ko && ko.exists ? ko : null;
  const slots = feat.reg_quota ? Math.max(0, feat.reg_quota - feat.main_count) : null;
  const wa = feat.contact_wa ? `https://wa.me/${feat.contact_wa}?text=${encodeURIComponent(`Halo panitia ${feat.name}, `)}` : '';
  app.innerHTML = `
    <div class="home-k">${feat.status === 'ongoing' ? 'Sedang berlangsung' : feat.status === 'registration' ? 'Pendaftaran dibuka' : 'Turnamen terakhir'}</div>
    ${heroHtml(feat, { link: true })}
    ${shortcutsHtml(feat, { ko: K, gs: G })}
    ${reg ? homeLagaHtml(feat, reg) : ''}
    ${feat.status === 'registration' && !reg ? `<section class="hm-card hm-reg">
      <div class="hm-h"><b>${feat.main_count}${feat.reg_quota ? '/' + feat.reg_quota : ''} pemain terdaftar</b><small>${feat.fee.on ? 'Biaya minimal ' + esc(rupiah(feat.fee.amount)) : 'Gratis'}</small></div>
      <p>${slots === 0 ? 'Kuota pemain utama penuh. Pendaftar baru masuk daftar cadangan.' : slots ? `Sisa <b>${slots}</b> slot pemain utama. Siapa cepat dia dapat.` : 'Daftar perorangan, pasangan diacak panitia.'}${feat.eligibility ? `<br><small class="muted">${esc(feat.eligibility)}</small>` : ''}</p>
      ${feat.reg_open ? `<a class="btn block" href="#/t/${feat.id}/daftar">${slots === 0 ? 'Daftar cadangan' : 'Daftar sekarang'}</a>` : ''}</section>` : ''}
    ${homeStageBlock(feat, { ko: K, gs: G }, reg && reg.journey ? reg.journey.pair_id : null)}
    ${others.length ? `<div class="home-k">Turnamen lain</div><section class="hm-card hm-list">${others.map((t) => {
      const sl = t.reg_quota ? Math.max(0, t.reg_quota - t.main_count) : null;
      const sub = t.status === 'registration' ? `<span class="c-reg">Pendaftaran dibuka</span> · ${t.main_count}${t.reg_quota ? '/' + t.reg_quota : ''} pemain · ${t.fee.on ? 'min ' + esc(rupiah(t.fee.amount)) : 'gratis'}`
        : t.status === 'ongoing' ? '<span class="c-live">Sedang berjalan</span>' : `<span class="c-done">Selesai</span><span data-champ="${t.id}"></span>`;
      const act = t.status === 'registration' && t.reg_open && !mine[t.id] ? `<a class="btn sm" href="#/t/${t.id}/daftar">${sl === 0 ? 'Cadangan' : 'Daftar'}</a>`
        : `<a class="hm-go" href="#/t/${t.id}">${t.status === 'completed' ? 'Hasil' : mine[t.id] ? 'Saya' : 'Lihat'} ›</a>`;
      return `<div class="hm-li"><div class="hm-lt"><a href="#/t/${t.id}"><b>${esc(t.name)}</b></a><small>${sub}</small></div>${act}</div>`;
    }).join('')}</section>` : ''}
    ${feat.series_id ? '<div id="homeJu"></div>' : ''}
    ${wa || feat.organizer_name ? `<section class="icard contact"><div class="av">${esc((feat.organizer_name || 'P').replace(/[^A-Za-z ]/g, '').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'P')}</div>
      <div class="ct"><b>Panitia${feat.organizer_name ? ' ' + esc(feat.organizer_name) : ''}</b><small>Info turnamen &amp; kendala</small></div>
      ${wa ? `<a class="btn ok" href="${esc(wa)}" target="_blank" rel="noopener">Chat WA</a>` : ''}</section>` : ''}`;
  resetStage();
  if (G) applyGrpStage(G, feat);
  if (K) applyKoStage(K);
  if (!G && !K) setStage(feat.status === 'registration'
    ? { final: true, label: feat.reg_open ? 'Pendaftaran dibuka' : 'Pendaftaran ditutup', sub: feat.starts_at ? `Mulai ${fmtDate(feat.starts_at)}` : '' }
    : { final: true, label: feat.status === 'completed' ? 'Turnamen selesai' : 'Menunggu drawing panitia' }, 'grp');
  // Juara turnamen lain yang sudah selesai
  others.filter((t) => t.status === 'completed').forEach((t) => {
    api(`/api/public/tournaments/${t.id}/knockout`).then((k) => {
      const p = k && k.exists && k.complete && k.podium.find((x) => x.place === 1 && x.pair);
      const el = document.querySelector(`[data-champ="${t.id}"]`); if (p && el) el.textContent = ` · Juara: ${p.pair.name}`;
    }).catch(() => {});
  });
  if (feat.series_id) {
    api(`/api/public/series/${feat.series_id}`).then((sc) => {
      const box = $('homeJu'); if (!box || !sc.list.length) return;
      const s = sc.series;
      box.innerHTML = `<section class="hm-card">
        <div class="hm-h"><b>Juara Umum${s.season_name ? ' · ' + esc(s.season_name) : ''}</b><small>${sc.done}${s.season_size ? ' dari ' + s.season_size : ''} seri</small></div>
        ${sc.list.slice(0, 5).map((p) => `<div class="hm-st"><span class="no${p.rank <= 3 ? ' top' : ''}">${p.rank}</span><span class="nm">${esc(p.name)}</span><b>${p.pts}</b></div>`).join('')}
        <a class="hm-more" href="#/seri/${feat.series_id}">Klasemen lengkap ›</a></section>`;
    }).catch(() => {});
  }
}

// ---------- Detail turnamen: kepala + Laga saya + tab + tombol aksi bawah ----------
const TABS = [['ringkasan', 'Ringkasan'], ['bagan', 'Bagan'], ['klasemen', 'Klasemen'], ['peserta', 'Peserta'], ['hadiah', 'Hadiah'], ['info', 'Info']];
const PAGE = { tid: null, t: null, data: null, gs: null, ko: null, don: null, reg: null, tab: null, myPair: null };
const ICON = {
  clock: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  up: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M5 20h14"/></svg>',
  share: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>',
  search: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
};
const leftText = (iso) => {
  const ms = new Date(iso) - Date.now(); if (ms <= 0) return 'lewat batas';
  const h = Math.floor(ms / 3600e3); const d = Math.floor(h / 24);
  return d ? `sisa ${d} hari ${h % 24} jam` : `sisa ${h} jam ${Math.floor((ms % 3600e3) / 60e3)} mnt`;
};

async function renderTournament(tid, tab = null) {
  // Pindah tab di turnamen yang sama: tanpa memuat ulang halaman
  if (PAGE.tid === tid && PAGE.t && $('tabBody') && tab) { showTab(tab); return; }
  loading(app);
  const [data, gs, ko] = await Promise.all([
    api(`/api/public/tournaments/${tid}/registrants`),
    api(`/api/public/tournaments/${tid}/groups`).catch(() => null),
    api(`/api/public/tournaments/${tid}/knockout`).catch(() => null),
  ]);
  const t = data.tournament;
  Object.assign(PAGE, { tid, t, data, gs: gs && gs.ready && gs.groups.length ? gs : null, ko: ko && ko.exists ? ko : null, don: null, reg: null, myPair: null });
  const mine = myRegs()[tid];
  app.innerHTML = `
  <a class="back" href="#/">← Beranda</a>
  ${heroHtml(t)}
  <div id="laga"></div>
  <nav class="tabs" id="tabs" aria-label="Bagian turnamen">${availableTabs().map(([k, l]) => `<a href="#/t/${tid}/${k}" data-tab="${k}">${l}</a>`).join('')}</nav>
  <div id="tabBody" class="tab-body"></div>
  <div id="actBar" class="act-bar" hidden></div>`;
  document.body.classList.add('has-act');
  resetStage();
  if (PAGE.gs) applyGrpStage(PAGE.gs, t);
  if (PAGE.ko) applyKoStage(PAGE.ko);
  if (!PAGE.gs && !PAGE.ko) setStage(t.status === 'registration'
    ? { final: true, label: t.reg_open ? 'Pendaftaran dibuka' : 'Pendaftaran ditutup', sub: t.starts_at ? `Mulai ${fmtDate(t.starts_at)}` : '' }
    : t.status === 'completed' ? { final: true, label: 'Turnamen selesai' } : { final: true, label: 'Menunggu drawing panitia' }, 'grp');
  if (mine) {
    try { PAGE.reg = (await api(`/api/public/registrants/${mine.id}?account=${encodeURIComponent(mine.account)}`)).registrant; }
    catch (err) { if (err.status === 404) forgetMyReg(tid); }
  }
  PAGE.myPair = PAGE.reg && PAGE.reg.journey ? PAGE.reg.journey.pair_id || null : null;
  renderLaga();
  renderActBar();
  showTab(tab || defaultTab(), { replace: !tab });
}

function availableTabs() {
  return TABS.filter(([k]) => (k !== 'bagan' || PAGE.ko) && (k !== 'klasemen' || PAGE.gs));
}
function defaultTab() {
  const t = PAGE.t;
  if (t.status === 'registration') return 'info';
  if (t.status === 'completed') return 'ringkasan';
  if (PAGE.ko) return 'bagan';
  if (PAGE.gs) return 'klasemen';
  return 'info';
}
function showTab(tab, { replace = false } = {}) {
  if (!availableTabs().some(([k]) => k === tab)) tab = defaultTab();
  PAGE.tab = tab;
  const want = `#/t/${PAGE.tid}/${tab}`;
  if (replace && location.hash !== want) history.replaceState(null, '', want);
  document.querySelectorAll('#tabs a').forEach((a) => {
    const on = a.dataset.tab === tab;
    a.classList.toggle('on', on); if (on) { a.setAttribute('aria-current', 'page'); a.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } else a.removeAttribute('aria-current');
  });
  const box = $('tabBody');
  ({ ringkasan: tabRingkasan, bagan: tabBagan, klasemen: tabKlasemen, peserta: tabPeserta, hadiah: tabHadiah, info: tabInfo })[tab](box);
}
function gotoTab(tab, anchor = null) {
  if (PAGE.tab !== tab) location.hash = `#/t/${PAGE.tid}/${tab}`;
  setTimeout(() => { const el = anchor ? $(anchor) : $('tabs'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60);
}

// ----- Kartu "Laga saya" -----
const JOURNEY = {
  registered: 'Terdaftar. Tunggu drawing pasangan dari panitia.',
  reserve: 'Anda di daftar cadangan. Naik otomatis bila ada pemain utama yang gugur.',
  dropped: 'Pendaftaran tidak aktif.',
  wait_draw: 'Menunggu drawing pasangan & grup dari panitia.',
  wait_group: 'Laga grup Anda sudah selesai. Menunggu laga grup lain selesai.',
  out_group: 'Belum lolos dari fase grup. Terima kasih sudah bermain!',
  done: 'Turnamen selesai. Terima kasih sudah bermain!',
};
function renderLaga() {
  const box = $('laga'); const r = PAGE.reg;
  if (!box) return;
  if (!r) { box.innerHTML = ''; return; }
  const j = r.journey || { state: 'registered' };
  const n = j.next;
  let main;
  if (j.state === 'play' && n) {
    main = `
      <div class="lg-top"><span class="lg-k">Laga saya berikutnya</span>${n.mode === 'bo3' ? '<span class="lg-tag">Best of 3</span>' : n.mode === 'two_sets' ? '<span class="lg-tag">2 set</span>' : ''}</div>
      <div class="lg-vs"><div><b>${esc(r.pair ? r.pair.name : r.nickname)}</b><small>Pasangan Anda</small></div><span>VS</span><div class="r"><b>${esc(n.opp)}</b><small>${esc(n.round_name)}</small></div></div>
      ${n.deadline ? `<div class="lg-dl">${ICON.clock}<span>Batas <b>${esc(fmtDate(n.deadline))}</b></span><b class="lg-left">${esc(leftText(n.deadline))}</b></div>` : ''}
      <div class="lg-btns"><button type="button" class="btn" id="lgReport">${ICON.up} Lapor hasil</button>${j.wa_link ? `<a class="btn alt wa" href="${esc(j.wa_link)}" target="_blank" rel="noopener">Grup WA</a>` : ''}</div>`;
  } else {
    const txt = j.state === 'place' ? `Selamat! Anda <b>Juara ${j.place}</b>.`
      : j.state === 'wait_opp' ? `Lolos ke <b>${esc(j.round_name)}</b>. Menunggu lawan selesai bertanding.`
      : j.state === 'out' ? `Tersingkir di <b>${esc(j.round_name)}</b>. Terima kasih sudah bermain!`
      : j.state === 'registered' ? `Terdaftar sebagai <b>pemain utama nomor ${r.position}</b>.${r.fee_amount > 0 && r.fee_status === 'unpaid' ? ` <b class="err-text">Belum bayar</b> — kirim bukti transfer sebelum ${esc(fmtDate(r.fee_due))}, lewat batas pendaftaran gugur.` : r.fee_status === 'claimed' ? ' Bukti transfer menunggu verifikasi panitia.' : ' Tunggu drawing pasangan dari panitia.'}`
      : esc(JOURNEY[j.state] || '');
    main = `<div class="lg-top"><span class="lg-k">Status saya</span></div>
      <p class="lg-msg">${txt}</p>
      ${j.wa_link ? `<div class="lg-btns"><a class="btn alt wa" href="${esc(j.wa_link)}" target="_blank" rel="noopener">Grup WA</a></div>` : ''}`;
  }
  const needPay = !r.dropped && !r.is_reserve && r.fee_amount > 0 && ['unpaid', 'claimed'].includes(r.fee_status);
  box.innerHTML = `
  <section class="laga${j.state === 'play' ? ' hot' : ''}" aria-label="Laga saya">
    ${main}
    <div class="lg-links"><a href="#" id="lgRoom">Cek setting kamar ›</a><button type="button" class="link-btn" id="lgMore" aria-expanded="${needPay}">Detail pendaftaran ${needPay ? '▴' : '▾'}</button></div>
    <div id="lgDetail"${needPay ? '' : ' hidden'}>${myStatusCard(r, { compact: true })}<div id="repBox"></div></div>
  </section>`;
  bindMineForms(PAGE.tid, myRegs()[PAGE.tid], () => renderTournament(PAGE.tid, PAGE.tab));
  $('lgRoom').onclick = (e) => { e.preventDefault(); gotoTab('info', 'infoRoom'); };
  $('lgMore').onclick = () => {
    const d = $('lgDetail'); d.hidden = !d.hidden; $('lgMore').setAttribute('aria-expanded', String(!d.hidden));
    $('lgMore').textContent = `Detail pendaftaran ${d.hidden ? '▾' : '▴'}`;
    if (!d.hidden && !d.dataset.rep && r.pair && !r.dropped && PAGE.t.status === 'ongoing') {
      d.dataset.rep = 1; import('./report-public.js').then((x) => x.renderReportBox($('repBox'), myRegs()[PAGE.tid])).catch(() => {});
    }
  };
  if ($('lgReport')) $('lgReport').onclick = () => openReport();
}
function openReport() {
  const mine = myRegs()[PAGE.tid]; const n = PAGE.reg && PAGE.reg.journey && PAGE.reg.journey.next;
  if (!mine || !n) return;
  import('./report-public.js').then((x) => x.openReportFor(mine, n.id, () => renderTournament(PAGE.tid, PAGE.tab))).catch((e) => toast(e.message, 5000));
}

// ----- Tombol aksi di bawah layar -----
function renderActBar() {
  const bar = $('actBar'); const t = PAGE.t; const r = PAGE.reg;
  const j = r && r.journey; let html = '';
  if (t.reg_open && !r) {
    const slots = t.reg_quota ? Math.max(0, t.reg_quota - t.main_count) : null;
    html = `<a class="btn act-main" href="#/t/${t.id}/daftar">${slots === 0 ? 'Daftar cadangan' : `Daftar sekarang${slots ? ` · sisa ${slots} slot` : ''}`}</a>`;
  } else if (j && j.state === 'play' && j.next && t.status === 'ongoing') {
    html = `<button type="button" class="btn act-main gold" id="actReport">${ICON.up} Lapor hasil vs ${esc(j.next.opp)}</button>`;
  } else if (t.status === 'completed') {
    html = `<button type="button" class="btn act-main" id="actChamp">Lihat juara</button><button type="button" class="btn alt act-ic" id="actShare" aria-label="Bagikan">${ICON.share}</button>`;
  } else if (t.status === 'ongoing' && !r) {
    html = `<button type="button" class="btn act-main" id="actFind">${ICON.search} Cari tim saya</button><button type="button" class="btn alt act-ic" id="actShare" aria-label="Bagikan">${ICON.share}</button>`;
  }
  bar.hidden = !html; bar.innerHTML = html;
  document.body.classList.toggle('has-act', !!html);
  if ($('actReport')) $('actReport').onclick = openReport;
  if ($('actChamp')) $('actChamp').onclick = () => gotoTab('ringkasan');
  if ($('actFind')) $('actFind').onclick = () => { gotoTab('peserta'); setTimeout(() => { const q = $('pq'); if (q) q.focus(); }, 150); };
  if ($('actShare')) $('actShare').onclick = async () => {
    const url = `${location.origin}/#/t/${t.id}`;
    try { if (navigator.share) { await navigator.share({ title: t.name, url }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(url); toast('Link turnamen disalin.'); } catch { prompt('Salin link turnamen:', url); }
  };
}

// ----- Isi tab -----
const isDone = (m) => ['finished', 'walkover', 'double_wo'].includes(m.status);
function scoreText(m) {
  if (m.status === 'double_wo') return 'WO ganda';
  if (m.status === 'walkover' && m.score_a == null) return 'WO';
  return `${m.score_a ?? '-'} – ${m.score_b ?? '-'}`;
}
function tabRingkasan(box) {
  const t = PAGE.t; const ko = PAGE.ko; const gs = PAGE.gs;
  // Hasil terbaru: gabungan laga grup & babak gugur yang sudah selesai
  const pname = {};
  if (gs) gs.groups.forEach((g) => g.pairs.forEach((p) => { pname[p.id] = p.name; }));
  const latest = [];
  if (gs) gs.groups.forEach((g) => g.matches.forEach((m) => { if (isDone(m)) latest.push({ when: m.finished_at || '', label: g.name, a: pname[m.a] || '?', b: pname[m.b] || '?', m }); }));
  if (ko) [...ko.rounds.flatMap((r) => r.matches.map((m) => ({ ...m, rn: r.name }))), ...(ko.third ? [{ ...ko.third, rn: 'Perebutan Juara 3' }] : [])]
    .forEach((m) => { if (isDone(m) && m.a && m.b && !String(m.note || '').startsWith('Bye')) latest.push({ when: m.finished_at || '', label: m.rn, a: m.a.name, b: m.b.name, m }); });
  latest.sort((x, y) => String(y.when).localeCompare(String(x.when)));
  box.innerHTML = `
    ${ko && ko.complete ? psec('Juara', '', podiumHtml(ko)) : ''}
    ${psec('Hasil terbaru', latest.length ? `${latest.length} laga selesai` : '', latest.length ? `<div class="latest">${latest.slice(0, 6).map((x) => `
      <div class="lt"><small>${esc(x.label)}</small><div class="mrow done"><span class="${x.m.winner === 'a' ? 'w' : ''}">${esc(x.a)}</span><span class="sc">${esc(scoreText(x.m))}</span><span class="${x.m.winner === 'b' ? 'w' : ''}">${esc(x.b)}</span></div></div>`).join('')}</div>` : '<p class="muted">Belum ada laga yang selesai.</p>')}
    <div id="donSum"></div>
    ${t.series_id ? psec('Klasemen Juara Umum', esc(t.series_name || ''), '<div id="juBody"><p class="muted">Memuat…</p></div>', { id: 'ju', fold: true }) : ''}`;
  if (t.series_id) $('ju').addEventListener('toggle', () => { if ($('ju').open && !$('ju').dataset.done) { $('ju').dataset.done = 1; renderSeriesBody(t.series_id, $('juBody')); } });
  loadDon().then((d) => {
    if (!d || !$('donSum') || (!d.settings.open && !d.confirmed.length)) return;
    $('donSum').innerHTML = psec('Hadiah & donasi', esc(rupiah(d.totals.confirmed)), `
      <p style="margin:0 0 8px">Terkumpul <b>${esc(rupiah(d.totals.confirmed))}</b> dari ${d.totals.confirmed_count} donatur.</p>
      ${d.confirmed.length ? `<p class="small muted" style="margin:0 0 8px">Terima kasih: ${d.confirmed.slice(0, 5).map((x) => esc(x.name)).join(', ')}${d.confirmed.length > 5 ? ` dan ${d.confirmed.length - 5} lainnya` : ''}.</p>` : ''}
      <a href="#/t/${PAGE.tid}/hadiah" class="small"><b>Lihat hadiah &amp; semua donatur ›</b></a>`);
  });
}
async function loadDon() {
  if (PAGE.don) return PAGE.don;
  try { PAGE.don = await api(`/api/public/tournaments/${PAGE.tid}/donations`); } catch { PAGE.don = null; }
  return PAGE.don;
}

function tabBagan(box, round = null) {
  const ko = PAGE.ko; if (!ko) { box.innerHTML = ''; return; }
  const open = (m) => m && (m.status === 'ready' || m.status === 'waiting');
  const lastR = ko.rounds[ko.rounds.length - 1];
  const cur = ko.rounds.find((r) => r.matches.some(open) || (r === lastR && open(ko.third))) || lastR;
  const sel = round || PAGE.koRound || cur.round;
  PAGE.koRound = sel;
  const r = ko.rounds.find((x) => x.round === sel) || cur;
  const ms = [...r.matches.map((m) => ({ ...m, rn: r.name })), ...(r === lastR && ko.third ? [{ ...ko.third, rn: 'Perebutan Juara 3' }] : [])]
    .filter((m) => !(String(m.note || '').startsWith('Bye') && !(m.a && m.b)));
  const mineIn = (m) => PAGE.myPair && ((m.a && m.a.id === PAGE.myPair) || (m.b && m.b.id === PAGE.myPair));
  const side = (m, k) => {
    const p = m[k]; const w = isDone(m) && m.winner === k; const l = isDone(m) && m.winner && m.winner !== k;
    const sets = m.sets && m.status === 'finished' ? m.sets.map((x) => x[k === 'a' ? 0 : 1]).join(' ') : '';
    const sc = isDone(m) && m['score_' + k] != null ? m['score_' + k] : m.status === 'walkover' && w ? 'W' : '';
    return `<div class="ko-side${w ? ' w' : ''}${l ? ' l' : ''}"><span class="nm">${p ? esc(p.name) : '<i>menunggu</i>'}${p && p.accounts && p.accounts.length ? `<small>${p.accounts.map(esc).join(' / ')}</small>` : ''}</span>${sets ? `<span class="sets">${esc(sets)}</span>` : ''}<b>${esc(String(sc))}</b></div>`;
  };
  box.innerHTML = `
    ${ko.complete ? psec('Juara', '', podiumHtml(ko)) : ''}
    <div class="chips-row">${ko.rounds.map((x) => `<button type="button" class="chip${x.round === r.round ? ' on' : ''}" data-r="${x.round}">${esc(STEP_SHORT[x.name] || x.name)}</button>`).join('')}
      <button type="button" class="chip img" id="koPic">Gambar bagan</button></div>
    <p class="small muted" style="margin:0">${esc(r.name)}${r === lastR && ko.third ? ' & perebutan Juara 3' : ''}${r.deadline ? ` · batas <b>${esc(fmtDate(r.deadline))}</b>` : ''}${ko.ko_mode === 'bo3' ? ' · best of three' : ''}</p>
    <div class="ko-list">${ms.map((m) => `
      <article class="ko-card${mineIn(m) ? ' mine' : ''}">
        <div class="ko-h"><span>${esc(m.rn)}${m.stage === 'ko' ? ` · Laga ${m.no}` : ''}</span><span class="${isDone(m) ? 'okc' : mineIn(m) ? 'goldc' : ''}">${isDone(m) ? (m.status === 'finished' ? 'Selesai' : m.status === 'walkover' ? 'WO' : 'WO ganda') : mineIn(m) ? 'Laga Anda' : m.status === 'ready' ? 'Siap main' : 'Menunggu'}</span></div>
        ${side(m, 'a')}${side(m, 'b')}
        ${m.note && !String(m.note).startsWith('Laporan') ? `<div class="ko-note">${esc(m.note)}</div>` : ''}
      </article>`).join('') || '<p class="muted">Belum ada laga di babak ini.</p>'}</div>
    <div id="koPicBox"></div>`;
  box.querySelectorAll('[data-r]').forEach((b) => { b.onclick = () => tabBagan(box, Number(b.dataset.r)); });
  $('koPic').onclick = () => {
    $('koPic').disabled = true;
    import('./share-image.js').then(async ({ renderBracket }) => {
      const cv = await renderBracket({ name: PAGE.t.name }, ko);
      openImage(cv.toDataURL('image/png'), { title: 'Bagan babak gugur', download: 'bagan.png' });
    }).catch(() => { $('koPicBox').innerHTML = bracketHtml(ko); }).finally(() => { if ($('koPic')) $('koPic').disabled = false; });
  };
}

function tabKlasemen(box, only = null) {
  const d = PAGE.gs; if (!d) { box.innerHTML = ''; return; }
  PAGE.gOnly = only === undefined ? PAGE.gOnly : only;
  const sel = PAGE.gOnly || null;
  box.innerHTML = `
    <div class="chips-row"><button type="button" class="chip${!sel ? ' on' : ''}" data-g="">Semua grup</button>${d.groups.map((g) => `<button type="button" class="chip${sel === g.name ? ' on' : ''}" data-g="${esc(g.name)}">${esc(g.name.replace(/^Grup /, 'Grup '))}</button>`).join('')}</div>
    <p class="small muted" style="margin:0">${d.groups.length} grup · ${d.done}/${d.total} laga selesai${d.group_mode === 'two_sets' ? ' · 1 putaran 2 set' : ''}</p>
    ${groupsHtml(d, sel)}`;
  box.querySelectorAll('[data-g]').forEach((b) => { b.onclick = () => tabKlasemen(box, b.dataset.g || null); });
}

function tabPeserta(box) {
  const data = PAGE.data; const t = PAGE.t;
  box.innerHTML = `
    <p class="small muted" style="margin:0">${data.main.length}${t.reg_quota ? '/' + t.reg_quota : ''} pemain utama${data.reserve.length ? ` · ${data.reserve.length} cadangan` : ''}</p>
    <input id="pq" type="search" placeholder="Cari nama, akun HGI, klub…" autocomplete="off" class="search">
    <div id="plist"></div>`;
  const draw = () => {
    const q = $('pq').value.trim().toLowerCase();
    const f = (r) => !q || [r.nickname, r.account_name, r.club].some((v) => String(v || '').toLowerCase().includes(q));
    const li = (r, i, pre) => `<li><span class="no">${pre}${i + 1}</span><span class="nm"><b>${esc(r.nickname)}</b><small>${esc(r.account_name)}${r.club ? ' · ' + esc(r.club) : ''}</small></span>${t.fee.on && !pre && r.fee_status !== 'none' && t.status === 'registration' ? `<span class="fee ${r.fee_status}">${esc(FEE_PUB[r.fee_status] || '')}</span>` : ''}</li>`;
    const mains = data.main.map((r, i) => (f(r) ? li(r, i, '') : '')).join('');
    const res = data.reserve.map((r, i) => (f(r) ? li(r, i, 'C') : '')).join('');
    $('plist').innerHTML = (mains ? `<ol class="plist">${mains}</ol>` : `<p class="muted">${q ? 'Tidak ditemukan.' : 'Belum ada pendaftar.'}</p>`)
      + (data.reserve.length ? `<h3 class="h3">Cadangan <small class="muted">${data.reserve.length}</small></h3>${res ? `<ol class="plist">${res}</ol>` : '<p class="muted">Tidak ditemukan.</p>'}` : '')
      + (q && !myRegs()[t.id] && t.status !== 'registration' ? '<p class="small muted">Data pendaftaran (status, laga, lapor hasil) hanya terbuka di HP yang dipakai saat mendaftar. Hubungi panitia bila ganti HP.</p>' : '');
  };
  $('pq').oninput = draw; draw();
}

function tabHadiah(box) {
  box.innerHTML = '<div id="donTab"><p class="muted">Memuat…</p></div>';
  renderDonationSection(PAGE.tid, $('donTab')).then(() => { if ($('donTab') && /Memuat/.test($('donTab').textContent)) $('donTab').innerHTML = '<p class="muted">Belum ada info hadiah.</p>'; });
}

function tabInfo(box) {
  const t = PAGE.t; const ko = PAGE.ko;
  const row = (k, v) => (v ? `<div class="kv"><span>${k}</span><b>${v}</b></div>` : '');
  // Jadwal batas waktu: fase grup + tiap babak gugur (dari bagan, atau dari pengaturan sebelum bagan dibuat)
  const dl = [];
  if (t.format !== 'knockout' && (t.group_deadline || PAGE.gs)) dl.push({ n: 'Fase grup', d: t.group_deadline, now: PAGE.gs && !PAGE.gs.ko_started });
  if (ko) {
    const open = (m) => m && (m.status === 'ready' || m.status === 'waiting');
    const lastR = ko.rounds[ko.rounds.length - 1];
    const cur = ko.rounds.find((r) => r.matches.some(open) || (r === lastR && open(ko.third)));
    ko.rounds.forEach((r) => dl.push({ n: r === lastR && ko.third ? 'Final & Juara 3' : r.name, d: r.deadline, now: r === cur }));
  } else {
    const by = t.ko_deadlines_by_teams || {};
    Object.keys(by).map(Number).sort((a, b) => b - a).forEach((k) => dl.push({ n: k === 2 ? 'Final & Juara 3' : k === 4 ? 'Semifinal' : k === 8 ? 'Perempat final' : `${k} besar`, d: by[k] }));
  }
  const rules = [];
  if (t.report_required) rules.push('Wajib kirim screenshot layar <b>PERHITUNGAN</b> setelah main.');
  rules.push('Batas waktu tidak bisa diganggu gugat. Tim yang sulit bermain di-WO.', 'Bila kedua tim sama-sama sulit main menjadi <b>WO ganda</b> (sama-sama tidak dapat poin).', 'Gangguan aplikasi game boleh diulang melanjutkan skor sebelumnya.', 'Bermain sportif dan saling menghargai.');
  const wa = t.contact_wa ? `https://wa.me/${t.contact_wa}?text=${encodeURIComponent(`Halo panitia ${t.name}, `)}` : '';
  box.innerHTML = `
    ${t.status === 'registration' ? '<div class="flyer-pub" id="flyer"></div>' : ''}
    ${t.description ? `<section class="icard"><p class="pre" style="margin:0">${esc(t.description)}</p></section>` : ''}
    <section class="icard"><h2>Syarat &amp; sistem</h2>
      ${row('Peserta', esc(t.eligibility))}
      ${row('Mulai', t.starts_at ? esc(fmtDate(t.starts_at)) : '')}
      ${row('Kuota', t.reg_quota ? `${t.reg_quota} pemain` : '')}
      ${row('Biaya daftar', t.fee.on ? 'Minimal ' + esc(rupiah(t.fee.amount)) : 'Gratis')}
      ${t.format !== 'knockout' ? row('Fase grup', `${t.group_mode === 'two_sets' ? '1 putaran 2 set' : '1 set rally 7'}${t.ko_size ? ` · ${t.per_group || 2} teratas lolos` : ''}`) : ''}
      ${t.format !== 'league' ? row('Babak gugur', `${t.ko_size ? `${t.ko_size} besar · ` : ''}${t.ko_mode === 'bo3' ? 'best of three' : '1 set rally 7'}`) : ''}
      ${row('Patokan main', esc(t.play_time || ''))}
      ${row('Penyelenggara', esc(t.organizer_name || ''))}
    </section>
    ${dl.length ? `<section class="icard"><h2>Jadwal batas waktu</h2><div class="dl-list">${dl.map((x) => `<div class="dl-it${x.now ? ' now' : ''}"><span>${esc(x.n)}</span><span>${x.d ? `<b>${esc(fmtDate(x.d))}</b>` : '<i>belum ditentukan</i>'}${x.now ? ' · <b class="goldc">sekarang</b>' : ''}</span></div>`).join('')}</div></section>` : ''}
    <div id="infoRoom">${t.room ? roomCardHtml(t.room, t.room_img_url) : ''}</div>
    <section class="icard"><h2>Aturan main</h2><ol class="rules-ol">${rules.map((x) => `<li>${x}</li>`).join('')}</ol></section>
    ${wa || t.organizer_name ? `<section class="icard contact"><div class="av">${esc((t.organizer_name || 'P').replace(/[^A-Za-z ]/g, '').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'P')}</div>
      <div class="ct"><b>Panitia${t.organizer_name ? ' ' + esc(t.organizer_name) : ''}</b><small>Pertanyaan, kendala, laporan kecurangan</small></div>
      ${wa ? `<a class="btn ok" href="${esc(wa)}" target="_blank" rel="noopener">Chat WA</a>` : ''}</section>` : ''}`;
  if ($('flyer')) renderFlyer(t);
}

// Info babak yang sedang berjalan + batas waktunya.
// Data grup & babak gugur dimuat terpisah; babak gugur selalu diutamakan agar info tidak tertukar.
let stageTimer = null;
const STEP_SHORT = { 'Fase Grup': 'Grup', 'Perempat final': '8 Besar', '16 besar': '16 Besar', '32 besar': '32 Besar', Semifinal: 'Semifinal', 'Final & Juara 3': 'Final' };
const stageSrc = { ko: null, grp: null, steps: null };
function resetStage() { stageSrc.ko = null; stageSrc.grp = null; stageSrc.steps = null; stageSrc.hadGroups = false; clearInterval(stageTimer); }
function setStage(st, from = 'grp') {
  stageSrc[from] = st;
  const el = $('stage'); if (!el) return;
  const cur = stageSrc.ko || stageSrc.grp; if (!cur) return;
  const draw = () => {
    let left = '', late = false;
    if (cur.deadline) {
      const ms = new Date(cur.deadline) - Date.now();
      if (ms <= 0) { late = true; left = 'Batas waktu sudah lewat'; }
      else { const h = Math.floor(ms / 3600e3); const d = Math.floor(h / 24); left = `Sisa ${d ? d + ' hari ' : ''}${h % 24} jam${d ? '' : ' ' + Math.floor((ms % 3600e3) / 60e3) + ' menit'}`; }
    }
    const pct = cur.total ? Math.round((cur.done / cur.total) * 100) : 0;
    const steps = stageSrc.steps || [];
    el.innerHTML = `<div class="stage${cur.final ? ' done' : ''}">
      ${steps.length > 1 ? `<ol class="st-steps">${steps.map((x) => `<li class="${x.state}">${esc(STEP_SHORT[x.name] || x.name)}</li>`).join('')}</ol>` : ''}
      <div class="st-head"><small>${cur.final ? 'Status' : 'Babak sekarang'}</small><b>${esc(cur.label)}</b></div>
      ${cur.total ? `<div class="st-bar"><i style="width:${pct}%"></i></div><div class="st-n">${cur.done} dari ${cur.total} laga selesai</div>` : ''}
      ${cur.final ? (cur.sub ? `<div class="st-sub">${esc(cur.sub)}</div>` : '') : `<div class="st-dl${late ? ' late' : ''}${cur.deadline ? '' : ' none'}">
        <span>Batas waktu</span><b>${cur.deadline ? esc(fmtDate(cur.deadline)) : 'Belum ditentukan panitia'}</b>${cur.deadline ? `<em>${left}</em>` : ''}</div>
        ${cur.sub ? `<div class="st-sub">${esc(cur.sub)}</div>` : ''}`}
    </div>`;
  };
  draw();
  const now = el.querySelector('.st-steps .now'); if (now) now.parentNode.scrollLeft = now.offsetLeft - 40;
  clearInterval(stageTimer); if (cur.deadline) stageTimer = setInterval(() => { if (document.body.contains(el)) draw(); else clearInterval(stageTimer); }, 60000);
}

// Flyer: unggahan panitia, atau flyer otomatis digambar di HP (tidak memakai server)
async function renderFlyer(t) {
  const box = $('flyer');
  try {
    let src = t.flyer_url;
    if (!src) {
      const { makeFlyer } = await import('./flyer.js');
      src = (await makeFlyer(t, `${location.origin}/#/t/${t.id}/daftar`)).toDataURL('image/jpeg', 0.85);
    }
    box.innerHTML = `<img src="${esc(src)}" alt="Flyer ${esc(t.name)}">`;
    box.onclick = () => openImage(src, { title: `Flyer ${t.name}`, download: 'flyer.jpg', dark: true });
  } catch { box.remove(); }
}

// Klasemen Juara Umum (dimuat hanya saat dibuka, hemat kuota)
async function renderSeriesBody(sid, box, full = false) {
  try {
    const sc = await api(`/api/public/series/${sid}`);
    const s = sc.series;
    box.innerHTML = `
      <p class="muted small">${full ? '' : `${esc(s.name)}${s.season_name ? ' · ' + esc(s.season_name) : ''} · `}${sc.done}${s.season_size ? ' dari ' + s.season_size : ''} seri selesai</p>
      ${seriesTable(sc)}
      <details class="fold"><summary>Cara hitung poin</summary><ul class="explain small">${sc.explain.map((l) => `<li>${esc(l)}</li>`).join('')}</ul></details>
      ${full ? '' : `<p class="small"><a href="#/seri/${sid}">Buka halaman Juara Umum →</a></p>`}`;
    return sc;
  } catch (e) { box.innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
}

async function renderSeriesPage(sid) {
  app.innerHTML = '<a class="back" href="#/">← Beranda</a><section class="card"><h1 class="t-title" id="juT">Juara Umum</h1><div id="juBody"><p class="muted">Memuat…</p></div></section>';
  const sc = await renderSeriesBody(sid, $('juBody'), true);
  if (sc) $('juT').textContent = `Juara Umum · ${sc.series.name}${sc.series.season_name ? ' ' + sc.series.season_name : ''}`;
}

function applyKoStage(ko) {
  const open = (m) => m && (m.status === 'ready' || m.status === 'waiting');
  const lastR = ko.rounds[ko.rounds.length - 1];
  // Babak berjalan = babak paling awal yang masih punya laga belum selesai (laga Juara 3 dihitung bersama Final)
  const cur = ko.rounds.find((r) => r.matches.some(open) || (r === lastR && open(ko.third)));
  const rname = (r) => (r === lastR && ko.third ? 'Final & Juara 3' : r.name);
  stageSrc.steps = [...(stageSrc.hadGroups ? [{ name: 'Fase Grup', state: 'past' }] : []),
    ...ko.rounds.map((r) => ({ name: rname(r), state: ko.complete || (cur && r.round < cur.round) ? 'past' : r === cur ? 'now' : 'next' }))];
  if (ko.complete) setStage({ final: true, label: 'Turnamen selesai', sub: 'Selamat kepada para juara!' }, 'ko');
  else if (cur) {
    const ms = cur === lastR && ko.third ? [...cur.matches, ko.third] : cur.matches;
    const dl = cur.deadline || (cur === lastR && ko.third && ko.third.deadline) || ms.map((m) => m.deadline).find(Boolean) || null;
    setStage({ label: cur === lastR && ko.third ? 'Final & perebutan Juara 3' : cur.name, done: ms.filter((m) => !open(m)).length, total: ms.length, deadline: dl }, 'ko');
  }
}
// ---------- Grup & jadwal fase grup ----------
function applyGrpStage(d, t) {
  const fold = d.ko_started;
  stageSrc.hadGroups = true;
  if (stageSrc.ko && stageSrc.steps && stageSrc.steps[0].name !== 'Fase Grup') { stageSrc.steps.unshift({ name: 'Fase Grup', state: 'past' }); setStage(stageSrc.ko, 'ko'); }
  if (!fold) {
    const dl = d.groups.flatMap((g) => g.matches).filter((m) => !['finished', 'walkover', 'double_wo'].includes(m.status)).map((m) => m.deadline).find(Boolean)
      || (t && t.group_deadline) || null;
    if (!stageSrc.steps) stageSrc.steps = [{ name: 'Fase Grup', state: 'now' }, { name: 'Babak Gugur', state: 'next' }];
    setStage(d.complete ? { label: 'Fase grup selesai', done: d.done, total: d.total, sub: 'Menunggu panitia membuat bagan babak gugur.' } : { label: 'Fase Grup', done: d.done, total: d.total, deadline: dl }, 'grp');
  }
}
// Isi klasemen grup (beranda & tab Klasemen). only = nama grup yang ditampilkan (null = semua)
function groupsHtml(d, only = null) {
  return `
    ${d.complete ? `<p class="ok-text small"><b>Fase grup selesai.</b> ✓ = lolos ke babak gugur.</p>` : ''}
    <div class="groups pub">${d.groups.filter((g) => !only || g.name === only).map((g) => {
      const name = Object.fromEntries(g.pairs.map((p) => [p.id, p.name]));
      const rounds = [...new Set(g.matches.map((x) => x.round))];
      return `
      <div class="group">
        <div class="gh"><b>${esc(g.name)}</b><small class="muted">${g.matches.filter((x) => ['finished', 'walkover', 'double_wo'].includes(x.status)).length}/${g.matches.length} laga</small></div>
        ${standingsTable(g.standings, { twoSets: d.group_mode === 'two_sets', qualified: d.qualification && d.qualification.qualified })}
        <details class="fold"><summary>Jadwal &amp; hasil</summary>
          ${rounds.map((r) => `<div class="rnd">Putaran ${r}</div>${g.matches.filter((x) => x.round === r).map((x) => {
            const done = ['finished', 'walkover', 'double_wo'].includes(x.status);
            const sc = x.status === 'double_wo' ? 'WO' : x.sets ? x.sets.map((v) => v.join('–')).join(' · ') : `${x.score_a ?? '-'} – ${x.score_b ?? '-'}`;
            return `<div class="mrow${done ? ' done' : ''}"><span class="${x.winner === 'a' ? 'w' : ''}">${esc(name[x.a] || '?')}</span><span class="sc">${done ? esc(sc) : 'vs'}</span><span class="${x.winner === 'b' ? 'w' : ''}">${esc(name[x.b] || '?')}</span></div>${x.note ? `<div class="mnote">${esc(x.note)}</div>` : ''}`;
          }).join('')}`).join('')}
          ${g.matches[0] && g.matches[0].deadline ? `<p class="small muted">Batas waktu fase grup: <b>${esc(fmtDate(g.matches[0].deadline))}</b></p>` : ''}
        </details>
      </div>`;
    }).join('')}</div>
    ${bestTable(d.qualification || d.best_preview, { complete: d.complete })}`;
}

// ---------- Donasi hadiah ----------
async function renderDonationSection(tid, box = $('don')) {
  if (!box) return;
  let d;
  try { d = await api(`/api/public/tournaments/${tid}/donations`); } catch { return; }
  if (!d.settings.open && !d.confirmed.length && !d.pending.length) return;
  const li = (x, i) => `<li><span class="no">${i + 1}</span><span class="nm"><b>${esc(x.name)}</b>${x.from_fee ? '<small>lewat biaya daftar</small>' : ''}</span>${x.amount != null ? `<span class="amt">${esc(rupiah(x.amount))}</span>` : ''}</li>`;
  box.innerHTML = psec('Hadiah &amp; Donatur', esc(rupiah(d.totals.confirmed)), `
    ${d.settings.open ? `<a class="btn block ok" href="#/t/${tid}/donasi">Ikut donasi hadiah</a>` : ''}
    ${prizeTable(d.prize)}
    <p class="small muted">Hadiah menyesuaikan donasi yang terkumpul dan sudah diverifikasi panitia.</p>
    <details class="fold"${d.confirmed.length <= 10 ? ' open' : ''}><summary>Donatur terverifikasi <small class="muted">${d.totals.confirmed_count} · ${esc(rupiah(d.totals.confirmed))}</small></summary>
      ${d.confirmed.length ? `<ol class="plist">${d.confirmed.map(li).join('')}</ol>` : '<p class="muted small">Belum ada.</p>'}</details>
    ${d.pending.length ? `<details class="fold"><summary>Menunggu verifikasi <small class="muted">${d.totals.pending_count}${d.settings.show_amounts ? ' · ' + esc(rupiah(d.totals.pending)) : ''}</small></summary><ol class="plist">${d.pending.map(li).join('')}</ol></details>` : ''}`);
}

async function renderDonate(tid) {
  loading(app);
  const [{ tournament: t }, d] = await Promise.all([api(`/api/public/tournaments/${tid}/registrants`), api(`/api/public/tournaments/${tid}/donations`)]);
  const s = d.settings;
  if (!s.open) { app.innerHTML = `<a class="back" href="#/t/${tid}">← Kembali</a><div class="card empty"><b>Donasi sudah ditutup</b></div>`; return; }
  const mine = myRegs()[tid];
  app.innerHTML = `
  <a class="back" href="#/t/${tid}">← Kembali</a>
  <section class="card">
    <div class="muted small">${esc(t.name)}</div>
    <h1 class="t-title">💝 Donasi Hadiah</h1>
    ${s.info ? `<p class="pre">${esc(s.info)}</p>` : '<p class="muted">Donasi seikhlasnya untuk hadiah para juara. Terima kasih!</p>'}
    <div class="pay-ways">
      ${s.bca ? `<div class="pay-info"><small>BCA</small>${esc(s.bca)}</div>` : ''}
      ${s.dana ? `<div class="pay-info"><small>DANA</small>${esc(s.dana)}</div>` : ''}
      ${s.qris_url ? `<div class="qris-pub"><small>QRIS</small><img src="${esc(s.qris_url)}" alt="QRIS donasi" loading="lazy"></div>` : ''}
    </div>
    <form id="donForm" novalidate>
      <div class="field"><label for="dName">Nama donatur *</label><input id="dName" name="donor_name" maxlength="60" required></div>
      <div class="row2">
        <div class="field"><label for="dAmt">Nominal (Rp) *</label><input id="dAmt" name="amount" type="number" min="1000" step="1000" inputmode="numeric" required placeholder="Mis. 20000"></div>
        <div class="field"><label for="dM">Dikirim lewat</label><select id="dM" name="method">${s.bca ? '<option>BCA</option>' : ''}${s.dana ? '<option>DANA</option>' : ''}${s.qris_url ? '<option>QRIS</option>' : ''}<option>Lainnya</option></select></div>
      </div>
      <div class="field"><label for="dP">Foto bukti transfer <small class="muted">(disarankan)</small></label><input id="dP" name="photo" type="file" accept="image/*"></div>
      <label class="check"><input type="checkbox" name="is_anonymous"><span>Sembunyikan nama saya (tampil sebagai <b>Hamba Allah</b>)</span></label>
      <div class="msg"></div>
      <button class="btn block" type="submit">Kirim Donasi</button>
    </form>
  </section>`;
  if (mine) {
    try { const r = (await api(`/api/public/registrants/${mine.id}?account=${encodeURIComponent(mine.account)}`)).registrant; $('dName').value = r.nickname; } catch { /* abaikan */ }
  }
  bindForm($('donForm'), async (fd) => {
    const amt = Number(fd.get('amount'));
    if (!amt || amt < 1000) throw new Error('Nominal minimal Rp1.000.');
    const body = new FormData();
    for (const k of ['donor_name', 'amount', 'method']) body.set(k, fd.get(k));
    body.set('is_anonymous', $('donForm').is_anonymous.checked ? 'true' : 'false');
    const f = fd.get('photo');
    if (f && f.size) body.set('photo', await shrinkImage(f), 'bukti.jpg');
    if (mine) { body.set('registrant_id', mine.id); body.set('account', mine.account); }
    const res = await fetch(`/api/public/tournaments/${tid}/donate`, { method: 'POST', body });
    const out = await res.json().catch(() => null);
    if (!res.ok || !out || !out.ok) throw new Error((out && out.error) || 'Gagal mengirim donasi.');
    toast('Terima kasih! Donasi Anda menunggu verifikasi panitia.', 4500);
    location.hash = `#/t/${tid}`;
  });
}

// Form kirim bukti transfer di kotak pendaftaran saya
function bindMineForms(tid, mine, reload) {
  const form = $('proofForm');
  if (form) {
    const pa = $('pa'); const fee = Number(pa.dataset.fee);
    pa.oninput = () => { const x = Number(pa.value) - fee; $('paInfo').textContent = x > 0 ? `${rupiah(fee)} biaya daftar + ${rupiah(x)} donasi hadiah 🙏` : x < 0 ? `Minimal ${rupiah(fee)}.` : 'Boleh lebih dari biaya daftar — kelebihannya otomatis jadi donasi hadiah atas nama Anda.'; };
    bindForm(form, async (fd) => {
      const file = fd.get('photo');
      if (!file || !file.size) throw new Error('Pilih foto bukti transfer dulu.');
      const small = await shrinkImage(file);
      const body = new FormData();
      body.set('account', mine.account); body.set('method', fd.get('method')); body.set('amount', fd.get('amount') || ''); body.set('photo', small, 'bukti.jpg');
      const res = await fetch(`/api/public/registrants/${mine.id}/proof`, { method: 'POST', body });
      const out = await res.json().catch(() => null);
      if (!res.ok || !out || !out.ok) throw new Error((out && out.error) || 'Gagal mengunggah bukti.');
      toast('Bukti terkirim. Panitia akan memverifikasi.');
      reload();
    });
  }
}

function myStatusCard(r, { compact = false } = {}) {
  let status; let cls;
  if (r.dropped) { status = r.fee_status === 'expired' ? 'Gugur — tidak membayar sampai batas waktu' : 'Tidak aktif'; cls = 'st-cancel'; }
  else if (r.is_reserve) { status = `Cadangan nomor ${r.position}`; cls = 'st-done'; }
  else { status = `Pemain utama nomor ${r.position}`; cls = 'st-live'; }
  const extra = r.fee_paid_amount ? r.fee_paid_amount - r.fee_amount : 0;
  const paid = !r.dropped && !r.is_reserve && ['paid', 'waived'].includes(r.fee_status)
    ? `<p class="ok-text"><b>${r.fee_status === 'waived' ? 'Bebas biaya daftar.' : r.fee_paid_amount ? `Lunas ${esc(rupiah(r.fee_paid_amount))}` : 'Pembayaran lunas.'}</b>${extra > 0 ? ` (biaya daftar ${esc(rupiah(r.fee_amount))} + donasi hadiah ${esc(rupiah(extra))})` : ''} Terima kasih!</p>` : '';
  const claimedAmt = r.fee_status === 'claimed' && r.fee_paid_amount ? `<p class="small">Nominal yang Anda kirim: <b>${esc(rupiah(r.fee_paid_amount))}</b>${extra > 0 ? ` — termasuk donasi ${esc(rupiah(extra))} 🙏` : ''}</p>` : '';
  const needPay = !r.dropped && !r.is_reserve && r.fee_amount > 0 && ['unpaid', 'claimed'].includes(r.fee_status);
  const payBlock = needPay ? `
    <div class="pay">
      ${r.fee_status === 'claimed'
        ? '<p class="ok-text"><b>Bukti transfer sudah dikirim.</b> Menunggu verifikasi panitia. Anda bisa mengirim ulang bila salah foto.</p>'
        : `<p><b>Bayar minimal ${esc(rupiah(r.fee_amount))}</b> paling lambat <b>${esc(fmtDate(r.fee_due))}</b>. Lewat batas waktu, pendaftaran otomatis gugur dan digantikan cadangan.</p>`}
      ${claimedAmt}
      ${r.fee_reject_note && r.fee_status === 'unpaid' ? `<p class="err-text">Bukti sebelumnya ditolak: ${esc(r.fee_reject_note)}</p>` : ''}
      ${r.pay_info ? `<div class="pay-info">${esc(r.pay_info)}</div>` : ''}
      <form id="proofForm" novalidate>
        <div class="row2">
          <div class="field"><label for="pm">Dibayar lewat</label><select id="pm" name="method"><option>BCA</option><option>DANA</option><option>QRIS</option><option>Lainnya</option></select></div>
          <div class="field"><label for="pp">Foto bukti transfer</label><input id="pp" name="photo" type="file" accept="image/*" required></div>
        </div>
        <div class="field"><label for="pa">Jumlah yang ditransfer</label><input id="pa" name="amount" type="number" inputmode="numeric" min="${r.fee_amount}" step="1000" value="${r.fee_paid_amount || r.fee_amount}" data-fee="${r.fee_amount}">
          <small class="muted" id="paInfo">Boleh lebih dari biaya daftar — kelebihannya otomatis jadi donasi hadiah atas nama Anda.</small></div>
        <div class="msg"></div>
        <button class="btn block" type="submit">Kirim Bukti Transfer</button>
      </form>
    </div>` : '';
  const pairBox = r.pair ? `
    <div class="note ok">
      <div><b>Pasangan Anda:</b> ${esc(r.pair.name)}${r.pair.partner ? ` <small class="muted">(rekan: ${esc(r.pair.partner.nickname)} · ${esc(r.pair.partner.account_name)})</small>` : ''}</div>
      ${r.pair.group_name ? `<div><b>${esc(r.pair.group_name)}</b></div>` : ''}
      ${r.pair.group_wa_link ? `<a class="btn sm" href="${esc(r.pair.group_wa_link)}" target="_blank" rel="noopener">Gabung grup WA ${esc(r.pair.group_name || '')}</a>` : ''}
    </div>` : '';
  const gardu = r.gardu && !r.dropped ? `
    <div class="note">
      Boleh main lewat <b>Gardu PORDI Depok</b> di HGI${r.gardu.id ? ` (ID Gardu ${esc(r.gardu.id)})` : ''} — tidak wajib.
      ${r.gardu.link ? `<a class="btn sm alt" href="${esc(r.gardu.link)}" target="_blank" rel="noopener">Join gardu</a>` : ''}
    </div>` : '';
  if (compact) return `<div class="mine-detail">
    <p style="margin:0 0 4px"><b>${esc(r.nickname)}</b> <span class="muted">${esc(r.account_name)}</span> <span class="status ${cls}">${esc(status)}</span></p>
    ${pairBox}${paid}${payBlock}${gardu}</div>`;
  return `
  <section class="card mine">
    <h2 class="h2">Pendaftaran saya</h2>
    <p style="margin:0 0 4px"><b>${esc(r.nickname)}</b> <span class="muted">${esc(r.account_name)}</span></p>
    <span class="status ${cls}">${esc(status)}</span>
    ${r.is_reserve && !r.dropped ? '<p class="small muted">Cadangan otomatis naik bila ada pemain utama yang gugur. Cadangan belum perlu membayar.</p>' : ''}
    ${pairBox}${paid}${payBlock}${gardu}
  </section>`;
}

// Perkecil foto sebelum diunggah (hemat kuota & penyimpanan)
async function shrinkImage(file, max = 1280) {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((ok) => c.toBlob((b) => ok(b || file), 'image/jpeg', 0.82));
  } catch {
    return file;
  }
}

// ---------- Form pendaftaran ----------
async function renderRegister(tid) {
  loading(app);
  const { tournament: t } = await api(`/api/public/tournaments/${tid}/registrants`);
  if (myRegs()[tid]) { location.replace(`#/t/${tid}`); return; }
  if (!t.reg_open) {
    app.innerHTML = `<a class="back" href="#/t/${tid}">← Kembali</a><div class="card empty"><b>Pendaftaran sudah ditutup</b></div>`;
    return;
  }
  const full = t.reg_quota && t.main_count >= t.reg_quota;
  app.innerHTML = `
  <a class="back" href="#/t/${tid}">← Kembali</a>
  <section class="card">
    <div class="muted small">${seriesLine(t)}</div>
    <h1 class="t-title">${full ? 'Daftar Cadangan' : 'Daftar'} · ${esc(t.name)}</h1>
    <p class="muted small">Daftar perorangan. Pasangan akan diacak oleh panitia.${t.fee.on && !full ? ` Biaya daftar minimal <b>${esc(rupiah(t.fee.amount))}</b> — bukti transfer bisa dilampirkan sekarang atau dikirim setelah terdaftar (batas ${t.fee.hours} jam). Kelebihan bayar otomatis masuk donasi hadiah.` : ''}${t.fee.on && full ? ' Cadangan belum perlu membayar; bayar setelah naik menjadi pemain utama.' : ''}${full ? ' <b>Kuota pemain utama sudah penuh</b> — Anda akan masuk daftar cadangan.' : ''}</p>
    <form id="regForm" novalidate autocomplete="on">
      <div class="field"><label for="rNick">Nama panggilan *</label><input id="rNick" name="nickname" maxlength="40" required autocomplete="nickname"></div>
      <div class="field"><label for="rAcc">Nama akun HGI *</label><input id="rAcc" name="account_name" maxlength="40" required autocomplete="off" autocapitalize="off" spellcheck="false">
        <small>Tulis persis seperti di aplikasi HGI. Dipakai untuk poin Juara Umum.</small></div>
      <div class="field club-f" id="clubF"><span class="lbl">Klub / Gardu *</span>
        <div class="cl-choice" role="radiogroup" aria-label="Klub / Gardu">
          <button type="button" role="radio" aria-checked="false" data-cm="pick">Punya klub</button>
          <button type="button" role="radio" aria-checked="false" data-cm="none">Tidak punya klub</button>
        </div>
        <div id="clPick" hidden>
          <button type="button" class="cl-sel" id="clSel" aria-expanded="false"><span id="clSelTx">Pilih klub / gardu</span><b>▾</b></button>
          <div class="cl-panel" id="clPanel" hidden>
            <input type="search" id="clQ" placeholder="Cari klub…" autocomplete="off" aria-label="Cari klub">
            <div class="cl-list" id="clList" role="listbox"></div>
            <button type="button" class="cl-new-btn" id="clNewBtn">＋ Klub saya belum ada</button>
          </div>
          <div class="cl-new" id="clNew" hidden>
            <label for="clNewIn">Nama klub / gardu baru</label>
            <input id="clNewIn" maxlength="60" autocomplete="off">
            <div id="clSim"></div>
            <small>Klub baru dicek panitia dulu sebelum muncul di daftar pilihan untuk pendaftar lain.</small>
          </div>
        </div>
        <small id="clHint">Pilih "Tidak punya klub" bila belum ikut klub / gardu mana pun — tidak perlu menulis apa-apa.</small>
        <input type="hidden" name="club" id="rClub"><input type="hidden" name="no_club" id="rNoClub">
      </div>
      ${t.eligibility ? `<label class="check elig"><input type="checkbox" name="eligible" value="1" id="rElig"><span>Saya memenuhi syarat: <b>${esc(t.eligibility)}</b></span></label>` : ''}
      ${t.fee.on && !full ? `
      <fieldset class="pay-f"><legend>Bukti transfer (opsional) · minimal ${esc(rupiah(t.fee.amount))}</legend>
        ${t.fee.pay_info ? `<div class="pay-info">${esc(t.fee.pay_info)}</div>` : ''}
        <div class="row2">
          <div class="field"><label for="rPm">Dibayar lewat</label><select id="rPm" name="method"><option>BCA</option><option>DANA</option><option>QRIS</option><option>Lainnya</option></select></div>
          <div class="field"><label for="rPa">Jumlah ditransfer</label><input id="rPa" name="amount" type="number" inputmode="numeric" min="${t.fee.amount}" step="1000" value="${t.fee.amount}"></div>
        </div>
        <small class="muted" id="rPaInfo">Boleh lebih — kelebihannya otomatis jadi donasi hadiah atas nama Anda.</small>
        <div class="field"><label for="rPp">Foto bukti transfer</label><input id="rPp" name="photo" type="file" accept="image/*"><small class="muted">Belum transfer? Kosongkan saja — kirim bukti nanti lewat "Pendaftaran saya".</small></div>
      </fieldset>` : ''}
      <div class="msg"></div>
      <button class="btn block" type="submit">${full ? 'Daftar sebagai Cadangan' : 'Kirim Pendaftaran'}</button>
    </form>
  </section>`;
  const needPay = t.fee.on && !full;
  const clubPick = bindClubPicker();
  if (needPay) $('rPa').oninput = () => { const x = Number($('rPa').value) - t.fee.amount; $('rPaInfo').textContent = x > 0 ? `${rupiah(t.fee.amount)} biaya daftar + ${rupiah(x)} donasi hadiah 🙏` : x < 0 ? `Minimal ${rupiah(t.fee.amount)}.` : 'Boleh lebih — kelebihannya otomatis jadi donasi hadiah atas nama Anda.'; };
  bindForm($('regForm'), async (fd) => {
    const cl = clubPick.value();
    if (!cl) throw new Error('Pilih klub / gardu Anda, atau pilih "Tidak punya klub".');
    const body = { nickname: fd.get('nickname'), account_name: fd.get('account_name'), club: cl.none ? '' : cl.name };
    if (cl.none) body.no_club = '1';
    if (t.eligibility) { if (!fd.get('eligible')) throw new Error(`Pendaftaran ${t.eligibility.charAt(0).toLowerCase() + t.eligibility.slice(1)}. Centang pernyataan bila Anda memenuhi syarat.`); body.eligible = '1'; }
    if (!String(body.nickname || '').trim() || !String(body.account_name || '').trim()) throw new Error('Lengkapi nama panggilan dan akun HGI.');
    let form;
    if (needPay) {
      const photo = fd.get('photo');
      if (photo && photo.size) {
      if (!(Number(fd.get('amount')) >= t.fee.amount)) throw new Error(`Jumlah ditransfer minimal ${rupiah(t.fee.amount)}.`);
      form = new FormData();
      Object.entries(body).forEach(([k, v]) => form.set(k, v));
      form.set('method', fd.get('method')); form.set('amount', fd.get('amount'));
      form.set('photo', await shrinkImage(photo), 'bukti.jpg');
      }
    }
    if (!confirm(`Pastikan nama akun HGI sudah benar:\n\n${String(body.account_name).trim()}\n\nLanjutkan?`)) return;
    const r = await api(`/api/public/tournaments/${tid}/register`, form ? { method: 'POST', form } : { method: 'POST', body });
    saveMyReg(tid, r.registrant);
    toast(r.registrant.is_reserve ? 'Terdaftar sebagai cadangan.' : r.registrant.fee_status === 'claimed' ? 'Pendaftaran berhasil! Bukti transfer menunggu verifikasi panitia.' : r.registrant.fee_status === 'unpaid' ? 'Pendaftaran berhasil! Jangan lupa kirim bukti transfer sebelum batas waktu.' : 'Pendaftaran berhasil!');
    location.hash = `#/t/${tid}`;
  });
}

// Kolom klub/gardu: "Punya klub" → dropdown daftar resmi (+ "Klub saya belum ada" dengan cek nama mirip),
// atau "Tidak punya klub" (tidak perlu menulis apa-apa)
function bindClubPicker() {
  let clubs = []; let mode = null; let picked = null; let typedOk = null;
  const st = { loaded: api('/api/public/clubs').then((d) => { clubs = d.clubs || []; drawList(); }).catch(() => {}) };
  const key = (x) => String(x || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const setMode = (m) => {
    mode = m;
    $('clubF').querySelectorAll('[data-cm]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.cm === m)));
    $('clPick').hidden = m !== 'pick';
    $('clHint').hidden = m === 'pick';
    if (m === 'pick' && !picked) openPanel(true);
  };
  const openPanel = (on) => { $('clPanel').hidden = !on; $('clSel').setAttribute('aria-expanded', String(on)); if (on) { $('clNew').hidden = true; drawList(); setTimeout(() => $('clQ').focus(), 30); } };
  const drawList = () => {
    if (!$('clList')) return;
    const q = key($('clQ').value);
    const hits = clubs.filter((c) => !q || key(c.name).includes(q));
    $('clList').innerHTML = hits.length ? hits.slice(0, 60).map((c) => `<button type="button" role="option" class="cl-it${picked && picked === c.name ? ' on' : ''}" data-n="${esc(c.name)}"><span>${esc(c.name)}</span>${c.n ? `<small>${c.n} pemain</small>` : ''}</button>`).join('')
      : `<p class="small muted cl-empty">${clubs.length ? 'Tidak ditemukan. Pakai "Klub saya belum ada".' : 'Belum ada daftar klub.'}</p>`;
  };
  const choose = (name, isNew = false) => {
    picked = name; typedOk = isNew ? name : null;
    $('clSelTx').textContent = isNew ? `${name} (klub baru)` : name; $('clSel').classList.add('set');
    openPanel(false); $('clNew').hidden = !isNew || !name;
  };
  const checkNew = async () => {
    const v = $('clNewIn').value.replace(/\s+/g, ' ').trim();
    typedOk = null; picked = null;
    if (!v) { $('clSim').innerHTML = ''; return; }
    const exact = clubs.find((c) => key(c.name) === key(v));
    if (exact) { $('clSim').innerHTML = `<div class="cl-sim"><b>Klub ini sudah ada di daftar.</b><button type="button" class="btn sm" data-use="${esc(exact.name)}">Pakai “${esc(exact.name)}”</button></div>`; return; }
    const { similarClubs } = await import('./club-match.js');
    const sim = similarClubs(v, clubs);
    picked = v; typedOk = v;
    $('clSim').innerHTML = sim.length ? `<div class="cl-sim"><b>Mirip klub yang sudah ada.</b> Maksud Anda:
      ${sim.map((c, i) => `<button type="button" class="btn sm${i ? ' alt' : ''}" data-use="${esc(c.name)}">Pakai “${esc(c.name)}”${c.n ? ` <small>${c.n} pemain</small>` : ''}</button>`).join('')}
      <span class="small muted">Bukan? Biarkan nama yang Anda ketik, lalu kirim pendaftaran.</span></div>` : '';
  };
  $('clubF').addEventListener('click', (e) => {
    const m = e.target.closest('[data-cm]'); if (m) { setMode(m.dataset.cm); return; }
    const it = e.target.closest('[data-n]'); if (it) { choose(it.dataset.n); return; }
    const u = e.target.closest('[data-use]'); if (u) { $('clNewIn').value = ''; $('clSim').innerHTML = ''; choose(u.dataset.use); $('clNew').hidden = true; return; }
  });
  $('clSel').onclick = () => openPanel($('clPanel').hidden);
  $('clQ').oninput = drawList;
  $('clNewBtn').onclick = () => { openPanel(false); picked = null; $('clSelTx').textContent = 'Klub baru'; $('clNew').hidden = false; $('clNewIn').value = $('clQ').value; $('clNewIn').focus(); checkNew(); };
  let tm = null; $('clNewIn').oninput = () => { clearTimeout(tm); tm = setTimeout(checkNew, 200); };
  return {
    loaded: st.loaded,
    value: () => (mode === 'none' ? { none: true } : mode === 'pick' && picked ? { name: picked, isNew: typedOk === picked } : null),
  };
}

// ---------- Navigasi ----------
// Verifikasi piagam dari QR: #/piagam/XS1-2026-001
async function renderVerify(no) {
  loading(app);
  let c = null;
  try { c = (await api(`/api/public/cert/${encodeURIComponent(no)}`)).cert; } catch (err) { if (err.status !== 404) throw err; }
  if (!c) {
    app.innerHTML = `<section class="card vf vf-no"><div class="vf-ic">✕</div><h1>Piagam tidak ditemukan</h1>
      <p>Nomor <b>${esc(no)}</b> tidak terdaftar di DominoX. Periksa kembali nomor pada piagam atau hubungi panitia.</p><a class="btn alt" href="#/">Ke beranda</a></section>`;
    return;
  }
  const T = c.tournament;
  app.innerHTML = `<section class="card vf"><div class="vf-ic">✓</div><h1>Piagam asli</h1>
    <p class="muted">Piagam ini diterbitkan melalui DominoX.</p>
    <dl class="vf-dl">
      <dt>Nomor</dt><dd><b>${esc(c.no)}</b></dd>
      <dt>Diberikan kepada</dt><dd><b>${esc(c.name)}</b>${c.partner ? `<small>berpasangan dengan ${esc(c.partner)}</small>` : ''}</dd>
      <dt>Peringkat</dt><dd><b>${esc(c.rank)}</b></dd>
      <dt>Turnamen</dt><dd><b>${esc(T.name)}</b>${T.series_name ? `<small>${esc(T.series_name)}${T.season_name ? ' · ' + esc(T.season_name) : ''}</small>` : ''}</dd>
      ${T.starts_at ? `<dt>Tanggal</dt><dd>${esc(fmtDate(T.starts_at, false))}</dd>` : ''}
      ${T.organizer_name ? `<dt>Penyelenggara</dt><dd>${esc(T.organizer_name)}</dd>` : ''}
    </dl>
    ${T.link ? `<a class="btn" href="#/t/${T.id}">Lihat hasil turnamen</a>` : ''}</section>`;
}

async function route() {
  const hash = location.hash || '#/';
  let m;
  if (!/^#\/t\/[0-9a-f-]{36}(\/(ringkasan|bagan|klasemen|peserta|hadiah|info))?$/.test(hash)) { PAGE.tid = null; document.body.classList.remove('has-act'); }
  try {
    if ((m = hash.match(/^#\/t\/([0-9a-f-]{36})\/daftar$/))) await renderRegister(m[1]);
    else if ((m = hash.match(/^#\/t\/([0-9a-f-]{36})\/donasi$/))) await renderDonate(m[1]);
    else if ((m = hash.match(/^#\/t\/([0-9a-f-]{36})\/lapor$/))) {
      // Dari beranda: buka halaman turnamen lalu langsung form lapor hasil laga berikutnya
      history.replaceState(null, '', `#/t/${m[1]}`);
      await renderTournament(m[1], null);
      if (PAGE.reg && PAGE.reg.journey && PAGE.reg.journey.next) openReport();
      else if ($('laga')) $('laga').scrollIntoView({ block: 'start' });
    }
    else if ((m = hash.match(/^#\/t\/([0-9a-f-]{36})(?:\/(ringkasan|bagan|klasemen|peserta|hadiah|info))?$/))) {
      const same = PAGE.tid === m[1] && $('tabBody');
      await renderTournament(m[1], m[2] || null);
      if (same) return; // pindah tab: posisi gulir tetap
    }
    else if ((m = hash.match(/^#\/seri\/([0-9a-f-]{36})$/))) await renderSeriesPage(m[1]);
    else if ((m = hash.match(/^#\/piagam\/([A-Za-z0-9-]{3,40})$/))) await renderVerify(m[1]);
    else await renderHome();
    window.scrollTo(0, 0);
  } catch (err) {
    app.innerHTML = `<section class="card empty"><b>${err.status === 404 ? 'Turnamen tidak ditemukan' : 'Gagal memuat'}</b><p class="muted">${esc(err.message)}</p><a class="btn" href="#/">Ke beranda</a></section>`;
  }
}
window.addEventListener('hashchange', route);

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').then((r) => r.update()).catch(() => {}));
  // Versi baru aktif → muat ulang sekali agar langsung memakai tampilan terbaru
  const hadSw = !!navigator.serviceWorker.controller; let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadSw && !reloaded) { reloaded = true; location.reload(); } });
}
route();
