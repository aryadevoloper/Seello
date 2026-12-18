# Dart Viewer — Flutter Project Inspector

Website Node.js + HTML untuk upload ZIP Flutter, melihat semua file `.dart`, menjalankan `flutter analyze`, dan membuat preview melalui `flutter build web`.

## Jalankan lokal
Butuh Docker (disarankan), atau Node.js 20+ dan Flutter SDK stable dengan web enabled.

```bash
npm install
npm start
```

Buka `http://localhost:3000`.

## Jalankan dengan Docker
```bash
docker build -t dart-viewer .
docker run --rm -p 3000:3000 dart-viewer
```

## Deploy cloud
Deploy repository ini sebagai **Docker Web Service** di penyedia cloud yang mendukung Docker. Build image cukup besar karena memasang Flutter SDK. Pastikan service mendapat RAM/CPU memadai dan storage sementara. Instance gratis yang tidur atau punya filesystem sementara dapat menghapus project saat restart.

## Batasan dan keamanan penting
- Upload ZIP maksimal 100 MB; ZIP harus menyertakan `pubspec.yaml`.
- Preview hanya untuk project yang dapat dikompilasi ke Flutter Web. Plugin native Android/iOS mungkin tidak kompatibel.
- Project dihapus saat instance restart/redeploy; ini starter demo, bukan penyimpanan permanen.
- **Jangan buka layanan ini untuk publik tanpa isolasi sandbox per project, autentikasi, pembatasan CPU/RAM/waktu, pemindaian file, dan kebijakan upload.** `flutter pub get` dan build memproses kode/dependency dari ZIP pengguna. Untuk produksi, jalankan setiap analisis/build di container terpisah yang tidak memiliki akses ke host atau secret.
- File Dart dibaca sebagai read-only pada versi awal; editor hanya untuk melihat kode.


## Perbaikan error `spawn unzip ENOENT`
Versi patch ini memakai package `adm-zip` untuk ekstraksi ZIP dari JavaScript, sehingga tidak memanggil executable sistem `unzip`.

## Catatan khusus Vercel
Patch `adm-zip` memperbaiki error `spawn unzip ENOENT`, tetapi tidak otomatis membuat seluruh aplikasi cocok untuk Vercel:
- Upload body Vercel Functions memiliki batas ukuran; ZIP besar (misalnya 100 MB) tidak dapat dikirim lewat endpoint function biasa.
- File di `/tmp` bersifat sementara dan memori `Map` tidak persisten/terjamin antar invokasi.
- Vercel Functions tidak otomatis memiliki Flutter SDK; `flutter analyze` dan `flutter build web` perlu dijalankan pada worker/container terpisah yang memasang Flutter SDK.
Untuk pengalaman full-project yang andal, gunakan Vercel untuk frontend dan deploy backend/worker Docker di cloud container dengan Flutter SDK.


## Phone preview UI
The web UI includes a phone-shaped preview frame with portrait/landscape rotation, refresh, and open-in-new-tab controls. The preview is interactive because it embeds the actual Flutter Web build in an iframe; it is not a screenshot. A successful Flutter Web build is still required before the preview can run.
