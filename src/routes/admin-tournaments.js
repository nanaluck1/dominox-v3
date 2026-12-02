// /api/admin/tournaments* — kelola turnamen (admin)
import { purgeReportPhotos } from './reports.js';
import { ROOM_DEFAULT, ROOM_OPTS, roomText } from '../../public/js/room.js';
import { HttpError, json, readJson, str, uuid, nowIso } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { int, oneOf, bool, dateTime, url, parseJson } from '../lib/validate.js';
import { audit } from '../lib/audit.js';

export const DEFAULT_ROOM = { ...ROOM_DEFAULT };
export const DEFAULT_ROOM_RULES = roomText(DEFAULT_ROOM);

export const STATUS_LABEL = {
  draft: 'Draft', registration: 'Pendaftaran', ongoing: 'Berjalan', completed: 'Selesai', cancelled: 'Dibatalkan',
};

// Perpindahan status yang diizinkan
const NEXT = {
  draft: ['registration', 'ongoing', 'cancelled'],
  registration: ['draft', 'ongoing', 'cancelled'],
  ongoing: ['completed', 'cancelled'],
  completed: ['ongoing'],
  cancelled: [],
};

const JSON_COLS = ['qualify_json', 'sponsors_json', 'fee_json', 'donation_json', 'prize_json', 'cert_json', 'online_json'];

export function toTournament(row) {
  if (!row) return null;
  const t = { ...row };
  for (const c of JSON_COLS) {
    t[c.replace(/_json$/, '')] = parseJson(row[c], c === 'sponsors_json' ? [] : {});
    delete t[c];
  }
  t.archived = !!t.archived;
  t.reg_open = !!t.reg_open;
  t.featured = !!t.featured;
  t.logo_url = t.organizer_logo_key ? '/files/' + t.organizer_logo_key : null;
  t.flyer_url = t.flyer_key ? '/files/' + t.flyer_key : null;
  t.room_img_url = t.online && t.online.room_img ? '/files/' + t.online.room_img : null;
  return t;
}

// Ambil & validasi isian form turnamen
function readForm(body, existing) {
  const ex = existing || {};
  const exFee = ex.fee || {};
  const exOnline = ex.online || {};
  const name = str(body.name, { max: 120, required: true, label: 'Nama turnamen' });
  const fee = {
    ...exFee,
    on: bool(body.fee_on),
    amount: int(body.fee_amount, { min: 0, max: 10000000, label: 'Biaya daftar' }) || 0,
    hours: int(body.fee_hours, { min: 1, max: 168, label: 'Batas waktu bayar' }) || 6,
    pay_info: str(body.pay_info, { max: 500, label: 'Info pembayaran', multiline: true }),
  };
  if (fee.on && fee.amount <= 0) throw new HttpError(400, 'Biaya daftar harus diisi bila biaya daftar diaktifkan.', 'invalid');
  const online = {
    ...exOnline,
    play_time: str(body.play_time, { max: 40, label: 'Jam main' }) || '20.00 WIB',
    gardu_on: bool(body.gardu_on),
    gardu_id: str(body.gardu_id, { max: 30, label: 'ID gardu' }),
    gardu_link: url(body.gardu_link, { label: 'Link gardu' }),
    // Batas waktu diatur di menu Fase Grup & Babak Gugur; form turnamen tidak mengubahnya
    group_deadline: body.group_deadline === undefined ? (exOnline.group_deadline ?? null) : dateTime(body.group_deadline, { label: 'Batas waktu fase grup' }),
    // Batas waktu tiap babak gugur, diatur sebelum bagan dibuat (kunci = jumlah tim di babak itu: 64, 32, 16, 8, 4, 2)
    ko_deadlines_by_teams: body.ko_dl === undefined ? (exOnline.ko_deadlines_by_teams || {}) : Object.fromEntries(
      Object.entries(body.ko_dl && typeof body.ko_dl === 'object' ? body.ko_dl : {})
        .filter(([k]) => /^(2|4|8|16|32|64|128)$/.test(k))
        .map(([k, v]) => [k, dateTime(v, { label: `Batas waktu babak ${k} tim` })]).filter(([, v]) => v)),
    auto_double_wo: bool(body.auto_double_wo),
    ko_wa_link: url(body.ko_wa_link, { label: 'Link grup WA babak gugur' }),
    // Aturan setting kamar HGI (tampil ke peserta) & kewajiban kirim screenshot hasil
    room_rules: body.room_rules === undefined ? (exOnline.room_rules ?? DEFAULT_ROOM_RULES) : str(body.room_rules, { max: 500, label: 'Aturan kamar', multiline: true }),
    // Setting kamar terstruktur (pilihan di form) → room + teks room_rules dibuat otomatis
    ...(body.room_kategori === undefined ? (!ex.id && body.room_rules === undefined ? { room: { ...DEFAULT_ROOM } } : {}) : (() => {
      const room = {
        kategori: oneOf(body.room_kategori, Object.keys(ROOM_OPTS.kategori), { label: 'Kategori kamar', fallback: 'ganda' }),
        peraturan: oneOf(body.room_peraturan, Object.keys(ROOM_OPTS.peraturan), { label: 'Peraturan kamar', fallback: '7poin' }),
        counter: body.room_counter === 'on' || body.room_counter === true || body.room_counter === '1',
        chat: body.room_chat === 'on' || body.room_chat === true || body.room_chat === '1',
        auto: body.room_auto === 'on' || body.room_auto === true || body.room_auto === '1',
        sandi: oneOf(body.room_sandi, Object.keys(ROOM_OPTS.sandi), { label: 'Kata sandi kamar', fallback: 'none' }),
        note: str(body.room_note, { max: 300, label: 'Catatan kamar', multiline: true }) || '',
      };
      return { room, room_rules: roomText(room) };
    })()),
    // Syarat peserta (mis. khusus member grup online PORDI Depok) — peserta wajib mencentang saat daftar
    eligibility: body.eligibility === undefined ? (exOnline.eligibility ?? '') : str(body.eligibility, { max: 120, label: 'Syarat peserta' }),
    // No. WA panitia (tombol "Chat WA" di tab Info): disimpan sebagai angka saja, 62…
    contact_wa: body.contact_wa === undefined ? (exOnline.contact_wa ?? '') : (() => {
      let d = String(body.contact_wa || '').replace(/\D+/g, '');
      if (d.startsWith('0')) d = '62' + d.slice(1);
      if (d && (d.length < 9 || d.length > 15)) throw new HttpError(400, 'No. WA panitia tidak valid.', 'invalid');
      return d;
    })(),
    report_required: body.report_required === undefined ? (exOnline.report_required ?? true) : bool(body.report_required),
  };
  return {
    name,
    description: str(body.description, { max: 2000, label: 'Keterangan', multiline: true }) || null,
    series_id: str(body.series_id, { max: 40 }) || null,
    series_no: int(body.series_no, { min: 1, max: 999, label: 'Seri ke-' }),
    format: oneOf(body.format, ['group_knockout', 'knockout', 'league'], { label: 'Format', fallback: 'group_knockout' }),
    group_mode: oneOf(body.group_mode, ['single', 'two_sets'], { label: 'Sistem grup', fallback: 'single' }),
    ko_mode: body.ko_mode === undefined ? (ex.ko_mode || 'single') : oneOf(body.ko_mode, ['single', 'bo3'], { label: 'Sistem babak gugur', fallback: 'single' }),
    starts_at: dateTime(body.starts_at, { label: 'Tanggal mulai' }),
    ko_size: int(body.ko_size, { min: 2, max: 128, label: 'Jumlah tim babak gugur' }),
    reg_quota: int(body.reg_quota, { min: 2, max: 1024, label: 'Kuota pemain' }),
    qualify_json: JSON.stringify({ ...(ex.qualify || {}), per_group: int(body.per_group, { min: 1, max: 8, label: 'Lolos per grup' }) || 2 }),
    organizer_name: str(body.organizer_name, { max: 120, label: 'Penyelenggara' }) || null,
    fee_json: JSON.stringify(fee),
    online_json: JSON.stringify(online),
  };
}

async function getRow(db, id) {
  const row = await db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(id).first();
  if (!row) throw new HttpError(404, 'Turnamen tidak ditemukan.', 'not_found');
  return row;
}

async function checkSeries(db, seriesId) {
  if (!seriesId) return;
  const s = await db.prepare('SELECT id FROM series WHERE id = ?').bind(seriesId).first();
  if (!s) throw new HttpError(400, 'Seri tidak ditemukan.', 'invalid');
}

export async function handleAdminTournaments(request, env, path) {
  const db = env.DB;
  const method = request.method;
  const m = path.match(/^\/api\/admin\/tournaments(?:\/([0-9a-f-]{36}))?(?:\/(status|archive|feature))?$/);
  if (!m) throw new HttpError(404, 'Alamat API tidak ditemukan.', 'not_found');
  const [, id, action] = m;

  // Daftar turnamen
  if (!id && method === 'GET') {
    await requireUser(db, request, 'operator');
    const { results } = await db.prepare(
      `SELECT t.*, s.name AS series_name, s.season_name AS season_name,
              (SELECT COUNT(*) FROM registrants r WHERE r.tournament_id = t.id AND r.dropped = 0 AND r.is_reserve = 0) AS main_count,
              (SELECT COUNT(*) FROM registrants r WHERE r.tournament_id = t.id AND r.dropped = 0 AND r.is_reserve = 1) AS reserve_count
         FROM tournaments t LEFT JOIN series s ON s.id = t.series_id
        ORDER BY t.archived ASC,
                 CASE t.status WHEN 'ongoing' THEN 0 WHEN 'registration' THEN 1 WHEN 'draft' THEN 2 WHEN 'completed' THEN 3 ELSE 4 END,
                 COALESCE(t.starts_at, t.created_at) DESC`
    ).all();
    return json({ ok: true, tournaments: results.map(toTournament) });
  }

  // Buat turnamen (selalu mulai sebagai Draft)
  if (!id && method === 'POST') {
    const user = await requireUser(db, request, 'admin');
    const f = readForm(await readJson(request));
    await checkSeries(db, f.series_id);
    // Seri yang sama: contoh gambar setting kamar disalin dari turnamen sebelumnya
    if (f.series_id) {
      const prev = (await db.prepare('SELECT online_json FROM tournaments WHERE series_id = ? ORDER BY created_at DESC').bind(f.series_id).all()).results
        .map((x) => parseJson(x.online_json)).find((o) => o.room_img);
      const on = parseJson(f.online_json);
      if (prev && !on.room_img) { on.room_img = prev.room_img; f.online_json = JSON.stringify(on); }
    }
    const newId = uuid();
    await db.prepare(
      `INSERT INTO tournaments (id, name, description, series_id, series_no, format, group_mode, ko_mode, starts_at, ko_size, reg_quota,
                                organizer_name, fee_json, online_json, qualify_json, status, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)`
    ).bind(newId, f.name, f.description, f.series_id, f.series_no, f.format, f.group_mode, f.ko_mode, f.starts_at, f.ko_size, f.reg_quota,
      f.organizer_name, f.fee_json, f.online_json, f.qualify_json, user.id, nowIso(), nowIso()).run();
    await audit(db, { user_id: user.id, tournament_id: newId, action: 'tournament.create', entity: 'tournament', entity_id: newId, data: { name: f.name } });
    return json({ ok: true, tournament: toTournament(await getRow(db, newId)) }, 201);
  }

  if (!id) throw new HttpError(405, 'Metode tidak didukung.', 'bad_method');

  // Detail
  if (!action && method === 'GET') {
    await requireUser(db, request, 'operator');
    return json({ ok: true, tournament: toTournament(await getRow(db, id)) });
  }

  // Ubah
  if (!action && method === 'PUT') {
    const user = await requireUser(db, request, 'admin');
    const ex = toTournament(await getRow(db, id));
    if (ex.status === 'cancelled') throw new HttpError(409, 'Turnamen yang dibatalkan tidak bisa diubah.', 'locked');
    const f = readForm(await readJson(request), ex);
    await checkSeries(db, f.series_id);
    if (ex.draw_status === 'ko' && f.ko_mode !== (ex.ko_mode || 'single')) throw new HttpError(409, 'Sistem babak gugur tidak bisa diubah setelah bagan dibuat. Hapus bagan dulu bila perlu.', 'locked');
    await db.prepare(
      `UPDATE tournaments SET name = ?, description = ?, series_id = ?, series_no = ?, format = ?, group_mode = ?, ko_mode = ?, starts_at = ?,
              ko_size = ?, reg_quota = ?, organizer_name = ?, fee_json = ?, online_json = ?, qualify_json = ?, updated_at = ? WHERE id = ?`
    ).bind(f.name, f.description, f.series_id, f.series_no, f.format, f.group_mode, f.ko_mode, f.starts_at, f.ko_size, f.reg_quota,
      f.organizer_name, f.fee_json, f.online_json, f.qualify_json, nowIso(), id).run();
    await audit(db, { user_id: user.id, tournament_id: id, action: 'tournament.update', entity: 'tournament', entity_id: id });
    return json({ ok: true, tournament: toTournament(await getRow(db, id)) });
  }

  // Ubah status
  if (action === 'status' && method === 'POST') {
    const user = await requireUser(db, request, 'admin');
    const body = await readJson(request);
    const row = await getRow(db, id);
    const to = oneOf(body.status, Object.keys(STATUS_LABEL), { label: 'Status' });
    if (!NEXT[row.status].includes(to)) {
      throw new HttpError(409, `Status ${STATUS_LABEL[row.status]} tidak bisa diubah ke ${STATUS_LABEL[to]}.`, 'bad_transition');
    }
    const stmts = [
      db.prepare('UPDATE tournaments SET status = ?, reg_open = ?, updated_at = ? WHERE id = ? AND status = ?')
        .bind(to, to === 'registration' ? 1 : 0, nowIso(), id, row.status),
    ];
    let removed = 0;
    // Turnamen selesai/batal → screenshot laporan hasil dihapus dari penyimpanan
    if (['completed', 'cancelled'].includes(to)) await purgeReportPhotos(env, db, 'tournament_id = ?', id);
    if (to === 'cancelled') {
      // Aturan: turnamen dibatalkan → pendaftar, pasangan, grup & pertandingan ikut dihapus
      const c = await db.prepare('SELECT COUNT(*) AS n FROM registrants WHERE tournament_id = ?').bind(id).first();
      removed = c ? c.n : 0;
      stmts.push(
        db.prepare('DELETE FROM matches WHERE tournament_id = ?').bind(id),
        db.prepare('DELETE FROM pairs WHERE tournament_id = ?').bind(id),
        db.prepare('DELETE FROM groups WHERE tournament_id = ?').bind(id),
        db.prepare('DELETE FROM registrants WHERE tournament_id = ?').bind(id),
      );
    }
    const res = await db.batch(stmts);
    if (!res[0].meta || res[0].meta.changes !== 1) throw new HttpError(409, 'Status sudah berubah di perangkat lain. Muat ulang halaman.', 'conflict');
    await audit(db, { user_id: user.id, tournament_id: id, action: 'tournament.status', entity: 'tournament', entity_id: id, data: { from: row.status, to, removed } });
    return json({ ok: true, tournament: toTournament(await getRow(db, id)), removed_registrants: removed });
  }

  // Tampilkan di beranda publik (hanya satu turnamen)
  if (action === 'feature' && method === 'POST') {
    const user = await requireUser(db, request, 'admin');
    const body = await readJson(request);
    const row = await getRow(db, id);
    const on = bool(body.on);
    if (on && (row.archived || !['registration', 'ongoing'].includes(row.status))) {
      throw new HttpError(409, 'Hanya turnamen yang sedang pendaftaran atau berjalan yang bisa ditampilkan di beranda.', 'bad_state');
    }
    await db.batch([
      ...(on ? [db.prepare('UPDATE tournaments SET featured = 0 WHERE featured = 1 AND id <> ?').bind(id)] : []),
      db.prepare('UPDATE tournaments SET featured = ?, updated_at = ? WHERE id = ?').bind(on ? 1 : 0, nowIso(), id),
    ]);
    await audit(db, { user_id: user.id, tournament_id: id, action: on ? 'tournament.feature' : 'tournament.unfeature', entity: 'tournament', entity_id: id });
    return json({ ok: true, tournament: toTournament(await getRow(db, id)) });
  }

  // Arsipkan / keluarkan dari arsip
  if (action === 'archive' && method === 'POST') {
    const user = await requireUser(db, request, 'admin');
    const body = await readJson(request);
    const row = await getRow(db, id);
    const on = bool(body.archived);
    if (on && !['completed', 'cancelled'].includes(row.status)) {
      throw new HttpError(409, 'Hanya turnamen Selesai atau Dibatalkan yang bisa diarsipkan.', 'bad_state');
    }
    await db.prepare('UPDATE tournaments SET archived = ?, updated_at = ? WHERE id = ?').bind(on ? 1 : 0, nowIso(), id).run();
    await audit(db, { user_id: user.id, tournament_id: id, action: on ? 'tournament.archive' : 'tournament.unarchive', entity: 'tournament', entity_id: id });
    return json({ ok: true, tournament: toTournament(await getRow(db, id)) });
  }

  // Hapus (Draft, Selesai, Dibatalkan, atau yang diarsipkan)
  if (!action && method === 'DELETE') {
    const user = await requireUser(db, request, 'admin');
    const row = await getRow(db, id);
    if (!row.archived && !['draft', 'completed', 'cancelled'].includes(row.status)) {
      throw new HttpError(409, 'Turnamen yang sedang Pendaftaran/Berjalan tidak bisa dihapus. Batalkan atau selesaikan dulu.', 'bad_state');
    }
    await purgeReportPhotos(env, db, 'tournament_id = ?', id);
    await db.prepare('DELETE FROM tournaments WHERE id = ?').bind(id).run();
    await audit(db, { user_id: user.id, tournament_id: id, action: 'tournament.delete', entity: 'tournament', entity_id: id, data: { name: row.name } });
    return json({ ok: true });
  }

  throw new HttpError(405, 'Metode tidak didukung.', 'bad_method');
}
