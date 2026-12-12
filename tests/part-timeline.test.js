import test from 'node:test';
import assert from 'node:assert/strict';
import { partSegments, partPosition, matchesPartLoop, filterArtists, normalizeArtistQuery, normalizeSong, updateSong, buildExport, parseImport } from '../js/model.js';
import { createPractice } from '../js/practice.js';
import { bindPartPress } from '../js/gesture.js';
import { createFakeDocument, FakeEvent } from './fake-dom.js';

const parts = 'intro・1A・1B・chorus1・outro';
test('帯: 時刻順・名前のない先頭・動画終端・無効な印・同時刻の順序とまとめ', () => {
  const s = partSegments(parts, { outro: 150, chorus1: 70, '1B': 20, '1A': 20.03, intro: 5 }, 100);
  assert.deepEqual(s, [
    { parts: [], start: 0, end: 5 }, { parts: ['intro'], start: 5, end: 20 },
    { parts: ['1A', '1B'], start: 20, end: 70 }, { parts: ['chorus1'], start: 70, end: 100 },
  ]);
  assert.deepEqual(partSegments(parts, {}, 100), []);
  for (const duration of [0, NaN, Infinity]) assert.deepEqual(partSegments(parts, { intro: 0 }, duration), []);
  for (const time of [99.95, 100, 150]) assert.deepEqual(partSegments(parts, { intro: time }, 100), []);
  assert.equal(partSegments(parts, { intro: 0, '1A': 0 }, 100).length, 1);
  assert.equal(partSegments(parts, { intro: 0, '1A': 0.05 }, 100).length, 2);
  assert.equal(partSegments(parts, { intro: 20.05, '1A': 20.1 }, 100).length, 3);
  assert.equal(matchesPartLoop({ on: true, start: 20.05, end: 100.05 }, { parts: ['1A'], start: 20, end: 100 }), true);
  assert.deepEqual(partSegments('1A', { intro: 5, '1A': 20 }, 100).map((s) => s.parts), [[], ['1A']]);
  assert.equal(partSegments('intro・1A', { intro: 5, '1A': 20 }, 100)[1].start, 5);
});

test('再生位置: 印の前・区間の中・境目・最後・終端', () => {
  const s = partSegments('intro・1A', { intro: 5, '1A': 20 }, 100);
  for (const [time, current, next, remaining] of [[0, [], ['intro'], 5], [5, ['intro'], ['1A'], 15], [8, ['intro'], ['1A'], 12], [20, ['1A'], null, null], [100, ['1A'], null, null]]) {
    const r = partPosition(s, time);
    assert.deepEqual([r.current.parts, r.next?.parts ?? null, r.remaining], [current, next, remaining]);
  }
  assert.deepEqual(partPosition([], 0), { current: null, next: null, remaining: null });
});

function practiceSetup(patch = {}) {
  let time = 0, duration = 100, seeks = [];
  let song = normalizeSong({ title: 'Test', parts, ...patch });
  const messages = [];
  const player = { getCurrentTime: () => time, getDuration: () => duration, seekTo: (t) => { time = t; seeks.push(t); } };
  const practice = createPractice({ player, song, onChange: (patch) => { song = updateSong([song], song.id, patch)[0]; }, onMessage: (m) => messages.push(m) });
  return { practice, messages, seeks, getSong: () => song, at: (t) => { time = t; }, duration: (d) => { duration = d; } };
}

test('パートくり返しは帯と共通: 20〜150 の印でも20〜100、再操作で解除・非選択は不可', () => {
  const { practice: p, seeks } = practiceSetup({ marks: { '1A': 20, '1B': 20, outro: 150 } });
  assert.equal(p.loopPart('1B').ok, true);
  assert.deepEqual(p.loop, { start: 20, end: 100, on: true });
  assert.ok(matchesPartLoop(p.loop, p.segments()[1]));
  assert.equal(p.loopPart('1A').on, false);
  assert.deepEqual(seeks, [20]);
  p.setParts('outro');
  assert.equal(p.loopPart('1A').ok, false);
  assert.deepEqual(p.segments(), []);
  p.setParts(parts);
  assert.equal(p.segments()[1].start, 20);
  assert.equal(p.loopPart('outro').ok, false);
});

test('追加・移動・削除でパートくり返しが崩れた場合だけ解除し通知、保存と書き出し読み込み', () => {
  for (const action of ['add', 'move', 'remove']) {
    const x = practiceSetup({ marks: { '1A': 20, chorus1: 60 } });
    x.practice.loopPart('1A');
    x.at(40);
    if (action === 'remove') x.practice.removeMark('chorus1');
    else x.practice.setMark(action === 'add' ? '1B' : 'chorus1');
    assert.equal(x.practice.loop.on, false, action);
    assert.deepEqual(x.messages, ['印を変えたので、くり返しを止めました']);
    const imported = parseImport(JSON.stringify(buildExport([x.getSong()])));
    assert.deepEqual(imported.songs[0].marks, x.practice.marks);
    assert.deepEqual(imported.songs[0].loop, x.practice.loop);
    assert.equal(imported.songs[0].marks.chorus1, action === 'remove' ? undefined : action === 'move' ? 40 : 60);
  }
  const x = practiceSetup({ marks: { '1A': 20 }, loop: { start: 3, end: 8, on: true } });
  x.at(10); x.practice.setMark('intro'); x.practice.removeMark('1A');
  assert.deepEqual(x.practice.loop, { start: 3, end: 8, on: true });
  assert.deepEqual(x.messages, []);
  x.duration(0); x.at(0);
  assert.equal(x.practice.setMark('intro'), null);
  assert.equal(x.practice.removeMark('intro'), false);
  assert.deepEqual(x.practice.marks, { intro: 10 });
});

test('帯へ移動: 範囲外なら停止・範囲内なら継続し、手動範囲と無名区間にも適用する', () => {
  for (const loop of [{ start: 20, end: 38, on: true }, { start: 10, end: 56, on: true }]) {
    for (const start of [0, 20, 38, 56]) {
      const x = practiceSetup({ marks: { '1A': 20, '1B': 38, chorus1: 56 }, loop });
      const inside = start >= loop.start && start < loop.end;
      x.practice.seekSegment(start);
      assert.deepEqual(x.practice.loop, { ...loop, on: inside });
      assert.deepEqual(x.messages, inside ? [] : ['くり返しを止めました']);
      assert.deepEqual(x.getSong().loop, x.practice.loop);
      for (let i = 0; i < 5; i++) assert.equal(x.practice.tick(), false);
      assert.deepEqual(x.seeks, [start]);
    }
  }
});

test('Parts変更: 消えたパート範囲は停止・保存し、印は保持して選び直すと復元する', () => {
  for (const next of ['1B・chorus1', '1A・chorus1', '']) {
    const x = practiceSetup({ parts: '1A・1B・chorus1', marks: { '1A': 20, '1B': 60 } });
    x.practice.loopPart('1A');
    x.practice.setParts(next);
    assert.deepEqual(x.practice.loop, { start: 20, end: 60, on: false });
    assert.deepEqual(x.getSong().loop, x.practice.loop);
    assert.deepEqual(x.messages, ['Parts を変えたので、くり返しを止めました']);
    assert.deepEqual(x.getSong().marks, { '1A': 20, '1B': 60 });
    x.at(60);
    assert.equal(x.practice.tick(), false);
    assert.deepEqual(x.seeks, [20]);
    x.practice.setParts('1A・1B・chorus1');
    assert.deepEqual(x.practice.segments()[1], { parts: ['1A'], start: 20, end: 60 });
    assert.equal(x.practice.loop.on, false);
    assert.equal(x.messages.length, 1);
  }
});

test('Parts変更: 同じ範囲・手動範囲・停止済みのくり返しは変更しない', () => {
  for (const [loop, next] of [
    [{ start: 20, end: 60, on: true }, '1A・1B'],
    [{ start: 20, end: 60, on: true }, parts],
    [{ start: 3, end: 8, on: true }, '1B'],
    [{ start: 20, end: 60, on: false }, '1B'],
  ]) {
    const x = practiceSetup({ marks: { '1A': 20, '1B': 60 }, loop });
    x.practice.setParts(next);
    assert.deepEqual(x.practice.loop, loop);
    assert.deepEqual(x.messages, []);
  }
});

test('アーティスト: 部分一致・NFKC・大小・空白・かな・先頭優先・元の順・0件・空欄', () => {
  const names = ['X TWICE', 'TWICE', 'TWICE Band', 'テスト'];
  for (const q of ['tw', 'wice', 'ｔｗｉｃｅ', 'Twi ce']) assert.ok(filterArtists(names, q).includes('TWICE'));
  assert.deepEqual(filterArtists(names, 'tw'), ['TWICE', 'TWICE Band', 'X TWICE']);
  assert.deepEqual(filterArtists(names, 'てす'), ['テスト']);
  assert.deepEqual(filterArtists(names, '無'), []);
  assert.deepEqual(filterArtists(names, ''), names);
  assert.equal(normalizeArtistQuery(' Ａ B　Ｃ '), 'abc');
});

test('偽DOM: 500ms長押しと解除、互換clickで飛ばない、10px・cancelで操作しない、無名区間', () => {
  const doc = createFakeDocument(), button = doc.createElement('button');
  doc.body.append(button);
  const x = practiceSetup({ marks: { '1A': 20 } });
  let pending;
  bindPartPress(button, { tap: () => x.seeks.push('tap'), hold: () => x.practice.loopPart('1A'),
    schedule: (fn, ms) => { assert.equal(ms, 500); pending = fn; return 1; }, cancel: () => { pending = null; } });
  const event = (type, dx = 0) => button.dispatchEvent(new FakeEvent(type, { pointerId: 1, clientX: dx, clientY: 0, button: 0 }));
  event('pointerdown'); pending(); event('pointerup'); button.click();
  assert.deepEqual(x.seeks, [20]); assert.equal(x.practice.loop.on, true);
  event('pointerdown'); pending(); event('pointerup'); button.click();
  assert.equal(x.practice.loop.on, false); assert.deepEqual(x.seeks, [20]);
  for (const action of ['pointermove', 'pointercancel']) {
    event('pointerdown'); event(action, 10); assert.equal(pending, null); event('pointerup', 10); button.click();
    assert.deepEqual(x.seeks, [20]);
  }
  event('pointerdown'); event('pointerup'); button.click();
  assert.deepEqual(x.seeks, [20, 'tap']);
  const blank = doc.createElement('button'); doc.body.append(blank);
  let count = 0;
  bindPartPress(blank, { tap: () => { count++; }, hold: () => {}, schedule: (fn) => { pending = fn; return 1; }, cancel: () => {} });
  blank.dispatchEvent(new FakeEvent('pointerdown', { pointerId: 1, clientX: 0, clientY: 0 }));
  pending(); blank.dispatchEvent(new FakeEvent('pointerup', { pointerId: 1, clientX: 0, clientY: 0 })); blank.click();
  assert.equal(count, 0);
});
