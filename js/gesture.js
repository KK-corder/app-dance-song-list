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

// 帯の操作。pointerup でタップを処理し、その後の互換 click は飲み込む。
export function bindPartPress(element, { tap, hold, schedule = setTimeout, cancel = clearTimeout }) {
  let down = null, timer = null, pointerClick = false;
  const stopTimer = () => { if (timer !== null) cancel(timer); timer = null; };
  const reset = () => { stopTimer(); down = null; };
  element.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    pointerClick = true;
    if (down || e.isPrimary === false) { reset(); return; }
    down = { id: e.pointerId, x: e.clientX, y: e.clientY, canceled: false, held: false };
    try { element.setPointerCapture(e.pointerId); } catch { /* 古い環境では省略 */ }
    timer = schedule(() => {
      timer = null;
      if (!down || down.canceled || !element.isConnected) return;
      down.held = true;
      hold();
    }, 500);
  });
  const moved = (e) => {
    if (!down || down.id !== e.pointerId) return;
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) >= 10) { down.canceled = true; stopTimer(); }
  };
  element.addEventListener('pointermove', moved);
  element.addEventListener('pointerup', (e) => {
    if (!down || down.id !== e.pointerId) return;
    moved(e);
    const fire = !down.canceled && !down.held;
    reset();
    if (fire) tap();
  });
  element.addEventListener('pointercancel', reset);
  element.addEventListener('lostpointercapture', reset);
  element.addEventListener('contextmenu', (e) => e.preventDefault());
  element.addEventListener('click', (e) => {
    e.preventDefault();
    if (pointerClick && e.detail !== 0) { pointerClick = false; return; }
    pointerClick = false;
    tap(); // キーボード・支援技術からの click
  });
  return reset;
}
