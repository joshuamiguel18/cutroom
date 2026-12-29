// Built-in moving backgrounds: a blocky character running and jumping along floating platforms.
// They're drawn by background-worker.js the first time each one is used, then kept in backgrounds/.
// Every one is a seamless loop, so it can sit behind a video of any length. Nothing is downloaded.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from './media.js';

const WORKER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'background-worker.js');

export const BACKGROUNDS = [
  { id: 'sky', name: 'Sky obby' },
  { id: 'sunset', name: 'Sunset obby' },
  { id: 'night', name: 'Neon night' },
  { id: 'lava', name: 'Lava jump' },
  { id: 'candy', name: 'Candy obby' },
  { id: 'road', name: 'Coin road' },
];

const fileName = (id, wide) => `${id}${wide ? '_wide' : ''}.mp4`;

// Small preview pictures for the page.
export async function ensureBackgroundThumbs(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const missing = BACKGROUNDS.filter((b) => !fs.existsSync(path.join(dir, `${b.id}.jpg`)));
  if (missing.length) await run(process.execPath, [WORKER, 'thumbs', dir, ...missing.map((b) => b.id)]);
}

// The finished video file for a background, made now if it doesn't exist yet.
const making = new Map();
export function ensureBackground(dir, id, { wide = false, onProgress, signal } = {}) {
  if (!BACKGROUNDS.some((b) => b.id === id)) return Promise.reject(new Error('No such background'));
  const out = path.join(dir, fileName(id, wide));
  if (fs.existsSync(out)) return Promise.resolve(out);
  if (!making.has(out)) {
    const tmp = out.replace(/\.mp4$/, '.part.mp4');
    making.set(out, run(process.execPath, [WORKER, 'video', tmp, id, wide ? 'wide' : 'tall'], {
      signal, onLine: (l) => { const m = /^progress (\d+)/.exec(l); if (m) onProgress?.(Number(m[1]) / 100); },
    }).then(() => { fs.renameSync(tmp, out); return out; })
      .catch((e) => { fs.rmSync(tmp, { force: true }); throw e; })
      .finally(() => making.delete(out)));
  }
  return making.get(out);
}

// The one a video gets when no gameplay was added. Different videos get different ones.
export function defaultBackground(projectId) {
  let x = 0;
  for (const c of String(projectId)) x = (x * 31 + c.charCodeAt(0)) >>> 0;
  return BACKGROUNDS[x % BACKGROUNDS.length].id;
}
