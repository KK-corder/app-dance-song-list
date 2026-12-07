// YouTube Data API v3 の search と、URL から動画の id を取り出す処理（DOM を使わない）
import { VIDEO_ID_RE } from './model.js';

export const SEARCH_ENDPOINT = 'https://www.googleapis.com/youtube/v3/search';

export const MESSAGES = {
  nokey: '設定に YouTube の API キーを入れると、振り動画を自動で探せます',
  quota: '今日は探せる回数を使い切ったか、キーの設定が違います',
  network: '通信できませんでした',
  badkey: 'API キーが正しくないようです。設定のキーを確かめてください',
  empty: '振り動画が見つかりませんでした',
};

export function buildSearchQuery(title, artist) {
  return [title, artist, 'choreography'].map((s) => String(s || '').trim()).filter(Boolean).join(' ');
}

export function buildSearchUrl({ key, title, artist }) {
  const params = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    videoEmbeddable: 'true',
    maxResults: '3',
    q: buildSearchQuery(title, artist),
    key,
  });
  return `${SEARCH_ENDPOINT}?${params.toString()}`;
}

// API の題は HTML の文字参照（&#39; など）のまま来る。HTML として解釈せずに文字へ戻す
export function decodeEntities(s) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    return Object.prototype.hasOwnProperty.call(named, code.toLowerCase()) ? named[code.toLowerCase()] : m;
  });
}

export function parseSearchResponse(data) {
  const items = data && Array.isArray(data.items) ? data.items : [];
  const out = [];
  for (const it of items) {
    const id = it && it.id && it.id.videoId;
    if (typeof id !== 'string' || !VIDEO_ID_RE.test(id)) continue;
    const sn = (it && it.snippet) || {};
    out.push({ id, title: decodeEntities(sn.title), channel: decodeEntities(sn.channelTitle) });
  }
  return out.slice(0, 3);
}

// fetchFn は引数で差し替えられる。呼ぶときはオブジェクトの持ち物として呼ばない（iPhone の Safari で止まるため）
export async function searchVideos({ key, title, artist, fetchFn }) {
  if (!key) return { ok: false, reason: 'nokey', message: MESSAGES.nokey };
  const doFetch = fetchFn || globalThis.fetch;
  if (typeof doFetch !== 'function') return { ok: false, reason: 'network', message: MESSAGES.network };
  const url = buildSearchUrl({ key, title, artist });
  let res;
  try {
    res = await doFetch(url);
  } catch {
    return { ok: false, reason: 'network', message: MESSAGES.network };
  }
  if (res.status === 403) return { ok: false, reason: 'quota', message: MESSAGES.quota };
  if (res.status === 400) return { ok: false, reason: 'badkey', message: MESSAGES.badkey };
  if (!res.ok) return { ok: false, reason: 'http', message: `振り動画を探せませんでした（エラー ${res.status}）` };
  let data;
  try { data = await res.json(); } catch { return { ok: false, reason: 'http', message: '振り動画を探せませんでした（答えが読めません）' }; }
  const videos = parseSearchResponse(data);
  if (!videos.length) return { ok: false, reason: 'empty', message: MESSAGES.empty };
  return { ok: true, videos };
}

// youtube.com/watch?v= ・ youtu.be/ ・ youtube.com/shorts/ （と embed/・live/）から id を取り出す
export function parseVideoId(input) {
  const s = String(input || '').trim();
  if (!s) return null;
  if (VIDEO_ID_RE.test(s)) return s;
  let u;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') {
    id = u.pathname.split('/')[1];
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else {
      const m = u.pathname.match(/^\/(shorts|embed|live|v)\/([^/?#]+)/);
      if (m) id = m[2];
    }
  }
  return id && VIDEO_ID_RE.test(id) ? id : null;
}

export function thumbnailUrl(id) {
  return VIDEO_ID_RE.test(String(id || '')) ? `https://i.ytimg.com/vi/${id}/mqdefault.jpg` : null;
}

export function watchUrl(id) {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
}

// プレーヤーのエラー番号を表示の文へ（画面ではこの文の後に「ほかの動画にする」のボタンを出す）
export function playerErrorMessage(code) {
  if (code === 101 || code === 150) return 'この動画は埋め込めません。';
  if (code === 100) return 'この動画は見つかりません（消されたか非公開）。';
  return 'この動画は再生できません。';
}
