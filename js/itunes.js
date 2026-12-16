// iTunes には曲名とアーティストだけを送る。DOM・API キーは使わない。
import { normalizeYear } from './model.js';

export function normalizeTrackTitle(value) {
  if (typeof value !== 'string') return '';
  let title = value.replace(/[Ａ-Ｚａ-ｚ０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).trim().toLowerCase();
  const suffix = /\s*(?:\((?:feat\.|ft\.|with)\s+[^)]*\)|\[feat\.\s+[^\]]*\]|-\s*(?:japanese ver\.|english ver\.|remix)|\((?:japanese ver\.|english version|inst\.|instrumental|[^)]*\sremix|sped up)\))$/i;
  let previous;
  do { previous = title; title = title.replace(suffix, '').trim(); } while (title !== previous);
  return title;
}

export async function searchReleaseYear({ title, artist = '', fetchFn = globalThis.fetch, timeoutMs = 10000 } = {}) {
  let timer;
  let controller;
  try {
    const wanted = normalizeTrackTitle(title);
    if (!wanted) return null;
    const artistKey = (v) => typeof v === 'string' ? v.toLowerCase().replace(/\s/g, '') : '';
    const wantedArtist = artistKey(artist);
    controller = new AbortController();
    const url = new URL('https://itunes.apple.com/search');
    url.search = new URLSearchParams({ term: `${title} ${artist}`.trim(), entity: 'song', limit: '10', country: 'JP' });
    const request = (async () => {
      const response = await fetchFn(url.toString(), { signal: controller.signal });
      if (!response.ok) return null;
      const data = await response.json();
      if (!Array.isArray(data?.results)) return null;
      const years = [];
      for (const item of data.results) {
        if (!item || normalizeTrackTitle(item.trackName) !== wanted) continue;
        const candidateArtist = artistKey(item.artistName);
        if (wantedArtist && (!candidateArtist || !(candidateArtist.includes(wantedArtist) || wantedArtist.includes(candidateArtist)))) continue;
        if (typeof item.releaseDate !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(item.releaseDate) || !Number.isFinite(Date.parse(item.releaseDate))) continue;
        const year = normalizeYear(item.releaseDate.slice(0, 4));
        if (year !== null) years.push(year);
      }
      return years.length ? Math.min(...years) : null;
    })();
    return await Promise.race([request, new Promise((resolve) => {
      timer = setTimeout(() => { controller.abort(); resolve(null); }, timeoutMs);
    })]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
