// 曲のデータの形・補い・並べ替え・書き出しと読み込み（DOM を使わない。テストの対象）

export const STORAGE_KEY = 'dance-song-list-v1';
export const DEMO_STORAGE_KEY = 'dance-song-list-demo-v1';
export const API_KEY_STORAGE_KEY = 'dance-song-list-youtube-key';
export const DATA_VERSION = 1;

export const STAGES = [
  { id: 'want', label: 'wish' },
  { id: 'next', label: 'next' },
  { id: 'posted', label: 'done' },
];
// 12/8 に 5 つから 3 つにした。前の形の段階は「次のスタジオ」として読む
export const OLD_STAGES = { practicing: 'next', filmed: 'next' };
// 撮った動画の 1 コマ（data URL）の上限。localStorage に 95 曲分を入れても収まる大きさ
export const MY_VIDEO_THUMB_MAX = 40 * 1024;
export const STAGE_IDS = STAGES.map((s) => s.id);
export const RATES = [0.5, 0.75, 1, 1.25];
// 速さは YouTube の埋め込みが受け付ける値から 6 つ（本人 12/8「0.85 ができないならつまみはいらない」）
export const RATE_CHOICES = [0.25, 0.5, 0.75, 1, 1.25, 1.5];
const RATE_MIN = 0.25;
const RATE_MAX = 2;
// やるパートの選択肢（本人 2026-12-08）。保存は「1A・コーラス1」の文字
export const PART_OPTIONS = ['intro', '1A', '1B', 'chorus1', '2A', '2B', 'chorus2', 'bridge', 'dance break', 'last chorus', 'outro'];
// 2026-12-08 までの名前（読み込むときに今の名前へ直す。やるパートとパートの印の両方）
const OLD_PART_NAMES = { イントロ: 'intro', コーラス1: 'chorus1', コーラス2: 'chorus2', ダンスブレイク: 'dance break', ラストコーラス: 'last chorus', アウトロ: 'outro', Cメロ: 'bridge' };
export const partName = (p) => OLD_PART_NAMES[p] || p;
// 一覧の行に出す短い書き方（曲の画面の選択肢は長い名前のまま）
export const PART_SHORT = { intro: 'In', chorus1: 'C1', chorus2: 'C2', bridge: 'Br', 'dance break': 'DB', 'last chorus': 'LC', outro: 'Out' };
export function shortParts(parts) {
  return splitParts(parts).map((p) => PART_SHORT[p] || p).join('・');
}

export function normalizeYear(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !/^\d+$/.test(value.trim())) return null;
  const year = Number(value);
  return Number.isInteger(year) && year >= 1950 && year <= new Date().getFullYear() + 1 ? year : null;
}

// undefined は不正な入力（元の値を維持）、null は空にする入力。
export function parseYearInput(value) {
  if (value === '') return null;
  return /^\d{4}$/.test(value) ? normalizeYear(value) ?? undefined : undefined;
}

export const YEAR_PREFIX = '\u0001year:';
export const YEAR_BANDS = ['〜2015', '2016〜2019', '2020〜2022', '2023〜', '年なし'];
export function yearBand(value) {
  const year = normalizeYear(value);
  return YEAR_BANDS[year === null ? 4 : year <= 2015 ? 0 : year <= 2019 ? 1 : year <= 2022 ? 2 : 3];
}

export function normalizeRate(v) {
  const r = Number(v);
  if (!Number.isFinite(r) || r < RATE_MIN - 1e-9 || r > RATE_MAX + 1e-9) return 1;
  // いちばん近い選択肢にそろえる（前に 0.85 などを保存していても、使える速さに戻す）
  return RATE_CHOICES.reduce((a, b) => (Math.abs(b - r) < Math.abs(a - r) ? b : a));
}

export function splitParts(v) {
  const out = [];
  // 空白を含む名前（dance break・last chorus）は 1 つのまま
  let str = String(v || '');
  for (const p of PART_OPTIONS) if (p.includes(' ')) str = str.split(p).join(p.replace(/ /g, '\u0002'));
  for (const t of str.split(/[・,、，\s]+/)) {
    const s = partName(t.replace(/\u0002/g, ' ').trim());
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

// 選択肢の順に並べ、選択肢にない前の文字は後ろに残す
export function joinParts(list) {
  const set = splitParts(Array.isArray(list) ? list.join('・') : list);
  const known = PART_OPTIONS.filter((p) => set.includes(p));
  const extra = set.filter((p) => !PART_OPTIONS.includes(p));
  return [...known, ...extra].join('・');
}

// 前に入れたアーティスト（多い順、同じ数なら新しく更新した順）
export function knownArtists(songs, limit = 8) {
  const m = new Map();
  for (const s of songs || []) {
    const a = typeof s.artist === 'string' ? s.artist.trim() : '';
    if (!a) continue;
    const cur = m.get(a) || { name: a, n: 0, at: '' };
    cur.n += 1;
    if ((s.updatedAt || '') > cur.at) cur.at = s.updatedAt || '';
    m.set(a, cur);
  }
  return [...m.values()].sort((x, y) => y.n - x.n || (x.at < y.at ? 1 : x.at > y.at ? -1 : 0)).slice(0, limit).map((x) => x.name);
}

// パートの印: { パートの名前: 秒 }
export function normalizeMarks(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const out = {};
  for (const [k, t] of Object.entries(v).slice(0, 30)) {
    const key = partName(String(k).trim());
    const sec = Number(t);
    if (!key || key.length > 20 || !Number.isFinite(sec) || sec < 0) continue;
    out[key] = Math.round(sec * 10) / 10;
  }
  return out;
}
export const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function stageLabel(id) {
  const s = STAGES.find((x) => x.id === id);
  return s ? s.label : '';
}

export function nextStage(id) {
  const i = STAGE_IDS.indexOf(id);
  return i >= 0 && i < STAGE_IDS.length - 1 ? STAGE_IDS[i + 1] : null;
}

export function prevStage(id) {
  const i = STAGE_IDS.indexOf(id);
  return i > 0 ? STAGE_IDS[i - 1] : null;
}

export function newId() {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function str(v) {
  return typeof v === 'string' ? v.trim() : '';
}

function text(v) {
  // メモは改行を残す
  return typeof v === 'string' ? v.replace(/\s+$/, '').replace(/^\s+/, '') : '';
}

export function normalizeVideo(v) {
  if (!v || typeof v !== 'object' || typeof v.id !== 'string' || !VIDEO_ID_RE.test(v.id)) return null;
  return { id: v.id, title: str(v.title), channel: str(v.channel) };
}

export function parseTags(v) {
  let list = [];
  if (Array.isArray(v)) list = v.filter((x) => typeof x === 'string');
  // 区切りは読点・カンマ・改行と【】の前後だけ（new school のように空白を含むタグがあるので、空白では切らない）
  else if (typeof v === 'string') list = v.split(/[,、，\n]+|(?<=】)\s+|\s+(?=【)/);
  const out = [];
  for (const t of list) {
    const s = t.trim().replace(/^【(.*)】$/, '$1').trim().replace(/\s+/g, ' ');
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

export function normalizeLoop(v) {
  if (!v || typeof v !== 'object') return null;
  const start = Number(v.start);
  const end = Number(v.end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) return null;
  return { start, end, on: v.on === true };
}

// 撮った動画は 1 コマの絵と添え書きだけ（動画そのものは写真アプリに残る）
export function normalizeMyVideo(v) {
  if (!v || typeof v !== 'object') return null;
  const thumb = typeof v.thumb === 'string' ? v.thumb : '';
  if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(thumb) || thumb.length > MY_VIDEO_THUMB_MAX) return null;
  const duration = Number(v.duration);
  return {
    thumb,
    duration: Number.isFinite(duration) && duration > 0 ? Math.round(duration * 10) / 10 : 0,
    name: str(v.name).slice(0, 120),
    addedAt: typeof v.addedAt === 'string' && !Number.isNaN(Date.parse(v.addedAt)) ? v.addedAt : '',
  };
}

export function normalizePostUrl(v) {
  const s = str(v);
  return /^https:\/\/\S+$/i.test(s) ? s : '';
}

function isoOr(v, fallback) {
  return typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : fallback;
}

// 1 曲を補う。形が合わなければ null（＝飛ばす）
export function normalizeSong(raw, { now = new Date().toISOString(), makeId = newId } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const title = str(raw.title);
  if (!title) return null;
  let stage = raw.stage;
  if (stage === undefined || stage === null || stage === '') stage = 'want';
  if (typeof stage !== 'string') return null;
  // 前の段階の曲は、もとの「次やる」の曲のあとに、練習中 → 撮ったの順で並べる（renumber で 0,1,2… に戻る）
  const oldOffset = { practicing: 1e6, filmed: 2e6 }[stage] ?? 0;
  if (Object.hasOwn(OLD_STAGES, stage)) stage = OLD_STAGES[stage];
  if (!STAGE_IDS.includes(stage)) return null;
  const order = Number(raw.order);
  const video = normalizeVideo(raw.video);
  const candidates = Array.isArray(raw.candidates)
    ? raw.candidates.map(normalizeVideo).filter(Boolean).slice(0, 10)
    : [];
  const createdAt = isoOr(raw.createdAt, now);
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : makeId(),
    title,
    artist: str(raw.artist),
    year: normalizeYear(raw.year),
    stage,
    tags: parseTags(raw.tags),
    parts: joinParts(str(raw.parts)),
    note: text(raw.note),
    video,
    candidates,
    rate: normalizeRate(raw.rate),
    marks: normalizeMarks(raw.marks),
    mirror: raw.mirror === true,
    loop: normalizeLoop(raw.loop),
    postUrl: normalizePostUrl(raw.postUrl),
    myVideo: normalizeMyVideo(raw.myVideo),
    order: (Number.isFinite(order) ? Math.min(order, 999999) : 999999) + oldOffset,
    createdAt,
    updatedAt: isoOr(raw.updatedAt, createdAt),
    // 最後に練習した日（曲の画面で再生が始まったとき）。前の形にはないので空
    practicedAt: isoOr(raw.practicedAt, ''),
  };
}

// 段階ごとに order を 0,1,2… に振り直す（元の並びの順を保つ）
export function renumber(songs) {
  const out = songs.map((s) => ({ ...s }));
  for (const stage of STAGE_IDS) {
    out
      .map((s, i) => ({ s, i }))
      .filter((x) => x.s.stage === stage)
      .sort((a, b) => a.s.order - b.s.order || a.i - b.i)
      .forEach((x, n) => { x.s.order = n; });
  }
  return out;
}

export function normalizeSongs(list, opts = {}) {
  const songs = [];
  let skipped = 0;
  const seen = new Set();
  const makeId = opts.makeId || newId;
  for (const raw of Array.isArray(list) ? list : []) {
    const s = normalizeSong(raw, opts);
    if (!s) { skipped += 1; continue; }
    if (seen.has(s.id)) s.id = makeId();
    seen.add(s.id);
    songs.push(s);
  }
  return { songs: renumber(songs), skipped };
}

// 保存してある文字列を読む。壊れていれば corrupt: true
export function parseStored(raw, opts = {}) {
  if (raw === null || raw === undefined || raw === '') return { songs: [], skipped: 0, corrupt: false };
  let data;
  try { data = JSON.parse(raw); } catch { return { songs: [], skipped: 0, corrupt: true }; }
  const list = Array.isArray(data) ? data : data && Array.isArray(data.songs) ? data.songs : null;
  if (!list) return { songs: [], skipped: 0, corrupt: true };
  return { ...normalizeSongs(list, opts), corrupt: false };
}

export function serializeStored(songs) {
  return JSON.stringify({ version: DATA_VERSION, songs });
}

export function songsInStage(songs, stage) {
  return songs.filter((s) => s.stage === stage).sort((a, b) => a.order - b.order);
}

export function matchesQuery(song, query) {
  const terms = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const hay = [song.title, song.artist, song.parts, song.note, ...(song.tags || [])].join('\n').toLowerCase();
  return terms.every((t) => hay.includes(t));
}

export function countByStage(songs, query = '') {
  const counts = Object.fromEntries(STAGE_IDS.map((id) => [id, 0]));
  for (const s of songs) if (counts[s.stage] !== undefined && matchesQuery(s, query)) counts[s.stage] += 1;
  return counts;
}

function endOrder(songs, stage, exceptId) {
  const list = songs.filter((s) => s.stage === stage && s.id !== exceptId);
  return list.length ? Math.max(...list.map((s) => s.order)) + 1 : 0;
}

export function createSong(songs, input, { now = new Date().toISOString(), makeId = newId } = {}) {
  const stage = STAGE_IDS.includes(input && input.stage) ? input.stage : 'want';
  const song = normalizeSong({ ...input, id: makeId(), stage, createdAt: now, updatedAt: now, order: endOrder(songs, stage) }, { now, makeId });
  return song;
}

export function setStage(songs, id, stage, now = new Date().toISOString()) {
  if (!STAGE_IDS.includes(stage)) return songs;
  const cur = songs.find((s) => s.id === id);
  if (!cur || cur.stage === stage) return songs;
  const order = endOrder(songs, stage, id);
  return renumber(songs.map((s) => (s.id === id ? { ...s, stage, order, updatedAt: now } : s)));
}

export function moveStage(songs, id, dir, now) {
  const cur = songs.find((s) => s.id === id);
  if (!cur) return songs;
  const target = dir > 0 ? nextStage(cur.stage) : prevStage(cur.stage);
  return target ? setStage(songs, id, target, now) : songs;
}

export function reorderInStage(songs, stage, from, to) {
  const list = songsInStage(songs, stage);
  if (from < 0 || from >= list.length) return songs;
  const t = Math.max(0, Math.min(list.length - 1, to));
  if (t === from) return songs;
  const ids = list.map((s) => s.id);
  const [moved] = ids.splice(from, 1);
  ids.splice(t, 0, moved);
  const pos = new Map(ids.map((id, i) => [id, i]));
  return songs.map((s) => (s.stage === stage ? { ...s, order: pos.get(s.id) } : s));
}

export function updateSong(songs, id, patch, now = new Date().toISOString()) {
  return songs.map((s) => {
    if (s.id !== id) return s;
    const merged = normalizeSong({ ...s, ...patch, id: s.id, stage: s.stage, order: s.order, createdAt: s.createdAt, updatedAt: now });
    if (!merged) return s; // 曲名を空にした等は受けない
    return merged;
  });
}

export function removeSong(songs, id) {
  return renumber(songs.filter((s) => s.id !== id));
}

// ---- 書き出し・読み込み ----

export function buildExport(songs, now = new Date().toISOString(), tagKinds = {}, artistInfo = {}) {
  // 曲のデータだけを入れる（API キーは別の保存キーにあり、ここには来ない）
  const allowed = ['id', 'title', 'artist', 'year', 'stage', 'tags', 'parts', 'note', 'video', 'candidates', 'rate', 'mirror', 'loop', 'marks', 'postUrl', 'myVideo', 'order', 'createdAt', 'updatedAt', 'practicedAt'];
  return {
    version: DATA_VERSION,
    exportedAt: now,
    songs: songs.map((s) => Object.fromEntries(allowed.map((k) => [k, s[k]]))),
    tagKinds: normalizeTagKinds(tagKinds),
    artistInfo: normalizeArtistInfo(artistInfo),
  };
}

export function exportFileName(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `dance-song-list-${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}.json`;
}

export function parseImport(textValue, opts = {}) {
  let data;
  try { data = JSON.parse(textValue); } catch { return { ok: false, error: 'JSON として読めませんでした' }; }
  const list = Array.isArray(data) ? data : data && Array.isArray(data.songs) ? data.songs : null;
  if (!list) return { ok: false, error: '曲の一覧（songs）が見つかりませんでした' };
  const { songs, skipped } = normalizeSongs(list, opts);
  return { ok: true, songs, skipped, counts: countByStage(songs), tagKinds: normalizeTagKinds(data && data.tagKinds), artistInfo: normalizeArtistInfo(data && data.artistInfo) };
}

export function applyImport(existing, imported, mode, { makeId = newId } = {}) {
  if (mode === 'replace') return renumber(imported.map((s) => ({ ...s })));
  const ids = new Set(existing.map((s) => s.id));
  const base = {};
  for (const st of STAGE_IDS) base[st] = endOrder(existing, st);
  const added = imported.map((s) => {
    const copy = { ...s, order: base[s.stage] + s.order };
    if (ids.has(copy.id)) copy.id = makeId();
    ids.add(copy.id);
    return copy;
  });
  return renumber([...existing, ...added]);
}

export function formatTime(sec) {
  const t = Math.max(0, Math.floor(Number(sec) || 0));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

// 「今日」「昨日」「3 日前」。日本の暦の日で数える
export function practicedLabel(iso, now = new Date()) {
  if (!iso) return '';
  const day = (d) => { const x = new Date(d); return Math.floor((x.getTime() - x.getTimezoneOffset() * 60000) / 86400000); };
  const n = day(now) - day(iso);
  if (n <= 0) return '今日練習';
  if (n === 1) return '昨日練習';
  return `${n} 日前に練習`;
}

// ---- タグで絞る ----

// タグの種類。色は styles.css の .k-<id>。アーティストは曲の「アーティスト」の欄から作る（タグには入れない）
export const TAG_KINDS = [
  { id: 'group', label: 'グループ', en: 'Group' },
  { id: 'gen', label: '世代', en: 'Generation' },
  { id: 'genre', label: 'ジャンル', en: 'Genre' },
  { id: 'artist', label: 'アーティスト', en: 'Artist' },
  { id: 'memory', label: '思い出', en: 'Memory' },
  { id: 'other', label: 'そのほか', en: 'Other' },
];
export const TAG_KIND_IDS = TAG_KINDS.map((k) => k.id);
// 最初から出す候補（どの曲にもまだなくても、曲の画面にボタンを出す）
export const PRESET_TAGS = {
  group: ['girls', 'boys'],
  gen: ['1st', '2nd', '3rd', '4th', '5th'],
  genre: ['hiphop', 'tutting', 'shuffle', 'rock', 'new school', 'old school', 'waacking', 'house', 'floor'],
  memory: ['mob', 'emozemi', 'kofu-fes'],
};
// 一覧の上の「タグなし」（どのタグも付いていない曲だけ）
export const NO_TAG = '\u0000タグなし';
// 一覧の上のアーティストの丸ボタン（曲の「アーティスト」の欄で絞る）
export const ARTIST_PREFIX = '\u0001artist:';

// タグの種類: 本人が決めたもの → 候補 → そのほか
export function kindOf(tag, kinds = {}) {
  if (kinds && TAG_KIND_IDS.includes(kinds[tag]) && kinds[tag] !== 'artist') return kinds[tag];
  for (const [k, list] of Object.entries(PRESET_TAGS)) if (list.includes(tag)) return k;
  return 'other';
}

export function normalizeTagKinds(v) {
  const out = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [tag, kind] of Object.entries(v).slice(0, 500)) {
    const t = parseTags(String(tag))[0];
    if (t && TAG_KIND_IDS.includes(kind) && kind !== 'artist') out[t] = kind;
  }
  return out;
}

// 曲に付いているタグを、種類の順・候補の順・多い順に
export function tagList(songs, kinds = {}) {
  const n = new Map();
  for (const s of songs || []) for (const t of s.tags || []) n.set(t, (n.get(t) || 0) + 1);
  const rank = (t) => {
    const k = kindOf(t, kinds);
    const p = (PRESET_TAGS[k] || []).indexOf(t);
    return [TAG_KIND_IDS.indexOf(k), p < 0 ? 999 : p];
  };
  return [...n.keys()].sort((a, b) => {
    const [ka, pa] = rank(a); const [kb, pb] = rank(b);
    return ka - kb || pa - pb || n.get(b) - n.get(a) || a.localeCompare(b, 'ja');
  });
}

// 曲の画面に出すタグ（候補＋使っているもの＋本人が種類を決めたもの）を種類ごとに
export function tagsByKind(songs, kinds = {}) {
  const used = tagList(songs, kinds);
  const out = Object.fromEntries(TAG_KIND_IDS.filter((k) => k !== 'artist').map((k) => [k, [...(PRESET_TAGS[k] || [])]]));
  for (const t of [...used, ...Object.keys(kinds || {})]) {
    const k = kindOf(t, kinds);
    if (!out[k].includes(t)) out[k].push(t);
  }
  return out;
}

// 前に入れたアーティストを全部（名前の順）
export function artistList(songs) {
  return [...new Set((songs || []).map((s) => (typeof s.artist === 'string' ? s.artist.trim() : '')).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'ja', { sensitivity: 'base' }));
}

// 絞り込み: 同じ種類の中はどれか 1 つ（girls か boys）、種類どうしは全部（girls かつ hiphop）
export function hasAllTags(song, picked, kinds = {}) {
  if (!picked || !picked.length) return true;
  const years = picked.filter((p) => p.startsWith(YEAR_PREFIX));
  if (years.length && !years.includes(YEAR_PREFIX + yearBand(song.year))) return false;
  picked = picked.filter((p) => !p.startsWith(YEAR_PREFIX));
  const tags = song.tags || [];
  if (picked.includes(NO_TAG)) return tags.length === 0;
  const groups = new Map();
  for (const p of picked) {
    const k = p.startsWith(ARTIST_PREFIX) ? 'artist' : kindOf(p, kinds);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(p);
  }
  const artist = typeof song.artist === 'string' ? song.artist.trim() : '';
  for (const list of groups.values()) {
    if (!list.some((p) => (p.startsWith(ARTIST_PREFIX) ? p.slice(ARTIST_PREFIX.length) === artist : tags.includes(p)))) return false;
  }
  return true;
}

// ---- 同じ曲名の曲に、アーティスト（空のときだけ）とタグを足す ----

const titleKey = (t) => String(t || '').trim().toLowerCase();

export function countFillTargets(existing, imported) {
  const have = new Set(existing.map((s) => titleKey(s.title)));
  return new Set(imported.map((s) => titleKey(s.title)).filter((k) => k && have.has(k))).size;
}

export function applyFill(existing, imported, now = new Date().toISOString()) {
  const byTitle = new Map();
  for (const s of imported) if (titleKey(s.title) && !byTitle.has(titleKey(s.title))) byTitle.set(titleKey(s.title), s);
  let filled = 0;
  const songs = existing.map((s) => {
    const src = byTitle.get(titleKey(s.title));
    if (!src) return s;
    const artist = (s.artist || '').trim() ? s.artist : (src.artist || '').trim();
    const tags = parseTags([...(s.tags || []), ...(src.tags || [])]);
    const year = normalizeYear(s.year) ?? normalizeYear(src.year);
    if (artist === s.artist && tags.length === (s.tags || []).length && year === normalizeYear(s.year)) return s;
    filled += 1;
    return { ...s, artist, tags, year, updatedAt: now };
  });
  return { songs, filled };
}

// タグの名前を全部の曲で変える（同じ名前が既にあれば 1 つにまとめる）。to が空なら消す
export function renameTag(songs, from, to, now = new Date().toISOString()) {
  const next = parseTags(to || '')[0] || '';
  let changed = 0;
  const out = songs.map((s) => {
    if (!(s.tags || []).includes(from)) return s;
    changed += 1;
    return { ...s, tags: parseTags(s.tags.map((t) => (t === from ? next : t)).filter(Boolean)), updatedAt: now };
  });
  return { songs: out, changed };
}

// 2026-12-08 本人「Choreo・mobHP・スタジオ・エモゼミ（リマインダーから取り込んだタグ）は要らない」。1 回だけ全部の曲から外す
export const DROPPED_TAGS = ['Choreo', 'mobHP', 'スタジオ', 'エモゼミ'];
export function dropTags(songs, drop = DROPPED_TAGS, now = new Date().toISOString()) {
  let changed = 0;
  const out = songs.map((s) => {
    const tags = (s.tags || []).filter((t) => !drop.includes(t));
    if (tags.length === (s.tags || []).length) return s;
    changed += 1;
    return { ...s, tags, updatedAt: now };
  });
  return { songs: out, changed };
}

// 一覧の並び: アーティストのアルファベット順、同じアーティストの中は曲名の順。アーティストが空の曲は最後（曲名の順）
const cmp = (a, b) => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true });
export function sortByArtist(songs) {
  return [...songs].sort((x, y) => {
    const ax = (x.artist || '').trim(), ay = (y.artist || '').trim();
    if (!ax !== !ay) return ax ? -1 : 1;
    return cmp(ax, ay) || cmp((x.title || '').trim(), (y.title || '').trim());
  });
}

// アーティストの名前を全部の曲で変える。to が空なら、その曲のアーティストを空にする
export function renameArtist(songs, from, to, now = new Date().toISOString()) {
  const next = String(to || '').trim();
  let changed = 0;
  const out = songs.map((s) => {
    if ((s.artist || '').trim() !== from) return s;
    changed += 1;
    return { ...s, artist: next, updatedAt: now };
  });
  return { songs: out, changed };
}

// アーティストごとのグループ（girls・boys）と世代（1st〜5th）。本人が設定で決める。
// 曲にそのアーティストを入れると、グループと世代のタグが自動で付く（曲のタグには書き込まず、表示と絞り込みで足す）
export function normalizeArtistInfo(v) {
  const out = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [name, info] of Object.entries(v).slice(0, 1000)) {
    const a = String(name).trim();
    if (!a || !info || typeof info !== 'object') continue;
    const group = PRESET_TAGS.group.includes(info.group) ? info.group : '';
    const gen = PRESET_TAGS.gen.includes(info.gen) ? info.gen : '';
    if (group || gen) out[a] = { group, gen };
  }
  return out;
}
export function autoTags(artist, info = {}) {
  const i = info[(artist || '').trim()];
  return i ? [i.group, i.gen].filter(Boolean) : [];
}
export function withAutoTags(song, info = {}) {
  const extra = autoTags(song.artist, info).filter((t) => !(song.tags || []).includes(t));
  return extra.length ? { ...song, tags: [...(song.tags || []), ...extra] } : song;
}

// 帯とパートのくり返しで共用する区間。選択を外した印は保存したまま除く。
export function partSegments(parts, marks, duration) {
  if (!Number.isFinite(duration) || duration <= 0) return [];
  const selected = splitParts(joinParts(parts));
  const points = selected.filter((p) => Object.hasOwn(marks || {}, p))
    .map((part) => ({ part, time: marks[part] }))
    .filter(({ time }) => Number.isFinite(time) && time >= 0 && time < duration - 0.05)
    .sort((a, b) => a.time - b.time);
  const groups = [];
  for (const { part, time } of points) {
    const last = groups.at(-1);
    if (last && time - last.start < 0.05 - 1e-9) last.parts.push(part);
    else groups.push({ parts: [part], start: time });
  }
  if (!groups.length) return [];
  for (const g of groups) g.parts.sort((a, b) => selected.indexOf(a) - selected.indexOf(b));
  const segments = groups.map((g, i) => ({ ...g, end: groups[i + 1]?.start ?? duration }));
  if (segments[0].start > 0) segments.unshift({ parts: [], start: 0, end: segments[0].start });
  return segments;
}

export function partPosition(segments, time) {
  const index = segments.findIndex((s, i) => time >= s.start && (time < s.end || i === segments.length - 1));
  const current = segments[index] || null;
  const next = index >= 0 ? segments[index + 1] || null : segments.find((s) => s.parts.length) || null;
  return { current, next, remaining: next ? Math.max(0, next.start - time) : null };
}

export function matchesPartLoop(loop, segment) {
  return !!(loop?.on && segment?.parts.length && Math.abs(loop.start - segment.start) <= 0.05 + 1e-9 && Math.abs(loop.end - segment.end) <= 0.05 + 1e-9);
}

export function normalizeArtistQuery(value) {
  return String(value || '').normalize('NFKC').toLowerCase().replace(/\s/g, '')
    .replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

export function filterArtists(names, value) {
  const query = normalizeArtistQuery(value);
  return names.filter((n) => normalizeArtistQuery(n).includes(query))
    .sort((a, b) => Number(normalizeArtistQuery(b).startsWith(query)) - Number(normalizeArtistQuery(a).startsWith(query)));
}
