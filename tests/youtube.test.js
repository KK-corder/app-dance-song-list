import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSearchUrl, buildSearchQuery, searchVideos, parseVideoId, decodeEntities, parseSearchResponse, MESSAGES, playerErrorMessage, thumbnailUrl } from '../js/youtube.js';
import { addSongAndSearch, findVideo, chooseVideo } from '../js/actions.js';
import { demoSongs, fakeSearch } from '../js/demo.js';
import { strictFetch, jsonResponse } from './helpers.js';

const KEY = 'TEST_KEY_123';
const okBody = {
  items: [
    { id: { kind: 'youtube#video', videoId: 'AAAAAAAAAA1' }, snippet: { title: 'Song &#39;A&#39; Dance &amp; Practice', channelTitle: 'Studio &quot;X&quot;' } },
    { id: { kind: 'youtube#video', videoId: 'AAAAAAAAAA2' }, snippet: { title: 'Song A mirror', channelTitle: 'Y' } },
    { id: { kind: 'youtube#video', videoId: 'AAAAAAAAAA3' }, snippet: { title: 'Song A tutorial', channelTitle: 'Z' } },
  ],
};

test('検索の URL を組み立てる（q・type・videoEmbeddable・maxResults・part・キー）', () => {
  const u = new URL(buildSearchUrl({ key: KEY, title: 'Midnight Runner', artist: 'Neon Harbor' }));
  assert.equal(u.origin + u.pathname, 'https://www.googleapis.com/youtube/v3/search');
  assert.equal(u.searchParams.get('q'), 'Midnight Runner Neon Harbor choreography');
  assert.equal(u.searchParams.get('type'), 'video');
  assert.equal(u.searchParams.get('videoEmbeddable'), 'true');
  assert.equal(u.searchParams.get('maxResults'), '3');
  assert.equal(u.searchParams.get('part'), 'snippet');
  assert.equal(u.searchParams.get('key'), KEY);
  assert.equal(buildSearchQuery('Blue Hour', ''), 'Blue Hour choreography'); // アーティストは任意
});

test('検索に成功すると 3 本を返す（題の文字参照は文字に戻す）', async () => {
  const f = strictFetch(() => jsonResponse(200, okBody));
  const r = await searchVideos({ key: KEY, title: 'Song A', artist: '', fetchFn: f });
  assert.equal(r.ok, true);
  assert.equal(r.videos.length, 3);
  assert.deepEqual(r.videos[0], { id: 'AAAAAAAAAA1', title: "Song 'A' Dance & Practice", channel: 'Studio "X"' });
  assert.equal(f.calls.length, 1); // this なしで呼ばれた（偽の fetch は this 付きだと投げる）
});

test('fetch を指定しないときも、オブジェクトの持ち物として呼ばない', async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = strictFetch(() => jsonResponse(200, okBody));
  try {
    const r = await searchVideos({ key: KEY, title: 'Song A' });
    assert.equal(r.ok, true);
  } finally {
    globalThis.fetch = orig;
  }
});

test('失敗 1: キーがない → 案内の文。通信はしない', async () => {
  const f = strictFetch(() => { throw new Error('呼ばれてはいけない'); });
  const r = await searchVideos({ key: '', title: 'x', fetchFn: f });
  assert.equal(r.ok, false);
  assert.equal(r.message, '設定に YouTube の API キーを入れると、振り動画を自動で探せます');
  assert.equal(f.calls.length, 0);
});

test('失敗 2: 403 → 回数を使い切ったかキーの設定が違う', async () => {
  const r = await searchVideos({ key: KEY, title: 'x', fetchFn: strictFetch(() => jsonResponse(403, { error: {} })) });
  assert.equal(r.ok, false);
  assert.equal(r.message, '今日は探せる回数を使い切ったか、キーの設定が違います');
});

test('失敗 3: 通信できない → 通信できませんでした', async () => {
  const r = await searchVideos({ key: KEY, title: 'x', fetchFn: strictFetch(() => Promise.reject(new TypeError('Load failed'))) });
  assert.equal(r.ok, false);
  assert.equal(r.message, '通信できませんでした');
});

test('そのほかの失敗（400・500・空の結果）も落ちずに文を返す', async () => {
  assert.equal((await searchVideos({ key: KEY, title: 'x', fetchFn: strictFetch(() => jsonResponse(400, {})) })).message, MESSAGES.badkey);
  assert.match((await searchVideos({ key: KEY, title: 'x', fetchFn: strictFetch(() => jsonResponse(500, {})) })).message, /500/);
  assert.equal((await searchVideos({ key: KEY, title: 'x', fetchFn: strictFetch(() => jsonResponse(200, { items: [] })) })).message, MESSAGES.empty);
});

for (const [name, status, reject, key] of [['キーなし', 200, false, ''], ['403', 403, false, KEY], ['通信できない', 0, true, KEY]]) {
  test(`曲を足すとき、検索が失敗（${name}）しても曲は足される`, async () => {
    const state = { songs: demoSongs() };
    let saved = 0;
    const fetchFn = strictFetch(() => (reject ? Promise.reject(new Error('offline')) : jsonResponse(status, {})));
    const r = await addSongAndSearch(state, { title: 'Brand New', artist: 'Someone' }, {
      search: (song) => searchVideos({ key, title: song.title, artist: song.artist, fetchFn }),
      save: () => { saved += 1; },
    });
    assert.equal(state.songs.length, 13);
    const added = state.songs.find((s) => s.title === 'Brand New');
    assert.ok(added);
    assert.equal(added.stage, 'want');
    assert.equal(added.video, null);
    assert.ok(r.message);
    assert.ok(saved >= 1); // 探す前に保存している
  });
}

test('曲を足すと 1 本目が付き、3 本が候補になる（作り物の検索）', async () => {
  const state = { songs: demoSongs() };
  const r = await addSongAndSearch(state, { title: 'Demo Add', stage: 'next' }, { search: (s) => fakeSearch(s, { delayMs: 0 }) });
  assert.equal(r.message, null);
  const s = state.songs.find((x) => x.title === 'Demo Add');
  assert.equal(s.stage, 'next');
  assert.equal(s.candidates.length, 3);
  assert.deepEqual(s.video, s.candidates[0]);
  // ほかの動画にする（3 本から選び直す）
  const songs = chooseVideo(state.songs, s.id, s.candidates[2]);
  assert.equal(songs.find((x) => x.id === s.id).video.id, s.candidates[2].id);
});

test('本物の検索の答えでも 1 本目が付く', async () => {
  const state = { songs: [] };
  await addSongAndSearch(state, { title: 'Song A' }, { search: (s) => searchVideos({ key: KEY, title: s.title, fetchFn: strictFetch(() => jsonResponse(200, okBody)) }) });
  assert.equal(state.songs[0].video.id, 'AAAAAAAAAA1');
  assert.equal(state.songs[0].candidates.length, 3);
});

test('「振り動画を探す」（findVideo）は押したときだけ探す', async () => {
  const state = { songs: demoSongs() };
  const blue = state.songs.find((s) => s.title === 'Blue Hour');
  assert.equal(blue.video, null);
  let calls = 0;
  const r = await findVideo(state, blue.id, { search: (s) => { calls += 1; return fakeSearch(s, { delayMs: 0 }); } });
  assert.equal(r.ok, true);
  assert.equal(calls, 1);
  assert.ok(state.songs.find((s) => s.id === blue.id).video);
});

test('動画を差し替えると区間は消え、速さと反転は残る', () => {
  const songs = demoSongs();
  const mr = songs.find((s) => s.title === 'Midnight Runner');
  assert.ok(mr.loop);
  const next = chooseVideo(songs, mr.id, { id: 'dQw4w9WgXcQ', title: '', channel: '' });
  const s = next.find((x) => x.id === mr.id);
  assert.equal(s.video.id, 'dQw4w9WgXcQ');
  assert.equal(s.loop, null);
  assert.equal(s.rate, 0.75);
});

test('YouTube の URL 3 形式（watch?v=・youtu.be/・shorts/）から id を取り出す', () => {
  assert.equal(parseVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(parseVideoId('https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=42s'), 'dQw4w9WgXcQ');
  assert.equal(parseVideoId('https://youtu.be/dQw4w9WgXcQ?si=abc'), 'dQw4w9WgXcQ');
  assert.equal(parseVideoId('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(parseVideoId('youtube.com/shorts/dQw4w9WgXcQ?feature=share'), 'dQw4w9WgXcQ');
  assert.equal(parseVideoId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(parseVideoId('https://example.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(parseVideoId('https://www.youtube.com/watch?v=short'), null);
  assert.equal(parseVideoId('not a url'), null);
  assert.equal(parseVideoId(''), null);
});

test('文字参照を戻すが HTML としては解釈しない', () => {
  assert.equal(decodeEntities('&lt;img src=x onerror=alert(1)&gt;'), '<img src=x onerror=alert(1)>');
  assert.equal(decodeEntities('&#x41;&#66;&unknown;'), 'AB&unknown;');
  assert.deepEqual(parseSearchResponse({ items: [{ id: { videoId: 'bad' } }] }), []);
});

test('埋め込めない動画（101・150）の文とサムネイルの URL', () => {
  assert.equal(playerErrorMessage(150), 'この動画は埋め込めません。');
  assert.equal(playerErrorMessage(101), 'この動画は埋め込めません。');
  assert.equal(thumbnailUrl('dQw4w9WgXcQ'), 'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg');
  assert.equal(thumbnailUrl('../x'), null);
});
