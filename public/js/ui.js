// Alat bantu tampilan DominoX v3
export const $ = (id) => document.getElementById(id);

export function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function toast(text, ms = 3200) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

const WIB = 7 * 3600e3;
// ISO → "2026-12-10T20:00" (WIB) untuk <input type=datetime-local>
export function toLocalInput(iso) {
  if (!iso) return '';
  return new Date(new Date(iso).getTime() + WIB).toISOString().slice(0, 16);
}
// ISO → "Kam, 10 Des 2026 · 20.00 WIB"
export function fmtDate(iso, withTime = true) {
  if (!iso) return '—';
  const d = new Date(iso);
  const opt = { timeZone: 'Asia/Jakarta', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' };
  let s = d.toLocaleDateString('id-ID', opt);
  if (withTime) s += ' · ' + d.toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }) + ' WIB';
  return s;
}
export function rupiah(n) {
  return 'Rp' + Number(n || 0).toLocaleString('id-ID');
}

export const STATUS = {
  draft: { label: 'Draft', cls: 'st-draft' },
  registration: { label: 'Pendaftaran', cls: 'st-reg' },
  ongoing: { label: 'Berjalan', cls: 'st-live' },
  completed: { label: 'Selesai', cls: 'st-done' },
  cancelled: { label: 'Dibatalkan', cls: 'st-cancel' },
};
export function statusBadge(s) {
  const x = STATUS[s] || { label: s, cls: '' };
  return `<span class="status ${x.cls}">${esc(x.label)}</span>`;
}

// Kirim form dengan tombol terkunci & pesan error di .msg
export function bindForm(form, handler) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    const msg = form.querySelector('.msg');
    if (msg) { msg.className = 'msg'; msg.textContent = ''; }
    if (btn) btn.disabled = true;
    try {
      await handler(new FormData(form));
    } catch (err) {
      if (msg) { msg.className = 'msg err'; msg.textContent = err.message; msg.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
      else toast(err.message, 5000);
    } finally {
      if (btn) btn.disabled = false;
    }
  });
}

// Ubah FormData jadi objek; checkbox yang tidak dicentang = false
export function formObject(form, fd) {
  const o = {};
  for (const [k, v] of fd.entries()) o[k] = v;
  form.querySelectorAll('input[type=checkbox][name]').forEach((c) => { o[c.name] = c.checked; });
  return o;
}

export function loading(el, text = 'Memuat…') {
  el.innerHTML = `<p class="muted">${esc(text)}</p>`;
}
