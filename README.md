# QPay — Node.js + JSON

## Login awal
Belum ada akun bawaan. Buka `http://IP-SERVER:3000`, pilih **Daftar**, isi username 3–20 karakter dan PIN 6 digit. Setelah daftar otomatis login. Untuk admin buka `/admin.html` dan masukkan `ADMIN_KEY` dari `.env`.

## Instalasi
1. Upload folder QPay ke server.
2. Jalankan `npm install`.
3. Salin `.env.example` menjadi `.env`.
4. Ubah `SESSION_SECRET` dan `ADMIN_KEY` menjadi nilai acak yang kuat.
5. Jalankan `npm start`.
6. Buka port yang dipakai server (default 3000).

## File konfigurasi
Ubah API provider di `config.js` atau `.env`. Secret key hanya di backend, jangan di `public/`.

## Status pembayaran
`DEMO_MODE=true` adalah default. QR yang ditampilkan hanya QR demo dan **tidak dapat menerima uang**. Tombol simulasi hanya untuk mengetes alur saldo. Jangan matikan demo mode sebelum membuat invoice QRIS sungguhan, memverifikasi webhook provider, menguji idempotensi, dan menyelesaikan persetujuan merchant/platform.

## Integrasi API sungguhan
Untuk Xendit, buat akun merchant/platform dan selesaikan verifikasi yang diminta provider. Setelah disetujui:
- simpan secret key di `.env` pada server;
- buat QR code/invoice lewat endpoint backend provider;
- simpan `provider_reference` dan nominal pada transaksi lokal;
- set webhook URL ke `https://domain-kamu/api/webhooks/xendit`;
- validasi callback token/signature sesuai dokumentasi Xendit;
- hanya ubah transaksi `PENDING` menjadi `PAID` setelah event pembayaran terverifikasi;
- proses kredit saldo secara atomik dan idempotent (satu event hanya boleh mengkredit sekali);
- uji juga pembayaran gagal, kedaluwarsa, duplikat, refund, dan rekonsiliasi.

Webhook pada starter ini sengaja belum mengkredit saldo live. Minta implementasi handler berdasarkan produk/API dan skema webhook yang benar-benar diaktifkan pada akunmu. Jangan menaruh API key di frontend.

## Catatan penting
File JSON cocok untuk prototipe/traffic kecil pada satu proses Node. Untuk uang sungguhan, beberapa proses/instance bisa menyebabkan race condition dan file korup. Gunakan satu instance, backup berkala, file permission ketat, HTTPS, rate limiting, CSRF/origin protection, audit log, dan rencana migrasi database sebelum produksi.
