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

test('速さはつまみの 0.05 刻みでプレーヤーに渡り保存される。実際の速さはプレーヤーが返す値（細かい速さを受けない動画）', () => {
  const clock = manualClock();
  const player = createFakePlayer({ clock });
  // YouTube のように、受け付ける速さの中でいちばん近いものにする
  const allowed = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  let real = 1;
  player.setRate = (r) => { real = allowed.reduce((a, b) => (Math.abs(b - r) < Math.abs(a - r) ? b : a)); };
  player.getRate = () => real;
  const changes = [];
  const song = normalizeSong({ title: 't', rate: 0.8 });
  const p = createPractice({ player, song, onChange: (c) => changes.push(c) });
  p.apply();
  assert.equal(p.rate, 0.8);
  assert.equal(p.actualRate(), 0.75); // 画面には「実際は 0.75」と出せる
  assert.equal(p.setRate(0.8333), true);
  assert.equal(p.rate, 0.85);
  assert.deepEqual(changes.at(-1), { rate: 0.85 });
  assert.equal(p.setRate(3), true);
  assert.equal(p.rate, 1); // 範囲外は 1
  assert.equal(p.setRate('x'), false);
});

test('パートの印: 今の位置を付けて保存し、押すとそこへ飛ぶ。ない印には飛ばない', () => {
  const { player, practice, changes } = setup();
  player.seekTo(32.27);
  assert.equal(practice.setMark('1A'), 32.3);
  assert.deepEqual(changes.at(-1), { marks: { '1A': 32.3 } });
  player.seekTo(90);
  assert.equal(practice.jumpTo('1A'), true);
  assert.equal(Math.round(player.getCurrentTime() * 10) / 10, 32.3);
  assert.equal(practice.jumpTo('コーラス1'), false);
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
