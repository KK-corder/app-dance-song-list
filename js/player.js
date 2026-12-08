// プレーヤー: YouTube の埋め込み（IFrame Player API）と、デモ・テスト用の作り物
// どちらも同じ形: play・pause・isPlaying・isEnded・getCurrentTime・getDuration・seekTo・setRate・getRate・
// getAvailableRates・setMirror・render・destroy
import { RATE_CHOICES, formatTime } from './model.js';

const IFRAME_API_URL = 'https://www.youtube.com/iframe_api';

function defaultClock() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

// 時刻が進むだけの作り物。外の通信をしない
export function createFakePlayer({ container = null, duration = 180, clock = defaultClock, label = '作り物のプレーヤー' } = {}) {
  let base = 0;
  let startedAt = 0;
  let rate = 1;
  let playing = false;
  let ended = false;
  let mirror = false;
  const calls = [];

  function cur() {
    if (!playing) return base;
    const t = base + ((clock() - startedAt) / 1000) * rate;
    if (t >= duration) {
      base = duration;
      playing = false;
      ended = true;
      return duration;
    }
    return t;
  }

  let screen = null;
  if (container) {
    screen = container.ownerDocument.createElement('div');
    screen.className = 'fake-player';
    container.appendChild(screen);
  }

  const api = {
    kind: 'fake',
    calls,
    play() { calls.push(['play']); if (!playing) { if (ended || base >= duration) base = 0; ended = false; startedAt = clock(); playing = true; } },
    pause() { calls.push(['pause']); base = cur(); playing = false; },
    isPlaying() { cur(); return playing; },
    isEnded() { cur(); return ended; },
    getCurrentTime() { return cur(); },
    getDuration() { return duration; },
    seekTo(t) {
      calls.push(['seekTo', t]);
      base = Math.max(0, Math.min(duration, Number(t) || 0));
      startedAt = clock();
      ended = false;
    },
    setRate(r) { calls.push(['setRate', r]); base = cur(); startedAt = clock(); rate = r; },
    getRate() { return rate; },
    getAvailableRates() { return [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]; }, // YouTube の埋め込みと同じ
    setMirror(on) {
      calls.push(['setMirror', !!on]);
      mirror = !!on;
      if (container) container.classList.toggle('mirrored', mirror);
    },
    getMirror() { return mirror; },
    render() {
      if (!screen) return;
      const state = playing ? '再生中' : '停止中';
      screen.textContent = `${label}\n${formatTime(cur())} / ${formatTime(duration)} · ${rate}x · ${state}${mirror ? ' · 反転' : ''}`;
    },
    destroy() { if (screen) screen.remove(); },
  };
  api.render();
  return api;
}

let apiPromise = null;

// IFrame Player API を 1 回だけ読む（同梱できないので YouTube から読む。decisions.md の例外）
export function loadIframeApi(win = globalThis, timeoutMs = 15000) {
  if (win.YT && win.YT.Player) return Promise.resolve(win.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const prev = win.onYouTubeIframeAPIReady;
    const timer = setTimeout(() => { apiPromise = null; reject(new Error('timeout')); }, timeoutMs);
    win.onYouTubeIframeAPIReady = () => {
      clearTimeout(timer);
      if (typeof prev === 'function') { try { prev(); } catch { /* 前の受け手の失敗は無視 */ } }
      resolve(win.YT);
    };
    const s = win.document.createElement('script');
    s.src = IFRAME_API_URL;
    s.async = true;
    s.onerror = () => { clearTimeout(timer); apiPromise = null; reject(new Error('load failed')); };
    win.document.head.appendChild(s);
  });
  return apiPromise;
}

export function createYouTubePlayer({ container, videoId, onReady = () => {}, onError = () => {}, onLoadFailed = () => {}, win = globalThis }) {
  let yt = null;
  let ready = false;
  let destroyed = false;
  let rate = 1;
  const target = container.ownerDocument.createElement('div');
  container.appendChild(target);

  loadIframeApi(win).then((YT) => {
    if (destroyed) return;
    yt = new YT.Player(target, {
      videoId,
      width: '100%',
      height: '100%',
      // controls=0: YouTube の操作パネルを出さない（操作はアプリの側でする）
      playerVars: { playsinline: 1, rel: 0, modestbranding: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3 },
      events: {
        onReady: () => { ready = true; onReady(); },
        onError: (e) => onError(e && e.data),
        onPlaybackRateChange: (e) => { rate = e && e.data; },
      },
    });
  }).catch(() => { if (!destroyed) onLoadFailed(); });

  function call(name, ...args) {
    if (!ready || !yt || typeof yt[name] !== 'function') return undefined;
    try { return yt[name](...args); } catch { return undefined; }
  }

  return {
    kind: 'youtube',
    play() { call('playVideo'); }, // iPhone では一度タップするまで効かないことがある。効かなくても止まらない
    pause() { call('pauseVideo'); },
    isPlaying() { return call('getPlayerState') === 1; },
    isEnded() { return call('getPlayerState') === 0; },
    getCurrentTime() { return Number(call('getCurrentTime')) || 0; },
    getDuration() { return Number(call('getDuration')) || 0; },
    seekTo(t) { call('seekTo', Math.max(0, Number(t) || 0), true); },
    setRate(r) { rate = r; call('setPlaybackRate', r); },
    getRate() { return Number(call('getPlaybackRate')) || rate; },
    getAvailableRates() {
      const a = call('getAvailablePlaybackRates');
      return Array.isArray(a) ? RATE_CHOICES.filter((r) => a.includes(r)) : [];
    },
    setMirror(on) { container.classList.toggle('mirrored', !!on); },
    render() {},
    destroy() {
      destroyed = true;
      try { if (yt && yt.destroy) yt.destroy(); } catch { /* 片付けの失敗は無視 */ }
      container.textContent = '';
    },
  };
}
