// GitHub Manager Telegram Bot
// Node.js 18+ | Konfigurasi cukup di file ini.
// JANGAN bagikan bot.js atau unggah ke repository publik karena berisi token rahasia.

const TelegramBot = require("node-telegram-bot-api");
const axios = require("axios");
const AdmZip = require("adm-zip");
const path = require("path");
const posix = require("path").posix;

// ===== ISI KONFIGURASI INI =====
const TELEGRAM_BOT_TOKEN = "9042409556:AAHldpYw_IVNY8vsgkw6ZfpegMBZOx2XzR4";
const OWNER_TELEGRAM_ID = "7135517481";
const OWNER_GITHUB_PAT = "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";
const OWNER_GITHUB_REPO = "https://github.com/aryadevoloper/halo";
const GITHUB_BRANCH = "main";
const GITHUB_BASE_PATH = ""; // Opsional: folder tujuan awal di repository
const MAX_UPLOAD_MB = "20";
// ===============================

if ([TELEGRAM_BOT_TOKEN, OWNER_TELEGRAM_ID, OWNER_GITHUB_PAT, OWNER_GITHUB_REPO].some(v => !v || v.startsWith("ISI_"))) {
  console.error("Buka bot.js lalu isi TELEGRAM_BOT_TOKEN, OWNER_TELEGRAM_ID, OWNER_GITHUB_PAT, dan OWNER_GITHUB_REPO.");
  process.exit(1);
}

const MAX_UPLOAD_BYTES = Number(MAX_UPLOAD_MB) * 1024 * 1024;
const MAX_GITHUB_BYTES = 100 * 1024 * 1024;
const bot = new TelegramBot(TELEGRAM_BOT_TOKEN, { polling: true });

// User configurations and conversation states are memory-only.
// They are cleared when the bot restarts.
const userRepos = new Map(); // telegram user id -> { pat, owner, repo, branch }
const states = new Map();   // telegram user id -> { mode, ... }

const ownerRepo = parseRepo(OWNER_GITHUB_REPO);
const ownerConfig = {
  pat: OWNER_GITHUB_PAT,
  owner: ownerRepo.owner,
  repo: ownerRepo.repo,
  branch: GITHUB_BRANCH,
};

function parseRepo(input) {
  let value = String(input || "").trim();
  value = value.replace(/^https?:\/\/github\.com\//i, "").replace(/\/+$/, "");
  value = value.replace(/\.git$/i, "");
  const parts = value.split("/");
  if (parts.length !== 2 || !parts[0] || !parts[1] ||
      !/^[A-Za-z0-9_.-]+$/.test(parts[0]) ||
      !/^[A-Za-z0-9_.-]+$/.test(parts[1])) {
    throw new Error("Format repository tidak valid. Gunakan https://github.com/username/repository");
  }
  return { owner: parts[0], repo: parts[1] };
}

function isOwner(userId) {
  return String(userId) === String(OWNER_TELEGRAM_ID);
}

function getConfig(userId) {
  if (isOwner(userId)) return ownerConfig;
  return userRepos.get(String(userId)) || null;
}

function mainKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: "⬆️ Upload", callback_data: "menu_upload" },
        { text: "📂 Lihat File", callback_data: "menu_list" },
      ],
      [
        { text: "🗑️ Hapus File", callback_data: "menu_delete_file" },
        { text: "🗑️ Hapus Folder", callback_data: "menu_delete_folder" },
      ],
      [{ text: "🔗 Atur GitHub", callback_data: "menu_connect" }],
    ],
  };
}

function githubHeaders(config) {
  return {
    Authorization: `Bearer ${config.pat}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

function repoApi(config, endpoint = "") {
  return `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}${endpoint}`;
}

function safePath(input) {
  const value = String(input || "").replace(/\\/g, "/").replace(/^\/+/, "");
  if (!value || value.split("/").some(p => !p || p === "." || p === "..") || value.includes("\0")) {
    throw new Error("Path tidak valid.");
  }
  return value;
}

function targetUploadPath(relativePath) {
  const clean = safePath(relativePath);
  const prefix = String(GITHUB_BASE_PATH || "").replace(/^\/+|\/+$/g, "");
  return prefix ? posix.join(prefix, clean) : clean;
}

async function githubRequest(config, method, endpoint, data, params) {
  return axios({
    method,
    url: repoApi(config, endpoint),
    headers: githubHeaders(config),
    data,
    params,
    timeout: 60000,
    maxBodyLength: MAX_GITHUB_BYTES * 2,
    maxContentLength: MAX_GITHUB_BYTES * 2,
  });
}

async function uploadBuffer(config, filePath, buffer) {
  if (buffer.length > MAX_GITHUB_BYTES) {
    throw new Error(`${filePath} melebihi batas Contents API 100 MB.`);
  }
  const encoded = filePath.split("/").map(encodeURIComponent).join("/");
  let sha;
  try {
    const current = await githubRequest(
      config, "GET", `/contents/${encoded}`, null, { ref: config.branch }
    );
    sha = current.data.sha;
  } catch (err) {
    if (err.response?.status !== 404) throw err;
  }

  const payload = {
    message: `Upload ${filePath} via Telegram GitHub Manager`,
    content: buffer.toString("base64"),
    branch: config.branch,
  };
  if (sha) payload.sha = sha;

  const result = await githubRequest(config, "PUT", `/contents/${encoded}`, payload);
  return result.data.content?.html_url || "";
}

async function getTree(config) {
  const branchResponse = await githubRequest(
    config, "GET", `/branches/${encodeURIComponent(config.branch)}`
  );
  const treeSha = branchResponse.data.commit.commit.tree.sha;
  const treeResponse = await githubRequest(
    config, "GET", `/git/trees/${treeSha}`, null, { recursive: "1" }
  );
  if (treeResponse.data.truncated) {
    throw new Error("Repository terlalu besar untuk ditampilkan sekaligus (GitHub tree truncated).");
  }
  return treeResponse.data.tree.filter(item => item.type === "blob" || item.type === "tree");
}

async function deleteFile(config, filePath) {
  const encoded = safePath(filePath).split("/").map(encodeURIComponent).join("/");
  const current = await githubRequest(
    config, "GET", `/contents/${encoded}`, null, { ref: config.branch }
  );
  await githubRequest(config, "DELETE", `/contents/${encoded}`, {
    message: `Delete file ${filePath} via Telegram GitHub Manager`,
    sha: current.data.sha,
    branch: config.branch,
  });
}

async function deleteFolder(config, folderPath) {
  const folder = safePath(folderPath).replace(/\/+$/, "");
  const tree = await getTree(config);
  const files = tree
    .filter(item => item.type === "blob" && item.path.startsWith(folder + "/"))
    .sort((a, b) => b.path.split("/").length - a.path.split("/").length);

  if (!files.length) throw new Error("Folder tidak ditemukan atau tidak berisi file.");

  // GitHub stores files, not empty folders. Delete each file under this folder.
  let deleted = 0;
  for (const item of files) {
    await deleteFile(config, item.path);
    deleted++;
  }
  return deleted;
}

function makeZipEntries(buffer) {
  const zip = new AdmZip(buffer);
  const entries = [];
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;
    const name = entry.entryName.replace(/\\/g, "/");
    const clean = safePath(name);
    const data = entry.getData();
    if (data.length > MAX_GITHUB_BYTES) throw new Error(`${clean} melebihi batas 100 MB.`);
    entries.push({ path: clean, data });
  }
  return entries;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

async function showHome(chatId, userId) {
  const config = getConfig(userId);
  const mode = isOwner(userId) ? "OWNER • GitHub server" : (config ? "USER • GitHub tertaut" : "USER • Belum tertaut");
  const repoName = config ? `${config.owner}/${config.repo}` : "Belum ada";
  return bot.sendMessage(
    chatId,
    `👋 <b>Selamat datang di GitHub Manager!</b>\n\n` +
    `Upload dan kelola file repository GitHub langsung melalui Telegram.\n\n` +
    `👤 Mode: <b>${escapeHtml(mode)}</b>\n` +
    `📦 Repository: <code>${escapeHtml(repoName)}</code>\n\n` +
    `Pilih menu di bawah untuk melanjutkan.`,
    { parse_mode: "HTML", reply_markup: mainKeyboard() }
  );
}

bot.onText(/^\/start$/, async msg => {
  states.delete(String(msg.from.id));
  await showHome(msg.chat.id, msg.from.id);
});

bot.onText(/^\/menu$/, async msg => {
  states.delete(String(msg.from.id));
  await showHome(msg.chat.id, msg.from.id);
});

bot.onText(/^\/batal$/, async msg => {
  states.delete(String(msg.from.id));
  await bot.sendMessage(msg.chat.id, "❎ Proses dibatalkan.", { reply_markup: mainKeyboard() });
});

bot.onText(/^\/hapusfile(?:\s+(.+))?$/i, async (msg, match) => {
  const userId = String(msg.from.id);
  const config = getConfig(userId);
  if (!config) return bot.sendMessage(msg.chat.id, "Hubungkan GitHub dulu melalui menu Atur GitHub.");
  const filePath = match?.[1]?.trim();
  if (!filePath) {
    states.set(userId, { mode: "delete_file" });
    return bot.sendMessage(msg.chat.id, "Kirim path file yang ingin dihapus.\nContoh: <code>Arya/ini.js</code>", { parse_mode: "HTML" });
  }
  try {
    await deleteFile(config, filePath);
    await bot.sendMessage(msg.chat.id, `✅ File <code>${escapeHtml(filePath)}</code> berhasil dihapus.`, { parse_mode: "HTML", reply_markup: mainKeyboard() });
  } catch (err) {
    await bot.sendMessage(msg.chat.id, `❌ Gagal menghapus: ${escapeHtml(err.response?.data?.message || err.message)}`, { parse_mode: "HTML" });
  }
});

bot.onText(/^\/hapusfolder(?:\s+(.+))?$/i, async (msg, match) => {
  const userId = String(msg.from.id);
  const config = getConfig(userId);
  if (!config) return bot.sendMessage(msg.chat.id, "Hubungkan GitHub dulu melalui menu Atur GitHub.");
  const folderPath = match?.[1]?.trim();
  if (!folderPath) {
    states.set(userId, { mode: "delete_folder" });
    return bot.sendMessage(msg.chat.id, "Kirim path folder yang ingin dihapus.\nContoh: <code>Arya</code> atau <code>Arya/Assets</code>", { parse_mode: "HTML" });
  }
  try {
    const count = await deleteFolder(config, folderPath);
    await bot.sendMessage(msg.chat.id, `✅ Folder <code>${escapeHtml(folderPath)}</code> berhasil dibersihkan. ${count} file dihapus.`, { parse_mode: "HTML", reply_markup: mainKeyboard() });
  } catch (err) {
    await bot.sendMessage(msg.chat.id, `❌ Gagal menghapus folder: ${escapeHtml(err.response?.data?.message || err.message)}`, { parse_mode: "HTML" });
  }
});

bot.on("callback_query", async query => {
  const userId = String(query.from.id);
  const chatId = query.message.chat.id;
  const action = query.data;
  await bot.answerCallbackQuery(query.id).catch(() => {});

  if (action === "menu_connect") {
    if (isOwner(userId)) {
      return bot.sendMessage(chatId, "👑 Kamu Owner. GitHub server sudah tertaut otomatis dan tidak perlu memasukkan PAT lagi.", { reply_markup: mainKeyboard() });
    }
    states.set(userId, { mode: "connect" });
    return bot.sendMessage(
      chatId,
      "🔗 <b>Tautkan GitHub</b>\n\nKirim dalam satu pesan dengan format:\n<code>PAT | https://github.com/USERNAME/REPOSITORY</code>\n\nContoh:\n<code>ghp_xxxxxxxxx | https://github.com/seello/database</code>\n\nPAT akan disimpan sementara di memori bot dan tidak ditampilkan kembali. Kirim di chat pribadi bot.",
      { parse_mode: "HTML" }
    );
  }

  if (action === "menu_upload") {
    const config = getConfig(userId);
    if (!config) {
      states.set(userId, { mode: "connect" });
      return bot.sendMessage(chatId, "Hubungkan GitHub terlebih dahulu.\nKirim:\n<code>PAT | https://github.com/USERNAME/REPOSITORY</code>", { parse_mode: "HTML" });
    }
    states.set(userId, { mode: "upload" });
    return bot.sendMessage(
      chatId,
      "⬆️ <b>Mode Upload aktif</b>\n\nKirim satu atau beberapa file, foto, video, dokumen, atau file ZIP.\nSetiap file yang kamu kirim akan langsung diproses.\n\nKetik /selesai untuk kembali ke menu atau /batal untuk membatalkan mode.",
      { parse_mode: "HTML" }
    );
  }

  if (action === "menu_list") {
    const config = getConfig(userId);
    if (!config) {
      states.set(userId, { mode: "connect" });
      return bot.sendMessage(chatId, "Hubungkan GitHub terlebih dahulu.\nKirim:\n<code>PAT | https://github.com/USERNAME/REPOSITORY</code>", { parse_mode: "HTML" });
    }
    try {
      await bot.sendMessage(chatId, "⏳ Mengambil daftar repository...");
      const tree = await getTree(config);
      const folders = [...new Set(tree.filter(x => x.type === "tree").map(x => x.path))].sort();
      const files = tree.filter(x => x.type === "blob").map(x => x.path).sort();
      let output = `📂 <b>${escapeHtml(config.owner)}/${escapeHtml(config.repo)}</b>\n\n`;
      output += "<b>FOLDER</b>\n" + (folders.length ? folders.map(p => `📁 <code>${escapeHtml(p)}/</code>`).join("\n") : "—") + "\n\n";
      output += "<b>FILE</b>\n" + (files.length ? files.map(p => `📄 <code>${escapeHtml(p)}</code>`).join("\n") : "—");
      const chunks = output.match(/[\s\S]{1,3800}/g) || [output];
      for (const chunk of chunks) await bot.sendMessage(chatId, chunk, { parse_mode: "HTML" });
      await bot.sendMessage(chatId, "Perintah hapus:\n<code>/hapusfile Arya/ini.js</code>\n<code>/hapusfolder Arya</code>", { parse_mode: "HTML", reply_markup: mainKeyboard() });
    } catch (err) {
      await bot.sendMessage(chatId, `❌ Gagal membaca repository: ${escapeHtml(err.response?.data?.message || err.message)}`, { parse_mode: "HTML" });
    }
    return;
  }

  if (action === "menu_delete_file" || action === "menu_delete_folder") {
    const config = getConfig(userId);
    if (!config) {
      states.set(userId, { mode: "connect" });
      return bot.sendMessage(chatId, "Hubungkan GitHub terlebih dahulu.\nKirim:\n<code>PAT | https://github.com/USERNAME/REPOSITORY</code>", { parse_mode: "HTML" });
    }
    const mode = action === "menu_delete_file" ? "delete_file" : "delete_folder";
    states.set(userId, { mode });
    return bot.sendMessage(
      chatId,
      mode === "delete_file"
        ? "🗑️ Kirim path file yang ingin dihapus.\nContoh: <code>Arya/ini.js</code>\n\nAtau gunakan /hapusfile Arya/ini.js"
        : "🗑️ Kirim path folder yang ingin dihapus.\nContoh: <code>Arya</code> atau <code>Arya/Assets</code>\n\nAtau gunakan /hapusfolder Arya",
      { parse_mode: "HTML" }
    );
  }
});

bot.onText(/^\/selesai$/, async msg => {
  states.delete(String(msg.from.id));
  await bot.sendMessage(msg.chat.id, "✅ Selesai. Pilih menu berikutnya.", { reply_markup: mainKeyboard() });
});

async function handleConnection(msg, state) {
  const userId = String(msg.from.id);
  const raw = (msg.text || "").trim();
  const parts = raw.split("|");
  if (parts.length < 2) {
    return bot.sendMessage(msg.chat.id, "Format belum benar. Kirim:\n<code>PAT | https://github.com/USERNAME/REPOSITORY</code>", { parse_mode: "HTML" });
  }
  const pat = parts.shift().trim();
  const repoInput = parts.join("|").trim();
  if (!pat || !/^github_pat_|^gh[pousr]_/i.test(pat)) {
    return bot.sendMessage(msg.chat.id, "❌ Format PAT tampak tidak valid. Periksa token GitHub lalu kirim ulang.");
  }
  try {
    const repo = parseRepo(repoInput);
    const config = { pat, ...repo, branch: GITHUB_BRANCH };
    // Verify credentials and repository access without exposing the token.
    await githubRequest(config, "GET", "");
    userRepos.set(userId, config);
    states.delete(userId);
    try { await bot.deleteMessage(msg.chat.id, msg.message_id); } catch (_) {}
    return bot.sendMessage(
      msg.chat.id,
      `✅ GitHub berhasil ditautkan!\n📦 Repository: <code>${escapeHtml(repo.owner)}/${escapeHtml(repo.repo)}</code>\n\nSekarang kamu bisa upload, melihat file, dan menghapus file/folder.`,
      { parse_mode: "HTML", reply_markup: mainKeyboard() }
    );
  } catch (err) {
    return bot.sendMessage(
      msg.chat.id,
      `❌ Gagal menautkan GitHub: ${escapeHtml(err.response?.data?.message || err.message)}\n\nPastikan PAT punya izin Contents: Read and write dan repository benar.`,
      { parse_mode: "HTML" }
    );
  }
}

async function handleIncomingFile(msg, state) {
  const userId = String(msg.from.id);
  const config = getConfig(userId);
  if (!config) return bot.sendMessage(msg.chat.id, "GitHub belum tertaut. Tekan Atur GitHub dulu.");

  let fileId, filename, isPhoto = false;
  if (msg.document) {
    fileId = msg.document.file_id;
    filename = path.basename(msg.document.file_name || "file.bin");
  } else if (msg.photo?.length) {
    const photo = msg.photo[msg.photo.length - 1];
    fileId = photo.file_id;
    filename = `photo_${Date.now()}.jpg`;
    isPhoto = true;
  } else if (msg.video) {
    fileId = msg.video.file_id;
    filename = path.basename(msg.video.file_name || `video_${Date.now()}.mp4`);
  } else if (msg.audio) {
    fileId = msg.audio.file_id;
    filename = path.basename(msg.audio.file_name || `audio_${Date.now()}.mp3`);
  } else if (msg.animation) {
    fileId = msg.animation.file_id;
    filename = path.basename(msg.animation.file_name || `animation_${Date.now()}.mp4`);
  } else if (msg.voice) {
    fileId = msg.voice.file_id;
    filename = `voice_${Date.now()}.ogg`;
  } else {
    return bot.sendMessage(msg.chat.id, "Kirim file, foto, video, audio, atau ZIP saat mode Upload aktif.");
  }

  const status = await bot.sendMessage(msg.chat.id, `⏳ Mengunduh ${escapeHtml(filename)}...`, { parse_mode: "HTML" });
  try {
    const link = await bot.getFileLink(fileId);
    const response = await axios.get(link, {
      responseType: "arraybuffer",
      timeout: 60000,
      maxContentLength: MAX_UPLOAD_BYTES,
    });
    const buffer = Buffer.from(response.data);
    if (buffer.length > MAX_UPLOAD_BYTES) throw new Error(`File melewati batas ${MAX_UPLOAD_MB} MB.`);

    let entries;
    if (!isPhoto && filename.toLowerCase().endsWith(".zip")) {
      entries = makeZipEntries(buffer);
      if (!entries.length) throw new Error("ZIP kosong.");
    } else {
      entries = [{ path: filename, data: buffer }];
    }

    await bot.editMessageText(`⏳ Mengupload ${entries.length} file ke GitHub...`, {
      chat_id: msg.chat.id, message_id: status.message_id
    });

    const done = [];
    for (const entry of entries) {
      const destination = targetUploadPath(entry.path);
      const url = await uploadBuffer(config, destination, entry.data);
      done.push({ path: destination, url });
    }

    const lines = done.slice(0, 12).map(x => `• ${escapeHtml(x.path)}`).join("\n");
    const more = done.length > 12 ? `\n• dan ${done.length - 12} file lainnya` : "";
    const firstUrl = done.find(x => x.url)?.url;
    await bot.editMessageText(
      `✅ <b>Upload berhasil!</b>\n\nJumlah: <b>${done.length} file</b>\n${lines}${more}` +
      (firstUrl ? `\n\n<a href="${escapeHtml(firstUrl)}">Buka file di GitHub</a>` : ""),
      { chat_id: msg.chat.id, message_id: status.message_id, parse_mode: "HTML", disable_web_page_preview: true }
    );
  } catch (err) {
    const detail = err.response?.data?.message || err.message || "Unknown error";
    await bot.editMessageText(`❌ Upload gagal: ${escapeHtml(detail)}`, {
      chat_id: msg.chat.id, message_id: status.message_id, parse_mode: "HTML"
    });
  }
}

bot.on("message", async msg => {
  if (!msg.from || msg.from.is_bot || msg.text?.startsWith("/")) return;
  const userId = String(msg.from.id);
  const state = states.get(userId);
  if (!state) return;

  if (state.mode === "connect") return handleConnection(msg, state);

  if (state.mode === "upload") {
    return handleIncomingFile(msg, state);
  }

  if (state.mode === "delete_file") {
    try {
      const config = getConfig(userId);
      const filePath = safePath(msg.text);
      await deleteFile(config, filePath);
      states.delete(userId);
      return bot.sendMessage(msg.chat.id, `✅ File <code>${escapeHtml(filePath)}</code> berhasil dihapus.`, { parse_mode: "HTML", reply_markup: mainKeyboard() });
    } catch (err) {
      return bot.sendMessage(msg.chat.id, `❌ ${escapeHtml(err.response?.data?.message || err.message)}`, { parse_mode: "HTML" });
    }
  }

  if (state.mode === "delete_folder") {
    try {
      const config = getConfig(userId);
      const folderPath = safePath(msg.text);
      const count = await deleteFolder(config, folderPath);
      states.delete(userId);
      return bot.sendMessage(msg.chat.id, `✅ Folder <code>${escapeHtml(folderPath)}</code> dibersihkan. ${count} file dihapus.`, { parse_mode: "HTML", reply_markup: mainKeyboard() });
    } catch (err) {
      return bot.sendMessage(msg.chat.id, `❌ ${escapeHtml(err.response?.data?.message || err.message)}`, { parse_mode: "HTML" });
    }
  }
});

bot.on("polling_error", err => console.error("Telegram polling error:", err.message));
console.log("GitHub Manager bot is running.");
