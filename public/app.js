const input = document.getElementById("fileInput");
const dropzone = document.getElementById("dropzone");
const reviewBtn = document.getElementById("reviewBtn");
const selectedWrap = document.getElementById("selectedWrap");
const fileList = document.getElementById("fileList");
const errorBox = document.getElementById("errorBox");
const progressWrap = document.getElementById("progressWrap");
const resultsSection = document.getElementById("results");
let selectedFiles = [];
let report = null;
let activeFile = 0;
let activeFilter = "all";

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}
function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = false;
}
function clearError() { errorBox.hidden = true; }

function setFiles(files) {
  clearError();
  const incoming = Array.from(files);
  const invalid = incoming.filter(f => !f.name.toLowerCase().endsWith(".dart"));
  if (invalid.length) {
    showError("Ada file yang bukan .dart. Hanya file Dart yang ditambahkan.");
  }
  const valid = incoming.filter(f => f.name.toLowerCase().endsWith(".dart"));
  const merged = [...selectedFiles, ...valid];
  const unique = new Map();
  merged.forEach(f => unique.set(`${f.name}-${f.size}-${f.lastModified}`, f));
  selectedFiles = Array.from(unique.values()).slice(0, 30);
  if (merged.length > 30) showError("Maksimal 30 file. Hanya 30 file pertama yang dipilih.");
  renderSelected();
}
function renderSelected() {
  selectedWrap.hidden = selectedFiles.length === 0;
  reviewBtn.disabled = selectedFiles.length === 0;
  document.getElementById("selectedCount").textContent = `${selectedFiles.length} file dipilih`;
  fileList.innerHTML = "";
  selectedFiles.forEach(file => {
    const chip = document.createElement("span");
    chip.className = "file-chip";
    chip.textContent = `${file.name} · ${formatBytes(file.size)}`;
    fileList.appendChild(chip);
  });
}
input.addEventListener("change", e => {
  setFiles(e.target.files);
  input.value = "";
});
document.getElementById("clearFiles").addEventListener("click", () => {
  selectedFiles = [];
  renderSelected();
  clearError();
});
["dragenter", "dragover"].forEach(name => dropzone.addEventListener(name, e => {
  e.preventDefault(); dropzone.classList.add("dragover");
}));
["dragleave", "drop"].forEach(name => dropzone.addEventListener(name, e => {
  e.preventDefault(); dropzone.classList.remove("dragover");
}));
dropzone.addEventListener("drop", e => setFiles(e.dataTransfer.files));

reviewBtn.addEventListener("click", async () => {
  if (!selectedFiles.length) return;
  clearError();
  progressWrap.hidden = false;
  reviewBtn.disabled = true;
  const form = new FormData();
  selectedFiles.forEach(file => form.append("files", file, file.name));
  try {
    const response = await fetch("/api/review", { method: "POST", body: form });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Review gagal.");
    report = data;
    activeFile = 0;
    activeFilter = "all";
    renderReport();
    resultsSection.hidden = false;
    resultsSection.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (err) {
    showError(err.message || "Tidak dapat menghubungi server.");
  } finally {
    progressWrap.hidden = true;
    reviewBtn.disabled = selectedFiles.length === 0;
  }
});

function renderReport() {
  document.getElementById("averageScore").innerHTML = `${report.averageScore}<small>/100</small>`;
  document.getElementById("scoreBar").style.width = `${report.averageScore}%`;
  const allIssues = report.results.flatMap(x => x.issues);
  const errors = allIssues.filter(x => x.severity === "error").length;
  const warnings = allIssues.filter(x => x.severity === "warning").length;
  const infos = allIssues.filter(x => x.severity === "info").length;
  document.getElementById("errorTotal").textContent = errors;
  document.getElementById("warningTotal").textContent = warnings;
  document.getElementById("infoTotal").textContent = infos;
  document.getElementById("scoreSummary").textContent = report.results.length === 1
    ? report.results[0].summary : `${report.totalFiles} file selesai dianalisis.`;
  document.getElementById("fileTotal").textContent = `${report.totalFiles} files`;
  renderFileList();
  renderIssues();
  const limitations = report.results[0]?.limitations || [];
  document.getElementById("limitationsList").innerHTML = "";
  limitations.forEach(text => {
    const li = document.createElement("li"); li.textContent = text;
    document.getElementById("limitationsList").appendChild(li);
  });
}
function renderFileList() {
  const host = document.getElementById("resultFiles");
  host.innerHTML = "";
  report.results.forEach((file, index) => {
    const item = document.createElement("div");
    item.className = `result-file ${index === activeFile ? "selected" : ""}`;
    item.innerHTML = `<span class="file-score">${file.score}</span><strong></strong><small>${file.lines} lines · ${file.issues.length} findings</small>`;
    item.querySelector("strong").textContent = file.fileName;
    item.addEventListener("click", () => { activeFile = index; renderFileList(); renderIssues(); });
    host.appendChild(item);
  });
}
function renderIssues() {
  const file = report.results[activeFile];
  const issues = file.issues.filter(x => activeFilter === "all" || x.severity === activeFilter);
  document.getElementById("issueTotal").textContent = `${issues.length} issues`;
  const host = document.getElementById("issueList");
  host.innerHTML = "";
  if (!issues.length) {
    host.innerHTML = '<div class="empty-state">Tidak ada temuan pada filter ini.</div>';
    return;
  }
  issues.forEach(issue => {
    const card = document.createElement("article");
    card.className = "issue";
    const top = document.createElement("div"); top.className = "issue-top";
    const severity = document.createElement("span");
    severity.className = `severity ${issue.severity}`;
    severity.textContent = issue.severity;
    const category = document.createElement("span"); category.className = "issue-category"; category.textContent = issue.category;
    const line = document.createElement("span"); line.className = "issue-line"; line.textContent = `Line ${issue.line}`;
    top.append(severity, category, line);
    const title = document.createElement("h4"); title.textContent = issue.title;
    const detail = document.createElement("p"); detail.textContent = issue.detail;
    const suggestion = document.createElement("p"); suggestion.innerHTML = "<b>Suggestion:</b> ";
    suggestion.append(document.createTextNode(issue.suggestion));
    card.append(top, title, detail, suggestion);
    host.appendChild(card);
  });
}
document.querySelectorAll(".filter").forEach(btn => btn.addEventListener("click", () => {
  document.querySelectorAll(".filter").forEach(x => x.classList.remove("active"));
  btn.classList.add("active");
  activeFilter = btn.dataset.filter;
  renderIssues();
}));

document.getElementById("exportBtn").addEventListener("click", () => {
  if (!report) return;
  const lines = [
    "DART UI REVIEWER REPORT",
    `Generated: ${report.reviewedAt}`,
    `Files: ${report.totalFiles}`,
    `Average score: ${report.averageScore}/100`, ""
  ];
  report.results.forEach(file => {
    lines.push(`FILE: ${file.fileName}`, `Score: ${file.score}/100`, `Lines: ${file.lines}`, "Findings:");
    if (!file.issues.length) lines.push("  No findings.");
    file.issues.forEach(issue => {
      lines.push(`  [${issue.severity.toUpperCase()}] Line ${issue.line} - ${issue.title}`,
        `    ${issue.detail}`, `    Suggestion: ${issue.suggestion}`);
    });
    lines.push("");
  });
  lines.push("LIMITATIONS:");
  (report.results[0]?.limitations || []).forEach(x => lines.push(`- ${x}`));
  const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = "dart-ui-review-report.txt"; a.click();
  URL.revokeObjectURL(url);
});
