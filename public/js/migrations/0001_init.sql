-- DominoX Online v3 — skema database Cloudflare D1 (SQLite)
-- Semua id = teks (UUID). Semua waktu = teks ISO-8601 UTC.
-- Kolom *_json berisi JSON (pengaturan yang jarang dicari).
-- Kolom *_key = kunci file di R2 (bukan URL penuh).

PRAGMA foreign_keys = ON;

-- ============================================================
-- AKUN & SESI LOGIN
-- ============================================================
CREATE TABLE users (
  id           TEXT PRIMARY KEY,
  email        TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name         TEXT NOT NULL,
  role         TEXT NOT NULL CHECK (role IN ('super_admin','admin','operator')),
  pass_hash    TEXT NOT NULL,           -- PBKDF2-SHA256, base64
  pass_salt    TEXT NOT NULL,
  active       INTEGER NOT NULL DEFAULT 1,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at   TEXT
);

CREATE TABLE sessions (
  token_hash   TEXT PRIMARY KEY,        -- SHA-256 dari token di cookie
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at   TEXT NOT NULL,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

-- ============================================================
-- SERI & PEMAIN (identitas untuk Juara Umum)
-- ============================================================
CREATE TABLE series (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,           -- mis. PORDI Depok X-Series
  season_name  TEXT,                    -- mis. Musim 1 2026
  season_size  INTEGER,                 -- jumlah seri dalam 1 musim
  points_json  TEXT NOT NULL DEFAULT '{}',  -- poin per posisi: j1,j2,j3,j4,qf,r16,play + aturan
  description  TEXT,                    -- penjelasan sistem seri untuk peserta
  sponsors_json TEXT NOT NULL DEFAULT '[]',
  is_public    INTEGER NOT NULL DEFAULT 1,
  is_active    INTEGER NOT NULL DEFAULT 1,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Satu orang = satu pemain, walau akun HGI-nya berganti / salah tulis.
CREATE TABLE players (
  id           TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,           -- nama panggilan utama
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Semua nama akun HGI yang pernah dipakai pemain (alias).
CREATE TABLE player_accounts (
  account_key  TEXT PRIMARY KEY,        -- nama akun HGI huruf kecil, tanpa spasi berlebih
  account_name TEXT NOT NULL,           -- tulisan asli
  player_id    TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  note         TEXT,                    -- mis. "akun lama terblokir"
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_player_accounts_player ON player_accounts(player_id);

-- Revisi poin Juara Umum secara manual oleh admin.
CREATE TABLE series_adjustments (
  id           TEXT PRIMARY KEY,
  series_id    TEXT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  player_id    TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  points       REAL NOT NULL,
  note         TEXT NOT NULL,
  created_by   TEXT REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ============================================================
-- TURNAMEN
-- ============================================================
CREATE TABLE tournaments (
  id           TEXT PRIMARY KEY,
  series_id    TEXT REFERENCES series(id) ON DELETE SET NULL,
  series_no    INTEGER,                 -- seri ke-N
  name         TEXT NOT NULL,
  description  TEXT,
  format       TEXT NOT NULL DEFAULT 'group_knockout'
               CHECK (format IN ('group_knockout','knockout','league')),
  group_mode   TEXT NOT NULL DEFAULT 'single'
               CHECK (group_mode IN ('single','two_sets')),   -- two_sets = 1 putaran 2 set
  status       TEXT NOT NULL DEFAULT 'draft'
               CHECK (status IN ('draft','registration','ongoing','completed','cancelled')),
  archived     INTEGER NOT NULL DEFAULT 0,
  starts_at    TEXT,
  ko_size      INTEGER,                 -- jumlah tim babak gugur (8/16/32)
  qualify_json TEXT NOT NULL DEFAULT '{}',  -- aturan lolos: per grup + peringkat 3 terbaik
  organizer_name TEXT,
  organizer_logo_key TEXT,
  sponsors_json TEXT NOT NULL DEFAULT '[]',
  flyer_key    TEXT,
  -- pendaftaran
  reg_open     INTEGER NOT NULL DEFAULT 0,
  reg_quota    INTEGER,                 -- mis. 64 pemain
  reg_priority_until TEXT,              -- prioritas cadangan seri sebelumnya
  fee_json     TEXT NOT NULL DEFAULT '{}',      -- biaya daftar, batas jam bayar, aturan
  -- donasi & hadiah
  donation_json TEXT NOT NULL DEFAULT '{}',     -- buka/tutup, BCA, DANA, QRIS, tampil nominal
  prize_json   TEXT NOT NULL DEFAULT '{}',      -- potongan, persentase juara, pembulatan
  cert_json    TEXT NOT NULL DEFAULT '{}',      -- piagam: judul, penandatangan
  -- online
  online_json  TEXT NOT NULL DEFAULT '{}',      -- gardu, jam main, batas waktu, WO ganda otomatis, link WA KO
  created_by   TEXT REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at   TEXT
);
CREATE INDEX idx_tournaments_status ON tournaments(status, archived);
CREATE INDEX idx_tournaments_series ON tournaments(series_id, series_no);

-- Pendaftar perorangan
CREATE TABLE registrants (
  id           TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  player_id    TEXT REFERENCES players(id) ON DELETE SET NULL,
  nickname     TEXT NOT NULL,
  account_name TEXT NOT NULL,
  domicile     TEXT,
  is_reserve   INTEGER NOT NULL DEFAULT 0,
  is_priority  INTEGER NOT NULL DEFAULT 0,
  dropped      INTEGER NOT NULL DEFAULT 0,
  checked_in_at TEXT,
  pair_id      TEXT,                    -- diisi setelah acak pasangan
  fee_status   TEXT NOT NULL DEFAULT 'none'
               CHECK (fee_status IN ('none','unpaid','claimed','paid','waived','expired')),
  fee_due      TEXT,
  fee_method   TEXT,
  fee_proof_key TEXT,
  fee_claim_at TEXT,
  fee_paid_at  TEXT,
  fee_reject_count INTEGER NOT NULL DEFAULT 0,
  fee_reject_note TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_registrants_t ON registrants(tournament_id, created_at);
CREATE UNIQUE INDEX uq_registrants_account ON registrants(tournament_id, account_name COLLATE NOCASE) WHERE dropped = 0;

-- Grup
CREATE TABLE groups (
  id           TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  group_no     INTEGER NOT NULL,
  name         TEXT NOT NULL,
  wa_link      TEXT,                    -- hanya untuk peserta terdaftar
  UNIQUE (tournament_id, group_no)
);

-- Pasangan
CREATE TABLE pairs (
  id           TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  group_id     TEXT REFERENCES groups(id) ON DELETE SET NULL,
  reg1_id      TEXT REFERENCES registrants(id) ON DELETE SET NULL,
  reg2_id      TEXT REFERENCES registrants(id) ON DELETE SET NULL,
  name         TEXT NOT NULL,           -- "Andi / Budi"
  seed         INTEGER,
  draw_pos     INTEGER,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_pairs_t ON pairs(tournament_id, group_id);

-- Substitusi pemain (pengganti dari cadangan)
CREATE TABLE substitutions (
  id           TEXT PRIMARY KEY,
  pair_id      TEXT NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
  slot         INTEGER NOT NULL CHECK (slot IN (1,2)),
  old_reg_id   TEXT REFERENCES registrants(id),
  new_reg_id   TEXT REFERENCES registrants(id),
  reason       TEXT NOT NULL,
  created_by   TEXT REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ============================================================
-- PERTANDINGAN
-- ============================================================
CREATE TABLE matches (
  id           TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  stage        TEXT NOT NULL CHECK (stage IN ('group','ko','third')),
  group_id     TEXT REFERENCES groups(id) ON DELETE CASCADE,
  round_no     INTEGER NOT NULL,
  match_no     INTEGER NOT NULL,
  pair_a       TEXT REFERENCES pairs(id) ON DELETE SET NULL,
  pair_b       TEXT REFERENCES pairs(id) ON DELETE SET NULL,
  score_a      INTEGER,
  score_b      INTEGER,
  sets_json    TEXT,                    -- format 2 set: [[7,5],[3,7]]
  winner       TEXT CHECK (winner IN ('a','b','draw')),
  status       TEXT NOT NULL DEFAULT 'waiting'
               CHECK (status IN ('waiting','ready','finished','walkover','double_wo','cancelled')),
  result_note  TEXT,                    -- catatan WO yang tampil di publik
  deadline     TEXT,
  next_match_id TEXT REFERENCES matches(id) ON DELETE SET NULL,
  next_slot    TEXT CHECK (next_slot IN ('a','b')),
  loser_next_match_id TEXT REFERENCES matches(id) ON DELETE SET NULL,
  loser_next_slot TEXT CHECK (loser_next_slot IN ('a','b')),
  finished_at  TEXT,
  updated_by   TEXT REFERENCES users(id),
  updated_at   TEXT
);
CREATE INDEX idx_matches_t ON matches(tournament_id, stage, round_no, match_no);
CREATE INDEX idx_matches_group ON matches(group_id);

-- Laporan hasil dari peserta (foto layar perhitungan HGI)
CREATE TABLE match_reports (
  id           TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  match_id     TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  registrant_id TEXT REFERENCES registrants(id) ON DELETE SET NULL,
  account_name TEXT,
  score_a      INTEGER,
  score_b      INTEGER,
  photo_key    TEXT,
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected')),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_reports_match ON match_reports(match_id);

-- Koreksi hasil (ajukan → setujui/tolak)
CREATE TABLE corrections (
  id           TEXT PRIMARY KEY,
  match_id     TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  old_json     TEXT NOT NULL,
  new_json     TEXT NOT NULL,
  reason       TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  requested_by TEXT REFERENCES users(id),
  decided_by   TEXT REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  decided_at   TEXT
);

-- ============================================================
-- DONASI
-- ============================================================
CREATE TABLE donations (
  id           TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  registrant_id TEXT REFERENCES registrants(id) ON DELETE SET NULL,
  donor_name   TEXT NOT NULL,
  amount       INTEGER NOT NULL CHECK (amount > 0),
  method       TEXT,                    -- BCA / DANA / QRIS / cash
  is_anonymous INTEGER NOT NULL DEFAULT 0,
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','rejected')),
  proof_key    TEXT,
  note         TEXT,
  created_by   TEXT REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_donations_t ON donations(tournament_id, status);

-- ============================================================
-- RIWAYAT AKTIVITAS
-- ============================================================
CREATE TABLE audit_log (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  user_id      TEXT,
  tournament_id TEXT,
  action       TEXT NOT NULL,           -- mis. match.score, donation.confirm
  entity       TEXT,
  entity_id    TEXT,
  data_json    TEXT
);
CREATE INDEX idx_audit_t ON audit_log(tournament_id, at);
