ブリーフ: `docs/briefs/20261212-01-part-timeline-and-artist-filter.md`（codex-run.sh impl）

## 結果

パートの帯とアーティスト候補の絞り込みを実装しました。全119テスト成功。commit・push はしていません。

## 変更ファイル

- `js/model.js`: 区間計算・候補の検索処理。
- `js/practice.js`: 帯と共通のくり返し範囲・印の編集。
- `js/gesture.js`: 長押しと誤操作防止。
- `js/app.js`: 帯・印のボタン・候補絞り込み。
- `styles.css`: 帯とボタンの表示。
- `js/demo.js`: 印5つのデモ曲。
- `sw.js`: キャッシュを v23 に更新。
- `tests/part-timeline.test.js`・`tests/app-smoke.test.js`・`tests/practice.test.js`: 検証追加・更新。
- [詳細報告書](/Users/kakeru/Dev/4_アプリ/DanceSongList/docs/reports/20261212-1732-part-timeline-and-artist-filter.md)

## 受け入れ条件の検証

- [x] 区間生成・現在位置・境界条件。
- [x] 長押し・再長押し解除・長押し後の移動抑止。
- [x] 印の追加・削除・保存・書き出し→読み込み。
- [x] C1〜8の規則。
- [x] 10px移動の取り消し・IME変換・候補の再押下。
- [x] 表記揺れ・部分一致・先頭一致優先・候補0件。
- [x] `node --test tests/`: 119件成功。
- [x] JS 24ファイルの `node --check`・`git diff --check` 成功。
- [ ] 画面条件7項目：未検証（Claude が Chrome で確かめる）。iPhone の操作感も実機確認が必要です。

## 指示書との違い・仮定

実施済みの事前点検を確認し、再実行はしていません。残り秒は切り上げ表示です。詳細は報告書に記載しました。

## 質問（リード/ユーザーの判断が必要なこと）

なし。

## 提案（範囲外の気づき）

なし。