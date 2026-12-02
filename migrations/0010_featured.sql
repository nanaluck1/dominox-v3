-- Langkah 41: turnamen pilihan panitia yang tampil utama di beranda publik
ALTER TABLE tournaments ADD COLUMN featured INTEGER NOT NULL DEFAULT 0;
