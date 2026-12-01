// Menu Donasi & Hadiah (admin)
import { api } from '../api.js';
import { $, esc, toast, fmtDate, rupiah, bindForm, formObject, loading, prizeTable } from '../ui.js';
import { openShare } from '../share.js';

const ST = { pending: ['Menunggu', 'st-reg'], confirmed: ['Terkonfirmasi', 'st-live'], rejected: ['Ditolak', 'st-cancel'] };
const METHODS = ['Cash', 'BCA', 'DANA', 'QRIS', 'Lainnya'];

export async function renderDonations(app, ctx, tid) {
  loading(app);
  const { tournaments } = await api('/api/admin/tournaments');
  const usable = tournaments.filter((t) => !t.archived && t.status !== 'cancelled');
  if (!tid) {
    const pick = usable.find((t) => ['registration', 'ongoing'].includes(t.status)) || usable[0];
    if (pick) { location.replace('#/donasi/' + pick.id); return; }
    app.innerHTML = '<section class="page-head"><h1>Donasi &amp; Hadiah</h1></section><div class="empty card"><b>Belum ada turnamen</b></div>';
    return;
  }
  const d = await api(`/api/admin/tournaments/${tid}/donations`);
  const s = d.settings;
  const A = ctx.isAdmin;
  app.innerHTML = `
  <section class="page-head"><h1>Donasi &amp; Hadiah</h1><button type="button" class="btn sm ok" id="dnShare">📲 Bagikan Rekap</button></section>
  <div class="field"><label for="dnT">Turnamen</label><select id="dnT">${usable.map((t) => `<option value="${t.id}"${t.id === tid ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select></div>

  <div class="sum-row">
    <div><b>${esc(rupiah(d.totals.confirmed))}</b><span>Terkonfirmasi (${d.totals.confirmed_count})</span></div>
    <div><b>${esc(rupiah(d.totals.pending))}</b><span>Menunggu (${d.totals.pending_count})</span></div>
    <div><b>${s.open ? 'Dibuka' : 'Ditutup'}</b><span>Status donasi</span></div>
  </div>

  <section class="card">
    <h2 class="h2">Hadiah saat ini</h2>
    ${prizeTable(d.prize)}
    ${d.totals.pending ? `<p class="small muted">Bila semua donasi menunggu dikonfirmasi: ${d.prize_if_all.items.map((i) => `${esc(i.label)} ${esc(rupiah(i.amount))}`).join(' · ')}</p>` : ''}
    ${A ? '<button type="button" class="btn sm alt" id="editPrize">Atur pembagian hadiah</button>' : ''}
    <div id="prizeBox"></div>
  </section>

  <section class="card">
    <div class="page-head"><h2 class="h2">Daftar donasi</h2>${A ? '<button type="button" class="btn sm" id="addBtn">＋ Catat donasi</button>' : ''}</div>
    <div id="addBox"></div>
    <div class="chips" id="dnF"><button type="button" class="chip on" data-f="all">Semua</button><button type="button" class="chip" data-f="pending">Menunggu</button><button type="button" class="chip" data-f="confirmed">Terkonfirmasi</button><button type="button" class="chip" data-f="rejected">Ditolak</button></div>
    <div id="dnList"></div>
  </section>

  ${A ? `<section class="card">
    <h2 class="h2">Pengaturan donasi</h2>
    <form id="setForm" novalidate>
      <label class="check"><input type="checkbox" name="open"${s.open ? ' checked' : ''}><span><b>Donasi dibuka</b> (peserta bisa mengirim donasi dari halaman publik)</span></label>
      <label class="check"><input type="checkbox" name="show_amounts"${s.show_amounts ? ' checked' : ''}><span>Tampilkan nominal tiap donatur di halaman publik</span></label>
      <div class="row2">
        <div class="field"><label for="sBca">Rekening BCA</label><input id="sBca" name="bca" maxlength="120" value="${esc(s.bca)}" placeholder="1234567890 a.n. Nana"></div>
        <div class="field"><label for="sDana">DANA</label><input id="sDana" name="dana" maxlength="120" value="${esc(s.dana)}" placeholder="0812xxxx a.n. Nana"></div>
      </div>
      <div class="field"><label for="sInfo">Keterangan donasi</label><textarea id="sInfo" name="info" rows="3" maxlength="500" placeholder="Donasi seikhlasnya untuk hadiah juara.">${esc(s.info)}</textarea></div>
      <div class="msg"></div>
      <button class="btn" type="submit">Simpan pengaturan</button>
    </form>
    <div class="qris">
      <b>Gambar QRIS</b>
      ${s.qris_url ? `<img src="${esc(s.qris_url)}" alt="QRIS">` : '<p class="muted small">Belum ada gambar QRIS.</p>'}
      <form id="qrisForm" class="row-inline"><input type="file" name="photo" accept="image/*"><button class="btn sm" type="submit">Unggah QRIS</button>${s.qris_url ? '<button class="btn sm ghost-d" type="button" id="qrisDel">Hapus</button>' : ''}<div class="msg"></div></form>
    </div>
  </section>` : ''}`;

  $('dnT').onchange = () => { location.hash = '#/donasi/' + $('dnT').value; };
  $('dnShare').onclick = () => openShare(tid, { kind: 'donasi' });
  const reload = () => renderDonations(app, ctx, tid);

  // Daftar donasi
  let filter = 'all';
  const draw = () => {
    const rows = d.donations.filter((x) => filter === 'all' || x.status === filter);
    $('dnList').innerHTML = rows.length ? rows.map((x) => `
      <article class="rg-row${x.status === 'rejected' ? ' dim' : ''}">
        <div class="rg-main">
          <div class="rg-name"><b>${esc(x.donor_name)}</b>${x.is_anonymous ? ' <span class="muted small">(anonim → Hamba Allah)</span>' : ''} · <b>${esc(rupiah(x.amount))}</b></div>
          <div class="small muted">${esc(x.method || '-')} · ${esc(fmtDate(x.created_at))}${x.created_by ? ' · dicatat admin' : ''}</div>
          <div class="rg-tags"><span class="status ${ST[x.status][1]}">${ST[x.status][0]}</span>${x.maybe_duplicate ? '<span class="status st-cancel">Nama tercatat &gt;1× — cek dobel</span>' : ''}${x.source === 'fee_extra' ? '<span class="status st-done">dari biaya daftar</span>' : ''}</div>
          ${x.source === 'fee_extra' ? `<p class="small muted">Kelebihan bayar biaya daftar — diterima / ditolak / dikoreksi lewat menu <a href="#/pendaftar/${tid}">Pendaftar</a>.</p>` : A ? `<div class="t-actions">
            ${x.has_proof ? `<button type="button" class="btn sm alt" data-a="proof" data-id="${x.id}">🧾 Bukti</button>` : ''}
            ${x.status !== 'confirmed' ? `<button type="button" class="btn sm" data-a="confirm" data-id="${x.id}">✓ Konfirmasi</button>` : ''}
            ${x.status === 'pending' ? `<button type="button" class="btn sm ghost-d" data-a="reject" data-id="${x.id}">Tolak</button>` : ''}
            ${x.status === 'confirmed' ? `<button type="button" class="btn sm alt" data-a="pending" data-id="${x.id}">Batalkan konfirmasi</button>` : ''}
            <button type="button" class="btn sm alt" data-a="edit" data-id="${x.id}">Ubah</button>
            <button type="button" class="btn sm ghost-d" data-a="delete" data-id="${x.id}">Hapus</button>
          </div>` : ''}
        </div>
      </article>`).join('') : '<p class="muted">Belum ada donasi.</p>';
  };
  $('dnF').onclick = (e) => {
    const b = e.target.closest('button[data-f]'); if (!b) return;
    filter = b.dataset.f; $('dnF').querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === b)); draw();
  };
  draw();
  if (!A) return;

  $('dnList').onclick = async (e) => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    const x = d.donations.find((y) => y.id === b.dataset.id);
    try {
      if (b.dataset.a === 'proof') return showImage(`/api/admin/donations/${x.id}/proof`, `Bukti donasi · ${x.donor_name}`);
      if (b.dataset.a === 'delete') {
        if (!confirm(`Hapus donasi ${x.donor_name} ${rupiah(x.amount)}?`)) return;
        await api(`/api/admin/donations/${x.id}`, { method: 'DELETE' });
      } else if (b.dataset.a === 'edit') {
        const name = prompt('Nama donatur:', x.donor_name); if (name === null) return;
        const amt = prompt('Nominal (Rp):', String(x.amount)); if (amt === null) return;
        await api(`/api/admin/donations/${x.id}`, { method: 'PUT', body: { donor_name: name, amount: amt.replace(/\D/g, ''), is_anonymous: x.is_anonymous } });
      } else {
        await api(`/api/admin/donations/${x.id}`, { method: 'POST', body: { action: b.dataset.a } });
      }
      toast('Tersimpan.');
      reload();
    } catch (err) { toast(err.message, 5000); }
  };

  // Catat donasi (tunai / sudah dicek) → langsung terkonfirmasi
  $('addBtn').onclick = () => {
    $('addBox').innerHTML = `
    <form id="addForm" class="sub-form" novalidate>
      <div class="row2">
        <div class="field"><label for="aN">Nama donatur *</label><input id="aN" name="donor_name" maxlength="60" required></div>
        <div class="field"><label for="aA">Nominal (Rp) *</label><input id="aA" name="amount" type="number" min="1000" step="1000" inputmode="numeric" required></div>
        <div class="field"><label for="aM">Metode</label><select id="aM" name="method">${METHODS.map((x) => `<option>${x}</option>`).join('')}</select></div>
        <div class="field"><label for="aNote">Catatan</label><input id="aNote" name="note" maxlength="200"></div>
      </div>
      <label class="check"><input type="checkbox" name="is_anonymous"><span>Anonim (tampil sebagai Hamba Allah)</span></label>
      <div class="msg"></div>
      <div class="form-actions"><button class="btn" type="submit">Simpan (langsung terkonfirmasi)</button><button class="btn alt" type="button" id="addCancel">Batal</button></div>
    </form>`;
    $('addCancel').onclick = () => { $('addBox').innerHTML = ''; };
    bindForm($('addForm'), async (fd) => {
      await api(`/api/admin/tournaments/${tid}/donations`, { method: 'POST', body: formObject($('addForm'), fd) });
      toast('Donasi dicatat.'); reload();
    });
  };

  bindForm($('setForm'), async (fd) => {
    await api(`/api/admin/tournaments/${tid}/donation-settings`, { method: 'PUT', body: formObject($('setForm'), fd) });
    toast('Pengaturan donasi disimpan.'); reload();
  });
  bindForm($('qrisForm'), async (fd) => {
    const f = fd.get('photo'); if (!f || !f.size) throw new Error('Pilih gambar QRIS dulu.');
    const res = await fetch(`/api/admin/tournaments/${tid}/qris`, { method: 'POST', body: fd });
    const out = await res.json().catch(() => null);
    if (!res.ok || !out || !out.ok) throw new Error((out && out.error) || 'Gagal mengunggah.');
    toast('QRIS diunggah.'); reload();
  });
  if ($('qrisDel')) $('qrisDel').onclick = async () => {
    if (!confirm('Hapus gambar QRIS?')) return;
    try { await api(`/api/admin/tournaments/${tid}/qris`, { method: 'DELETE' }); reload(); } catch (err) { toast(err.message); }
  };

  $('editPrize').onclick = () => { $('editPrize').hidden = true; prizeForm($('prizeBox'), d.prize_settings, tid, reload); };
}

function prizeForm(box, ps, tid, reload) {
  const rowsHtml = (items, name) => items.map((i, k) => `
    <div class="prow" data-g="${name}"><input name="label" maxlength="40" value="${esc(i.label)}" aria-label="Nama juara ${k + 1}"><input name="pct" type="number" min="0" max="100" step="0.5" inputmode="decimal" value="${esc(i.pct)}" aria-label="Persen"><span>%</span><button type="button" class="btn sm ghost-d" data-rm>×</button></div>`).join('');
  box.innerHTML = `
  <form id="prizeForm" class="sub-form" novalidate>
    <b>Potongan sebelum dibagi jadi hadiah</b>
    <div id="dedRows">${ps.deductions.map((x) => `
      <div class="prow" data-g="ded"><input name="label" maxlength="40" value="${esc(x.label)}" aria-label="Nama potongan"><input name="value" type="number" min="0" step="0.5" inputmode="decimal" value="${esc(x.value)}" aria-label="Nilai"><select name="mode"><option value="pct"${x.mode === 'pct' ? ' selected' : ''}>%</option><option value="fixed"${x.mode === 'fixed' ? ' selected' : ''}>Rp</option></select><button type="button" class="btn sm ghost-d" data-rm>×</button></div>`).join('')}</div>
    <button type="button" class="btn sm alt" data-add="ded">＋ Potongan</button>
    <b style="display:block;margin-top:12px">Pembagian hadiah (persen dari dana hadiah)</b>
    <div id="itemRows">${rowsHtml(ps.items, 'item')}</div>
    <button type="button" class="btn sm alt" data-add="item">＋ Juara</button>
    <label class="check" style="margin-top:12px"><input type="checkbox" name="big_on"${ps.big.on ? ' checked' : ''}><span>Mode hadiah besar bila total donasi ≥ <input name="big_min" type="number" min="0" step="50000" value="${esc(ps.big.min)}" class="inline-num"></span></label>
    <div id="bigRows">${rowsHtml(ps.big.items, 'big')}</div>
    <button type="button" class="btn sm alt" data-add="big">＋ Juara (mode besar)</button>
    <div class="field" style="margin-top:12px"><label for="pRound">Pembulatan hadiah ke bawah per</label><select id="pRound" name="round">${[1, 500, 1000, 5000, 10000].map((v) => `<option value="${v}"${v === ps.round ? ' selected' : ''}>${esc(rupiah(v))}</option>`).join('')}</select></div>
    <div class="msg"></div>
    <div class="form-actions"><button class="btn" type="submit">Simpan pembagian hadiah</button><button type="button" class="btn alt" id="prizeCancel">Batal</button></div>
  </form>`;
  const form = $('prizeForm');
  form.onclick = (e) => {
    if (e.target.closest('[data-rm]')) { e.target.closest('.prow').remove(); return; }
    const add = e.target.closest('[data-add]'); if (!add) return;
    const g = add.dataset.add;
    const host = g === 'ded' ? $('dedRows') : g === 'item' ? $('itemRows') : $('bigRows');
    host.insertAdjacentHTML('beforeend', g === 'ded'
      ? '<div class="prow" data-g="ded"><input name="label" maxlength="40" placeholder="Nama potongan"><input name="value" type="number" min="0" step="0.5" value="0"><select name="mode"><option value="pct">%</option><option value="fixed">Rp</option></select><button type="button" class="btn sm ghost-d" data-rm>×</button></div>'
      : rowsHtml([{ label: 'Juara ' + (host.children.length + 1), pct: 0 }], g));
  };
  $('prizeCancel').onclick = reload;
  bindForm(form, async () => {
    const rows = (g) => [...form.querySelectorAll(`.prow[data-g="${g}"]`)];
    const body = {
      round: Number(form.round.value),
      deductions: rows('ded').map((r) => ({ label: r.querySelector('[name=label]').value, value: r.querySelector('[name=value]').value, mode: r.querySelector('[name=mode]').value })),
      items: rows('item').map((r) => ({ label: r.querySelector('[name=label]').value, pct: r.querySelector('[name=pct]').value })),
      big: { on: form.big_on.checked, min: form.big_min.value, items: rows('big').map((r) => ({ label: r.querySelector('[name=label]').value, pct: r.querySelector('[name=pct]').value })) },
    };
    await api(`/api/admin/tournaments/${tid}/prize`, { method: 'PUT', body });
    toast('Pembagian hadiah disimpan.'); reload();
  });
}

function showImage(src, title) {
  const d = document.createElement('dialog');
  d.className = 'proof-dlg';
  d.innerHTML = `<div class="proof-head"><b>${esc(title)}</b><button type="button" class="btn sm alt">Tutup</button></div><img src="${esc(src)}?ts=${Date.now()}" alt="${esc(title)}">`;
  d.querySelector('button').onclick = () => d.close();
  d.addEventListener('close', () => d.remove());
  document.body.appendChild(d); d.showModal();
}
