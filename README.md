# DominoX Online v3

Platform turnamen domino online, dibangun ulang di atas Cloudflare.

| Bagian | Teknologi |
|---|---|
| Tampilan | JavaScript biasa (tanpa framework), PWA — folder `public/` |
| API | Cloudflare Worker — `src/worker.js` |
| Database | Cloudflare D1 `dominox-v3` — skema di `migrations/` |
| File gambar | Cloudflare R2 `dominox-files` |

## Status
- [x] Skema database (16 tabel) — `migrations/`, sudah terpasang di D1 (0001–0006)
- [x] Bucket R2 `dominox-files` untuk gambar
- [x] Worker: login admin, aktivasi akun, sesi aman (`src/`)
- [x] Tampilan awal: Masuk Admin, Aktivasi Akun, beranda (`public/`), PWA
- [x] Menu Turnamen (buat/ubah, status, batal, arsip, hapus) & menu Seri (poin Juara Umum)
- [x] Halaman publik (`/`): info turnamen, daftar peserta + pencarian
- [x] Pendaftaran online perorangan: kuota, cadangan, biaya daftar + bukti transfer (R2), gugur otomatis & cadangan naik
- [x] Menu admin Pendaftar (`/admin/`): verifikasi bukti, cash, gratis, cadangan/utama, hapus
- [x] Donasi hadiah: form donasi publik (BCA/DANA/QRIS, anonim = Hamba Allah), rekap, potongan, pembagian hadiah otomatis (sampai Juara 8), sisa pembulatan; menu admin Donasi
- [x] Drawing: acak pasangan, tukar pemain, bagi grup acak (boleh tidak sama), pindah/tukar pasangan, kunci & jadwal fase grup, link WA per grup (khusus peserta)
- [x] Skor fase grup: input cepat (1 set / 1 putaran 2 set), WO, WO ganda (manual & otomatis lewat batas waktu), batalkan hasil; klasemen 3-1-0 dengan head-to-head; lolos langsung + peringkat 3 terbaik (rata-rata poin per laga)
- [x] Babak gugur: bagan otomatis setelah fase grup (unggulan, bye, tim satu grup tidak bertemu di babak 1), pemenang maju otomatis, perebutan Juara 3, WO/WO ganda berantai, batas waktu per babak, podium juara + hadiah; format langsung babak gugur
- [x] Share ke WhatsApp (Kirim Teks / Kirim Gambar): info pendaftaran, klasemen, jadwal & hasil, pengingat batas waktu, bagan, juara & hadiah, rekap donasi — gambar dibuat di HP (canvas)
- [x] Seri & Juara Umum: poin otomatis per posisi, N hasil terbaik, minimal ikut, batas WO, dana Juara Umum + sponsor, gabung akun HGI, revisi & impor poin, pemain pengganti, klasemen publik
- [x] Flyer otomatis (QR pendaftaran) / unggahan, logo penyelenggara, piagam juara (cetak A4/PDF & kirim WA, tanda tangan)
- [x] Klub peserta; acak pasangan & bagi grup memisahkan klub (atau domisili); pasangan manual; share daftar peserta & hasil drawing
- [x] Lapor hasil oleh peserta + OCR screenshot PERHITUNGAN HGI di HP (gambar sementara di R2, dihapus setelah diputuskan), persetujuan panitia / otomatis
- [x] Laporan turnamen (cetak/PDF, CSV Excel, ringkasan WA) & kelola akun panitia (kode aktivasi, peran, nonaktif, reset)

## Uji di komputer sendiri
```
node test/dev-server.mjs   # publik: http://localhost:8787/  admin: /admin/  (kode aktivasi uji: DX-DEV-0001)
npm test                   # uji otomatis login & keamanan
```
Butuh Node.js 22 atau lebih baru.

Aplikasi lama (repo `dominox`, Supabase) tetap dipakai sampai akhir Musim 1.

by Nana
