const express = require("express");
const multer = require("multer");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const MAX_FILES = 30;
const MAX_FILE_SIZE = 2 * 1024 * 1024;

app.use(express.static(path.join(__dirname, "public")));
app.use(express.json({ limit: "1mb" }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: MAX_FILES },
  fileFilter: (_req, file, cb) => {
    if (path.extname(file.originalname).toLowerCase() !== ".dart") {
      return cb(new Error("Hanya file .dart yang diperbolehkan."));
    }
    cb(null, true);
  }
});

function lineOf(source, index) {
  return source.slice(0, index).split("\n").length;
}

function addIssue(list, source, index, severity, category, title, detail, suggestion) {
  list.push({
    line: lineOf(source, index),
    severity,
    category,
    title,
    detail,
    suggestion
  });
}

function analyzeDart(file) {
  const source = file.buffer.toString("utf8").replace(/\r\n/g, "\n");
  const issues = [];
  const lines = source.split("\n");
  const lower = source.toLowerCase();

  // Basic structural checks
  if (!/\b(import|class|void|Widget|Future|final|const|var)\b/.test(source)) {
    addIssue(issues, source, 0, "warning", "Structure",
      "Struktur Dart tidak terdeteksi",
      "File tidak menunjukkan pola kode Dart yang umum.",
      "Pastikan file yang diunggah benar-benar source Dart.");
  }

  // Prefer const where a widget constructor can be constant
  const widgetConstructors = ["Text", "SizedBox", "Padding", "Center", "Icon", "Divider", "Spacer"];
  for (const widget of widgetConstructors) {
    const re = new RegExp(`(?<![\\w.])${widget}\\s*\\(`, "g");
    let match;
    while ((match = re.exec(source)) !== null) {
      const before = source.slice(Math.max(0, match.index - 18), match.index);
      if (!/\bconst\s*$/.test(before)) {
        addIssue(issues, source, match.index, "info", "Code Quality",
          `Periksa penggunaan const pada ${widget}`,
          `Widget ${widget} mungkin bisa dibuat const jika seluruh argumennya konstan.`,
          `Pertimbangkan menambahkan const sebelum ${widget} bila memenuhi syarat.`);
      }
      if (issues.length > 120) break;
    }
  }

  // setState usage
  let match;
  const setStateRe = /\bsetState\s*\(/g;
  while ((match = setStateRe.exec(source)) !== null) {
    addIssue(issues, source, match.index, "info", "State Management",
      "Penggunaan setState ditemukan",
      "setState cocok untuk state lokal sederhana, tetapi pemakaian berlebihan dapat membuat widget sering rebuild.",
      "Pastikan perubahan state hanya memicu rebuild pada bagian UI yang diperlukan.");
  }

  // Potential layout overflow patterns
  const rowCount = (source.match(/\bRow\s*\(/g) || []).length;
  const textCount = (source.match(/\bText\s*\(/g) || []).length;
  if (rowCount > 0 && textCount >= 3 && !/\b(Expanded|Flexible|Wrap)\s*\(/.test(source)) {
    addIssue(issues, source, 0, "warning", "Responsive UI",
      "Periksa potensi overflow pada Row",
      "File memiliki Row dan beberapa Text, tetapi tidak ditemukan Expanded, Flexible, atau Wrap.",
      "Periksa lebar layar kecil. Gunakan Expanded, Flexible, Wrap, atau batasan ukuran jika diperlukan.");
  }

  if (/\bContainer\s*\([\s\S]{0,220}\b(width|height)\s*:\s*\d{3,}/.test(source)) {
    const idx = source.search(/\bContainer\s*\([\s\S]{0,220}\b(width|height)\s*:\s*\d{3,}/);
    addIssue(issues, source, idx, "warning", "Responsive UI",
      "Ukuran widget mungkin terlalu kaku",
      "Ditemukan ukuran Container numerik yang relatif besar.",
      "Pertimbangkan constraints, MediaQuery, LayoutBuilder, atau ukuran relatif sesuai kebutuhan.");
  }

  // Hardcoded colors
  const colorRe = /Color\s*\(\s*0x[0-9a-fA-F]{8}\s*\)/g;
  while ((match = colorRe.exec(source)) !== null) {
    addIssue(issues, source, match.index, "info", "Design System",
      "Warna hardcoded ditemukan",
      "Warna langsung ditulis di widget sehingga konsistensi tema lebih sulit dijaga.",
      "Pertimbangkan ThemeData, ColorScheme, atau konstanta warna terpusat.");
  }

  // Large build methods
  const buildIndex = source.search(/\bWidget\s+build\s*\(/);
  if (buildIndex >= 0) {
    const after = source.slice(buildIndex);
    const widgetCount = (after.match(/\b(Scaffold|Container|Column|Row|Stack|ListView|GridView|Card|Text|Icon|Padding)\s*\(/g) || []).length;
    if (widgetCount > 35) {
      addIssue(issues, source, buildIndex, "warning", "Maintainability",
        "Build method terlihat kompleks",
        `Ditemukan sekitar ${widgetCount} pemanggilan widget setelah build().`,
        "Pecah bagian UI menjadi widget kecil yang memiliki tanggung jawab jelas.");
    }
  }

  // TODO / FIXME
  const todoRe = /\b(TODO|FIXME)\b/g;
  while ((match = todoRe.exec(source)) !== null) {
    addIssue(issues, source, match.index, "info", "Maintenance",
      `${match[0]} ditemukan`,
      "Ada catatan pekerjaan yang mungkin belum selesai.",
      "Tinjau apakah catatan ini masih relevan sebelum rilis.");
  }

  // Debug prints
  const printRe = /\bprint\s*\(/g;
  while ((match = printRe.exec(source)) !== null) {
    addIssue(issues, source, match.index, "info", "Code Quality",
      "Pemanggilan print() ditemukan",
      "Log debug mungkin masih tertinggal di source.",
      "Hapus atau ganti dengan logging yang sesuai sebelum build produksi.");
  }

  // Empty catch
  const emptyCatch = /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/g;
  while ((match = emptyCatch.exec(source)) !== null) {
    addIssue(issues, source, match.index, "error", "Potential Bug",
      "Blok catch kosong",
      "Exception ditangkap tetapi tidak ditangani atau dicatat.",
      "Tangani error dengan pesan, logging, atau fallback yang sesuai.");
  }

  // Very long lines
  lines.forEach((line, i) => {
    if (line.length > 180) {
      issues.push({
        line: i + 1, severity: "info", category: "Maintainability",
        title: "Baris kode terlalu panjang",
        detail: `Baris ini memiliki ${line.length} karakter.`,
        suggestion: "Rapikan formatting agar lebih mudah dibaca."
      });
    }
  });

  // Remove duplicates and cap output
  const seen = new Set();
  const unique = issues.filter(x => {
    const key = `${x.line}|${x.title}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 120);

  const errors = unique.filter(x => x.severity === "error").length;
  const warnings = unique.filter(x => x.severity === "warning").length;
  const infos = unique.filter(x => x.severity === "info").length;

  const base = 100 - errors * 12 - warnings * 5 - infos * 1;
  const score = Math.max(0, Math.min(100, base));

  const widgetNames = ["Scaffold", "AppBar", "SafeArea", "Column", "Row", "Stack",
    "ListView", "GridView", "Card", "Container", "Text", "Image", "Icon",
    "ElevatedButton", "TextButton", "OutlinedButton", "BottomNavigationBar"];
  const detectedWidgets = widgetNames.filter(name =>
    new RegExp(`\\b${name}\\s*\\(`).test(source)
  );

  const designSignals = {
    usesScaffold: /\bScaffold\s*\(/.test(source),
    usesSafeArea: /\bSafeArea\s*\(/.test(source),
    usesTheme: /\bTheme\.of\s*\(|\bThemeData\s*\(/.test(source),
    usesScrollView: /\b(SingleChildScrollView|ListView|GridView)\s*\(/.test(source),
    usesResponsiveTools: /\b(MediaQuery|LayoutBuilder|Expanded|Flexible|Wrap)\s*\(/.test(source),
    usesCustomColors: /Color\s*\(\s*0x[0-9a-fA-F]{8}\s*\)/.test(source)
  };

  return {
    fileName: file.originalname,
    size: file.size,
    lines: lines.length,
    score,
    counts: { errors, warnings, infos },
    issues: unique,
    detectedWidgets,
    designSignals,
    summary: score >= 90 ? "Sangat baik berdasarkan pemeriksaan statis." :
      score >= 75 ? "Cukup baik, masih ada beberapa hal yang perlu ditinjau." :
      score >= 55 ? "Perlu perbaikan pada beberapa bagian." :
      "Perlu pemeriksaan dan perbaikan lebih lanjut.",
    limitations: [
      "Skor merupakan heuristik statis, bukan penilaian estetika otomatis.",
      "Analisis ini tidak menjalankan Flutter build atau Dart analyzer.",
      "Potensi overflow dan bug harus diverifikasi dengan menjalankan aplikasi.",
      "File Dart saja tidak selalu cukup untuk memahami aset, tema, dan konfigurasi project."
    ]
  };
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, name: "Dart UI Reviewer", version: "1.0.0" });
});

app.post("/api/review", upload.array("files", MAX_FILES), (req, res) => {
  if (!req.files || req.files.length === 0) {
    return res.status(400).json({ error: "Pilih minimal satu file .dart." });
  }
  const results = req.files.map(analyzeDart);
  const average = Math.round(results.reduce((sum, x) => sum + x.score, 0) / results.length);
  res.json({
    ok: true,
    reviewedAt: new Date().toISOString(),
    totalFiles: results.length,
    averageScore: average,
    results
  });
});

app.use((err, _req, res, _next) => {
  const message = err.code === "LIMIT_FILE_SIZE"
    ? "Ukuran file melebihi batas 2 MB."
    : err.code === "LIMIT_FILE_COUNT"
      ? `Maksimal ${MAX_FILES} file sekali review.`
      : err.message || "Terjadi kesalahan server.";
  res.status(400).json({ error: message });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Dart UI Reviewer berjalan di port ${PORT}`);
});