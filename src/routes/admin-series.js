// /api/admin/series* — kelola Seri & aturan poin Juara Umum
import { HttpError, json, readJson, str, uuid } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { int, bool, parseJson } from '../lib/validate.js';
import { audit } from '../lib/audit.js';
import { DEFAULT_POINTS, DEFAULT_CFG, computeSeries, explainLines, accountKey, seriesConfig, parsePlace } from '../lib/series.js';

export { DEFAULT_POINTS };
const POINT_KEYS = Object.keys(DEFAULT_POINTS);

function toSeries(row) {
  if (!row) return null;
  const sc = seriesConfig(row);
  const s = { ...row, points: sc.points, cfg: sc.cfg, sponsors: parseJson(row.sponsors_json, []) };
  delete s.points_json; delete s.sponsors_json;
  s.is_public = !!s.is_public; s.is_active = !!s.is_active;
  return s;
}

function readForm(body) {
  const points = {};
  const src = body.points && typeof body.points === 'object' ? body.points : {};
  for (const k of POINT_KEYS) {
    const v = src[k] === undefined || src[k] === '' ? DEFAULT_POINTS[k] : Number(src[k]);
    if (!Number.isFinite(v) || v < 0 || v > 1000) throw new HttpError(400, `Poin ${k} tidak valid.`, 'invalid');
    points[k] = v;
  }
  const c = body.cfg && typeof body.cfg === 'object' ? body.cfg : {};
  const split = (Array.isArray(c.split) ? c.split : DEFAULT_CFG.split).slice(0, 3).map((x) => Number(x) || 0);
  while (split.length < 3) split.push(0);
  if (split.some((x) => x < 0 || x > 100) || split.reduce((a, b) => a + b, 0) > 100) throw new HttpError(400, 'Pembagian dana Juara Umum maksimal total 100%.', 'invalid');
  points.cfg = {
    best: int(c.best, { min: 0, max: 100, label: 'Hasil terbaik dihitung' }) || 0,
    min: int(c.min, { min: 0, max: 100, label: 'Minimal ikut seri' }) || 0,
    wo_limit: int(c.wo_limit, { min: 0, max: 100, label: 'Batas kalah WO' }) || 0,
    fund: str(c.fund, { max: 60, label: 'Nama dana' }) || DEFAULT_CFG.fund,
    split,
  };
  const sponsors = (Array.isArray(body.sponsors) ? body.sponsors : []).slice(0, 20).map((x) => ({
    name: str(x && x.name, { max: 80, required: true, label: 'Nama sponsor' }),
    amount: int(x && x.amount, { min: 0, max: 1e9, label: 'Nominal sponsor' }) || 0,
  }));
  return {
    sponsors_json: JSON.stringify(sponsors),
    name: str(body.name, { max: 120, required: true, label: 'Nama seri' }),
    season_name: str(body.season_name, { max: 120, label: 'Nama musim' }) || null,
    season_size: int(body.season_size, { min: 1, max: 100, label: 'Jumlah seri per musim' }),
    description: str(body.description, { max: 4000, label: 'Penjelasan sistem seri', multiline: true }) || null,
    points_json: JSON.stringify(points),
    is_public: bool(body.is_public) ? 1 : 0,
    is_active: body.is_active === undefined ? 1 : bool(body.is_active) ? 1 : 0,
  };
}

// Pastikan akun HGI punya data pemain; kembalikan player_id
async function ensurePlayer(db, account, name) {
  const key = accountKey(account);
  if (!key) throw new HttpError(400, 'Nama akun wajib diisi.', 'invalid');
  const a = await db.prepare('SELECT player_id FROM player_accounts WHERE account_key = ?').bind(key).first();
  if (a) return a.player_id;
  const pid = uuid();
  await db.prepare('INSERT INTO players (id, display_name) VALUES (?, ?)').bind(pid, String(name || account).trim().slice(0, 80)).run();
  await db.prepare('INSERT INTO player_accounts (account_key, account_name, player_id) VALUES (?, ?, ?)').bind(key, String(account).trim().slice(0, 80), pid).run();
  return pid;
}

async function seriesExtra(request, db, id, sub, rest) {
  const method = request.method;
  const s = await db.prepare('SELECT * FROM series WHERE id = ?').bind(id).first();
  if (!s) throw new HttpError(404, 'Seri tidak ditemukan.', 'not_found');

  if (sub === 'standings' && method === 'GET') {
    await requireUser(db, request, 'operator');
    const sc = await computeSeries(db, s);
    return json({ ok: true, ...sc, explain: explainLines(sc) });
  }
  const user = await requireUser(db, request, 'admin');
  const body = method === 'DELETE' ? {} : await readJson(request);

  // Gabungkan beberapa akun HGI menjadi satu pemain (ganti akun / salah tulis)
  if (sub === 'merge' && method === 'POST') {
    const accs = (Array.isArray(body.accounts) ? body.accounts : []).map((x) => String(x || '').trim()).filter(Boolean).slice(0, 10);
    const uniq = [...new Map(accs.map((a) => [accountKey(a), a])).values()];
    if (uniq.length < 1) throw new HttpError(400, 'Pilih akun yang akan digabung.', 'invalid');
    const name = str(body.name, { max: 80, label: 'Nama pemain' });
    const found = [];
    for (const a of uniq) { const r = await db.prepare('SELECT player_id FROM player_accounts WHERE account_key = ?').bind(accountKey(a)).first(); if (r) found.push(r.player_id); }
    const pid = found[0] || await ensurePlayer(db, uniq[0], name);
    for (const a of uniq) {
      await db.prepare('INSERT INTO player_accounts (account_key, account_name, player_id, note) VALUES (?, ?, ?, ?) ON CONFLICT(account_key) DO UPDATE SET player_id = excluded.player_id')
        .bind(accountKey(a), a.slice(0, 80), pid, str(body.note, { max: 200 }) || null).run();
    }
    // Pemain lain yang ikut tergabung: pindahkan akun & revisi poinnya
    for (const old of [...new Set(found)].filter((x) => x !== pid)) {
      await db.prepare('UPDATE player_accounts SET player_id = ? WHERE player_id = ?').bind(pid, old).run();
      await db.prepare('UPDATE series_adjustments SET player_id = ? WHERE player_id = ?').bind(pid, old).run();
      await db.prepare('DELETE FROM players WHERE id = ?').bind(old).run();
    }
    if (name) await db.prepare('UPDATE players SET display_name = ? WHERE id = ?').bind(name, pid).run();
    await audit(db, { user_id: user.id, action: 'series.merge', entity: 'player', entity_id: pid, data: { accounts: uniq } });
    return json({ ok: true, player_id: pid });
  }

  // Lepas satu akun dari pemain
  if (sub === 'unlink' && method === 'POST') {
    const key = accountKey(body.account);
    const r = await db.prepare('SELECT player_id FROM player_accounts WHERE account_key = ?').bind(key).first();
    if (!r) throw new HttpError(404, 'Akun belum tergabung.', 'not_found');
    const n = await db.prepare('SELECT COUNT(*) AS n FROM player_accounts WHERE player_id = ?').bind(r.player_id).first();
    const adj = await db.prepare('SELECT COUNT(*) AS n FROM series_adjustments WHERE player_id = ?').bind(r.player_id).first();
    if (n.n <= 1 && adj.n > 0) throw new HttpError(409, 'Akun ini punya revisi poin. Hapus revisinya dulu.', 'has_adjust');
    await db.prepare('DELETE FROM player_accounts WHERE account_key = ?').bind(key).run();
    if (n.n <= 1) await db.prepare('DELETE FROM players WHERE id = ?').bind(r.player_id).run();
    await audit(db, { user_id: user.id, action: 'series.unlink', entity: 'player', entity_id: r.player_id, data: { account: body.account } });
    return json({ ok: true });
  }

  // Revisi poin manual (+/-), wajib alasan
  if (sub === 'adjust' && method === 'POST') {
    const pts = Number(body.points);
    if (!Number.isFinite(pts) || pts === 0 || Math.abs(pts) > 1000) throw new HttpError(400, 'Poin revisi harus angka selain 0.', 'invalid');
    const note = str(body.note, { max: 200, required: true, label: 'Alasan revisi' });
    const pid = body.player_id
      ? (await db.prepare('SELECT id FROM players WHERE id = ?').bind(String(body.player_id)).first() || {}).id
      : await ensurePlayer(db, body.account, body.name);
    if (!pid) throw new HttpError(404, 'Pemain tidak ditemukan.', 'not_found');
    const aid = uuid();
    await db.prepare('INSERT INTO series_adjustments (id, series_id, player_id, points, note, created_by) VALUES (?, ?, ?, ?, ?, ?)').bind(aid, id, pid, pts, note, user.id).run();
    await audit(db, { user_id: user.id, action: 'series.adjust', entity: 'series', entity_id: id, data: { player_id: pid, points: pts, note } });
    return json({ ok: true, id: aid, player_id: pid }, 201);
  }
  if (sub === 'adjust' && method === 'DELETE' && rest) {
    const r = await db.prepare('DELETE FROM series_adjustments WHERE id = ? AND series_id = ?').bind(rest, id).run();
    if (!r.meta || r.meta.changes !== 1) throw new HttpError(404, 'Revisi tidak ditemukan.', 'not_found');
    await audit(db, { user_id: user.id, action: 'series.adjust_delete', entity: 'series', entity_id: id, data: { adjust_id: rest } });
    return json({ ok: true });
  }

  // Riwayat seri dari luar v3: baris "akun HGI ; nama ; posisi" (posisi: J1 J2 J3 J4 8B 16B Ikut)
  if (sub === 'history' && method === 'POST') {
    const name = str(body.name, { max: 80, required: true, label: 'Nama seri' });
    const no = int(body.series_no, { min: 1, max: 999, label: 'Seri ke-' });
    const fund = int(body.fund, { min: 0, max: 1e9, label: 'Dana Juara Umum' }) || 0;
    const rows = Array.isArray(body.rows) ? body.rows : String(body.text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
      const [account_name, nickname, place, wo] = l.split(/[;\t|]/).map((x) => (x || '').trim()); return { account_name, nickname, place, wo };
    });
    const errors = []; const seen = new Set(); const ok = [];
    rows.slice(0, 300).forEach((r, i) => {
      const place = parsePlace(r.place); const acc = String(r.account_name || '').trim().slice(0, 60);
      if (!acc || !place) { errors.push(`Baris ${i + 1}: format salah`); return; }
      if (seen.has(accountKey(acc))) { errors.push(`Baris ${i + 1}: akun ${acc} dobel`); return; }
      seen.add(accountKey(acc));
      ok.push({ acc, nick: String(r.nickname || acc).trim().slice(0, 40), place, wo: Math.max(0, Number(r.wo) || 0) });
    });
    if (!ok.length) throw new HttpError(400, 'Tidak ada baris yang valid. ' + errors.slice(0, 3).join(', '), 'invalid');
    const eid = uuid();
    await db.batch([
      db.prepare('INSERT INTO series_events (id, series_id, name, series_no, fund, source, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(eid, id, name, no, fund, str(body.source, { max: 80 }) || 'impor manual', user.id),
      ...ok.map((r) => db.prepare('INSERT INTO series_event_results (id, event_id, account_name, nickname, place, wo) VALUES (?, ?, ?, ?, ?, ?)').bind(uuid(), eid, r.acc, r.nick, r.place, r.wo)),
    ]);
    await audit(db, { user_id: user.id, action: 'series.history_add', entity: 'series', entity_id: id, data: { name, players: ok.length, fund } });
    return json({ ok: true, id: eid, added: ok.length, errors }, 201);
  }
  if (sub === 'history' && method === 'DELETE' && rest) {
    const r = await db.prepare('DELETE FROM series_events WHERE id = ? AND series_id = ?').bind(rest, id).run();
    if (!r.meta || r.meta.changes !== 1) throw new HttpError(404, 'Riwayat tidak ditemukan.', 'not_found');
    await db.prepare('DELETE FROM series_event_results WHERE event_id = ?').bind(rest).run();
    await audit(db, { user_id: user.id, action: 'series.history_delete', entity: 'series', entity_id: id, data: { event: rest } });
    return json({ ok: true });
  }

  // Impor poin musim sebelumnya / aplikasi lama: baris "akun ; poin ; catatan"
  if (sub === 'import' && method === 'POST') {
    const lines = String(body.text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 500);
    const defNote = str(body.note, { max: 120 }) || 'Poin impor';
    const errors = []; let added = 0;
    for (const [i, l] of lines.entries()) {
      const [acc, p, n] = l.split(/[;\t|]/).map((x) => (x || '').trim());
      const pts = Number(String(p || '').replace(',', '.'));
      if (!acc || !Number.isFinite(pts) || pts === 0) { errors.push(`Baris ${i + 1}: format salah`); continue; }
      const pid = await ensurePlayer(db, acc, acc);
      await db.prepare('INSERT INTO series_adjustments (id, series_id, player_id, points, note, created_by) VALUES (?, ?, ?, ?, ?, ?)').bind(uuid(), id, pid, pts, (n || defNote).slice(0, 200), user.id).run();
      added++;
    }
    await audit(db, { user_id: user.id, action: 'series.import', entity: 'series', entity_id: id, data: { added } });
    return json({ ok: true, added, errors });
  }
  throw new HttpError(405, 'Metode tidak didukung.', 'bad_method');
}

export async function handleAdminSeries(request, env, path) {
  const db = env.DB;
  const method = request.method;
  const x = path.match(/^\/api\/admin\/series\/([0-9a-f-]{36})\/(standings|merge|unlink|adjust|import|history)(?:\/([0-9a-f-]{36}))?$/);
  if (x) return seriesExtra(request, db, x[1], x[2], x[3]);
  const m = path.match(/^\/api\/admin\/series(?:\/([0-9a-f-]{36}))?$/);
  if (!m) throw new HttpError(404, 'Alamat API tidak ditemukan.', 'not_found');
  const id = m[1];

  if (!id && method === 'GET') {
    await requireUser(db, request, 'operator');
    const { results } = await db.prepare(
      `SELECT s.*, (SELECT COUNT(*) FROM tournaments t WHERE t.series_id = s.id) AS tournament_count
         FROM series s ORDER BY s.is_active DESC, s.created_at DESC`
    ).all();
    return json({ ok: true, series: results.map(toSeries), default_points: DEFAULT_POINTS });
  }

  if (!id && method === 'POST') {
    const user = await requireUser(db, request, 'admin');
    const f = readForm(await readJson(request));
    const newId = uuid();
    await db.prepare(
      'INSERT INTO series (id, name, season_name, season_size, description, points_json, sponsors_json, is_public, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(newId, f.name, f.season_name, f.season_size, f.description, f.points_json, f.sponsors_json, f.is_public, f.is_active).run();
    await audit(db, { user_id: user.id, action: 'series.create', entity: 'series', entity_id: newId, data: { name: f.name } });
    const row = await db.prepare('SELECT * FROM series WHERE id = ?').bind(newId).first();
    return json({ ok: true, series: toSeries(row) }, 201);
  }

  if (id && method === 'PUT') {
    const user = await requireUser(db, request, 'admin');
    const f = readForm(await readJson(request));
    const r = await db.prepare(
      'UPDATE series SET name = ?, season_name = ?, season_size = ?, description = ?, points_json = ?, sponsors_json = ?, is_public = ?, is_active = ? WHERE id = ?'
    ).bind(f.name, f.season_name, f.season_size, f.description, f.points_json, f.sponsors_json, f.is_public, f.is_active, id).run();
    if (!r.meta || r.meta.changes !== 1) throw new HttpError(404, 'Seri tidak ditemukan.', 'not_found');
    await audit(db, { user_id: user.id, action: 'series.update', entity: 'series', entity_id: id });
    const row = await db.prepare('SELECT * FROM series WHERE id = ?').bind(id).first();
    return json({ ok: true, series: toSeries(row) });
  }

  if (id && method === 'DELETE') {
    const user = await requireUser(db, request, 'admin');
    const c = await db.prepare('SELECT COUNT(*) AS n FROM tournaments WHERE series_id = ?').bind(id).first();
    if (c && c.n > 0) throw new HttpError(409, 'Seri masih dipakai turnamen, tidak bisa dihapus.', 'in_use');
    await db.prepare('DELETE FROM series WHERE id = ?').bind(id).run();
    await audit(db, { user_id: user.id, action: 'series.delete', entity: 'series', entity_id: id });
    return json({ ok: true });
  }

  throw new HttpError(405, 'Metode tidak didukung.', 'bad_method');
}
