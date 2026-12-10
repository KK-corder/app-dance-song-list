// 端末の保存（localStorage）。読み書きに失敗しても落ちず、ok: false を返す
import { parseStored, serializeStored, API_KEY_STORAGE_KEY } from './model.js';

// window.localStorage を触るだけで例外になる環境がある（プライベートブラウズ・サイトのデータを止めた設定）
export function safeLocalStorage(win = globalThis) {
  try {
    const s = win.localStorage;
    if (!s) return null;
    s.getItem('__dance_probe__');
    return s;
  } catch {
    return null;
  }
}

export function createStore({ storage, key, apiKeyKey = API_KEY_STORAGE_KEY }) {
  function load() {
    if (!storage) return { ok: false, songs: [] };
    let raw;
    try { raw = storage.getItem(key); } catch { return { ok: false, songs: [] }; }
    const parsed = parseStored(raw);
    if (parsed.corrupt) {
      // 読めない中身は上書きする前に別のキーへ写して残す
      try { storage.setItem(`${key}-unreadable-backup`, raw); } catch { /* 残せなくても続ける */ }
    }
    return { ok: true, songs: parsed.songs, skipped: parsed.skipped, corrupt: parsed.corrupt, empty: raw === null || raw === undefined };
  }

  // 最後の保存の失敗の理由: null（通った）・'quota'（容量が足りない）・'unavailable'（保存できない環境）
  let lastSaveError = null;

  function save(songs) {
    if (!storage) { lastSaveError = 'unavailable'; return false; }
    try {
      storage.setItem(key, serializeStored(songs));
      lastSaveError = null;
      return true;
    } catch (e) {
      lastSaveError = isQuotaError(e) ? 'quota' : 'unavailable';
      return false;
    }
  }

  function getApiKey() {
    if (!storage) return '';
    try { return storage.getItem(apiKeyKey) || ''; } catch { return ''; }
  }

  function setApiKey(value) {
    if (!storage) return false;
    try {
      const v = String(value || '').trim();
      if (v) storage.setItem(apiKeyKey, v); else storage.removeItem(apiKeyKey);
      return true;
    } catch {
      return false;
    }
  }

  return { load, save, getApiKey, setApiKey, clearApiKey: () => setApiKey(''), lastSaveError: () => lastSaveError };
}

export function isQuotaError(e) {
  if (!e) return false;
  return e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014;
}

// テストとデモ（?nostorage=1）で使う、何をしても例外を投げる保存先
export const brokenStorage = {
  getItem() { throw new Error('storage unavailable'); },
  setItem() { throw new Error('storage unavailable'); },
  removeItem() { throw new Error('storage unavailable'); },
};

export function maskKey(key) {
  const k = String(key || '');
  if (!k) return '';
  if (k.length <= 8) return '•'.repeat(k.length);
  return `${k.slice(0, 4)}${'•'.repeat(8)}${k.slice(-4)}`;
}
