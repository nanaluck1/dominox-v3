// Menu Seri & aturan poin Juara Umum
import { api } from '../api.js';
import { $, esc, toast, bindForm, formObject, loading, seriesTable, rupiah } from '../ui.js';
import { openSeriesShare } from '../share.js';

const POINT_LABEL = { j1: 'Juara 1', j2: 'Juara 2', j3: 'Juara 3', j4: 'Juara 4', qf: 'Perempat final', r16: '16 besar', play: 'Ikut bermain' };

export async function renderSeries(app, ctx, editId) {
  loading(app);
  const { series, default_points } = await api('/api/admin/series');
  const s = editId === 'baru' ? { points: default_points, is_public: true, is_active: true } : series.find((x) => x.id === editId);

  const list = series.length
    ? series.map((x) => `
      <article class="card t-card">
        <div class="t-top">
          <div><h3>${esc(x.name)}</h3><div class="muted small">${esc(x.season_name || '')}${x.season_size ? ` · ${x.season_size} seri per musim` : ''} · ${x.tournament_count} turnamen</div></div>
          <div class="t-badges">${x.is_active ? '<span class="status st-live">Aktif</span>' : '<span class="status st-cancel">Nonaktif</span>'}</div>
        </div>
        <div class="muted small">Poin: ${Object.keys(POINT_LABEL).map((k) => `${esc(POINT_LABEL[k])} ${x.points[k]}`).join(' · ')}</div>
        <div class="t-actions"><a class="btn sm ok" href="#/seri/${x.id}/klasemen">🏅 Klasemen Juara Umum</a>${ctx.isAdmin ? `<a class="btn sm alt" href="#/seri/${x.id}">Ubah</a>${x.tournament_count ? '' : `<button type="button" class="btn sm danger ghost-d" data-del="${x.id}">Hapus</button>`}` : ''}</div>
      </article>`).join('')
    : '<div class="empty card"><b>Belum ada seri</b><p class="muted">Buat seri untuk turnamen berseri, mis. PORDI Depok X-Series.</p></div>';

  app.innerHTML = `
  <section class="page-head"><h1>Seri &amp; Juara Umum</h1>${ctx.isAdmin && !s ? '<a class="btn" href="#/seri/baru">＋ Seri Baru</a>' : ''}</section>
  ${s && ctx.isAdmin ? seriesForm(s, editId === 'baru') : ''}
  <div id="sList">${list}</div>`;

  $('sList').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-del]');
    if (!b) return;
    if (!confirm('Hapus seri ini?')) return;
    try { await api(`/api/admin/series/${b.dataset.del}`, { method: 'DELETE' }); toast('Seri dihapus.'); renderSeries(app, ctx); }
    catch (err) { toast(err.message, 5000); }
  });

  const form = $('sForm');
  if (form) {
    bindForm(form, async (fd) => {
      const o = formObject(form, fd);
      const points = {};
      for (const k of Object.keys(POINT_LABEL)) { points[k] = o['p_' + k]; delete o['p_' + k]; }
      o.points = points;
      o.cfg = { best: o.c_best, min: o.c_min, wo_limit: o.c_wo, fund: o.c_fund, split: [o.c_s1, o.c_s2, o.c_s3] };
      ['c_best', 'c_min', 'c_wo', 'c_fund', 'c_s1', 'c_s2', 'c_s3'].forEach((k) => delete o[k]);
      o.sponsors = String(o.sponsors_text || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [name, amount] = l.split(/[;|]/); return { name: (name || '').trim(), amount: String(amount || '').replace(/\D/g, '') }; });
      delete o.sponsors_text;
      if (editId === 'baru') await api('/api/admin/series', { method: 'POST', body: o });
      else await api(`/api/admin/series/${editId}`, { method: 'PUT', body: o });
      toast('Seri disimpan.');
      location.hash = '#/seri';
    });
  }
}

function seriesForm(s, isNew) {
  const c = s.cfg || { split: [50, 30, 20], fund: 'Tabungan Juara Umum' };
  return `
  <form id="sForm" class="card form" novalidate>
    <h2 class="form-title">${isNew ? 'Seri baru' : 'Ubah seri'}</h2>
    <div class="field"><label for="s_name">Nama seri *</label><input id="s_name" name="name" maxlength="120" required value="${esc(s.name)}" placeholder="PORDI Depok X-Series"></div>
    <div class="row2">
      <div class="field"><label for="s_season">Nama musim</label><input id="s_season" name="season_name" maxlength="120" value="${esc(s.season_name)}" placeholder="Musim 2 · 2027"></div>
      <div class="field"><label for="s_size">Jumlah seri per musim</label><input id="s_size" name="season_size" type="number" min="1" max="100" inputmode="numeric" value="${esc(s.season_size)}"></div>
    </div>
    <fieldset><legend>Poin Juara Umum per seri</legend>
      <div class="points">${Object.entries(POINT_LABEL).map(([k, l]) => `<div class="field"><label for="p_${k}">${esc(l)}</label><input id="p_${k}" name="p_${k}" type="number" min="0" step="0.5" inputmode="decimal" value="${esc(s.points[k])}"></div>`).join('')}</div>
    </fieldset>
    <fieldset><legend>Aturan Juara Umum</legend>
      <div class="row2">
        <div class="field"><label for="c_best">Hasil terbaik yang dihitung</label><input id="c_best" name="c_best" type="number" min="0" max="100" inputmode="numeric" value="${esc(c.best || '')}" placeholder="0 = semua seri"><small class="muted">Mis. 8 = hanya 8 seri terbaik tiap pemain.</small></div>
        <div class="field"><label for="c_min">Minimal ikut seri</label><input id="c_min" name="c_min" type="number" min="0" max="100" inputmode="numeric" value="${esc(c.min || '')}" placeholder="0 = tanpa syarat"><small class="muted">Syarat untuk bisa jadi Juara Umum.</small></div>
      </div>
      <div class="row2">
        <div class="field"><label for="c_wo">Batas kalah WO</label><input id="c_wo" name="c_wo" type="number" min="0" max="100" inputmode="numeric" value="${esc(c.wo_limit || '')}" placeholder="0 = tidak dibatasi"><small class="muted">Kalah WO sebanyak ini → tidak bisa jadi Juara Umum.</small></div>
        <div class="field"><label for="c_fund">Nama potongan dana Juara Umum</label><input id="c_fund" name="c_fund" maxlength="60" value="${esc(c.fund || 'Tabungan Juara Umum')}"><small class="muted">Harus sama dengan nama potongan di pengaturan hadiah.</small></div>
      </div>
      <div class="field"><label>Pembagian dana untuk Juara Umum 1 / 2 / 3 (%)</label><div class="row3">${[0, 1, 2].map((i) => `<input name="c_s${i + 1}" type="number" min="0" max="100" inputmode="numeric" aria-label="Juara Umum ${i + 1} persen" value="${esc((c.split || [])[i] ?? '')}">`).join('')}</div></div>
      <div class="field"><label for="s_sp">Sponsor musim (tambah dana Juara Umum)</label><textarea id="s_sp" name="sponsors_text" rows="2" placeholder="Toko Maju; 500000">${esc((s.sponsors || []).map((x) => `${x.name}; ${x.amount}`).join('\n'))}</textarea><small class="muted">Satu baris satu sponsor: nama; nominal.</small></div>
    </fieldset>
    <div class="field"><label for="s_desc">Catatan tambahan untuk peserta</label><textarea id="s_desc" name="description" rows="3" maxlength="4000">${esc(s.description)}</textarea><small class="muted">Penjelasan poin dibuat otomatis dari aturan di atas; isi ini ditambahkan di bawahnya.</small></div>
    <label class="check"><input type="checkbox" name="is_public"${s.is_public ? ' checked' : ''}><span>Tampilkan klasemen Juara Umum di halaman publik</span></label>
    <label class="check"><input type="checkbox" name="is_active"${s.is_active ? ' checked' : ''}><span>Seri aktif</span></label>
    <div class="msg"></div>
    <div class="form-actions"><button class="btn" type="submit">Simpan Seri</button><a class="btn alt" href="#/seri">Batal</a></div>
  </form>`;
}

// Klasemen Juara Umum + alat admin (gabung akun, revisi poin, impor poin lama)
export async function renderSeriesStandings(app, ctx, sid) {
  loading(app);
  const sc = await api(`/api/admin/series/${sid}/standings`);
  const s = sc.series;
  app.innerHTML = `
  <section class="page-head"><h1>Juara Umum</h1><a class="btn alt sm" href="#/seri">← Seri</a></section>
  <article class="card">
    <h2 class="form-title">${esc(s.name)}${s.season_name ? ' · ' + esc(s.season_name) : ''}</h2>
    <div class="muted small">${sc.done}${s.season_size ? ' dari ' + s.season_size : ''} seri selesai · ${sc.list.length} pemain${sc.fund ? ' · Dana ' + esc(rupiah(sc.fund)) : ''}</div>
    <div class="t-actions"><button type="button" class="btn sm ok" id="juShare">📲 Bagikan ke WA</button></div>
    <details class="fold"><summary>Penjelasan sistem poin (tampil di publik)</summary><ul class="explain small">${sc.explain.map((l) => `<li>${esc(l)}</li>`).join('')}</ul></details>
    ${sc.fund_by.length ? `<details class="fold"><summary>Asal dana Juara Umum</summary><ul class="explain small">${sc.fund_by.map((f) => `<li>${esc(f.name)}: <b>${esc(rupiah(f.amount))}</b></li>`).join('')}</ul></details>` : ''}
  </article>
  <article class="card" id="juBox">${seriesTable(sc, { admin: ctx.isAdmin })}
    ${ctx.isAdmin ? '<div class="pick-bar" id="pickBar" hidden><span class="small"><b id="pickN">0</b> dipilih</span><button type="button" class="btn sm" id="pickMerge">Gabungkan jadi 1 pemain</button></div>' : ''}
  </article>
  ${ctx.isAdmin ? `
  <form class="card form" id="adjForm" novalidate>
    <h2 class="form-title">Revisi poin manual</h2>
    <div class="row2">
      <div class="field"><label for="adjAcc">Akun HGI pemain</label><input id="adjAcc" name="account" list="accList" required maxlength="60"></div>
      <div class="field"><label for="adjPts">Poin (+/-)</label><input id="adjPts" name="points" type="number" step="0.5" inputmode="decimal" required placeholder="mis. 3 atau -2"></div>
    </div>
    <div class="field"><label for="adjNote">Alasan *</label><input id="adjNote" name="note" required maxlength="200" placeholder="mis. koreksi hasil Seri #2"></div>
    <datalist id="accList">${[...new Set(sc.list.flatMap((p) => p.accounts))].map((a) => `<option value="${esc(a)}">`).join('')}</datalist>
    <div class="msg"></div><div class="form-actions"><button class="btn" type="submit">Simpan Revisi</button></div>
  </form>
  <section class="card">
    <h2 class="h2">Riwayat seri di luar v3 <small class="muted">${sc.events.length}</small></h2>
    <p class="small muted">Seri yang dimainkan di aplikasi lama. Dihitung sama seperti seri di v3: ikut seri, J1/J2/J3, N hasil terbaik, minimal ikut.</p>
    ${sc.events.length ? `<ul class="plist">${sc.events.map((e) => `<li><span class="nm"><b>${esc(e.name)}</b><small>${e.series_no ? 'Seri #' + e.series_no + ' · ' : ''}${e.fund ? 'dana ' + esc(rupiah(e.fund)) + ' · ' : ''}${esc(e.source || '')}</small></span><button type="button" class="btn sm ghost-d" data-hdel="${e.id}">Hapus</button></li>`).join('')}</ul>` : ''}
    <details class="fold"><summary>＋ Tambah riwayat seri manual</summary>
      <form id="hisForm" class="form" novalidate>
        <div class="row2">
          <div class="field"><label for="hName">Nama seri *</label><input id="hName" name="name" maxlength="80" placeholder="Xseries #1"></div>
          <div class="field"><label for="hNo">Seri ke-</label><input id="hNo" name="series_no" type="number" min="1" inputmode="numeric"></div>
        </div>
        <div class="field"><label for="hFund">Tabungan Juara Umum dari seri ini (Rp)</label><input id="hFund" name="fund" type="number" min="0" inputmode="numeric" value="0"></div>
        <div class="field"><label for="hText">Hasil pemain</label><textarea id="hText" name="text" rows="6" placeholder="eccik88; Eccik; J1&#10;prilly88; Prilly; J1&#10;ivan88; Ivan; J2&#10;nana88; Nana; Ikut"></textarea>
          <small class="muted">Satu baris satu pemain: <code>akun HGI; nama; posisi</code>. Posisi: J1, J2, J3, J4, 8B, 16B, Ikut.</small></div>
        <div class="msg"></div><div class="form-actions"><button class="btn" type="submit">Simpan riwayat</button></div>
      </form>
    </details>
  </section>
  <details class="card fold top"><summary>Impor poin musim lalu / aplikasi lama</summary>
    <form id="impForm" class="form" novalidate>
      <p class="small muted">Satu baris satu pemain: <code>akun HGI; poin; catatan</code>. Poin dicatat sebagai revisi dan bisa dihapus per pemain.</p>
      <div class="field"><label for="impText">Data</label><textarea id="impText" name="text" rows="5" placeholder="eccik88; 34; Poin Musim 1"></textarea></div>
      <div class="field"><label for="impNote">Catatan bawaan</label><input id="impNote" name="note" maxlength="120" value="Poin impor"></div>
      <div class="msg"></div><div class="form-actions"><button class="btn" type="submit">Impor</button></div>
    </form>
  </details>` : ''}`;

  $('juShare').onclick = () => openSeriesShare(sc);
  const reload = () => renderSeriesStandings(app, ctx, sid);
  if (!ctx.isAdmin) return;
  const box = $('juBox');
  const picked = () => [...box.querySelectorAll('[data-pick]:checked')].map((c) => sc.list.find((p) => p.key === c.dataset.pick));
  box.addEventListener('change', () => { const n = picked().length; $('pickBar').hidden = n === 0; $('pickN').textContent = n; });
  $('pickMerge').onclick = async () => {
    const ps = picked();
    const accounts = ps.flatMap((p) => p.accounts);
    if (!accounts.length) return toast('Pemain yang dipilih belum punya akun HGI.');
    const name = prompt(`Gabungkan akun berikut jadi satu pemain?\n${accounts.join(', ')}\n\nNama tampilan pemain:`, ps[0].name);
    if (name === null) return;
    try { await api(`/api/admin/series/${sid}/merge`, { method: 'POST', body: { accounts, name } }); toast('Akun digabung.'); reload(); }
    catch (e) { toast(e.message, 5000); }
  };
  box.addEventListener('click', async (e) => {
    const u = e.target.closest('[data-unadj]'); const l = e.target.closest('[data-unlink]');
    try {
      if (u) { if (!confirm('Hapus revisi poin ini?')) return; await api(`/api/admin/series/${sid}/adjust/${u.dataset.unadj}`, { method: 'DELETE' }); toast('Revisi dihapus.'); reload(); }
      if (l) { if (!confirm(`Lepas akun ${l.dataset.unlink} dari pemain ini?`)) return; await api(`/api/admin/series/${sid}/unlink`, { method: 'POST', body: { account: l.dataset.unlink } }); toast('Akun dilepas.'); reload(); }
    } catch (err) { toast(err.message, 5000); }
  });
  bindForm($('adjForm'), async (fd) => {
    await api(`/api/admin/series/${sid}/adjust`, { method: 'POST', body: Object.fromEntries(fd.entries()) });
    toast('Revisi disimpan.'); reload();
  });
  app.querySelectorAll('[data-hdel]').forEach((b) => { b.onclick = async () => { if (!confirm('Hapus riwayat seri ini? Poinnya ikut hilang dari klasemen.')) return; try { await api(`/api/admin/series/${sid}/history/${b.dataset.hdel}`, { method: 'DELETE' }); toast('Riwayat dihapus.'); reload(); } catch (e) { toast(e.message, 5000); } }; });
  bindForm($('hisForm'), async (fd) => {
    const r = await api(`/api/admin/series/${sid}/history`, { method: 'POST', body: Object.fromEntries(fd.entries()) });
    toast(`${r.added} pemain dicatat${r.errors.length ? ` · ${r.errors.length} baris gagal: ${r.errors.slice(0, 3).join(', ')}` : ''}.`, 6000); reload();
  });
  bindForm($('impForm'), async (fd) => {
    const r = await api(`/api/admin/series/${sid}/import`, { method: 'POST', body: Object.fromEntries(fd.entries()) });
    toast(`${r.added} baris diimpor${r.errors.length ? ` · ${r.errors.length} gagal: ${r.errors.slice(0, 3).join(', ')}` : ''}.`, 6000); reload();
  });
}
