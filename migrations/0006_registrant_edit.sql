-- Akun HGI sebelum dikoreksi admin (agar "Pendaftaran saya" di HP peserta tetap terbuka)
ALTER TABLE registrants ADD COLUMN account_prev TEXT;
