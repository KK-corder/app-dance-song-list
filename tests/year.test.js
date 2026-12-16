import test from 'node:test';
import assert from 'node:assert/strict';
import { searchReleaseYear } from '../js/itunes.js';
import { normalizeSong, normalizeYear, parseYearInput, applyFill, countFillTargets, buildExport, parseImport, applyImport, hasAllTags, YEAR_PREFIX } from '../js/model.js';
import { addSongAndSearch, findYear, touchYearSearch } from '../js/actions.js';
import { strictFetch } from './helpers.js';

const result = (trackName, artistName, year) => ({ trackName, artistName, releaseDate: `${year}-01-01T00:00:00Z` });
const lookup = (title, artist, results) => searchReleaseYear({ title, artist, fetchFn: strictFetch(async (url) => {
  const u = new URL(url);
  assert.equal(u.origin, 'https://itunes.apple.com');
  assert.deepEqual([...u.searchParams.keys()], ['term', 'entity', 'limit', 'country']);
  assert.equal(u.searchParams.get('term'), `${title} ${artist}`.trim());
  assert.equal(u.searchParams.get('entity'), 'song');
  assert.equal(u.searchParams.get('limit'), '10');
  assert.equal(u.searchParams.get('country'), 'JP');
  return { ok: true, json: async () => ({ results }) };
}) });

test('iTunes: 曲名必須・アーティスト一致必須・いちばん古い年', async () => {
  const rows = [result('Dynamite', 'BTS', 2022), result('Dynamite', 'BTS', 2020), result('Dynamite', 'Other', 2010)];
  assert.equal(await lookup('Dynamite', 'BTS', rows), 2020);
  assert.equal(await lookup('Dynamite', 'Missing', rows), null);
  assert.equal(await lookup('Dynamite', '', rows), 2010);
  assert.equal(await lookup('Another', '', rows), null);
  assert.equal(await lookup('Song', 'Jung Kook', [result('Song', 'Jung Kook & Latto', 2023)]), 2023);
  assert.equal(await lookup('Song', 'NCT U', [result('Song', 'nct u', 2020), result('Song', 'NCT 127', 2016)]), 2020);
  assert.equal(await lookup('Song', 'NCT U', [result('Song', 'NCT 127', 2016)]), null);
});

test('iTunes: 指定された末尾だけを外す・全角英数と大小文字', async () => {
  for (const suffix of [' (feat. X)', ' (ft. X)', ' (with X)', ' [feat. X]', ' - Japanese ver.', ' (Japanese ver.)', ' - English ver.', ' (English Version)', ' (Inst.)', ' (Instrumental)', ' - Remix', ' (Steve Aoki Remix)', ' (Sped Up)']) {
    assert.equal(await lookup(' Mic Drop ', '', [result('ＭＩＣ Drop' + suffix, 'BTS', 2017)]), 2017, suffix);
  }
  assert.equal(await lookup('Dynamite', '', [result('Dynamite (feat. X)', 'BTS', 2020)]), 2020);
  for (const [a, b] of [['Butter', 'Butterfly'], ['Love (Part 2)', 'Love'], ['2.0', '2.0 - Live']]) assert.equal(await lookup(a, '', [result(b, 'Artist', 2020)]), null);
});

test('iTunes: throw・JSON不正・HTTP失敗・不正日付・時間切れはnull', async () => {
  for (const fetchFn of [async () => { throw Error('offline'); }, async () => ({ ok: false }), async () => ({ ok: true, json: async () => { throw Error('json'); } }), async () => ({ ok: true, json: async () => null }), async () => ({ ok: true, json: async () => ({ results: {} }) })]) {
    assert.equal(await searchReleaseYear({ title: 'Song', fetchFn }), null);
  }
  assert.equal(await lookup('Song', '', [null, {}, { trackName: 'Song', releaseDate: 'wrong' }]), null);
  let signal;
  assert.equal(await searchReleaseYear({ title: 'Song', timeoutMs: 5, fetchFn: async (url, opts) => { signal = opts.signal; return new Promise(() => {}); } }), null);
  assert.equal(signal.aborted, true);
  assert.equal(await searchReleaseYear({ title: 'Song', timeoutMs: 5, fetchFn: async () => ({ ok: true, json: () => new Promise(() => {}) }) }), null);
});

test('year正規化と詳細入力: 全境界値', () => {
  const max = new Date().getFullYear() + 1;
  for (const [value, expected] of [[undefined, null], [null, null], ['2019', 2019], [2019, 2019], [1950, 1950], [max, max], [max + 1, null], [1949, null], [1800, null], [3000, null], ['abc', null], ['', null], [2019.5, null], ['2019.5', null], [true, null], [[], null]]) {
    assert.equal(normalizeYear(value), expected);
    assert.equal(normalizeSong({ title: 'Song', year: value }).year, expected);
  }
  for (const [input, expected] of [['', null], ['2019', 2019], ['1950', 1950], [String(max), max], [String(max + 1), undefined], ['1949', undefined], ['2019.5', undefined], ['abc', undefined], ['019', undefined], ['02019', undefined], [' 2019 ', undefined]]) assert.equal(parseYearInput(input), expected, input);
});

test('補完: 年のみの行・既存年維持・F-8の確認2種類/変更2曲・往復', () => {
  const songs = [{ id: 'a', title: 'Idol' }, { id: 'b', title: 'Idol' }, { id: 'c', title: 'DNA', year: 2017 }].map((s) => normalizeSong(s));
  const imported = parseImport(JSON.stringify([{ title: 'Idol', year: '2018' }, { title: 'DNA', year: 2016 }])).songs;
  assert.equal(countFillTargets(songs, imported), 2);
  const filled = applyFill(songs, imported);
  assert.equal(filled.filled, 2);
  assert.deepEqual(filled.songs.map((s) => s.year), [2018, 2018, 2017]);
  assert.equal(applyFill(songs, [{ title: 'Idol', year: 1800 }]).filled, 0);
  const restored = applyImport([], parseImport(JSON.stringify(buildExport(filled.songs))).songs, 'replace');
  assert.deepEqual(restored.map((s) => s.year), [2018, 2018, 2017]);
});

const video = { id: 'demo0000001', title: 'Video', channel: 'Demo' };
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };
test('追加: 年失敗でも保存・動画が付く、年待ちでも追加が終わる', async () => {
  for (const searchYear of [async () => null, async () => { throw Error('offline'); }]) {
    const state = { songs: [] }; const saves = [];
    const added = await addSongAndSearch(state, { title: 'Song' }, { search: async () => ({ ok: true, videos: [video] }), searchYear, save: (songs) => saves.push(songs) });
    assert.equal(added.song.video.id, video.id); assert.equal(added.song.year, null); assert.ok(saves.length >= 2);
  }
  const state = { songs: [] }; const wait = deferred();
  const added = await addSongAndSearch(state, { title: 'Song' }, { search: async () => ({ ok: true, videos: [video] }), searchYear: (song) => searchReleaseYear({ ...song, timeoutMs: 5, fetchFn: () => wait.promise }) });
  assert.equal(added.song.video.id, video.id); assert.equal(added.song.year, null);
});

test('取得中の手入力・入れて消す・タイトル/アーティスト変更・削除で年を捨てる', async () => {
  for (const action of [
    (s, id) => { touchYearSearch(s, id); s.songs[0] = { ...s.songs[0], year: 2021 }; },
    (s, id) => { touchYearSearch(s, id); s.songs[0] = { ...s.songs[0], year: 2021 }; s.songs[0] = { ...s.songs[0], year: null }; },
    (s) => { s.songs[0] = { ...s.songs[0], title: 'Changed' }; },
    (s) => { s.songs[0] = { ...s.songs[0], artist: 'Changed' }; },
    (s, id) => { touchYearSearch(s, id); },
    (s) => { s.songs = []; },
  ]) {
    const state = { songs: [normalizeSong({ id: 'a', title: 'Song' })] }; const d = deferred();
    const pending = findYear(state, 'a', { searchYear: () => d.promise });
    action(state, 'a'); const expected = state.songs[0]?.year;
    d.resolve(2019); assert.equal(await pending, null); assert.equal(state.songs[0]?.year, expected);
  }
});

test('追加後に年が入る・保存と更新通知・動画と他の変更を維持', async () => {
  const state = { songs: [] }; const d = deferred(); let notified = 0;
  const added = await addSongAndSearch(state, { title: 'Song' }, { searchYear: () => d.promise, search: async () => ({ ok: true, videos: [video] }), onYear: () => { notified++; } });
  state.songs[0] = { ...state.songs[0], note: 'keep' };
  d.resolve(2019); await new Promise((r) => setTimeout(r, 0));
  assert.equal(state.songs[0].year, 2019); assert.equal(state.songs[0].note, 'keep'); assert.equal(state.songs[0].video.id, added.song.video.id); assert.equal(notified, 1);
});

test('年代: OR・タグとはAND・年なし・境界', () => {
  const picked = [YEAR_PREFIX + '2016〜2019', YEAR_PREFIX + '2023〜', 'girls'];
  const songs = [2015, 2016, 2019, 2020, 2022, 2023, null].map((year) => ({ year, tags: ['girls'] }));
  assert.deepEqual(songs.filter((s) => hasAllTags(s, picked)).map((s) => s.year), [2016, 2019, 2023]);
  assert.equal(hasAllTags({ year: 2019, tags: ['boys'] }, picked), false);
  assert.deepEqual(songs.filter((s) => hasAllTags(s, [YEAR_PREFIX + '年なし'])).map((s) => s.year), [null]);
});
