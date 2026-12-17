import test from 'node:test';
import assert from 'node:assert/strict';
import { createBulkYearSearch, touchYearSearch, YEAR_SEARCH_INTERVAL_MS } from '../js/actions.js';
import { normalizeSong } from '../js/model.js';

const song = (id, extra = {}) => normalizeSong({ id, title: id, stage: 'want', ...extra });
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };

test('一括: 年なしだけを段階・一覧順に直列で検索し、間に3000ms待ち、逐次保存する', async () => {
  const state = { songs: [song('done', { stage: 'posted' }), song('z', { artist: 'B', order: 0 }), song('known', { year: 2001 }), song('next', { stage: 'next' }), song('a', { artist: 'A', order: 10 })] };
  const events = []; const saved = []; const updates = [];
  let active = 0;
  const bulk = createBulkYearSearch(state, {
    searchYear: async (s) => {
      assert.equal(active++, 0);
      events.push(s.id);
      await Promise.resolve();
      active--;
      if (s.id === 'next') throw Error('offline');
      return s.id === 'z' ? null : 2018;
    },
    wait: async (ms) => { assert.equal(active, 0); events.push(ms); },
    save: (songs) => saved.push(songs.map((s) => s.year)),
    onYear: (id) => updates.push(id),
  });
  const running = bulk.start();
  assert.equal(await bulk.start(), null, '二重開始しない');
  const result = await running;
  assert.equal(YEAR_SEARCH_INTERVAL_MS, 3000);
  assert.deepEqual(events, ['a', 3000, 'z', 3000, 'next', 3000, 'done']);
  assert.deepEqual(result, { running: false, stopping: false, total: 4, processed: 4, found: 2, missing: 2, skipped: 0 });
  assert.equal(saved.length, 2);
  assert.deepEqual(updates, ['a', 'done']);
  assert.equal(saved[0][0], null, '次の成功を待たずに保存');
  assert.equal(state.songs.find((s) => s.id === 'known').year, 2001);
});

test('一括: 検索中の停止は今の1曲を保存してから止める', async () => {
  const state = { songs: [song('a'), song('b')] }; const d = deferred(); const calls = [];
  const bulk = createBulkYearSearch(state, { searchYear: (s) => { calls.push(s.id); return d.promise; }, wait: () => assert.fail('停止後は待たない') });
  const running = bulk.start(); bulk.stop();
  assert.equal(bulk.snapshot().running, true);
  d.resolve(2020); const result = await running;
  assert.deepEqual(calls, ['a']);
  assert.equal(result.found, 1); assert.equal(result.processed, 1); assert.equal(result.stopping, true);
  assert.equal(state.songs[0].year, 2020);
});

test('一括: 待機中の停止は次を検索しない', async () => {
  const state = { songs: [song('a'), song('b')] }; const d = deferred(); const entered = deferred(); const calls = [];
  const bulk = createBulkYearSearch(state, {
    searchYear: async (s) => { calls.push(s.id); return null; },
    wait: () => { entered.resolve(); return d.promise; },
  });
  const running = bulk.start(); await entered.promise; bulk.stop(); d.resolve(); await running;
  assert.deepEqual(calls, ['a']);
});

test('一括: 手入力した年・削除した曲は飛ばし、段階変更は保存できる', async () => {
  const state = { songs: [song('a'), song('b'), song('c'), song('d')] }; const d = deferred(); const calls = [];
  const bulk = createBulkYearSearch(state, { searchYear: (s) => { calls.push(s.id); return d.promise; }, wait: async () => {} });
  const running = bulk.start();
  state.songs = state.songs.filter((s) => s.id !== 'c').map((s) => ({ ...s, ...(s.id === 'a' ? { stage: 'posted' } : s.id === 'b' ? { year: 2022 } : {}) }));
  d.resolve(2019); const result = await running;
  assert.deepEqual(calls, ['a', 'd']); assert.equal(result.skipped, 2); assert.equal(result.found, 2);
  assert.equal(state.songs.find((s) => s.id === 'a').year, 2019);
  assert.equal(state.songs.find((s) => s.id === 'b').year, 2022);
});

test('一括: 検索中の年・曲名・アーティストの変更はfindYearの競合保護を使う', async () => {
  for (const patch of [{ year: 2021 }, { year: null }, { title: 'Changed' }, { artist: 'Changed' }]) {
    const state = { songs: [song('a')] }; const d = deferred();
    const bulk = createBulkYearSearch(state, { searchYear: () => d.promise });
    const running = bulk.start(); touchYearSearch(state, 'a'); state.songs[0] = { ...state.songs[0], ...patch };
    d.resolve(2019); const result = await running;
    assert.equal(result.found, 0); assert.equal(state.songs[0].year, patch.year ?? null);
  }
});

test('一括: 置き換えは同じid・同じ曲名でも検索結果を捨て、次へ進まない', async () => {
  const state = { songs: [song('a'), song('b')] }; const d = deferred(); const calls = []; let saves = 0;
  const bulk = createBulkYearSearch(state, { searchYear: (s) => { calls.push(s.id); return d.promise; }, save: () => saves++ });
  const running = bulk.start(); bulk.beforeReplace(); state.songs = [song('a'), song('b')];
  d.resolve(2019); await running;
  assert.deepEqual(calls, ['a']); assert.equal(saves, 0);
  assert.deepEqual(state.songs.map((s) => s.year), [null, null]);
});

test('一括: 待機中の手入力は上書きせず、再実行は残りだけを探す', async () => {
  const state = { songs: [song('a'), song('b')] }; const calls = [];
  const bulk = createBulkYearSearch(state, {
    searchYear: async (s) => { calls.push(s.id); return 2019; },
    wait: async () => { state.songs[1] = { ...state.songs[1], year: 2021 }; },
  });
  const result = await bulk.start();
  assert.equal(result.skipped, 1); assert.deepEqual(calls, ['a']);
  state.songs.push(song('c'));
  await bulk.start(); assert.deepEqual(calls, ['a', 'c']);
});
