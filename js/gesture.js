// スワイプとドラッグの判定（DOM を使わない）

// 縦のスクロールとぶつからないよう、横の動きがはっきり大きいときだけスワイプにする
export function classifyGesture(dx, dy, threshold = 10) {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax < threshold && ay < threshold) return 'pending';
  if (ax > ay * 1.5 && ax >= threshold) return 'horizontal';
  return 'vertical';
}

// 指を離したとき、行を開いたままにするか。dx は最後の位置（開いている幅を含む）
// leftWidth: 右にスワイプしたとき出る幅（前の段階へ）、rightWidth: 左にスワイプしたとき出る幅
export function settleSwipe(dx, { leftWidth, rightWidth }) {
  if (dx < 0 && rightWidth > 0 && -dx > rightWidth * 0.4) return { open: 'right', offset: -rightWidth };
  if (dx > 0 && leftWidth > 0 && dx > leftWidth * 0.4) return { open: 'left', offset: leftWidth };
  return { open: null, offset: 0 };
}

export function clampSwipe(dx, { leftWidth, rightWidth }) {
  const min = rightWidth > 0 ? -rightWidth - 24 : 0;
  const max = leftWidth > 0 ? leftWidth + 24 : 0;
  return Math.max(min, Math.min(max, dx));
}

// 並べ替えでドラッグした行が落ちる位置
export function dropIndex(start, dy, rowHeight, count) {
  if (!(rowHeight > 0) || count <= 0) return start;
  const to = start + Math.round(dy / rowHeight);
  return Math.max(0, Math.min(count - 1, to));
}
