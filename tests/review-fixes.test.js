import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSong, parseImport, updateSong, STORAGE_KEY } from '../js/model.js';
import { createStore } from '../js/storage.js';
import { findVideo, chooseVideo } from '../js/actions.js';
import { parseVideoId } from '../js/youtube.js';
import { memoryStorage } from './helpers.js';

for (const stage of [42, [], ['next'], {}, { toString: null }, true]) {
  test(`不正な stage ${JSON.stringify(stage)} の行だけを飛ばし、保存と取り込みの正常な曲を残す`, () => {
    const songs = Array.from({ length: 95 }, (_, i) => ({ id: `s${i}`, title: `曲${i}`, stage: 'next' }));
    songs.splice(40, 0, { id: 'bad', title: '不正な段階', stage });
    const raw = JSON.stringify({ version: 1, songs });
    const storage = memoryStorage({ [STORAGE_KEY]: raw });
    const loaded = createStore({ storage, key: STORAGE_KEY }).load();
    const imported = parseImport(raw);
    assert.equal(loaded.ok, true);
    assert.equal(imported.ok, true);
    assert.equal(imported.skipped, 1);
    for (const result of [loaded, imported]) {
      assert.deepEqual(result.songs.map((s) => s.id), songs.filter((s) => s.id !== 'bad').map((s) => s.id));
    }
    assert.equal(storage.getItem(STORAGE_KEY), raw);
  });
}

for (const mode of ['候補', 'URL', '元の動画へ戻す', '動画を変えない']) {
  test(`検索待ちの間に${mode}: 手動選択と区間を保護する`, async () => {
    const original = { id: 'AAAAAAAAAA1', title: '元', channel: '' };
    const state = { songs: [normalizeSong({ id: 'race', title: '曲', video: original })] };
    let finish;
    let saved;
    const pending = findVideo(state, 'race', {
      search: () => new Promise((resolve) => { finish = resolve; }),
      save: (songs) => { saved = songs; },
    });
    if (mode !== '動画を変えない') {
      const id = mode === 'URL' ? parseVideoId('https://youtu.be/BBBBBBBBBB2') : 'BBBBBBBBBB2';
      state.songs = chooseVideo(state.songs, 'race', { id, title: '手動', channel: '' });
      if (mode === '元の動画へ戻す') state.songs = chooseVideo(state.songs, 'race', original);
    }
    const loop = { start: 10, end: 20, on: true };
    state.songs = updateSong(state.songs, 'race', { loop, note: '検索中の編集' });
    const selected = state.songs[0].video;
    const videos = [{ id: 'CCCCCCCCCC3', title: '検索結果', channel: '' }];
    finish({ ok: true, videos });
    assert.equal((await pending).ok, true);
    assert.deepEqual(saved[0].video, mode === '動画を変えない' ? videos[0] : selected);
    assert.deepEqual(saved[0].loop, mode === '動画を変えない' ? null : loop);
    assert.deepEqual(saved[0].candidates, videos);
    assert.equal(saved[0].note, '検索中の編集');
  });
}
