'use strict';
// Eternal Clash API - tanpa dependency, cukup Node 18+.
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8080;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
fs.mkdirSync(DATA_DIR, { recursive: true });

let db = { secret: null, players: {}, users: {} };
try { db = Object.assign(db, JSON.parse(fs.readFileSync(DB_FILE, 'utf8'))); } catch (_) {}
const SECRET = process.env.JWT_SECRET || db.secret || (db.secret = crypto.randomBytes(32).toString('hex'));

function save() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, DB_FILE);
}
save();

// ---- token (HS256 JWT) ----
const b64 = (s) => Buffer.from(s).toString('base64url');
const hmac = (s) => crypto.createHmac('sha256', SECRET).update(s).digest();
function sign(payload) {
  const h = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const p = b64(JSON.stringify(payload));
  return `${h}.${p}.${hmac(h + '.' + p).toString('base64url')}`;
}
function verify(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const exp = hmac(parts[0] + '.' + parts[1]);
  const got = Buffer.from(parts[2], 'base64url');
  if (got.length !== exp.length || !crypto.timingSafeEqual(got, exp)) return null;
  try {
    const p = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
    return p.exp > Date.now() / 1000 ? p : null;
  } catch (_) { return null; }
}
const issue = (id) => sign({ sub: id, exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30 });

// ---- password ----
function hashPw(pw) {
  const salt = crypto.randomBytes(16);
  return salt.toString('hex') + ':' + crypto.scryptSync(pw, salt, 64).toString('hex');
}
function checkPw(pw, stored) {
  const [s, h] = String(stored).split(':');
  if (!s || !h) return false;
  const a = crypto.scryptSync(pw, Buffer.from(s, 'hex'), 64);
  const b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---- helpers ----
class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}
const pub = (p) => ({ id: p.id, name: p.name, gender: p.gender, country: p.country, username: p.username || null, createdAt: p.createdAt });
const hits = new Map();
function limit(ip, max = 30) {
  const now = Date.now();
  const r = hits.get(ip);
  if (!r || now - r.t > 60000) { hits.set(ip, { n: 1, t: now }); return; }
  if (++r.n > max) throw new HttpError(429, 'Terlalu banyak percobaan. Coba lagi sebentar.', 'rate_limited');
}
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (now - v.t > 60000) hits.delete(k); }, 60000).unref();

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 10 * 1024) { reject(new HttpError(413, 'Data terlalu besar.', 'too_large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString())); }
      catch (_) { reject(new HttpError(400, 'Format data salah.', 'bad_json')); }
    });
    req.on('error', reject);
  });
}
function authed(req) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  const p = m && verify(m[1]);
  const player = p && db.players[p.sub];
  if (!player) throw new HttpError(401, 'Sesi berakhir. Silakan masuk lagi.', 'unauthorized');
  return player;
}
function validName(n) {
  n = String(n || '').trim().replace(/\s+/g, ' ');
  if (!/^[\p{L}\p{N}_ ]{3,16}$/u.test(n)) throw new HttpError(400, 'Nama 3-16 karakter (huruf, angka, spasi, _).', 'bad_name');
  return n;
}
function validCreds(b) {
  const username = String(b.username || '').trim().toLowerCase();
  const password = String(b.password || '');
  if (!/^[a-z0-9_]{4,20}$/.test(username)) throw new HttpError(400, 'Username 4-20 karakter (huruf kecil, angka, _).', 'bad_username');
  if (password.length < 6 || password.length > 64) throw new HttpError(400, 'Password 6-64 karakter.', 'bad_password');
  return { username, password };
}

// ---- routes ----
const routes = {
  'GET /health': async () => ({ ok: true }),

  'POST /api/auth/guest': async (req, body) => {
    const name = validName(body.name);
    if (!['male', 'female'].includes(body.gender)) throw new HttpError(400, 'Pilih gender.', 'bad_gender');
    const country = String(body.country || '').toUpperCase();
    if (!/^[A-Z]{2}$/.test(country)) throw new HttpError(400, 'Pilih bendera negara.', 'bad_country');
    const id = 'p_' + crypto.randomBytes(8).toString('hex');
    const player = { id, name, gender: body.gender, country, username: null, pw: null, createdAt: Date.now() };
    db.players[id] = player; save();
    return { token: issue(id), player: pub(player) };
  },

  // Amankan akun tamu dengan username + password
  'POST /api/auth/register': async (req, body) => {
    const player = authed(req);
    if (player.username) throw new HttpError(409, 'Akun ini sudah punya username.', 'already_bound');
    const { username, password } = validCreds(body);
    if (db.users[username]) throw new HttpError(409, 'Username sudah dipakai.', 'username_taken');
    player.username = username; player.pw = hashPw(password);
    db.users[username] = player.id; save();
    return { player: pub(player) };
  },

  'POST /api/auth/login': async (req, body) => {
    const { username, password } = validCreds({ username: body.username, password: body.password || 'x'.repeat(6) });
    const player = db.players[db.users[username]];
    if (!player || !checkPw(String(body.password || ''), player.pw)) throw new HttpError(401, 'Username atau password salah.', 'bad_login');
    return { token: issue(player.id), player: pub(player) };
  },

  'GET /api/me': async (req) => ({ player: pub(authed(req)) }),
};

const server = http.createServer(async (req, res) => {
  const send = (status, obj) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(obj));
  };
  try {
    const url = new URL(req.url, 'http://x');
    const handler = routes[`${req.method} ${url.pathname}`];
    if (!handler) throw new HttpError(404, 'Tidak ditemukan.', 'not_found');
    if (url.pathname.startsWith('/api/auth/')) limit(req.headers['x-forwarded-for'] || req.socket.remoteAddress);
    const body = req.method === 'POST' ? await readBody(req) : {};
    send(200, await handler(req, body));
  } catch (e) {
    if (e instanceof HttpError) return send(e.status, { error: e.message, code: e.code });
    console.error(e);
    send(500, { error: 'Kesalahan server.', code: 'server_error' });
  }
});
server.listen(PORT, () => console.log(`Eternal Clash API di port ${PORT}`));
