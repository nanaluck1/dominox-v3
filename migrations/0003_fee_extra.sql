-- Biaya daftar = nominal minimal; kelebihan bayar dicatat sebagai donasi hadiah.
-- Admin bisa mendaftarkan peserta.
ALTER TABLE registrants ADD COLUMN fee_paid_amount INTEGER;   -- nominal yang dibayar (≥ biaya daftar)
ALTER TABLE registrants ADD COLUMN added_by TEXT;             -- diisi bila didaftarkan admin
ALTER TABLE donations ADD COLUMN source TEXT;                 -- 'fee_extra' = kelebihan biaya daftar
CREATE INDEX idx_donations_reg ON donations(registrant_id, source);
