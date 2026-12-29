// Runs OpenAI Whisper (installed locally) to get every word of a voiceover with its time,
// and FFmpeg's silence detector to find the real pauses.
import fs from 'node:fs';
import path from 'node:path';
import { run } from './media.js';

// How loud the voice is on average, so "silence" can be judged relative to it.
export async function meanVolume(wav, signal) {
  let mean = null;
  await run('ffmpeg', ['-hide_banner', '-nostats', '-i', wav, '-af', 'volumedetect', '-f', 'null', '-'], {
    signal,
    onLine: (line) => { const m = /mean_volume:\s*(-?[\d.]+) dB/.exec(line); if (m) mean = Number(m[1]); },
  });
  return mean;
}

export async function findSilences(wav, { noise = -38, minDur = 0.18, signal } = {}) {
  const silences = [];
  let start = null;
  await run('ffmpeg', ['-hide_banner', '-nostats', '-i', wav, '-af', `silencedetect=noise=${noise}dB:d=${minDur}`, '-f', 'null', '-'], {
    signal,
    onLine: (line) => {
      const a = /silence_start:\s*(-?[\d.]+)/.exec(line);
      if (a) start = Math.max(0, Number(a[1]));
      const b = /silence_end:\s*([\d.]+)/.exec(line);
      if (b && start != null) { silences.push({ start, end: Number(b[1]) }); start = null; }
    },
  });
  return silences;
}

export async function transcribe({ voicePath, workDir, model = 'base.en', script = '', duration = 0, onProgress, signal }) {
  fs.mkdirSync(workDir, { recursive: true });
  // Whisper reads a plain 16 kHz WAV most reliably, whatever the voice file was.
  const wav = path.join(workDir, 'voice16k.wav');
  await run('ffmpeg', ['-y', '-v', 'error', '-i', voicePath, '-vn', '-ac', '1', '-ar', '16000', wav], { signal });
  const mean = await meanVolume(wav, signal).catch(() => null);
  const noise = mean == null ? -38 : Math.min(-28, Math.max(-60, Math.round(mean - 18)));
  const silences = await findSilences(wav, { noise, signal }).catch(() => []);

  const args = [wav, '--model', model, '--word_timestamps', 'True', '--output_format', 'json',
    '--output_dir', workDir, '--fp16', 'False', '--verbose', 'True'];
  if (!model.endsWith('.en')) args.push('--language', 'en');
  // Names from the script (if any) help Whisper spell them right. Never hand it whole sentences: it
  // then thinks they were already said and skips them. The full script is lined up afterwards.
  const names = namesIn(script);

  const onLine = (line) => {
    const m = /-->\s*(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)\]/.exec(line);
    if (m && duration > 0) {
      const t = (Number(m[1] || 0) * 3600) + Number(m[2]) * 60 + Number(m[3]);
      onProgress?.(Math.min(0.99, t / duration), line.replace(/^\[[^\]]*\]\s*/, ''));
    }
  };
  const env = { PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', PYTHONUNBUFFERED: '1' };
  const listen = async (extra) => {
    try {
      await run('whisper', [...args, ...extra], { onLine, env, signal });
    } catch (e) {
      if (!/not found/.test(e.message)) throw e;
      await run('py', ['-m', 'whisper', ...args, ...extra], { onLine, env, signal });
    }
    return JSON.parse(fs.readFileSync(path.join(workDir, 'voice16k.json'), 'utf8'));
  };
  let json = await listen(names ? ['--initial_prompt', names] : []);
  // Did it miss most of the talking? Then listen again without any hint and keep the fuller result.
  const talking = duration - silences.reduce((n, x) => n + Math.max(0, Math.min(x.end, duration) - x.start), 0);
  if (duration > 3 && talking > 2 && heard(json) < talking * 0.5) {
    onProgress?.(0.1, 'Some words were missed, listening again');
    const again = await listen(['--condition_on_previous_text', 'False']);
    if (heard(again) > heard(json)) json = again;
  }
  return { json, silences };
}

// Seconds covered by transcribed words.
const heard = (json) => (json.segments || []).reduce((n, g) => n + (g.words || []).reduce((k, w) => k + Math.max(0, w.end - w.start), 0), 0);

// "Roblox, Robux, Jake": words the script capitalizes in the middle of a sentence.
export function namesIn(script) {
  const found = new Set();
  let start = true;
  for (const raw of script.replace(/\*/g, '').split(/\s+/)) {
    const w = raw.replace(/^[^\w]+|[^\w]+$/g, '').replace(/['’]s$/, '');
    if (!start && /^[A-Z][a-zA-Z0-9]+$/.test(w) && !/^I['’]?/.test(w) && w !== w.toUpperCase() && !/^["“(]/.test(raw)) found.add(w);
    start = /[.?!:…]["”')]*$/.test(raw);
  }
  return [...found].slice(0, 20).join(', ');
}
