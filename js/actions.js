// 曲を足す・振り動画を付ける流れ（画面から呼ぶ。DOM を使わない）
import { createSong, updateSong, normalizeYear } from './model.js';

// 検索待ちの間の手動選択を覚える。同じ動画に戻した場合も上書きしない。
const pendingSearches = new Set();

// state: { songs }。曲を足して保存してから探す。探すのに失敗しても曲は残る
export async function addSongAndSearch(state, input, { search, save, now, makeId, onAdded, searchYear, onYear } = {}) {
  const song = createSong(state.songs, input, { now, makeId });
  if (!song) return { song: null, message: '曲名を入れてください' };
  state.songs = [...state.songs, song];
  if (save) save(state.songs);
  if (onAdded) onAdded(song);
  if (searchYear) void findYear(state, song.id, { searchYear, save, now, onYear });
  const found = await findVideo(state, song.id, { search, save, now });
  return { song: state.songs.find((s) => s.id === song.id), message: found.message, ok: found.ok };
}

export async function findVideo(state, id, { search, save, now } = {}) {
  const song = state.songs.find((s) => s.id === id);
  if (!song) return { ok: false, message: null };
  const pending = { state, id, manuallyChanged: false };
  pendingSearches.add(pending);
  let result;
  try {
    result = await search(song);
  } catch {
    result = { ok: false, message: '通信できませんでした' };
  } finally {
    pendingSearches.delete(pending);
  }
  if (!result || !result.ok) return { ok: false, message: (result && result.message) || '振り動画を探せませんでした' };
  state.songs = pending.manuallyChanged
    ? updateSong(state.songs, id, { candidates: result.videos }, now)
    : attachSearchResult(state.songs, id, result.videos, now);
  if (save) save(state.songs);
  return { ok: true, message: null };
}

export function attachSearchResult(songs, id, videos, now) {
  if (!videos || !videos.length) return songs;
  return updateSong(songs, id, { video: videos[0], candidates: videos, loop: null }, now);
}

// 動画を差し替える。区間は前の動画の時刻なので消す（速さと反転は残す）
export function chooseVideo(songs, id, video, now) {
  const cur = songs.find((s) => s.id === id);
  if (!cur) return songs;
  if (cur.video && cur.video.id === video.id) return songs;
  for (const pending of pendingSearches) {
    if (pending.id === id && pending.state.songs.includes(cur)) pending.manuallyChanged = true;
  }
  return updateSong(songs, id, { video, loop: null }, now);
}

// 入力して元に戻した操作も、検索中の明示的な変更として覚える。
const pendingYears = new Set();
export function touchYearSearch(state, id) {
  for (const pending of pendingYears) if (pending.state === state && pending.id === id) pending.changed = true;
}

export async function findYear(state, id, { searchYear, save, now, onYear } = {}) {
  const song = state.songs.find((s) => s.id === id);
  if (!song || song.year != null) return null;
  const pending = { state, id, changed: false };
  pendingYears.add(pending);
  try {
    const year = normalizeYear(await searchYear(song));
    const current = state.songs.find((s) => s.id === id);
    if (year === null || !current || pending.changed || current.year != null || current.title !== song.title || current.artist !== song.artist) return null;
    state.songs = updateSong(state.songs, id, { year }, now);
    if (save) save(state.songs);
    if (onYear) onYear(id);
    return year;
  } catch {
    return null;
  } finally {
    pendingYears.delete(pending);
  }
}
