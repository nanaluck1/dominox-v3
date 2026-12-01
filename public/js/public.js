// DominoX Online v3 — halaman publik: info turnamen & pendaftaran online
import { api } from './api.js';
import { $, esc, toast, fmtDate, rupiah, bindForm, loading, prizeTable, standingsTable, bracketHtml, podiumHtml, seriesTable } from './ui.js';

const app = $('app');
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

// ---------- Beranda: daftar turnamen ----------
async function renderHome() {
  loading(app);
  const { tournaments } = await api('/api/public/tournaments');
  if (!tournaments.length) {
    app.innerHTML = '<div class="empty card"><b>Belum ada turnamen</b><p class="muted">Pantau terus grup WhatsApp untuk info turnamen berikutnya.</p></div>';
    return;
  }
  const mine = myRegs();
  // Turnamen utama di beranda: bagan / klasemen / donatur langsung terlihat tanpa klik
  const feat = tournaments.find((t) => t.status === 'ongoing') || tournaments.find((t) => t.status === 'completed') || tournaments.find((t) => t.status === 'registration');
  app.innerHTML = tournaments.map((t) => {
    const slots = t.reg_quota ? Math.max(0, t.reg_quota - t.main_count) : null;
    // Turnamen utama yang sedang berjalan/selesai: cukup judul + info babak & batas waktu; isi lengkap tampil di bawahnya
    if (feat && feat.id === t.id && t.status !== 'registration') {
      return `
    <article class="card t-card pub-card">
      <div class="t-top"><div><div class="muted small">${seriesLine(t)}</div><h3><a href="#/t/${t.id}">${esc(t.name)}</a></h3></div>${badge(t)}</div>
      <div id="stage"></div>
    </article><div id="mine"></div><div id="ko"></div><div id="grp"></div><div id="don"></div>`;
    }
    return `
    <article class="card t-card pub-card">
      <div class="t-top"><div><div class="muted small">${seriesLine(t)}</div><h3>${esc(t.name)}</h3></div>${badge(t)}</div>
      <dl class="t-meta">
        <div><dt>Mulai</dt><dd>${esc(fmtDate(t.starts_at))}</dd></div>
        <div><dt>Peserta</dt><dd>${t.main_count}${t.reg_quota ? '/' + t.reg_quota + ' pemain' : ' pemain'}${t.reserve_count ? ` <small class="muted">+${t.reserve_count} cadangan</small>` : ''}</dd></div>
        <div><dt>Biaya daftar</dt><dd>${t.fee.on ? 'Minimal ' + esc(rupiah(t.fee.amount)) : 'Gratis'}</dd></div>
      </dl>
      ${t.reg_open && slots !== null ? `<p class="small muted" style="margin:10px 0 0">${slots ? `Sisa <b>${slots}</b> slot pemain utama. Siapa cepat dia dapat.` : 'Kuota pemain utama penuh. Pendaftar baru masuk daftar cadangan.'}</p>` : ''}
      <div class="t-actions">
        ${t.reg_open && !mine[t.id] ? `<a class="btn" href="#/t/${t.id}/daftar">${slots === 0 ? 'Daftar Cadangan' : 'Daftar Sekarang'}</a>` : ''}
        ${t.status === 'ongoing' ? `<a class="btn ok" href="#/t/${t.id}">📊 Klasemen &amp; bagan</a>` : t.status === 'completed' ? `<a class="btn ok" href="#/t/${t.id}">🏆 Hasil &amp; juara</a>` : ''}
        ${mine[t.id] ? `<a class="btn${t.status === 'ongoing' || t.status === 'completed' ? ' alt' : ''}" href="#/t/${t.id}">Status pendaftaran saya</a>` : ''}
        ${t.status === 'registration' || !mine[t.id] ? `<a class="btn alt" href="#/t/${t.id}">Lihat peserta</a>` : ''}
      </div>
    </article>${feat && feat.id === t.id ? '<div id="ko"></div><div id="grp"></div><div id="don"></div>' : ''}`;
  }).join('');
  if (feat) {
    if (feat.status !== 'registration') {
      if (mine[feat.id]) renderMine(feat.id, mine[feat.id]);
      renderKnockoutPublic(feat.id, feat.name); renderGroups(feat.id);
    }
    renderDonationSection(feat.id);
  }
}

// ---------- Detail turnamen: info, status saya, daftar peserta ----------
async function renderTournament(tid) {
  loading(app);
  const data = await api(`/api/public/tournaments/${tid}/registrants`);
  const t = data.tournament;
  const mine = myRegs()[tid];
  app.innerHTML = `
  <a class="back" href="#/">← Semua turnamen</a>
  ${t.status === 'registration' ? '<div class="flyer-pub" id="flyer"></div>' : ''}
  <section class="card">
    <div class="t-top"><div><div class="muted small">${seriesLine(t)}</div><h1 class="t-title">${esc(t.name)}</h1></div>${badge(t)}</div>
    <dl class="t-meta">
      <div><dt>Mulai</dt><dd>${esc(fmtDate(t.starts_at))}</dd></div>
      ${t.play_time ? `<div><dt>Jam main</dt><dd>${esc(t.play_time)}</dd></div>` : ''}
      ${t.group_deadline ? `<div><dt>Batas fase grup</dt><dd>${esc(fmtDate(t.group_deadline))}</dd></div>` : ''}
      <div><dt>Biaya daftar</dt><dd>${t.fee.on ? 'Minimal ' + esc(rupiah(t.fee.amount)) : 'Gratis'}</dd></div>
    </dl>
    ${t.description ? `<p class="pre">${esc(t.description)}</p>` : ''}
    ${rulesList(t).length ? `<details class="fold"><summary>📋 Aturan main</summary><ul class="rules">${rulesList(t).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}
    ${t.reg_open && !mine ? `<div class="t-actions"><a class="btn block" href="#/t/${tid}/daftar">${t.reg_quota && t.main_count >= t.reg_quota ? 'Daftar Cadangan' : 'Daftar Sekarang'}</a></div>` : ''}
    <div id="stage"></div>
  </section>
  <div id="ko"></div>
  <div id="mine"></div>
  <div id="grp"></div>
  <div id="don"></div>
  <section class="card">
    <div class="page-head"><h2 class="h2">Pemain utama <small class="muted">${data.main.length}${t.reg_quota ? '/' + t.reg_quota : ''}</small></h2></div>
    <input id="pq" type="search" placeholder="Cari nama atau akun HGI…" autocomplete="off" class="search">
    <div id="plist"></div>
  </section>
  ${t.series_id ? `<details class="card fold top" id="ju"><summary class="h2">🏅 Klasemen Juara Umum</summary><div id="juBody"><p class="muted">Memuat…</p></div></details>` : ''}`;
  if (t.series_id) $('ju').addEventListener('toggle', () => { if ($('ju').open && !$('ju').dataset.done) { $('ju').dataset.done = 1; renderSeriesBody(t.series_id, $('juBody')); } });
  const drawList = () => {
    const q = $('pq').value.trim().toLowerCase();
    const f = (r) => !q || [r.nickname, r.account_name, r.domicile, r.club].some((v) => String(v || '').toLowerCase().includes(q));
    const li = (r, i, pre) => `<li><span class="no">${pre}${i + 1}</span><span class="nm"><b>${esc(r.nickname)}</b><small>${esc(r.account_name)}${r.club ? ' · ' + esc(r.club) : ''}${r.domicile ? ' · ' + esc(r.domicile) : ''}</small></span>${t.fee.on && !pre && r.fee_status !== 'none' ? `<span class="fee ${r.fee_status}">${esc(FEE_PUB[r.fee_status] || '')}</span>` : ''}</li>`;
    const mains = data.main.map((r, i) => (f(r) ? li(r, i, '') : '')).join('');
    const res = data.reserve.map((r, i) => (f(r) ? li(r, i, 'C') : '')).join('');
    $('plist').innerHTML = (mains ? `<ol class="plist">${mains}</ol>` : `<p class="muted">${q ? 'Tidak ditemukan.' : 'Belum ada pendaftar.'}</p>`)
      + (data.reserve.length ? `<h3 class="h3">Cadangan <small class="muted">${data.reserve.length}</small></h3>${res ? `<ol class="plist">${res}</ol>` : '<p class="muted">Tidak ditemukan.</p>'}` : '');
  };
  $('pq').oninput = drawList;
  drawList();
  if (mine) renderMine(tid, mine);
  if ($('flyer')) renderFlyer(t);
  renderDonationSection(tid);
  renderGroups(tid);
  renderKnockoutPublic(tid);
}

// Info babak yang sedang berjalan + batas waktunya (berganti otomatis saat babak berikutnya mulai)
let stageTimer = null;
function setStage(st) {
  const el = $('stage'); if (!el) return;
  const draw = () => {
    let left = '';
    if (st.deadline) {
      const ms = new Date(st.deadline) - Date.now();
      if (ms <= 0) left = '<span class="late">Batas waktu sudah lewat</span>';
      else { const h = Math.floor(ms / 3600e3); const d = Math.floor(h / 24); left = `sisa <b>${d ? d + ' hari ' : ''}${h % 24} jam${d ? '' : ' ' + Math.floor((ms % 3600e3) / 60e3) + ' menit'}</b>`; }
    }
    el.innerHTML = `<div class="stage">
      <div class="st-row"><span>⏳ Sedang berjalan</span><b>${esc(st.label)}</b>${st.total ? `<span class="st-n">${st.done}/${st.total} laga</span>` : ''}</div>
      ${st.deadline ? `<div class="st-row"><span>📅 Batas waktu</span><b>${esc(fmtDate(st.deadline))}</b></div><div class="st-left">${left}</div>` : st.sub ? `<div class="st-left">${esc(st.sub)}</div>` : ''}
    </div>`;
  };
  draw();
  clearInterval(stageTimer); if (st.deadline) stageTimer = setInterval(() => { if (document.body.contains(el)) draw(); else clearInterval(stageTimer); }, 60000);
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
    box.onclick = () => { const w = window.open(); if (w) { w.document.write(`<title>Flyer</title><body style="margin:0;background:#111"><img src="${src}" style="width:100%;display:block">`); } };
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

async function renderKnockoutPublic(tid, tname = null) {
  let ko;
  try { ko = await api(`/api/public/tournaments/${tid}/knockout`); } catch { return; }
  if (!ko.exists) return;
  const cur = ko.rounds.find((r) => r.matches.some((m) => m.status === 'ready' || m.status === 'waiting'));
  if (ko.complete) setStage({ label: '🏆 Turnamen selesai', sub: 'Lihat juara & bagan di bawah.' });
  else if (cur) {
    const last = cur === ko.rounds[ko.rounds.length - 1];
    const ms = last && ko.third ? [...cur.matches, ko.third] : cur.matches;
    setStage({ label: last && ko.third ? 'Final & perebutan Juara 3' : cur.name, done: ms.filter((m) => !['ready', 'waiting'].includes(m.status)).length, total: ms.length, deadline: cur.deadline });
  }
  $('ko').innerHTML = `
  ${ko.complete ? `<section class="card"><h2 class="h2">🏆 Juara</h2>${podiumHtml(ko)}</section>` : ''}
  <section class="card"><div class="page-head"><h2 class="h2">Babak Gugur <small class="muted">${ko.done}/${ko.total} laga</small></h2></div>
    <div class="seg" role="tablist"><button type="button" class="chip on" data-bv="img">🖼️ Bracket</button><button type="button" class="chip" data-bv="list">📋 Daftar</button></div>
    <div id="koImg" class="br-wrap"><p class="muted small">Menyiapkan gambar bracket…</p></div>
    <div id="koList" hidden>${bracketHtml(ko)}</div>
  </section>`;
  const t = { name: tname || (document.querySelector('.t-title') || {}).textContent || 'Babak Gugur' };
  import('./share-image.js').then(async ({ renderBracket }) => {
    const cv = await renderBracket(t, ko);
    const src = cv.toDataURL('image/png');
    $('koImg').innerHTML = `<img src="${src}" alt="Bagan babak gugur" style="width:${Math.round(cv.width / 2)}px"><p class="small muted">Geser ke samping untuk melihat seluruh bagan · ketuk gambar untuk memperbesar.</p>`;
    $('koImg').querySelector('img').onclick = () => { const w = window.open(); if (w) w.document.write(`<title>Bagan</title><body style="margin:0;background:#fffaf0"><img src="${src}" style="max-width:none">`); };
  }).catch(() => { $('koImg').hidden = true; $('koList').hidden = false; });
  $('ko').querySelectorAll('[data-bv]').forEach((b) => { b.onclick = () => {
    $('ko').querySelectorAll('[data-bv]').forEach((x) => x.classList.toggle('on', x === b));
    $('koImg').hidden = b.dataset.bv !== 'img'; $('koList').hidden = b.dataset.bv !== 'list';
  }; });
}

// ---------- Grup & jadwal fase grup ----------
async function renderGroups(tid) {
  let d;
  try { d = await api(`/api/public/tournaments/${tid}/groups`); } catch { return; }
  if (!d.ready || !d.groups.length) return;
  const box = $('grp');
  const fold = d.ko_started;
  if (!fold) {
    const dl = d.groups.flatMap((g) => g.matches).map((m) => m.deadline).find(Boolean);
    setStage(d.complete ? { label: 'Fase grup selesai', sub: 'Bagan babak gugur segera dibuat panitia.' } : { label: 'Fase grup', done: d.done, total: d.total, deadline: dl });
  }
  box.innerHTML = `
  <section class="card">
    ${fold ? '<details class="fold top"><summary class="h2">Fase Grup <small class="muted">(klik untuk lihat)</small></summary>' : ''}
    <h2 class="h2"${fold ? ' hidden' : ''}>Fase Grup <small class="muted">${d.groups.length} grup · ${d.done}/${d.total} laga</small></h2>
    ${d.complete ? `<p class="ok-text small"><b>Fase grup selesai.</b> ✓ = lolos ke babak gugur.</p>` : ''}
    <div class="groups pub">${d.groups.map((g) => {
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
    ${fold ? '</details>' : ''}
  </section>`;
}

// ---------- Donasi hadiah ----------
async function renderDonationSection(tid) {
  const box = $('don');
  let d;
  try { d = await api(`/api/public/tournaments/${tid}/donations`); } catch { return; }
  if (!d.settings.open && !d.confirmed.length && !d.pending.length) return;
  const li = (x, i) => `<li><span class="no">${i + 1}</span><span class="nm"><b>${esc(x.name)}</b>${x.from_fee ? '<small>lewat biaya daftar</small>' : ''}</span>${x.amount != null ? `<span class="amt">${esc(rupiah(x.amount))}</span>` : ''}</li>`;
  box.innerHTML = `
  <section class="card">
    <div class="page-head"><h2 class="h2">Donasi Hadiah</h2>${d.settings.open ? `<a class="btn sm" href="#/t/${tid}/donasi">💝 Donasi</a>` : '<span class="status st-draft">Donasi ditutup</span>'}</div>
    ${prizeTable(d.prize)}
    <p class="small muted">Hadiah menyesuaikan donasi yang terkumpul dan sudah diverifikasi panitia.</p>
    <details class="fold"${d.confirmed.length <= 10 ? ' open' : ''}><summary>Donatur terverifikasi <small class="muted">${d.totals.confirmed_count} · ${esc(rupiah(d.totals.confirmed))}</small></summary>
      ${d.confirmed.length ? `<ol class="plist">${d.confirmed.map(li).join('')}</ol>` : '<p class="muted small">Belum ada.</p>'}</details>
    ${d.pending.length ? `<details class="fold"><summary>Menunggu verifikasi <small class="muted">${d.totals.pending_count}${d.settings.show_amounts ? ' · ' + esc(rupiah(d.totals.pending)) : ''}</small></summary><ol class="plist">${d.pending.map(li).join('')}</ol></details>` : ''}
  </section>`;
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

async function renderMine(tid, mine) {
  const box = $('mine');
  let reg;
  try {
    reg = (await api(`/api/public/registrants/${mine.id}?account=${encodeURIComponent(mine.account)}`)).registrant;
  } catch (err) {
    if (err.status === 404) { forgetMyReg(tid); return; }
    box.innerHTML = `<section class="card"><p class="muted">${esc(err.message)}</p></section>`;
    return;
  }
  box.innerHTML = myStatusCard(reg) + '<div id="repBox"></div>';
  if (reg.pair && !reg.dropped && reg.tournament.status === 'ongoing') {
    import('./report-public.js').then((x) => x.renderReportBox($('repBox'), mine)).catch(() => {});
  }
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
      renderMine(tid, mine);
    });
  }
}

// Aturan main: setting kamar + wajib screenshot hasil
function rulesList(t) {
  const L = String(t.room_rules || '').split('\n').map((x) => x.trim()).filter(Boolean).map((x) => 'Setting kamar — ' + x);
  if (t.eligibility) L.unshift(t.eligibility);
  if (t.report_required) L.push('Wajib kirim screenshot hasil (layar PERHITUNGAN) setelah main');
  return L;
}
function rulesNote(r) {
  const L = rulesList(r);
  return L.length ? `<div class="note"><div><b>📋 Aturan main</b><ul class="rules">${L.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div></div>` : '';
}

function myStatusCard(r) {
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
  return `
  <section class="card mine">
    <h2 class="h2">Pendaftaran saya</h2>
    <p style="margin:0 0 4px"><b>${esc(r.nickname)}</b> <span class="muted">${esc(r.account_name)}</span></p>
    <span class="status ${cls}">${esc(status)}</span>
    ${r.is_reserve && !r.dropped ? '<p class="small muted">Cadangan otomatis naik bila ada pemain utama yang gugur. Cadangan belum perlu membayar.</p>' : ''}
    ${pairBox}${paid}${payBlock}${r.pair && !r.dropped ? rulesNote(r) : ''}${gardu}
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
      <div class="row2">
        <div class="field"><label for="rDom">Domisili *</label><input id="rDom" name="domicile" maxlength="60" required placeholder="mis. Depok"></div>
        <div class="field"><label for="rClub">Klub <small class="muted">(opsional)</small></label><input id="rClub" name="club" maxlength="60" placeholder="mis. PCC Depok"></div>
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
  if (needPay) $('rPa').oninput = () => { const x = Number($('rPa').value) - t.fee.amount; $('rPaInfo').textContent = x > 0 ? `${rupiah(t.fee.amount)} biaya daftar + ${rupiah(x)} donasi hadiah 🙏` : x < 0 ? `Minimal ${rupiah(t.fee.amount)}.` : 'Boleh lebih — kelebihannya otomatis jadi donasi hadiah atas nama Anda.'; };
  bindForm($('regForm'), async (fd) => {
    const body = { nickname: fd.get('nickname'), account_name: fd.get('account_name'), domicile: fd.get('domicile'), club: fd.get('club') || '' };
    if (t.eligibility) { if (!fd.get('eligible')) throw new Error(`Pendaftaran ${t.eligibility.charAt(0).toLowerCase() + t.eligibility.slice(1)}. Centang pernyataan bila Anda memenuhi syarat.`); body.eligible = '1'; }
    if (!String(body.nickname || '').trim() || !String(body.account_name || '').trim() || !String(body.domicile || '').trim()) throw new Error('Lengkapi nama, akun HGI, dan domisili.');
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

// ---------- Navigasi ----------
async function route() {
  const hash = location.hash || '#/';
  let m;
  try {
    if ((m = hash.match(/^#\/t\/([0-9a-f-]{36})\/daftar$/))) await renderRegister(m[1]);
    else if ((m = hash.match(/^#\/t\/([0-9a-f-]{36})\/donasi$/))) await renderDonate(m[1]);
    else if ((m = hash.match(/^#\/t\/([0-9a-f-]{36})$/))) await renderTournament(m[1]);
    else if ((m = hash.match(/^#\/seri\/([0-9a-f-]{36})$/))) await renderSeriesPage(m[1]);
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
