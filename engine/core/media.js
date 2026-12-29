// FFmpeg helpers: run a program, read a file's details, make thumbnails and the built-in sound effects.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export function run(cmd, args, { cwd, onLine, env, signal } = {}) {
  return new Promise((resolve, reject) => {
    let p;
    try {
      p = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, windowsHide: true });
    } catch (e) { reject(e); return; }
    let out = '', err = '';
    const keep = (buf, s) => (buf + s).slice(-40000);
    let partial = '';
    const feed = (d, isErr) => {
      const s = d.toString();
      if (isErr) err = keep(err, s); else out = keep(out, s);
      if (onLine) {
        const parts = (partial + s).split(/\r\n|\n|\r/);
        partial = parts.pop();
        for (const l of parts) if (l.trim()) onLine(l, isErr);
      }
    };
    p.stdout.on('data', (d) => feed(d, false));
    p.stderr.on('data', (d) => feed(d, true));
    if (signal) signal.addEventListener('abort', () => p.kill(), { once: true });
    p.on('error', (e) => reject(e.code === 'ENOENT' ? new Error(`${cmd} was not found. Is it installed?`) : e));
    p.on('close', (code) => {
      if (code === 0) resolve({ out, err });
      else reject(new Error(`${path.basename(cmd)} stopped with an error (code ${code}).\n${err.split(/\r?\n/).filter(Boolean).slice(-12).join('\n')}`));
    });
  });
}

export async function probe(file) {
  const { out } = await run('ffprobe', ['-v', 'error', '-show_entries',
    'format=duration:stream=codec_type,width,height,duration', '-of', 'json', file]);
  const j = JSON.parse(out);
  const v = (j.streams || []).find((s) => s.codec_type === 'video');
  const a = (j.streams || []).find((s) => s.codec_type === 'audio');
  return {
    duration: Number(j.format?.duration) || Number(v?.duration) || Number(a?.duration) || 0,
    width: v?.width || 0,
    height: v?.height || 0,
    hasVideo: !!v,
    hasAudio: !!a,
  };
}

export async function thumbnail(file, out, at = 1) {
  await run('ffmpeg', ['-y', '-v', 'error', '-ss', String(at), '-i', file, '-frames:v', '1',
    '-vf', 'scale=320:-2', '-q:v', '4', out]).catch(async () => {
    await run('ffmpeg', ['-y', '-v', 'error', '-i', file, '-frames:v', '1', '-vf', 'scale=320:-2', '-q:v', '4', out]);
  });
}

// Original sound effects, synthesized with FFmpeg so there's nothing to download or license.
export const BUILTIN_SFX = [
  { id: 'boom', name: 'Boom' },
  { id: 'whoosh', name: 'Whoosh' },
  { id: 'pop', name: 'Pop' },
  { id: 'ding', name: 'Ding' },
  { id: 'buzz', name: 'Wrong buzzer' },
];
const SFX_RECIPES = {
  boom: ["aevalsrc='0.95*sin(2*PI*(48+110*exp(-t*14))*t)*exp(-t*2.6)+0.25*sin(2*PI*(96+160*exp(-t*20))*t)*exp(-t*6)':s=48000:d=1.6", 'lowpass=f=900,volume=1.6,alimiter=limit=0.95'],
  whoosh: ["anoisesrc=d=0.55:c=pink:r=48000:a=0.9", "bandpass=f=1400:width_type=o:w=2.2,volume='sin(PI*t/0.55)^3*2.2':eval=frame,afade=t=out:st=0.45:d=0.1"],
  pop: ["aevalsrc='0.9*sin(2*PI*(260+1100*exp(-t*38))*t)*exp(-t*22)':s=48000:d=0.25", 'volume=1.2'],
  ding: ["aevalsrc='0.45*sin(2*PI*1318*t)*exp(-t*4)+0.3*sin(2*PI*1976*t)*exp(-t*5)+0.15*sin(2*PI*2637*t)*exp(-t*7)':s=48000:d=1.3", 'volume=1.3'],
  buzz: ["aevalsrc='0.35*(sgn(sin(2*PI*110*t))+0.6*sgn(sin(2*PI*116*t)))*(1-exp(-t*60))*if(lt(t,0.62),1,exp(-(t-0.62)*30))':s=48000:d=0.75", 'lowpass=f=2400,volume=0.9'],
};

export async function ensureBuiltinSfx(dir) {
  fs.mkdirSync(dir, { recursive: true });
  for (const [id, [src, filt]] of Object.entries(SFX_RECIPES)) {
    const out = path.join(dir, `${id}.wav`);
    if (fs.existsSync(out)) continue;
    await run('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', src, '-af', `${filt},aformat=sample_rates=48000:channel_layouts=stereo`, out]);
  }
}

let encoderCache = null;
export async function detectEncoder() {
  if (encoderCache) return encoderCache;
  try {
    await run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:d=0.5', '-c:v', 'h264_nvenc', '-f', 'null', '-']);
    encoderCache = 'nvenc';
  } catch {
    encoderCache = 'x264';
  }
  return encoderCache;
}

export function videoCodecArgs(enc, kind) {
  // kind: 'piece' (intermediate, high quality), 'final', 'draft'
  if (enc === 'nvenc') {
    const cq = kind === 'piece' ? 17 : kind === 'draft' ? 27 : 20;
    const preset = kind === 'final' ? 'p5' : 'p3';
    return ['-c:v', 'h264_nvenc', '-preset', preset, '-rc', 'vbr', '-cq', String(cq), '-b:v', '0', '-pix_fmt', 'yuv420p'];
  }
  const crf = kind === 'piece' ? 16 : kind === 'draft' ? 27 : 19;
  const preset = kind === 'final' ? 'medium' : kind === 'draft' ? 'ultrafast' : 'veryfast';
  return ['-c:v', 'libx264', '-preset', preset, '-crf', String(crf), '-pix_fmt', 'yuv420p'];
}
