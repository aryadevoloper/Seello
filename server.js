const express = require('express');
const multer = require('multer');
const AdmZip = require('adm-zip');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);
const app = express();
const PORT = process.env.PORT || 3000;
const ROOT = path.join(os.tmpdir(), 'dart-viewer-projects');
fs.mkdirSync(ROOT, { recursive: true });

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const upload = multer({
  dest: path.join(os.tmpdir(), 'dart-viewer-uploads'),
  limits: { fileSize: 100 * 1024 * 1024, files: 1 }
});

const projects = new Map();
const safeId = id => /^[a-f0-9-]{36}$/.test(id || '');
function projectDir(id) {
  if (!safeId(id) || !projects.has(id)) throw new Error('Project tidak ditemukan.');
  return projects.get(id);
}
function inside(root, target) {
  const rel = path.relative(root, target);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}
function run(command, args, cwd, timeout = 120000) {
  return execFileAsync(command, args, {
    cwd, timeout, maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, CI: 'true', PUB_ENVIRONMENT: 'dart_viewer' }
  });
}
async function walk(dir, root = dir, out = []) {
  for (const ent of await fs.promises.readdir(dir, { withFileTypes: true })) {
    if (['.git', '.dart_tool', 'build', '.idea', '.gradle'].includes(ent.name)) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) await walk(full, root, out);
    else if (ent.isFile() && ent.name.endsWith('.dart')) {
      out.push({ path: path.relative(root, full).split(path.sep).join('/'), size: (await fs.promises.stat(full)).size });
    }
  }
  return out;
}

app.post('/api/upload', upload.single('project'), async (req, res) => {
  let temp;
  try {
    if (!req.file || !req.file.originalname.toLowerCase().endsWith('.zip')) {
      return res.status(400).json({ error: 'Upload file ZIP project Flutter.' });
    }
    const id = crypto.randomUUID();
    temp = path.join(ROOT, id);
    fs.mkdirSync(temp, { recursive: true });
    // Extract ZIP with JavaScript; no system `unzip` executable is required.
    const archive = new AdmZip(req.file.path);
    const entries = archive.getEntries();
    if (entries.length > 15000) throw new Error('ZIP berisi terlalu banyak file (maksimal 15.000).');
    for (const entry of entries) {
      const entryName = entry.entryName.replace(/\\\\/g, '/');
      const normalized = path.posix.normalize(entryName);
      if (entryName.startsWith('/') || normalized === '..' || normalized.startsWith('../') || /^[a-zA-Z]:/.test(entryName)) {
        throw new Error('ZIP berisi jalur file yang tidak aman.');
      }
    }
    archive.extractAllTo(temp, true);
    let root = temp;
    // Handle ZIP with one enclosing project folder.
    const top = await fs.promises.readdir(temp, { withFileTypes: true });
    if (!fs.existsSync(path.join(root, 'pubspec.yaml')) && top.length === 1 && top[0].isDirectory()) {
      root = path.join(temp, top[0].name);
    }
    if (!fs.existsSync(path.join(root, 'pubspec.yaml'))) {
      throw new Error('pubspec.yaml tidak ditemukan. Upload ZIP dari root project Flutter.');
    }
    projects.set(id, root);
    const dartFiles = await walk(root);
    res.json({ id, files: dartFiles, count: dartFiles.length });
  } catch (e) {
    if (temp) fs.promises.rm(temp, { recursive: true, force: true }).catch(() => {});
    res.status(400).json({ error: e.message || 'Gagal memproses ZIP.' });
  } finally {
    if (req.file) fs.promises.rm(req.file.path, { force: true }).catch(() => {});
  }
});

app.get('/api/:id/files', async (req, res) => {
  try { res.json({ files: await walk(projectDir(req.params.id)) }); }
  catch (e) { res.status(404).json({ error: e.message }); }
});

app.get('/api/:id/file', async (req, res) => {
  try {
    const root = projectDir(req.params.id);
    const rel = String(req.query.path || '');
    const full = path.resolve(root, rel);
    if (!inside(root, full) || !full.endsWith('.dart')) return res.status(400).json({ error: 'Path file tidak valid.' });
    const stat = await fs.promises.stat(full);
    if (stat.size > 1024 * 1024) return res.status(413).json({ error: 'File terlalu besar untuk ditampilkan (maksimal 1 MB).' });
    res.json({ path: rel, content: await fs.promises.readFile(full, 'utf8') });
  } catch (e) { res.status(404).json({ error: e.message || 'File tidak ditemukan.' }); }
});

app.post('/api/:id/analyze', async (req, res) => {
  try {
    const root = projectDir(req.params.id);
    await run('flutter', ['pub', 'get', '--no-example'], root, 180000);
    const result = await run('flutter', ['analyze', '--no-pub'], root, 180000).catch(e => ({
      stdout: e.stdout || '', stderr: e.stderr || '', code: e.code || 1
    }));
    res.json({ output: [result.stdout, result.stderr].filter(Boolean).join('\n').trim(), exitCode: result.code || 0 });
  } catch (e) {
    res.status(500).json({ error: (e.stderr || e.message || 'Analisis gagal.').toString().slice(0, 12000) });
  }
});

app.post('/api/:id/preview', async (req, res) => {
  try {
    const root = projectDir(req.params.id);
    await run('flutter', ['pub', 'get', '--no-example'], root, 180000);
    await run('flutter', ['build', 'web', '--release'], root, 300000);
    const buildDir = path.join(root, 'build', 'web');
    if (!fs.existsSync(path.join(buildDir, 'index.html'))) throw new Error('Build selesai tetapi index.html tidak ditemukan.');
    res.json({ url: `/preview/${req.params.id}/index.html` });
  } catch (e) {
    res.status(500).json({ error: (e.stderr || e.message || 'Preview build gagal.').toString().slice(0, 12000) });
  }
});

app.use('/preview/:id', (req, res, next) => {
  try {
    const root = projectDir(req.params.id);
    const buildDir = path.join(root, 'build', 'web');
    const requested = path.resolve(buildDir, '.' + req.path);
    if (requested !== buildDir && !inside(buildDir, requested)) return res.sendStatus(403);
    express.static(buildDir, { index: 'index.html' })(req, res, next);
  } catch { res.sendStatus(404); }
});

app.get('/health', (_, res) => res.json({ ok: true }));
app.listen(PORT, () => console.log(`Dart Viewer running on ${PORT}`));
