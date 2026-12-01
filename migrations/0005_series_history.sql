-- Riwayat seri yang dimainkan di luar v3 (mis. aplikasi lama) — dihitung seperti turnamen selesai untuk Juara Umum
CREATE TABLE series_events (
  id           TEXT PRIMARY KEY,
  series_id    TEXT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,                 -- mis. Xseries #1
  series_no    INTEGER,
  fund         INTEGER NOT NULL DEFAULT 0,    -- potongan Tabungan Juara Umum dari seri ini
  source       TEXT,                          -- mis. "aplikasi lama (Supabase)"
  created_by   TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE series_event_results (
  id           TEXT PRIMARY KEY,
  event_id     TEXT NOT NULL REFERENCES series_events(id) ON DELETE CASCADE,
  account_name TEXT NOT NULL,
  nickname     TEXT,
  place        TEXT NOT NULL CHECK (place IN ('j1','j2','j3','j4','qf','r16','play')),
  wo           INTEGER NOT NULL DEFAULT 0,
  note         TEXT
);
CREATE INDEX idx_series_events ON series_events(series_id);
CREATE INDEX idx_series_event_results ON series_event_results(event_id);
