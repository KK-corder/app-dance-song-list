# DanceSongList TODO

最終更新: 2026-12-07

書き方: 1項目＝1つの具体的な行動（何を・どこで・どこまでやれば完了か）。期限があれば日付を入れる。
完了したら削除せず `- [x] ~~項目~~ → 結果` にする。Codex に委任する項目には、ブリーフのパスを添える。

## 🔴 次にやる

- [x] ~~要件を決める~~ → 2026-12-07 本人と決めた（`docs/decisions.md`）。README に書いた
- [x] ~~最初の版を作って点検する~~ → 2026-12-07 夜、Codex の枠が Windows 優先のため Claude が実装（本人了承）。別の会話の Claude の点検で 4 件（追加の二度押し・検索中に開く・スワイプ後のタップ・容量不足の知らせ）を再現して直した。テスト 79 件。Claude が headless Chrome の 390×844 ライト・ダークで、段階の移動と再読み込み・再生の操作と開き直し・追加・`<img onerror>` が文字のまま、を確かめた。報告 `docs/reports/20261207-2233-20261207-01-first-version.md`
- [ ] （Codex が空いたら・任意）Codex の点検もかける（`codex-run.sh xreview`）
- [ ] （本人・家で 10 分）YouTube の API キーを作る: [`docs/youtube-api-key.md`](docs/youtube-api-key.md)。課金は有効にしない

## 🟡 そのあと

- [ ] （Claude）点検が通ったら、リマインダーの Choreo 95 件を `~/WorkSpace/_system/scripts/bin/reminders_ek list Choreo`（サンドボックスの外）で読み、`import/choreo.import.json`（git に入れない）に変える。【次やる】→ 次やる・【やりたい】→ やりたい、【スタジオ】【エモゼミ】【mobHP】【Choreo】はタグにし、その曲の段階を本人に聞いてから作る
- [ ] （Claude）本人に確かめてから `app-dance-song-list` を非公開で作り、公開にして Pages で配信する（`mobile-pwa` §6）
- [ ] （本人）iPhone で読み込み、件数が 95 と合ったら、リマインダーの Choreo を消してよいか Claude に言う（消すのは本人の確認のあと）

## 🟢 いつか

## 保留・判断待ち
