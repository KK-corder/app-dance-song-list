# DanceSongList

ダンスの練習曲を段階ごとに管理し、振り動画を練習用に再生する iPhone の Web アプリ

Dev 共通ルール: `/Users/kakeru/Dev/_system/rules/dev.md`（Claude は指示書と点検、Codex は実装）。Codex は `_system/rules/codex.md` も読む。
作業開始時に `README.md`・`_TODO.md`・`docs/decisions.md` を読む。

## このプロジェクトのルール

- 形は PWA（GitHub Pages・ホーム画面に追加）。ビルドなしの素の HTML・CSS・JS（ES モジュール）。手順はスキル `mobile-pwa`
- 見た目は iPhone 純正のアプリに合わせる（システムの文字と色・inset grouped の一覧・シート・ダークモード）。見本 `~/Dev/_system/docs/20261207-純正のアプリ風の見本.html` の①②
- データは端末の `localStorage`。保存キー `dance-song-list-v1` を変えない。形を足すときは読み込み時に旧データへ既定値を補い、既存のデータを消さない
- YouTube の API キーはリポジトリに入れない。本人がアプリの設定に入れ、端末に保存する。テストとデモは API を呼ばない
- YouTube の動画はダウンロードしない・キャッシュしない（規約）。再生は埋め込み（IFrame Player API）だけ
- Service Worker はアプリの殻だけをキャッシュし、youtube.com・googleapis.com などの外の通信を横取りしない。変えたらキャッシュ名を上げる
- 公開リポジトリに本人の曲の一覧（`import/`）・認証情報を入れない。デモのデータは作り物
- push（＝ GitHub Pages への公開）は、Claude の点検を通った変更なら聞かずに行う（`_system/rules/dev.md` §8。2026-12-15 本人）
- 依存の追加は、ブリーフに明記されたものだけ。

## 検証方法

- `node --test tests/`・`vendor/` 以外の JS に `node --check`・`git diff --check`
- 起動: `cd ~/Dev/4_アプリ && python3 -m http.server 8080 --bind 127.0.0.1` → `http://localhost:8080/DanceSongList/?demo=1`（作り物のデータと作り物のプレーヤー。外の通信なし）
- 画面は Claude が Chrome で 390×844（縦）とダークモードで確かめる。Codex はブラウザを起動しない
