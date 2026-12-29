// The meme & GIF library: pictures, GIFs and short clips shared by every video.
// Each item has tags; the auto-editor pops an item up when the voice says one of its tags.
// A small starter pack of original text stickers is made with FFmpeg the first time, so there is
// nothing to download or license. Add your own memes from the page (Memes tab).
import fs from 'node:fs';
import path from 'node:path';
import { run } from './media.js';

const FONT = 'C\\:/Windows/Fonts/impact.ttf';
export const STARTER = [
  { text: 'BRUH', color: '#FFE11A', tags: ['bruh'], spin: -6, gif: true },
  { text: 'NO\nWAY', color: '#FF4D4D', tags: ['no way', 'impossible', 'unbelievable'], spin: 5, gif: true },
  { text: 'WHAT?!', color: '#FFFFFF', tags: ['what', 'wait'], spin: -4 },
  { text: 'W', color: '#3DFF6E', tags: ['win', 'won', 'winner', 'w'], spin: 6 },
  { text: 'L', color: '#FF4D4D', tags: ['lose', 'lost', 'fail', 'failed', 'l'], spin: -6 },
  { text: 'SKILL\nISSUE', color: '#FFE11A', tags: ['skill issue', 'noob', 'noobs'], spin: -5 },
  { text: 'RIP', color: '#D9D9D9', tags: ['rip', 'died', 'dead', 'gone', 'deleted'], spin: 4 },
  { text: 'SCAMMED', color: '#FF8A1F', tags: ['scam', 'scammed', 'scammer', 'stole', 'stolen'], spin: -5 },
  { text: 'BANNED', color: '#FF3B30', tags: ['banned', 'ban', 'terminated'], spin: 6 },
  { text: '?!?!', color: '#5CC8FF', tags: ['why', 'how', 'confused', 'confusing'], spin: -5 },
  { text: 'OOF', color: '#FFFFFF', tags: ['oof', 'ouch', 'hurt', 'painful'], spin: 5 },
  { text: 'FREE\nROBUX?', color: '#3DFF6E', tags: ['free robux', 'free'], spin: -4 },
];

function textFilter(item, file, angle, pulse = false) {
  const lines = item.text.split('\n');
  const longest = Math.max(...lines.map((l) => l.length));
  const size = Math.round(Math.min(290, 450 / (longest * 0.6), 440 / lines.length));
  const bw = Math.max(10, Math.round(size * 0.085));
  return `drawtext=fontfile='${FONT}':textfile='${file.replace(/\\/g, '/').replace(/:/g, '\\:')}':fontsize=${pulse ? `'${size}*(0.93+0.07*abs(sin(PI*t*3)))'` : size}:fontcolor=${item.color}:`
    + `borderw=${bw}:bordercolor=black:shadowx=${Math.round(bw * 0.8)}:shadowy=${Math.round(bw * 0.8)}:shadowcolor=black@0.45:`
    + `line_spacing=${Math.round(-size * 0.12)}:text_align=C:x=(w-tw)/2:y=(h-th)/2,rotate=${angle}:c=none:ow=iw:oh=ih`;
}

export async function ensureStarterPack(dir, readLibrary, writeLibrary) {
  const flag = path.join(dir, '.starter-made');
  if (fs.existsSync(flag)) return;
  const tmp = path.join(dir, 'tmp');
  fs.mkdirSync(tmp, { recursive: true });
  const items = readLibrary();
  for (const [i, s] of STARTER.entries()) {
    const id = `s${String(i + 1).padStart(2, '0')}`;
    if (items.some((x) => x.id === id)) continue;
    const tf = path.join(tmp, `${id}.txt`);
    fs.writeFileSync(tf, s.text, 'utf8');
    const rad = (s.spin * Math.PI) / 180;
    try {
      let file;
      if (s.gif) {
        // a short "shake and pulse" loop, saved as a GIF with see-through background
        file = `${id}.gif`;
        const ang = `${rad.toFixed(3)}+0.07*sin(2*PI*t*3)`;
        const vf = `${textFilter(s, tf, `'${ang}'`, true)},split[a][b];[a]palettegen=reserve_transparent=1:max_colors=64[p];[b][p]paletteuse=alpha_threshold=128`;
        await run('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=black@0.0:s=560x560:r=15:d=1,format=rgba', '-filter_complex', `[0:v]${vf}`, '-loop', '0', path.join(dir, 'files', file)]);
      } else {
        file = `${id}.png`;
        await run('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=black@0.0:s=560x560,format=rgba', '-frames:v', '1', '-vf', textFilter(s, tf, rad.toFixed(3)), path.join(dir, 'files', file)]);
      }
      items.push({ id, file, name: `${s.text.replace(/\n/g, ' ')} (starter)`, kind: s.gif ? 'gif' : 'image', tags: s.tags, width: 560, height: 560, starter: true, addedAt: new Date().toISOString(), ...(s.gif ? { duration: 1 } : {}) });
    } catch (e) {
      console.warn(`Starter meme "${s.text}" could not be made: ${e.message.split('\n')[0]}`);
    }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  writeLibrary(items);
  fs.writeFileSync(flag, new Date().toISOString());
}
