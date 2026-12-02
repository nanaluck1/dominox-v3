-- Langkah 30: sistem pertandingan babak gugur (1 set / best of three) + screenshot set ke-3 di laporan peserta
ALTER TABLE tournaments ADD COLUMN ko_mode TEXT NOT NULL DEFAULT 'single';
ALTER TABLE match_reports ADD COLUMN photo3_key TEXT;
