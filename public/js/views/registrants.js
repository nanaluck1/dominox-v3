// Menu Pendaftar (admin): verifikasi bayar, cadangan, hapus
import { api } from '../api.js';
import { $, esc, toast, fmtDate, rupiah, loading } from '../ui.js';
import { openShare } from '../share.js';

const FEE = {
  none: { t: '', c: '' }, unpaid: { t: 'Belum bayar', c: 'st-cancel' }, claimed: { t: 'Cek bukti', c: 'st-reg' },
  paid: { t: 'Lunas', c: 'st-live' }, waived: { t: 'Gratis', c: 'st-done' }, expired: { t: 'Kedaluwarsa', c: 'st-draft' },
};
const FILTERS = [
  ['all', 'Semua'], ['main', 'Utama'], ['reserve', 'Cadangan'], ['claimed', 'Cek bukti'], ['unpaid', 'Belum bayar'], ['dropped', 'Gugur'],
];

export async function renderRegistrants(app, ctx, tid) {
  loading(app);
  const { tournaments } = await api('/api/admin/tournaments');
  const usable = tournaments.filter((t) => !t.archived && t.status !== 'cancelled');
  if (!tid) {
    const pick = usable.find((t) => t.status === 'registration') || usable[0];
    if (pick) { location.replace('#/pendaftar/' + pick.id); return; }
    app.innerHTML = '<section class="page-head"><h1>Pendaftar</h1></section><div class="empty card"><b>Belum ada turnamen</b><p class="muted">Buat turnamen dulu di menu Turnamen.</p></div>';
    return;
  }
  app.innerHTML = `
  <section class="page-head"><h1>Pendaftar</h1></section>
  <div class="field"><label for="rgT">Turnamen</label><select id="rgT">${usable.map((t) => `<option value="${t.id}"${t.id === tid ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select></div>
  <div id="rgSum" class="sum-row"></div>
  <div class="t-actions"><button type="button" class="btn sm" id="rgAddBtn">＋ Daftarkan peserta</button>${ctx.isAdmin ? '<button type="button" class="btn sm alt" id="rgClubs">🏷️ Rapikan klub</button>' : ''}<button type="button" class="btn sm ok" id="rgShare">📲 Bagikan daftar peserta</button></div>
  <form id="rgAdd" class="card form" novalidate hidden></form>
  <div class="toolbar">
    <input id="rgQ" type="search" placeholder="Cari nama / akun HGI / domisili…" autocomplete="off">
    <div class="chips" id="rgF">${FILTERS.map(([k, l], i) => `<button type="button" class="chip${i ? '' : ' on'}" data-f="${k}">${esc(l)}</button>`).join('')}</div>
  </div>
  <div id="rgList"></div>`;
  $('rgT').onchange = () => { location.hash = '#/pendaftar/' + $('rgT').value; };

  let data; let filter = 'all';
  const load = async () => { data = await api(`/api/admin/tournaments/${tid}/registrants`); draw(); };
  const tName = (usable.find((t) => t.id === tid) || {}).name || '';
  $('rgShare').onclick = () => openShare(tid, { kind: 'peserta' });
  if ($('rgClubs')) $('rgClubs').onclick = () => clubDialog(data, tid, load);
  $('rgAddBtn').onclick = () => {
    const f = $('rgAdd'); f.hidden = !f.hidden; if (f.hidden) return;
    const fee = data.fee;
    f.innerHTML = `
      <h2 class="form-title">Daftarkan peserta</h2>
      <div class="row2">
        <div class="field"><label for="adN">Nama panggilan *</label><input id="adN" name="nickname" maxlength="40" required></div>
        <div class="field"><label for="adA">Akun HGI *</label><input id="adA" name="account_name" maxlength="40" required autocapitalize="off"></div>
      </div>
      <div class="row2">
        <div class="field"><label for="adD">Domisili</label><input id="adD" name="domicile" maxlength="60"></div>
        <div class="field"><label for="adC">Klub</label><input id="adC" name="club" maxlength="60" list="clubList"></div>
      </div>
      <datalist id="clubList">${[...new Set(data.registrants.map((r) => r.club).filter(Boolean))].map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
      <div class="row2">
        <div class="field"><label for="adP">Posisi</label><select id="adP" name="place"><option value="auto">Otomatis (sesuai kuota)</option><option value="main">Pemain utama</option><option value="reserve">Cadangan</option></select></div>
      </div>
      ${fee.on ? `<div class="row2">
        <div class="field"><label for="adPay">Pembayaran</label><select id="adPay" name="pay"><option value="unpaid">Belum bayar (diberi batas waktu)</option><option value="cash">Lunas — tunai</option><option value="transfer">Lunas — transfer ke panitia</option><option value="waived">Gratis</option></select></div>
        <div class="field" id="adAmtF" hidden><label for="adAmt">Jumlah diterima</label><input id="adAmt" name="amount" type="number" min="${fee.amount}" step="1000" inputmode="numeric" value="${fee.amount}"><small class="muted" id="adAmtInfo"></small></div>
      </div>` : ''}
      <div class="msg"></div>
      <div class="form-actions"><button class="btn" type="submit">Daftarkan</button><button class="btn alt" type="button" id="adX">Batal</button></div>`;
    const amtInfo = () => { if (!$('adAmt')) return; const x = Number($('adAmt').value) - fee.amount; $('adAmtInfo').textContent = x > 0 ? `${rupiah(fee.amount)} biaya daftar + ${rupiah(x)} donasi hadiah` : x < 0 ? `Minimal ${rupiah(fee.amount)}` : ''; };
    if ($('adPay')) { $('adPay').onchange = () => { $('adAmtF').hidden = !['cash', 'transfer'].includes($('adPay').value); }; $('adAmt').oninput = amtInfo; }
    $('adX').onclick = () => { f.hidden = true; };
    f.onsubmit = async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(f).entries());
      if (!['cash', 'transfer'].includes(body.pay)) delete body.amount;
      const btn = f.querySelector('[type=submit]'); btn.disabled = true; f.querySelector('.msg').textContent = '';
      try {
        const x = await api(`/api/admin/tournaments/${tid}/registrants`, { method: 'POST', body });
        f.hidden = true; await load(); waConfirm(x, tName, tid, fee);
      } catch (err) { f.querySelector('.msg').className = 'msg err'; f.querySelector('.msg').textContent = err.message; }
      finally { btn.disabled = false; }
    };
    $('adN').focus();
  };
  const draw = () => {
    const rs = data.registrants;
    const main = rs.filter((r) => !r.is_reserve && !r.dropped);
    const res = rs.filter((r) => r.is_reserve && !r.dropped);
    const cnt = (s) => main.filter((r) => r.fee_status === s).length;
    $('rgSum').innerHTML = `
      <div><b>${main.length}${data.quota ? '/' + data.quota : ''}</b><span>Utama</span></div>
      <div><b>${res.length}</b><span>Cadangan</span></div>
      ${data.fee.on ? `<div><b>${cnt('paid') + cnt('waived')}</b><span>Lunas</span></div><div><b>${cnt('claimed')}</b><span>Cek bukti</span></div><div><b>${cnt('unpaid')}</b><span>Belum bayar</span></div>
      <div><b>${esc(rupiah((cnt('paid')) * data.fee.amount))}</b><span>Biaya terkumpul</span></div>` : ''}`;
    const q = $('rgQ').value.trim().toLowerCase();
    let rows = rs.filter((r) => !q || [r.nickname, r.account_name, r.domicile, r.club].some((v) => String(v || '').toLowerCase().includes(q)));
    rows = rows.filter((r) => ({
      all: true, main: !r.is_reserve && !r.dropped, reserve: r.is_reserve && !r.dropped,
      claimed: r.fee_status === 'claimed' && !r.dropped, unpaid: r.fee_status === 'unpaid' && !r.dropped, dropped: r.dropped,
    })[filter]);
    let mi = 0; let ri = 0;
    const num = new Map(rs.map((r) => [r.id, r.dropped ? '–' : r.is_reserve ? 'C' + (++ri) : String(++mi)]));
    $('rgList').innerHTML = rows.length ? rows.map((r) => row(r, num.get(r.id), data, ctx)).join('') : '<p class="muted">Tidak ada pendaftar yang cocok.</p>';
  };
  $('rgQ').oninput = draw;
  $('rgF').onclick = (e) => {
    const b = e.target.closest('button[data-f]'); if (!b) return;
    filter = b.dataset.f;
    $('rgF').querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === b));
    draw();
  };
  $('rgList').onclick = async (e) => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    const r = data.registrants.find((x) => x.id === b.dataset.id);
    const a = b.dataset.a;
    try {
      if (a === 'proof') return showProof(r);
      if (a === 'edit') return editDialog(r, data, load);
      if (a === 'delete') {
        if (!confirm(`Hapus pendaftar ${r.nickname} (${r.account_name})?${!r.is_reserve && !r.dropped ? '\n\nCadangan pertama otomatis naik menjadi pemain utama.' : ''}`)) return;
        const x = await api(`/api/admin/registrants/${r.id}`, { method: 'DELETE' });
        toast(x.promoted ? 'Dihapus. 1 cadangan naik menjadi pemain utama.' : 'Pendaftar dihapus.');
      } else {
        const body = { action: a };
        if (a === 'set_club') {
          const c = prompt(`Klub ${r.nickname} (kosongkan bila tidak ada):`, r.club || '');
          if (c === null) return;
          body.club = c;
        }
        if (a === 'reject') {
          const note = prompt('Alasan bukti ditolak (tampil ke peserta):', 'Bukti transfer tidak sesuai.');
          if (note === null) return;
          body.note = note;
        }
        if (a === 'paid' || a === 'cash') {
          const def = a === 'paid' && r.fee_paid_amount ? r.fee_paid_amount : data.fee.amount;
          const v = prompt(`Jumlah yang diterima dari ${r.nickname}${a === 'paid' ? ' (sesuai bukti)' : ' (tunai)'}:\nMinimal ${rupiah(data.fee.amount)}. Kelebihannya otomatis jadi donasi hadiah.`, String(def));
          if (v === null) return;
          body.amount = v;
        }
        if (a === 'to_reserve' && !confirm(`Jadikan ${r.nickname} CADANGAN?\n\nUrutan cadangannya mengikuti waktu daftar.`)) return;
        const x = await api(`/api/admin/registrants/${r.id}`, { method: 'POST', body });
        toast({ paid: 'Ditandai lunas.', cash: 'Ditandai lunas (cash).', waive: 'Ditandai gratis.', reject: 'Bukti ditolak.', unpaid: 'Ditandai belum bayar.', to_reserve: 'Dijadikan cadangan.', to_main: 'Dijadikan pemain utama.', restore: 'Dipulihkan sebagai cadangan.', set_club: 'Klub disimpan.' }[a]
          + (x.promoted ? ' 1 cadangan naik.' : ''));
      }
      await load();
    } catch (err) { toast(err.message, 5000); }
  };
  await load();
}

function row(r, no, data, ctx) {
  const f = FEE[r.fee_status] || FEE.none;
  const acts = [];
  if (ctx.isAdmin) {
    if (!r.dropped && !r.is_reserve && data.fee.on) {
      if (r.has_proof) acts.push(`<button type="button" class="btn sm alt" data-a="proof" data-id="${r.id}">🧾 Bukti</button>`);
      if (r.fee_status === 'claimed') acts.push(`<button type="button" class="btn sm" data-a="paid" data-id="${r.id}">✓ Terima</button><button type="button" class="btn sm ghost-d" data-a="reject" data-id="${r.id}">Tolak</button>`);
      if (r.fee_status === 'unpaid') acts.push(`<button type="button" class="btn sm" data-a="cash" data-id="${r.id}">Bayar cash</button><button type="button" class="btn sm alt" data-a="waive" data-id="${r.id}">Gratiskan</button>`);
      if (['paid', 'waived'].includes(r.fee_status)) acts.push(`<button type="button" class="btn sm alt" data-a="unpaid" data-id="${r.id}">Batalkan lunas</button>`);
    }
    if (!r.dropped && !r.is_reserve) acts.push(`<button type="button" class="btn sm alt" data-a="to_reserve" data-id="${r.id}">Jadikan cadangan</button>`);
    if (!r.dropped && r.is_reserve) acts.push(`<button type="button" class="btn sm alt" data-a="to_main" data-id="${r.id}">Jadikan utama</button>`);
    if (r.dropped) acts.push(`<button type="button" class="btn sm alt" data-a="restore" data-id="${r.id}">Pulihkan</button>`);
    acts.push(`<button type="button" class="btn sm alt" data-a="edit" data-id="${r.id}">✏️ Ubah data</button>`);
    acts.push(`<button type="button" class="btn sm ghost-d" data-a="delete" data-id="${r.id}">Hapus</button>`);
  }
  const due = r.fee_status === 'unpaid' && r.fee_due ? `<small class="muted">Batas bayar ${esc(fmtDate(r.fee_due))}</small>` : '';
  const note = r.fee_reject_note && r.fee_status === 'unpaid' ? `<small class="err-text">Ditolak: ${esc(r.fee_reject_note)}</small>` : '';
  return `
  <article class="rg-row${r.dropped ? ' dim' : ''}">
    <div class="rg-no">${esc(no)}</div>
    <div class="rg-main">
      <div class="rg-name"><b>${esc(r.nickname)}</b> <span class="muted">${esc(r.account_name)}</span></div>
      <div class="small muted">${r.club ? `<b>${esc(r.club)}</b> · ` : ''}${esc(r.domicile || '')} · daftar ${esc(fmtDate(r.created_at))}</div>
      <div class="rg-tags">${r.by_admin ? '<span class="status st-draft">didaftarkan admin</span>' : ''}${r.is_reserve && !r.dropped ? '<span class="status st-done">Cadangan</span>' : ''}${r.dropped ? '<span class="status st-draft">Gugur</span>' : ''}${data.fee.on && f.t ? `<span class="status ${f.c}">${esc(f.t)}${r.fee_method ? ' · ' + esc(r.fee_method) : ''}</span>` : ''}${due}${note}${r.fee_paid_amount && ['claimed', 'paid'].includes(r.fee_status) ? `<small>${r.fee_status === 'claimed' ? 'Mengaku bayar' : 'Dibayar'} <b>${esc(rupiah(r.fee_paid_amount))}</b>${r.fee_paid_amount > data.fee.amount ? ` <span class="ok-text">(+${esc(rupiah(r.fee_paid_amount - data.fee.amount))} donasi)</span>` : ''}</small>` : ''}</div>
      ${acts.length ? `<div class="t-actions">${acts.join('')}</div>` : ''}
    </div>
  </article>`;
}

function showProof(r) {
  const d = document.createElement('dialog');
  d.className = 'proof-dlg';
  d.innerHTML = `<div class="proof-head"><b>Bukti transfer · ${esc(r.nickname)}</b><button type="button" class="btn sm alt" value="close">Tutup</button></div>
    <img src="/api/admin/registrants/${r.id}/proof?ts=${Date.now()}" alt="Bukti transfer ${esc(r.nickname)}">`;
  d.querySelector('button').onclick = () => d.close();
  d.addEventListener('close', () => d.remove());
  document.body.appendChild(d);
  d.showModal();
}

// Pesan WA konfirmasi untuk peserta yang didaftarkan admin
function waConfirm(x, tName, tid, fee) {
  const r = x.registrant;
  const link = `${location.origin}/#/t/${tid}`;
  const pay = !fee.on || r.is_reserve ? '' : r.fee_status === 'unpaid'
    ? `\n💳 Biaya daftar minimal *${rupiah(fee.amount)}* (lebih dari itu dihitung donasi hadiah), bayar paling lambat ${fmtDate(r.fee_due)}. Kirim bukti lewat halaman turnamen → "Cek pendaftaran saya".`
    : r.fee_status === 'paid' ? `\n✅ Pembayaran ${rupiah(r.fee_paid_amount)} sudah diterima${x.extra ? ` (termasuk donasi ${rupiah(x.extra)} — terima kasih 🙏)` : ''}.` : '\n✅ Bebas biaya daftar.';
  const text = `Halo *${r.nickname}* (${r.account_name}), kamu sudah didaftarkan di *${tName}* sebagai ${r.is_reserve ? `*cadangan nomor ${x.position}*` : `*pemain utama nomor ${x.position}*`}.${pay}\n\nInfo turnamen: ${link}\n\n_DOMINOX · Platform Turnamen Domino_`;
  const d = document.createElement('dialog'); d.className = 'share-dlg';
  d.innerHTML = `<div class="proof-head"><b>✅ ${esc(r.nickname)} terdaftar</b><button type="button" class="btn sm alt" data-x>Tutup</button></div>
    <pre class="sh-text">${esc(text)}</pre>
    <div class="sh-btns"><button type="button" class="btn ok" data-wa>💬 Kirim konfirmasi WA</button></div>`;
  document.body.appendChild(d); d.addEventListener('close', () => d.remove());
  d.querySelector('[data-x]').onclick = () => d.close();
  d.querySelector('[data-wa]').onclick = () => window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
  d.showModal();
}

// Gabungkan ejaan klub yang berbeda menjadi satu nama
function clubDialog(data, tid, reload) {
  const key = (c) => String(c || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const groups = {};
  data.registrants.filter((r) => r.club && !r.dropped).forEach((r) => { const k = key(r.club); (groups[k] = groups[k] || { names: new Set(), n: 0 }).n++; groups[k].names.add(r.club); });
  const list = Object.entries(groups).sort((a, b) => b[1].n - a[1].n);
  const d = document.createElement('dialog'); d.className = 'share-dlg';
  d.innerHTML = `<div class="proof-head"><b>🏷️ Rapikan klub</b><button type="button" class="btn sm alt" data-x>Tutup</button></div>
    ${list.length ? `<p class="small muted">Centang ejaan yang sebenarnya klub yang sama, lalu tulis nama yang benar.</p>
    <ul class="plist">${list.map(([k, g]) => `<li><label class="check"><input type="checkbox" value="${esc(k)}"><span><b>${[...g.names].map(esc).join(' / ')}</b> <small class="muted">${g.n} pemain</small></span></label></li>`).join('')}</ul>
    <div class="field"><label for="clTo">Nama klub yang benar</label><input id="clTo" maxlength="60"></div>
    <div class="msg"></div><div class="sh-btns"><button type="button" class="btn" data-go>Gabungkan</button></div>` : '<p class="muted">Belum ada pendaftar yang mengisi klub.</p>'}`;
  document.body.appendChild(d); d.addEventListener('close', () => d.remove());
  d.querySelector('[data-x]').onclick = () => d.close();
  d.querySelectorAll('input[type=checkbox]').forEach((c) => { c.onchange = () => { const first = d.querySelector('input[type=checkbox]:checked'); if (first && !d.querySelector('#clTo').value) d.querySelector('#clTo').value = [...groups[first.value].names][0]; }; });
  const go = d.querySelector('[data-go]');
  if (go) go.onclick = async () => {
    const from = [...d.querySelectorAll('input[type=checkbox]:checked')].map((c) => c.value);
    const to = d.querySelector('#clTo').value.trim();
    if (!from.length || !to) { d.querySelector('.msg').textContent = 'Centang klub dan isi nama yang benar.'; return; }
    try { const r = await api(`/api/admin/tournaments/${tid}/clubs`, { method: 'POST', body: { from, to } }); toast(`${r.changed} pemain dipindah ke klub "${to}".`); d.close(); reload(); }
    catch (e) { d.querySelector('.msg').textContent = e.message; }
  };
  d.showModal();
}

// Koreksi nama / akun HGI / domisili / klub
function editDialog(r, data, reload) {
  const d = document.createElement('dialog'); d.className = 'share-dlg';
  d.innerHTML = `<div class="proof-head"><b>✏️ Ubah data ${esc(r.nickname)}</b><button type="button" class="btn sm alt" data-x>Tutup</button></div>
    <form class="form" novalidate>
      <div class="field"><label for="edN">Nama panggilan *</label><input id="edN" name="nickname" maxlength="40" value="${esc(r.nickname)}"></div>
      <div class="field"><label for="edA">Akun HGI *</label><input id="edA" name="account_name" maxlength="40" value="${esc(r.account_name)}" autocapitalize="off" spellcheck="false">
        <small class="muted">Poin Juara Umum seri ini ikut pindah ke akun yang benar. Peserta tetap bisa membuka "Pendaftaran saya" di HP-nya.</small></div>
      <div class="row2">
        <div class="field"><label for="edD">Domisili</label><input id="edD" name="domicile" maxlength="60" value="${esc(r.domicile || '')}"></div>
        <div class="field"><label for="edC">Klub</label><input id="edC" name="club" maxlength="60" value="${esc(r.club || '')}"></div>
      </div>
      <div class="msg"></div><div class="form-actions"><button class="btn" type="submit">Simpan</button></div>
    </form>`;
  document.body.appendChild(d); d.addEventListener('close', () => d.remove());
  d.querySelector('[data-x]').onclick = () => d.close();
  d.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    const body = { action: 'edit', ...Object.fromEntries(new FormData(e.target).entries()) };
    if (body.account_name.trim().toLowerCase() !== r.account_name.toLowerCase() && !confirm(`Ganti akun HGI\n${r.account_name} → ${body.account_name.trim()}?`)) return;
    try { await api(`/api/admin/registrants/${r.id}`, { method: 'POST', body }); toast('Data peserta diperbarui.'); d.close(); reload(); }
    catch (err) { const m = d.querySelector('.msg'); m.className = 'msg err'; m.textContent = err.message; }
  };
  d.showModal();
}
