# Dart UI Reviewer

Web tool untuk review statis file `.dart` Flutter: struktur widget, beberapa pola kualitas kode, potensi masalah layout, dan saran perbaikan.

## Persyaratan
- Node.js 18 atau lebih baru
- npm

## Instalasi
```bash
npm install
npm start
```
Buka `http://localhost:3000`.

## Deploy ke panel hosting
1. Upload seluruh isi folder project.
2. Pastikan startup command: `npm start`.
3. Atur environment variable `PORT` sesuai port yang diberikan panel.
4. Install dependency dengan `npm install`.
5. Jalankan server.

## Batasan
- Analisis saat ini berbasis heuristik/regex statis, bukan Dart Analyzer resmi.
- Tidak melakukan compile atau menjalankan aplikasi Flutter.
- Tidak dapat memastikan desain visual hanya dari source code.
- Untuk review visual yang lebih tepat, tambahkan screenshot hasil aplikasi dan bandingkan dengan source.
- File yang diunggah diproses di memori server dan tidak disimpan oleh aplikasi.
- Maksimum 30 file, 2 MB per file.
