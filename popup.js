function formatDuration(ms) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${m}m ${sec}s`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
}

async function init() {
  const { pendingSession, history = [] } = await chrome.storage.local.get(['pendingSession', 'history']);

  // トラッキング状態
  const badge = document.getElementById('trackingBadge');
  if (pendingSession) {
    badge.textContent = '記録中';
    badge.className = 'badge active';
  } else {
    badge.textContent = '停止中';
    badge.className = 'badge paused';
  }

  // 今日の合計時間
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayMs = todayStart.getTime();

  const todayDuration = history
    .filter((e) => e.startTime >= todayMs)
    .reduce((sum, e) => sum + e.duration, 0);

  // 進行中のpendingSessionの分も加算
  if (pendingSession && pendingSession.startTime >= todayMs) {
    const elapsed = Date.now() - pendingSession.startTime;
    document.getElementById('todayDuration').textContent = formatDuration(todayDuration + elapsed);
  } else {
    document.getElementById('todayDuration').textContent = todayDuration > 0 ? formatDuration(todayDuration) : '0秒';
  }
}

document.addEventListener('DOMContentLoaded', () => {
  init();

  document.getElementById('openReport').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('report.html') });
    window.close();
  });
});
