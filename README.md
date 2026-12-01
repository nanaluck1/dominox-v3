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
- [ ] Worker: login admin & API
- [ ] Halaman publik & pendaftaran online
- [ ] Menu admin

Aplikasi lama (repo `dominox`, Supabase) tetap dipakai sampai akhir Musim 1.

by Nana
