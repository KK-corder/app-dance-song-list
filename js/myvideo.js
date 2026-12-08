// 写真アプリから選んだ動画の 1 コマを、小さな JPEG（data URL）にする。動画そのものは保存しない。
import { MY_VIDEO_THUMB_MAX } from './model.js';

const WIDTH = 240;

function once(target, name, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); reject(new Error('timeout')); }, ms);
    const ok = () => { cleanup(); resolve(); };
    const bad = () => { cleanup(); reject(new Error('error')); };
    function cleanup() {
      clearTimeout(timer);
      target.removeEventListener(name, ok);
      target.removeEventListener('error', bad);
    }
    target.addEventListener(name, ok);
    target.addEventListener('error', bad);
  });
}

// file: <input type="file" accept="video/*"> で選んだ File。返り値は normalizeMyVideo に通る形
export async function frameFromVideo(file, { now = new Date().toISOString(), doc = document, url = URL } = {}) {
  const src = url.createObjectURL(file);
  const video = doc.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.preload = 'auto';
  try {
    const meta = once(video, 'loadeddata', 15000);
    video.src = src;
    video.load();
    await meta;
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const at = duration > 2 ? 1 : duration / 2;
    if (at > 0) {
      const seeked = once(video, 'seeked', 10000);
      video.currentTime = at;
      await seeked;
    }
    const w = video.videoWidth, h = video.videoHeight;
    if (!w || !h) throw new Error('no-frame');
    const canvas = doc.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = Math.round((h / w) * WIDTH);
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    let thumb = '';
    for (const q of [0.7, 0.55, 0.4]) {
      thumb = canvas.toDataURL('image/jpeg', q);
      if (thumb.length <= MY_VIDEO_THUMB_MAX) break;
    }
    if (thumb.length > MY_VIDEO_THUMB_MAX) throw new Error('too-big');
    return { thumb, duration, name: String(file.name || ''), addedAt: now };
  } finally {
    video.removeAttribute('src');
    url.revokeObjectURL(src);
  }
}
