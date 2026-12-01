// Pemanggil API DominoX v3
export async function api(path, { method = 'GET', body, form } = {}) {
  const opt = { method, headers: {}, credentials: 'same-origin' };
  if (form) opt.body = form;
  if (body !== undefined) {
    opt.headers['Content-Type'] = 'application/json';
    opt.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, opt);
  } catch {
    throw new Error('Tidak ada koneksi internet. Coba lagi.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* bukan JSON */ }
  if (!res.ok || !data || data.ok === false) {
    const err = new Error((data && data.error) || `Gagal (${res.status}).`);
    err.code = data && data.code;
    err.status = res.status;
    throw err;
  }
  return data;
}
