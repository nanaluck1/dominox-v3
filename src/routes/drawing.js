// Acak pasangan, drawing grup & jadwal fase grup (admin)
// Alur draw_status: none → paired (pasangan jadi) → grouped (grup jadi) → locked (jadwal dibuat)
import { HttpError, json, readJson, str, uuid, nowIso } from '../lib/http.js';
import { requireUser } from '../lib/auth.js';
import { int, url, parseJson, oneOf } from '../lib/validate.js';
import { feeOf } from '../lib/registration.js';
import { audit } from '../lib/audit.js';
import { shuffle, pairUp, spreadGroups, regKey, SEP_MODES } from '../lib/separate.js';

export { shuffle };

// Jadwal setengah kompetisi (setiap tim bertemu sekali) — metode lingkaran
export function roundRobin(ids) {
  const list = ids.slice();
  if (list.length % 2) list.push(null);
  const n = list.length; const out = [];
  for (let r = 0; r < n - 1; r++) {
    for (let i = 0; i < n / 2; i++) {
      const a = list[i]; const b = list[n - 1 - i];
      if (a && b) out.push({ round: r + 1, a: r % 2 ? b : a, b: r % 2 ? a : b });
    }
    list.splice(1, 0, list.pop()); // putar, tim pertama tetap
  }
  return out;
}

async function getT(db, id) {
  const t = await db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(id).first();
  if (!t) throw new HttpError(404, 'Turnamen tidak ditemukan.', 'not_found');
  if (['cancelled', 'completed'].includes(t.status)) throw new HttpError(409, 'Turnamen sudah selesai/dibatalkan.', 'bad_state');
  return t;
}

function eligibleSql(t) {
  return feeOf(t).on
    ? "tournament_id = ? AND dropped = 0 AND is_reserve = 0 AND fee_status IN ('paid','waived')"
    : 'tournament_id = ? AND dropped = 0 AND is_reserve = 0';
}

async function playedCount(db, tid) {
  const r = await db.prepare("SELECT COUNT(*) AS n FROM matches WHERE tournament_id = ? AND status IN ('finished','walkover','double_wo')").bind(tid).first();
  return r ? r.n : 0;
}

const setDraw = (db, tid, s) => db.prepare('UPDATE tournaments SET draw_status = ?, updated_at = ? WHERE id = ?').bind(s, nowIso(), tid);
const pairName = (a, b) => `${a.nickname} / ${b.nickname}`;

export async function drawingState(db, t) {
  const regs = (await db.prepare(
    'SELECT id, nickname, account_name, domicile, club, is_reserve, dropped, fee_status, pair_id FROM registrants WHERE tournament_id = ? AND dropped = 0 ORDER BY created_at'
  ).bind(t.id).all()).results;
  const pairs = (await db.prepare('SELECT id, name, reg1_id, reg2_id, group_id, draw_pos, manual FROM pairs WHERE tournament_id = ? ORDER BY draw_pos, created_at').bind(t.id).all()).results;
  const groups = (await db.prepare('SELECT id, group_no, name, wa_link FROM groups WHERE tournament_id = ? ORDER BY group_no').bind(t.id).all()).results;
  const mc = await db.prepare('SELECT COUNT(*) AS n FROM matches WHERE tournament_id = ? AND stage = ?').bind(t.id, 'group').first();
  const fee = feeOf(t);
  const byId = Object.fromEntries(regs.map((r) => [r.id, r]));
  const ok = (r) => !r.is_reserve && (!fee.on || ['paid', 'waived'].includes(r.fee_status));
  const sep = t.draw_sep || 'club';
  const keyOf = (id) => (byId[id] ? regKey(byId[id], sep) : null);
  const pairKeys = (p) => [keyOf(p.reg1_id), keyOf(p.reg2_id)].filter(Boolean);
  // Grup yang masih berisi klub/domisili sama
  const groupWarn = groups.map((g) => {
    const cnt = {}; pairs.filter((p) => p.group_id === g.id).forEach((p) => new Set(pairKeys(p)).forEach((k) => { cnt[k] = (cnt[k] || 0) + 1; }));
    const dup = Object.entries(cnt).filter(([, n]) => n > 1).map(([k, n]) => ({ key: k.slice(2), n }));
    return dup.length ? { group: g.name, dup } : null;
  }).filter(Boolean);
  // Ukuran grup tidak sama → peringkat 3 terbaik dihitung tanpa hasil melawan juru kunci grup besar
  const sizes = groups.map((g) => pairs.filter((p) => p.group_id === g.id).length).filter((n) => n > 0);
  const sizeCount = {}; sizes.forEach((n) => { sizeCount[n] = (sizeCount[n] || 0) + 1; });
  const sizeWarn = Object.keys(sizeCount).length > 1 ? Object.entries(sizeCount).sort((a, b) => b[0] - a[0]).map(([n, c]) => ({ size: Number(n), groups: c })) : null;
  return {
    sep, draw_status: t.draw_status, status: t.status, reg_open: !!t.reg_open, group_warn: groupWarn, size_warn: sizeWarn,
    eligible_count: regs.filter(ok).length,
    unpaid: regs.filter((r) => !r.is_reserve && !ok(r)).map((r) => ({ id: r.id, nickname: r.nickname, account_name: r.account_name, fee_status: r.fee_status })),
    unpaired: regs.filter((r) => ok(r) && !r.pair_id).map((r) => ({ id: r.id, nickname: r.nickname, account_name: r.account_name, club: r.club, domicile: r.domicile })),
    pairs: pairs.map((p) => ({
      id: p.id, name: p.name, group_id: p.group_id, manual: !!p.manual,
      same: (() => { const k = [keyOf(p.reg1_id), keyOf(p.reg2_id)]; return !!k[0] && k[0] === k[1]; })(),
      players: [byId[p.reg1_id], byId[p.reg2_id]].filter(Boolean).map((r) => ({ id: r.id, nickname: r.nickname, account_name: r.account_name, domicile: r.domicile, club: r.club })),
    })),
    groups, match_count: mc ? mc.n : 0, played: await playedCount(db, t.id),
    free: ['locked', 'ko'].includes(t.draw_status) ? regs.filter((r) => !r.pair_id).map((r) => ({ id: r.id, nickname: r.nickname, account_name: r.account_name, is_reserve: !!r.is_reserve })) : [],
    subs: (await db.prepare(
      `SELECT s.id, s.slot, s.reason, s.created_at, p.name AS pair_name, o.nickname AS old_name, n.nickname AS new_name FROM substitutions s
         JOIN pairs p ON p.id = s.pair_id LEFT JOIN registrants o ON o.id = s.old_reg_id LEFT JOIN registrants n ON n.id = s.new_reg_id
        WHERE p.tournament_id = ? ORDER BY s.created_at`
    ).bind(t.id).all()).results,
    group_deadline: parseJson(t.online_json).group_deadline || null,
  };
}

export async function handleDrawing(request, env, path) {
  const db = env.DB;
  let m;

  if ((m = path.match(/^\/api\/admin\/groups\/([0-9a-f-]{36})$/)) && request.method === 'PUT') {
    const user = await requireUser(db, request, 'admin');
    const body = await readJson(request);
    const g = await db.prepare('SELECT * FROM groups WHERE id = ?').bind(m[1]).first();
    if (!g) throw new HttpError(404, 'Grup tidak ditemukan.', 'not_found');
    const link = url(body.wa_link, { label: 'Link grup WA' });
    if (link && !/^https:\/\/chat\.whatsapp\.com\//.test(link)) throw new HttpError(400, 'Link grup WA harus diawali https://chat.whatsapp.com/', 'invalid');
    await db.prepare('UPDATE groups SET wa_link = ? WHERE id = ?').bind(link, g.id).run();
    await audit(db, { user_id: user.id, tournament_id: g.tournament_id, action: 'group.wa_link', entity: 'group', entity_id: g.id });
    return json({ ok: true });
  }

  m = path.match(/^\/api\/admin\/tournaments\/([0-9a-f-]{36})\/drawing(?:\/([a-z-]+))?$/);
  if (!m) throw new HttpError(404, 'Alamat API tidak ditemukan.', 'not_found');
  const [, tid, action] = m;

  if (!action && request.method === 'GET') {
    await requireUser(db, request, 'operator');
    const t = await db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(tid).first();
    if (!t) throw new HttpError(404, 'Turnamen tidak ditemukan.', 'not_found');
    return json({ ok: true, ...(await drawingState(db, t)) });
  }
  if (request.method !== 'POST') throw new HttpError(405, 'Metode tidak didukung.', 'bad_method');

  const user = await requireUser(db, request, 'admin');
  const t = await getT(db, tid);
  const body = await readJson(request);
  const locked = t.draw_status === 'locked' || t.draw_status === 'ko';
  const notLocked = () => { if (locked) throw new HttpError(409, 'Drawing sudah dikunci. Reset grup dulu bila perlu diubah.', 'locked'); };
  let notice = null;

  switch (action) {
    case 'pair': { // Acak pasangan (klub/domisili sama diusahakan dipisah). keep_manual = pasangan manual tidak diubah
      notLocked();
      const keep = !!body.keep_manual;
      const manual = keep ? (await db.prepare('SELECT id, reg1_id, reg2_id FROM pairs WHERE tournament_id = ? AND manual = 1').bind(t.id).all()).results : [];
      const inManual = new Set(manual.flatMap((p) => [p.reg1_id, p.reg2_id]));
      const { results: all } = await db.prepare(`SELECT id, nickname, club, domicile FROM registrants WHERE ${eligibleSql(t)} ORDER BY created_at`).bind(t.id).all();
      const regs = all.filter((r) => !inManual.has(r.id));
      if (all.length < 4) throw new HttpError(409, 'Minimal 4 pemain utama (yang lunas) untuk diacak.', 'too_few');
      const res = pairUp(regs, t.draw_sep || 'club');
      const stmts = [db.prepare('DELETE FROM groups WHERE tournament_id = ?').bind(t.id)];
      if (keep) {
        stmts.push(db.prepare('DELETE FROM pairs WHERE tournament_id = ? AND manual = 0').bind(t.id));
        stmts.push(db.prepare('UPDATE pairs SET group_id = NULL WHERE tournament_id = ?').bind(t.id));
        stmts.push(db.prepare(`UPDATE registrants SET pair_id = NULL WHERE tournament_id = ? AND pair_id IS NOT NULL AND pair_id NOT IN (SELECT id FROM pairs WHERE tournament_id = ? AND manual = 1)`).bind(t.id, t.id));
      } else {
        stmts.push(db.prepare('DELETE FROM pairs WHERE tournament_id = ?').bind(t.id));
        stmts.push(db.prepare('UPDATE registrants SET pair_id = NULL WHERE tournament_id = ?').bind(t.id));
      }
      res.pairs.forEach(([a, b], i) => {
        const pid = uuid();
        stmts.push(db.prepare('INSERT INTO pairs (id, tournament_id, reg1_id, reg2_id, name, draw_pos) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(pid, t.id, a.id, b.id, pairName(a, b), manual.length + i + 1));
        stmts.push(db.prepare('UPDATE registrants SET pair_id = ? WHERE id IN (?, ?)').bind(pid, a.id, b.id));
      });
      stmts.push(setDraw(db, t.id, 'paired'));
      await db.batch(stmts);
      notice = res.conflicts ? `${res.conflicts} pasangan masih satu ${t.draw_sep === 'club_dom' ? 'klub/domisili' : 'klub'} (tidak bisa dipisah semua).` : null;
      await audit(db, { user_id: user.id, tournament_id: t.id, action: 'drawing.pair', entity: 'tournament', entity_id: t.id, data: { players: regs.length, kept: manual.length, conflicts: res.conflicts } });
      break;
    }
    case 'manual-pair': { // Bentuk satu pasangan manual dari dua pemain yang belum berpasangan
      notLocked();
      if (t.draw_status === 'grouped') throw new HttpError(409, 'Grup sudah dibagi. Ulang drawing grup dulu (Reset) untuk mengubah pasangan.', 'grouped');
      const ids = [String(body.reg_a || ''), String(body.reg_b || '')];
      if (ids[0] === ids[1]) throw new HttpError(400, 'Pilih dua pemain berbeda.', 'invalid');
      const rs = (await db.prepare(`SELECT id, nickname FROM registrants WHERE ${eligibleSql(t)} AND pair_id IS NULL AND id IN (?, ?)`).bind(t.id, ...ids).all()).results;
      if (rs.length !== 2) throw new HttpError(400, 'Kedua pemain harus pemain utama (lunas) yang belum berpasangan.', 'invalid');
      const [a, b] = ids.map((id) => rs.find((r) => r.id === id));
      const mx = await db.prepare('SELECT COALESCE(MAX(draw_pos), 0) AS n FROM pairs WHERE tournament_id = ?').bind(t.id).first();
      const pid = uuid();
      await db.batch([
        db.prepare('INSERT INTO pairs (id, tournament_id, reg1_id, reg2_id, name, draw_pos, manual) VALUES (?, ?, ?, ?, ?, ?, 1)').bind(pid, t.id, a.id, b.id, pairName(a, b), mx.n + 1),
        db.prepare('UPDATE registrants SET pair_id = ? WHERE id IN (?, ?)').bind(pid, a.id, b.id),
        setDraw(db, t.id, 'paired'),
      ]);
      await audit(db, { user_id: user.id, tournament_id: t.id, action: 'drawing.manual_pair', entity: 'pair', entity_id: pid, data: { a: a.nickname, b: b.nickname } });
      break;
    }
    case 'unpair': { // Pisahkan satu pasangan (pemain kembali belum berpasangan)
      notLocked();
      if (t.draw_status === 'grouped') throw new HttpError(409, 'Grup sudah dibagi. Ulang drawing grup dulu (Reset) untuk mengubah pasangan.', 'grouped');
      const p = await db.prepare('SELECT id FROM pairs WHERE id = ? AND tournament_id = ?').bind(String(body.pair_id || ''), t.id).first();
      if (!p) throw new HttpError(404, 'Pasangan tidak ditemukan.', 'not_found');
      await db.batch([
        db.prepare('UPDATE registrants SET pair_id = NULL WHERE pair_id = ?').bind(p.id),
        db.prepare('DELETE FROM pairs WHERE id = ?').bind(p.id),
      ]);
      const left = await db.prepare('SELECT COUNT(*) AS n FROM pairs WHERE tournament_id = ?').bind(t.id).first();
      if (!left.n) await setDraw(db, t.id, 'none').run();
      break;
    }
    case 'settings': { // Pisahkan berdasarkan klub / klub+domisili / tidak dipisah
      notLocked();
      const sep = oneOf(body.sep, SEP_MODES, { label: 'Pemisahan' });
      await db.prepare('UPDATE tournaments SET draw_sep = ?, updated_at = ? WHERE id = ?').bind(sep, nowIso(), t.id).run();
      t.draw_sep = sep;
      break;
    }
    case 'swap-players': { // Tukar dua pemain antar pasangan
      notLocked();
      const a = await db.prepare('SELECT id, nickname, pair_id FROM registrants WHERE id = ? AND tournament_id = ?').bind(String(body.reg_a), t.id).first();
      const b = await db.prepare('SELECT id, nickname, pair_id FROM registrants WHERE id = ? AND tournament_id = ?').bind(String(body.reg_b), t.id).first();
      if (!a || !b || !a.pair_id || !b.pair_id) throw new HttpError(400, 'Pilih dua pemain yang sudah berpasangan.', 'invalid');
      if (a.pair_id === b.pair_id) throw new HttpError(400, 'Kedua pemain ada di pasangan yang sama.', 'invalid');
      const pa = await db.prepare('SELECT * FROM pairs WHERE id = ?').bind(a.pair_id).first();
      const pb = await db.prepare('SELECT * FROM pairs WHERE id = ?').bind(b.pair_id).first();
      const repl = (p, from, to) => (p.reg1_id === from ? [to, p.reg2_id] : [p.reg1_id, to]);
      const [a1, a2] = repl(pa, a.id, b.id); const [b1, b2] = repl(pb, b.id, a.id);
      const nick = async (id) => (await db.prepare('SELECT nickname FROM registrants WHERE id = ?').bind(id).first());
      await db.batch([
        db.prepare('UPDATE pairs SET reg1_id = ?, reg2_id = ?, name = ? WHERE id = ?').bind(a1, a2, pairName(await nick(a1), await nick(a2)), pa.id),
        db.prepare('UPDATE pairs SET reg1_id = ?, reg2_id = ?, name = ? WHERE id = ?').bind(b1, b2, pairName(await nick(b1), await nick(b2)), pb.id),
        db.prepare('UPDATE registrants SET pair_id = ? WHERE id = ?').bind(pb.id, a.id),
        db.prepare('UPDATE registrants SET pair_id = ? WHERE id = ?').bind(pa.id, b.id),
      ]);
      await audit(db, { user_id: user.id, tournament_id: t.id, action: 'drawing.swap_players', entity: 'tournament', entity_id: t.id, data: { a: a.nickname, b: b.nickname } });
      break;
    }
    case 'groups': { // Bagi pasangan ke grup secara acak
      notLocked();
      if (t.draw_status === 'none') throw new HttpError(409, 'Acak pasangan dulu.', 'bad_state');
      const { results: pairs } = await db.prepare(
        `SELECT p.id, r1.club AS c1, r1.domicile AS d1, r2.club AS c2, r2.domicile AS d2 FROM pairs p
           LEFT JOIN registrants r1 ON r1.id = p.reg1_id LEFT JOIN registrants r2 ON r2.id = p.reg2_id WHERE p.tournament_id = ?`
      ).bind(t.id).all();
      const count = int(body.count, { min: 1, max: 64, label: 'Jumlah grup', required: true });
      const sepMode = t.draw_sep || 'club';
      if (pairs.length < count * 2) throw new HttpError(400, `Pasangan (${pairs.length}) terlalu sedikit untuk ${count} grup. Minimal 2 pasangan per grup.`, 'invalid');
      const gids = Array.from({ length: count }, () => uuid());
      const stmts = [db.prepare('DELETE FROM groups WHERE tournament_id = ?').bind(t.id)];
      gids.forEach((g, i) => stmts.push(db.prepare('INSERT INTO groups (id, tournament_id, group_no, name) VALUES (?, ?, ?, ?)').bind(g, t.id, i + 1, `Grup ${i + 1}`)));
      const spread = spreadGroups(pairs.map((p) => ({ id: p.id, keys: new Set([regKey({ club: p.c1, domicile: p.d1 }, sepMode), regKey({ club: p.c2, domicile: p.d2 }, sepMode)].filter(Boolean)) })), count, sepMode);
      spread.groups.forEach((g, gi) => g.forEach((p, i) => stmts.push(db.prepare('UPDATE pairs SET group_id = ?, draw_pos = ? WHERE id = ?').bind(gids[gi], i + 1, p.id))));
      notice = spread.conflicts ? `Masih ada ${spread.conflicts} pasangan dengan klub${sepMode === 'club_dom' ? '/domisili' : ''} sama di grup yang sama (tidak bisa disebar semua).` : null;
      stmts.push(setDraw(db, t.id, 'grouped'));
      await db.batch(stmts);
      await audit(db, { user_id: user.id, tournament_id: t.id, action: 'drawing.groups', entity: 'tournament', entity_id: t.id, data: { groups: count, pairs: pairs.length } });
      break;
    }
    case 'move-pair': {
      notLocked();
      const p = await db.prepare('SELECT id FROM pairs WHERE id = ? AND tournament_id = ?').bind(String(body.pair_id), t.id).first();
      const g = await db.prepare('SELECT id FROM groups WHERE id = ? AND tournament_id = ?').bind(String(body.group_id), t.id).first();
      if (!p || !g) throw new HttpError(400, 'Pasangan/grup tidak valid.', 'invalid');
      await db.prepare('UPDATE pairs SET group_id = ?, draw_pos = 999 WHERE id = ?').bind(g.id, p.id).run();
      break;
    }
    case 'swap-pairs': {
      notLocked();
      const a = await db.prepare('SELECT id, group_id, draw_pos FROM pairs WHERE id = ? AND tournament_id = ?').bind(String(body.pair_a), t.id).first();
      const b = await db.prepare('SELECT id, group_id, draw_pos FROM pairs WHERE id = ? AND tournament_id = ?').bind(String(body.pair_b), t.id).first();
      if (!a || !b) throw new HttpError(400, 'Pasangan tidak valid.', 'invalid');
      await db.batch([
        db.prepare('UPDATE pairs SET group_id = ?, draw_pos = ? WHERE id = ?').bind(b.group_id, b.draw_pos, a.id),
        db.prepare('UPDATE pairs SET group_id = ?, draw_pos = ? WHERE id = ?').bind(a.group_id, a.draw_pos, b.id),
      ]);
      break;
    }
    case 'lock': { // Kunci drawing & buat jadwal fase grup
      notLocked();
      if (t.draw_status !== 'grouped') throw new HttpError(409, 'Bagi grup dulu sebelum dikunci.', 'bad_state');
      const { results: groups } = await db.prepare('SELECT id, name FROM groups WHERE tournament_id = ? ORDER BY group_no').bind(t.id).all();
      const deadline = parseJson(t.online_json).group_deadline || null;
      const stmts = [db.prepare("DELETE FROM matches WHERE tournament_id = ? AND stage = 'group'").bind(t.id)];
      let total = 0;
      for (const g of groups) {
        const { results: ps } = await db.prepare('SELECT id FROM pairs WHERE group_id = ? ORDER BY draw_pos, created_at').bind(g.id).all();
        if (ps.length < 2) throw new HttpError(409, `${g.name} kurang dari 2 pasangan.`, 'bad_state');
        roundRobin(ps.map((p) => p.id)).forEach((x, i) => {
          total++;
          stmts.push(db.prepare(
            `INSERT INTO matches (id, tournament_id, stage, group_id, round_no, match_no, pair_a, pair_b, status, deadline, updated_at)
             VALUES (?, ?, 'group', ?, ?, ?, ?, ?, 'ready', ?, ?)`
          ).bind(uuid(), t.id, g.id, x.round, i + 1, x.a, x.b, deadline, nowIso()));
        });
      }
      stmts.push(setDraw(db, t.id, 'locked'));
      await db.batch(stmts);
      await audit(db, { user_id: user.id, tournament_id: t.id, action: 'drawing.lock', entity: 'tournament', entity_id: t.id, data: { matches: total } });
      break;
    }
    case 'substitute': { // Ganti pemain setelah drawing dikunci (pemain pengganti)
      if (!locked) throw new HttpError(409, 'Pemain pengganti hanya setelah drawing dikunci. Sebelum itu pakai tukar pemain.', 'not_locked');
      const pair = await db.prepare('SELECT * FROM pairs WHERE id = ? AND tournament_id = ?').bind(String(body.pair_id || ''), t.id).first();
      if (!pair) throw new HttpError(404, 'Pasangan tidak ditemukan.', 'not_found');
      const slot = Number(body.slot) === 2 ? 2 : 1;
      const oldId = slot === 1 ? pair.reg1_id : pair.reg2_id;
      const reason = str(body.reason, { max: 200, required: true, label: 'Alasan penggantian' });
      let nw;
      if (body.new_reg_id) {
        nw = await db.prepare('SELECT * FROM registrants WHERE id = ? AND tournament_id = ? AND dropped = 0 AND pair_id IS NULL').bind(String(body.new_reg_id), t.id).first();
        if (!nw) throw new HttpError(404, 'Pemain pengganti tidak tersedia (harus cadangan / belum berpasangan).', 'not_found');
      } else {
        const nickname = str(body.nickname, { max: 40, required: true, label: 'Nama panggilan pengganti' });
        const account = str(body.account_name, { max: 60, required: true, label: 'Akun HGI pengganti' });
        const dup = await db.prepare('SELECT id FROM registrants WHERE tournament_id = ? AND dropped = 0 AND account_name = ? COLLATE NOCASE').bind(t.id, account).first();
        if (dup) throw new HttpError(409, 'Akun ini sudah terdaftar di turnamen. Pilih dari daftar cadangan.', 'duplicate');
        nw = { id: uuid(), nickname };
        await db.prepare("INSERT INTO registrants (id, tournament_id, nickname, account_name, domicile, fee_status) VALUES (?, ?, ?, ?, ?, 'waived')")
          .bind(nw.id, t.id, nickname, account, str(body.domicile, { max: 60 }) || null).run();
      }
      const other = await db.prepare('SELECT nickname FROM registrants WHERE id = ?').bind(slot === 1 ? pair.reg2_id : pair.reg1_id).first();
      const name = slot === 1 ? pairName(nw, other || { nickname: '-' }) : pairName(other || { nickname: '-' }, nw);
      await db.batch([
        db.prepare(`UPDATE pairs SET reg${slot}_id = ?, name = ? WHERE id = ?`).bind(nw.id, name, pair.id),
        db.prepare('UPDATE registrants SET pair_id = ?, is_reserve = 0 WHERE id = ?').bind(pair.id, nw.id),
        db.prepare('UPDATE registrants SET pair_id = NULL, dropped = 1 WHERE id = ?').bind(oldId),
        db.prepare('INSERT INTO substitutions (id, pair_id, slot, old_reg_id, new_reg_id, reason, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(uuid(), pair.id, slot, oldId, nw.id, reason, user.id),
      ]);
      await audit(db, { user_id: user.id, tournament_id: t.id, action: 'drawing.substitute', entity: 'pair', entity_id: pair.id, data: { slot, old: oldId, new: nw.id, reason } });
      break;
    }
    case 'reset': { // Ulang grup atau ulang semua (selama belum ada hasil pertandingan)
      if (await playedCount(db, t.id)) throw new HttpError(409, 'Sudah ada hasil pertandingan. Drawing tidak bisa direset.', 'played');
      if (t.draw_status === 'ko') throw new HttpError(409, 'Bagan babak gugur sudah dibuat. Hapus bagan dulu di menu Babak Gugur.', 'locked');
      const all = body.stage === 'all';
      const stmts = [db.prepare('DELETE FROM matches WHERE tournament_id = ?').bind(t.id)];
      if (all) {
        stmts.push(db.prepare('DELETE FROM groups WHERE tournament_id = ?').bind(t.id));
        stmts.push(db.prepare('DELETE FROM pairs WHERE tournament_id = ?').bind(t.id));
        stmts.push(db.prepare('UPDATE registrants SET pair_id = NULL WHERE tournament_id = ?').bind(t.id));
        stmts.push(setDraw(db, t.id, 'none'));
      } else if (body.stage === 'ungroup') { // hapus pembagian grup, pasangan tetap
        stmts.push(db.prepare('UPDATE pairs SET group_id = NULL WHERE tournament_id = ?').bind(t.id));
        stmts.push(db.prepare('DELETE FROM groups WHERE tournament_id = ?').bind(t.id));
        stmts.push(setDraw(db, t.id, 'paired'));
      } else {
        stmts.push(setDraw(db, t.id, t.draw_status === 'locked' ? 'grouped' : t.draw_status));
      }
      await db.batch(stmts);
      await audit(db, { user_id: user.id, tournament_id: t.id, action: all ? 'drawing.reset_all' : 'drawing.unlock', entity: 'tournament', entity_id: t.id });
      break;
    }
    default:
      throw new HttpError(404, 'Alamat API tidak ditemukan.', 'not_found');
  }
  const fresh = await db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(t.id).first();
  return json({ ok: true, notice, ...(await drawingState(db, fresh)) });
}
