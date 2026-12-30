# ダンスの曲リスト（DanceSongList）

ダンスの練習曲を段階ごとに管理し、振り動画を練習用に再生する iPhone の Web アプリ

| 項目 | 内容 |
|---|---|
| カテゴリ | アプリ |
| 状態 | 試作中 |
| 作る環境 | Mac（Dev） |
| 公開 | 公開（https://kk-corder.github.io/app-dance-song-list/） |

<!-- 型の決まりは ~/Dev/_system/rules/repo_format.md §4。見出しの名前と順番を変えない -->

## 何か

本人が趣味のダンスで、練習したい曲を「やりたい → 次やる → 練習中 → 撮った → 投稿済み」の段階で管理し、スタジオで振り動画を見ながら練習するためのアプリ。
曲を足すと YouTube で「曲名 choreography」を探して振り動画を付け、アプリの中で 5 秒の戻し・送り・速さの変更・区間のくり返し・左右反転で再生できる。撮影と編集はアプリに入れない（スマホで本人がやる）。投稿した動画は URL を曲に付けておける。

曲のリリース年を自動で調べ、詳細で修正・一覧で表示・年代で絞り込める。
設定から、年のない曲の年をまとめて探せる（途中で停止でき、見つかった分から保存する）。

## 使い方

1. iPhone の Safari で公開 URL を開く → 共有 →「ホーム画面に追加」
2. 設定に YouTube の API キーを入れる（作り方は `docs/youtube-api-key.md`）
3. 書き出したバックアップ（JSON）か、リマインダーから作った取り込みのファイルを「読み込む」

## 構成

```text
AGENTS.md          プロジェクトのルール（両エージェント共通の正）
CLAUDE.md          Claude Code の入口（AGENTS.md を取り込む）
_TODO.md           タスクの状態
docs/briefs/       Codex へ渡す実装ブリーフ
docs/decisions.md  設計判断の記録
```

## 開発と検証

ルールは `AGENTS.md`。

```bash
node --test tests/
cd ~/Dev/4_アプリ && python3 -m http.server 8080 --bind 127.0.0.1   # → /DanceSongList/?demo=1
```

## 状態と次の一手

- 2026-12-07 作成。細かい TODO は `_TODO.md`
