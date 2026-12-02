// Menu Turnamen (admin)
import { api } from '../api.js';
import { roomOf, ROOM_DEFAULT, ROOM_OPTS } from '../room.js';
import { shrink } from './media.js';
import { $, esc, toast, fmtDate, rupiah, statusBadge, STATUS, bindForm, formObject, toLocalInput, loading } from '../ui.js';
import { openShare } from '../share.js';

const NEXT = {
  draft: ['registration', 'ongoing', 'cancelled'],
  registration: ['ongoing', 'draft', 'cancelled'],
  ongoing: ['completed', 'cancelled'],
  completed: ['ongoing'],
  cancelled: [],
};
const ACTION_LABEL = {
  registration: 'Buka Pendaftaran', ongoing: 'Mulai (Berjalan)', draft: 'Kembali ke Draft',
  completed: 'Selesaikan', cancelled: 'Batalkan',
};
const FORMAT_LABEL = { group_knockout: 'Grup + Babak Gugur', knockout: 'Langsung Babak Gugur', league: 'Liga (setengah kompetisi)' };
const MODE_LABEL = { single: '1 set (rally point 7)', two_sets: '1 putaran 2 set' };
const KO_MODE_LABEL = { single: '1 set (rally point 7)', bo3: 'Best of three (menang 2 set)' };

export async function renderTournamentList(app, ctx) {
  app.innerHTML = `
  <section class="page-head">
    <h1>Turnamen</h1>
    ${ctx.isAdmin ? '<a class="btn" href="#/turnamen/baru">＋ Turnamen Baru</a>' : ''}
  </section>
  <label class="check small"><input type="checkbox" id="showArchived"> Tampilkan arsip</label>
  <div id="tList"></div>`;
  const list = $('tList');
  loading(list);
  const { tournaments } = await api('/api/admin/tournaments');
  const draw = () => {
    const showArch = $('showArchived').checked;
    const rows = tournaments.filter((t) => showArch || !t.archived);
    if (!rows.length) {
      list.innerHTML = `<div class="empty card"><b>Belum ada turnamen</b><p class="muted">${ctx.isAdmin ? 'Klik “Turnamen Baru” untuk membuat turnamen pertama.' : 'Turnamen akan tampil di sini.'}</p></div>`;
      return;
    }
    list.innerHTML = rows.map((t) => tournamentCard(t, ctx)).join('');
  };
  $('showArchived').onchange = draw;
  draw();

  list.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const t = tournaments.find((x) => x.id === b.dataset.id);
    try {
      if (b.dataset.act === 'share') { openShare(t.id, { kind: 'info' }); return; }
      if (b.dataset.act === 'status') await changeStatus(t, b.dataset.to);
      else if (b.dataset.act === 'archive') await setArchive(t, b.dataset.on === '1');
      else if (b.dataset.act === 'feature') {
        await api(`/api/admin/tournaments/${t.id}/feature`, { method: 'POST', body: { on: b.dataset.on === '1' } });
        toast(b.dataset.on === '1' ? `${t.name} tampil utama di beranda publik.` : 'Beranda kembali memilih otomatis.');
      }
      else if (b.dataset.act === 'delete') await removeTournament(t);
      else return;
      renderTournamentList(app, ctx);
    } catch (err) {
      if (err.message !== 'batal') toast(err.message, 5000);
    }
  });
}

function tournamentCard(t, ctx) {
  const quota = t.reg_quota ? `${t.main_count}/${t.reg_quota}` : String(t.main_count);
  const actions = [];
  if (ctx.isAdmin && !t.archived) {
    if (t.status !== 'cancelled') actions.push(`<a class="btn sm" href="#/turnamen/${t.id}">Ubah</a>`);
    if (t.status !== 'cancelled') actions.push(`<button type="button" class="btn sm ok" data-act="share" data-id="${t.id}">📲 Bagikan</button>`);
    if (['registration', 'ongoing'].includes(t.status)) actions.push(`<button type="button" class="btn sm ${t.featured ? 'gold' : 'alt'}" data-act="feature" data-id="${t.id}" data-on="${t.featured ? 0 : 1}">${t.featured ? '⭐ Tampil di beranda' : '☆ Tampilkan di beranda'}</button>`);
    for (const to of NEXT[t.status] || []) {
      actions.push(`<button type="button" class="btn sm ${to === 'cancelled' ? 'danger' : 'alt'}" data-act="status" data-id="${t.id}" data-to="${to}">${esc(ACTION_LABEL[to])}</button>`);
    }
  }
  if (ctx.isAdmin) {
    if (['completed', 'cancelled'].includes(t.status)) {
      actions.push(`<button type="button" class="btn sm alt" data-act="archive" data-id="${t.id}" data-on="${t.archived ? 0 : 1}">${t.archived ? 'Keluarkan dari arsip' : 'Arsipkan'}</button>`);
    }
    if (t.archived || ['draft', 'completed', 'cancelled'].includes(t.status)) {
      actions.push(`<button type="button" class="btn sm danger ghost-d" data-act="delete" data-id="${t.id}">Hapus</button>`);
    }
  }
  return `
  <article class="card t-card${t.archived ? ' archived' : ''}">
    <div class="t-top">
      <div>
        <h3>${esc(t.name)}</h3>
        <div class="muted small">${t.series_name ? esc(t.series_name) + (t.series_no ? ` · Seri #${t.series_no}` : '') + ' · ' : ''}${esc(FORMAT_LABEL[t.format] || t.format)}</div>
      </div>
      <div class="t-badges">${statusBadge(t.status)}${t.archived ? '<span class="status st-cancel">Arsip</span>' : ''}</div>
    </div>
    <dl class="t-meta">
      <div><dt>Mulai</dt><dd>${esc(fmtDate(t.starts_at))}</dd></div>
      <div><dt>Pemain</dt><dd>${esc(quota)}${t.reserve_count ? ` <small class="muted">+${t.reserve_count} cadangan</small>` : ''}</dd></div>
      <div><dt>Biaya daftar</dt><dd>${t.fee && t.fee.on ? esc(rupiah(t.fee.amount)) : 'Gratis'}</dd></div>
    </dl>
    ${actions.length ? `<div class="t-actions">${actions.join('')}</div>` : ''}
  </article>`;
}

async function changeStatus(t, to) {
  const msg = {
    registration: `Buka pendaftaran "${t.name}"? Turnamen akan tampil di halaman publik dengan tombol Daftar.`,
    ongoing: `Mulai "${t.name}" (status Berjalan)? Pendaftaran akan ditutup.`,
    draft: `Kembalikan "${t.name}" ke Draft? Turnamen disembunyikan dari publik.`,
    completed: `Selesaikan "${t.name}"? Hasil akhir tetap tampil di publik sampai turnamen baru dimulai.`,
    ongoing_back: '',
    cancelled: `BATALKAN "${t.name}"?\n\nSemua pendaftar (${t.main_count + t.reserve_count} orang), pasangan, grup dan pertandingannya akan DIHAPUS dan tidak bisa dikembalikan.`,
  }[to] || `Ubah status "${t.name}" ke ${STATUS[to].label}?`;
  const text = t.status === 'completed' && to === 'ongoing' ? `Buka kembali "${t.name}" (status Berjalan)?` : msg;
  if (!confirm(text)) throw new Error('batal');
  const r = await api(`/api/admin/tournaments/${t.id}/status`, { method: 'POST', body: { status: to } });
  toast(to === 'cancelled' ? `Turnamen dibatalkan. ${r.removed_registrants} pendaftar dihapus.` : `Status: ${STATUS[to].label}`);
}

async function setArchive(t, on) {
  await api(`/api/admin/tournaments/${t.id}/archive`, { method: 'POST', body: { archived: on } });
  toast(on ? 'Turnamen diarsipkan.' : 'Turnamen dikeluarkan dari arsip.');
}

async function removeTournament(t) {
  if (!confirm(`HAPUS "${t.name}" beserta seluruh datanya (pendaftar, pertandingan, donasi)?\n\nTindakan ini tidak bisa dibatalkan.`)) throw new Error('batal');
  await api(`/api/admin/tournaments/${t.id}`, { method: 'DELETE' });
  toast('Turnamen dihapus.');
}

export async function renderTournamentForm(app, ctx, id) {
  loading(app);
  const [{ series }, tRes] = await Promise.all([
    api('/api/admin/series'),
    id ? api(`/api/admin/tournaments/${id}`) : Promise.resolve({ tournament: null }),
  ]);
  const t = tRes.tournament || { format: 'group_knockout', group_mode: 'single', fee: { on: false, amount: 10000, hours: 6 }, online: { play_time: '20.00 WIB', eligibility: 'Khusus member grup online PORDI Depok', gardu_on: false, report_required: true, room: { ...ROOM_DEFAULT }, gardu_id: '10000235', gardu_link: 'https://s.topinterface.net/data/sharePage.do?shareType=65&clubId=10000235&linkType=2' }, reg_quota: 64 };
  const fee = t.fee || {}; const on = t.online || {};
  let room = roomOf(on); if (room.legacy) room = { ...ROOM_DEFAULT, note: room.lines.join('\n') };
  // Turnamen baru dalam seri: setting kamar disalin dari turnamen terakhir di seri itu
  const allT = id ? [] : (await api('/api/admin/tournaments')).tournaments;
  const lastInSeries = (sid) => allT.filter((x) => x.series_id === sid && x.online && x.online.room).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
  const seriesNote = ' (bila masuk seri, gambar turnamen sebelumnya di seri itu ikut tersalin)';
  const sel = (v, opts) => Object.entries(opts).map(([k, l]) => `<option value="${k}"${k === v ? ' selected' : ''}>${esc(l)}</option>`).join('');
  const seriesOpts = '<option value="">— Tanpa seri —</option>' + series.map((s) => `<option value="${s.id}"${s.id === t.series_id ? ' selected' : ''}>${esc(s.name)}${s.season_name ? ' · ' + esc(s.season_name) : ''}</option>`).join('');

  app.innerHTML = `
  <section class="page-head">
    <h1>${id ? 'Ubah Turnamen' : 'Turnamen Baru'}</h1>
    <a class="btn alt" href="#/turnamen">← Kembali</a>
  </section>
  ${id ? `<p class="muted">Status: ${statusBadge(t.status)}</p>` : '<p class="muted">Turnamen baru selalu dibuat sebagai <b>Draft</b> (belum tampil di publik).</p>'}
  <form id="tForm" class="card form" novalidate>
    <fieldset><legend>Info turnamen</legend>
      <div class="field"><label for="f_name">Nama turnamen *</label><input id="f_name" name="name" maxlength="120" required value="${esc(t.name)}" placeholder="Mis. PORDI Depok X-Series #1"></div>
      <div class="row2">
        <div class="field"><label for="f_series">Seri</label><select id="f_series" name="series_id">${seriesOpts}</select><small><a href="#/seri">Kelola seri</a></small></div>
        <div class="field"><label for="f_sno">Seri ke-</label><input id="f_sno" name="series_no" type="number" min="1" inputmode="numeric" value="${esc(t.series_no)}"></div>
      </div>
      <div class="row2">
        <div class="field"><label for="f_start">Tanggal & jam mulai (WIB)</label><input id="f_start" name="starts_at" type="datetime-local" value="${toLocalInput(t.starts_at)}"><small>Bisa diubah kapan saja.</small></div>
        <div class="field"><label for="f_org">Penyelenggara</label><input id="f_org" name="organizer_name" maxlength="120" value="${esc(t.organizer_name)}" placeholder="Mis. PORDI Kota Depok"></div>
      </div>
      <div class="field"><label for="f_desc">Keterangan untuk peserta</label><textarea id="f_desc" name="description" rows="3" maxlength="2000">${esc(t.description)}</textarea></div>
    </fieldset>

    <fieldset><legend>Format</legend>
      <div class="row2">
        <div class="field"><label for="f_format">Format turnamen</label><select id="f_format" name="format">${sel(t.format, FORMAT_LABEL)}</select></div>
        <div class="field"><label for="f_mode">Sistem pertandingan grup</label><select id="f_mode" name="group_mode">${sel(t.group_mode, MODE_LABEL)}</select>
          <small>1 putaran 2 set: seri 1–1 = 1 poin; urutan klasemen: agregat, skor memasukkan, head-to-head.</small></div>
      </div>
      <div class="row2">
        <div class="field"><label for="f_pg">Lolos langsung per grup</label><input id="f_pg" name="per_group" type="number" min="1" max="8" inputmode="numeric" value="${esc((t.qualify && t.qualify.per_group) || 2)}"></div>
        <div class="field"><label for="f_ko">Jumlah tim babak gugur</label><input id="f_ko" name="ko_size" type="number" min="2" max="128" inputmode="numeric" value="${esc(t.ko_size)}" placeholder="Mis. 16"><small>Bila lolos langsung kurang, ditambah peringkat berikutnya terbaik. Bila ukuran grup tidak sama, hasil melawan juru kunci grup yang lebih besar tidak dihitung.</small></div>
      </div>
      <div class="field"><label for="f_komode">Sistem pertandingan babak gugur</label><select id="f_komode" name="ko_mode"${t.draw_status === 'ko' ? ' disabled' : ''}>${sel(t.ko_mode || 'single', KO_MODE_LABEL)}</select>
        <small>${t.draw_status === 'ko' ? 'Terkunci karena bagan sudah dibuat.' : 'Best of three: menang 2 set lebih dulu; set 3 hanya bila 1–1. Terkunci setelah bagan dibuat.'}</small></div>
    </fieldset>

    <fieldset><legend>Pendaftaran</legend>
      <div class="field"><label for="f_quota">Kuota pemain</label><input id="f_quota" name="reg_quota" type="number" min="2" max="1024" inputmode="numeric" value="${esc(t.reg_quota)}"><small>Bila penuh, pendaftar berikutnya otomatis jadi cadangan.</small></div>
      <label class="check"><input type="checkbox" name="fee_on" id="f_feeon"${fee.on ? ' checked' : ''}><span>Pakai biaya pendaftaran</span></label>
      <div class="row2" id="feeBox">
        <div class="field"><label for="f_fee">Biaya daftar (Rp)</label><input id="f_fee" name="fee_amount" type="number" min="0" step="1000" inputmode="numeric" value="${esc(fee.amount)}"></div>
        <div class="field"><label for="f_feeh">Batas waktu bayar (jam)</label><input id="f_feeh" name="fee_hours" type="number" min="1" max="168" inputmode="numeric" value="${esc(fee.hours || 6)}"><small>Lewat batas → gugur, cadangan naik.</small></div>
        <div class="field span2"><label for="f_pay">Info pembayaran untuk peserta</label><textarea id="f_pay" name="pay_info" rows="3" maxlength="500" placeholder="Mis. BCA 1234567890 a.n. Nana&#10;DANA 0812xxxx a.n. Nana">${esc(fee.pay_info)}</textarea></div>
      </div>
    </fieldset>

    <fieldset><legend>Turnamen online</legend>
      <div class="row2">
        <div class="field"><label for="f_play">Patokan jam main</label><input id="f_play" name="play_time" maxlength="40" value="${esc(on.play_time || '20.00 WIB')}"></div>

      </div>
      <p class="small muted">Batas waktu diatur di menu <b>Fase Grup</b> (fase grup) dan <b>Babak Gugur</b> (tiap babak).</p>
      <label class="check"><input type="checkbox" name="auto_double_wo"${on.auto_double_wo ? ' checked' : ''}><span>Laga tanpa hasil sampai batas waktu otomatis <b>WO ganda</b></span></label>
      <div class="field"><label for="f_elig">Syarat peserta</label><input id="f_elig" name="eligibility" maxlength="120" value="${esc(on.eligibility ?? '')}" placeholder="Khusus member grup online PORDI Depok"><small>Tampil di flyer &amp; form daftar; peserta wajib mencentang pernyataan. Kosongkan bila terbuka untuk umum.</small></div>
      <div class="room-form">
        <b class="dl-title">🎮 Setting kamar HGI</b>
        <p class="small muted">Gardu → Buat → <b>Domino Partner</b>. Tampil sebagai checklist di halaman turnamen, kotak peserta, form lapor hasil &amp; pengingat WA.</p>
        <div class="row2">
          <div class="field"><label for="r_kat">Kategori</label><select id="r_kat" name="room_kategori">${sel(room.kategori, ROOM_OPTS.kategori)}</select></div>
          <div class="field"><label for="r_per">Peraturan</label><select id="r_per" name="room_peraturan">${sel(room.peraturan, ROOM_OPTS.peraturan)}</select></div>
        </div>
        <div class="row2">
          <div class="field"><label for="r_cnt">Penghitung kartu</label><select id="r_cnt" name="room_counter">${sel(room.counter ? '1' : '0', { 0: 'Tidak pakai', 1: 'Pakai' })}</select></div>
          <div class="field"><label for="r_chat">Chat</label><select id="r_chat" name="room_chat">${sel(room.chat ? '1' : '0', { 0: 'Tidak pakai', 1: 'Pakai' })}</select></div>
        </div>
        <div class="row2">
          <div class="field"><label for="r_auto">Auto main</label><select id="r_auto" name="room_auto">${sel(room.auto ? '1' : '0', { 0: 'Larang', 1: 'Izinkan' })}</select></div>
          <div class="field"><label for="r_pw">Kata sandi</label><select id="r_pw" name="room_sandi">${sel(room.sandi, ROOM_OPTS.sandi)}</select></div>
        </div>
        <div class="field"><label for="r_note">Catatan tambahan <small class="muted">(opsional)</small></label><textarea id="r_note" name="room_note" rows="2" maxlength="300">${esc(room.note || '')}</textarea></div>
        ${id ? `<div class="field"><label>Contoh screenshot setting kamar <small class="muted">(opsional)</small></label>
          <div class="room-img-row">${t.room_img_url ? `<img src="${esc(t.room_img_url)}" alt="Contoh setting kamar" class="room-thumb">` : '<span class="small muted">Belum ada gambar.</span>'}</div>
          <div class="t-actions"><label class="btn sm alt file-btn">${t.room_img_url ? 'Ganti gambar' : 'Pilih gambar'}<input type="file" id="roomImgIn" accept="image/*" hidden></label>${t.room_img_url ? '<button type="button" class="btn sm ghost-d" id="roomImgDel">Hapus</button>' : ''}</div>
          <small>Peserta bisa mengetuk "📷 Lihat contoh" untuk mencocokkan dengan layar HGI mereka.</small></div>` : `<p class="small muted">Contoh screenshot setting kamar bisa diunggah setelah turnamen dibuat${seriesNote}.</p>`}
      </div>
      <label class="check"><input type="checkbox" name="report_required"${(on.report_required ?? true) ? ' checked' : ''}><span><b>Wajib kirim screenshot hasil tanding</b> (layar PERHITUNGAN) setelah main</span></label>
      <label class="check"><input type="checkbox" name="gardu_on" id="f_garduon"${on.gardu_on ? ' checked' : ''}><span>Tampilkan link gardu HGI <small class="muted">(opsional, tidak diwajibkan)</small></span></label>
      <div class="row2" id="garduBox">
        <div class="field"><label for="f_gid">ID gardu</label><input id="f_gid" name="gardu_id" maxlength="30" value="${esc(on.gardu_id)}"></div>
        <div class="field"><label for="f_glink">Link join gardu</label><input id="f_glink" name="gardu_link" type="url" value="${esc(on.gardu_link)}"></div>
      </div>
      <div class="field"><label for="f_cwa">No. WA panitia <small class="muted">(opsional)</small></label><input id="f_cwa" name="contact_wa" type="tel" inputmode="tel" maxlength="20" value="${esc(on.contact_wa || '')}" placeholder="08xx atau 628xx"><small>Tampil sebagai tombol <b>Chat WA</b> di tab Info halaman turnamen.</small></div>
      <div class="field"><label for="f_kowa">Link grup WA babak gugur</label><input id="f_kowa" name="ko_wa_link" type="url" value="${esc(on.ko_wa_link)}" placeholder="https://chat.whatsapp.com/…"><small>Hanya terlihat oleh peserta yang lolos.</small></div>
    </fieldset>

    <div class="msg"></div>
    <div class="form-actions">
      <button class="btn" type="submit">${id ? 'Simpan Perubahan' : 'Buat Turnamen'}</button>
      <a class="btn alt" href="#/turnamen">Batal</a>
    </div>
  </form>`;

  const sync = () => {
    $('feeBox').hidden = !$('f_feeon').checked;
    $('garduBox').hidden = !$('f_garduon').checked;
  };
  $('f_feeon').onchange = sync; $('f_garduon').onchange = sync; sync();
  if (!id) $('f_series').addEventListener('change', () => {
    const prev = lastInSeries($('f_series').value); if (!prev) return;
    const r = { ...ROOM_DEFAULT, ...prev.online.room };
    $('r_kat').value = r.kategori; $('r_per').value = r.peraturan; $('r_cnt').value = r.counter ? '1' : '0'; $('r_chat').value = r.chat ? '1' : '0';
    $('r_auto').value = r.auto ? '1' : '0'; $('r_pw').value = r.sandi; $('r_note').value = r.note || '';
    toast(`Setting kamar disalin dari ${prev.name}.`);
  });
  if ($('roomImgIn')) $('roomImgIn').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const fd = new FormData(); fd.set('photo', await shrink(f, 1280)); await api(`/api/admin/tournaments/${id}/room-img`, { method: 'POST', form: fd }); toast('Contoh setting kamar disimpan.'); renderTournamentForm(app, ctx, id); }
    catch (err) { toast(err.message, 5000); }
  };
  if ($('roomImgDel')) $('roomImgDel').onclick = async () => {
    if (!confirm('Hapus contoh gambar setting kamar?')) return;
    try { await api(`/api/admin/tournaments/${id}/room-img`, { method: 'DELETE' }); renderTournamentForm(app, ctx, id); } catch (err) { toast(err.message, 5000); }
  };


  bindForm($('tForm'), async (fd) => {
    const body = formObject($('tForm'), fd);

    const r = id
      ? await api(`/api/admin/tournaments/${id}`, { method: 'PUT', body })
      : await api('/api/admin/tournaments', { method: 'POST', body });
    toast(id ? 'Perubahan disimpan.' : 'Turnamen dibuat (Draft).');
    location.hash = '#/turnamen';
    return r;
  });
}
