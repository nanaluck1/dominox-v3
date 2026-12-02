// Setting kamar HGI untuk turnamen (dipakai server & browser).
// Disimpan di online_json.room; online_json.room_rules (teks) dibuat otomatis dari sini agar teks WA dll tetap sama.

export const ROOM_DEFAULT = { kategori: 'ganda', peraturan: '7poin', counter: false, chat: false, auto: false, sandi: 'none', note: '' };
export const ROOM_OPTS = {
  kategori: { ganda: 'Ganda', tunggal: 'Tunggal' },
  peraturan: { '7poin': '7 Poin', '8ronde': '8 Ronde' },
  sandi: { none: 'Tidak ada', lawan: 'Disepakati dengan lawan' },
};

// Setting kamar sebuah turnamen. Turnamen lama yang hanya punya teks bebas → { legacy: true, lines }
export function roomOf(on = {}) {
  if (on.room && typeof on.room === 'object') return { ...ROOM_DEFAULT, ...on.room };
  const txt = typeof on.room_rules === 'string' ? on.room_rules.trim() : '';
  if (txt && txt !== 'Penghitung kartu: MATI\nChat: MATI' && txt !== roomText(ROOM_DEFAULT)) {
    return { legacy: true, lines: on.room_rules.split('\n').map((x) => x.trim()).filter(Boolean) };
  }
  return { ...ROOM_DEFAULT };
}

// Baris aturan (untuk teks WA, aturan main, dll.)
export function roomLines(room) {
  if (room.legacy) return room.lines;
  const L = [
    'Buat kamar: Gardu → Buat → Domino Partner',
    `Kategori: ${ROOM_OPTS.kategori[room.kategori] || 'Ganda'}`,
    `Peraturan: ${ROOM_OPTS.peraturan[room.peraturan] || '7 Poin'}`,
    `Penghitung kartu: ${room.counter ? 'Pakai' : 'Tidak pakai'}`,
    `Chat: ${room.chat ? 'Pakai' : 'Tidak pakai'}`,
    `Auto main: ${room.auto ? 'Izinkan' : 'Larang'}`,
    `Kata sandi: ${ROOM_OPTS.sandi[room.sandi] || 'Tidak ada'}`,
  ];
  String(room.note || '').split('\n').map((x) => x.trim()).filter(Boolean).forEach((x) => L.push(x));
  return L;
}
export const roomText = (room) => roomLines(room).join('\n');
// Satu baris ringkas untuk teks WA
export function roomShort(room) {
  if (room.legacy) return room.lines.join(' · ');
  return [`Domino Partner ${ROOM_OPTS.kategori[room.kategori] || 'Ganda'}`, ROOM_OPTS.peraturan[room.peraturan] || '7 Poin',
    room.counter ? 'penghitung kartu ON' : 'penghitung kartu OFF', room.chat ? 'chat ON' : 'chat OFF', room.auto ? 'auto main boleh' : 'auto main dilarang',
    room.sandi === 'lawan' ? 'sandi disepakati' : 'tanpa sandi'].join(' · ');
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Kartu checklist "Setting Kamar HGI". compact = versi ringkas (kotak peserta / form lapor)
export function roomCardHtml(room, imgUrl = null, { compact = false } = {}) {
  if (room.legacy) {
    if (!room.lines.length && !imgUrl) return '';
    return `<div class="room-card${compact ? ' compact' : ''}"><div class="room-h"><b>🎮 Setting kamar HGI</b>${imgUrl ? `<button type="button" class="room-img-btn" data-room-img="${esc(imgUrl)}">📷 Lihat contoh</button>` : ''}</div>
      <ul class="room-list">${room.lines.map((x) => `<li class="on"><i>✓</i><span>${esc(x)}</span></li>`).join('')}</ul></div>`;
  }
  const item = (ok, label, value) => `<li class="${ok ? 'on' : 'off'}"><i>${ok ? '✓' : '✕'}</i><span>${esc(label)}</span><b>${esc(value)}</b></li>`;
  const rows = [
    item(true, 'Kategori', ROOM_OPTS.kategori[room.kategori] || 'Ganda'),
    item(true, 'Peraturan', ROOM_OPTS.peraturan[room.peraturan] || '7 Poin'),
    item(room.counter, 'Penghitung kartu', room.counter ? 'Pakai' : 'Tidak pakai'),
    item(room.chat, 'Chat', room.chat ? 'Pakai' : 'Tidak pakai'),
    item(room.auto, 'Auto main', room.auto ? 'Izinkan' : 'Larang'),
    item(room.sandi !== 'lawan', 'Kata sandi', ROOM_OPTS.sandi[room.sandi] || 'Tidak ada'),
  ];
  const note = String(room.note || '').trim();
  return `<div class="room-card${compact ? ' compact' : ''}">
    <div class="room-h"><b>🎮 Setting kamar HGI</b>${imgUrl ? `<button type="button" class="room-img-btn" data-room-img="${esc(imgUrl)}">📷 Lihat contoh</button>` : ''}</div>
    <div class="room-path">Gardu → <b>Buat</b> → <b>Domino Partner</b></div>
    <ul class="room-list">${rows.join('')}</ul>
    ${note ? `<p class="room-note">${esc(note).replace(/\n/g, '<br>')}</p>` : ''}
  </div>`;
}

// Ketuk "Lihat contoh" → gambar layar penuh (pasang sekali di elemen induk)
export function bindRoomImg(root) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-room-img]'); if (!b) return;
    e.preventDefault();
    const dlg = document.createElement('dialog'); dlg.className = 'room-dlg';
    dlg.innerHTML = `<img src="${esc(b.dataset.roomImg)}" alt="Contoh setting kamar HGI"><button type="button" class="btn sm" data-x>Tutup</button>`;
    document.body.appendChild(dlg); dlg.addEventListener('close', () => dlg.remove());
    dlg.onclick = (ev) => { if (ev.target === dlg || ev.target.closest('[data-x]')) dlg.close(); };
    dlg.showModal();
  });
}
