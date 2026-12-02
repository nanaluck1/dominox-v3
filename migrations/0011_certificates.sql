-- Langkah 43: nomor piagam untuk verifikasi QR (nomor tetap sama walau piagam dicetak ulang)
CREATE TABLE IF NOT EXISTS certificates (
  no TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  rank TEXT NOT NULL,
  name TEXT NOT NULL,
  partner TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (tournament_id, rank, name)
);
CREATE INDEX IF NOT EXISTS idx_certificates_t ON certificates(tournament_id);
