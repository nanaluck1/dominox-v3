-- Langkah 38: daftar klub / gardu resmi (dropdown form daftar) + klub baru menunggu persetujuan panitia
CREATE TABLE IF NOT EXISTS clubs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('approved','pending')),
  created_by TEXT,
  created_at TEXT NOT NULL,
  decided_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_clubs_status ON clubs(status);
-- Isi awal: semua klub yang sudah pernah dipakai pendaftar (kecuali yang disembunyikan panitia)
INSERT OR IGNORE INTO clubs (id, name, key, status, created_at)
  SELECT lower(hex(randomblob(16))), club, lower(trim(club)), 'approved', strftime('%Y-%m-%dT%H:%M:%fZ','now')
    FROM registrants
   WHERE club IS NOT NULL AND trim(club) <> '' AND lower(trim(club)) NOT IN (SELECT key FROM club_hidden)
   GROUP BY lower(trim(club));
