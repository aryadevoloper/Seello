# Dart Viewer — Vercel Frontend

Frontend static untuk `https://seello.vercel.app`. Seluruh endpoint `/api/*`, `/preview/*`, dan `/health` diteruskan oleh Vercel ke backend Railway.

Backend Railway yang dikonfigurasi:
`https://seello1-production.up.railway.app`

## Deploy / update Vercel

1. Download dan ekstrak ZIP ini.
2. Di repository GitHub yang terhubung ke project Vercel `seello`, ganti file frontend lama dengan:
   - `index.html`
   - `vercel.json`
   - `README.md` (opsional)
3. Pastikan `index.html` berada di root repository (bukan di dalam folder `public`).
4. Commit perubahan ke branch production yang dipakai Vercel.
5. Tunggu deployment Vercel selesai.
6. Buka `https://seello.vercel.app`.

## Tes koneksi

Buka `https://seello.vercel.app/health`. Jika backend Railway aktif, hasil yang diharapkan:
`{"ok":true}`

## Catatan penting

- Jangan deploy ZIP frontend ini ke Railway. ZIP ini khusus project Vercel.
- Backend Flutter SDK harus tetap berjalan di Railway pada domain di atas.
- Upload ZIP besar dapat tetap terkena batas request/proxy platform. Batas 100 MB yang ada di backend bukan jaminan bahwa Vercel akan meneruskan upload sebesar itu.
- Backend saat ini menyimpan project di filesystem sementara dan dalam memori proses. Project yang di-upload dapat hilang setelah restart/redeploy Railway.
