import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyGesture, settleSwipe, clampSwipe, dropIndex } from '../js/gesture.js';

test('横の動きがはっきり大きいときだけスワイプにする', () => {
  assert.equal(classifyGesture(3, 2), 'pending');
  assert.equal(classifyGesture(-30, 5), 'horizontal');
  assert.equal(classifyGesture(30, 25), 'vertical'); // 斜めは縦のスクロールに譲る
  assert.equal(classifyGesture(2, 40), 'vertical');
});

test('離したとき、十分に動いていれば開いたままにする', () => {
  const w = { leftWidth: 92, rightWidth: 172 };
  assert.deepEqual(settleSwipe(-100, w), { open: 'right', offset: -172 });
  assert.deepEqual(settleSwipe(-30, w), { open: null, offset: 0 });
  assert.deepEqual(settleSwipe(60, w), { open: 'left', offset: 92 });
  // 最初の段階（前がない）では右スワイプで開かない
  assert.deepEqual(settleSwipe(120, { leftWidth: 0, rightWidth: 172 }), { open: null, offset: 0 });
  assert.equal(clampSwipe(500, { leftWidth: 0, rightWidth: 80 }), 0);
  assert.equal(clampSwipe(-500, { leftWidth: 0, rightWidth: 80 }), -104);
});

test('並べ替えの落ちる位置', () => {
  assert.equal(dropIndex(0, 130, 54, 5), 2);
  assert.equal(dropIndex(3, -500, 54, 5), 0);
  assert.equal(dropIndex(1, 1000, 54, 5), 4);
  assert.equal(dropIndex(2, 10, 54, 5), 2);
});
