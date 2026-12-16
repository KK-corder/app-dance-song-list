import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeSongs, STORAGE_KEY, API_KEY_STORAGE_KEY, STAGE_IDS, normalizeSong, parseStored, serializeStored, songsInStage,
  matchesQuery, countByStage, createSong, setStage, moveStage, reorderInStage, updateSong, removeSong,
  buildExport, exportFileName, parseImport, applyImport, parseTags, normalizePostUrl, formatTime,
  stageLabel, nextStage, MY_VIDEO_THUMB_MAX,
  joinParts, splitParts, knownArtists,
  practicedLabel, tagList, hasAllTags, applyFill, countFillTargets,
  kindOf, tagsByKind, artistList, ARTIST_PREFIX, NO_TAG, shortParts, sortByArtist,
} from '../js/model.js';
import { createStore } from '../js/storage.js';
import { demoSongs } from '../js/demo.js';
import { memoryStorage } from './helpers.js';

const NOW = '2026-12-07T10:00:00.000Z';
let n = 0;
const makeId = () => `id-${++n}`;

test('保存キーは dance-song-list-v1 のまま', () => {
  assert.equal(STORAGE_KEY, 'dance-song-list-v1');
  assert.deepEqual(STAGE_IDS, ['want', 'next', 'posted']);
});

test('旧い形（rate・loop・postUrl のない曲）を読んでも落ちず、既定値が入る', () => {
  const raw = JSON.stringify({ version: 1, songs: [{ id: 'a', title: '古い曲', stage: 'next', order: 0 }] });
  const { songs, corrupt } = parseStored(raw, { now: NOW });
  assert.equal(corrupt, false);
  assert.equal(songs.length, 1);
  const s = songs[0];
  assert.equal(s.rate, 1);
  assert.equal(s.mirror, false);
  assert.equal(s.loop, null);
  assert.equal(s.postUrl, '');
  assert.equal(s.video, null);
  assert.deepEqual(s.candidates, []);
  assert.deepEqual(s.tags, []);
  assert.equal(s.artist, '');
  assert.equal(s.createdAt, NOW);
});

test('取り込み用の最小の形（title と stage だけ）を補って読む', () => {
  const r = parseImport(JSON.stringify({ songs: [{ title: 'Song A', stage: 'next' }, { title: 'Song B', stage: 'want' }, { title: 'Song C' }] }), { now: NOW, makeId });
  assert.equal(r.ok, true);
  assert.equal(r.songs.length, 3);
  assert.equal(r.skipped, 0);
  assert.equal(r.songs[2].stage, 'want'); // 段階がなければ「やりたい」
  assert.deepEqual(r.counts, { want: 2, next: 1, posted: 0 });
  for (const s of r.songs) {
    assert.ok(s.id);
    assert.equal(s.rate, 1);
    assert.equal(s.loop, null);
  }
});

test('形の合わない行は飛ばし、飛ばした数を返す', () => {
  const r = parseImport(JSON.stringify({ songs: [
    { title: 'OK', stage: 'posted' },
    { title: '', stage: 'want' },
    { stage: 'want' },
    { title: '段階が変', stage: 'someday' },
    'ただの文字',
    null,
    [1, 2],
  ] }), { now: NOW, makeId });
  assert.equal(r.ok, true);
  assert.equal(r.songs.length, 1);
  assert.equal(r.skipped, 6);
});

test('JSON でないもの・songs のないものは読み込まない', () => {
  assert.equal(parseImport('not json').ok, false);
  assert.equal(parseImport('{"foo":1}').ok, false);
});

test('値の補い: 速さは 0.25〜2 の範囲・区間は終わり > 始め・投稿 URL は https:// だけ', () => {
  const s = normalizeSong({ title: 't', stage: 'filmed', rate: 2.5, loop: { start: 10, end: 5, on: true }, postUrl: 'javascript:alert(1)' }, { now: NOW, makeId });
  assert.equal(s.rate, 1);
  assert.equal(s.loop, null);
  assert.equal(s.postUrl, '');
  const t = normalizeSong({ title: 't', stage: 'filmed', rate: 0.75, loop: { start: 3, end: 9.5, on: true }, postUrl: 'https://example.com/v/1' }, { now: NOW, makeId });
  assert.equal(t.rate, 0.75);
  assert.deepEqual(t.loop, { start: 3, end: 9.5, on: true });
  assert.equal(t.postUrl, 'https://example.com/v/1');
  assert.equal(normalizePostUrl('http://example.com'), '');
  assert.equal(normalizeSong({ title: 't', loop: { start: 4, end: 4 } }).loop, null);
});

test('動画は 11 文字の id のものだけ残す', () => {
  const s = normalizeSong({ title: 't', video: { id: 'abc', title: 'x' }, candidates: [{ id: 'dQw4w9WgXcQ', title: 'ok', channel: 'c' }, { id: '<img>' }] });
  assert.equal(s.video, null);
  assert.equal(s.candidates.length, 1);
});

test('タグは配列でも文字（、や , 区切り）でも読み、【】を外す', () => {
  assert.deepEqual(parseTags('スタジオ、Choreo, 【mobHP】 スタジオ'), ['スタジオ', 'Choreo', 'mobHP']);
  assert.deepEqual(parseTags(['a', ' b ', 3, 'a']), ['a', 'b']);
  assert.deepEqual(parseTags('new school、old  school, hiphop'), ['new school', 'old school', 'hiphop'], '空白を含むタグは切らない');
});

test('段階ごとの数と、検索（曲名・パート・タグ・メモ）', () => {
  const songs = demoSongs(NOW);
  const counts = countByStage(songs);
  for (const id of STAGE_IDS) assert.equal(counts[id], songsInStage(songs, id).length);
  assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), 12);
  const find = (q) => songs.filter((s) => matchesQuery(s, q)).map((s) => s.title);
  assert.deepEqual(find('midnight'), ['Midnight Runner']); // 曲名（大文字小文字を区別しない）
  assert.deepEqual(find('break'), ['Gravity Waltz']); // やるパート
  assert.ok(find('hiphop').includes('Lemon Soda Skies')); // タグ
  assert.deepEqual(find('撮り直す'), ['Static Bloom']); // メモ
  assert.deepEqual(find('house chorus').sort(), ['Gravity Waltz', 'Paper Lantern Parade']); // 2 語は両方
  const filtered = countByStage(songs, 'house');
  assert.equal(Object.values(filtered).reduce((a, b) => a + b, 0), find('house').length);
});

test('次の段階へ・前の段階へ。動かした曲は移った先の最後に入り、再読み込みしても残る', () => {
  const storage = memoryStorage();
  const store = createStore({ storage, key: STORAGE_KEY });
  let songs = demoSongs(NOW);
  const id = songsInStage(songs, 'next')[0].id;
  songs = moveStage(songs, id, 1, NOW);
  assert.equal(songs.find((s) => s.id === id).stage, 'posted');
  const prac = songsInStage(songs, 'posted');
  assert.equal(prac[prac.length - 1].id, id);
  assert.deepEqual(songsInStage(songs, 'next').map((s) => s.order), [0, 1, 2, 3, 4, 5]); // 抜けた所を詰める
  store.save(songs);
  const reloaded = createStore({ storage, key: STORAGE_KEY }).load();
  assert.equal(reloaded.songs.find((s) => s.id === id).stage, 'posted');
  // 右スワイプで戻す
  const back = moveStage(reloaded.songs, id, -1, NOW);
  assert.equal(back.find((s) => s.id === id).stage, 'next');
  // 端では動かない
  const posted = songsInStage(songs, 'posted')[0].id;
  assert.equal(moveStage(songs, posted, 1, NOW), songs);
  assert.equal(nextStage('next'), 'posted'); // 3 つの段階: 候補 → 次のスタジオ → 投稿済み
  const want = songsInStage(songs, 'want')[0].id;
  assert.equal(moveStage(songs, want, -1, NOW), songs);
});

test('段階の中の並べ替えが保存され、再読み込み後も残る', () => {
  const storage = memoryStorage();
  const store = createStore({ storage, key: STORAGE_KEY });
  let songs = demoSongs(NOW);
  const before = songsInStage(songs, 'want').map((s) => s.title);
  songs = reorderInStage(songs, 'want', 0, 2);
  const after = songsInStage(songs, 'want').map((s) => s.title);
  assert.deepEqual(after, [before[1], before[2], before[0]]);
  // ほかの段階は変わらない
  assert.deepEqual(songsInStage(songs, 'next').map((s) => s.title), songsInStage(demoSongs(NOW), 'next').map((s) => s.title));
  store.save(songs);
  const reloaded = createStore({ storage, key: STORAGE_KEY }).load().songs;
  assert.deepEqual(songsInStage(reloaded, 'want').map((s) => s.title), after);
});

test('曲を足す（既定は「やりたい」の最後）・同じ曲名を 2 回足してもよい', () => {
  let songs = demoSongs(NOW);
  const a = createSong(songs, { title: 'New Song', artist: 'X' }, { now: NOW, makeId });
  songs = [...songs, a];
  const b = createSong(songs, { title: 'New Song', artist: 'X' }, { now: NOW, makeId });
  songs = [...songs, b];
  assert.equal(a.stage, 'want');
  assert.notEqual(a.id, b.id);
  const want = songsInStage(songs, 'want');
  assert.deepEqual(want.slice(-2).map((s) => s.id), [a.id, b.id]);
});

test('詳細で段階を選ぶ・曲名を空にはできない・削除', () => {
  let songs = demoSongs(NOW);
  const id = songs[0].id;
  songs = setStage(songs, id, 'posted', NOW);
  assert.equal(songs.find((s) => s.id === id).stage, 'posted');
  const same = updateSong(songs, id, { title: '   ' }, NOW);
  assert.equal(same.find((s) => s.id === id).title, songs.find((s) => s.id === id).title);
  songs = removeSong(songs, id);
  assert.equal(songs.length, 11);
});

test('書き出した JSON に API キーが入っていない', () => {
  const storage = memoryStorage();
  const store = createStore({ storage, key: STORAGE_KEY });
  const secret = 'AIzaSyTEST-not-a-real-key-1234567890';
  store.setApiKey(secret);
  const songs = demoSongs(NOW);
  store.save(songs);
  const loaded = store.load().songs;
  const out = JSON.stringify(buildExport(loaded, NOW));
  assert.ok(!out.includes(secret));
  assert.ok(!/apikey|api_key|"key"/i.test(out));
  // 保存の本体にもキーは入らない（キーは別の保存キー）
  assert.ok(!storage.getItem(STORAGE_KEY).includes(secret));
  assert.equal(storage.getItem(API_KEY_STORAGE_KEY), secret);
  const data = JSON.parse(out);
  assert.equal(data.version, 1);
  assert.equal(data.exportedAt, NOW);
  assert.equal(data.songs.length, 12);
  assert.deepEqual(Object.keys(data.songs[0]).sort(), ['artist', 'candidates', 'createdAt', 'id', 'loop', 'mirror', 'note', 'order', 'parts', 'postUrl', 'myVideo', 'marks', 'practicedAt', 'rate', 'stage', 'tags', 'title', 'updatedAt', 'video', 'year'].sort());
});

test('書き出し→読み込みで同じ曲に戻る', () => {
  const songs = demoSongs(NOW);
  const r = parseImport(JSON.stringify(buildExport(songs, NOW)), { now: NOW });
  assert.equal(r.ok, true);
  assert.deepEqual(r.songs, songs);
});

test('読み込み「追加する」は今の曲を残して後ろに足し、id がぶつかれば付け替える', () => {
  const existing = demoSongs(NOW);
  const r = parseImport(JSON.stringify({ songs: [{ id: 'demo-1', title: '取り込み 1', stage: 'want' }, { title: '取り込み 2', stage: 'next' }] }), { now: NOW, makeId });
  const merged = applyImport(existing, r.songs, 'add', { makeId });
  assert.equal(merged.length, 14);
  assert.equal(new Set(merged.map((s) => s.id)).size, 14);
  assert.equal(merged.find((s) => s.id === 'demo-1').title, existing[0].title); // 元の曲は変わらない
  const want = songsInStage(merged, 'want');
  assert.equal(want[want.length - 1].title, '取り込み 1');
  const next = songsInStage(merged, 'next');
  assert.equal(next[next.length - 1].title, '取り込み 2');
});

test('読み込み「置き換える」は今の曲を全部入れ替える', () => {
  const existing = demoSongs(NOW);
  const r = parseImport(JSON.stringify({ songs: [{ title: 'Only', stage: 'filmed' }] }), { now: NOW, makeId });
  const replaced = applyImport(existing, r.songs, 'replace');
  assert.equal(replaced.length, 1);
  assert.equal(replaced[0].title, 'Only');
});

test('壊れた保存の中身は空から始め、元の文字は別のキーに残す', () => {
  const storage = memoryStorage({ [STORAGE_KEY]: '{oops' });
  const r = createStore({ storage, key: STORAGE_KEY }).load();
  assert.equal(r.ok, true);
  assert.equal(r.corrupt, true);
  assert.deepEqual(r.songs, []);
  assert.equal(storage.getItem(`${STORAGE_KEY}-unreadable-backup`), '{oops');
});

test('保存の形は { version: 1, songs }', () => {
  const data = JSON.parse(serializeStored(demoSongs(NOW)));
  assert.equal(data.version, 1);
  assert.equal(data.songs.length, 12);
});

test('ファイル名と時刻の表示', () => {
  assert.equal(exportFileName(new Date(2026, 11, 7, 9, 0)), 'dance-song-list-2026-12-07.json');
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(101.9), '1:41');
  assert.equal(formatTime(-3), '0:00');
});

test('同じ id の曲が 2 つあれば、2 つ目に新しい id を付ける（どちらも残す）', () => {
  const { songs, skipped } = normalizeSongs([
    { id: 'dup', title: 'A', stage: 'want' },
    { id: 'dup', title: 'B', stage: 'want' },
    { id: 'other', title: 'C', stage: 'next' },
  ], { now: NOW, makeId: () => 'fresh-id' });
  assert.equal(skipped, 0);
  assert.deepEqual(songs.map((s) => [s.id, s.title]), [['dup', 'A'], ['fresh-id', 'B'], ['other', 'C']]);
});

test('前の形の「練習中」「撮った」の曲は「次のスタジオ」に入り、もとの次やるのあとに 練習中 → 撮った の順で並ぶ', () => {
  const raw = JSON.stringify({ version: 1, songs: [
    { id: 'f', title: '撮った曲', stage: 'filmed', order: 0 },
    { id: 'p2', title: '練習中 2', stage: 'practicing', order: 1 },
    { id: 'n', title: '次やる曲', stage: 'next', order: 0 },
    { id: 'p1', title: '練習中 1', stage: 'practicing', order: 0 },
    { id: 'w', title: '候補の曲', stage: 'want', order: 0 },
  ] });
  const { songs } = parseStored(raw, { now: NOW });
  assert.equal(songs.length, 5);
  assert.deepEqual(songsInStage(songs, 'next').map((s) => s.id), ['n', 'p1', 'p2', 'f']);
  assert.deepEqual(songsInStage(songs, 'next').map((s) => s.order), [0, 1, 2, 3]);
  assert.equal(stageLabel('want'), 'wish');
  assert.equal(stageLabel('next'), 'next');
  // 取り込みのファイルでも同じ
  const r = parseImport(JSON.stringify({ songs: [{ title: 'A', stage: 'filmed' }] }), { now: NOW, makeId });
  assert.equal(r.songs[0].stage, 'next');
});

test('撮った動画の 1 コマは JPEG の data URL で上限以下のものだけ残り、書き出し→読み込みで戻る', () => {
  const thumb = 'data:image/jpeg;base64,' + 'A'.repeat(1000);
  const ok = normalizeSong({ title: 't', stage: 'next', myVideo: { thumb, duration: 42.37, name: 'IMG_0001.MOV', addedAt: NOW } });
  assert.deepEqual(ok.myVideo, { thumb, duration: 42.4, name: 'IMG_0001.MOV', addedAt: NOW });
  for (const bad of [
    { thumb: 'data:image/png;base64,AAAA' },
    { thumb: 'javascript:alert(1)' },
    { thumb: 'data:image/jpeg;base64,' + 'A'.repeat(MY_VIDEO_THUMB_MAX) },
    { thumb: 'data:image/jpeg;base64,AA"><img' },
    'x', null,
  ]) assert.equal(normalizeSong({ title: 't', stage: 'next', myVideo: bad }).myVideo, null, JSON.stringify(bad).slice(0, 40));
  const back = parseImport(JSON.stringify(buildExport([ok], NOW)), { now: NOW });
  assert.deepEqual(back.songs[0].myVideo, ok.myVideo);
});

test('やるパートは選択肢の順に並び、選択肢にない前の文字は後ろに残る。アーティストの候補は多い順', () => {
  assert.equal(joinParts(['chorus1', '1A']), '1A・chorus1');
  // 前のカタカナの名前は今の名前に直る（やるパートとパートの印の両方）。空白を含む名前は切らない
  const old = normalizeSong({ title: 't', parts: 'ラストコーラス・イントロ・ダンスブレイク', marks: { イントロ: 3, コーラス1: 40, Cメロ: 90 } });
  assert.equal(old.parts, 'intro・dance break・last chorus');
  assert.deepEqual(old.marks, { intro: 3, chorus1: 40, bridge: 90 });
  assert.deepEqual(splitParts('dance break・last chorus'), ['dance break', 'last chorus']);
  assert.equal(shortParts('intro・1A・chorus1・chorus2・bridge・dance break・last chorus・outro'), 'In・1A・C1・C2・Br・DB・LC・Out');
  const sorted = sortByArtist([
    { title: 'Zeta', artist: 'riize' }, { title: 'b', artist: '' }, { title: 'Alpha', artist: 'RIIZE' },
    { title: 'Song', artist: 'aespa' }, { title: 'a', artist: '' }, { title: 'X', artist: 'NCT 127' },
  ]);
  assert.deepEqual(sorted.map((s) => s.title), ['Song', 'X', 'Alpha', 'Zeta', 'a', 'b'], 'アーティスト順（大小文字は同じ）→ 曲名順、アーティストなしは最後');
  assert.equal(joinParts('サビだけ・1A'), '1A・サビだけ');
  assert.deepEqual(splitParts('1A・ chorus1、1A'), ['1A', 'chorus1']);
  assert.equal(normalizeSong({ title: 't', parts: 'chorus1・1A' }).parts, '1A・chorus1');
  const songs = [
    { artist: 'B', updatedAt: '2026-12-01' }, { artist: 'A', updatedAt: '2026-12-02' },
    { artist: 'B', updatedAt: '2026-12-03' }, { artist: '', updatedAt: '2026-12-04' }, { artist: 'C', updatedAt: '2026-12-05' },
  ];
  assert.deepEqual(knownArtists(songs), ['B', 'C', 'A']);
  assert.deepEqual(knownArtists(songs, 1), ['B']);
});

test('パートの印は名前と秒だけ残し、書き出し→読み込みで戻る', () => {
  const s = normalizeSong({ title: 't', marks: { '1A': 32.27, '': 3, 'chorus1': -1, x: 'a', ['長'.repeat(21)]: 4 } });
  assert.deepEqual(s.marks, { '1A': 32.3 });
  assert.deepEqual(normalizeSong({ title: 't', marks: [1, 2] }).marks, {});
  const back = parseImport(JSON.stringify(buildExport([s], NOW)), { now: NOW });
  assert.deepEqual(back.songs[0].marks, { '1A': 32.3 });
});

test('最後に練習した日: 前の形は空、今日・昨日・n 日前の言い方、書き出し→読み込みで戻る', () => {
  assert.equal(normalizeSong({ title: 't' }).practicedAt, '');
  const now = new Date('2026-12-08T21:00:00+09:00');
  assert.equal(practicedLabel('', now), '');
  assert.equal(practicedLabel('2026-12-08T08:00:00+09:00', now), '今日練習');
  assert.equal(practicedLabel('2026-12-07T23:30:00+09:00', now), '昨日練習');
  assert.equal(practicedLabel('2026-12-05T10:00:00+09:00', now), '3 日前に練習');
  const s = normalizeSong({ title: 't', practicedAt: '2026-12-05T10:00:00.000Z' });
  const back = parseImport(JSON.stringify(buildExport([s], NOW)), { now: NOW });
  assert.equal(back.songs[0].practicedAt, '2026-12-05T10:00:00.000Z');
});

test('タグで絞る: 種類の順（グループ・世代・ジャンル・思い出・そのほか）。同じ種類はどれか、種類どうしは全部。アーティストでも絞れる', () => {
  const songs = [
    normalizeSong({ title: 'a', artist: 'NCT', tags: ['Choreo', 'boys', 'kofu-fes', '4th'] }),
    normalizeSong({ title: 'b', artist: 'RIIZE', tags: ['Choreo', 'girls', 'hiphop'] }),
    normalizeSong({ title: 'c', tags: ['girls', 'house', '自分の'] }),
  ];
  const kinds = { 自分の: 'memory' };
  assert.deepEqual(tagList(songs, kinds), ['girls', 'boys', '4th', 'hiphop', 'house', 'kofu-fes', '自分の', 'Choreo']);
  assert.equal(kindOf('自分の', kinds), 'memory');
  assert.equal(kindOf('自分の'), 'other');
  assert.equal(kindOf('floor'), 'genre');
  const pick = (p) => songs.filter((s) => hasAllTags(s, p, kinds)).map((s) => s.title);
  assert.deepEqual(pick(['girls']), ['b', 'c']);
  assert.deepEqual(pick(['girls', 'boys']), ['a', 'b', 'c'], '同じ種類はどれか');
  assert.deepEqual(pick(['girls', 'hiphop']), ['b'], '種類どうしは全部');
  assert.deepEqual(pick(['hiphop', 'house']), ['b', 'c']);
  assert.deepEqual(pick([ARTIST_PREFIX + 'NCT', ARTIST_PREFIX + 'RIIZE']), ['a', 'b']);
  assert.deepEqual(pick([ARTIST_PREFIX + 'RIIZE', 'girls']), ['b']);
  assert.deepEqual(pick([NO_TAG]), []);
  assert.equal(pick([]).length, 3);
  assert.deepEqual(artistList(songs), ['NCT', 'RIIZE']);
  const byKind = tagsByKind(songs, kinds);
  assert.deepEqual(byKind.gen, ['1st', '2nd', '3rd', '4th', '5th']);
  assert.ok(byKind.memory.includes('自分の') && byKind.memory.includes('mob'));
  assert.deepEqual(byKind.other, ['Choreo']);
});

test('タグの種類は書き出しに入り、読み込みで戻る（形の違うものは捨てる）', () => {
  const out = buildExport([normalizeSong({ title: 't', tags: ['x'] })], NOW, { x: 'genre', y: 'artist', z: 'nope' });
  assert.deepEqual(out.tagKinds, { x: 'genre' });
  assert.deepEqual(parseImport(JSON.stringify(out)).tagKinds, { x: 'genre' });
  assert.deepEqual(parseImport(JSON.stringify({ songs: [] })).tagKinds, {});
  // アーティストのグループ・世代も同じく書き出しに入る（候補にない値は捨てる）
  const ex = buildExport([], NOW, {}, { RIIZE: { group: 'boys', gen: '5th' }, X: { group: 'nope', gen: '9th' } });
  assert.deepEqual(ex.artistInfo, { RIIZE: { group: 'boys', gen: '5th' } });
  assert.deepEqual(parseImport(JSON.stringify(ex)).artistInfo, { RIIZE: { group: 'boys', gen: '5th' } });
});

test('同じ曲名に足す: アーティストは空のときだけ・タグは足す・ほかは変えない・曲は増えない', () => {
  const mine = [
    normalizeSong({ id: '1', title: 'Super shy', stage: 'next', tags: ['Choreo'], note: 'メモ', parts: '1A' }),
    normalizeSong({ id: '2', title: 'Run', artist: '自分で入れた', stage: 'want' }),
    normalizeSong({ id: '3', title: 'Other', stage: 'want' }),
  ];
  const fill = parseImport(JSON.stringify({ songs: [
    { title: ' super shy ', artist: 'NewJeans', tags: ['girls'] },
    { title: 'Run', artist: '別の人', tags: ['boys'] },
    { title: 'Not in list', artist: 'X', tags: ['girls'] },
  ] })).songs;
  assert.equal(countFillTargets(mine, fill), 2);
  const { songs, filled } = applyFill(mine, fill, NOW);
  assert.equal(filled, 2);
  assert.equal(songs.length, 3);
  assert.deepEqual(songs[0], { ...mine[0], artist: 'NewJeans', tags: ['Choreo', 'girls'], updatedAt: NOW });
  assert.equal(songs[1].artist, '自分で入れた');
  assert.deepEqual(songs[1].tags, ['boys']);
  assert.equal(songs[2], mine[2]);
  assert.equal(applyFill(songs, fill, NOW).filled, 0, 'もう一度やっても変わらない');
});
