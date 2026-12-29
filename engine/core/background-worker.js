// Draws the built-in backgrounds (see backgrounds.js). Runs as its own process because it keeps a
// CPU core busy for a few seconds. A tiny 3D renderer: colored boxes, sorted far to near.
//   node background-worker.js thumbs <folder> <id...>
//   node background-worker.js video <out.mp4> <id> tall|wide
import { spawn } from 'node:child_process';
import path from 'node:path';

const FPS = 30, SECONDS = 40, FRAMES = FPS * SECONDS;
const COUNT = 56, STEP = 6, LOOP = COUNT * STEP, SPEED = LOOP / SECONDS; // the world repeats every LOOP units
const BRIGHT = [[255, 92, 92], [255, 176, 46], [255, 226, 64], [70, 214, 120], [60, 176, 255], [160, 110, 255], [255, 120, 200]];
const THEMES = {
  sky: { seed: 7, top: [70, 150, 240], low: [200, 225, 252], fog: [175, 212, 248], blocks: BRIGHT, deco: BRIGHT, shirt: [47, 155, 255], hair: [90, 58, 32] },
  sunset: { seed: 21, top: [92, 58, 150], low: [255, 176, 112], fog: [246, 150, 122], blocks: [[255, 122, 92], [255, 186, 84], [214, 84, 130], [138, 82, 176], [255, 150, 110], [240, 100, 100], [255, 206, 120]], deco: [[120, 66, 140], [176, 78, 130], [226, 110, 110]], shirt: [255, 210, 63], hair: [40, 28, 30] },
  night: { seed: 33, top: [10, 10, 34], low: [44, 24, 84], fog: [30, 20, 64], blocks: [[0, 229, 255], [255, 60, 200], [140, 90, 255], [60, 255, 170], [255, 220, 60], [80, 140, 255], [255, 100, 130]], deco: [[50, 40, 110], [70, 40, 130], [36, 50, 120]], shirt: [255, 60, 200], hair: [230, 230, 240], stars: true },
  lava: { seed: 45, top: [34, 14, 20], low: [255, 110, 28], fog: [150, 48, 24], blocks: [[92, 86, 98], [118, 106, 112], [78, 72, 88], [134, 116, 112], [98, 90, 104], [84, 80, 96], [126, 110, 108]], deco: [[70, 50, 56], [96, 58, 54], [255, 120, 30]], shirt: [70, 214, 120], hair: [30, 24, 24] },
  candy: { seed: 58, top: [255, 160, 208], low: [255, 236, 244], fog: [255, 206, 228], blocks: [[255, 122, 176], [160, 226, 255], [255, 236, 140], [186, 240, 180], [208, 170, 255], [255, 180, 140], [255, 255, 255]], deco: [[255, 140, 190], [180, 230, 255], [220, 190, 255]], shirt: [160, 90, 230], hair: [255, 206, 90] },
  road: { seed: 70, top: [60, 176, 226], low: [214, 244, 226], fog: [178, 226, 226], blocks: [[110, 200, 90], [126, 212, 100]], deco: BRIGHT, shirt: [232, 69, 60], hair: [30, 30, 36], road: true },
};

function world(theme) {
  let sd = theme.seed;
  const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 8; i++) R();
  const p1 = R() * 7, p2 = R() * 7;
  const plats = Array.from({ length: COUNT }, (_, i) => {
    const a = (i / COUNT) * Math.PI * 2;
    const jig = (R() - 0.5) * 1.6;
    return { x: theme.road ? 1.7 * Math.sin(a * 4 + p1) + jig * 0.6 : 2.1 * Math.sin(a * 3 + p1) + 1.2 * Math.sin(a * 8 + p2) + jig, w: 2.6 + R() * 1.6, c: theme.blocks[i % theme.blocks.length], coin: theme.road ? i % 2 === 0 : i % 4 === 1 };
  });
  const deco = Array.from({ length: LOOP / 4 }, (_, i) => ({
    z: i * 4, x: (i % 2 ? 1 : -1) * (theme.road ? 8 + R() * 7 : 9 + R() * 14), y: theme.road ? -0.7 : -6 + R() * 14,
    w: 2 + R() * 3, h: theme.road ? 3 + R() * 9 : 2 + R() * 5, c: theme.deco[i % theme.deco.length],
  }));
  return { plats, deco, R };
}

function renderer(themeId, W, H) {
  const theme = THEMES[themeId];
  if (!theme) throw new Error(`Unknown background ${themeId}`);
  const { plats, deco, R } = world(theme);
  const buf = Buffer.alloc(W * H * 3);
  const sky = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) {
    const t = (y / H) ** (themeId === 'lava' ? 2 : 1);
    for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) sky[(y * W + x) * 3 + c] = theme.top[c] + (theme.low[c] - theme.top[c]) * t;
  }
  if (theme.stars) for (let i = 0; i < 260; i++) {
    const x = Math.floor(R() * (W - 4)), y = Math.floor(R() * H * 0.6), s = R() > 0.8 ? 4 : 2, v = 130 + R() * 125;
    for (let a = 0; a < s; a++) for (let b = 0; b < s; b++) sky.fill(v, ((y + a) * W + x + b) * 3, ((y + a) * W + x + b) * 3 + 3);
  }
  const tall = H > W;
  const F = tall ? 1350 * (W / 1080) : 1050 * (W / 1920), CY = tall ? H * 0.479 : H * 0.42;
  const cs = Math.cos(0.34), sn = Math.sin(0.34);
  let cam = [0, 0, 0];
  const toCam = (p) => { const a = p[0] - cam[0], b = p[1] - cam[1], c = p[2] - cam[2]; return [a, b * cs + c * sn, c * cs - b * sn]; };
  const NEAR = 0.4;

  function poly(pts, col) {
    const q = pts.map(toCam), o = [];
    for (let i = 0; i < q.length; i++) {
      const a = q[i], b = q[(i + 1) % q.length];
      if (a[2] > NEAR) o.push(a);
      if ((a[2] > NEAR) !== (b[2] > NEAR)) { const t = (NEAR - a[2]) / (b[2] - a[2]); o.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, NEAR]); }
    }
    if (o.length < 3) return;
    const far = o.reduce((s, p) => s + p[2], 0) / o.length;
    const fog = Math.min(1, Math.max(0, (far - 25) / 55));
    const r = col[0] + (theme.fog[0] - col[0]) * fog, g = col[1] + (theme.fog[1] - col[1]) * fog, bl = col[2] + (theme.fog[2] - col[2]) * fog;
    const s = o.map((p) => [W / 2 + (p[0] * F) / p[2], CY - (p[1] * F) / p[2]]);
    const y0 = Math.max(0, Math.ceil(Math.min(...s.map((p) => p[1])))), y1 = Math.min(H - 1, Math.floor(Math.max(...s.map((p) => p[1]))));
    for (let y = y0; y <= y1; y++) {
      let l = 1e9, e = -1e9;
      for (let i = 0; i < s.length; i++) {
        const a = s[i], b = s[(i + 1) % s.length];
        if ((a[1] <= y) !== (b[1] <= y)) { const x = a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]); if (x < l) l = x; if (x > e) e = x; }
      }
      l = Math.max(0, Math.ceil(l)); e = Math.min(W - 1, Math.floor(e));
      let k = (y * W + l) * 3;
      for (let x = l; x <= e; x++) { buf[k++] = r; buf[k++] = g; buf[k++] = bl; }
    }
  }
  const shade = (c, f) => c.map((v) => Math.min(255, v * f));
  function box(x, y, z, w, h, d, c) {
    const a = x - w / 2, b = x + w / 2, t = y + h, n = z - d / 2, f = z + d / 2;
    if (cam[0] < a) poly([[a, y, n], [a, t, n], [a, t, f], [a, y, f]], shade(c, 0.72));
    if (cam[0] > b) poly([[b, y, n], [b, t, n], [b, t, f], [b, y, f]], shade(c, 0.72));
    poly([[a, y, n], [b, y, n], [b, t, n], [a, t, n]], shade(c, 0.85));
    if (cam[1] > t) poly([[a, t, n], [b, t, n], [b, t, f], [a, t, f]], shade(c, 1.05));
  }
  const plat = (i) => plats[((i % COUNT) + COUNT) % COUNT];
  const place = (t) => {
    const z = t * SPEED, g = Math.floor(z / STEP), u = z / STEP - g;
    const A = plat(g), B = plat(g + 1);
    const j = Math.max(0, Math.min(1, (u - 0.22) / 0.56));
    return { z, x: A.x + (B.x - A.x) * j * j * (3 - 2 * j), y: theme.road ? 0 : 7.6 * j * (1 - j), air: !theme.road && j > 0 && j < 1 };
  };
  let camx = null;
  const follow = (t) => { const p = place(t); camx = camx == null ? p.x * 0.75 : camx + (p.x * 0.75 - camx) * 0.07; };

  // Frames must be asked for in order (the camera follows smoothly).
  return function frame(i) {
    const t = i / FPS;
    if (camx == null) for (let k = -120; k < 0; k++) follow((i + k) / FPS + SECONDS);
    follow(t + SECONDS);
    sky.copy(buf);
    const { x: px, y: py, z, air } = place(t);
    cam = [camx, 6.2 + py * 0.12, z - 9.5];
    const items = [];
    const first = Math.floor((z - 9) / STEP), last = Math.ceil((z + 85) / STEP);
    if (theme.road) {
      for (let k = first; k <= last; k++) items.push({ z: k * STEP + 500, d: () => { box(0, -0.7, k * STEP, 9, 0.7, STEP, theme.blocks[((k % 2) + 2) % 2]); box(0, -0.02, k * STEP, 5.4, 0.04, STEP, k % 2 ? [120, 124, 134] : [128, 132, 142]); } });
    }
    for (let k = first; k <= last; k++) {
      const p = plat(k), pz = k * STEP;
      if (!theme.road) items.push({ z: pz, d: () => box(p.x, -0.7, pz, p.w, 0.7, 3.1, p.c) });
      if (p.coin && pz > z + 0.4) items.push({ z: pz - 0.1, d: () => { const w = 0.16 + 0.62 * Math.abs(Math.cos(t * Math.PI + k)); box(p.x, 1.1, pz, w, 0.8, 0.14, [255, 208, 40]); } });
    }
    for (let k = Math.floor((z - 6) / 4); k <= (z + 85) / 4; k++) {
      const n = deco.length, d = deco[((k % n) + n) % n];
      items.push({ z: k * 4, d: () => box(d.x, d.y, k * 4, d.w, d.h, d.w, d.c) });
    }
    items.push({ z: z - 1.6, d: () => {
      const skin = [243, 198, 155], legs = [45, 58, 85];
      const a = air ? 0.75 : Math.sin(t * Math.PI * 2 * (102 / SECONDS)) * 0.7;
      box(px - 0.27, py + Math.max(0, a) * 0.35, z + a * 0.45, 0.5, 1, 0.5, legs);
      box(px + 0.27, py + Math.max(0, -a) * 0.35, z - a * 0.45, 0.5, 1, 0.5, legs);
      const ay = air ? 0.8 : 0;
      box(px - 0.8, py + 1 + ay, z - a * 0.3, 0.48, 1.05, 0.48, skin);
      box(px + 0.8, py + 1 + ay, z + a * 0.3, 0.48, 1.05, 0.48, skin);
      box(px, py + 1, z, 1.08, 1.08, 0.55, theme.shirt);
      box(px, py + 2.1, z, 0.8, 0.8, 0.75, skin);
      box(px, py + 2.62, z - 0.05, 0.9, 0.36, 0.86, theme.hair);
    } });
    items.sort((a, b) => b.z - a.z);
    for (const q of items) q.d();
    return buf;
  };
}

function ffmpeg(W, H, args) {
  const p = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-', ...args], { stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true });
  p.stdin.on('error', () => {}); // the exit code below tells what went wrong
  const done = new Promise((res, rej) => { p.on('error', rej); p.on('close', (c) => (c ? rej(new Error(`ffmpeg stopped (code ${c})`)) : res())); });
  done.catch(() => {});
  return { write: (b) => (p.stdin.write(b) ? null : Promise.race([new Promise((r) => p.stdin.once('drain', r)), done])), end: () => { p.stdin.end(); return done; } };
}

const [mode, out, ...rest] = process.argv.slice(2);
try {
  if (mode === 'thumbs') {
    await Promise.all(rest.map(async (id) => {
      const ff = ffmpeg(540, 960, ['-frames:v', '1', '-vf', 'crop=540:540:0:240,scale=240:-2', '-q:v', '4', path.join(out, `${id}.jpg`)]);
      await ff.write(Buffer.from(renderer(id, 540, 960)(100)));
      await ff.end();
    }));
  } else {
    const [W, H] = rest[1] === 'wide' ? [1920, 1080] : [1080, 1920];
    const frame = renderer(rest[0], W, H);
    const ff = ffmpeg(W, H, ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out]);
    for (let i = 0; i < FRAMES; i++) {
      await ff.write(Buffer.from(frame(i)));
      if (i % 60 === 0) console.log(`progress ${Math.round((i / FRAMES) * 100)}`);
    }
    await ff.end();
  }
} catch (e) { console.error(e.message); process.exit(1); }
