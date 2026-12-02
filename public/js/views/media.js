// Menu Flyer & Piagam (admin): logo penyelenggara, flyer (unggah / otomatis), piagam juara (cetak & kirim WA)
import { api } from '../api.js';
import { $, esc, toast, loading } from '../ui.js';
import { makeFlyer, loadImg } from '../flyer.js';
import { certCanvas, parseRecipients, cleanSignature, roman } from '../cert.js';

const LAST = 'dx3.mediaTid';

// Perkecil gambar sebelum diunggah (hemat kuota & penyimpanan)
export async function shrink(file, max, type = 'image/jpeg') {
  const url = URL.createObjectURL(file);
  try {
    const im = await loadImg(url); if (!im) throw new Error('Gambar tidak bisa dibaca.');
    const s = Math.min(1, max / Math.max(im.width, im.height));
    const cv = document.createElement('canvas'); cv.width = Math.round(im.width * s); cv.height = Math.round(im.height * s);
    cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
    return await new Promise((ok) => cv.toBlob((b) => ok(new File([b], type === 'image/png' ? 'x.png' : 'x.jpg', { type })), type, 0.88));
  } finally { URL.revokeObjectURL(url); }
}
const toFile = (cv, name, type = 'image/jpeg') => new Promise((ok) => cv.toBlob((b) => ok(new File([b], name, { type })), type, 0.92));
const safeName = (s) => String(s || '').replace(/[^\w-]+/g, '_').replace(/_+/g, '_').slice(0, 40);

async function shareOrDownload(file, text) {
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], text }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  toast('Gambar diunduh. Kirim lewat WhatsApp dari galeri.', 4500);
}

export async function renderMedia(app, ctx, tid) {
  loading(app);
  const { tournaments } = await api('/api/admin/tournaments');
  const usable = tournaments.filter((t) => !t.archived && t.status !== 'cancelled');
  if (!tid) {
    let last = null; try { last = localStorage.getItem(LAST); } catch { /* abaikan */ }
    const pick = usable.find((t) => t.id === last) || usable.find((t) => t.status === 'registration') || usable.find((t) => t.status === 'ongoing') || usable[0];
    if (pick) { location.replace('#/media/' + pick.id); return; }
    app.innerHTML = '<section class="page-head"><h1>Flyer &amp; Piagam</h1></section><div class="empty card"><b>Belum ada turnamen</b></div>';
    return;
  }
  try { localStorage.setItem(LAST, tid); } catch { /* abaikan */ }
  const t = usable.find((x) => x.id === tid) || tournaments.find((x) => x.id === tid);
  if (!t) throw new Error('Turnamen tidak ditemukan.');
  const [{ cert }, ko, reg] = await Promise.all([
    api(`/api/admin/tournaments/${tid}/cert`),
    api(`/api/admin/tournaments/${tid}/knockout`).catch(() => ({ exists: false })),
    ['registration', 'ongoing', 'completed'].includes(t.status) ? api(`/api/public/tournaments/${tid}/registrants`).catch(() => null) : null,
  ]);
  const pubT = reg ? reg.tournament : { ...t, series_name: t.series_name, main_count: 0, fee: t.fee || {} };
  const A = ctx.isAdmin;
  const link = `${location.origin}/#/t/${tid}/daftar`;
  const sigUrl = (n) => (cert['s' + n + '_sig'] ? `/api/admin/tournaments/${tid}/cert/sig/${n}?v=${Date.now()}` : null);

  const autoRecipients = () => {
    if (!ko.exists || !ko.complete) return '';
    const max = $('cMax') ? Number($('cMax').value) : cert.max_place;
    return ko.podium.filter((p) => p.pair && p.place <= max).map((p) => `Juara ${p.place} | ${p.pair.name}`).join('\n');
  };
  const draftKey = `dx3.cert.${tid}`;
  let recip = ''; try { recip = localStorage.getItem(draftKey) || ''; } catch { /* abaikan */ }
  if (!recip.trim()) recip = autoRecipients();

  app.innerHTML = `
  <section class="page-head"><h1>Flyer &amp; Piagam</h1></section>
  <div class="field"><label for="mdT">Turnamen</label><select id="mdT">${usable.map((x) => `<option value="${x.id}"${x.id === tid ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>

  <section class="card">
    <h2 class="h2">Logo penyelenggara</h2>
    <div class="logo-row">${t.logo_url ? `<img src="${esc(t.logo_url)}" alt="Logo" class="logo-prev">` : '<div class="logo-prev empty-logo">Logo DominoX</div>'}
      <p class="small muted">Dipakai di flyer & piagam. Pakai PNG berlatar transparan agar rapi.</p></div>
    ${A ? `<div class="t-actions"><label class="btn sm alt file-btn">Pilih logo<input type="file" id="logoIn" accept="image/*" hidden></label>${t.logo_url ? '<button type="button" class="btn sm ghost-d" id="logoDel">Hapus</button>' : ''}</div>` : ''}
  </section>

  <section class="card">
    <h2 class="h2">Flyer</h2>
    <p class="small muted">${t.flyer_url ? 'Flyer unggahan tampil di halaman publik saat pendaftaran dibuka.' : 'Belum ada flyer unggahan — halaman publik memakai <b>flyer otomatis</b> di bawah (selalu terbaru: kuota, biaya, QR pendaftaran).'}</p>
    <div class="flyer-box" id="flyerBox"><p class="muted">Menyiapkan flyer…</p></div>
    <div class="t-actions">
      <button type="button" class="btn sm ok" id="flyShare">📲 Kirim / unduh flyer</button>
      ${A ? `<label class="btn sm alt file-btn">Unggah flyer sendiri<input type="file" id="flyIn" accept="image/*" hidden></label>${t.flyer_url ? '<button type="button" class="btn sm ghost-d" id="flyDel">Pakai flyer otomatis</button>' : ''}` : ''}
    </div>
  </section>

  <section class="card">
    <h2 class="h2">Piagam juara</h2>
    <form id="certForm" class="form" novalidate>
      <div class="field"><label for="cTitle">Judul</label><input id="cTitle" name="title" maxlength="60" value="${esc(cert.title)}"><small class="muted">Kata pertama tampil kecil di atas, sisanya besar.</small></div>
      <div class="row2">
        <div class="field"><label for="cPlace">Tempat &amp; tanggal</label><input id="cPlace" name="place" maxlength="80" value="${esc(cert.place)}" placeholder="Depok, 1 Desember 2026"></div>
        <div class="field"><label for="cMax">Piagam sampai</label><select id="cMax" name="max_place">${[1, 2, 3, 4, 8].map((n) => `<option value="${n}"${n === cert.max_place ? ' selected' : ''}>Juara ${n === 1 ? '1 saja' : '1–' + n}</option>`).join('')}</select></div>
      </div>
      <div class="field"><label for="cMode">Cetak untuk</label><select id="cMode" name="mode"><option value="player"${cert.mode === 'player' ? ' selected' : ''}>Setiap pemain (2 lembar per pasangan)</option><option value="pair"${cert.mode === 'pair' ? ' selected' : ''}>Setiap pasangan (1 lembar)</option></select></div>
      <div class="row2">${[1, 2].map((n) => `
        <fieldset class="sig-f"><legend>Tanda tangan ${n === 1 ? 'kiri' : 'kanan'}</legend>
          <div class="field"><label for="cR${n}">Jabatan</label><input id="cR${n}" name="s${n}_role" maxlength="60" value="${esc(cert['s' + n + '_role'])}"></div>
          <div class="field"><label for="cN${n}">Nama</label><input id="cN${n}" name="s${n}_name" maxlength="60" value="${esc(cert['s' + n + '_name'])}"></div>
          <div class="sig-prev">${sigUrl(n) ? `<img src="${sigUrl(n)}" alt="Tanda tangan ${n}">` : '<span class="muted small">Belum ada gambar tanda tangan</span>'}</div>
          ${A ? `<div class="t-actions"><label class="btn sm alt file-btn">Foto ttd<input type="file" data-sig="${n}" accept="image/*" hidden></label>${sigUrl(n) ? `<button type="button" class="btn sm ghost-d" data-sigdel="${n}">Hapus</button>` : ''}</div>` : ''}
        </fieldset>`).join('')}</div>
      <p class="small muted">Tips: foto tanda tangan di kertas putih, potong rapat. Latar putih otomatis dibuat transparan.</p>
      ${A ? '<div class="msg"></div><div class="form-actions"><button class="btn alt" type="submit">💾 Simpan pengaturan</button></div>' : ''}
    </form>
    <div class="field"><label for="cRec">Penerima <small class="muted">(satu baris: Peringkat | Nama / Nama)</small></label>
      <textarea id="cRec" rows="5" placeholder="Juara 1 | Eccik / Prilly">${esc(recip)}</textarea>
      <small class="muted">${ko.exists && ko.complete ? 'Terisi otomatis dari hasil babak gugur.' : 'Babak gugur belum selesai — isi manual bila perlu.'} Bisa ditambah, mis. <code>Juara Umum 1 | Eccik</code> atau <code>Pemain Terbaik | Nana</code>.</small></div>
    <div class="t-actions"><button type="button" class="btn sm alt" id="cAuto">🏆 Ambil juara</button><button type="button" class="btn sm" id="cPrint">🖨️ Cetak semua / PDF</button></div>
    <div id="cList" class="cert-list"></div>
  </section>`;

  $('mdT').onchange = () => { location.hash = '#/media/' + $('mdT').value; };
  const reload = () => renderMedia(app, ctx, tid);

  // ---- Flyer
  let flyerCanvas = null;
  (async () => {
    const box = $('flyerBox');
    if (t.flyer_url) { box.innerHTML = `<img src="${esc(t.flyer_url)}" alt="Flyer">`; return; }
    flyerCanvas = await makeFlyer(pubT, link);
    const img = new Image(); img.alt = 'Flyer otomatis'; img.src = flyerCanvas.toDataURL('image/jpeg', 0.85);
    box.textContent = ''; box.appendChild(img);
  })();
  $('flyShare').onclick = async () => {
    try {
      let file;
      if (t.flyer_url) { const b = await (await fetch(t.flyer_url)).blob(); file = new File([b], `Flyer_${safeName(t.name)}.${b.type === 'image/png' ? 'png' : 'jpg'}`, { type: b.type }); }
      else { flyerCanvas = flyerCanvas || await makeFlyer(pubT, link); file = await toFile(flyerCanvas, `Flyer_${safeName(t.name)}.jpg`); }
      await shareOrDownload(file, `📢 *${t.name}*\nDaftar di sini: ${link}`);
    } catch (e) { toast(e.message, 5000); }
  };
  const upload = async (path, file) => { const f = new FormData(); f.set('photo', file); await api(path, { method: 'POST', form: f }); };
  if (A) {
    $('logoIn').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { await upload(`/api/admin/tournaments/${tid}/logo`, await shrink(f, 512, 'image/png')); toast('Logo disimpan.'); reload(); } catch (err) { toast(err.message, 5000); } };
    if ($('logoDel')) $('logoDel').onclick = async () => { if (!confirm('Hapus logo?')) return; await api(`/api/admin/tournaments/${tid}/logo`, { method: 'DELETE' }); reload(); };
    $('flyIn').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { await upload(`/api/admin/tournaments/${tid}/flyer`, await shrink(f, 1600)); toast('Flyer diunggah.'); reload(); } catch (err) { toast(err.message, 5000); } };
    if ($('flyDel')) $('flyDel').onclick = async () => { if (!confirm('Hapus flyer unggahan dan pakai flyer otomatis?')) return; await api(`/api/admin/tournaments/${tid}/flyer`, { method: 'DELETE' }); reload(); };
  }

  // ---- Piagam
  const formVals = () => Object.fromEntries(new FormData($('certForm')).entries());
  const base = () => {
    const v = formVals();
    const sigImg = (n) => { const im = app.querySelector(`.sig-prev img[alt="Tanda tangan ${n}"]`); return im ? im.src : null; };
    return { title: v.title, place: v.place, event: t.name, logo: t.logo_url, sigs: [1, 2].map((n) => ({ role: v[`s${n}_role`], name: v[`s${n}_name`], img: sigImg(n) })) };
  };
  const people = () => parseRecipients($('cRec').value, $('cMode').value);
  const drawList = () => {
    const ps = people();
    $('cList').innerHTML = ps.length ? `<ul class="plist">${ps.map((p, i) => `<li><span class="nm"><b>${esc(p.name)}</b><small>${esc(roman(p.rank))}${p.partner ? ' · bersama ' + esc(p.partner) : ''}</small></span><button type="button" class="btn sm ok" data-cert="${i}">📲 Kirim</button></li>`).join('')}</ul>` : '<p class="muted small">Belum ada penerima.</p>';
  };
  $('cRec').oninput = () => { try { localStorage.setItem(draftKey, $('cRec').value); } catch { /* abaikan */ } drawList(); };
  $('cMode').addEventListener('change', drawList);
  $('cAuto').onclick = () => {
    const r = autoRecipients();
    if (!r) return toast('Babak gugur belum selesai, juara belum bisa diambil otomatis.', 4500);
    $('cRec').value = r; try { localStorage.removeItem(draftKey); } catch { /* abaikan */ } drawList(); toast('Juara terisi dari hasil babak gugur.');
  };
  $('cList').onclick = async (e) => {
    const b = e.target.closest('[data-cert]'); if (!b) return;
    const p = people()[Number(b.dataset.cert)]; const old = b.textContent; b.disabled = true; b.textContent = 'Membuat…';
    try {
      const cv = await certCanvas({ ...base(), ...p });
      const file = await toFile(cv, `Piagam_${safeName(p.rank)}_${safeName(p.name)}.jpg`);
      await shareOrDownload(file, `🏆 Selamat *${p.name}*! Piagam ${roman(p.rank)} — ${t.name}. Terima kasih sudah ikut bermain.\n\n_DOMINOX · by Nana_`);
    } catch (err) { toast(err.message, 5000); } finally { b.disabled = false; b.textContent = old; }
  };
  $('cPrint').onclick = async () => {
    const ps = people(); if (!ps.length) return toast('Isi daftar penerima dulu.', 4000);
    const w = window.open('', '_blank'); if (!w) return toast('Pop-up diblokir. Izinkan pop-up untuk mencetak.', 5000);
    w.document.write('<p style="font:16px sans-serif;padding:20px">Menyiapkan piagam…</p>');
    const imgs = [];
    for (const p of ps) imgs.push((await certCanvas({ ...base(), ...p })).toDataURL('image/jpeg', 0.92));
    w.document.open();
    w.document.write(`<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>Piagam ${esc(t.name)}</title><style>
      @page{size:A4 landscape;margin:0}body{margin:0;background:#ddd}img{display:block;width:297mm;height:210mm;page-break-after:always;margin:0 auto}
      img:last-child{page-break-after:auto}@media screen{img{width:100%;height:auto;max-width:1100px;margin:10px auto;box-shadow:0 2px 10px rgba(0,0,0,.2)}}
      </style></head><body>${imgs.map((s) => `<img src="${s}" alt="">`).join('')}<script>window.onload=function(){setTimeout(function(){window.print()},500)}<\/script></body></html>`);
    w.document.close();
  };
  drawList();
  if (!A) return;
  app.querySelectorAll('[data-sig]').forEach((inp) => {
    inp.onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { await upload(`/api/admin/tournaments/${tid}/cert/sig/${inp.dataset.sig}`, await cleanSignature(f)); toast('Tanda tangan disimpan.'); reload(); }
      catch (err) { toast(err.message, 5000); }
    };
  });
  app.querySelectorAll('[data-sigdel]').forEach((b) => {
    b.onclick = async () => { if (!confirm('Hapus tanda tangan?')) return; await api(`/api/admin/tournaments/${tid}/cert/sig/${b.dataset.sigdel}`, { method: 'DELETE' }); reload(); };
  });
  $('certForm').onsubmit = async (e) => {
    e.preventDefault();
    try { await api(`/api/admin/tournaments/${tid}/cert`, { method: 'PUT', body: formVals() }); toast('Pengaturan piagam disimpan.'); }
    catch (err) { toast(err.message, 5000); }
  };
}
