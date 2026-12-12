import test from 'node:test';
import assert from 'node:assert/strict';
import { createPractice, setLoopPoint } from '../js/practice.js';
import { createFakePlayer } from '../js/player.js';
import { updateSong, normalizeSong, STORAGE_KEY } from '../js/model.js';
import { createStore } from '../js/storage.js';
import { manualClock, memoryStorage } from './helpers.js';

function setup(songPatch = {}, duration = 180) {
  const clock = manualClock();
  const player = createFakePlayer({ duration, clock });
  let songs = [normalizeSong({ id: 's1', title: 'Test', stage: 'practicing', video: { id: 'demo0000001', title: 'v', channel: 'c' }, ...songPatch })];
  const changes = [];
  const practice = createPractice({
    player,
    song: songs[0],
    onChange: (patch) => { changes.push(patch); songs = updateSong(songs, 's1', patch); },
  });
  practice.apply();
  return { clock, player, practice, changes, getSong: () => songs[0] };
}

test('5 秒戻す・5 秒送る・再生と一時停止が作り物のプレーヤーに伝わる', () => {
  const { clock, player, practice } = setup();
  practice.togglePlay();
  assert.equal(player.isPlaying(), true);
  clock.advance(20);
  assert.equal(Math.round(player.getCurrentTime()), 20);
  practice.back();
  assert.equal(Math.round(player.getCurrentTime()), 15);
  practice.forward();
  practice.forward();
  assert.equal(Math.round(player.getCurrentTime()), 25);
  practice.togglePlay();
  assert.equal(player.isPlaying(), false);
  // 0 より前・長さより後には行かない
  player.seekTo(2);
  practice.back();
  assert.equal(player.getCurrentTime(), 0);
  player.seekTo(178);
  practice.forward();
  assert.equal(player.getCurrentTime(), 180);
  assert.deepEqual(player.calls.filter((c) => c[0] === 'seekTo').map((c) => c[1]).slice(0, 3), [15, 20, 25]);
});

test('速さ 4 つが伝わり、時刻の進みも変わる', () => {
  const { clock, player, practice, changes } = setup();
  for (const r of [0.5, 0.75, 1, 1.25]) {
    assert.equal(practice.setRate(r), true);
    assert.equal(player.getRate(), r);
  }
  practice.setRate(0.5);
  player.play();
  clock.advance(10);
  assert.equal(player.getCurrentTime(), 5);
  assert.deepEqual(changes.filter((c) => 'rate' in c).map((c) => c.rate), [0.5, 0.75, 1, 1.25, 0.5]);
});

test('速さは 6 つの選択肢のどれか。前に保存した細かい速さは近い選択肢にそろう。範囲外は 1', () => {
  const clock = manualClock();
  const player = createFakePlayer({ clock });
  const changes = [];
  const p = createPractice({ player, song: normalizeSong({ title: 't', rate: 0.85 }), onChange: (c) => changes.push(c) });
  p.apply();
  assert.equal(p.rate, 0.75);
  assert.equal(player.getRate(), 0.75);
  assert.equal(p.setRate(1.25), true);
  assert.deepEqual(changes.at(-1), { rate: 1.25 });
  assert.equal(p.setRate(3), true);
  assert.equal(p.rate, 1);
  assert.equal(p.setRate('x'), false);
});

test('パートの印: 今の位置を付けて保存し、押すとそこへ飛ぶ。ない印には飛ばない', () => {
  const { player, practice, changes } = setup({ parts: '1A' });
  player.seekTo(32.27);
  assert.equal(practice.setMark('1A'), 32.3);
  assert.deepEqual(changes.at(-1), { marks: { '1A': 32.3 } });
  player.seekTo(90);
  assert.equal(practice.jumpTo('1A'), true);
  assert.equal(Math.round(player.getCurrentTime() * 10) / 10, 32.3);
  assert.equal(practice.jumpTo('chorus1'), false);
  assert.equal(practice.setMark(''), null);
});

test('左右反転が伝わる', () => {
  const { player, practice, changes } = setup();
  practice.setMirror(true);
  assert.equal(player.getMirror(), true);
  practice.setMirror(false);
  assert.equal(player.getMirror(), false);
  assert.deepEqual(changes.map((c) => c.mirror), [true, false]);
});

test('区間のくり返し: ここから・ここまで・スイッチで、終わりを過ぎると始めへ戻る', () => {
  const { clock, player, practice } = setup();
  player.seekTo(30);
  assert.equal(practice.mark('start').saved, false);
  player.seekTo(40);
  const r = practice.mark('end');
  assert.equal(r.saved, true);
  assert.deepEqual(practice.loop, { start: 30, end: 40, on: false });
  assert.equal(practice.setLoopOn(true).ok, true);
  assert.equal(player.getCurrentTime(), 30); // 区間の外にいたので始めへ
  player.play();
  clock.advance(9);
  assert.equal(practice.tick(), false);
  clock.advance(1.5);
  assert.equal(practice.tick(), true);
  assert.equal(player.getCurrentTime(), 30);
  // スイッチを切るとくり返さない
  practice.setLoopOn(false);
  clock.advance(15);
  assert.equal(practice.tick(), false);
  assert.ok(player.getCurrentTime() > 40);
});

test('区間がまだないときはスイッチを入れられない', () => {
  const { practice } = setup();
  const r = practice.setLoopOn(true);
  assert.equal(r.ok, false);
  assert.ok(r.message);
});

test('終わりが始めより前・同じなら保存しない。長さを超えた終わりは長さに合わせる', () => {
  const { player, practice, changes } = setup({}, 100);
  player.seekTo(50);
  practice.mark('start');
  player.seekTo(50);
  const same = practice.mark('end');
  assert.equal(same.saved, false);
  assert.ok(same.message);
  player.seekTo(20);
  assert.equal(practice.mark('end').saved, false);
  assert.equal(practice.loop, null);
  assert.equal(changes.length, 0);
  const r = setLoopPoint({ loop: null, draft: { start: 50, end: null }, which: 'end', time: 130, duration: 100 });
  assert.equal(r.saved, true);
  assert.deepEqual(r.loop, { start: 50, end: 100, on: false });
});

test('区間の終わりが動画の終わりでも、くり返しで止まらない', () => {
  const { clock, player, practice } = setup({}, 60);
  player.seekTo(50);
  practice.mark('start');
  player.seekTo(60);
  practice.mark('end');
  practice.setLoopOn(true);
  player.play();
  clock.advance(15); // 終わりまで行って止まる
  assert.equal(player.isEnded(), true);
  practice.tick();
  assert.equal(player.getCurrentTime(), 50);
  assert.equal(player.isPlaying(), true);
});

test('速さ・反転・区間は曲ごとに保存され、閉じて開き直すと戻る', () => {
  const storage = memoryStorage();
  const store = createStore({ storage, key: STORAGE_KEY });
  const { player, practice, getSong } = setup();
  practice.setRate(0.75);
  practice.setMirror(true);
  player.seekTo(12);
  practice.mark('start');
  player.seekTo(34.5);
  practice.mark('end');
  practice.setLoopOn(true);
  store.save([getSong()]);
  // 閉じて開き直す（新しいプレーヤー）
  const reopened = createStore({ storage, key: STORAGE_KEY }).load().songs[0];
  const player2 = createFakePlayer({ clock: manualClock() });
  const p2 = createPractice({ player: player2, song: reopened });
  p2.apply();
  assert.equal(player2.getRate(), 0.75);
  assert.equal(player2.getMirror(), true);
  assert.deepEqual(p2.loop, { start: 12, end: 34.5, on: true });
  assert.equal(p2.rate, 0.75);
  assert.equal(p2.mirror, true);
  assert.deepEqual(p2.draft, { start: 12, end: 34.5 });
});

test('パートをくり返す: 印から次の印まで（なければ終わりまで）を区間にしてくり返しを入れる', () => {
  const { player, practice, changes } = setup({ parts: 'intro・1A・chorus1' }, 180);
  player.seekTo(30); practice.setMark('1A');
  player.seekTo(62); practice.setMark('chorus1');
  player.seekTo(10); practice.setMark('intro');
  player.seekTo(100);
  let r = practice.loopPart('1A');
  assert.deepEqual([r.ok, r.start, r.end], [true, 30, 62]);
  assert.deepEqual(practice.loop, { start: 30, end: 62, on: true });
  assert.deepEqual(changes.at(-1), { loop: { start: 30, end: 62, on: true } });
  assert.equal(Math.round(player.getCurrentTime()), 30);
  r = practice.loopPart('chorus1');
  assert.deepEqual([r.start, r.end], [62, 180]); // 次の印がなければ動画の終わり
  assert.equal(practice.loopPart('2A').ok, false);
});

test('復元した区間 50〜90 秒は、長さ 60 秒の終端で 50 秒へ戻って再生し、保存値は変えない', () => {
  const loop = { start: 50, end: 90, on: true };
  const { clock, player, practice, changes, getSong } = setup({ loop }, 60);
  player.seekTo(50);
  player.play();
  clock.advance(9);
  assert.equal(practice.tick(), false);
  clock.advance(1);
  assert.equal(player.isEnded(), true);
  assert.equal(practice.tick(), true);
  assert.equal(player.getCurrentTime(), 50);
  assert.equal(player.isPlaying(), true);
  assert.deepEqual(practice.loop, loop);
  assert.deepEqual(getSong().loop, loop);
  assert.deepEqual(changes, []);
});
