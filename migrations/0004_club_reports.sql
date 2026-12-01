-- Klub peserta, pemisahan klub saat drawing, pairing manual, laporan hasil dari peserta (OCR)
ALTER TABLE registrants ADD COLUMN club TEXT;
ALTER TABLE tournaments ADD COLUMN draw_sep TEXT NOT NULL DEFAULT 'club';     -- club | club_dom | none
ALTER TABLE tournaments ADD COLUMN report_auto INTEGER NOT NULL DEFAULT 0;    -- setujui otomatis laporan yang cocok
ALTER TABLE pairs ADD COLUMN manual INTEGER NOT NULL DEFAULT 0;               -- dibentuk manual oleh panitia
ALTER TABLE matches ADD COLUMN room_no TEXT;                                  -- nomor kamar HGI
ALTER TABLE matches ADD COLUMN auto_ok INTEGER NOT NULL DEFAULT 0;            -- hasil disetujui otomatis
ALTER TABLE match_reports ADD COLUMN pair_id TEXT;
ALTER TABLE match_reports ADD COLUMN sets_json TEXT;
ALTER TABLE match_reports ADD COLUMN room_no TEXT;
ALTER TABLE match_reports ADD COLUMN ocr_json TEXT;
ALTER TABLE match_reports ADD COLUMN edited INTEGER NOT NULL DEFAULT 0;
ALTER TABLE match_reports ADD COLUMN photo2_key TEXT;
ALTER TABLE match_reports ADD COLUMN note TEXT;
ALTER TABLE match_reports ADD COLUMN decided_by TEXT;
ALTER TABLE match_reports ADD COLUMN decided_at TEXT;
CREATE INDEX idx_reports_t ON match_reports(tournament_id, status);
CREATE INDEX idx_matches_room ON matches(tournament_id, room_no);
