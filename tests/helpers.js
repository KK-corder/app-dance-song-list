// テストの道具（テストのファイルではない）
export function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); },
  };
}

// this が付いて呼ばれたら投げる偽の fetch（iPhone の Safari の「Can only call Window.fetch on instances of Window」をまねる）
export function strictFetch(handler) {
  const calls = [];
  const f = function fakeFetch(url) {
    if (this !== undefined && this !== globalThis) throw new TypeError('Can only call Window.fetch on instances of Window');
    calls.push(url);
    return handler(url);
  };
  f.calls = calls;
  return f;
}

export function jsonResponse(status, body) {
  return Promise.resolve({ status, ok: status >= 200 && status < 300, json: async () => body });
}

export function manualClock(start = 0) {
  let t = start;
  const clock = () => t;
  clock.advance = (sec) => { t += sec * 1000; };
  return clock;
}
