// Menu Seri & aturan poin Juara Umum
import { api } from '../api.js';
import { $, esc, toast, bindForm, formObject, loading } from '../ui.js';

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
        ${ctx.isAdmin ? `<div class="t-actions"><a class="btn sm" href="#/seri/${x.id}">Ubah</a>${x.tournament_count ? '' : `<button type="button" class="btn sm danger ghost-d" data-del="${x.id}">Hapus</button>`}</div>` : ''}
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
      if (editId === 'baru') await api('/api/admin/series', { method: 'POST', body: o });
      else await api(`/api/admin/series/${editId}`, { method: 'PUT', body: o });
      toast('Seri disimpan.');
      location.hash = '#/seri';
    });
  }
}

function seriesForm(s, isNew) {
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
    <div class="field"><label for="s_desc">Penjelasan sistem seri untuk peserta</label><textarea id="s_desc" name="description" rows="4" maxlength="4000">${esc(s.description)}</textarea></div>
    <label class="check"><input type="checkbox" name="is_public"${s.is_public ? ' checked' : ''}> Tampilkan klasemen Juara Umum di halaman publik</label>
    <label class="check"><input type="checkbox" name="is_active"${s.is_active ? ' checked' : ''}> Seri aktif</label>
    <div class="msg"></div>
    <div class="form-actions"><button class="btn" type="submit">Simpan Seri</button><a class="btn alt" href="#/seri">Batal</a></div>
  </form>`;
}
