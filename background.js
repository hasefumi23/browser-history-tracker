// ============================================================
// 定数
// ============================================================
const MIN_DURATION_MS = 1000;       // 1秒未満のセッションは記録しない
const MAX_SESSION_AGE_MS = 14400000; // 4時間を超えるpendingSessionは破棄

// ============================================================
// インメモリ状態（揮発性 — SW終了で消える）
// ============================================================
let state = {
  activeTabId: null,
  activeUrl: null,
  sessionStart: null,
  windowFocused: true,
};

// storage操作の直列化キュー（競合防止）
let storageQueue = Promise.resolve();

function enqueue(fn) {
  storageQueue = storageQueue.then(fn).catch((err) => {
    console.error('[BHT] storageQueue error:', err);
  });
  return storageQueue;
}

// ============================================================
// ユーティリティ
// ============================================================
function isTrackableUrl(url) {
  if (!url) return false;
  return url.startsWith('http://') || url.startsWith('https://');
}

function extractDomain(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

// ============================================================
// セッション管理
// ============================================================

/**
 * 新しいセッションを開始する。
 * state を同期的に更新してから、storage への書き込みを enqueue する。
 */
function startSession(tabId, url) {
  if (!isTrackableUrl(url)) return;

  const startTime = Date.now();

  // state を即座に更新（イベントリスナーが正しい状態を参照できるよう）
  state.activeTabId = tabId;
  state.activeUrl = url;
  state.sessionStart = startTime;

  // storage への書き込みは非同期で直列化
  enqueue(async () => {
    const pendingSession = {
      url,
      domain: extractDomain(url),
      startTime,
    };
    await chrome.storage.local.set({ pendingSession });
    console.debug('[BHT] Session started:', url);
  });
}

/**
 * 現在のセッションを確定して history に追記する。
 * state を同期的にクリアしてから、storage への書き込みを enqueue する。
 */
function finalizeSession() {
  if (!state.activeUrl || !state.sessionStart) return;

  // state の値をキャプチャして即座にクリア
  const url = state.activeUrl;
  const domain = extractDomain(url);
  const startTime = state.sessionStart;
  const endTime = Date.now(); // ユーザーが離れた瞬間の時刻を正確に記録

  state.activeTabId = null;
  state.activeUrl = null;
  state.sessionStart = null;

  // storage への書き込みは非同期で直列化
  enqueue(async () => {
    const duration = Math.max(0, endTime - startTime);

    if (duration >= MIN_DURATION_MS) {
      const { history = [] } = await chrome.storage.local.get('history');
      history.push({ url, domain, startTime, endTime, duration });
      await chrome.storage.local.set({ history });
      console.debug('[BHT] Session finalized:', url, formatDuration(duration));
    } else {
      console.debug('[BHT] Session too short, discarded:', url, duration, 'ms');
    }

    await chrome.storage.local.remove('pendingSession');
  });
}

function formatDuration(ms) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${m}m ${sec}s`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
}

// ============================================================
// 起動時の初期化・復元
// ============================================================

/**
 * フォーカス中ウィンドウのアクティブタブからセッション開始。
 */
async function syncCurrentState() {
  try {
    const windows = await chrome.windows.getAll({ populate: true });
    const focusedWindow = windows.find((w) => w.focused);
    if (!focusedWindow) {
      state.windowFocused = false;
      return;
    }
    state.windowFocused = true;
    const activeTab = focusedWindow.tabs.find((t) => t.active);
    if (activeTab && isTrackableUrl(activeTab.url)) {
      startSession(activeTab.id, activeTab.url);
    }
  } catch (err) {
    console.error('[BHT] syncCurrentState error:', err);
  }
}

/**
 * SW起動時に実行。pendingSessionがあれば復元・確定してから現状と同期する。
 */
async function initializeOnStartup() {
  const { pendingSession } = await chrome.storage.local.get('pendingSession');

  if (pendingSession) {
    const age = Date.now() - pendingSession.startTime;
    if (age < MAX_SESSION_AGE_MS && age >= MIN_DURATION_MS) {
      const entry = {
        url: pendingSession.url,
        domain: pendingSession.domain,
        startTime: pendingSession.startTime,
        endTime: Date.now(),
        duration: age,
      };
      const { history = [] } = await chrome.storage.local.get('history');
      history.push(entry);
      await chrome.storage.local.set({ history });
      console.debug('[BHT] Recovered pending session:', pendingSession.url, formatDuration(age));
    }
    await chrome.storage.local.remove('pendingSession');
  }

  await syncCurrentState();
}

// SW起動時に即実行
initializeOnStartup();

// ============================================================
// Chrome API イベントリスナー
// ============================================================

// タブ切り替え
chrome.tabs.onActivated.addListener(async (activeInfo) => {
  finalizeSession(); // state を同期的にクリア

  if (!state.windowFocused) return;

  // activeTabId を先行設定: await 中に tabs.onUpdated が来ても正しく処理できるよう
  state.activeTabId = activeInfo.tabId;

  try {
    const tab = await chrome.tabs.get(activeInfo.tabId);
    if (isTrackableUrl(tab.url)) {
      startSession(tab.id, tab.url);
    }
    // tab.url が空の場合 (読み込み中): tabs.onUpdated (status=complete) が後でキャッチする
  } catch (err) {
    // タブがすでに閉じられている場合など
    console.debug('[BHT] tabs.get failed (tab may be closed):', err.message);
    state.activeTabId = null;
  }
});

// タブ内のURL変更（ページ遷移）
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  // URLが変わった時のみ処理（statusやfaviconの変化は無視）
  if (!changeInfo.url) return;
  // アクティブなタブのみ処理
  if (tabId !== state.activeTabId) return;

  finalizeSession(); // state を同期的にクリア

  if (state.windowFocused && isTrackableUrl(changeInfo.url)) {
    startSession(tabId, changeInfo.url); // state を同期的に更新
  }
});

// 新しいタブがURLなしで開かれた後、読み込み完了した場合の補完
// (about:blank や空URL → 実URLへの遷移をキャッチ)
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete') return;
  if (!tab.active) return;
  if (!state.windowFocused) return;

  // すでにこのタブ+URLのセッションが進行中なら何もしない
  if (state.activeTabId === tabId && state.activeUrl === tab.url) return;

  // セッションが未開始かつURLがトラッカブルな場合のみ開始
  // (state の更新は同期的なので、startSession 済みなら state.activeUrl は既に設定されている)
  if (!state.activeUrl && isTrackableUrl(tab.url)) {
    startSession(tabId, tab.url);
  }
});

// ウィンドウのフォーカス変化
chrome.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    // ウィンドウがフォーカスを失った
    state.windowFocused = false;
    finalizeSession(); // state を同期的にクリア
    return;
  }

  // ウィンドウがフォーカスを得た
  state.windowFocused = true;
  try {
    const win = await chrome.windows.get(windowId, { populate: true });
    const activeTab = win.tabs.find((t) => t.active);
    if (activeTab && isTrackableUrl(activeTab.url)) {
      startSession(activeTab.id, activeTab.url);
    }
  } catch (err) {
    console.error('[BHT] windows.get error:', err);
  }
});

// アクティブなタブが閉じられた
chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === state.activeTabId) {
    finalizeSession();
  }
});
