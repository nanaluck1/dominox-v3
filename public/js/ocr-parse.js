// Pembacaan teks layar "PERHITUNGAN" HGI (tanpa DOM — dipakai di HP & di server)
export const alnum = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Kotak kiri atas: "Kamar: 912321" & "Skor: 4 : 7"
export function parseHeader(text) {
  const t = String(text || '').replace(/[|]/g, ' ');
  const room = (t.match(/kamar\D{0,4}(\d{4,9})/i) || [])[1] || null;
  const sm = t.match(/sk[o0]r\D{0,4}(\d{1,2})\s*[:;.,\-]\s*(\d{1,2})/i);
  return { room, left: sm ? Number(sm[1]) : null, right: sm ? Number(sm[2]) : null };
}

// Seberapa cocok nama-nama pemain dengan teks hasil baca (nama di HGI sering terpotong "Agus Be ..")
function hits(text, names) {
  const t = alnum(text);
  return names.filter((n) => { const a = alnum(n); return a.length >= 3 && t.includes(a.slice(0, Math.min(a.length, 6))); }).length;
}

// left/rightText: teks baris nama kartu kiri & kanan. mine/opp: daftar nama (akun HGI & panggilan) tiap pasangan
// Hasil: mineSide 'left' | 'right' | null, nameOk = kedua sisi cocok minimal 1 pemain
export function matchSides(leftText, rightText, mine, opp) {
  const lm = hits(leftText, mine); const lo = hits(leftText, opp);
  const rm = hits(rightText, mine); const ro = hits(rightText, opp);
  const asLeft = lm + ro; const asRight = rm + lo;
  if (asLeft === 0 && asRight === 0) return { mineSide: null, nameOk: false };
  if (asLeft >= asRight) return { mineSide: 'left', nameOk: lm > 0 && ro > 0 && asLeft > asRight };
  return { mineSide: 'right', nameOk: rm > 0 && lo > 0 };
}
