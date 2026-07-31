const REQUIRED_COLUMNS = ["姓名", "邮箱", "线索介绍"];
const SAMPLE_CSV = [
  ["姓名", "邮箱", "线索介绍", "线索标签", "身份画像"],
  ["小明", "shili@example.com", "北京大学电子系学生，做过 AI 硬件项目，希望了解潜空间。", "年轻;有技术", "学生"],
  ["李想", "lixiang@example.com", "清华大学计算机硕士，做过开发者工具和开源项目。", "年轻;有技术", "学生"],
  ["王岚", "wanglan@example.com", "连续创业者，上一家公司做企业 SaaS，有融资经验。", "有技术", "创始人"],
  ["陈晨", "chenchen@example.com", "大厂算法工程师，关注 AI Agent 产品方向。", "年轻;有技术", "在职员工"],
  ["赵一", "zhaoyi@example.com", "投资机构朋友推荐，正在看机器人和具身智能项目。", "投资人", "投资人"]
];

let contacts = [];
let results = [];
let running = false;
let currentFileKey = "";
let savedProgress = null;

const els = {
  csvFile: document.getElementById("csvFile"),
  fileSummary: document.getElementById("fileSummary"),
  dryRun: document.getElementById("dryRun"),
  delayMs: document.getElementById("delayMs"),
  startBtn: document.getElementById("startBtn"),
  stopBtn: document.getElementById("stopBtn"),
  sampleBtn: document.getElementById("sampleBtn"),
  resultsBtn: document.getElementById("resultsBtn"),
  resetProgressBtn: document.getElementById("resetProgressBtn"),
  progressText: document.getElementById("progressText"),
  barFill: document.getElementById("barFill"),
  pageState: document.getElementById("pageState"),
  log: document.getElementById("log")
};

init();

async function init() {
  els.csvFile.addEventListener("change", handleFile);
  els.startBtn.addEventListener("click", startImport);
  els.stopBtn.addEventListener("click", stopImport);
  els.sampleBtn.addEventListener("click", downloadSample);
  els.resultsBtn.addEventListener("click", downloadResults);
  els.resetProgressBtn.addEventListener("click", resetProgress);
  await checkPage();
}

async function checkPage() {
  try {
    const tab = await getActiveTab();
    const ok = tab?.url?.startsWith("https://apply.miracleplus.com/admin/contacts");
    els.pageState.textContent = ok ? "页面可用" : "打开列表页";
    els.pageState.className = `status ${ok ? "ok" : "warn"}`;
    els.startBtn.disabled = !ok || contacts.length === 0;
    return ok;
  } catch (error) {
    els.pageState.textContent = "页面未知";
    els.pageState.className = "status warn";
    els.fileSummary.textContent = `页面检测失败：${error.message}`;
    els.startBtn.disabled = true;
    return false;
  }
}

async function handleFile(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  currentFileKey = "";
  savedProgress = null;
  els.resetProgressBtn.disabled = true;

  try {
    const { text, encoding } = await readFileText(file);
    contacts = parseCsv(text);
    const missing = REQUIRED_COLUMNS.filter((column) => !contacts.columns.includes(column));

    if (missing.length > 0) {
      els.fileSummary.textContent = `缺少列：${missing.join("、")}。识别到的表头：${contacts.columns.join("、") || "无"}`;
      contacts = [];
    } else {
      currentFileKey = createFileKey(file, contacts);
      savedProgress = await loadSavedProgress(currentFileKey);
      const done = clampProgress(savedProgress?.nextIndex || 0, contacts.length);
      const suffix = done > 0
        ? `，已完成 ${done}/${contacts.length} 条，将从第 ${done + 1} 条继续`
        : "";
      els.fileSummary.textContent = `已读取 ${contacts.length} 条：${file.name}（${encoding}）${suffix}`;
      els.resetProgressBtn.disabled = done === 0;
    }
  } catch (error) {
    contacts = [];
    els.fileSummary.textContent = `读取失败：${error.message}`;
  }

  await checkPage();
  updateProgress(clampProgress(savedProgress?.nextIndex || 0, contacts.length), contacts.length);
}

async function startImport() {
  if (running || contacts.length === 0) return;

  const tab = await getActiveTab();
  if (!tab?.url?.startsWith("https://apply.miracleplus.com/admin/contacts")) {
    els.fileSummary.textContent = "请先打开 MiraclePlus 联系人列表页，再点击开始录入。";
    await checkPage();
    return;
  }

  running = true;
  results = [];
  els.log.innerHTML = "";
  els.startBtn.disabled = true;
  els.stopBtn.disabled = false;
  els.resultsBtn.disabled = true;

  await ensureContentScript(tab.id);

  const settings = {
    dryRun: els.dryRun.checked,
    delayMs: Number(els.delayMs.value || 800),
    fixed: {
      "原始来源产品": "潜空间",
      "原始渠道大类": "Researcher Founder",
      "原始分享人": "刘畅",
      "原始一级渠道": "researcher",
      "线索人": "刘畅",
      "是否紧急": "不紧急",
      "创业意愿": "暂不清楚"
    }
  };

  const startIndex = clampProgress(savedProgress?.nextIndex || 0, contacts.length);

  for (let index = startIndex; index < contacts.length && running; index += 1) {
    updateProgress(index, contacts.length, `正在处理：${contacts[index]["姓名"]}`);
    let response;
    try {
      response = await chrome.tabs.sendMessage(tab.id, {
        type: "MIRACLEPLUS_IMPORT_ONE",
        row: contacts[index],
        settings
      });
    } catch (error) {
      response = { ok: false, message: `页面脚本未响应：${error.message}。请刷新联系人列表页后重试。` };
    }

    const result = {
      row: index + 1,
      status: response?.ok ? "ok" : "failed",
      message: response?.message || "无响应",
      ...contacts[index]
    };
    results.push(result);
    addLog(result);

    if (!response?.ok) {
      if (!settings.dryRun && currentFileKey) {
        savedProgress = { nextIndex: index, total: contacts.length, updatedAt: new Date().toISOString() };
        await saveProgress(currentFileKey, savedProgress);
      }
      running = false;
      break;
    }

    if (!settings.dryRun && currentFileKey) {
      savedProgress = { nextIndex: index + 1, total: contacts.length, updatedAt: new Date().toISOString() };
      await saveProgress(currentFileKey, savedProgress);
      els.resetProgressBtn.disabled = savedProgress.nextIndex === 0;
    }

    if (settings.dryRun) {
      running = false;
      break;
    }
  }

  running = false;
  const done = clampProgress(savedProgress?.nextIndex || 0, contacts.length);
  const text = els.dryRun.checked
    ? "试运行完成"
    : done >= contacts.length
      ? "录入完成"
      : `已暂停在第 ${done + 1} 条`;
  updateProgress(done, contacts.length, text);
  els.stopBtn.disabled = true;
  els.startBtn.disabled = contacts.length === 0;
  els.resultsBtn.disabled = results.length === 0;
  els.resetProgressBtn.disabled = !currentFileKey || done === 0;
}

function stopImport() {
  running = false;
  els.stopBtn.disabled = true;
  els.progressText.textContent = "正在停止，当前条处理完后结束";
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function ensureContentScript(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: "MIRACLEPLUS_PING" });
  } catch (_error) {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"]
    });
    await sleep(200);
  }
}

function createFileKey(file, rows) {
  const columns = rows.columns?.join("|") || "";
  return `${file.name}:${file.size}:${file.lastModified}:${rows.length}:${columns}`;
}

function progressStorageKey(fileKey) {
  return `progress:${fileKey}`;
}

async function loadSavedProgress(fileKey) {
  if (!fileKey) return null;
  const key = progressStorageKey(fileKey);
  const data = await chrome.storage.local.get(key);
  return data[key] || null;
}

async function saveProgress(fileKey, progress) {
  if (!fileKey) return;
  await chrome.storage.local.set({ [progressStorageKey(fileKey)]: progress });
}

async function resetProgress() {
  if (!currentFileKey) return;
  await chrome.storage.local.remove(progressStorageKey(currentFileKey));
  savedProgress = null;
  els.resetProgressBtn.disabled = true;
  updateProgress(0, contacts.length, contacts.length ? "进度已清除，将从第一条开始" : "等待 CSV");
  if (contacts.length > 0) els.fileSummary.textContent = `已读取 ${contacts.length} 条，进度已清除`;
  await checkPage();
}

function clampProgress(value, total) {
  const parsed = Number(value || 0);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.min(total, Math.floor(parsed)));
}

function addLog(result) {
  const item = document.createElement("li");
  item.innerHTML = `<span class="${result.status}">${result.status}</span> #${result.row} ${escapeHtml(result["姓名"] || "")}：${escapeHtml(result.message)}`;
  els.log.prepend(item);
}

function updateProgress(done, total, text) {
  const percent = total ? Math.round((done / total) * 100) : 0;
  els.barFill.style.width = `${percent}%`;
  els.progressText.textContent = text || (total ? `${done}/${total}` : "等待 CSV");
}

function downloadSample() {
  downloadCsv("miracleplus_contacts.sample.csv", SAMPLE_CSV);
}

function downloadResults() {
  const headers = ["row", "status", "message", "姓名", "邮箱", "线索介绍", "线索标签", "身份画像"];
  const rows = [headers, ...results.map((item) => headers.map((key) => item[key] || ""))];
  downloadCsv("miracleplus_import_results.csv", rows);
}

function downloadCsv(filename, rows) {
  const csv = rows.map((row) => row.map(escapeCsv).join(",")).join("\r\n");
  const blob = new Blob([`\ufeff${csv}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  chrome.downloads.download({ url, filename, saveAs: true });
}

async function readFileText(file) {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: new TextDecoder("utf-16le").decode(bytes), encoding: "UTF-16LE" };
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { text: new TextDecoder("utf-16be").decode(bytes), encoding: "UTF-16BE" };
  }

  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "UTF-8" };
  } catch (_error) {
    for (const encoding of ["gb18030", "gbk", "gb2312"]) {
      try {
        return { text: new TextDecoder(encoding, { fatal: true }).decode(bytes), encoding: encoding.toUpperCase() };
      } catch (__error) {
        // Try the next Chinese encoding alias.
      }
    }
  }

  return { text: new TextDecoder("utf-8").decode(bytes), encoding: "UTF-8 replacement" };
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];

    if (quoted && char === '"' && next === '"') {
      cell += '"';
      i += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (!quoted && char === ",") {
      row.push(cell);
      cell = "";
    } else if (!quoted && (char === "\n" || char === "\r")) {
      if (char === "\r" && next === "\n") i += 1;
      row.push(cell);
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }

  row.push(cell);
  if (row.some((value) => value.trim())) rows.push(row);

  const columns = rows.shift()?.map((value) => value.trim().replace(/^\ufeff/, "")) || [];
  const records = rows.map((values) => {
    const record = {};
    columns.forEach((column, index) => {
      record[column] = (values[index] || "").trim();
    });
    return record;
  });
  records.columns = columns;
  return records;
}

function escapeCsv(value) {
  const text = String(value ?? "");
  if (/[",\r\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
