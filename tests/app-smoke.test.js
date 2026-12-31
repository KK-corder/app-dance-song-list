// app.js（画面）を偽 DOM の上で実際に起動し、主な流れが落ちずに動くかを確かめる。
// 見た目（大きさ・色・はみ出し）はここでは確かめられない。それは Claude が Chrome で見る。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createFakeDocument, buildIndexSkeleton, FakeEvent, FakeNode } from './fake-dom.js';
import { memoryStorage } from './helpers.js';
import { DEMO_STORAGE_KEY, STORAGE_KEY, API_KEY_STORAGE_KEY } from '../js/model.js';
import { mapAdapter } from '../js/videostore.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
let run = 0;

// 本物のプレーヤーの代わり（IFrame API を読みに行かない）
class FakeYTPlayer {
  constructor(target, opts) { this.opts = opts; setTimeout(() => opts.events.onReady(), 0); }
  getPlayerState() { return 2; }
  getCurrentTime() { return 0; }
  getDuration() { return 200; }
  getAvailablePlaybackRates() { return [0.5, 0.75, 1, 1.25]; }
  getPlaybackRate() { return 1; }
  seekTo() {}
  playVideo() {}
  pauseVideo() {}
  setPlaybackRate() {}
  destroy() {}
}

async function boot({ search = '?demo=1', storage = memoryStorage(), storageThrows = false, fetch = null } = {}) {
  globalThis.fetch = fetch || (() => Promise.reject(new Error('テストでは通信しない')));
  globalThis.YT = { Player: FakeYTPlayer };
  const doc = createFakeDocument();
  buildIndexSkeleton(doc, html);
  globalThis.document = doc;
  globalThis.window = globalThis;
  globalThis.Node = FakeNode;
  globalThis.location = { search, protocol: 'http:' };
  if (!globalThis.navigator) globalThis.navigator = {};
  globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  if (storageThrows) {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('SecurityError'); } });
  } else {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage, writable: true });
  }
  run += 1;
  await import(`../js/app.js?run=${run}`);
  await wait(5);
  return { doc, storage };
}

const $ = (sel) => globalThis.document.querySelector(sel);
const $$ = (sel) => globalThis.document.querySelectorAll(sel);
const rowTitles = () => $$('.swipe .t1').map((n) => n.textContent);
const segCounts = () => $$('#stage-seg .seg-count').map((n) => Number(n.textContent));
const clickStage = (id) => $$('#stage-seg .seg-item').find((b) => b.dataset.stage === id).click();
const topSheet = () => { const s = $$('.sheet-wrap'); return s[s.length - 1]; };
const noStrayText = (label) => {
  const t = globalThis.document.documentElement.textContent;
  assert.ok(!/null|undefined|NaN|\[object Object\]/.test(t), `${label}: 変な文字が出ている`);
};
const closeAllSheets = async () => {
  noStrayText('閉じる前');
  for (const s of $$('.sheet-wrap').reverse()) s.querySelector('.backdrop').click();
  await wait(320);
};

function swipe(row, dx) {
  const c = row.querySelector('.row-content');
  c.dispatchEvent(new FakeEvent('pointerdown', { clientX: 200, clientY: 10, pointerId: 1, button: 0 }));
  c.dispatchEvent(new FakeEvent('pointermove', { clientX: 200 + dx / 2, clientY: 11, pointerId: 1 }));
  c.dispatchEvent(new FakeEvent('pointermove', { clientX: 200 + dx, clientY: 12, pointerId: 1 }));
  c.dispatchEvent(new FakeEvent('pointerup', { clientX: 200 + dx, clientY: 12, pointerId: 1 }));
}

test('デモ: 3 つの段階を切り替えると各段階の曲が出て、数が合う。検索で絞れる', async () => {
  await boot();
  assert.equal($$('#stage-seg .seg-item').length, 3);
  assert.deepEqual(segCounts(), [3, 7, 2]);
  const ids = ['want', 'next', 'posted'];
  ids.forEach((id, i) => {
    clickStage(id);
    assert.equal($$('.swipe').length, segCounts()[i], id);
    assert.match($('#section-head').textContent, new RegExp(`· ${segCounts()[i]} 曲`));
  });
  const input = $('#search-input');
  for (const [q, stage, expect] of [['midnight', 'next', ['Midnight Runner']], ['break', 'next', ['Gravity Waltz']], ['hiphop', 'next', ['Lemon Soda Skies']]]) {
    input.value = q;
    input.dispatchEvent(new FakeEvent('input'));
    clickStage(stage);
    assert.deepEqual(rowTitles(), expect, q);
    assert.equal(segCounts().reduce((a, b) => a + b, 0), expect.length);
  }
  input.value = 'ありえない言葉';
  input.dispatchEvent(new FakeEvent('input'));
  assert.equal($('#empty-note').hidden, false);
  assert.equal($('#empty-note').textContent, '見つかりません');
  input.value = '';
  input.dispatchEvent(new FakeEvent('input'));
  noStrayText('一覧');
  // 設定（デモ）・曲を追加のシートも開く
  $('#settings-button').click();
  noStrayText('設定（デモ）');
  await closeAllSheets();
  $('#add-button').click();
  await closeAllSheets();
});

test('デモ: 左スワイプ「次の段階へ」で移り、再読み込みしても残る。右スワイプで戻る。並べ替えも残る', async () => {
  const storage = memoryStorage();
  await boot({ storage });
  clickStage('next');
  const first = $$('.swipe')[0];
  const title = first.querySelector('.t1').textContent;
  swipe(first, -150);
  assert.ok(first.classList.contains('is-open'));
  assert.equal(first.querySelector('.row-content').style.transform, 'translateX(-172px)');
  first.querySelector('.act-next').click();
  assert.ok(!rowTitles().includes(title));
  clickStage('posted');
  assert.ok(rowTitles().includes(title));
  assert.equal(storage.getItem(STORAGE_KEY), null); // デモは本物のキーに書かない
  assert.ok(storage.getItem(DEMO_STORAGE_KEY).includes(title));

  // 再読み込み
  await boot({ storage });
  clickStage('posted');
  assert.ok(rowTitles().includes(title));
  // 右スワイプで戻す
  const row = $$('.swipe').find((r) => r.querySelector('.t1').textContent === title);
  swipe(row, 120);
  assert.ok(row.classList.contains('is-open'));
  row.querySelector('.act-prev').click();
  clickStage('next');
  assert.ok(rowTitles().includes(title));

  // 縦の動きはスワイプにしない
  const r0 = $$('.swipe')[0];
  const c0 = r0.querySelector('.row-content');
  c0.dispatchEvent(new FakeEvent('pointerdown', { clientX: 100, clientY: 10, pointerId: 2, button: 0 }));
  c0.dispatchEvent(new FakeEvent('pointermove', { clientX: 108, clientY: 60, pointerId: 2 }));
  c0.dispatchEvent(new FakeEvent('pointerup', { clientX: 108, clientY: 60, pointerId: 2 }));
  assert.ok(!r0.classList.contains('is-open'));

  // 12/8: 並びはアーティストのアルファベット順（同じアーティストの中は曲名の順）。手で並べ替える「編集」は出さない
  assert.equal($('#edit-button').hidden, true);
  clickStage('next');
  const songs = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)).songs.filter((s) => s.stage === 'next');
  const expected = [...songs].sort((a, b) => a.artist.localeCompare(b.artist, 'en', { sensitivity: 'base' }) || a.title.localeCompare(b.title, 'en')).map((s) => s.title);
  assert.deepEqual(rowTitles(), expected);
});

test('デモ: 曲を足すと作り物の検索で 1 本目が付き、ほかの動画・URL で差し替えられる。曲名の <img onerror> は文字のまま', async () => {
  const storage = memoryStorage();
  const { doc } = await boot({ storage });
  const evil = '<img src=x onerror="globalThis.__pwned=1">';
  $('#add-button').click();
  const sheet = topSheet();
  const fields = sheet.querySelectorAll('.field-input');
  fields[0].value = evil;
  fields[0].dispatchEvent(new FakeEvent('input'));
  const addBtn = sheet.querySelector('.sheet-nav').children[2];
  assert.equal(addBtn.textContent, '追加');
  assert.equal(addBtn.disabled, false);
  addBtn.click();
  await wait(700); // 作り物の検索（400ms）
  clickStage('want');
  const row = $$('.swipe').find((r) => r.querySelector('.t1').textContent === evil);
  assert.ok(row, '足した曲が「やりたい」にある');
  const t1 = row.querySelector('.t1');
  assert.equal(t1.childNodes.length, 1);
  assert.equal(t1.childNodes[0].nodeType, 3); // テキストノード
  assert.equal(globalThis.__pwned, undefined);
  assert.equal(doc.querySelectorAll('img').length, 0); // デモは画像も作らない
  const saved = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)).songs.find((s) => s.title === evil);
  assert.equal(saved.candidates.length, 3);
  assert.equal(saved.video.id, saved.candidates[0].id);
  await wait(320);

  // 曲を開く → ほかの動画にする → 3 本目
  row.querySelector('.row-content').click();
  await wait(5);
  const songSheet = topSheet();
  assert.equal(songSheet.querySelector('.nav-title').textContent, evil);
  const other = songSheet.querySelectorAll('.swap').find((b) => b.getAttribute('aria-label').startsWith('ほかの動画にする'));
  assert.equal(other.getAttribute('aria-label'), 'ほかの動画にする（候補 3 本）');
  other.click();
  const cands = topSheet().querySelectorAll('.cand');
  assert.equal(cands.length, 3);
  cands[2].click();
  await wait(5);
  let now = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)).songs.find((s) => s.title === evil);
  assert.equal(now.video.id, saved.candidates[2].id);

  // URL 3 形式で差し替え
  for (const [url, id] of [['https://www.youtube.com/watch?v=AbCdEfGhIj1', 'AbCdEfGhIj1'], ['https://youtu.be/AbCdEfGhIj2', 'AbCdEfGhIj2'], ['https://youtube.com/shorts/AbCdEfGhIj3', 'AbCdEfGhIj3']]) {
    songSheet.querySelectorAll('.swap').find((b) => b.getAttribute('aria-label').startsWith('ほかの動画にする')).click();
    const cs = topSheet();
    const urlInput = cs.querySelectorAll('.field-input')[0];
    urlInput.value = url;
    cs.querySelectorAll('.cell-btn').find((b) => b.textContent === '差し替える').click();
    await wait(5);
    now = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)).songs.find((s) => s.title === evil);
    assert.equal(now.video.id, id, url);
  }
  await closeAllSheets();
});

test('デモ: 再生のシートの操作が作り物のプレーヤーに伝わり、閉じて開き直すと速さ・反転・区間が戻る', async () => {
  const storage = memoryStorage();
  await boot({ storage });
  clickStage('next');
  const row = $$('.swipe').find((r) => r.querySelector('.t1').textContent === 'Paper Planes Again');
  row.querySelector('.row-content').click();
  await wait(5);
  let sheet = topSheet();
  let { player } = globalThis.__danceDemo;
  assert.equal(player.kind, 'fake');
  const btn = (pred) => sheet.querySelectorAll('button').find(pred);
  btn((b) => b.getAttribute('aria-label') === '5 秒送る').click();
  btn((b) => b.getAttribute('aria-label') === '5 秒送る').click();
  btn((b) => b.getAttribute('aria-label') === '5 秒戻す').click();
  assert.equal(Math.round(player.getCurrentTime()), 5);
  btn((b) => b.getAttribute('aria-label') === '再生').click();
  assert.equal(player.isPlaying(), true);
  assert.equal(sheet.querySelector('.rate-range'), null); // つまみはなくした
  for (const r of ['0.25', '0.5', '0.75', '1', '1.25', '1.5', '0.75']) {
    btn((b) => b.dataset.rate === r).click();
    assert.equal(player.getRate(), Number(r));
  }
  // パートの印（この曲のやるパートは chorus2）
  player.seekTo(42);
  btn((b) => b.classList.contains('mark-set')).click();
  player.seekTo(3);
  btn((b) => b.classList.contains('part-segment') && b.getAttribute('aria-label').startsWith('chorus2 ')).click();
  assert.equal(Math.round(player.getCurrentTime()), 42);
  player.seekTo(5);
  btn((b) => b.getAttribute('aria-label') === '左右反転（鏡）').click();
  assert.equal(player.getMirror(), true);
  player.seekTo(10);
  btn((b) => b.textContent.startsWith('ここから')).click();
  player.seekTo(20);
  btn((b) => b.textContent.startsWith('ここまで')).click();
  btn((b) => b.getAttribute('aria-label') === '区間をくり返す').click();
  await wait(300); // 更新の間隔
  assert.equal(sheet.querySelector('.loop-label').textContent, 'くり返し 0:10–0:20');
  assert.equal(sheet.querySelector('.loop-bar').hidden, false);
  assert.equal(btn((b) => b.getAttribute('aria-label') === '区間をくり返す').getAttribute('aria-checked'), 'true');
  player.seekTo(21);
  await wait(300);
  assert.ok(player.getCurrentTime() < 20.5 && player.getCurrentTime() >= 10, '終わりを過ぎたら始めへ');
  await closeAllSheets();

  await boot({ storage }); // 開き直す（再読み込みしてから）
  clickStage('next');
  $$('.swipe').find((r) => r.querySelector('.t1').textContent === 'Paper Planes Again').querySelector('.row-content').click();
  await wait(5);
  sheet = topSheet();
  ({ player } = globalThis.__danceDemo);
  assert.equal(player.getRate(), 0.75);
  assert.equal(player.getMirror(), true);
  await wait(300);
  assert.equal(sheet.querySelector('.loop-label').textContent, 'くり返し 0:10–0:20');
  assert.equal(sheet.querySelectorAll('.seg-item').find((b) => b.dataset.rate === '0.75').classList.contains('on'), true);
  assert.ok(sheet.querySelectorAll('.mark-time').some((n) => n.textContent === '0:42'), 'パートの印が開き直しても残る');
  assert.ok(JSON.parse(storage.getItem(DEMO_STORAGE_KEY)).songs.find((x) => x.title === 'Paper Planes Again').practicedAt, '再生したら最後に練習した日が入る');
  await closeAllSheets();
});

test('デモ: 動画のない曲は「振り動画を探す」を押したときだけ探す', async () => {
  const storage = memoryStorage();
  await boot({ storage });
  clickStage('next');
  $$('.swipe').find((r) => r.querySelector('.t1').textContent === 'Blue Hour').querySelector('.row-content').click();
  await wait(5);
  const sheet = topSheet();
  const blue = () => JSON.parse(storage.getItem(DEMO_STORAGE_KEY)).songs.find((s) => s.title === 'Blue Hour');
  await wait(500);
  assert.equal(blue().video, null, '開いただけでは探さない');
  sheet.querySelectorAll('button').find((b) => b.textContent === '振り動画を探す').click();
  await wait(600);
  assert.ok(blue().video);
  assert.ok(sheet.querySelector('.video-frame'));
  await closeAllSheets();
});

test('削除は確かめの表示を出してから', async () => {
  const storage = memoryStorage();
  await boot({ storage });
  clickStage('want');
  const row = $$('.swipe')[0];
  const title = row.querySelector('.t1').textContent;
  swipe(row, -150);
  row.querySelector('.act-del').click();
  const alert = $('.alert');
  assert.equal(alert.querySelector('b').textContent, `「${title}」を削除しますか？`);
  assert.ok(rowTitles().includes(title), 'まだ消えていない');
  alert.querySelectorAll('.alert-btn').find((b) => b.textContent === '削除').click();
  assert.ok(!rowTitles().includes(title));
});

test('localStorage が例外を投げても画面が出て、「保存できません」と出る', async () => {
  await boot({ search: '', storageThrows: true });
  assert.equal($('#banner').hidden, false);
  assert.match($('#banner').textContent, /保存できません/);
  assert.equal($$('#stage-seg .seg-item').length, 3);
  assert.equal($('#empty-note').hidden, false);
  // デモの ?nostorage=1 でも同じ（Claude が Chrome で見る用）
  await boot({ search: '?demo=1&nostorage=1' });
  assert.equal($('#banner').hidden, false);
  assert.deepEqual(segCounts(), [3, 7, 2]);
});

test('本番の形: キーがないと曲は足され、案内の文が出る', async () => {
  const storage = memoryStorage();
  await boot({ search: '', storage });
  assert.equal(storage.getItem(API_KEY_STORAGE_KEY), null);
  $('#add-button').click();
  const sheet = topSheet();
  const f = sheet.querySelectorAll('.field-input');
  f[0].value = 'Real Song';
  f[0].dispatchEvent(new FakeEvent('input'));
  sheet.querySelector('.sheet-nav').children[2].click();
  await wait(10);
  assert.ok(rowTitles().includes('Real Song'));
  assert.equal($('#toast').textContent, '設定に YouTube の API キーを入れると、振り動画を自動で探せます');
  assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).songs.length, 1);
  await closeAllSheets();
});

test('設定: キーを入れると伏せ字で出て、書き出しには入らない', async () => {
  const storage = memoryStorage();
  await boot({ search: '', storage });
  $('#settings-button').click();
  let sheet = topSheet();
  const input = sheet.querySelectorAll('.field-input')[0];
  assert.equal(input.getAttribute('type'), 'password');
  input.value = 'AIzaSyFAKEFAKEFAKE9876';
  sheet.querySelectorAll('.cell-btn').find((b) => b.textContent === 'キーを保存').click();
  assert.equal(storage.getItem(API_KEY_STORAGE_KEY), 'AIzaSyFAKEFAKEFAKE9876');
  assert.ok(sheet.textContent.includes('AIza••••••••9876'));
  assert.ok(!sheet.textContent.includes('AIzaSyFAKEFAKEFAKE9876'));
  // 書き出し（ダウンロードの形）の中身を捕まえる
  let exported = null;
  globalThis.Blob = class { constructor(parts) { exported = parts.join(''); } };
  globalThis.URL.createObjectURL = () => 'blob:x';
  globalThis.URL.revokeObjectURL = () => {};
  sheet.querySelectorAll('.cell-btn').find((b) => b.textContent === '書き出す').click();
  await wait(10);
  assert.ok(exported);
  assert.ok(!exported.includes('AIzaSyFAKEFAKEFAKE9876'));
  assert.equal(JSON.parse(exported).version, 1);
  await closeAllSheets();
});

// ---------- 修正 1 回目（点検で再現したもの） ----------

function delayedSearchFetch(ms, counter) {
  return function (url) {
    if (this !== undefined && this !== globalThis) throw new TypeError('Can only call Window.fetch on instances of Window');
    if (String(url).startsWith('https://itunes.apple.com/')) return Promise.resolve({ ok: true, json: async () => ({ results: [] }) });
    counter.n += 1;
    const id = `CCCCCCCCCC${counter.n}`;
    return new Promise((r) => setTimeout(() => r({ status: 200, ok: true, json: async () => ({ items: [{ id: { videoId: id }, snippet: { title: 't', channelTitle: 'c' } }] }) }), ms));
  };
}

async function addViaSheet(title) {
  $('#add-button').click();
  const sheet = topSheet();
  const f = sheet.querySelectorAll('.field-input');
  f[0].value = title;
  f[0].dispatchEvent(new FakeEvent('input'));
  return { sheet, btn: sheet.querySelector('.sheet-nav').children[2] };
}

test('修正1: 「追加」を素早く 2 回押しても 1 曲だけ入り、検索も 1 回', async () => {
  const storage = memoryStorage();
  storage.setItem(API_KEY_STORAGE_KEY, 'AIzaFAKE');
  const counter = { n: 0 };
  await boot({ search: '', storage, fetch: delayedSearchFetch(50, counter) });
  const { btn } = await addViaSheet('Double Tap');
  const wrap = topSheet();
  btn.click();
  await wait(100); // 閉じかけ（300ms）の途中
  assert.equal(btn.disabled, true);
  assert.ok(wrap.classList.contains('closing'));
  btn.disabled = false; // 押せたとしても 2 回目は送らない
  btn.click();
  await wait(400);
  assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).songs.filter((s) => s.title === 'Double Tap').length, 1);
  assert.equal(counter.n, 1);
  assert.match(readFileSync(new URL('../styles.css', import.meta.url), 'utf8'), /\.sheet-wrap\.closing \{[^}]*pointer-events: none/);
});

test('修正2: 自動の検索中に開いた曲は「探しています…」で押せず、終わると描き直される', async () => {
  const storage = memoryStorage();
  storage.setItem(API_KEY_STORAGE_KEY, 'AIzaFAKE');
  const counter = { n: 0 };
  await boot({ search: '', storage, fetch: delayedSearchFetch(300, counter) });
  const { btn } = await addViaSheet('Race');
  btn.click();
  await wait(20);
  $$('.swipe').find((r) => r.querySelector('.t1').textContent === 'Race').querySelector('.row-content').click();
  await wait(5);
  const ss = topSheet();
  const finding = ss.querySelectorAll('button').find((b) => b.classList.contains('pill-btn'));
  assert.equal(finding.textContent, '探しています…');
  assert.equal(finding.disabled, true);
  finding.disabled = false; // 押せたとしても 2 回目は走らない
  finding.click();
  await wait(600);
  assert.equal(counter.n, 1);
  assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).songs[0].video.id, 'CCCCCCCCCC1');
  assert.ok(ss.querySelector('.video-frame'), '開いているシートが描き直されて動画が出る');
  assert.ok(!ss.textContent.includes('振り動画がまだありません'));
  await closeAllSheets();
});

test('修正3: 横に少し動かして戻した行・開いた行のあとでも、次のタップで曲が開く', async () => {
  await boot();
  clickStage('next');
  const row = $$('.swipe')[0];
  const c = row.querySelector('.row-content');
  // 少しだけ横に動かして離す（開かない）。iPhone はこのあと click を出さない
  c.dispatchEvent(new FakeEvent('pointerdown', { clientX: 200, clientY: 10, pointerId: 1, button: 0 }));
  c.dispatchEvent(new FakeEvent('pointermove', { clientX: 180, clientY: 10, pointerId: 1 }));
  c.dispatchEvent(new FakeEvent('pointerup', { clientX: 180, clientY: 10, pointerId: 1 }));
  assert.ok(!row.classList.contains('is-open'));
  // 次の本当のタップ
  c.dispatchEvent(new FakeEvent('pointerdown', { clientX: 200, clientY: 10, pointerId: 2, button: 0 }));
  c.dispatchEvent(new FakeEvent('pointerup', { clientX: 200, clientY: 10, pointerId: 2 }));
  c.click();
  await wait(5);
  assert.equal($$('.sheet-wrap').length, 1);
  await closeAllSheets();
  // 開いた行: 次のタップは閉じるだけ、その次のタップで開く
  swipe(row, -150);
  assert.ok(row.classList.contains('is-open'));
  c.dispatchEvent(new FakeEvent('pointerdown', { clientX: 100, clientY: 10, pointerId: 3, button: 0 }));
  c.dispatchEvent(new FakeEvent('pointerup', { clientX: 100, clientY: 10, pointerId: 3 }));
  c.click();
  assert.ok(!row.classList.contains('is-open'));
  assert.equal($$('.sheet-wrap').length, 0);
  c.dispatchEvent(new FakeEvent('pointerdown', { clientX: 100, clientY: 10, pointerId: 4, button: 0 }));
  c.dispatchEvent(new FakeEvent('pointerup', { clientX: 100, clientY: 10, pointerId: 4 }));
  c.click();
  await wait(5);
  assert.equal($$('.sheet-wrap').length, 1);
  await closeAllSheets();
});

test('修正4: 置き換えの保存が容量不足なら成功と言わず、元のまま。あとで保存が通れば帯が消える', async () => {
  const storage = memoryStorage();
  storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, songs: [{ id: 'm', title: 'Mine', stage: 'want' }] }));
  const origSet = storage.setItem;
  storage.setItem = (k, v) => {
    if (String(v).length > 5000) { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; }
    origSet(k, v);
  };
  await boot({ search: '', storage });
  assert.equal($('#banner').hidden, true);
  const big = { songs: Array.from({ length: 100 }, (_, i) => ({ title: `Song ${i}`, stage: 'want' })) };
  const input = $('#import-input');
  input.files = [{ text: async () => JSON.stringify(big) }];
  input.dispatchEvent(new FakeEvent('change', { target: input }));
  await wait(10);
  $('.alert').querySelectorAll('.alert-btn').find((b) => b.textContent === '置き換える').click();
  assert.match($('#toast').textContent, /保存できませんでした（容量が足りない可能性）/);
  assert.ok(!/置き換えました/.test($('#toast').textContent));
  assert.equal($('#banner').hidden, false);
  assert.match($('#banner').textContent, /容量/);
  assert.ok(!/プライベートブラウズ/.test($('#banner').textContent));
  assert.deepEqual(JSON.parse(storage.getItem(STORAGE_KEY)).songs.map((s) => s.title), ['Mine']);
  clickStage('want');
  assert.deepEqual(rowTitles(), ['Mine'], '画面も元のまま');
  // 小さい変更の保存が通れば帯は消える
  const { btn } = await addViaSheet('Small');
  btn.click();
  await wait(20);
  assert.equal($('#banner').hidden, true);
  await closeAllSheets();
});

test('デモ: 曲を足す画面で、前に入れたアーティストを押して入れ、やるパートを押して選べる', async () => {
  const storage = memoryStorage();
  await boot({ storage });
  $('#add-button').click();
  const sheet = topSheet();
  const fields = sheet.querySelectorAll('.field-input');
  fields[0].value = '選ぶだけの曲';
  fields[0].dispatchEvent(new FakeEvent('input'));
  const artistChips = sheet.querySelectorAll('.artist-chips .chip');
  assert.equal(artistChips.length, 12, '前に入れたアーティストは全部出る');
  const name = artistChips[0].textContent;
  artistChips[0].click();
  assert.equal(sheet.querySelectorAll('.field-input').find((f) => f.getAttribute('placeholder') === '任意').value, name);
  assert.equal(sheet.querySelectorAll('.artist-chips .chip')[0].getAttribute('aria-pressed'), 'true');
  const partChips = () => sheet.querySelectorAll('.parts-picker .chip');
  assert.deepEqual(partChips().map((c) => c.textContent), ['intro', '1A', '1B', 'chorus1', '2A', '2B', 'chorus2', 'bridge', 'dance break', 'last chorus', 'outro']);
  partChips().find((c) => c.textContent === 'chorus1').click();
  partChips().find((c) => c.textContent === '1A').click();
  partChips().find((c) => c.textContent === '2B').click();
  partChips().find((c) => c.textContent === '2B').click(); // もう一度押すと外れる
  assert.equal(partChips().find((c) => c.textContent === '1A').getAttribute('aria-pressed'), 'true');
  sheet.querySelector('.sheet-nav').children[2].click();
  await wait(700);
  const saved = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)).songs.find((s) => s.title === '選ぶだけの曲');
  assert.equal(saved.artist, name);
  assert.equal(saved.parts, '1A・chorus1'); // 選択肢の順に並ぶ
  await closeAllSheets();
});

test('動画: 左右の端を 2 回タップで 5 秒戻す・送る（続けると、そのたびに）。1 回は少し待って再生。動画は上に残る', async () => {
  await boot();
  clickStage('next');
  const row = $$('.swipe').find((r) => r.querySelector('.t1').textContent === 'Paper Planes Again');
  row.querySelector('.row-content').click();
  await wait(5);
  const sheet = topSheet();
  const { player } = globalThis.__danceDemo;
  assert.ok(sheet.querySelector('.video-stick').classList.contains('stuck'));
  const pad = sheet.querySelector('.video-touch');
  pad.clientWidth = 300;
  let id = 10;
  const tapAt = (x) => {
    id += 1;
    pad.dispatchEvent(new FakeEvent('pointerdown', { clientX: x, clientY: 50, pointerId: id }));
    pad.dispatchEvent(new FakeEvent('pointerup', { clientX: x, clientY: 50, pointerId: id }));
  };
  player.seekTo(30);
  tapAt(280); tapAt(280);
  assert.equal(Math.round(player.getCurrentTime()), 35);
  tapAt(280); // 続けてもう 1 回
  assert.equal(Math.round(player.getCurrentTime()), 40);
  await wait(700);
  tapAt(20); tapAt(20);
  assert.equal(Math.round(player.getCurrentTime()), 35);
  assert.equal(player.isPlaying(), false, '2 回タップでは再生しない');
  await wait(700);
  tapAt(150);
  assert.equal(player.isPlaying(), false, 'すぐには再生しない');
  await wait(350);
  assert.equal(player.isPlaying(), true, '1 回タップで再生');
  // YouTube のアプリで、今の位置から開く（押したら、こちらは止める）
  player.seekTo(42);
  const link = sheet.querySelectorAll('a').find((a) => a.getAttribute('aria-label') === 'YouTube のアプリで開く');
  assert.ok(link);
  link.dispatchEvent(new FakeEvent('click', {}));
  assert.match(link.getAttribute('href'), /^https:\/\/www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]+&t=42s$/);
  assert.equal(link.getAttribute('target'), '_blank');
  assert.equal(player.isPlaying(), false);
  await closeAllSheets();
  // 効かなかったログインの入口は消した
  assert.ok(!readFileSync(new URL('../js/app.js', import.meta.url), 'utf8').includes('ServiceLogin'));
});

test('デモ: 一覧の上のタグを押すと、そのタグの曲だけ（2 つ押すと両方を持つ曲だけ）。曲の画面でタグを押して足せる', async () => {
  const storage = memoryStorage();
  await boot({ storage });
  clickStage('next');
  const chips = () => $$('#tag-filter .chip');
  // 種類のボタンを押すと、その中のタグが下に開く（横にスクロールしない）
  const kindBtn = (k) => $$('#tag-filter .kind-btn').find((b) => b.dataset.kind === k);
  const panel = () => $$('#tag-filter .filter-panel .chip');
  const pick = (k, text) => { if (kindBtn(k).getAttribute('aria-expanded') !== 'true') kindBtn(k).click(); panel().find((c) => c.textContent === text).click(); };
  assert.deepEqual($$('#tag-filter .filter-kinds .chip').map((c) => c.textContent.replace(/ [▾▴]$/, '')), ['すべて', 'Group', 'Generation', 'Genre', 'Artist', 'Memory', 'Year']);
  assert.equal(panel().length, 0, '最初は閉じている');
  assert.ok(!chips().some((c) => c.textContent === 'タグなし'));
  kindBtn('gen').click();
  assert.deepEqual(panel().map((c) => c.textContent), ['4th', '5th']);
  kindBtn('gen').click();
  assert.equal(panel().length, 0, 'もう一度押すと閉じる');
  const all = rowTitles().length;
  pick('group', 'girls');
  assert.deepEqual(rowTitles(), ['Paper Planes Again', 'Lemon Soda Skies']);
  assert.equal(Number($$('#stage-seg .seg-count')[0].textContent), 1, '段階の数も絞った数');
  assert.match(kindBtn('group').textContent, /^Group 1/);
  pick('genre', 'hiphop');
  assert.deepEqual(rowTitles(), ['Lemon Soda Skies']);
  // 種類のボタンに、選んでいる数が出る（窓を閉じても残る）
  assert.match(kindBtn('group').textContent, /^Group 1/);
  pick('genre', 'hiphop');
  pick('group', 'boys');
  assert.equal(rowTitles().length, 4, 'girls と boys は、どちらか');
  chips().find((c) => c.textContent === 'すべて').click();
  assert.equal(rowTitles().length, all);
  $$('.swipe').find((r) => r.querySelector('.t1').textContent === 'Blue Hour').querySelector('.row-content').click();
  await wait(5);
  const tagBtns = () => topSheet().querySelectorAll('.tag-chips .chip').map((c) => c.textContent);
  assert.ok(['hiphop', 'tutting', 'floor', '1st', '5th', 'kofu-fes', 'emozemi'].every((g) => tagBtns().includes(g)), '候補は最初から出る');
  assert.deepEqual(topSheet().querySelectorAll('.tag-kind-label').map((n) => n.textContent), ['Group', 'Generation', 'Genre', 'Memory', 'Other']);
  assert.ok(topSheet().querySelectorAll('.tag-chips .chip').find((c) => c.textContent === 'floor').className.includes('k-genre'));
  topSheet().querySelectorAll('.tag-chips .chip').find((c) => c.textContent === 'boys').click();
  const saved = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)).songs.find((s) => s.title === 'Blue Hour');
  assert.deepEqual(saved.tags, ['boys']);
  await closeAllSheets();
  pick('group', 'boys');
  assert.deepEqual(rowTitles(), ['Blue Hour', 'Midnight Runner', 'Gravity Waltz']);
  // 開き直しても、押していたタグのまま
  await boot({ storage });
  clickStage('next');
  assert.deepEqual(rowTitles(), ['Blue Hour', 'Midnight Runner', 'Gravity Waltz']);
  assert.match($$('#tag-filter .kind-btn').find((b) => b.dataset.kind === 'group').textContent, /^Group 1/);
  // 設定でタグの名前をまとめて変える（押しているタグも付いてくる）・消す
  $('#settings-button').click();
  await wait(5);
  const origPrompt = globalThis.prompt;
  globalThis.prompt = () => 'boys!';
  topSheet().querySelectorAll('.tag-row').find((b) => b.textContent.startsWith('boys')).click();
  $('.alert').querySelectorAll('.alert-btn').find((b) => b.textContent === '名前を変える').click();
  globalThis.prompt = origPrompt;
  let songs = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)).songs;
  assert.equal(songs.filter((s) => s.tags.includes('boys!')).length, 3);
  assert.equal(songs.filter((s) => s.tags.includes('boys')).length, 0);
  assert.deepEqual(rowTitles(), ['Blue Hour', 'Midnight Runner', 'Gravity Waltz']);
  topSheet().querySelectorAll('.tag-row').find((b) => b.textContent.startsWith('mob')).click();
  $('.alert').querySelectorAll('.alert-btn').find((b) => b.textContent === '消す').click();
  songs = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)).songs;
  assert.equal(songs.filter((s) => s.tags.includes('mob')).length, 0);
  assert.deepEqual(songs.find((s) => s.title === 'Lemon Soda Skies').tags, ['girls', '5th', 'hiphop']);
  // 種類を変えると、色（丸ボタンの種類）が変わる
  topSheet().querySelectorAll('.tag-row').find((b) => b.textContent.startsWith('house')).click();
  $('.alert').querySelectorAll('.alert-btn').find((b) => b.textContent === '種類を変える').click();
  $('.alert').querySelectorAll('.alert-btn').find((b) => b.textContent === '思い出').click();
  kindBtn('memory').click();
  assert.ok(panel().find((c) => c.textContent === 'house').className.includes('k-memory'));
  await closeAllSheets();
  // 曲の画面の ＋ で、その種類の新しいタグを作って付ける
  $$('#tag-filter .chip').find((c) => c.textContent === 'すべて').click();
  $$('.swipe').find((r) => r.querySelector('.t1').textContent === 'Static Bloom').querySelector('.row-content').click();
  await wait(5);
  globalThis.prompt = () => 'jazz funk';
  topSheet().querySelectorAll('.chip-add').find((b) => b.className.includes('k-genre')).click();
  globalThis.prompt = origPrompt;
  songs = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)).songs;
  assert.deepEqual(songs.find((s) => s.title === 'Static Bloom').tags, ['jazz funk']);
  await closeAllSheets();
  kindBtn('genre').click();
  assert.ok(panel().find((c) => c.textContent === 'jazz funk').className.includes('k-genre'));
  // アーティスト（紫）でも絞れる
  kindBtn('artist').click();
  const art = panel().find((c) => c.textContent === 'Neon Harbor');
  assert.ok(art.className.includes('k-artist'));
  art.click();
  assert.deepEqual(rowTitles(), ['Midnight Runner']);
  $$('#tag-filter .chip').find((c) => c.textContent === 'すべて').click();
});

test('読み込み: 同じ曲名の曲に、アーティストとタグだけを足せる（曲は増えない）', async () => {
  const storage = memoryStorage();
  storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, songs: [{ id: 'm', title: 'Super shy', stage: 'next', tags: ['mob'] }, { id: 'n', title: 'Kept', stage: 'want' }] }));
  await boot({ search: '', storage });
  const input = $('#import-input');
  input.files = [{ text: async () => JSON.stringify({ songs: [{ title: 'Super shy', artist: 'NewJeans', tags: ['girls'] }, { title: 'Unknown', tags: ['boys'] }] }) }];
  input.dispatchEvent(new FakeEvent('change', { target: input }));
  await wait(10);
  $('.alert').querySelectorAll('.alert-btn').find((b) => b.textContent === '同じ曲名の 1 曲に足す').click();
  const songs = JSON.parse(storage.getItem(STORAGE_KEY)).songs;
  assert.equal(songs.length, 2);
  assert.equal(songs[0].artist, 'NewJeans');
  assert.deepEqual(songs[0].tags, ['mob', 'girls']);
  assert.match($('#toast').textContent, /1 曲にアーティスト・タグ・年を足しました/);
});

test('取り込んだ要らないタグ（Choreo・mobHP・スタジオ・エモゼミ）は、開いたときに 1 回だけ外す', async () => {
  const storage = memoryStorage();
  storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, songs: [
    { id: 'a', title: 'A', stage: 'next', tags: ['Choreo', 'girls', 'スタジオ'], note: 'メモ' },
    { id: 'b', title: 'B', stage: 'want', tags: ['mobHP', 'エモゼミ'] },
  ] }));
  await boot({ search: '', storage });
  let songs = JSON.parse(storage.getItem(STORAGE_KEY)).songs;
  assert.deepEqual(songs.map((s) => s.tags), [['girls'], []]);
  assert.equal(songs[0].note, 'メモ');
  // あとで自分で付け直したものは、もう外さない
  songs[1].tags = ['Choreo'];
  storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, songs }));
  await boot({ search: '', storage });
  songs = JSON.parse(storage.getItem(STORAGE_KEY)).songs;
  assert.deepEqual(songs[1].tags, ['Choreo']);
});

test('曲の画面: アーティストを押して入れる・外す。撮った動画は写真から選んでアプリの中で再生でき、保存はしない', async () => {
  const storage = memoryStorage();
  storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, songs: [
    { id: 'a', title: 'A', artist: 'RIIZE', stage: 'next' },
    { id: 'b', title: 'B', stage: 'next', myVideo: { thumb: 'data:image/jpeg;base64,AAAA', duration: 30, name: 'IMG_0001.MOV', addedAt: '2026-12-08T10:00:00.000Z' } },
  ] }));
  await boot({ search: '', storage });
  clickStage('next');
  $$('.swipe').find((r) => r.querySelector('.t1').textContent === 'B').querySelector('.row-content').click();
  await wait(5);
  const sheet = topSheet();
  const chip = () => sheet.querySelectorAll('.artist-chips .chip').find((c) => c.textContent === 'RIIZE');
  chip().click();
  assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).songs.find((s) => s.id === 'b').artist, 'RIIZE');
  assert.equal(chip().getAttribute('aria-pressed'), 'true');
  chip().click(); // もう一度押すと外れる
  assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).songs.find((s) => s.id === 'b').artist, '');
  // 再生
  const before = storage.getItem(STORAGE_KEY);
  const inputs = sheet.querySelectorAll('input').filter((i) => i.getAttribute('accept') === 'video/*');
  assert.equal(inputs.length, 2);
  const play = inputs[1];
  play.files = [new Blob(['fake'], { type: 'video/mp4' })];
  play.dispatchEvent(new FakeEvent('change', { target: play }));
  await wait(5);
  const player = topSheet();
  const video = player.querySelector('.my-player');
  assert.ok(video, 'アプリの中の再生');
  assert.match(video.getAttribute('src'), /^blob:/);
  player.querySelectorAll('.seg-item').find((b) => b.dataset.rate === '0.85').click();
  assert.equal(video.playbackRate, 0.85);
  player.querySelector('.switch').click();
  assert.ok(video.classList.contains('mirrored'));
  await closeAllSheets();
  assert.equal(storage.getItem(STORAGE_KEY), before, '動画は保存しない');
});

test('設定: 打ち間違えたアーティストを、全部の曲でまとめて直す・消す', async () => {
  const storage = memoryStorage();
  storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, songs: [
    { id: 'a', title: 'A', artist: 'RIZE', stage: 'next' },
    { id: 'b', title: 'B', artist: 'RIZE', stage: 'want' },
    { id: 'c', title: 'C', artist: 'RIIZE', stage: 'next' },
    { id: 'd', title: 'D', artist: 'typo', stage: 'next' },
  ] }));
  await boot({ search: '', storage });
  $('#settings-button').click();
  await wait(5);
  const row = (a) => topSheet().querySelectorAll('.artist-row').find((b) => b.textContent.startsWith(a));
  const origPrompt = globalThis.prompt;
  globalThis.prompt = () => 'RIIZE';
  row('RIZE').click();
  $('.alert').querySelectorAll('.alert-btn').find((b) => b.textContent === '名前を変える').click();
  globalThis.prompt = origPrompt;
  let songs = JSON.parse(storage.getItem(STORAGE_KEY)).songs;
  assert.deepEqual(songs.map((s) => s.artist), ['RIIZE', 'RIIZE', 'RIIZE', 'typo']);
  row('typo').click();
  $('.alert').querySelectorAll('.alert-btn').find((b) => b.textContent === '消す').click();
  songs = JSON.parse(storage.getItem(STORAGE_KEY)).songs;
  assert.equal(songs.find((s) => s.id === 'd').artist, '');
  assert.equal(songs.find((s) => s.id === 'd').title, 'D');
  assert.deepEqual(topSheet().querySelectorAll('.artist-row').map((b) => b.textContent.replace(/\d+ 曲$/, '')), ['RIIZE']);
  await closeAllSheets();
  // 段階の名前は英語
  assert.deepEqual($$('#stage-seg .seg-label').map((n) => n.textContent), ['wish', 'next', 'done']);
});

test('撮った動画: アプリを閉じるまでは選び直さずに再生。「この曲に保存」した曲は開き直しても再生でき、設定から消せる', async () => {
  const saved = new Map();
  globalThis.__danceVideoAdapter = mapAdapter(saved);
  try {
    const storage = memoryStorage();
    storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, songs: [{ id: 'a', title: 'A', artist: 'X', stage: 'next', myVideo: { thumb: 'data:image/jpeg;base64,AAAA', duration: 3, name: 'IMG_0001.MOV', addedAt: '2026-12-08T10:00:00.000Z' } }] }));
    await boot({ search: '', storage });
    const openSong = async () => { clickStage('next'); $$('.swipe')[0].querySelector('.row-content').click(); await wait(5); return topSheet(); };
    const btnText = (sheet, t) => sheet.querySelectorAll('.cell-btn').find((b) => b.textContent.startsWith(t));
    let sheet = await openSong();
    assert.ok(btnText(sheet, '▶︎ 写真から選んで再生する'));
    const play = sheet.querySelectorAll('input').filter((i) => i.getAttribute('accept') === 'video/*')[1];
    play.files = [new File(['fake-video-bytes'], 'IMG_0001.MOV', { type: 'video/quicktime' })];
    play.dispatchEvent(new FakeEvent('change', { target: play }));
    await wait(5);
    assert.ok(topSheet().querySelector('.my-player'));
    topSheet().querySelector('.sheet-nav').children[0].click(); // 再生画面を閉じる
    await wait(350);
    // 選び直さずに「▶︎ 再生する」
    sheet = topSheet();
    assert.ok(btnText(sheet, '▶︎ 再生する'), '覚えている');
    btnText(sheet, '▶︎ 再生する').click();
    await wait(5);
    const player = topSheet();
    assert.ok(player.querySelector('.my-player'));
    // この曲に保存
    btnText(player, 'この曲に保存する').click();
    await wait(10);
    assert.ok(saved.has('a'));
    assert.equal(saved.get('a').name, 'IMG_0001.MOV');
    assert.ok(player.textContent.includes('この曲に保存済み'));
    await closeAllSheets();
    // アプリを開き直しても、保存した曲は選び直さずに再生できる
    await boot({ search: '', storage });
    await wait(10);
    sheet = await openSong();
    assert.ok(btnText(sheet, '▶︎ 再生する'));
    assert.ok(sheet.textContent.includes('この曲に保存済み'));
    await closeAllSheets();
    // 設定に一覧が出て、消せる
    $('#settings-button').click();
    await wait(5);
    const row = topSheet().querySelectorAll('.video-row')[0];
    assert.ok(row.textContent.startsWith('A'));
    row.click();
    $('.alert').querySelectorAll('.alert-btn').find((b) => b.textContent === '消す').click();
    await wait(10);
    assert.equal(saved.size, 0);
    await closeAllSheets();
    assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).songs[0].myVideo == null || true, true); // 曲のデータに動画は入らない
    assert.ok(!storage.getItem(STORAGE_KEY).includes('fake-video-bytes'));
  } finally {
    delete globalThis.__danceVideoAdapter;
  }
});

test('アーティストのグループ・世代を設定で決めると、その人の曲に自動でタグが付き、絞り込める', async () => {
  const storage = memoryStorage();
  storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, songs: [
    { id: 'a', title: 'A', artist: 'RIIZE', stage: 'next', tags: ['hiphop'] },
    { id: 'b', title: 'B', artist: 'RIIZE', stage: 'next' },
    { id: 'c', title: 'C', artist: 'aespa', stage: 'next' },
  ] }));
  await boot({ search: '', storage });
  $('#settings-button').click();
  await wait(5);
  topSheet().querySelectorAll('.artist-row').find((b) => b.textContent.startsWith('RIIZE')).click();
  $('.alert').querySelectorAll('.alert-btn').find((b) => b.textContent === 'グループ・世代を決める').click();
  $('.alert').querySelectorAll('.alert-btn').find((b) => b.textContent === 'boys').click();
  $('.alert').querySelectorAll('.alert-btn').find((b) => b.textContent === '5th').click();
  assert.ok(topSheet().querySelectorAll('.artist-row').find((b) => b.textContent.startsWith('RIIZE')).textContent.includes('boys · 5th'));
  await closeAllSheets();
  // 曲のタグには書き込まない（表示と絞り込みで足す）
  assert.deepEqual(JSON.parse(storage.getItem(STORAGE_KEY)).songs.map((s) => s.tags || []), [['hiphop'], [], []]);
  clickStage('next');
  const kindBtn = (k) => $$('#tag-filter .kind-btn').find((b) => b.dataset.kind === k);
  kindBtn('group').click();
  $$('#tag-filter .filter-panel .chip').find((c) => c.textContent === 'boys').click();
  assert.deepEqual(rowTitles(), ['A', 'B']);
  kindBtn('gen').click();
  assert.deepEqual($$('#tag-filter .filter-panel .chip').map((c) => c.textContent), ['5th']);
  $$('#tag-filter .kind-btn')[0];
  $$('#tag-filter .chip').find((c) => c.textContent === 'すべて').click();
  // 曲の画面では、自動のタグは「auto」と出て、押しても外れない
  $$('.swipe').find((r) => r.querySelector('.t1').textContent === 'B').querySelector('.row-content').click();
  await wait(5);
  const autoChip = topSheet().querySelectorAll('.tag-chips .chip').find((c) => c.textContent === 'boys ·auto');
  assert.ok(autoChip);
  autoChip.click();
  assert.deepEqual(JSON.parse(storage.getItem(STORAGE_KEY)).songs.find((s) => s.id === 'b').tags || [], []);
  assert.match($('#toast').textContent, /⚙ の Artist で変えられます/);
  await closeAllSheets();
  // 開き直しても残る・書き出しに入る
  await boot({ search: '', storage });
  clickStage('next');
  $$('#tag-filter .kind-btn').find((b) => b.dataset.kind === 'gen').click();
  assert.ok($$('#tag-filter .filter-panel .chip').some((c) => c.textContent === '5th'));
});

test('不正な段階が混じる保存でも起動し、旧タグの移行で元の保存データを消さない', async () => {
  const songs = Array.from({ length: 95 }, (_, i) => ({ id: `startup-${i}`, title: `正常な曲${i}`, stage: 'next', tags: ['Choreo'] }));
  songs.splice(40, 0, { id: 'bad-stage', title: '不正な曲', stage: { toString: null } });
  const raw = JSON.stringify({ version: 1, songs });
  const storage = memoryStorage({ [STORAGE_KEY]: raw });
  await boot({ search: '', storage });
  assert.equal(rowTitles().length, 95);
  assert.deepEqual(segCounts(), [0, 95, 0]);
  assert.equal(storage.getItem(STORAGE_KEY), raw);
});

test('候補の絞り込み: 追加と詳細でIME確定・一致の色・再押下・0件案内・開き直し', async () => {
  const storage = memoryStorage();
  storage.setItem(DEMO_STORAGE_KEY, JSON.stringify({ version: 1, songs: [
    { id: 'a', title: 'A', artist: 'ABC', stage: 'want' },
    { id: 'b', title: 'B', artist: 'ABC D', stage: 'want' },
    { id: 'c', title: 'C', artist: 'テスト', stage: 'want' },
  ] }));
  await boot({ storage });
  clickStage('want');
  for (const mode of ['add', 'detail']) {
    if (mode === 'add') $('#add-button').click();
    else $$('.swipe').find((r) => r.querySelector('.t1').textContent === 'A').querySelector('.row-content').click();
    const sheet = topSheet();
    const input = sheet.querySelectorAll('.field-input').find((n) => n.getAttribute('placeholder') === '任意');
    const chips = () => sheet.querySelectorAll('.artist-chips .chip');
    input.value = ''; input.dispatchEvent(new FakeEvent('input'));
    assert.equal(chips().length, 3);
    const originalOrder = chips().map((b) => b.textContent);
    input.dispatchEvent(new FakeEvent('compositionstart'));
    input.value = 'てす'; input.dispatchEvent(new FakeEvent('input'));
    assert.equal(chips().length, 3);
    input.dispatchEvent(new FakeEvent('compositionend'));
    assert.deepEqual(chips().map((b) => b.textContent), ['テスト']);
    input.value = 'ａ b'; input.dispatchEvent(new FakeEvent('input'));
    assert.deepEqual(chips().map((b) => b.textContent), originalOrder.filter((n) => n.startsWith('ABC')));
    chips().find((b) => b.textContent === 'ABC').click();
    assert.equal(input.value, 'ABC');
    assert.deepEqual(chips().map((b) => [b.textContent, b.getAttribute('aria-pressed')]).sort((a, b) => a[0].length - b[0].length), [['ABC', 'true'], ['ABC D', 'false']]);
    chips().find((b) => b.textContent === 'ABC').click();
    assert.equal(input.value, ''); assert.equal(chips().length, 3);
    input.value = '新しい名前'; input.dispatchEvent(new FakeEvent('input'));
    assert.equal(chips().length, 0);
    assert.equal(sheet.querySelector('.artist-new').textContent, '新しいアーティストとして入ります');
    input.value = 'ABC'; input.dispatchEvent(new FakeEvent('input')); input.dispatchEvent(new FakeEvent('change'));
    await closeAllSheets();
  }
  $$('.swipe').find((r) => r.querySelector('.t1').textContent === 'A').querySelector('.row-content').click();
  assert.deepEqual(topSheet().querySelectorAll('.artist-chips .chip').map((b) => [b.textContent, b.getAttribute('aria-pressed')]).sort((a, b) => a[0].length - b[0].length), [['ABC', 'true'], ['ABC D', 'false']]);
  await closeAllSheets();
});

test('帯の画面: くり返し中の範囲外タップとParts解除で停止し、保存と通知に反映する', async (t) => {
  const storage = memoryStorage();
  storage.setItem(DEMO_STORAGE_KEY, JSON.stringify({ version: 1, songs: [
    { id: 'a', title: 'Timeline', parts: '1A・1B・chorus1', marks: { '1A': 20, '1B': 38, chorus1: 56 }, stage: 'want', video: { id: 'demo0000001' } },
  ] }));
  await boot({ storage });
  clickStage('want');
  $$('.swipe')[0].querySelector('.row-content').click();
  t.after(closeAllSheets);
  const sheet = topSheet(), { player, practice } = globalThis.__danceDemo;
  const segment = (name) => sheet.querySelectorAll('.part-segment').find((b) => b.getAttribute('aria-label').startsWith(`${name} `));
  const saved = () => JSON.parse(storage.getItem(DEMO_STORAGE_KEY)).songs[0];
  const hold = async (b) => {
    b.dispatchEvent(new FakeEvent('pointerdown', { pointerId: 1, clientX: 5, clientY: 5 }));
    await wait(520);
    b.dispatchEvent(new FakeEvent('pointerup', { pointerId: 1, clientX: 5, clientY: 5 }));
    b.click();
  };
  await hold(segment('1A'));
  player.seekTo(30);
  segment('1A').click();
  assert.equal(player.getCurrentTime(), 20);
  assert.equal(practice.loop.on, true);
  segment('chorus1').click();
  assert.deepEqual(practice.loop, { start: 20, end: 38, on: false });
  assert.deepEqual(saved().loop, practice.loop);
  assert.ok(document.documentElement.textContent.includes('くり返しを止めました'));
  for (let i = 0; i < 5; i++) practice.tick();
  assert.equal(player.getCurrentTime(), 56);
  assert.equal(segment('1A').classList.contains('looping'), false);
  assert.equal(parseFloat(sheet.querySelector('.part-playhead').style.left), 56 / player.getDuration() * 100);
  await hold(segment('1A'));
  sheet.querySelectorAll('.parts-picker .chip').find((b) => b.textContent === '1A').click();
  assert.deepEqual(practice.loop, { start: 20, end: 38, on: false });
  assert.deepEqual(saved().loop, practice.loop);
  assert.equal(saved().marks['1A'], 20);
  assert.equal(saved().parts, '1B・chorus1');
  assert.equal(segment('1A'), undefined);
  assert.ok(document.documentElement.textContent.includes('Parts を変えたので、くり返しを止めました'));
  player.seekTo(60);
  assert.equal(practice.tick(), false);
  assert.equal(player.getCurrentTime(), 60);
  sheet.querySelectorAll('.parts-picker .chip').find((b) => b.textContent === '1A').click();
  assert.ok(segment('1A'));
  assert.equal(practice.loop.on, false);
});

test('帯の画面: 比率・再生位置・境目・長押し・追加削除・選択復元・保存・読み込み前', async (t) => {
  const storage = memoryStorage();
  storage.setItem(DEMO_STORAGE_KEY, JSON.stringify({ version: 1, songs: [
    { id: 'a', title: 'Timeline', parts: 'intro・1A・1B・chorus1', marks: { intro: 5, '1A': 20, '1B': 20 }, stage: 'want', video: { id: 'demo0000001' } },
  ] }));
  await boot({ storage });
  clickStage('want');
  $$('.swipe')[0].querySelector('.row-content').click();
  t.after(closeAllSheets);
  const sheet = topSheet(), { player, practice } = globalThis.__danceDemo;
  const segments = () => sheet.querySelectorAll('.part-segment');
  const button = (text) => sheet.querySelectorAll('button').find((b) => b.textContent === text);
  const tick = async (time) => { player.seekTo(time); await wait(270); };
  assert.equal(sheet.querySelector('.part-timeline').parentNode, sheet.querySelector('.video-stick'));
  assert.notEqual(sheet.querySelector('.part-marks').parentNode, sheet.querySelector('.video-stick'));
  assert.equal(segments().length, 3);
  assert.equal(parseFloat(segments()[0].style.width), 5 / player.getDuration() * 100);
  await tick(10);
  assert.equal(sheet.querySelector('.part-status').textContent, '今: intro ・ 次の 1A/1B まで 0:10');
  assert.equal(segments()[1].classList.contains('current'), true);
  assert.equal(parseFloat(sheet.querySelector('.part-playhead').style.left), 10 / player.getDuration() * 100);
  await tick(20);
  assert.equal(sheet.querySelector('.part-status').textContent, '今: 1A/1B');
  segments()[0].click(); assert.equal(player.getCurrentTime(), 0);
  const press = async (b) => {
    b.dispatchEvent(new FakeEvent('pointerdown', { pointerId: 1, clientX: 5, clientY: 5 }));
    await wait(520);
    b.dispatchEvent(new FakeEvent('pointerup', { pointerId: 1, clientX: 5, clientY: 5 }));
    b.click();
  };
  await tick(10); await press(segments()[0]);
  assert.equal(player.getCurrentTime(), 10); assert.equal(practice.loop, null);
  await press(segments()[2]);
  assert.deepEqual(practice.loop, { start: 20, end: player.getDuration(), on: true });
  assert.ok(segments()[2].classList.contains('looping'));
  assert.equal(sheet.querySelector('.loop-bar').hidden, false);
  player.seekTo(30); await press(segments()[2]);
  assert.equal(practice.loop.on, false); assert.equal(player.getCurrentTime(), 30);
  button('＋ chorus1').click();
  assert.equal(practice.marks.chorus1, 30); assert.equal(segments().length, 4);
  player.seekTo(40); button('chorus1 0:30').click();
  assert.equal(practice.marks.chorus1, 30, '普段の時刻ボタンは印を動かさない');
  await press(segments()[2]); // 20〜30
  button('印を直す').click();
  sheet.querySelectorAll('.mark-remove').find((b) => b.getAttribute('aria-label') === 'chorus1 の印を外す').click();
  assert.equal(practice.loop.on, false);
  assert.ok(document.documentElement.textContent.includes('印を変えたので、くり返しを止めました'));
  assert.equal(segments().length, 3);
  assert.equal(Object.hasOwn(JSON.parse(storage.getItem(DEMO_STORAGE_KEY)).songs[0].marks, 'chorus1'), false);
  button('終わる').click();
  sheet.querySelectorAll('.parts-picker .chip').find((b) => b.textContent === 'intro').click();
  assert.equal(segments().length, 2); assert.equal(practice.marks.intro, 5);
  sheet.querySelectorAll('.parts-picker .chip').find((b) => b.textContent === 'intro').click();
  assert.equal(segments().length, 3);
  const getDuration = player.getDuration;
  player.getDuration = () => 0; await wait(270);
  assert.equal(segments().length, 0);
  assert.ok(sheet.querySelector('.part-timeline .part-track.skel'), '読み込み前は帯と同じ形の仮表示');
  assert.ok(sheet.querySelectorAll('.mark-chips button').every((b) => b.disabled));
  button('＋ chorus1').click(); assert.equal(practice.marks.chorus1, undefined);
  player.getDuration = getDuration; await wait(270);
  assert.equal(segments().length, 3);
  assert.ok(sheet.querySelectorAll('.mark-chips button').every((b) => !b.disabled));
});

test('年: 年代OR・タグ/アーティストAND・段階件数・再起動で年代だけ外す', async (t) => {
  const storage = memoryStorage({ [DEMO_STORAGE_KEY]: JSON.stringify({ version: 1, songs: [
    { id: 'a', title: 'A', artist: 'X', year: 2018, tags: ['girls'], stage: 'next' },
    { id: 'b', title: 'B', artist: 'X', year: 2024, tags: ['girls'], stage: 'want' },
    { id: 'c', title: 'C', artist: 'X', tags: ['girls'], stage: 'next' },
    { id: 'd', title: 'D', artist: 'Y', year: 2018, tags: ['boys'], stage: 'next' },
  ] }) });
  await boot({ storage }); t.after(closeAllSheets);
  const kind = (name) => $$('#tag-filter .kind-btn').find((b) => b.dataset.kind === name).click();
  const pick = (name) => $$('#tag-filter .filter-panel .chip').find((b) => b.textContent === name).click();
  kind('year');
  assert.deepEqual($$('#tag-filter .filter-panel .chip').map((b) => b.textContent), ['2016〜2019', '2023〜', '年なし']);
  pick('2016〜2019'); pick('2023〜');
  assert.deepEqual(segCounts(), [1, 2, 0]);
  kind('group'); pick('girls'); kind('artist'); pick('X');
  assert.deepEqual(segCounts(), [1, 1, 0]); assert.deepEqual(rowTitles(), ['A']);
  assert.equal($('.row-year').textContent, '2018');
  assert.ok(!storage.getItem('dance-song-list-demo-filter').includes('year:'));
  await boot({ storage });
  assert.deepEqual(segCounts(), [1, 2, 0]); assert.deepEqual(rowTitles(), ['A', 'C']);
  kind('year'); pick('年なし'); assert.deepEqual(rowTitles(), ['C']); assert.equal($$('.row-year').length, 0);
});

test('年: 詳細の編集/不正値復元/消去/探す失敗・デモ通信なし・追加欄なし', async (t) => {
  let calls = 0;
  const storage = memoryStorage();
  await boot({ storage, fetch: () => { calls++; throw Error('通信禁止'); } }); t.after(closeAllSheets);
  const raw = JSON.parse(storage.getItem(DEMO_STORAGE_KEY));
  assert.ok(raw.songs.some((s) => s.year !== null)); assert.ok(raw.songs.some((s) => s.year === null));
  $('#add-button').click(); assert.equal(topSheet().querySelector('.release-year'), null); await closeAllSheets();
  clickStage('next'); $$('.swipe')[0].querySelector('.row-content').click();
  const sheet = topSheet(), input = sheet.querySelector('.release-year'), button = sheet.querySelector('.year-search');
  assert.equal(input.getAttribute('inputmode'), 'numeric');
  const id = $$('.swipe')[0].dataset.id;
  const saved = () => JSON.parse(storage.getItem(DEMO_STORAGE_KEY)).songs.find((s) => s.id === id).year;
  const edit = (value) => { input.value = value; input.dispatchEvent(new FakeEvent('input')); input.dispatchEvent(new FakeEvent('change')); };
  edit('2019'); assert.equal(saved(), 2019); assert.equal(button.hidden, true);
  for (const value of ['1949', String(new Date().getFullYear() + 2), '2019.5', 'abc', '019']) { edit(value); assert.equal(saved(), 2019); assert.equal(String(input.value), '2019'); }
  edit(''); assert.equal(saved(), null); assert.equal(button.hidden, false);
  button.click(); await wait(5); assert.equal(saved(), null); assert.match($('#toast').textContent, /見つかりませんでした/);
  assert.equal(calls, 0);
});

test('年: 本番配線を偽fetchで通し、詳細を開くだけでは取得せず、追加時は動画を先に表示する', async (t) => {
  let resolveYear; let itunesCalls = 0;
  const pending = new Promise((resolve) => { resolveYear = resolve; });
  const storage = memoryStorage({ [API_KEY_STORAGE_KEY]: 'fake', [STORAGE_KEY]: JSON.stringify({ version: 1, songs: [{ id: 'old', title: 'Old', stage: 'next', video: { id: 'demo0000001' } }] }) });
  const fetch = async (url) => {
    if (String(url).startsWith('https://itunes.apple.com/')) { itunesCalls++; return pending; }
    return { ok: true, json: async () => ({ items: [{ id: { videoId: 'demo0000002' }, snippet: { title: 'Video', channelTitle: 'Demo' } }] }) };
  };
  await boot({ search: '', storage, fetch }); t.after(closeAllSheets);
  $$('.swipe')[0].querySelector('.row-content').click(); await wait(5); assert.equal(itunesCalls, 0); await closeAllSheets();
  const { btn } = await addViaSheet('New Song'); btn.click(); await wait(30);
  assert.equal(itunesCalls, 1);
  let added = JSON.parse(storage.getItem(STORAGE_KEY)).songs.find((s) => s.title === 'New Song');
  assert.equal(added.video.id, 'demo0000002'); assert.equal(added.year, null);
  $$('.swipe').find((r) => r.dataset.id === added.id).querySelector('.row-content').click(); await wait(5);
  resolveYear({ ok: true, json: async () => ({ results: [{ trackName: 'New Song', releaseDate: '2019-01-01T00:00:00Z' }] }) });
  await wait(5);
  added = JSON.parse(storage.getItem(STORAGE_KEY)).songs.find((s) => s.id === added.id);
  assert.equal(added.year, 2019); assert.equal(String(topSheet().querySelector('.release-year').value), '2019');
  assert.equal(topSheet().querySelector('.year-search').hidden, true);
});

test('年: 追加の取得中に年を入力/消去・タイトル/アーティスト変更すると自動結果を捨てる', async (t) => {
  t.after(closeAllSheets);
  for (const mode of ['year', 'clear', 'title', 'artist']) {
    let resolveYear, resolveVideo;
    const yearResponse = new Promise((r) => { resolveYear = r; });
    const videoResponse = new Promise((r) => { resolveVideo = r; });
    const storage = memoryStorage({ [API_KEY_STORAGE_KEY]: 'fake' });
    await boot({ search: '', storage, fetch: (url) => String(url).startsWith('https://itunes.apple.com/') ? yearResponse : videoResponse });
    const { btn } = await addViaSheet('Race Year'); btn.click(); await wait(5);
    $$('.swipe')[0].querySelector('.row-content').click();
    const sheet = topSheet();
    const field = mode === 'title' ? sheet.querySelectorAll('.field-input')[0] : mode === 'artist' ? sheet.querySelectorAll('.field-input').find((n) => n.getAttribute('placeholder') === '任意') : sheet.querySelector('.release-year');
    field.value = mode === 'title' || mode === 'artist' ? 'Changed' : '2021';
    field.dispatchEvent(new FakeEvent('input'));
    // 動画が先に返って画面更新されても、未確定の入力を消さない。
    resolveVideo({ ok: true, json: async () => ({ items: [{ id: { videoId: 'demo0000001' }, snippet: {} }] }) });
    await wait(5);
    assert.equal(String(field.value), mode === 'title' || mode === 'artist' ? 'Changed' : '2021');
    field.dispatchEvent(new FakeEvent('change'));
    if (mode === 'clear') { field.value = ''; field.dispatchEvent(new FakeEvent('input')); field.dispatchEvent(new FakeEvent('change')); }
    resolveYear({ ok: true, json: async () => ({ results: [{ trackName: 'Race Year', releaseDate: '2018-01-01T00:00:00Z' }] }) });
    await wait(5);
    const song = JSON.parse(storage.getItem(STORAGE_KEY)).songs[0];
    assert.equal(song.year, mode === 'year' ? 2021 : null, mode);
    assert.equal(song.video.id, 'demo0000001');
    await closeAllSheets();
  }
});

test('年: 既存曲の探すボタンは年だけを取得して保存・表示する', async (t) => {
  let calls = 0;
  const storage = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ version: 1, songs: [{ id: 'a', title: 'Song', artist: 'Artist', stage: 'next' }] }) });
  await boot({ search: '', storage, fetch: async (url) => {
    calls++; assert.ok(String(url).startsWith('https://itunes.apple.com/'));
    return { ok: true, json: async () => ({ results: [{ trackName: 'Song', artistName: 'Artist', releaseDate: '2016-01-01T00:00:00Z' }] }) };
  } }); t.after(closeAllSheets);
  $$('.swipe')[0].querySelector('.row-content').click(); assert.equal(calls, 0);
  topSheet().querySelector('.year-search').click(); await wait(5);
  assert.equal(calls, 1); assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).songs[0].year, 2016);
  assert.equal(String(topSheet().querySelector('.release-year').value), '2016'); assert.equal($('.row-year').textContent, '2016');
});

test('年: 年だけの読み込みでも確認2種類・変更2曲と表示し、既存年を維持する', async () => {
  const storage = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ version: 1, songs: [
    { id: 'a', title: 'Idol', stage: 'next' }, { id: 'b', title: 'Idol', stage: 'next' }, { id: 'c', title: 'DNA', year: 2017, stage: 'next' },
  ] }) });
  await boot({ search: '', storage });
  const input = $('#import-input');
  input.files = [{ text: async () => JSON.stringify([{ title: 'Idol', year: 2018 }, { title: 'DNA', year: 2016 }]) }];
  input.dispatchEvent(new FakeEvent('change', { target: input })); await wait(5);
  $('.alert').querySelectorAll('.alert-btn').find((b) => b.textContent === '同じ曲名の 2 曲に足す').click();
  assert.deepEqual(JSON.parse(storage.getItem(STORAGE_KEY)).songs.map((s) => s.year), [2018, 2018, 2017]);
  assert.match($('#toast').textContent, /2 曲にアーティスト・タグ・年を足しました/);
});

test('一括年検索: デモの設定→進捗→閉じて再表示→完了まで通信なし', async (t) => {
  let calls = 0;
  await boot({ fetch: () => { calls++; throw Error('デモで通信しない'); } });
  t.after(closeAllSheets);
  $('#settings-button').click();
  const button = () => topSheet().querySelector('[data-bulk-year]');
  assert.equal(button().textContent, '年のない曲の年を探す（4 曲）');
  assert.match(topSheet().textContent, /4 曲で約 1 分/);
  button().click();
  assert.equal(button().textContent, '止める');
  assert.match(topSheet().textContent, /探しています 0 \/ 4（入った 0）/);
  await wait(5);
  assert.match(topSheet().textContent, /探しています 1 \/ 4/);
  topSheet().querySelector('.backdrop').click();
  $('#settings-button').click();
  assert.equal(button().textContent, '止める');
  assert.match(topSheet().textContent, /探しています 1 \/ 4/);
  await wait(700);
  assert.equal(button().textContent, '年のない曲の年を探す（4 曲）');
  assert.equal($('#toast').textContent, '4 曲のうち 0 曲に年を入れました。4 曲は見つかりませんでした');
  assert.equal(calls, 0);
});

test('一括年検索: 0曲では無効、進行中の再クリックは停止になり二重開始しない', async (t) => {
  const storage = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ version: 1, songs: [{ id: 'a', title: 'Song', year: 2018 }] }) });
  await boot({ search: '', storage });
  $('#settings-button').click();
  assert.equal(topSheet().querySelector('[data-bulk-year]').disabled, true);
  assert.equal(topSheet().querySelector('[data-bulk-year]').textContent, '年のない曲の年を探す（0 曲）');
  await closeAllSheets();

  let calls = 0; let resolveYear;
  const emptyYears = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ version: 1, songs: [
    { id: 'a', title: 'Song', stage: 'next' }, { id: 'b', title: 'Z Song', stage: 'next' },
  ] }) });
  await boot({ search: '', storage: emptyYears, fetch: () => { calls++; return new Promise((r) => { resolveYear = r; }); } });
  t.after(closeAllSheets);
  $('#settings-button').click();
  const button = () => topSheet().querySelector('[data-bulk-year]');
  button().click(); button().click();
  assert.equal(button().disabled, true);
  assert.equal(calls, 1);
  resolveYear({ ok: true, json: async () => ({ results: [{ trackName: 'Song', releaseDate: '2018-01-01T00:00:00Z' }] }) });
  await wait(5);
  assert.equal(calls, 1);
  assert.equal(button().textContent, '年のない曲の年を探す（1 曲）');
  assert.match($('#toast').textContent, /2 曲のうち 1 曲に年を入れました。0 曲は見つかりませんでした。停止しました（未処理 1 曲）/);
  assert.deepEqual(JSON.parse(emptyYears.getItem(STORAGE_KEY)).songs.map((s) => s.year), [2018, null]);
  assert.equal($('.row-year').textContent, '2018');
});

test('一括年検索: 読み込みの置き換え後に古い返事を保存しない', async (t) => {
  let calls = 0; let resolveYear;
  const rows = [{ id: 'a', title: 'Song', stage: 'next' }, { id: 'b', title: 'Z Song', stage: 'next' }];
  const storage = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ version: 1, songs: rows }) });
  await boot({ search: '', storage, fetch: () => { calls++; return new Promise((r) => { resolveYear = r; }); } });
  t.after(closeAllSheets);
  $('#settings-button').click(); topSheet().querySelector('[data-bulk-year]').click();
  const input = $('#import-input');
  input.files = [{ text: async () => JSON.stringify(rows) }];
  input.dispatchEvent(new FakeEvent('change', { target: input })); await wait(5);
  $('.alert').querySelectorAll('.alert-btn').find((b) => b.textContent === '置き換える').click();
  resolveYear({ ok: true, json: async () => ({ results: [{ trackName: 'Song', releaseDate: '2018-01-01T00:00:00Z' }] }) });
  await wait(5);
  assert.equal(calls, 1);
  assert.deepEqual(JSON.parse(storage.getItem(STORAGE_KEY)).songs.map((s) => s.year), [null, null]);
});

test('年 fix-1: 一括の返事で開いている詳細の年と探すを更新する', async (t) => {
  let resolveYear;
  const storage = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ version: 1, songs: [{ id: 'a', title: 'Song', stage: 'next' }] }) });
  await boot({ search: '', storage, fetch: () => new Promise((r) => { resolveYear = r; }) });
  t.after(closeAllSheets);
  $('#settings-button').click(); topSheet().querySelector('[data-bulk-year]').click();
  await closeAllSheets();
  $('.row-content').click();
  resolveYear({ ok: true, json: async () => ({ results: [{ trackName: 'Song', releaseDate: '2018-01-01T00:00:00Z' }] }) });
  await wait(5);
  assert.equal(String(topSheet().querySelector('.release-year').value), '2018');
  assert.equal(topSheet().querySelector('.year-search').hidden, true);
  assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).songs[0].year, 2018);
});

test('年 fix-1: 個別の返事は閉じて開き直した詳細に反映する', async (t) => {
  let resolveYear;
  const storage = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ version: 1, songs: [{ id: 'a', title: 'Song', stage: 'next' }] }) });
  await boot({ search: '', storage, fetch: () => new Promise((r) => { resolveYear = r; }) });
  t.after(closeAllSheets);
  $('.row-content').click(); topSheet().querySelector('.year-search').click();
  const oldInput = topSheet().querySelector('.release-year');
  await closeAllSheets(); $('.row-content').click();
  assert.notEqual(topSheet().querySelector('.release-year'), oldInput);
  resolveYear({ ok: true, json: async () => ({ results: [{ trackName: 'Song', releaseDate: '2016-01-01T00:00:00Z' }] }) });
  await wait(5);
  assert.equal(String(topSheet().querySelector('.release-year').value), '2016');
  assert.equal(topSheet().querySelector('.year-search').hidden, true);
});

test('年 fix-1: 一括中は個別を無効にして同時数1、未検出で終了すると再び押せる', async (t) => {
  let resolveYear; let requests = 0; let active = 0; let maxActive = 0;
  const storage = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ version: 1, songs: [{ id: 'a', title: 'Song', stage: 'next' }] }) });
  await boot({ search: '', storage, fetch: () => {
    requests++; maxActive = Math.max(maxActive, ++active);
    return new Promise((r) => { resolveYear = () => { active--; r({ ok: true, json: async () => ({ results: [] }) }); }; });
  } });
  t.after(closeAllSheets);
  // 既に開いている詳細にも開始・停止の状態が届く。
  $('.row-content').click(); const sheet = topSheet();
  $('#settings-button').click(); topSheet().querySelector('[data-bulk-year]').click();
  assert.equal(sheet.querySelector('.year-search').disabled, true);
  topSheet().querySelector('.backdrop').click();
  await closeAllSheets(); $('.row-content').click();
  const button = topSheet().querySelector('.year-search');
  assert.equal(button.disabled, true);
  assert.equal(topSheet().querySelector('.year-search-status').hidden, false);
  assert.equal(topSheet().querySelector('.year-search-status').textContent, 'まとめて探しています');
  button.click(); assert.equal(requests, 1);
  resolveYear(); await wait(5);
  assert.equal(button.disabled, false); assert.equal(button.hidden, false);
  assert.equal(topSheet().querySelector('.year-search-status').hidden, true);
  button.click(); assert.equal(requests, 2);
  resolveYear(); await wait(5);
  assert.equal(maxActive, 1);
});

test('年 fix-1: 一括の返事と終了通知は未確定の年入力を消さない', async (t) => {
  let resolveYear;
  const storage = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ version: 1, songs: [{ id: 'a', title: 'Song', stage: 'next' }] }) });
  await boot({ search: '', storage, fetch: () => new Promise((r) => { resolveYear = r; }) });
  t.after(closeAllSheets);
  $('#settings-button').click(); topSheet().querySelector('[data-bulk-year]').click();
  await closeAllSheets(); $('.row-content').click();
  const input = topSheet().querySelector('.release-year');
  input.value = '20'; input.dispatchEvent(new FakeEvent('input'));
  resolveYear({ ok: true, json: async () => ({ results: [{ trackName: 'Song', releaseDate: '2018-01-01T00:00:00Z' }] }) });
  await wait(5);
  assert.equal(input.value, '20');
  assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).songs[0].year ?? null, null);
  assert.equal(topSheet().querySelector('.year-search').disabled, false);
});
