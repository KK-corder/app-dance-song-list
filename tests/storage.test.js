import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, safeLocalStorage, brokenStorage, maskKey } from '../js/storage.js';
import { STORAGE_KEY, DEMO_STORAGE_KEY } from '../js/model.js';
import { demoSongs } from '../js/demo.js';
import { memoryStorage } from './helpers.js';

test('localStorage が例外を投げても、読み込み・保存・キーの操作が落ちない', () => {
  const store = createStore({ storage: brokenStorage, key: STORAGE_KEY });
  const r = store.load();
  assert.equal(r.ok, false); // 画面は「保存できません」を出す
  assert.deepEqual(r.songs, []);
  assert.equal(store.save(demoSongs()), false);
  assert.equal(store.getApiKey(), '');
  assert.equal(store.setApiKey('x'), false);
});

test('保存先がない（null）ときも落ちない', () => {
  const store = createStore({ storage: null, key: STORAGE_KEY });
  assert.equal(store.load().ok, false);
  assert.equal(store.save([]), false);
});

test('window.localStorage を触るだけで例外になる環境では null を返す', () => {
  const win = {};
  Object.defineProperty(win, 'localStorage', { get() { throw new Error('SecurityError'); } });
  assert.equal(safeLocalStorage(win), null);
  assert.equal(safeLocalStorage({ localStorage: brokenStorage }), null);
  const ok = memoryStorage();
  assert.equal(safeLocalStorage({ localStorage: ok }), ok);
});

test('デモは別のキーに保存し、本物のデータを読まない・書かない', () => {
  const real = JSON.stringify({ version: 1, songs: [{ id: 'r', title: '本物の曲', stage: 'want' }] });
  const storage = memoryStorage({ [STORAGE_KEY]: real });
  const demo = createStore({ storage, key: DEMO_STORAGE_KEY, apiKeyKey: 'dance-song-list-demo-youtube-key' });
  const r = demo.load();
  assert.equal(r.empty, true);
  assert.deepEqual(r.songs, []);
  demo.save(demoSongs());
  assert.equal(storage.getItem(STORAGE_KEY), real);
  assert.equal(DEMO_STORAGE_KEY === STORAGE_KEY, false);
});

test('API キーは伏せ字で出す', () => {
  assert.equal(maskKey('AIzaSyABCDEFGHIJKLMNOP1234'), 'AIza••••••••1234');
  assert.equal(maskKey('short'), '•••••');
  assert.equal(maskKey(''), '');
});
