// Menu Pendaftar (admin): verifikasi bayar, cadangan, hapus
import { api } from '../api.js';
import { $, esc, toast, fmtDate, rupiah, loading } from '../ui.js';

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
  <div class="toolbar">
    <input id="rgQ" type="search" placeholder="Cari nama / akun HGI / domisili…" autocomplete="off">
    <div class="chips" id="rgF">${FILTERS.map(([k, l], i) => `<button type="button" class="chip${i ? '' : ' on'}" data-f="${k}">${esc(l)}</button>`).join('')}</div>
  </div>
  <div id="rgList"></div>`;
  $('rgT').onchange = () => { location.hash = '#/pendaftar/' + $('rgT').value; };

  let data; let filter = 'all';
  const load = async () => { data = await api(`/api/admin/tournaments/${tid}/registrants`); draw(); };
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
    let rows = rs.filter((r) => !q || [r.nickname, r.account_name, r.domicile].some((v) => String(v || '').toLowerCase().includes(q)));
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
      if (a === 'delete') {
        if (!confirm(`Hapus pendaftar ${r.nickname} (${r.account_name})?${!r.is_reserve && !r.dropped ? '\n\nCadangan pertama otomatis naik menjadi pemain utama.' : ''}`)) return;
        const x = await api(`/api/admin/registrants/${r.id}`, { method: 'DELETE' });
        toast(x.promoted ? 'Dihapus. 1 cadangan naik menjadi pemain utama.' : 'Pendaftar dihapus.');
      } else {
        const body = { action: a };
        if (a === 'reject') {
          const note = prompt('Alasan bukti ditolak (tampil ke peserta):', 'Bukti transfer tidak sesuai.');
          if (note === null) return;
          body.note = note;
        }
        if (a === 'to_reserve' && !confirm(`Jadikan ${r.nickname} CADANGAN?\n\nUrutan cadangannya mengikuti waktu daftar.`)) return;
        const x = await api(`/api/admin/registrants/${r.id}`, { method: 'POST', body });
        toast({ paid: 'Ditandai lunas.', cash: 'Ditandai lunas (cash).', waive: 'Ditandai gratis.', reject: 'Bukti ditolak.', unpaid: 'Ditandai belum bayar.', to_reserve: 'Dijadikan cadangan.', to_main: 'Dijadikan pemain utama.', restore: 'Dipulihkan sebagai cadangan.' }[a]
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
    acts.push(`<button type="button" class="btn sm ghost-d" data-a="delete" data-id="${r.id}">Hapus</button>`);
  }
  const due = r.fee_status === 'unpaid' && r.fee_due ? `<small class="muted">Batas bayar ${esc(fmtDate(r.fee_due))}</small>` : '';
  const note = r.fee_reject_note && r.fee_status === 'unpaid' ? `<small class="err-text">Ditolak: ${esc(r.fee_reject_note)}</small>` : '';
  return `
  <article class="rg-row${r.dropped ? ' dim' : ''}">
    <div class="rg-no">${esc(no)}</div>
    <div class="rg-main">
      <div class="rg-name"><b>${esc(r.nickname)}</b> <span class="muted">${esc(r.account_name)}</span></div>
      <div class="small muted">${esc(r.domicile || '')} · daftar ${esc(fmtDate(r.created_at))}</div>
      <div class="rg-tags">${r.is_reserve && !r.dropped ? '<span class="status st-done">Cadangan</span>' : ''}${r.dropped ? '<span class="status st-draft">Gugur</span>' : ''}${data.fee.on && f.t ? `<span class="status ${f.c}">${esc(f.t)}${r.fee_method ? ' · ' + esc(r.fee_method) : ''}</span>` : ''}${due}${note}</div>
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
