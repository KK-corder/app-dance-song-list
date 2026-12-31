// 画面。外から来た文字（曲名・動画の題・チャンネル）は全部 textContent／テキストノードで入れる（HTML として解釈させる書き方を使わない）
import {
  YEAR_PREFIX, YEAR_BANDS, yearBand, parseYearInput,
  STAGES, RATE_CHOICES, PART_OPTIONS, PART_SHORT, STORAGE_KEY, DEMO_STORAGE_KEY, API_KEY_STORAGE_KEY,
  stageLabel, nextStage, prevStage, songsInStage, matchesQuery, countByStage,
  setStage, moveStage, reorderInStage, updateSong, removeSong, parseTags, splitParts, joinParts, knownArtists, practicedLabel,
  buildExport, exportFileName, parseImport, applyImport, formatTime,
  tagList, hasAllTags, countFillTargets, applyFill, NO_TAG, renameTag,
  TAG_KINDS, PRESET_TAGS, ARTIST_PREFIX, kindOf, normalizeTagKinds, tagsByKind, artistList, dropTags, shortParts, sortByArtist, renameArtist,
  normalizeArtistInfo, autoTags, withAutoTags, filterArtists, normalizeArtistQuery, partPosition, matchesPartLoop,
} from './model.js';
import { createStore, safeLocalStorage, brokenStorage, maskKey } from './storage.js';
import { searchVideos, parseVideoId, thumbnailUrl, playerErrorMessage } from './youtube.js';
import { addSongAndSearch, findVideo, chooseVideo, findYear, touchYearSearch, createBulkYearSearch, YEAR_SEARCH_INTERVAL_MS } from './actions.js';
import { searchReleaseYear } from './itunes.js';
import { createPractice } from './practice.js';
import { createFakePlayer, createYouTubePlayer } from './player.js';
import { classifyGesture, settleSwipe, clampSwipe, dropIndex, bindPartPress } from './gesture.js';
import { demoSongs, fakeSearch, demoDuration } from './demo.js';
import { frameFromVideo } from './myvideo.js';
import { createVideoStore, idbAdapter, formatSize } from './videostore.js';

const params = new URLSearchParams(location.search);
const DEMO = params.get('demo') === '1';
// 撮った動画: アプリを開いている間は覚えておき、「この曲に保存」を押した曲だけ端末の中に保存する（テストでは差し替える）
const videos = createVideoStore(globalThis.__danceVideoAdapter || idbAdapter(DEMO ? 'dance-song-list-demo-videos' : 'dance-song-list-videos'));
const TAP_WAIT = 280; // 動画の 1 回タップと 2 回タップを分ける待ち時間（ミリ秒）
const NO_STORAGE = params.get('nostorage') === '1'; // 「保存できない」ときの画面を確かめる用

const storage = NO_STORAGE ? brokenStorage : safeLocalStorage(window);
const store = createStore({
  storage,
  key: DEMO ? DEMO_STORAGE_KEY : STORAGE_KEY,
  // デモは本物のキーを読まない
  apiKeyKey: DEMO ? 'dance-song-list-demo-youtube-key' : API_KEY_STORAGE_KEY,
});

const state = { songs: [], stage: 'next', query: '', tags: [], kinds: {}, artistInfo: {}, editing: false, storageOk: true };

// ページそのものは拡大しない（ボタンの連打・ピンチで画面が大きくならないように）。動画の拡大は動画の上の受け皿でする
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });

const search = DEMO
  ? (song) => fakeSearch(song)
  : (song) => searchVideos({ key: store.getApiKey(), title: song.title, artist: song.artist });

const searchYear = DEMO ? async () => null : (song) => searchReleaseYear({ title: song.title, artist: song.artist });
let refreshYearSettings = null;
const bulkYearSearch = createBulkYearSearch(state, {
  searchYear, save: () => persist(), onYear: (id) => { renderList(); refreshSongView(id); },
  intervalMs: DEMO ? 200 : YEAR_SEARCH_INTERVAL_MS,
  onChange: () => {
    refreshYearSettings?.();
    for (const refresh of openSongViews.values()) refresh();
  },
  onDone: ({ total, found, missing, skipped, processed, stopping }) => {
    const extra = [skipped ? `${skipped} 曲は変更済み・削除済みのため飛ばしました` : '',
      stopping ? `停止しました（未処理 ${total - processed} 曲）` : ''].filter(Boolean);
    toast(`${total} 曲のうち ${found} 曲に年を入れました。${missing} 曲は見つかりませんでした${extra.length ? `。${extra.join('。')}` : ''}`);
  },
});

// ---------- 小さな道具 ----------

function el(tag, props = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'hidden') n[k] = v;
    else n.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    n.append(c instanceof Node ? c : String(c)); // 文字はテキストノードになる
  }
  return n;
}

function hue(s) {
  let h = 0;
  for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

function thumbEl(video, cls = 'thumb') {
  const box = el('div', { class: cls, 'aria-hidden': 'true' });
  if (!video) { box.classList.add('empty'); return box; }
  if (DEMO) {
    // デモは外の画像を読まない
    box.style.background = `linear-gradient(135deg, hsl(${hue(video.id)} 55% 58%), hsl(${(hue(video.id) + 40) % 360} 45% 38%))`;
    box.append('▶︎');
    return box;
  }
  const img = el('img', { alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
  img.addEventListener('error', () => { img.remove(); box.classList.add('empty'); });
  img.src = thumbnailUrl(video.id);
  box.append(img);
  return box;
}

let toastTimer = null;
function toast(message) {
  const t = document.getElementById('toast');
  t.textContent = message;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3800);
}

const QUOTA_MESSAGE = '保存できませんでした（容量が足りない可能性）';

function setStorageOk(ok, reason = 'unavailable') {
  state.storageOk = ok;
  const b = document.getElementById('banner');
  b.hidden = ok;
  if (ok) b.textContent = '';
  else if (reason === 'quota') b.textContent = `${QUOTA_MESSAGE}。最後の変更は端末に残っていません。曲を減らすか、書き出してから整理してください`;
  else b.textContent = '保存できません。このまま使えますが、閉じると変更が消えます（プライベートブラウズなどでは保存できません）';
}

// 保存が通れば帯を消し、失敗すれば理由に合わせた帯を出す
function persist() {
  const ok = store.save(state.songs);
  if (ok) { if (!state.storageOk) setStorageOk(true); } else setStorageOk(false, store.lastSaveError());
  return ok;
}

// 曲ごとの「振り動画を探している最中」と、開いている曲のシートの描き直し
const searching = new Set();
const openSongViews = new Map();
function refreshSongView(id) {
  const refresh = openSongViews.get(id);
  if (refresh) refresh();
}

// ---------- シートと確かめの表示 ----------

const layer = () => document.getElementById('layer');
const openSheets = [];

function openSheet({ title, left, right, body, onClose, className = '' }) {
  const titleEl = el('b', { class: 'nav-title', text: title });
  const leftBtn = left ? el('button', { class: 'nav-btn', type: 'button', onclick: () => left.onClick() }, left.label) : el('span');
  const rightBtn = right
    ? el('button', { class: `nav-btn ${right.bold ? 'bold' : ''}`, type: 'button', disabled: right.disabled, onclick: () => right.onClick() }, right.label)
    : el('span');
  const sheet = el('div', { class: `sheet ${className}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    el('div', { class: 'grab', 'aria-hidden': 'true' }),
    el('div', { class: 'nav sheet-nav' }, leftBtn, titleEl, rightBtn),
    el('div', { class: 'sheet-body' }, body));
  const wrap = el('div', { class: 'sheet-wrap' }, el('div', { class: 'backdrop', onclick: () => api.close() }), sheet);
  layer().append(wrap);
  // 上のつまみ・見出しの所を下へ引くと閉じる（ボタンの上から始めたときは引かない）
  {
    let drag = null;
    const zones = [sheet.querySelector('.grab'), sheet.querySelector('.sheet-nav')].filter(Boolean);
    const setY = (y) => { if (sheet.style) { sheet.style.transition = y ? 'none' : ''; sheet.style.transform = y ? `translateY(${y}px)` : ''; } };
    for (const z of zones) {
      z.addEventListener('pointerdown', (e) => {
        if (e.target && typeof e.target.closest === 'function' && e.target.closest('button')) return;
        drag = { y: e.clientY, t: Date.now(), dy: 0, id: e.pointerId };
        try { z.setPointerCapture(e.pointerId); } catch { /* なくても動く */ }
      });
      z.addEventListener('pointermove', (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        drag.dy = Math.max(0, e.clientY - drag.y);
        setY(drag.dy);
      });
      const end = (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        const { dy, t } = drag;
        drag = null;
        const fast = dy > 30 && dy / Math.max(1, Date.now() - t) > 0.6;
        setY(0);
        if (dy > 110 || fast) api.close();
      };
      z.addEventListener('pointerup', end);
      z.addEventListener('pointercancel', end);
    }
  }
  document.documentElement.classList.add('sheet-open');
  requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('open')));
  let closed = false;
  const api = {
    wrap, titleEl, rightBtn, sheet,
    close() {
      if (closed) return;
      closed = true;
      if (onClose) onClose();
      wrap.classList.remove('open');
      wrap.classList.add('closing'); // 閉じかけの間は押せない
      const i = openSheets.indexOf(api);
      if (i >= 0) openSheets.splice(i, 1);
      if (!openSheets.length) document.documentElement.classList.remove('sheet-open');
      setTimeout(() => wrap.remove(), 300);
    },
  };
  openSheets.push(api);
  return api;
}

function openAlert({ title, message, buttons }) {
  buttons = buttons.filter(Boolean);
  let wrap;
  const close = () => wrap.remove();
  const box = el('div', { class: 'alert', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': title },
    el('div', { class: 'alert-text' }, el('b', { text: title }), message ? el('p', { text: message }) : null),
    el('div', { class: `alert-btns ${buttons.length > 2 ? 'stack' : ''}` },
      buttons.map((b) => el('button', {
        type: 'button',
        class: `alert-btn ${b.style || ''}`,
        onclick: () => { close(); if (b.onClick) b.onClick(); },
      }, b.label))));
  wrap = el('div', { class: 'alert-wrap' }, box);
  layer().append(wrap);
  const first = box.querySelector('.alert-btn');
  if (first) first.focus();
}

function confirmDelete(song, after) {
  openAlert({
    title: `「${song.title}」を削除しますか？`,
    message: 'この操作は取り消せません',
    buttons: [
      { label: 'キャンセル', style: 'cancel' },
      {
        label: '削除', style: 'destructive', onClick: () => {
          state.songs = removeSong(state.songs, song.id);
          persist();
          videos.forget(song.id);
          if (videos.isSaved(song.id)) videos.remove(song.id).catch(() => {});
          renderList();
          if (after) after();
        },
      },
    ],
  });
}

// ---------- 一覧 ----------

// 行の 2 行目: やるパート（短い書き方）と、いつ練習したか。動画がまだなければそれを出す
function rowNote(song) {
  return [song.parts ? shortParts(song.parts) : song.video ? '' : '振り動画なし', practicedLabel(song.practicedAt)].filter(Boolean).join(' · ');
}

function closeOpenRows(except) {
  document.querySelectorAll('.swipe.is-open').forEach((w) => {
    if (w !== except) setRowOffset(w, 0, null);
  });
}

function setRowOffset(wrap, offset, open) {
  const content = wrap.querySelector('.row-content');
  content.style.transform = offset ? `translateX(${offset}px)` : '';
  wrap.classList.toggle('is-open', !!open);
  wrap.classList.toggle('reveal-left', offset > 0);
  wrap.classList.toggle('reveal-right', offset < 0);
  wrap.dataset.offset = String(offset);
}

function moveRow(id, dir) {
  const song = state.songs.find((s) => s.id === id);
  const target = song && (dir > 0 ? nextStage(song.stage) : prevStage(song.stage));
  state.songs = moveStage(state.songs, id, dir);
  persist();
  renderList();
  if (song && target) toast(`「${song.title}」を${stageLabel(target)}へ`);
}

function rowEl(song, rows) {
  const prev = prevStage(song.stage);
  const next = nextStage(song.stage);
  const widths = { leftWidth: prev ? 92 : 0, rightWidth: (next ? 92 : 0) + 80 };
  const wrap = el('div', { class: 'swipe', 'data-id': song.id });

  const leftActs = el('div', { class: 'acts acts-left', 'aria-hidden': 'true' },
    prev ? el('button', { class: 'act act-prev', type: 'button', tabindex: '-1', onclick: () => moveRow(song.id, -1) }, '前の段階へ', el('small', { text: stageLabel(prev) })) : null);
  const rightActs = el('div', { class: 'acts acts-right', 'aria-hidden': 'true' },
    next ? el('button', { class: 'act act-next', type: 'button', tabindex: '-1', onclick: () => moveRow(song.id, 1) }, '次の段階へ', el('small', { text: stageLabel(next) })) : null,
    el('button', { class: 'act act-del', type: 'button', tabindex: '-1', onclick: () => confirmDelete(song) }, '削除'));

  const handle = el('span', { class: 'handle', 'aria-label': '並べ替え', role: 'button' }, '≡');
  const content = el('div', { class: 'cell row-content', role: 'button', tabindex: '0', 'aria-label': song.title },
    thumbEl(song.video),
    el('div', { class: 'texts' },
      el('div', { class: 't1-row' }, song.artist ? el('span', { class: 'row-artist', text: song.artist }) : null,
        el('div', { class: 't1', text: song.title }),
        song.year === null ? null : el('small', { class: 'row-year', text: song.year })),
      rowNote(song) ? el('div', { class: 't2', text: rowNote(song) }) : null),
    state.editing ? handle : el('span', { class: 'chev', 'aria-hidden': 'true' }, '›'));
  wrap.append(leftActs, rightActs, content);

  // --- 横のスワイプ ---
  let start = null;
  let mode = 'pending';
  let lastDx = 0;
  // 横に動かした直後の click だけを消す（iPhone は指を動かした後に click を出さないので、次の pointerdown と時刻で印を消す）
  let suppressUntil = 0;
  content.addEventListener('pointerdown', (e) => {
    suppressUntil = 0;
    if (state.editing || (e.button !== undefined && e.button > 0)) return;
    start = { x: e.clientX, y: e.clientY, base: Number(wrap.dataset.offset || 0), id: e.pointerId };
    mode = 'pending';
    lastDx = start.base;
  });
  content.addEventListener('pointermove', (e) => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (mode === 'pending') {
      mode = classifyGesture(dx, dy);
      if (mode === 'horizontal') {
        try { content.setPointerCapture(e.pointerId); } catch { /* なくても動く */ }
        closeOpenRows(wrap);
        content.classList.add('dragging');
      } else if (mode === 'vertical') {
        start = null;
        return;
      }
    }
    if (mode === 'horizontal') {
      e.preventDefault();
      lastDx = clampSwipe(start.base + dx, widths);
      setRowOffset(wrap, lastDx, false);
    }
  });
  const finish = () => {
    if (start && mode === 'horizontal') {
      content.classList.remove('dragging');
      const s = settleSwipe(lastDx, widths);
      setRowOffset(wrap, s.offset, s.open);
      suppressUntil = Date.now() + 500;
    }
    start = null;
  };
  content.addEventListener('pointerup', finish);
  content.addEventListener('pointercancel', finish);
  const activate = () => {
    if (suppressUntil) {
      const suppressed = Date.now() < suppressUntil;
      suppressUntil = 0;
      if (suppressed) return;
    }
    if (state.editing) return;
    if (wrap.classList.contains('is-open')) { setRowOffset(wrap, 0, null); return; }
    if (document.querySelector('.swipe.is-open')) { closeOpenRows(); return; }
    openSong(song.id);
  };
  content.addEventListener('click', activate);
  content.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); } });

  // --- 編集のときの並べ替え（≡ を掴んでドラッグ） ---
  handle.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const list = wrap.parentElement;
    const all = [...list.children];
    const from = all.indexOf(wrap);
    const h = wrap.offsetHeight;
    const y0 = e.clientY;
    let to = from;
    try { handle.setPointerCapture(e.pointerId); } catch { /* なくても動く */ }
    wrap.classList.add('lifting');
    const move = (ev) => {
      const dy = ev.clientY - y0;
      wrap.style.transform = `translateY(${dy}px)`;
      to = dropIndex(from, dy, h, all.length);
      all.forEach((r, i) => {
        if (r === wrap) return;
        let shift = 0;
        if (from < to && i > from && i <= to) shift = -h;
        else if (from > to && i >= to && i < from) shift = h;
        r.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      all.forEach((r) => { r.style.transform = ''; });
      wrap.classList.remove('lifting');
      if (to !== from) {
        // 絞り込み中でも、行の id で段階全体の中の位置に直して並べ替える
        const full = songsInStage(state.songs, state.stage).map((s) => s.id);
        const fromFull = full.indexOf(rows[from].id);
        const toFull = full.indexOf(rows[to].id);
        state.songs = reorderInStage(state.songs, state.stage, fromFull, toFull);
        persist();
      }
      renderList();
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  });

  return wrap;
}

// 押しているタグと、本人が決めたタグの種類は、曲のデータとは別の保存キーに残す（種類は書き出しにも入る）
const FILTER_KEY = DEMO ? 'dance-song-list-demo-filter' : 'dance-song-list-filter';
const KINDS_KEY = DEMO ? 'dance-song-list-demo-tag-kinds' : 'dance-song-list-tag-kinds';
const ARTIST_INFO_KEY = DEMO ? 'dance-song-list-demo-artist-info' : 'dance-song-list-artist-info';
function readJson(key) {
  try { return JSON.parse(storage && storage.getItem(key)); } catch { return null; }
}
function writeJson(key, v) {
  try { if (storage) storage.setItem(key, JSON.stringify(v)); } catch { /* 残せなくても、開いている間は効く */ }
}
function loadTagFilter() {
  const v = readJson(FILTER_KEY);
  return Array.isArray(v) ? v.filter((t) => typeof t === 'string' && !t.startsWith(YEAR_PREFIX)) : [];
}
function setTagFilter(list) {
  state.tags = list;
  writeJson(FILTER_KEY, list.filter((t) => !t.startsWith(YEAR_PREFIX)));
  renderList();
}
function setKinds(kinds) {
  state.kinds = normalizeTagKinds(kinds);
  writeJson(KINDS_KEY, state.kinds);
}
const kindClass = (t) => `k-${kindOf(t, state.kinds)}`;
function setArtistInfo(info) {
  state.artistInfo = normalizeArtistInfo(info);
  writeJson(ARTIST_INFO_KEY, state.artistInfo);
}
// 表示と絞り込みでは、アーティストから決まるグループ・世代のタグも足して見る
const viewSongs = () => state.songs.map((s) => withAutoTags(s, state.artistInfo));

// 一覧の上: 「すべて」と種類のボタン（Group・Generation・Genre・Artist…）。種類を押すと、その中のタグが下に開く。
// 同じ種類の中はどれか、種類どうしは全部に当てはまる曲を出す
const FILTER_KINDS = [...TAG_KINDS, { id: 'year', en: 'Year' }];
let openKind = '';
function renderTagFilter() {
  const box = document.getElementById('tag-filter');
  if (!box) return;
  const tags = tagList(viewSongs(), state.kinds);
  const artists = artistList(state.songs).map((a) => ARTIST_PREFIX + a);
  const years = YEAR_BANDS.filter((band) => state.songs.some((s) => yearBand(s.year) === band)).map((band) => YEAR_PREFIX + band);
  const keys = [...tags, ...artists, ...years];
  state.tags = state.tags.filter((t) => keys.includes(t));
  box.textContent = '';
  box.hidden = keys.length === 0;
  if (!keys.length) return;
  const byKind = {};
  for (const k of TAG_KINDS) byKind[k.id] = k.id === 'artist' ? artists : tags.filter((x) => kindOf(x, state.kinds) === k.id);
  byKind.year = years;
  const kinds = FILTER_KINDS.filter((k) => byKind[k.id].length);
  if (openKind && !byKind[openKind]?.length) openKind = '';
  const label = (key) => key.startsWith(YEAR_PREFIX) ? key.slice(YEAR_PREFIX.length) : (key.startsWith(ARTIST_PREFIX) ? key.slice(ARTIST_PREFIX.length) : key);
  const toggle = (key) => { const on = state.tags.includes(key); setTagFilter(on ? state.tags.filter((x) => x !== key) : [...state.tags, key]); };
  const top = el('div', { class: 'chips filter-kinds' },
    el('button', { type: 'button', class: `chip ${state.tags.length === 0 ? 'on' : ''}`, 'aria-pressed': state.tags.length === 0 ? 'true' : 'false', onclick: () => { openKind = ''; setTagFilter([]); } }, 'すべて'),
    kinds.map((k) => {
      const n = byKind[k.id].filter((t) => state.tags.includes(t)).length;
      const open = openKind === k.id;
      return el('button', {
        type: 'button', class: `chip kind-btn k-${k.id} ${n ? 'on' : ''} ${open ? 'open' : ''}`, 'aria-expanded': open ? 'true' : 'false', 'data-kind': k.id,
        onclick: () => { openKind = open ? '' : k.id; renderList(); },
      }, `${k.en}${n ? ` ${n}` : ''} ${open ? '▴' : '▾'}`);
    }));
  box.append(top);
  // 開いた種類のタグは、下の曲がずれないよう、ボタンの下に浮かせた小さな窓に出す
  if (openKind) {
    box.append(el('div', { class: 'chips filter-panel', role: 'dialog', 'aria-label': `${FILTER_KINDS.find((k) => k.id === openKind).en} で絞る` },
      byKind[openKind].map((key) => el('button', {
        type: 'button', class: `chip k-${openKind} ${state.tags.includes(key) ? 'on' : ''}`, 'aria-pressed': state.tags.includes(key) ? 'true' : 'false',
        onclick: () => toggle(key),
      }, label(key)))));
  }
}

let lastStage = '';
function renderList() {
  refreshYearSettings?.();
  renderTagFilter();
  const pool = viewSongs().filter((s) => hasAllTags(s, state.tags, state.kinds));
  const counts = countByStage(pool, state.query);
  const seg = document.getElementById('stage-seg');
  // 選んでいる段階の白い札は 1 つを動かす（切り替えが滑らかに見えるように）
  seg.querySelectorAll('.seg-item').forEach((n) => n.remove());
  let ind = seg.querySelector('.seg-ind');
  if (!ind) { ind = el('span', { class: 'seg-ind', 'aria-hidden': 'true' }); seg.append(ind); }
  const idx = STAGES.findIndex((s) => s.id === state.stage);
  if (ind.style && typeof ind.style.setProperty === 'function') ind.style.setProperty('--i', String(idx));
  for (const s of STAGES) {
    seg.append(el('button', {
      type: 'button',
      class: `seg-item ${s.id === state.stage ? 'on' : ''}`,
      'aria-pressed': s.id === state.stage ? 'true' : 'false',
      'data-stage': s.id,
      onclick: () => { state.stage = s.id; renderList(); },
    }, el('span', { class: 'seg-label', text: s.label }), el('span', { class: 'seg-count', text: String(counts[s.id]) })));
  }

  const rows = sortByArtist(songsInStage(state.songs, state.stage).filter((s) => matchesQuery(s, state.query) && hasAllTags(withAutoTags(s, state.artistInfo), state.tags, state.kinds)));
  document.getElementById('section-head').textContent = `${stageLabel(state.stage)} · ${rows.length} 曲`;
  const list = document.getElementById('song-list');
  list.textContent = '';
  // 段階を変えたときは、一覧を横から滑らせて入れる
  if (lastStage && lastStage !== state.stage) {
    const from = STAGES.findIndex((s) => s.id === lastStage);
    for (const n of [list, document.getElementById('empty-note')]) {
      n.classList.remove('slide-l', 'slide-r');
      void n.offsetWidth;
      n.classList.add(idx > from ? 'slide-r' : 'slide-l');
    }
  }
  lastStage = state.stage;
  list.hidden = rows.length === 0;
  rows.forEach((s) => list.append(rowEl(s, rows)));
  const empty = document.getElementById('empty-note');
  empty.hidden = rows.length > 0;
  empty.textContent = state.query || state.tags.length ? '見つかりません' : `${stageLabel(state.stage)}の曲はありません`;
  document.getElementById('list-hint').textContent = rows.length === 0 ? ''
    : state.editing ? '≡ を掴んで上下に動かすと並べ替えられます'
      : '左にスワイプで次の段階へ · 右にスワイプで前の段階へ';
  const editBtn = document.getElementById('edit-button');
  editBtn.textContent = state.editing ? '完了' : '編集';
  editBtn.classList.toggle('bold', state.editing);
}

// ---------- 曲を足す ----------

function fieldCell(label, input) {
  return el('label', { class: 'cell field' }, el('span', { class: 'field-label', text: label }), input);
}

function stageSelect(value) {
  return el('select', { class: 'field-input' }, STAGES.map((s) => el('option', { value: s.id, selected: s.id === value ? true : undefined }, s.label)));
}

// やるパートを押して選ぶ（複数）。選択肢にない前の文字も、選ばれた形で残す
function partsPicker(value, onChange) {
  let picked = splitParts(value);
  const box = el('div', { class: 'chips parts-picker', role: 'group', 'aria-label': 'やるパート' });
  function draw() {
    box.textContent = '';
    const extra = picked.filter((p) => !PART_OPTIONS.includes(p));
    for (const p of [...PART_OPTIONS, ...extra]) {
      const on = picked.includes(p);
      box.append(el('button', {
        type: 'button', class: `chip ${on ? 'on' : ''}`, 'aria-pressed': on ? 'true' : 'false',
        onclick: () => {
          picked = on ? picked.filter((x) => x !== p) : [...picked, p];
          draw();
          onChange(joinParts(picked));
        },
      }, p));
    }
  }
  draw();
  return { el: box, get value() { return joinParts(picked); } };
}

// 前に入れたアーティストを押して入れる（全部・多い順）。押している名前は色が付く。もう一度押すと外す
function artistChips(input, onPick = () => {}) {
  const names = knownArtists(state.songs, Infinity);
  const box = el('div', { class: 'chips artist-chips', role: 'group', 'aria-label': '前に入れたアーティスト' });
  let composing = false;
  const draw = () => {
    if (composing) return;
    box.textContent = '';
    const cur = normalizeArtistQuery(input.value);
    const matches = filterArtists(names, input.value);
    if (cur && !matches.length) box.append(el('small', { class: 'artist-new', text: '新しいアーティストとして入ります' }));
    for (const n of matches) {
      const on = cur === normalizeArtistQuery(n);
      box.append(el('button', {
        type: 'button', class: `chip k-artist ${on ? 'on' : ''}`, 'aria-pressed': on ? 'true' : 'false',
        onclick: () => { input.value = on ? '' : n; onPick(input.value); draw(); },
      }, n));
    }
  };
  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => { composing = false; draw(); });
  input.addEventListener('input', draw);
  input.addEventListener('change', draw);
  draw();
  return box;
}

// タグを種類ごとに並べ、押して足す・外す（候補は、まだどの曲にもなくても出す）。＋ でその種類の新しいタグを作る
function tagChips(input, onChange = () => {}, artistInput = null) {
  const box = el('div', { class: 'tag-chips', role: 'group', 'aria-label': 'タグ' });
  function draw() {
    box.textContent = '';
    const cur = parseTags(input.value);
    // アーティストから決まるタグ（押さなくても付いている。変えるのは設定の Artist）
    const auto = artistInput ? autoTags(artistInput.value, state.artistInfo) : [];
    const byKind = tagsByKind(state.songs, state.kinds);
    // 欄に打っただけの新しいタグも、その種類の所に出す
    for (const t of cur) { const k = kindOf(t, state.kinds); if (!byKind[k].includes(t)) byKind[k].push(t); }
    const set = (list) => { input.value = list.join('、'); onChange(parseTags(input.value)); draw(); };
    for (const k of TAG_KINDS) {
      if (k.id === 'artist') continue;
      const names = byKind[k.id];
      box.append(el('div', { class: 'tag-kind' },
        el('div', { class: 'tag-kind-label', text: k.en }),
        el('div', { class: 'chips' },
          names.map((n) => {
            if (auto.includes(n) && !cur.includes(n)) {
              return el('button', { type: 'button', class: `chip k-${k.id} on auto`, 'aria-pressed': 'true', 'aria-label': `${n}（アーティストから自動）`,
                onclick: () => toast(`${artistInput.value.trim()} は ${n}（⚙ の Artist で変えられます）`) }, `${n} ·auto`);
            }
            const on = cur.includes(n);
            return el('button', {
              type: 'button', class: `chip k-${k.id} ${on ? 'on' : ''}`, 'aria-pressed': on ? 'true' : 'false',
              onclick: () => set(on ? cur.filter((x) => x !== n) : [...cur, n]),
            }, n);
          }),
          el('button', {
            type: 'button', class: `chip chip-add k-${k.id}`, 'aria-label': `${k.label}のタグを作る`,
            onclick: () => {
              const name = parseTags((window.prompt(`${k.label}の新しいタグ`, '') || '').trim())[0];
              if (!name) return;
              if (kindOf(name, state.kinds) !== k.id) setKinds({ ...state.kinds, [name]: k.id });
              set(cur.includes(name) ? cur : [...cur, name]);
            },
          }, '＋'))));
    }
  }
  input.addEventListener('input', draw);
  if (artistInput) { artistInput.addEventListener('input', draw); artistInput.addEventListener('change', draw); box.redraw = draw; }
  draw();
  return box;
}

function openAdd() {
  const title = el('input', { class: 'field-input', type: 'text', placeholder: '必須', autocomplete: 'off', enterkeyhint: 'next' });
  const artist = el('input', { class: 'field-input', type: 'text', placeholder: '任意', autocomplete: 'off' });
  const stage = stageSelect('want');
  const tags = el('input', { class: 'field-input', type: 'text', placeholder: 'girls、hiphop', autocomplete: 'off' });
  const parts = partsPicker('', () => {});
  const note = el('textarea', { class: 'field-input note', rows: '2', placeholder: 'Comment' });
  const chips = artistChips(artist);
  const body = el('div', {},
    el('div', { class: 'list' }, fieldCell('Title', title), el('label', { class: 'cell field' }, note), fieldCell('Status', stage)),
    el('div', { class: 'list' }, fieldCell('Artist', artist), chips ? el('div', { class: 'cell chips-cell' }, chips) : null, fieldCell('Tags', tags), el('div', { class: 'cell chips-cell' }, tagChips(tags, () => {}, artist))),
    el('div', { class: 'sec', text: 'Parts' }),
    el('div', { class: 'list' }, el('div', { class: 'cell chips-cell' }, parts.el)),
    el('p', { class: 'footnote', text: DEMO ? 'デモでは作り物の検索で振り動画を付けます' : 'API キーが設定されていれば、「曲名 アーティスト choreography」で振り動画を探して付けます' }));
  const sheet = openSheet({
    title: '曲を追加',
    left: { label: 'キャンセル', onClick: () => sheet.close() },
    right: { label: '追加', bold: true, disabled: true, onClick: () => submit() },
    body,
  });
  let submitted = false; // 1 回目で締める（閉じかけのシートの 2 回目を受けない）
  title.addEventListener('input', () => { sheet.rightBtn.disabled = submitted || !title.value.trim(); });
  setTimeout(() => title.focus(), 50);

  async function submit() {
    if (submitted || !title.value.trim()) return;
    submitted = true;
    sheet.rightBtn.disabled = true;
    const input = { title: title.value, artist: artist.value, stage: stage.value, tags: parseTags(tags.value), parts: parts.value, note: note.value };
    sheet.close();
    let addedId = null;
    const r = await addSongAndSearch(state, input, {
      search, searchYear,
      onYear: (id) => { renderList(); refreshSongView(id); },
      save: () => persist(),
      onAdded: (song) => {
        addedId = song.id;
        searching.add(song.id);
        state.stage = song.stage;
        state.query = '';
        document.getElementById('search-input').value = '';
        renderList();
        if (DEMO || store.getApiKey()) toast('振り動画を探しています…');
      },
    });
    if (addedId) {
      searching.delete(addedId);
      refreshSongView(addedId);
    }
    renderList();
    if (r.message) toast(r.message);
    else if (r.song && r.song.video) toast(`「${r.song.title}」に振り動画を付けました`);
  }
}

// ---------- 曲（再生と詳細） ----------

function openSong(id) {
  const get = () => state.songs.find((s) => s.id === id);
  const first = get();
  if (!first) return;

  let player = null;
  let practice = null;
  let timer = null;
  let scrubbing = false;

  const videoBox = el('div', { class: 'video' });
  const controls = el('div', { class: 'player-ctrls' });
  const videoCells = el('div', { class: 'video-line' });
  const details = el('div', {});
  const timelineBox = el('div', { class: 'part-timeline' });
  const marksBox = el('div', { class: 'part-marks' });
  const videoStick = el('div', { class: 'video-stick' }, videoBox, videoCells, timelineBox);
  const body = el('div', {}, videoStick, marksBox, controls, details,
    el('div', { class: 'list' }, el('button', { type: 'button', class: 'cell cell-btn destructive', onclick: () => confirmDelete(get(), () => sheet.close()) }, '曲を削除')));

  const sheet = openSheet({
    title: first.title,
    left: { label: '閉じる', onClick: () => sheet.close() },
    body,
    className: 'song-sheet',
    onClose: () => { teardown(); if (openSongViews.get(id) === refreshView) openSongViews.delete(id); },
  });

  // 検索が終わったときに呼ばれる。動画の所が空なら描き直し、そうでなければ候補の数だけ直す
  function refreshView() {
    if (!sheet.wrap.isConnected) return;
    if (videoBox.classList.contains('is-empty')) mountVideo();
    else renderVideoCells();
    syncYearField();
  }
  openSongViews.set(id, refreshView);

  // 動画の上の受け皿: タップで再生・一時停止、ピンチで 1〜3 倍、拡大中は 1 本指で動かす、
  // 左右の端を 2 回タップで 5 秒戻す・送る、真ん中を 2 回タップで拡大を戻す。
  // 受け皿が YouTube のプレーヤーへのタッチを止めるので、YouTube の操作パネルは出ない
  function videoTouch(frame) {
    const pad = el('div', { class: 'video-touch', 'aria-label': '動画（タップで再生・一時停止、ピンチで拡大）' });
    let z = 1, tx = 0, ty = 0;
    const pts = new Map();
    let pinch = null, pan = null, down = null, lastTap = 0;
    const clampPan = () => {
      const w = pad.clientWidth || 1, h = pad.clientHeight || 1;
      const mx = ((z - 1) * w) / 2, my = ((z - 1) * h) / 2;
      tx = Math.max(-mx, Math.min(mx, tx)); ty = Math.max(-my, Math.min(my, ty));
    };
    const applyZoom = () => {
      clampPan();
      const set = (k, v) => { if (typeof frame.style.setProperty === 'function') frame.style.setProperty(k, v); };
      set('--z', String(z)); set('--tx', `${tx}px`); set('--ty', `${ty}px`);
      frame.classList.toggle('zoomed', z > 1.01);
    };
    const dist = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
    pad.addEventListener('pointerdown', (e) => {
      try { pad.setPointerCapture(e.pointerId); } catch { /* なくても動く */ }
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) { pinch = { d: dist(), z }; pan = null; down = null; }
      else if (pts.size === 1) { down = { x: e.clientX, y: e.clientY, t: Date.now() }; pan = { x: e.clientX, y: e.clientY, tx, ty }; }
    });
    pad.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size === 2) { z = Math.max(1, Math.min(3, pinch.z * (dist() / pinch.d))); applyZoom(); return; }
      if (pan && pts.size === 1 && z > 1.01) {
        tx = pan.tx + (e.clientX - pan.x); ty = pan.ty + (e.clientY - pan.y); applyZoom();
      }
    });
    const up = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (pts.size === 0 && down && e.type === 'pointerup') {
        const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
        if (moved < 10 && Date.now() - down.t < 350) tap(e.clientX);
      }
      if (pts.size === 0) { down = null; pan = null; }
    };
    // 1 回のタップは少し待ってから再生・一時停止にする（2 回目が来たら、そちらを採る）。
    // 左 3 分の 1 を 2 回タップで 5 秒戻す・右 3 分の 1 で 5 秒送る（続けてタップすると、そのたびに 5 秒）・真ん中は拡大を戻す
    let pending = null, streak = null;
    const side = (x) => {
      const r = typeof pad.getBoundingClientRect === 'function' ? pad.getBoundingClientRect() : null;
      const left = r ? r.left : 0, w = (r && r.width) || pad.clientWidth || 1;
      const f = (x - left) / w;
      return f < 1 / 3 ? 'back' : f > 2 / 3 ? 'forward' : 'center';
    };
    const flash = (where) => {
      const tip = el('div', { class: `skip-flash ${where}`, text: where === 'back' ? '↺ 5秒' : '5秒 ↻' });
      pad.append(tip);
      setTimeout(() => tip.remove(), 500);
    };
    const skip = (where) => {
      if (!practice) return;
      if (where === 'back') practice.back(); else practice.forward();
      update(); flash(where);
    };
    function tap(x) {
      const now = Date.now();
      const where = side(x);
      if (streak && streak.where === where && now - streak.t < 600) { streak.t = now; skip(where); return; }
      streak = null;
      if (pending && now - pending.t < TAP_WAIT) {
        clearTimeout(pending.timer); pending = null;
        if (where === 'center') { z = 1; tx = 0; ty = 0; applyZoom(); return; }
        streak = { where, t: now }; skip(where); return;
      }
      pending = { t: now, timer: setTimeout(() => { pending = null; if (practice && pad.isConnected) { practice.togglePlay(); update(); } }, TAP_WAIT) };
    }
    pad.addEventListener('pointerup', up);
    pad.addEventListener('pointercancel', up);
    applyZoom();
    return pad;
  }

  // 全画面のときだけ出す、下の小さな操作
  function fullBar() {
    const play = el('button', { type: 'button', class: 'full-btn full-play', 'aria-label': '再生', onclick: () => { practice.togglePlay(); update(); } }, '▶︎');
    const bar = el('div', { class: 'full-bar' },
      el('button', { type: 'button', class: 'full-btn', 'aria-label': '5 秒戻す', onclick: () => { practice.back(); update(); } }, '↺5'),
      play,
      el('button', { type: 'button', class: 'full-btn', 'aria-label': '5 秒送る', onclick: () => { practice.forward(); update(); } }, '↻5'),
      el('button', { type: 'button', class: 'full-btn full-close', 'aria-label': '全画面を閉じる', onclick: () => setFull(false) }, '✕'));
    fullPlay = play;
    return bar;
  }
  let fullPlay = null;
  function setFull(on) {
    videoBox.classList.toggle('full', !!on);
    document.documentElement.classList.toggle('video-full', !!on);
  }

  // 帯は動画と一緒に残し、印を直すボタンはスクロールに流す。
  let editingMarks = false, timelineDuration = null;
  let timelineSegments = [], segmentButtons = [], playhead = null, partStatus = null;
  let cancelPresses = [];
  function renderMarks() {
    cancelPresses.forEach((cancel) => cancel());
    cancelPresses = [];
    marksBox.textContent = '';
    timelineBox.textContent = '';
    segmentButtons = []; playhead = null; partStatus = null;
    const song = get();
    if (!song || !song.video || !practice) return;
    practice.setParts(song.parts);
    const parts = splitParts(song.parts);
    const marks = practice.marks;
    const duration = player.getDuration();
    timelineDuration = duration;
    timelineSegments = practice.segments();
    if (!parts.length) {
      timelineBox.append(el('p', { class: 'footnote', text: 'Parts を選ぶと、ここにパートの帯が出ます' }));
      return;
    }
    if (!(duration > 0)) {
      // 動画の長さが分かるまでは、帯と同じ形で待たせる（出たときに下がずれないように）
      timelineBox.append(el('div', { class: 'part-track skel', role: 'img', 'aria-label': 'パートの帯（動画を読み込んでいます）' }),
        el('p', { class: 'part-status', 'aria-hidden': 'true' }, ' '));
    } else {
      const track = el('div', { class: 'part-track', 'aria-label': 'パートの帯' });
      timelineSegments.forEach((segment, i) => {
        const name = segment.parts.join('/');
        const label = el('span', { class: 'part-label', text: segment.parts.map((p) => PART_SHORT[p] || p).join('/') });
        const button = el('button', { type: 'button', class: `part-segment tone-${i % 2}${name ? '' : ' unnamed'}`,
          'aria-label': `${name || '最初の印より前'} ${formatTime(segment.start)}–${formatTime(segment.end)}`, 'aria-pressed': 'false' }, label);
        button.style.width = `${(segment.end - segment.start) / duration * 100}%`;
        cancelPresses.push(bindPartPress(button, {
          tap: () => { practice.seekSegment(segment.start); update(); },
          hold: () => {
            if (!segment.parts.length) return;
            const r = practice.loopPart(segment.parts[0]);
            if (!r.ok) toast(r.message);
            update();
          },
        }));
        segmentButtons.push({ button, label, segment });
        track.append(button);
      });
      playhead = el('div', { class: 'part-playhead', 'aria-hidden': 'true' });
      track.append(playhead);
      partStatus = el('p', { class: 'part-status' });
      timelineBox.append(track, partStatus);
    }
    const buttons = el('div', { class: 'chips mark-chips' });
    const set = (p) => {
      const wasOn = practice.loop?.on;
      const t = practice.setMark(p);
      // くり返し解除の通知を、印の追加通知で上書きしない。
      if (t !== null && !(wasOn && !practice.loop?.on)) toast(`${p} を ${formatTime(t)} に付けました`);
      renderMarks(); update();
    };
    for (const p of parts) {
      const has = Object.hasOwn(marks, p);
      if (editingMarks && has) {
        buttons.append(el('div', { class: 'mark-edit-group' },
          el('span', { text: `${p} ${formatTime(marks[p])}` }),
          el('button', { type: 'button', class: 'mark-set', disabled: !(duration > 0), 'aria-label': `${p} を今の位置にする`, onclick: () => set(p) }, '今の位置にする'),
          el('button', { type: 'button', class: 'mark-remove', disabled: !(duration > 0), 'aria-label': `${p} の印を外す`, onclick: () => {
            practice.removeMark(p); renderMarks(); update();
          } }, '外す')));
      } else {
        buttons.append(el('button', { type: 'button', class: `mark-chip ${has ? 'marked' : 'mark-set unset'}`, disabled: !(duration > 0),
          onclick: () => { if (!has) set(p); } }, has ? [el('span', { text: p }), ' ', el('span', { class: 'mark-time', text: formatTime(marks[p]) })] : `＋ ${p}`));
      }
    }
    buttons.append(el('button', { type: 'button', class: 'mark-edit-toggle', disabled: !(duration > 0), 'aria-pressed': editingMarks ? 'true' : 'false',
      onclick: () => { editingMarks = !editingMarks; renderMarks(); update(); } }, editingMarks ? '終わる' : '印を直す'));
    // 印のないパートがある間は、＋ の使い方も残す（12/31 Codex の点検: 帯の下の文は、今・次のパートが出ると消えるため）
    const someUnset = parts.some((p) => !Object.hasOwn(marks, p));
    marksBox.append(buttons, el('p', { class: 'footnote', text: `帯を押すとそのパートへ。長押しでくり返し、もう一度長押しで解除${someUnset ? '。＋ で今の位置に印を付けます' : ''}` }));
  }
  function updateTimeline(time, duration) {
    if (duration !== timelineDuration) renderMarks();
    if (!playhead || !partStatus) return;
    const { current, next, remaining } = partPosition(timelineSegments, time);
    playhead.style.left = `${Math.max(0, Math.min(100, time / duration * 100))}%`;
    for (const { button, label, segment } of segmentButtons) {
      button.classList.toggle('current', segment === current);
      const looping = matchesPartLoop(practice.loop, segment);
      button.classList.toggle('looping', looping);
      button.setAttribute('aria-pressed', looping ? 'true' : 'false');
      // 実際の区間幅に収まる名前だけを表示。狭い区間もボタンと読み上げ名を残す。
      label.hidden = button.clientWidth < label.textContent.length * 8 + 12;
    }
    const nowText = current?.parts.length ? `今: ${current.parts.join('/')}` : '';
    const nextText = next ? `次の ${next.parts.join('/')} まで ${formatTime(Math.ceil(remaining))}` : '';
    partStatus.textContent = [nowText, nextText].filter(Boolean).join(' ・ ') || '＋ で今の位置に印を付けてください';
  }

  // 練習中は画面を消さない（再生している間だけ。止めたら離す）
  let wakeLock = null, wakeAsking = false, practicedMarked = false;
  function keepAwake(on) {
    const api = navigator.wakeLock;
    if (on && !wakeLock && !wakeAsking && api && typeof api.request === 'function') {
      wakeAsking = true;
      api.request('screen').then((lock) => {
        wakeLock = lock;
        lock.addEventListener?.('release', () => { if (wakeLock === lock) wakeLock = null; });
      }).catch(() => {}).finally(() => { wakeAsking = false; });
    } else if (!on && wakeLock) {
      const lock = wakeLock; wakeLock = null;
      lock.release?.().catch?.(() => {});
    }
  }

  function teardown() {
    keepAwake(false);
    cancelPresses.forEach((cancel) => cancel());
    setFull(false);
    clearInterval(timer);
    timer = null;
    if (player) player.destroy();
    player = null;
    practice = null;
  }

  function save(patch) {
    state.songs = updateSong(state.songs, id, patch);
    persist();
    renderList();
  }

  function showVideoError(message) {
    const over = el('div', { class: 'video-error' },
      el('p', { text: message }),
      el('button', { type: 'button', class: 'link-btn', onclick: () => openCandidates(id, mountVideo) }, 'ほかの動画にする'));
    videoBox.append(over);
  }

  function emptyVideo() {
    const busy = searching.has(id);
    const findBtn = el('button', { type: 'button', class: 'pill-btn', disabled: busy }, busy ? '探しています…' : '振り動画を探す');
    findBtn.addEventListener('click', async () => {
      if (searching.has(id)) return; // 同じ曲を 2 回探さない
      searching.add(id);
      findBtn.disabled = true;
      findBtn.textContent = '探しています…';
      let r;
      try {
        r = await findVideo(state, id, { search, save: () => persist() });
      } finally {
        searching.delete(id);
      }
      renderList();
      refreshSongView(id);
      if (!r.ok && r.message) toast(r.message);
    });
    return el('div', { class: 'video-empty' },
      el('p', { text: '振り動画がまだありません' }),
      findBtn,
      el('button', { type: 'button', class: 'link-btn', onclick: () => openCandidates(id, mountVideo) }, 'YouTube の URL を貼る'));
  }

  function mountVideo() {
    teardown();
    videoBox.textContent = '';
    controls.textContent = '';
    timelineBox.textContent = '';
    marksBox.textContent = '';
    timelineDuration = null; editingMarks = false;
    const song = get();
    renderVideoCells();
    if (!song) return;
    if (!song.video) {
      videoBox.classList.add('is-empty');
      videoStick.classList.remove('stuck');
      videoBox.append(emptyVideo());
      controls.hidden = true;
      return;
    }
    videoBox.classList.remove('is-empty');
    videoStick.classList.add('stuck');
    const frame = el('div', { class: 'video-frame' });
    videoBox.append(frame);
    if (DEMO) {
      player = createFakePlayer({ container: frame, duration: demoDuration(song.video.id) });
    } else {
      player = createYouTubePlayer({
        container: frame,
        videoId: song.video.id,
        onReady: () => { if (practice) practice.apply(); update(); },
        onError: (code) => showVideoError(playerErrorMessage(code)),
        onLoadFailed: () => showVideoError('動画を読み込めませんでした。通信を確かめてください。'),
      });
    }
    practice = createPractice({ player, song, onChange: save, onMessage: toast });
    if (DEMO) practice.apply();
    videoBox.append(videoTouch(frame), fullBar());
    window.__danceDemo = DEMO ? { player, practice } : undefined;
    buildControls();
    controls.hidden = false;
    timer = setInterval(() => { if (practice) { practice.tick(); update(); } }, 250);
  }

  // 位置のバー・時刻・ボタン
  let ui = null;
  function buildControls() {
    const range = el('input', { type: 'range', class: 'scrub-range', min: '0', max: '100', step: '0.1', value: '0', 'aria-label': '再生位置' });
    range.addEventListener('input', () => { scrubbing = true; ui.cur.textContent = formatTime(Number(range.value)); });
    range.addEventListener('change', () => { if (player) player.seekTo(Number(range.value)); scrubbing = false; update(); });
    const loopBar = el('div', { class: 'loop-bar', hidden: true });
    const played = el('div', { class: 'scrub-played' });
    const cur = el('span', { text: '0:00' });
    const loopLabel = el('span', { class: 'loop-label' });
    const dur = el('span', { text: '0:00' });
    const playBtn = el('button', { type: 'button', class: 'play', 'aria-label': '再生', onclick: () => { practice.togglePlay(); update(); } }, '▶︎');
    const rateBtns = RATE_CHOICES.map((r) => el('button', {
      type: 'button', class: 'seg-item', 'data-rate': String(r),
      onclick: () => { if (practice.setRate(r)) update(); },
    }, el('span', { class: 'seg-label', text: String(r) })));
    const mirrorSw = el('button', { type: 'button', class: 'switch', role: 'switch', 'aria-checked': 'false', 'aria-label': '左右反転（鏡）', onclick: () => { practice.setMirror(!practice.mirror); update(); } });
    const loopSw = el('button', {
      type: 'button', class: 'switch', role: 'switch', 'aria-checked': 'false', 'aria-label': '区間をくり返す',
      onclick: () => { const r = practice.setLoopOn(!(practice.loop && practice.loop.on)); if (!r.ok) toast(r.message); update(); },
    });
    const markStart = el('button', { type: 'button', class: 'mark-btn', onclick: () => { const r = practice.mark('start'); if (r.message) toast(r.message); update(); } });
    const markEnd = el('button', { type: 'button', class: 'mark-btn', onclick: () => { const r = practice.mark('end'); if (r.message) toast(r.message); update(); } });
    controls.append(
      el('div', { class: 'scrub' }, el('div', { class: 'scrub-track' }, played, loopBar), range),
      el('div', { class: 'times' }, cur, loopLabel, dur),
      el('div', { class: 'ctrls' },
        el('button', { type: 'button', class: 'skip', 'aria-label': '5 秒戻す', onclick: () => { practice.back(); update(); } }, el('i', { text: '↺' }), '5秒'),
        playBtn,
        el('button', { type: 'button', class: 'skip', 'aria-label': '5 秒送る', onclick: () => { practice.forward(); update(); } }, el('i', { text: '↻' }), '5秒')),
      el('button', { type: 'button', class: 'pill-btn full-open', onclick: () => setFull(true) }, '全画面で見る'),
      el('div', { class: 'sec', text: '速さ' }),
      el('div', { class: 'seg rates', role: 'group', 'aria-label': '速さ' }, rateBtns),
      el('div', { class: 'list' },
        el('div', { class: 'cell' }, el('span', { text: '左右反転（鏡）' }), mirrorSw),
        el('div', { class: 'cell' }, el('span', { text: '区間をくり返す' }), loopSw),
        el('div', { class: 'cell marks' }, markStart, markEnd)));
    ui = { range, loopBar, played, cur, loopLabel, dur, playBtn, rateBtns, mirrorSw, loopSw, markStart, markEnd };
    renderMarks();
    update();
  }

  function update() {
    if (!ui || !player || !practice) return;
    const d = player.getDuration();
    const t = player.getCurrentTime();
    updateTimeline(t, d);
    if (player.render) player.render();
    ui.range.max = String(d > 0 ? d : 100);
    if (!scrubbing) { ui.range.value = String(t); ui.cur.textContent = formatTime(t); }
    ui.dur.textContent = formatTime(d);
    ui.played.style.width = d > 0 ? `${Math.min(100, (t / d) * 100)}%` : '0%';
    const playing = player.isPlaying();
    keepAwake(playing);
    if (playing && !practicedMarked) { practicedMarked = true; save({ practicedAt: new Date().toISOString() }); }
    ui.playBtn.textContent = playing ? '❚❚' : '▶︎';
    ui.playBtn.setAttribute('aria-label', playing ? '一時停止' : '再生');
    if (fullPlay) { fullPlay.textContent = playing ? '❚❚' : '▶︎'; fullPlay.setAttribute('aria-label', playing ? '一時停止' : '再生'); }
    const avail = practice.availableRates();
    ui.rateBtns.forEach((b) => {
      const r = Number(b.dataset.rate);
      b.disabled = avail.length > 0 && !avail.includes(r);
      b.classList.toggle('on', r === practice.rate);
      b.setAttribute('aria-pressed', r === practice.rate ? 'true' : 'false');
    });
    ui.mirrorSw.setAttribute('aria-checked', practice.mirror ? 'true' : 'false');
    const loop = practice.loop;
    ui.loopSw.setAttribute('aria-checked', loop && loop.on ? 'true' : 'false');
    if (loop && d > 0) {
      ui.loopBar.hidden = false;
      ui.loopBar.style.left = `${(loop.start / d) * 100}%`;
      ui.loopBar.style.width = `${(Math.min(loop.end, d) - loop.start) / d * 100}%`;
      ui.loopBar.classList.toggle('off', !loop.on);
    } else ui.loopBar.hidden = true;
    ui.loopLabel.textContent = loop ? `くり返し ${formatTime(loop.start)}–${formatTime(loop.end)}` : '';
    const dr = practice.draft;
    ui.markStart.textContent = `ここから ${dr.start !== null && dr.start !== undefined ? formatTime(dr.start) : '--:--'}`;
    ui.markEnd.textContent = `ここまで ${dr.end !== null && dr.end !== undefined ? formatTime(dr.end) : '--:--'}`;
  }

  function renderVideoCells() {
    videoCells.textContent = '';
    const song = get();
    if (!song || !song.video) { videoCells.hidden = true; return; }
    videoCells.hidden = false;
    // 動画の真下に 1 行: 元の動画の名前（小さく）と、YouTube のアプリで開く・ほかの動画にする のアイコン
    videoCells.append(
      el('div', { class: 'video-line-text' },
        el('span', { class: 'vl-title', text: song.video.title || 'YouTube の動画' }),
        song.video.channel ? el('span', { class: 'vl-channel', text: song.video.channel }) : null),
      youtubeLink(song.video.id),
      el('button', { type: 'button', class: 'vl-icon swap', 'aria-label': `ほかの動画にする（候補 ${song.candidates.length} 本）`, onclick: () => openCandidates(id, mountVideo) }, '⇄'));
  }

  // YouTube のアプリで、今の位置から開く（Premium なら広告なし・オフライン保存した動画も再生できる。速さ・くり返しは使えない）
  function youtubeLink(videoId) {
    const a = el('a', { class: 'vl-icon yt', target: '_blank', rel: 'noopener', 'aria-label': 'YouTube のアプリで開く' }, el('span', { class: 'yt-mark', 'aria-hidden': 'true', text: '▶' }));
    const at = () => Math.floor(practice && player ? player.getCurrentTime() || 0 : 0);
    const href = () => `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}${at() > 0 ? `&t=${at()}s` : ''}`;
    a.setAttribute('href', href());
    a.addEventListener('click', () => { a.setAttribute('href', href()); if (practice && player && player.isPlaying && player.isPlaying()) { practice.togglePlay(); update(); } });
    return a;
  }

  let yearInput = null, yearButton = null, yearStatus = null;
  let findingYear = false;
  function syncYearField() {
    if (!get() || !yearInput) return;
    if (!yearInput.isEditing()) yearInput.value = get().year ?? '';
    yearButton.hidden = get().year !== null;
    const bulkRunning = bulkYearSearch.snapshot().running;
    yearButton.disabled = findingYear || bulkRunning;
    yearStatus.hidden = !bulkRunning || get().year !== null;
  }

  function renderDetails() {
    details.textContent = '';
    const song = get();
    if (!song) return;
    const title = el('input', { class: 'field-input', type: 'text', value: song.title, autocomplete: 'off' });
    title.addEventListener('input', () => touchYearSearch(state, id));
    title.addEventListener('change', () => {
      touchYearSearch(state, id);
      if (!title.value.trim()) { title.value = get().title; toast('曲名は空にできません'); return; }
      save({ title: title.value });
      sheet.titleEl.textContent = get().title;
    });
    const artist = el('input', { class: 'field-input', type: 'text', value: song.artist, placeholder: '任意', autocomplete: 'off' });
    artist.addEventListener('input', () => touchYearSearch(state, id));
    artist.addEventListener('change', () => { touchYearSearch(state, id); save({ artist: artist.value }); });
    let tagChipsBox = null;
    const pickedArtists = artistChips(artist, (v) => { touchYearSearch(state, id); save({ artist: v }); if (tagChipsBox && tagChipsBox.redraw) tagChipsBox.redraw(); });
    const artistCell = pickedArtists ? el('div', { class: 'cell chips-cell' }, pickedArtists) : null;
    yearInput = el('input', { class: 'field-input release-year', type: 'text', inputmode: 'numeric', value: song.year ?? '', 'aria-label': 'リリース年', placeholder: '年なし' });
    let yearDirty = false;
    yearInput.addEventListener('input', () => { yearDirty = true; touchYearSearch(state, id); });
    yearInput.isEditing = () => yearDirty;
    yearInput.addEventListener('change', () => {
      touchYearSearch(state, id);
      yearDirty = false;
      const year = parseYearInput(yearInput.value);
      if (year !== undefined) save({ year });
      syncYearField();
    });
    yearButton = el('button', { type: 'button', class: 'year-search', hidden: song.year !== null, onclick: async () => {
      if (bulkYearSearch.snapshot().running || findingYear) return;
      findingYear = true;
      syncYearField();
      const year = await findYear(state, id, { searchYear, save: () => persist(), onYear: (id) => { renderList(); refreshSongView(id); } });
      findingYear = false;
      syncYearField();
      if (year === null && get()?.year === null) toast('見つかりませんでした');
    } }, '探す');
    yearStatus = el('small', { class: 'muted year-search-status', text: 'まとめて探しています', role: 'status' });
    syncYearField();
    const yearCell = el('div', { class: 'cell year-cell' }, fieldCell('リリース年', yearInput), yearButton, yearStatus);

    const stage = stageSelect(song.stage);
    stage.addEventListener('change', () => {
      state.songs = setStage(state.songs, id, stage.value);
      persist();
      renderList();
      renderDetails();
    });
    const tags = el('input', { class: 'field-input', type: 'text', value: song.tags.join('、'), placeholder: 'girls、hiphop', autocomplete: 'off' });
    tags.addEventListener('change', () => save({ tags: parseTags(tags.value) }));
    tagChipsBox = tagChips(tags, (v) => save({ tags: v }), artist);
    const parts = partsPicker(song.parts, (v) => { save({ parts: v }); renderMarks(); update(); });
    const note = el('textarea', { class: 'field-input note', rows: '2', placeholder: 'Comment' });
    note.value = song.note;
    note.addEventListener('change', () => save({ note: note.value }));

    const groups = [
      el('div', { class: 'sec', text: 'Details' }),
      el('div', { class: 'list' }, fieldCell('Title', title), el('label', { class: 'cell field' }, note), fieldCell('Status', stage)),
      el('div', { class: 'list' }, fieldCell('Artist', artist), artistCell, yearCell, fieldCell('Tags', tags), el('div', { class: 'cell chips-cell' }, tagChipsBox)),
      el('div', { class: 'sec', text: 'Parts' }),
      el('div', { class: 'list' }, el('div', { class: 'cell chips-cell' }, parts.el)),
    ];
    groups.push(...myVideoGroup(song));
    details.append(...groups);
  }

  // 撮った動画: 写真アプリの動画から 1 コマを切り出して貼る（動画そのものは保存しない）
  function myVideoGroup(song) {
    const input = el('input', { type: 'file', accept: 'video/*' });
    input.hidden = true;
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      input.value = '';
      if (!file) return;
      toast('動画から 1 コマを取り出しています…');
      try {
        const myVideo = await frameFromVideo(file);
        if (!get()) return;
        save({ myVideo });
        renderList();
        renderDetails();
        toast('撮った動画の 1 コマを貼りました');
      } catch {
        toast('この動画から 1 コマを取り出せませんでした');
      }
    });
    const pick = (label) => el('button', { type: 'button', class: 'cell cell-btn', onclick: () => input.click() }, label);
    // 再生: そのたびに写真から選んで、このアプリの中で再生する（動画は保存しない）
    const playInput = el('input', { type: 'file', accept: 'video/*' });
    playInput.hidden = true;
    playInput.addEventListener('change', () => {
      const file = playInput.files && playInput.files[0];
      playInput.value = '';
      if (!file) return;
      toast('動画を開いています…');
      videos.remember(id, file);
      openMyVideoPlayer(file, id, () => renderDetails());
      renderDetails();
      // まだ 1 コマを貼っていなければ、ついでに貼る
      if (get() && !get().myVideo) frameFromVideo(file).then((myVideo) => { if (get()) { save({ myVideo }); renderList(); renderDetails(); } }).catch(() => {});
    });
    // 覚えている（または保存した）動画があれば、選び直さずに再生する
    const known = videos.has(id);
    const playKnown = async () => {
      const blob = await videos.get(id);
      if (!blob) { toast('動画が見つかりませんでした。写真から選び直してください'); renderDetails(); return; }
      openMyVideoPlayer(blob, id, () => renderDetails());
    };
    const playBtn = known
      ? el('button', { type: 'button', class: 'cell cell-btn', onclick: playKnown }, '▶︎ 再生する')
      : el('button', { type: 'button', class: 'cell cell-btn', onclick: () => playInput.click() }, '▶︎ 写真から選んで再生する');
    const repick = known ? el('button', { type: 'button', class: 'cell cell-btn', onclick: () => playInput.click() }, '別の動画を写真から選ぶ') : null;
    const savedInfo = videos.savedInfo(id);
    const savedRow = savedInfo ? el('div', { class: 'cell' }, el('span', { text: `この曲に保存済み（${formatSize(savedInfo.size)}）` }),
      el('button', { type: 'button', class: 'link-btn destructive-text', onclick: () => { videos.remove(id).then(() => { toast('保存した動画を消しました'); renderDetails(); }).catch(() => toast('消せませんでした')); } }, '保存を消す')) : null;
    const howNote = savedInfo ? '保存した動画は書き出しには入りません'
      : known ? 'アプリを閉じるまで、選んだ動画を覚えています。毎回使う曲は、再生画面の「この曲に保存」で残せます'
        : '一度選ぶと、アプリを閉じるまで覚えています';
    const out = [el('div', { class: 'sec', text: '撮った動画' })];
    if (song.myVideo) {
      const v = song.myVideo;
      const added = v.addedAt ? new Date(v.addedAt) : null;
      const info = [v.duration ? `長さ ${formatTime(v.duration)}` : '', added ? `${added.getMonth() + 1}/${added.getDate()} に貼った` : ''].filter(Boolean).join(' · ');
      out.push(el('div', { class: 'list' },
        el('div', { class: 'cell my-video' },
          el('img', { class: 'my-video-thumb', alt: '撮った動画の 1 コマ', src: v.thumb }),
          el('div', { class: 'texts' }, el('div', { class: 't1', text: info || '撮った動画' }), v.name ? el('div', { class: 't2', text: v.name }) : null)),
        playBtn, repick, savedRow,
        pick('1 コマを選び直す'),
        el('button', { type: 'button', class: 'cell cell-btn destructive', onclick: () => { save({ myVideo: null }); renderList(); renderDetails(); } }, '外す')),
      el('p', { class: 'footnote', text: howNote }));
    } else {
      out.push(el('div', { class: 'list' }, playBtn, repick, savedRow, pick('写真から選ぶ（1 コマだけ貼る）')),
        el('p', { class: 'footnote', text: howNote }));
    }
    out.push(input, playInput);
    return out;
  }

  mountVideo();
  renderDetails();
}

// 自分の動画をアプリの中で再生する（保存しない。閉じたら手放す）。細かい速さ・左右反転・5 秒戻す・送る
const MY_RATES = [0.5, 0.75, 0.85, 0.9, 1, 1.25];
function openMyVideoPlayer(file, songId, onChanged = () => {}) {
  const song = state.songs.find((x) => x.id === songId);
  const title = song ? song.title : '撮った動画';
  const url = URL.createObjectURL(file);
  const video = el('video', { class: 'my-player', src: url, playsinline: true, controls: true, preload: 'metadata' });
  video.setAttribute('webkit-playsinline', '');
  const rateBtns = MY_RATES.map((r) => el('button', {
    type: 'button', class: `seg-item ${r === 1 ? 'on' : ''}`, 'data-rate': String(r),
    onclick: () => { video.playbackRate = r; rateBtns.forEach((b) => b.classList.toggle('on', b.dataset.rate === String(r))); },
  }, el('span', { class: 'seg-label', text: String(r) })));
  const mirror = el('button', {
    type: 'button', class: 'switch', role: 'switch', 'aria-checked': 'false', 'aria-label': '左右反転（鏡）',
    onclick: () => { const on = mirror.getAttribute('aria-checked') !== 'true'; mirror.setAttribute('aria-checked', String(on)); video.classList.toggle('mirrored', on); },
  });
  const skip = (d) => { video.currentTime = Math.max(0, Math.min((video.duration || 0), video.currentTime + d)); };
  // 「この曲に保存」: 端末の中に残す（容量を写真アプリと二重に使う）
  function saveCell() {
    const box = el('div', { class: 'list' });
    const draw = () => {
      box.textContent = '';
      if (!videos.canSave) return;
      const info = videos.savedInfo(songId);
      if (info) { box.append(el('div', { class: 'cell' }, el('span', { text: `この曲に保存済み（${formatSize(info.size)}）` }), el('span', { class: 'check', text: '✓' }))); return; }
      box.append(el('button', {
        type: 'button', class: 'cell cell-btn',
        onclick: async () => {
          toast('保存しています…');
          try {
            if (navigator.storage && typeof navigator.storage.persist === 'function') navigator.storage.persist().catch(() => {});
            await videos.save(songId, file, file.name || '');
            toast(`この曲に保存しました（${formatSize(file.size)}）`);
            draw(); onChanged();
          } catch { toast('保存できませんでした（容量が足りない可能性）'); }
        },
      }, `この曲に保存する（${formatSize(file.size)}）`));
    };
    draw();
    return box;
  }
  const body = el('div', {},
    el('div', { class: 'my-player-box' }, video),
    el('div', { class: 'ctrls' },
      el('button', { type: 'button', class: 'skip', 'aria-label': '5 秒戻す', onclick: () => skip(-5) }, el('i', { text: '↺' }), '5秒'),
      el('button', { type: 'button', class: 'skip', 'aria-label': '5 秒送る', onclick: () => skip(5) }, el('i', { text: '↻' }), '5秒')),
    el('div', { class: 'sec', text: '速さ' }),
    el('div', { class: 'seg rates', role: 'group', 'aria-label': '速さ' }, rateBtns),
    el('div', { class: 'list' }, el('div', { class: 'cell' }, el('span', { text: '左右反転（鏡）' }), mirror)),
    saveCell());
  const sheet = openSheet({ title, left: { label: '閉じる', onClick: () => sheet.close() }, body, onClose: () => { try { video.pause(); } catch { /* なくてよい */ } URL.revokeObjectURL(url); } });
}

function openCandidates(id, onChosen) {
  const song = state.songs.find((s) => s.id === id);
  if (!song) return;
  const choose = (video) => {
    state.songs = chooseVideo(state.songs, id, video);
    persist();
    renderList();
    sheet.close();
    if (onChosen) onChosen();
  };
  const cands = song.candidates.map((c) => el('button', { type: 'button', class: 'cell cand', onclick: () => choose(c) },
    thumbEl(c, 'thumb big'),
    el('div', { class: 'texts' },
      el('div', { class: 't1 small', text: c.title || 'YouTube の動画' }),
      el('div', { class: 't2', text: c.channel })),
    song.video && song.video.id === c.id ? el('span', { class: 'check', 'aria-label': '選んでいる' }, '✓') : null));
  const url = el('input', { class: 'field-input', type: 'url', placeholder: 'https://youtu.be/…', autocomplete: 'off', inputmode: 'url' });
  const apply = () => {
    const vid = parseVideoId(url.value);
    if (!vid) { toast('YouTube の動画の URL を読み取れませんでした'); return; }
    const known = song.candidates.find((c) => c.id === vid);
    choose(known || { id: vid, title: '', channel: '' });
  };
  url.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
  const body = el('div', {},
    el('div', { class: 'sec', text: '候補' }),
    cands.length ? el('div', { class: 'list' }, cands) : el('p', { class: 'footnote', text: '候補はまだありません' }),
    el('div', { class: 'sec', text: 'YouTube の URL を貼る' }),
    el('div', { class: 'list' }, el('label', { class: 'cell field' }, url), el('button', { type: 'button', class: 'cell cell-btn', onclick: apply }, '差し替える')),
    el('p', { class: 'footnote', text: '差し替えると、くり返す区間は消えます' }));
  const sheet = openSheet({ title: 'ほかの動画にする', left: { label: 'キャンセル', onClick: () => sheet.close() }, body });
}

// ---------- 設定・書き出し・読み込み ----------

async function exportData() {
  const textValue = JSON.stringify(buildExport(state.songs, undefined, state.kinds, state.artistInfo), null, 2);
  const name = exportFileName();
  try {
    const file = typeof File === 'function' ? new File([textValue], name, { type: 'application/json' }) : null;
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: name });
      return;
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return;
  }
  const url = URL.createObjectURL(new Blob([textValue], { type: 'application/json' }));
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast(`${name} を書き出しました`);
}

async function importFile(file) {
  let textValue;
  try { textValue = await file.text(); } catch { toast('ファイルを読めませんでした'); return; }
  const r = parseImport(textValue);
  if (!r.ok) { toast(r.error); return; }
  if (!r.songs.length) { toast(`読み込める曲がありませんでした（飛ばした行 ${r.skipped}）`); return; }
  const lines = STAGES.map((s) => `${s.label} ${r.counts[s.id]}`).join('・');
  const same = countFillTargets(state.songs, r.songs);
  openAlert({
    title: `${r.songs.length} 曲を読み込みます`,
    message: `${lines}${r.skipped ? `\n形の合わない ${r.skipped} 行は飛ばします` : ''}\n今の ${state.songs.length} 曲に足すか、置き換えるかを選んでください${same ? `\n「同じ曲名に足す」は、今ある同じ曲名の ${same} 曲に、アーティストと年（空のときだけ）とタグを足します` : ''}`,
    buttons: [
      same ? { label: `同じ曲名の ${same} 曲に足す`, onClick: () => doFill() } : null,
      { label: '追加する', onClick: () => doImport('add') },
      { label: '置き換える', style: 'destructive', onClick: () => doImport('replace') },
      { label: 'やめる', style: 'cancel' },
    ],
  });
  // 読み込んだファイルのタグの種類を足す（この端末で決めた種類を優先）
  const mergeKinds = () => { setKinds({ ...r.tagKinds, ...state.kinds }); setArtistInfo({ ...r.artistInfo, ...state.artistInfo }); };
  function doFill() {
    mergeKinds();
    const before = state.songs;
    const f = applyFill(state.songs, r.songs);
    state.songs = f.songs;
    if (!persist() && store.lastSaveError() === 'quota') {
      state.songs = before;
      renderList();
      toast(`${QUOTA_MESSAGE}。読み込みを取りやめました`);
      return;
    }
    renderList();
    toast(`${f.filled} 曲にアーティスト・タグ・年を足しました`);
  }
  function doImport(mode) {
    mergeKinds();
    const before = state.songs;
    if (mode === 'replace') bulkYearSearch.beforeReplace();
    state.songs = applyImport(state.songs, r.songs, mode);
    if (!persist()) {
      if (store.lastSaveError() === 'quota') {
        // 端末に残せなかったので、画面も読み込む前に戻す（成功とは言わない）
        state.songs = before;
        renderList();
        toast(`${QUOTA_MESSAGE}。読み込みを取りやめました`);
        return;
      }
      renderList();
      toast(`${r.songs.length} 曲を読み込みました（この端末には保存できていません）`);
      return;
    }
    renderList();
    toast(mode === 'add' ? `${r.songs.length} 曲を足しました` : `${r.songs.length} 曲に置き換えました`);
  }
}

// 設定の「タグ」: 押すと、全部の曲でまとめて名前を変える・種類を変える・消す
function tagSettings(render) {
  const names = tagList(state.songs, state.kinds);
  if (!names.length) return [];
  const count = (t) => state.songs.filter((s) => (s.tags || []).includes(t)).length;
  const kindLabel = (t) => TAG_KINDS.find((k) => k.id === kindOf(t, state.kinds)).label;
  const apply = (from, to, done) => {
    const before = state.songs;
    const r = renameTag(state.songs, from, to);
    state.songs = r.songs;
    if (!persist() && store.lastSaveError() === 'quota') { state.songs = before; toast(QUOTA_MESSAGE); return; }
    // 種類は新しい名前に付いていく（新しい名前が候補なら、候補の種類）
    const kinds = { ...state.kinds };
    const k = kinds[from];
    delete kinds[from];
    if (to && k && !Object.values(PRESET_TAGS).some((l) => l.includes(to)) && !kinds[to]) kinds[to] = k;
    setKinds(kinds);
    if (state.tags.includes(from)) setTagFilter(state.tags.map((t) => (t === from ? to : t)).filter(Boolean));
    renderList(); render(); toast(done(r.changed));
  };
  const pickKind = (t) => openAlert({
    title: `「${t}」の種類`,
    message: `今は ${kindLabel(t)}`,
    buttons: [
      ...TAG_KINDS.filter((k) => k.id !== 'artist').map((k) => ({
        label: k.label,
        onClick: () => { setKinds({ ...state.kinds, [t]: k.id }); renderList(); render(); toast(`「${t}」を${k.label}にしました`); },
      })),
      { label: 'やめる', style: 'cancel' },
    ],
  });
  const act = (t) => openAlert({
    title: `タグ「${t}」（${kindLabel(t)}・${count(t)} 曲）`,
    message: '全部の曲でまとめて変えます',
    buttons: [
      { label: '名前を変える', onClick: () => {
        const to = (window.prompt(`「${t}」の新しい名前`, t) || '').trim();
        if (!to || to === t) return;
        apply(t, to, (n) => `${n} 曲のタグを「${to}」にしました`);
      } },
      { label: '種類を変える', onClick: () => pickKind(t) },
      { label: '消す', style: 'destructive', onClick: () => apply(t, '', (n) => `${n} 曲から「${t}」を消しました`) },
      { label: 'やめる', style: 'cancel' },
    ],
  });
  return [
    el('div', { class: 'sec', text: 'タグ' }),
    el('div', { class: 'list' }, names.map((t) => el('button', { type: 'button', class: 'cell cell-btn tag-row', onclick: () => act(t) },
      el('span', { class: `tag-dot ${kindClass(t)}`, 'aria-hidden': 'true' }),
      el('span', { text: t }), el('span', { class: 'val', text: `${kindLabel(t)} · ${count(t)} 曲` })))),
    el('p', { class: 'footnote', text: '同じ名前に変えると 1 つにまとまります' }),
  ];
}

// 設定の「Artist」: 押すと、全部の曲でまとめて名前を変える・消す（打ち間違いを直す）
function artistSettings(render) {
  const names = artistList(state.songs);
  if (!names.length) return [];
  const count = (a) => state.songs.filter((s) => (s.artist || '').trim() === a).length;
  const apply = (from, to, done) => {
    const before = state.songs;
    const r = renameArtist(state.songs, from, to);
    state.songs = r.songs;
    if (!persist() && store.lastSaveError() === 'quota') { state.songs = before; toast(QUOTA_MESSAGE); return; }
    if (state.artistInfo[from]) {
      const info = { ...state.artistInfo };
      if (to && !info[to]) info[to] = info[from];
      delete info[from];
      setArtistInfo(info);
    }
    const key = ARTIST_PREFIX + from;
    if (state.tags.includes(key)) setTagFilter(state.tags.map((t) => (t === key ? (to ? ARTIST_PREFIX + to : '') : t)).filter(Boolean));
    renderList(); render(); toast(done(r.changed));
  };
  const infoText = (a) => { const i = state.artistInfo[a]; return i ? [i.group, i.gen].filter(Boolean).join(' · ') : ''; };
  const setInfo = (a, patch) => {
    const cur = state.artistInfo[a] || { group: '', gen: '' };
    setArtistInfo({ ...state.artistInfo, [a]: { ...cur, ...patch } });
    renderList(); render();
  };
  const pickGen = (a) => openAlert({
    title: `${a} の世代`, message: '',
    buttons: [...PRESET_TAGS.gen.map((g) => ({ label: g, onClick: () => setInfo(a, { gen: g }) })), { label: 'なし', onClick: () => setInfo(a, { gen: '' }) }, { label: 'やめる', style: 'cancel' }],
  });
  const pickGroup = (a) => openAlert({
    title: `${a} は`, message: '決めると、この人の曲に自動でタグが付きます',
    buttons: [...PRESET_TAGS.group.map((g) => ({ label: g, onClick: () => { setInfo(a, { group: g }); pickGen(a); } })), { label: 'なし', onClick: () => { setInfo(a, { group: '' }); pickGen(a); } }, { label: 'やめる', style: 'cancel' }],
  });
  const act = (a) => openAlert({
    title: `アーティスト「${a}」（${count(a)} 曲）`,
    message: infoText(a) ? `今は ${infoText(a)}` : 'グループ・世代はまだ決めていません',
    buttons: [
      { label: 'グループ・世代を決める', onClick: () => pickGroup(a) },
      { label: '名前を変える', onClick: () => {
        const to = (window.prompt(`「${a}」の新しい名前`, a) || '').trim();
        if (!to || to === a) return;
        apply(a, to, (n) => `${n} 曲のアーティストを「${to}」にしました`);
      } },
      { label: '消す', style: 'destructive', onClick: () => apply(a, '', (n) => `${n} 曲のアーティストを空にしました`) },
      { label: 'やめる', style: 'cancel' },
    ],
  });
  return [
    el('div', { class: 'sec', text: 'Artist' }),
    el('div', { class: 'list artist-settings' }, names.map((a) => el('button', { type: 'button', class: 'cell cell-btn tag-row artist-row', onclick: () => act(a) },
      el('span', { class: 'tag-dot k-artist', 'aria-hidden': 'true' }),
      el('span', { text: a }), el('span', { class: 'val', text: `${infoText(a) ? `${infoText(a)} · ` : ''}${count(a)} 曲` })))),
    el('p', { class: 'footnote', text: 'グループ・世代を決めると、その人の曲に自動でタグが付きます' }),
  ];
}

// 設定の「保存した動画」: 曲ごとの大きさと合計。押すと消せる
function videoSettings(render) {
  const list = videos.savedList();
  if (!list.length) return [];
  const total = list.reduce((a, v) => a + (v.size || 0), 0);
  const name = (id) => (state.songs.find((s) => s.id === id) || {}).title || '（消した曲）';
  return [
    el('div', { class: 'sec', text: `保存した動画（合計 ${formatSize(total)}）` }),
    el('div', { class: 'list' }, list.map((v) => el('button', {
      type: 'button', class: 'cell cell-btn tag-row video-row',
      onclick: () => openAlert({
        title: `「${name(v.id)}」の動画を消しますか？`, message: '写真アプリの元の動画は消えません',
        buttons: [{ label: 'キャンセル', style: 'cancel' }, { label: '消す', style: 'destructive', onClick: () => { videos.remove(v.id).then(() => { toast('消しました'); render(); }).catch(() => toast('消せませんでした')); } }],
      }),
    }, el('span', { text: name(v.id) }), el('span', { class: 'val', text: formatSize(v.size) })))),
    el('p', { class: 'footnote', text: '端末の中にだけあり、書き出しには入りません。アプリを消すと一緒に消えます' }),
  ];
}

function openSettings() {
  const body = el('div', {});
  const yearSection = el('div', {});
  const renderYears = () => {
    const n = state.songs.filter((song) => song.year === null).length;
    const p = bulkYearSearch.snapshot();
    yearSection.textContent = '';
    yearSection.append(...[
      el('div', { class: 'sec', text: 'リリース年' }),
      el('div', { class: 'list' },
        p.running ? el('div', { class: 'cell', role: 'status', text: `探しています ${p.processed} / ${p.total}（入った ${p.found}）` }) : null,
        el('button', {
          type: 'button', class: 'cell cell-btn', 'data-bulk-year': '',
          disabled: p.running ? p.stopping : n === 0,
          onclick: () => { if (bulkYearSearch.snapshot().running) bulkYearSearch.stop(); else void bulkYearSearch.start(); },
        }, p.running ? (p.stopping ? '停止中…' : '止める') : `年のない曲の年を探す（${n} 曲）`)),
      !p.running && n === 0 ? null : el('p', { class: 'footnote', text:
        `iTunes で曲名とアーティストから探します。1 曲ずつ間をあけるので、${p.running ? p.total : n} 曲で約 ${Math.ceil((p.running ? p.total : n) * YEAR_SEARCH_INTERVAL_MS / 60000)} 分かかります。探している間はアプリを開いたままにしてください${DEMO ? '（デモは通信せず、間隔を短くしています）' : ''}` }),
    ].filter(Boolean));
  };
  refreshYearSettings = renderYears;
  const render = () => {
    body.textContent = '';
    renderYears();
    const keyCells = [];
    if (DEMO) {
      keyCells.push(el('div', { class: 'cell' }, el('span', { class: 'muted', text: 'デモでは作り物の検索を使います（キーは使いません）' })));
    } else {
      const key = store.getApiKey();
      if (key) {
        keyCells.push(el('div', { class: 'cell' }, el('span', { text: 'API キー' }), el('span', { class: 'val mono', text: maskKey(key) })));
        keyCells.push(el('button', {
          type: 'button', class: 'cell cell-btn destructive',
          onclick: () => openAlert({
            title: 'API キーを消しますか？', message: 'この端末から消えます。振り動画を自動で探せなくなります',
            buttons: [{ label: 'キャンセル', style: 'cancel' }, { label: '消す', style: 'destructive', onClick: () => { store.clearApiKey(); render(); toast('API キーを消しました'); } }],
          }),
        }, 'キーを消す'));
      } else {
        const input = el('input', { class: 'field-input', type: 'password', placeholder: 'AIza…', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
        keyCells.push(el('label', { class: 'cell field' }, el('span', { class: 'field-label', text: 'API キー' }), input));
        keyCells.push(el('button', {
          type: 'button', class: 'cell cell-btn',
          onclick: () => {
            if (!input.value.trim()) { toast('キーを貼ってください'); return; }
            if (store.setApiKey(input.value)) { render(); toast('API キーを保存しました'); } else toast('保存できません');
          },
        }, 'キーを保存'));
      }
    }
    // null を append すると「null」という文字が入るので除く
    body.append(...[
      el('div', { class: 'sec', text: 'YouTube の API キー' }),
      el('div', { class: 'list' }, keyCells),
      // キーの作り方は、キーを入れる欄があるときだけ出す
      !DEMO && !store.getApiKey() ? el('ol', { class: 'footnote steps' },
        el('li', { text: 'Mac で Google Cloud のコンソールを開き、新しいプロジェクトを作る（請求先アカウントは設定しない）' }),
        el('li', { text: '「API とサービス」→「ライブラリ」で YouTube Data API v3 を有効にする' }),
        el('li', { text: '「認証情報」→「API キー」を作り、ウェブサイトを https://kk-corder.github.io/* に、API を YouTube Data API v3 だけに制限する' }),
        el('li', { text: 'キーをここに貼る（チャット・git には貼らない）' })) : null,
      el('p', { class: 'footnote', text: '1 回探すと 100 ユニット、1 日 10,000 ユニットまで（1 日 100 回ほど）。キーはこの端末の中だけに保存し、書き出しには入りません' }),
      ...tagSettings(render),
      ...artistSettings(render),
      ...videoSettings(render),
      yearSection,
      el('div', { class: 'sec', text: 'バックアップ' }),
      el('div', { class: 'list' },
        el('button', { type: 'button', class: 'cell cell-btn', onclick: () => exportData() }, '書き出す'),
        el('button', { type: 'button', class: 'cell cell-btn', onclick: () => document.getElementById('import-input').click() }, '読み込む')),
      el('p', { class: 'footnote', text: `全部の曲（${state.songs.length} 曲）を 1 つの JSON にします。機種変更のときは、書き出したファイルを新しい iPhone で読み込みます` }),
      DEMO ? el('div', { class: 'sec', text: 'デモ' }) : null,
      DEMO ? el('div', { class: 'list' }, el('button', {
        type: 'button', class: 'cell cell-btn destructive',
        onclick: () => { bulkYearSearch.beforeReplace(); state.songs = demoSongs(); persist(); renderList(); render(); toast('デモのデータを最初に戻しました'); },
      }, 'デモのデータを最初に戻す')) : null,
    ].filter(Boolean));
  };
  render();
  const sheet = openSheet({ title: '設定', right: { label: '完了', bold: true, onClick: () => sheet.close() }, body,
    onClose: () => { if (refreshYearSettings === renderYears) refreshYearSettings = null; } });
}

// ---------- 起動 ----------

function init() {
  const loaded = store.load();
  if (!loaded.ok) setStorageOk(false);
  state.songs = loaded.songs;
  if (DEMO && (!loaded.ok || loaded.empty)) {
    state.songs = demoSongs();
    persist();
  }
  if (loaded.corrupt) toast('保存していたデータが読めなかったため、別の場所に残して空から始めます');
  // 要らないタグ（Choreo・mobHP・スタジオ・エモゼミ）を 1 回だけ外す。あとで同じ名前を自分で付け直しても、もう外さない
  const DROP_DONE_KEY = DEMO ? 'dance-song-list-demo-dropped-tags-1' : 'dance-song-list-dropped-tags-1';
  // 読み飛ばした行があるときは、起動時の移行で元の保存データを上書きしない。
  if (loaded.ok && !loaded.skipped && !readJson(DROP_DONE_KEY)) {
    const d = dropTags(state.songs);
    if (d.changed) { state.songs = d.songs; persist(); }
    writeJson(DROP_DONE_KEY, true);
  }
  videos.ready.then(() => { openSongViews.forEach((refresh) => refresh()); });
  state.kinds = normalizeTagKinds(readJson(KINDS_KEY));
  state.artistInfo = normalizeArtistInfo(readJson(ARTIST_INFO_KEY));
  state.tags = loadTagFilter();
  if (DEMO) document.getElementById('demo-badge').hidden = false;

  // 浮かせた絞り込みの窓は、外を押すと閉じる
  document.addEventListener('pointerdown', (e) => {
    if (!openKind) return;
    const box = document.getElementById('tag-filter');
    if (box && e.target && typeof box.contains === 'function' && box.contains(e.target)) return;
    openKind = '';
    renderTagFilter();
  });
  document.getElementById('add-button').addEventListener('click', openAdd);
  document.getElementById('settings-button').addEventListener('click', openSettings);
  // 12/8: 並びはアーティスト順に決めたので、手で並べ替える「編集」は出さない
  document.getElementById('edit-button').hidden = true;
  document.getElementById('edit-button').addEventListener('click', () => {
    state.editing = !state.editing;
    closeOpenRows();
    renderList();
  });
  const searchInput = document.getElementById('search-input');
  searchInput.addEventListener('input', () => { state.query = searchInput.value; renderList(); });
  document.getElementById('import-input').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (f) importFile(f);
  });
  // ほかの所に触れたら、開いている行を閉じる
  document.addEventListener('pointerdown', (e) => {
    const open = document.querySelector('.swipe.is-open');
    if (open && !open.contains(e.target)) closeOpenRows();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && openSheets.length) openSheets[openSheets.length - 1].close();
  });

  renderList();

  // Service Worker は公開（https）のときだけ。手元の確かめ（localhost）で古い殻が残らないように
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

init();
