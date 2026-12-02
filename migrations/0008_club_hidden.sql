-- Langkah 37: nama klub/gardu yang disembunyikan dari saran di form daftar (mis. salah ketik)
CREATE TABLE IF NOT EXISTS club_hidden (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  hidden_by TEXT,
  hidden_at TEXT NOT NULL
);
