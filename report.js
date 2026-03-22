// ============================================================
// ユーティリティ
// ============================================================

function formatDuration(ms) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${m}m ${sec}s`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
}

function toDateString(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function startOfDay(dateStr) {
  const d = new Date(dateStr);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function endOfDay(dateStr) {
  const d = new Date(dateStr);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

// ============================================================
// データ集計
// ============================================================

function filterByDateRange(entries, from, to) {
  const start = startOfDay(from);
  const end = endOfDay(to);
  return entries.filter((e) => e.startTime >= start && e.startTime <= end);
}

function aggregateByUrl(entries) {
  const map = new Map();
  for (const entry of entries) {
    const key = entry.url;
    const existing = map.get(key) || { url: entry.url, domain: entry.domain, totalDuration: 0, visits: 0 };
    existing.totalDuration += entry.duration;
    existing.visits += 1;
    map.set(key, existing);
  }
  return Array.from(map.values()).sort((a, b) => b.totalDuration - a.totalDuration);
}

function aggregateByDomain(entries) {
  const map = new Map();
  for (const entry of entries) {
    const key = entry.domain;
    const existing = map.get(key) || { url: entry.domain, domain: entry.domain, totalDuration: 0, visits: 0 };
    existing.totalDuration += entry.duration;
    existing.visits += 1;
    map.set(key, existing);
  }
  return Array.from(map.values()).sort((a, b) => b.totalDuration - a.totalDuration);
}

// ============================================================
// レンダリング
// ============================================================

function renderTable(rows, isDomainView) {
  const tbody = document.getElementById('resultsBody');
  const emptyState = document.getElementById('emptyState');
  const table = document.getElementById('resultsTable');
  const totalEntriesEl = document.getElementById('totalEntries');
  const totalTimeEl = document.getElementById('totalTime');

  // サマリー更新
  const totalDuration = rows.reduce((sum, r) => sum + r.totalDuration, 0);
  totalEntriesEl.textContent = `${rows.length} 件`;
  totalTimeEl.textContent = `合計: ${formatDuration(totalDuration)}`;

  // 空状態
  if (rows.length === 0) {
    table.classList.add('hidden');
    emptyState.classList.remove('hidden');
    return;
  }
  table.classList.remove('hidden');
  emptyState.classList.add('hidden');

  const fragment = document.createDocumentFragment();

  rows.forEach((row, index) => {
    const tr = document.createElement('tr');
    const barWidth = totalDuration > 0 ? ((row.totalDuration / totalDuration) * 100).toFixed(1) : 0;

    const urlHtml = isDomainView
      ? `<span class="url-text">${escapeHtml(row.domain)}</span>`
      : `<a class="url-text" href="${escapeAttr(row.url)}" target="_blank" title="${escapeAttr(row.url)}">${escapeHtml(row.url)}</a>`;

    tr.innerHTML = `
      <td class="col-rank">${index + 1}</td>
      <td class="col-url">${urlHtml}</td>
      <td class="col-visits">${row.visits}</td>
      <td class="col-time">${formatDuration(row.totalDuration)}</td>
      <td class="col-bar bar-cell">
        <div class="bar-wrapper">
          <span class="bar-label">${barWidth}%</span>
          <div class="bar-track" title="${barWidth}%">
            <div class="bar-fill" style="width: ${barWidth}%"></div>
          </div>
        </div>
      </td>
    `;
    fragment.appendChild(tr);
  });

  tbody.innerHTML = '';
  tbody.appendChild(fragment);
}


function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeAttr(str) {
  return str.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ============================================================
// メインロジック
// ============================================================

const VIEW_STORAGE_KEY = 'bht_report_view';
let currentView = localStorage.getItem(VIEW_STORAGE_KEY) || 'url';
let allEntries = [];

async function loadData() {
  const fromInput = document.getElementById('dateFrom');
  const toInput = document.getElementById('dateTo');

  const { history = [] } = await chrome.storage.local.get('history');
  allEntries = history;

  renderCurrentView(fromInput.value, toInput.value);
}

function renderCurrentView(from, to) {
  const filtered = filterByDateRange(allEntries, from, to);
  const rows = currentView === 'url' ? aggregateByUrl(filtered) : aggregateByDomain(filtered);
  renderTable(rows, currentView === 'domain');
}

// ============================================================
// 日付ユーティリティ
// ============================================================

function getToday() {
  return toDateString(new Date());
}

function getWeekStart() {
  const d = new Date();
  const day = d.getDay(); // 0=日曜
  d.setDate(d.getDate() - day);
  return toDateString(d);
}

function getWeekEnd() {
  const d = new Date();
  const day = d.getDay(); // 0=日曜
  d.setDate(d.getDate() + (6 - day));
  return toDateString(d);
}

function getMonthStart() {
  const d = new Date();
  d.setDate(1);
  return toDateString(d);
}

function getMonthEnd() {
  const d = new Date();
  d.setMonth(d.getMonth() + 1, 0);
  return toDateString(d);
}

// ============================================================
// イベント設定
// ============================================================

document.addEventListener('DOMContentLoaded', () => {
  const fromInput = document.getElementById('dateFrom');
  const toInput = document.getElementById('dateTo');

  // デフォルトは今日
  const today = getToday();
  fromInput.value = today;
  toInput.value = today;

  loadData();

  // 適用ボタン
  const applyFilter = document.getElementById('applyFilter');
  applyFilter.addEventListener('click', loadData);

  // クイック選択（両日付を設定してから適用ボタンを実行）
  document.getElementById('todayBtn').addEventListener('click', () => {
    const t = getToday();
    fromInput.value = t;
    toInput.value = t;
    applyFilter.click();
  });

  document.getElementById('weekBtn').addEventListener('click', () => {
    fromInput.value = getWeekStart();
    toInput.value = getWeekEnd();
    applyFilter.click();
  });

  document.getElementById('monthBtn').addEventListener('click', () => {
    fromInput.value = getMonthStart();
    toInput.value = getMonthEnd();
    applyFilter.click();
  });

  // ビュー切り替えタブ（選択状態を localStorage に保存）
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    // 初期表示: 保存済みのタブを active にする
    if (btn.dataset.view === currentView) {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    }

    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      currentView = btn.dataset.view;
      localStorage.setItem(VIEW_STORAGE_KEY, currentView);
      renderCurrentView(fromInput.value, toInput.value);
    });
  });
});
