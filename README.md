# DominoX Online v3

Platform turnamen domino online, dibangun ulang di atas Cloudflare.

| Bagian | Teknologi |
|---|---|
| Tampilan | JavaScript biasa (tanpa framework), PWA — folder `public/` |
| API | Cloudflare Worker — `src/worker.js` |
| Database | Cloudflare D1 `dominox-v3` — skema di `migrations/` |
| File gambar | Cloudflare R2 `dominox-files` |

## Status
- [x] Skema database (16 tabel) — `migrations/0001_init.sql`, sudah terpasang di D1
- [x] Bucket R2 `dominox-files` untuk gambar
- [x] Worker: login admin, aktivasi akun, sesi aman (`src/`)
- [x] Tampilan awal: Masuk Admin, Aktivasi Akun, beranda (`public/`), PWA
- [x] Menu Turnamen (buat/ubah, status, batal, arsip, hapus) & menu Seri (poin Juara Umum)
- [ ] Halaman publik & pendaftaran online
- [ ] Menu admin

## Uji di komputer sendiri
```
node test/dev-server.mjs   # http://localhost:8787, kode aktivasi uji: DX-DEV-0001
npm test                   # uji otomatis login & keamanan
```
Butuh Node.js 22 atau lebih baru.

Aplikasi lama (repo `dominox`, Supabase) tetap dipakai sampai akhir Musim 1.

by Nana
