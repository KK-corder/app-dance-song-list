// 撮った動画を、曲ごとにこの端末の中（IndexedDB）に保存する。本人が「この曲に保存」を押した曲だけ。
// 書き出し（JSON）には入らない。外へ送らない。
// 保存先は差し替えられる（テストでは Map を使う）: { get(id), put(id, value), del(id), all() } を Promise で返すもの

const DB_VERSION = 1;
const STORE = 'videos';

function req(r) {
  return new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
}

export function idbAdapter(dbName, idb = globalThis.indexedDB) {
  if (!idb) return null;
  let dbp = null;
  const db = () => {
    if (!dbp) {
      dbp = new Promise((resolve, reject) => {
        const open = idb.open(dbName, DB_VERSION);
        open.onupgradeneeded = () => { if (!open.result.objectStoreNames.contains(STORE)) open.result.createObjectStore(STORE); };
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => { dbp = null; reject(open.error); };
      });
    }
    return dbp;
  };
  const tx = async (mode, fn) => {
    const d = await db();
    const t = d.transaction(STORE, mode);
    const out = await fn(t.objectStore(STORE));
    await new Promise((resolve, reject) => { t.oncomplete = resolve; t.onerror = () => reject(t.error); t.onabort = () => reject(t.error); });
    return out;
  };
  return {
    get: (id) => tx('readonly', (s) => req(s.get(id))),
    put: (id, value) => tx('readwrite', (s) => req(s.put(value, id))),
    del: (id) => tx('readwrite', (s) => req(s.delete(id))),
    all: () => tx('readonly', async (s) => {
      const keys = await req(s.getAllKeys());
      const values = await req(s.getAll());
      return keys.map((k, i) => [k, values[i]]);
    }),
  };
}

export function mapAdapter(map = new Map()) {
  return {
    get: async (id) => map.get(id),
    put: async (id, value) => { map.set(id, value); },
    del: async (id) => { map.delete(id); },
    all: async () => [...map.entries()],
  };
}

// 保存と、アプリを開いている間だけの覚え（閉じると忘れる）
export function createVideoStore(adapter) {
  const session = new Map(); // id → Blob（このとき開いている間だけ）
  const meta = new Map(); // id → { size, name, savedAt }（保存してあるもの）
  let ready = Promise.resolve();
  if (adapter) {
    ready = adapter.all().then((rows) => {
      for (const [id, v] of rows) if (v && v.blob) meta.set(id, { size: v.size || v.blob.size || 0, name: v.name || '', savedAt: v.savedAt || '' });
    }).catch(() => {});
  }
  return {
    canSave: !!adapter,
    ready,
    remember(id, blob) { session.set(id, blob); },
    has(id) { return session.has(id) || meta.has(id); },
    isSaved(id) { return meta.has(id); },
    savedInfo(id) { return meta.get(id) || null; },
    savedList() { return [...meta.entries()].map(([id, m]) => ({ id, ...m })); },
    async get(id) {
      if (session.has(id)) return session.get(id);
      if (!adapter || !meta.has(id)) return null;
      const v = await adapter.get(id);
      if (v && v.blob) { session.set(id, v.blob); return v.blob; }
      return null;
    },
    async save(id, blob, name = '') {
      if (!adapter) throw new Error('no-store');
      const value = { blob, size: blob.size || 0, name: String(name || '').slice(0, 120), savedAt: new Date().toISOString() };
      await adapter.put(id, value);
      meta.set(id, { size: value.size, name: value.name, savedAt: value.savedAt });
      session.set(id, blob);
    },
    async remove(id) {
      meta.delete(id);
      if (adapter) await adapter.del(id);
    },
    forget(id) { session.delete(id); },
  };
}

export function formatSize(bytes) {
  const b = Number(bytes) || 0;
  if (b >= 1024 * 1024 * 1024) return `${(b / 1024 / 1024 / 1024).toFixed(1)}GB`;
  if (b >= 1024 * 1024) return `${Math.round(b / 1024 / 1024)}MB`;
  return `${Math.max(1, Math.round(b / 1024))}KB`;
}
