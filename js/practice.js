// 練習用の再生の操作（5 秒戻す・送る・速さ・反転・区間のくり返し）。プレーヤーは本物でも作り物でもよい
import { RATE_CHOICES, normalizeRate, normalizeMarks } from './model.js';

export const SKIP_SECONDS = 5;

// 区間の始め・終わりを決める。終わりが始めより前・同じなら保存しない。長さを超えた終わりは長さに合わせる
export function setLoopPoint({ loop, draft, which, time, duration }) {
  let t = Math.max(0, Number(time) || 0);
  if (duration > 0 && t > duration) t = duration;
  const d = { start: draft ? draft.start : null, end: draft ? draft.end : null, [which]: t };
  if (d.start === null || d.end === null || d.start === undefined || d.end === undefined) {
    return { loop, draft: d, saved: false, message: which === 'start' ? '次に「ここまで」を押してください' : '次に「ここから」を押してください' };
  }
  if (!(d.end > d.start)) {
    return { loop, draft: d, saved: false, message: '「ここまで」は「ここから」より後にしてください' };
  }
  return { loop: { start: d.start, end: d.end, on: loop ? loop.on : false }, draft: d, saved: true, message: null };
}

export function createPractice({ player, song, onChange = () => {} }) {
  let rate = normalizeRate(song.rate);
  let marks = normalizeMarks(song.marks);
  let mirror = song.mirror === true;
  let loop = song.loop ? { ...song.loop } : null;
  let draft = { start: loop ? loop.start : null, end: loop ? loop.end : null };

  function availableRates() {
    const a = player.getAvailableRates();
    return RATE_CHOICES.filter((r) => a.includes(r));
  }

  // プレーヤーの準備ができたら呼ぶ（保存した速さ・反転を戻す）
  function apply() {
    player.setMirror(mirror);
    player.setRate(rate);
  }

  function now() { return player.getCurrentTime(); }

  return {
    apply,
    availableRates,
    get rate() { return rate; },
    get mirror() { return mirror; },
    get loop() { return loop ? { ...loop } : null; },
    get draft() { return { ...draft }; },
    get marks() { return { ...marks }; },
    // プレーヤーが実際に使っている速さ（YouTube は細かい速さを近い値にすることがある）
    actualRate() { const r = Number(player.getRate && player.getRate()); return Number.isFinite(r) && r > 0 ? r : rate; },
    // パートの印: 今の位置を付ける・そこへ飛ぶ
    setMark(part) {
      const key = String(part || '').trim();
      if (!key) return null;
      marks = normalizeMarks({ ...marks, [key]: now() });
      onChange({ marks: { ...marks } });
      return marks[key];
    },
    // そのパートの印から、次の印（なければ動画の終わり）までをくり返す
    loopPart(part) {
      if (!Object.hasOwn(marks, part)) return { ok: false, message: '先に「今の位置にする」で印を付けてください' };
      const start = marks[part];
      const later = Object.values(marks).filter((t) => t > start + 0.05).sort((a, b) => a - b);
      const d = player.getDuration();
      const end = later.length ? later[0] : d;
      if (!(end > start)) return { ok: false, message: 'この印のあとに動画が残っていません' };
      loop = { start, end, on: true };
      draft = { start, end };
      onChange({ loop: { ...loop } });
      player.seekTo(start);
      return { ok: true, start, end };
    },
    jumpTo(part) {
      if (!Object.hasOwn(marks, part)) return false;
      player.seekTo(marks[part]);
      return true;
    },
    back() { player.seekTo(Math.max(0, now() - SKIP_SECONDS)); },
    forward() {
      const d = player.getDuration();
      const t = now() + SKIP_SECONDS;
      player.seekTo(d > 0 ? Math.min(d, t) : t);
    },
    togglePlay() {
      if (player.isPlaying()) player.pause(); else player.play();
    },
    setRate(r) {
      const n = Number(r);
      if (!Number.isFinite(n)) return false;
      rate = normalizeRate(n);
      player.setRate(r);
      onChange({ rate });
      return true;
    },
    setMirror(on) {
      mirror = !!on;
      player.setMirror(mirror);
      onChange({ mirror });
    },
    mark(which) {
      const r = setLoopPoint({ loop, draft, which, time: now(), duration: player.getDuration() });
      draft = r.draft;
      if (r.saved) {
        loop = r.loop;
        onChange({ loop: { ...loop } });
      }
      return r;
    },
    setLoopOn(on) {
      if (!loop) return { ok: false, message: '先に「ここから」「ここまで」を押してください' };
      loop = { ...loop, on: !!on };
      onChange({ loop: { ...loop } });
      const t = now();
      if (loop.on && (t < loop.start || t >= loop.end)) player.seekTo(loop.start);
      return { ok: true };
    },
    // 一定の間隔で呼ぶ。くり返しが入っていて終わりを過ぎたら始めへ戻す
    tick() {
      if (!loop || !loop.on) return false;
      const t = now();
      const duration = player.getDuration();
      const end = duration > 0 ? Math.min(loop.end, duration) : loop.end;
      if (end > loop.start && t >= end) {
        // 区間の終わりが動画の終わりと同じだと、プレーヤーが「終わった」状態で止まるので、もう一度再生する
        const ended = typeof player.isEnded === 'function' && player.isEnded();
        player.seekTo(loop.start);
        if (ended) player.play();
        return true;
      }
      return false;
    },
  };
}
