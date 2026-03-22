# Browser History Chrome Extension

## プロジェクト概要

ユーザーの閲覧履歴（URLと滞在時間）を記録し、閲覧パターンを分析するレポート画面を提供するChrome拡張機能。

## 主要要件

### トラッキング動作
- **アクティブなタブのみ**URLと滞在時間を記録する
- **ブラウザウィンドウがアクティブな状態**（フォアグラウンド）の場合のみトラッキングする
- 以下の場合にトラッキングを停止する:
  - 別のタブに切り替えた場合
  - ブラウザウィンドウがフォーカスを失った場合（最小化、alt-tabなど）
  - タブが閉じられた場合

### レポート画面
- 拡張機能のポップアップまたは専用ページからアクセス可能
- **期間**を指定してデータを絞り込める
- **URLビュー**: 閲覧したURLと合計時間の一覧（合計時間の降順）
- **ドメインビュー**: 閲覧したドメインと合計時間の一覧（合計時間の降順）

## アーキテクチャ

### ファイル構成
```
browser-history/
├── CLAUDE.md
├── manifest.json          # 拡張機能マニフェスト (Manifest V3)
├── background.js          # Service Worker: アクティブタブ・ウィンドウフォーカスのトラッキング
├── popup.html             # 拡張機能ポップアップUIのエントリポイント
├── popup.js               # ポップアップのロジック
├── report.html            # レポートページ
├── report.js              # レポートページのロジック
├── report.css             # レポートのスタイル
└── icons/                 # 拡張機能アイコン (16, 48, 128px)
```

### データストレージ
- 永続化には `chrome.storage.local` を使用
- ストレージスキーマ:
```json
{
  "history": [
    {
      "url": "https://example.com/page",
      "domain": "example.com",
      "startTime": 1700000000000,
      "endTime": 1700000060000,
      "duration": 60000
    }
  ],
  "pendingSession": {
    "url": "https://example.com/page",
    "domain": "example.com",
    "startTime": 1700000000000
  }
}
```
- 各エントリはURLの1回の連続した閲覧セッションを表す
- セッションは、別ページへの移動・タブ切り替え・ウィンドウのフォーカス喪失時に確定される
- `pendingSession` は進行中のセッションを保持し、Service Worker 強制終了時のデータ復元に使用する

### バックグラウンド Service Worker (background.js)
Chrome APIを使ってすべてのトラッキングロジックを処理する:
- `chrome.tabs.onActivated` — タブ切り替えの検出
- `chrome.tabs.onUpdated` — タブ内のURL変更の検出
- `chrome.windows.onFocusChanged` — ウィンドウのフォーカス/ブラーの検出
- `chrome.idle.onStateChanged` — ユーザーのアイドル状態の検出（将来的な拡張）

トラッキング状態（インメモリ・揮発性）:
```js
{
  activeTabId: null,
  activeUrl: null,
  sessionStart: null,
  windowFocused: true
}
```

### レポートのロジック
- `chrome.storage.local` からすべてのエントリを読み込む
- 選択した期間で絞り込む
- URLごとに集計: 滞在時間の合計を計算
- ドメインごとに集計: 滞在時間の合計を計算
- 各グループを合計時間の降順でソート
- 人間が読みやすい時間形式（例: "1h 23m 45s"）でテーブル表示する

## 必要なChrome権限
```json
"permissions": ["tabs", "storage", "windows", "idle"]
"host_permissions": ["<all_urls>"]
```

## 実装上の注意点

- **Manifest V3**（現在の標準）を使用する
- MV3ではバックグラウンドスクリプトは**Service Worker**である必要がある
- Service Workerはいつでも終了される可能性があるため、履歴データは `chrome.storage` に保存する（インメモリ変数は使わない）
- HTTP/HTTPSのURLのみ記録する（`chrome://`、`about:`、`chrome-extension://` などはスキップ）
- ドメインの抽出には `new URL(url).hostname` を使用する
- 時間のフォーマットヘルパー: ミリ秒を `Xh Xm Xs` 形式に変換する

## 開発・テスト手順

- デベロッパーモードを有効にした状態で `chrome://extensions` から拡張機能をロード（Load unpacked）
- タブ切り替え・ウィンドウ最小化・ページ遷移でトラッキングをテスト
- `chrome://extensions` の "Service Worker" リンクからService Workerのログを確認
- DevTools → Application → Storage → Extension Storage でデータを確認
