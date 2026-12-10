# DanceSongList TODO

最終更新: 2026-12-07

書き方: 1項目＝1つの具体的な行動（何を・どこで・どこまでやれば完了か）。期限があれば日付を入れる。
完了したら削除せず `- [x] ~~項目~~ → 結果` にする。Codex に委任する項目には、ブリーフのパスを添える。

## 🔴 次にやる

- [x] ~~要件を決める~~ → 2026-12-07 本人と決めた（`docs/decisions.md`）。README に書いた
- [x] ~~最初の版を作って点検する~~ → 2026-12-07 夜、Codex の枠が Windows 優先のため Claude が実装（本人了承）。別の会話の Claude の点検で 4 件（追加の二度押し・検索中に開く・スワイプ後のタップ・容量不足の知らせ）を再現して直した。テスト 79 件。Claude が headless Chrome の 390×844 ライト・ダークで、段階の移動と再読み込み・再生の操作と開き直し・追加・`<img onerror>` が文字のまま、を確かめた。報告 `docs/reports/20261207-2233-20261207-01-first-version.md`
- [x] ~~Codex の点検もかける~~ → 12/9 夜に点検（4 件）、12/10 朝 3 件を直してコミット（`d49f535`）。push は本人の確認のあと
- [ ] （本人）12/10 の直しを公開（push）してよいか Claude に言う
- [x] ~~（本人・家で 10 分）YouTube の API キーを作る: [`docs/youtube-api-key.md`](docs/youtube-api-key.md)。課金は有効にしない~~ → 2026-12-08 本人が作った
- [x] ~~段階を 3 つに・撮った動画の 1 コマを貼る~~ → 2026-12-08 Claude が実装・点検（テスト 81 件・Chrome 11 項目）`78f2fdd`。[ブリーフ](docs/briefs/20261208-01-three-stages-and-my-video.md)
- [x] ~~（本人）iPhone で https://kk-corder.github.io/app-dance-song-list/ を開いて「ホーム画面に追加」→ 設定にキーを貼る → 曲を 1 曲足して振り動画が付くか・写真の動画から 1 コマが貼れるかを見る~~ → 2026-12-08 本人「一瞬で動画が差し込まれた」。直したい所 8 つを [ブリーフ 02](docs/briefs/20261208-02-easy-input-and-practice-view.md) にして Claude が実装・公開 `7b90f73`
- [ ] （本人）iPhone でアプリを開き直して確かめる: 5 秒送りの連打でページが拡大しない・ピンチの手触り・YouTube の操作パネルが出ない・0.85 などの細かい速さが効くか・広告が出るか

## 🟡 そのあと

- [x] ~~（Claude）点検が通ったら、リマインダーの Choreo 95 件を `~/WorkSpace/_system/scripts/bin/reminders_ek list Choreo`（サンドボックスの外）で読み、`import/choreo.import.json`（git に入れない）に変える。【次やる】→ 次やる・【やりたい】→ やりたい、【スタジオ】【エモゼミ】【mobHP】【Choreo】はタグにし、その曲の段階を本人に聞いてから作る~~ → 2026-12-08 段階は 3 つに変えたので【次やる】【スタジオ】→ 次のスタジオ（25 曲）、ほか → 候補（70 曲）。【Choreo】【mobHP】【スタジオ】【エモゼミ】はタグ。`import/choreo.import.json`（git の外）。アプリの読み込みで 95 件とも読めることを確かめた
- [x] ~~（Claude）本人に確かめてから `app-dance-song-list` を非公開で作り、公開にして Pages で配信する（`mobile-pwa` §6）~~ → 2026-12-08 本人の OK で公開: https://kk-corder.github.io/app-dance-song-list/ （12/14 の組織への引っ越しのときに一緒に移す）
- [ ] （本人）iPhone で読み込み、件数が 95 と合ったら、リマインダーの Choreo を消してよいか Claude に言う（消すのは本人の確認のあと）

## 🟢 いつか

## 保留・判断待ち
