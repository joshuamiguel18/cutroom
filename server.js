// Cutroom: a local video auto-editor. Run "node server.js --open" (or double-click "Start Cutroom.cmd").
// It only listens on this computer (127.0.0.1). Nothing is uploaded anywhere.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { pipeline as pipeStreams } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { probe, thumbnail, ensureBuiltinSfx, detectEncoder, BUILTIN_SFX } from './engine/core/media.js';
import { loadTemplates, publicTemplate, settingsFor, saveAsTemplate } from './engine/core/templates.js';
import { loadPipelines } from './engine/pipelines/index.js';
import { ensureStarterPack } from './engine/core/library.js';
import { BACKGROUNDS, ensureBackground, ensureBackgroundThumbs, defaultBackground } from './engine/core/backgrounds.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PROJECTS = path.join(ROOT, 'projects');
const TEMPLATES = path.join(ROOT, 'templates');
const PUBLIC = path.join(ROOT, 'public');
const SFX = path.join(ROOT, 'sfx');
const EMOJI = path.join(ROOT, 'emoji');
const LIBRARY = path.join(ROOT, 'library'); // memes & GIFs shared by every video
const BACKDROPS = path.join(ROOT, 'backgrounds'); // built-in backgrounds, drawn the first time they're used
const PORT = Number(process.env.PORT) || 5178;
const URL_BASE = `http://localhost:${PORT}`;

fs.mkdirSync(PROJECTS, { recursive: true });
fs.mkdirSync(EMOJI, { recursive: true });
fs.mkdirSync(path.join(LIBRARY, 'files'), { recursive: true });
fs.mkdirSync(path.join(LIBRARY, 'thumbs'), { recursive: true });
let templates = new Map();
let pipelines = new Map();
const jobs = new Map();

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp', '.mp4': 'video/mp4',
  '.mov': 'video/quicktime', '.mkv': 'video/x-matroska', '.webm': 'video/webm', '.avi': 'video/x-msvideo',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg',
  '.flac': 'audio/flac', '.opus': 'audio/ogg', '.ico': 'image/x-icon',
};
const AUDIO = ['.wav', '.mp3', '.m4a', '.aac', '.ogg', '.flac', '.opus', '.wma'];
const VIDEO = ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v', '.wmv', '.flv'];
const IMAGE = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'];
const KINDS = {
  voice: { exts: [...AUDIO, ...VIDEO], single: true },
  clip: { exts: VIDEO, single: false, list: 'clips' },
  music: { exts: [...AUDIO, ...VIDEO], single: true },
  sfx: { exts: AUDIO, single: false, list: 'sfx' },
  image: { exts: IMAGE, single: false, list: 'images' },
  media: { exts: [...IMAGE, ...VIDEO], single: false, list: 'media' },
  avatar: { exts: IMAGE, single: true },
};

// ---------------------------------------------------------------- projects on disk
const newId = () => crypto.randomBytes(5).toString('hex');
const projDir = (id) => {
  if (!/^[a-f0-9]{6,20}$/.test(id)) throw httpError(404, 'No such project');
  return path.join(PROJECTS, id);
};
const assetPathFor = (id) => (file) => path.join(projDir(id), 'assets', path.basename(file));

function readProject(id) {
  const file = path.join(projDir(id), 'project.json');
  if (!fs.existsSync(file)) throw httpError(404, 'No such project');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
function writeProject(p) {
  p.updatedAt = new Date().toISOString();
  const file = path.join(projDir(p.id), 'project.json');
  fs.writeFileSync(file + '.tmp', JSON.stringify(p, null, 1));
  fs.renameSync(file + '.tmp', file);
  return p;
}
function listProjects() {
  return fs.readdirSync(PROJECTS, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(PROJECTS, d.name, 'project.json')))
    .map((d) => {
      try {
        const p = JSON.parse(fs.readFileSync(path.join(PROJECTS, d.name, 'project.json'), 'utf8'));
        const m = (p.media || [])[0];
        const coverRel = m ? (m.thumb || `assets/${m.file}`) : (p.clips || [])[0]?.thumb;
        return {
          id: p.id, name: p.name, template: p.template, updatedAt: p.updatedAt,
          cover: coverRel ? `/files/${p.id}/${coverRel}` : null,
          voice: p.voice?.duration || 0, clips: (p.clips || []).length, media: (p.media || []).length,
          edited: (p.words || []).length > 0, exports: (p.renders || []).length,
        };
      } catch { return null; }
    })
    .filter(Boolean)
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

// ---------------------------------------------------------------- meme & GIF library
const LIB_INDEX = path.join(LIBRARY, 'library.json');
function readLibrary() {
  try { return JSON.parse(fs.readFileSync(LIB_INDEX, 'utf8')).items || []; } catch { return []; }
}
function writeLibrary(items) {
  fs.writeFileSync(LIB_INDEX + '.tmp', JSON.stringify({ items }, null, 1));
  fs.renameSync(LIB_INDEX + '.tmp', LIB_INDEX);
  return items;
}
const NOT_TAGS = new Set(['meme', 'memes', 'gif', 'gifs', 'copy', 'final', 'img', 'image', 'video', 'sticker', 'png', 'jpg', 'jpeg', 'webp', 'mp4', 'webm', 'the', 'and', 'a', 'of', 'new']);
function tagsFromName(name) {
  return [...new Set(path.parse(name).name.toLowerCase().replace(/[_\-.+]+/g, ' ').split(/\s+/)
    .map((t) => t.replace(/[^a-z0-9']/g, '')).filter((t) => t.length > 1 && !/^\d+$/.test(t) && !NOT_TAGS.has(t)))];
}
function cleanTags(tags) {
  const list = Array.isArray(tags) ? tags : String(tags || '').split(',');
  return [...new Set(list.map((t) => String(t).toLowerCase().replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim()).filter((t) => t.length > 1))].slice(0, 30);
}
// Save an upload to disk. If it's cut off or the drive fills up, remove the half-copied file and say why.
async function receiveFile(req, full, original) {
  const size = Number(req.headers['content-length']) || 0;
  const gb = (n) => `${(n / 1e9).toFixed(1)} GB`;
  const disk = await fs.promises.statfs(path.dirname(full)).catch(() => null);
  const free = disk ? disk.bavail * disk.bsize : Infinity;
  if (size + 200e6 > free) throw httpError(507, `Not enough space on the drive for ${original}: it needs ${gb(size)} and only ${gb(free)} is free.`);
  const out = fs.createWriteStream(full);
  try {
    await pipeStreams(req, out);
  } catch (e) {
    if (!out.closed) await new Promise((r) => out.once('close', r)); // Windows can't delete a file that is still open
    await fs.promises.rm(full, { force: true, maxRetries: 5, retryDelay: 200 }).catch((err) => console.warn('Could not remove', full, err.message));
    if (e.code === 'ENOSPC') throw httpError(507, `The drive filled up while copying ${original}. Free some space and try again.`);
    throw httpError(400, `${original} was cut off before it finished copying. Try adding it again.`);
  }
}
async function addToLibrary(req, url) {
  const original = (url.searchParams.get('name') || 'meme').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 120);
  const ext = path.extname(original).toLowerCase();
  const kind = ext === '.gif' ? 'gif' : IMAGE.includes(ext) ? 'image' : ['.mp4', '.webm', '.mov', '.m4v'].includes(ext) ? 'video' : null;
  if (!kind) throw httpError(400, `${original}: use a picture (PNG, JPG, WEBP), a GIF, or a short MP4/WEBM clip.`);
  const id = 'm' + newId();
  const file = `${id}${ext}`;
  const full = path.join(LIBRARY, 'files', file);
  await receiveFile(req, full, original);
  const item = { id, file, name: original, kind, tags: url.searchParams.has('tags') ? cleanTags(url.searchParams.get('tags')) : tagsFromName(original), addedAt: new Date().toISOString() };
  try {
    const info = await probe(full);
    if (!info.hasVideo) throw new Error(`${original} isn't a picture or video.`);
    Object.assign(item, { width: info.width, height: info.height });
    if (kind !== 'image') Object.assign(item, { duration: info.duration, hasAudio: kind === 'video' && info.hasAudio });
    if (kind === 'video') { await thumbnail(full, path.join(LIBRARY, 'thumbs', `${id}.jpg`), Math.min(0.5, (info.duration || 1) / 3)); item.thumb = `thumbs/${id}.jpg`; }
  } catch (e) {
    fs.rmSync(full, { force: true });
    throw httpError(400, e.message);
  }
  return writeLibrary([...readLibrary(), item]);
}

// ---------------------------------------------------------------- built-in Windows voices (text to speech)
function psRun(script, env) {
  return new Promise((resolve, reject) => {
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...process.env, ...env }, windowsHide: true });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(err.trim() || `PowerShell stopped (code ${code})`))));
  });
}
let voicesCache = null;
async function listVoices() {
  if (voicesCache) return voicesCache;
  try {
    const out = await psRun("Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { $i = $_.VoiceInfo; \"$($i.Name)|$($i.Gender)|$($i.Culture)\" }");
    voicesCache = out.split(/\r?\n/).filter(Boolean).map((l) => { const [name, gender, culture] = l.split('|'); return { name, gender, culture }; })
      .filter((v) => /^en/i.test(v.culture));
  } catch { voicesCache = []; }
  return voicesCache;
}

function context(p) {
  const template = templates.get(p.template) || templates.get('roblox-rant') || [...templates.values()][0];
  if (!template) throw httpError(500, 'No templates found in the templates folder.');
  const pipeline = pipelines.get(template.pipeline);
  if (!pipeline) throw httpError(500, `Template "${template.name}" needs the "${template.pipeline}" pipeline, which isn't installed.`);
  return { template, pipeline, settings: { ...(pipeline.defaults || {}), ...settingsFor(template, p.settings) } };
}

function editorOf({ pipeline, settings }) {
  return typeof pipeline.editor === 'function' ? pipeline.editor(settings) : pipeline.editor || {};
}
function withPlan(p) {
  let plan = null, editor = {};
  try {
    const { pipeline, template, settings } = context(p);
    editor = editorOf({ pipeline, settings });
    if (p.words?.length) {
      const t = pipeline.plan({ project: { ...p, library: readLibrary() }, template, settings });
      plan = {
        total: t.total, segs: t.segs, speed: t.speed || 1, inserts: t.inserts || [], memes: t.memes || [], pops: t.pops || [], marks: t.marks || [],
        shots: t.shots, cards: t.cards || [], zooms: t.zooms, sfx: t.sfx, images: t.images,
        phrases: (t.phrases || []).map((ph) => ({ start: ph.start, end: ph.end, emoji: ph.emoji, first: ph.words[0]?.i, last: ph.words[ph.words.length - 1]?.i })),
        emojis: t.emojis || [], stats: t.stats,
      };
    }
  } catch (e) { plan = { error: e.message }; }
  const job = [...jobs.values()].find((j) => j.projectId === p.id && j.status === 'running');
  return { project: p, plan, editor, job: job ? publicJob(job) : null };
}

// A template's "settings" list: setting names from its pipeline, or objects that relabel / add fields.
function templateForPage(t) {
  const pipeline = pipelines.get(t.pipeline);
  const base = pipeline?.settingsSchema || [];
  const byKey = Object.fromEntries(base.map((f) => [f.key, f]));
  const list = Array.isArray(t.settings) && t.settings.length ? t.settings : base.map((f) => f.key);
  const schema = list.map((item) => {
    if (typeof item === 'string') return byKey[item];
    if (item && item.key) return { ...(byKey[item.key] || {}), ...item };
    return null;
  }).filter(Boolean);
  return { ...publicTemplate(t), settings: schema, defaults: { ...(pipeline?.defaults || {}), ...(t.defaults || {}) }, pipelineMissing: !pipeline };
}

// ---------------------------------------------------------------- jobs (transcribe, render)
function publicJob(j) {
  const { controller, ...rest } = j;
  return rest;
}
function startJob(projectId, kind, fn) {
  const busy = [...jobs.values()].find((j) => j.projectId === projectId && j.status === 'running');
  if (busy) throw httpError(409, `Still busy with: ${busy.kind}. Wait for it or press Stop.`);
  const job = { id: newId(), projectId, kind, status: 'running', progress: 0, message: 'Starting', startedAt: Date.now(), controller: new AbortController() };
  jobs.set(job.id, job);
  const onProgress = (p, msg) => { job.progress = p; if (msg) job.message = msg; };
  Promise.resolve()
    .then(() => fn({ onProgress, signal: job.controller.signal }))
    .then((result) => { job.status = 'done'; job.progress = 1; job.result = result; job.message = 'Done'; })
    .catch((e) => {
      job.status = job.controller.signal.aborted ? 'stopped' : 'error';
      job.error = job.status === 'stopped' ? 'Stopped.' : e.message;
      job.message = job.error;
      if (job.status === 'error') console.error(`[${kind}]`, e);
    })
    .finally(() => { job.endedAt = Date.now(); });
  return job;
}

// ---------------------------------------------------------------- HTTP helpers
function httpError(status, message) { const e = new Error(message); e.status = status; return e; }
function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > 50e6) throw httpError(413, 'Too big'); chunks.push(c); }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw httpError(400, 'Bad JSON'); }
}
const sending = new Map(); // open file stream -> its path
function sendFile(file, res, range) {
  const stream = fs.createReadStream(file, range);
  sending.set(stream, path.resolve(file));
  stream.once('close', () => sending.delete(stream));
  pipeStreams(stream, res).catch(() => {}); // also closes the file when the page stops loading it
}
// Windows can't move a folder while one of its files is open, and a page can keep a paused video open
// long after leaving it. So stop those first, then move.
async function moveFolder(from, to) {
  for (let tries = 0; ; tries++) {
    const open = [...sending].filter(([, file]) => file.startsWith(path.resolve(from) + path.sep)).map(([stream]) => stream);
    await Promise.all(open.map((stream) => new Promise((done) => { stream.once('close', done); stream.destroy(); })));
    try { return fs.renameSync(from, to); } catch (e) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code) || tries >= 10) throw e;
      await new Promise((r) => setTimeout(r, 150));
    }
  }
}
function serveFile(req, res, file) {
  let stat;
  try { stat = fs.statSync(file); } catch { return send(res, 404, { error: 'Not found' }); }
  if (!stat.isFile()) return send(res, 404, { error: 'Not found' });
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
  if (range) {
    let start = range[1] ? Number(range[1]) : stat.size - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : stat.size - 1;
    if (!range[1]) end = stat.size - 1;
    if (start >= stat.size || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }); return res.end(); }
    end = Math.min(end, stat.size - 1);
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1 });
    sendFile(file, res, { start, end });
  } else {
    res.writeHead(200, { ...headers, 'Content-Length': stat.size });
    if (req.method === 'HEAD') return res.end();
    sendFile(file, res);
  }
}
function inside(base, rel) {
  const full = path.resolve(base, rel);
  if (full !== base && !full.startsWith(base + path.sep)) throw httpError(403, 'Not allowed');
  return full;
}

// ---------------------------------------------------------------- uploads
async function handleUpload(req, id, url) {
  const kind = url.searchParams.get('kind');
  const spec = KINDS[kind];
  if (!spec) throw httpError(400, 'Unknown upload type');
  const original = (url.searchParams.get('name') || 'file').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 120);
  const ext = path.extname(original).toLowerCase();
  if (!spec.exts.includes(ext)) throw httpError(400, `${original}: this kind of file isn't supported here (${spec.exts.join(' ')})`);
  const dir = path.join(projDir(id), 'assets');
  fs.mkdirSync(dir, { recursive: true });
  const assetId = newId();
  const file = `${kind}_${assetId}${ext}`;
  const full = path.join(dir, file);
  await receiveFile(req, full, original);

  const entry = { id: assetId, file, name: original };
  if (kind === 'media') entry.kind = IMAGE.includes(ext) ? 'image' : 'video';
  const isPicture = kind === 'image' || kind === 'avatar' || entry.kind === 'image';
  try {
    if (isPicture) {
      try { const info = await probe(full); Object.assign(entry, { width: info.width, height: info.height }); } catch {}
    } else {
      const info = await probe(full);
      if (['voice', 'music', 'sfx'].includes(kind) && !info.hasAudio) throw new Error(`${original} has no sound in it.`);
      if (kind === 'clip' && !info.hasVideo) throw new Error(`${original} has no video in it.`);
      Object.assign(entry, { duration: info.duration, width: info.width, height: info.height, hasAudio: info.hasAudio });
    }
    if (kind === 'clip' || entry.kind === 'video') {
      fs.mkdirSync(path.join(dir, 'thumbs'), { recursive: true });
      await thumbnail(full, path.join(dir, 'thumbs', `${assetId}.jpg`), Math.min(1, (entry.duration || 2) / 3));
      entry.thumb = `assets/thumbs/${assetId}.jpg`;
    }
  } catch (e) {
    fs.rmSync(full, { force: true });
    throw httpError(400, e.message);
  }

  const p = readProject(id);
  const swapId = url.searchParams.get('replace');
  if (kind === 'media' && swapId) {
    // Swap one picture for another, at the same moments in the video.
    const old = (p.media || []).find((x) => x.id === swapId);
    if (old) {
      dropFiles(id, old);
      p.media = p.media.map((x) => (x === old ? entry : x));
      if (old.auto) p.picsMode = 'gaps'; // from now on this video mixes your pictures with automatic ones
      for (const w of p.words || []) if (w.fx?.card === swapId) w.fx = { ...w.fx, card: assetId, cardAuto: false };
      return writeProject(p);
    }
  }
  if (kind === 'media' && url.searchParams.get('auto')) {
    entry.auto = true;
    const w = (p.words || []).find((x) => x.i === Number(url.searchParams.get('word')));
    if (w) w.fx = { ...w.fx, card: assetId, cardAuto: true };
  } else if (kind === 'media' && p.picsMode !== 'gaps') dropAutoPictures(p); // your own pictures take over
  if (kind === 'clip') dropBackgrounds(p, (c) => c.auto); // and so does your own gameplay
  if (spec.single) {
    const old = p[kind];
    if (old?.file) fs.rmSync(path.join(dir, path.basename(old.file)), { force: true });
    p[kind] = entry;
    if (kind === 'voice') { p.words = []; p.silences = []; }
  } else {
    if (kind === 'sfx') entry.id = `c_${assetId}`;
    (p[spec.list] ||= []).push(entry);
  }
  return writeProject(p);
}

function dropFiles(id, entry) {
  fs.rmSync(path.join(projDir(id), 'assets', path.basename(entry.file)), { force: true });
  if (entry.thumb) fs.rmSync(path.join(projDir(id), entry.thumb), { force: true });
}
// Take the automatic pictures out again (files you added are never touched).
function dropAutoPictures(p) {
  for (const m of (p.media || []).filter((x) => x.auto)) dropFiles(p.id, m);
  p.media = (p.media || []).filter((x) => !x.auto);
  for (const w of p.words || []) if (w.fx?.cardAuto) w.fx = { ...w.fx, card: null, cardAuto: false };
  p.picsTodo = null;
  p.picsMode = null;
}
function dropBackgrounds(p, which) {
  const gone = (p.clips || []).filter((c) => c.builtin && which(c));
  for (const c of gone) dropFiles(p.id, c);
  p.clips = (p.clips || []).filter((c) => !gone.includes(c));
  for (const w of p.words || []) if (gone.some((c) => c.id === w.fx?.clip)) w.fx.clip = null;
}
// Put a built-in background into a video. auto: nobody chose it, so your own gameplay replaces it later.
async function addBackground(id, bgId, { auto = false, onProgress, signal } = {}) {
  const bg = BACKGROUNDS.find((b) => b.id === bgId);
  if (!bg) throw httpError(404, 'No such background');
  const src = await ensureBackground(BACKDROPS, bg.id, { wide: context(readProject(id)).settings.aspect === '16:9', onProgress, signal });
  const assetId = newId();
  const file = `clip_${assetId}.mp4`;
  const dir = path.join(projDir(id), 'assets');
  fs.mkdirSync(path.join(dir, 'thumbs'), { recursive: true });
  await fs.promises.copyFile(src, path.join(dir, file));
  await fs.promises.copyFile(path.join(BACKDROPS, `${bg.id}.jpg`), path.join(dir, 'thumbs', `${assetId}.jpg`));
  const info = await probe(path.join(dir, file));
  const p = readProject(id);
  dropBackgrounds(p, () => true);
  if (auto && (p.clips || []).length) { dropFiles(id, { file, thumb: `assets/thumbs/${assetId}.jpg` }); return p; } // gameplay was added meanwhile
  (p.clips ||= []).push({ id: assetId, file, name: bg.name, duration: info.duration, width: info.width, height: info.height, hasAudio: false, thumb: `assets/thumbs/${assetId}.jpg`, builtin: bg.id, auto });
  return writeProject(p);
}
// Read a script out with a Windows voice and make that the voiceover.
async function speak(id, { text: raw, voice: want, rate, auto = false } = {}) {
  const text = String(raw ?? readProject(id).script ?? '').replace(/\*/g, '').trim();
  if (!text) throw httpError(400, 'Write or paste the script first. The voice reads it out.');
  const voices = await listVoices();
  const voice = voices.find((v) => v.name === want) || voices[0];
  if (!voice) throw httpError(400, 'No English Windows voices were found on this PC.');
  const dir = path.join(projDir(id), 'assets');
  fs.mkdirSync(dir, { recursive: true });
  const assetId = newId();
  const file = `voice_${assetId}.wav`;
  const textFile = path.join(dir, `tts_${assetId}.txt`);
  fs.writeFileSync(textFile, text, 'utf8');
  try {
    await psRun('Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SelectVoice($env:CR_VOICE); $s.Rate = [int]$env:CR_RATE; $s.SetOutputToWaveFile($env:CR_OUT); $s.Speak([IO.File]::ReadAllText($env:CR_TEXT)); $s.Dispose()',
      { CR_VOICE: voice.name, CR_RATE: String(Math.max(-5, Math.min(5, Math.round(Number(rate) || 0)))), CR_OUT: path.join(dir, file), CR_TEXT: textFile });
  } finally { fs.rmSync(textFile, { force: true }); }
  const info = await probe(path.join(dir, file));
  const p = readProject(id);
  if (p.voice?.file) fs.rmSync(path.join(dir, path.basename(p.voice.file)), { force: true });
  p.voice = { id: assetId, file, name: `${voice.name.replace(/^Microsoft /, '').replace(/ Desktop$/, '')} voice.wav`, duration: info.duration, hasAudio: true, tts: voice.name, ...(auto ? { auto: true, said: text } : {}) };
  p.words = []; p.silences = [];
  return writeProject(p);
}
function removeAsset(id, kind, assetId) {
  const spec = KINDS[kind];
  if (!spec) throw httpError(400, 'Unknown asset type');
  const p = readProject(id);
  const dir = path.join(projDir(id), 'assets');
  const drop = (entry) => {
    if (!entry) return;
    fs.rmSync(path.join(dir, path.basename(entry.file)), { force: true });
    if (entry.thumb) fs.rmSync(path.join(projDir(id), entry.thumb), { force: true });
  };
  if (spec.single) {
    drop(p[kind]);
    p[kind] = null;
    if (kind === 'voice') { p.words = []; p.silences = []; }
  } else {
    const list = p[spec.list] || [];
    drop(list.find((x) => x.id === assetId));
    p[spec.list] = list.filter((x) => x.id !== assetId);
    // forget word effects that pointed at it
    for (const w of p.words || []) {
      if (kind === 'clip' && w.fx?.clip === assetId) w.fx.clip = null;
      if (kind === 'image' && w.fx?.image === assetId) w.fx.image = null;
      if (kind === 'media' && w.fx?.card === assetId) { w.fx.card = null; w.fx.cardAuto = false; }
      if (kind === 'media' && w.fx?.insert === assetId) w.fx.insert = null;
      if (kind === 'sfx' && w.fx?.sfx === assetId) w.fx.sfx = null;
    }
  }
  return writeProject(p);
}

// ---------------------------------------------------------------- API
async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean).slice(1); // after "api"
  const m = req.method;

  if (parts[0] === 'state' && m === 'GET') {
    templates = await loadTemplates(TEMPLATES);
    return send(res, 200, {
      templates: [...templates.values()].map(templateForPage),
      pipelines: [...pipelines.values()].map((p) => ({ id: p.id, name: p.name })),
      builtinSfx: BUILTIN_SFX,
      backgrounds: BACKGROUNDS,
      projects: listProjects(),
      encoder: await detectEncoder(),
    });
  }

  if (parts[0] === 'library') {
    if (!parts[1] && m === 'GET') return send(res, 200, { items: readLibrary() });
    if (parts[1] === 'upload' && m === 'PUT') return send(res, 200, { items: await addToLibrary(req, url) });
    if (parts[1] && m === 'PATCH') {
      const body = await readJson(req);
      const items = readLibrary();
      const item = items.find((x) => x.id === parts[1]);
      if (!item) throw httpError(404, 'No such meme');
      if (body.tags !== undefined) item.tags = cleanTags(body.tags);
      if (typeof body.name === 'string' && body.name.trim()) item.name = body.name.trim().slice(0, 120);
      return send(res, 200, { items: writeLibrary(items) });
    }
    if (parts[1] && m === 'DELETE') {
      const items = readLibrary();
      const item = items.find((x) => x.id === parts[1]);
      if (item) {
        fs.rmSync(path.join(LIBRARY, 'files', path.basename(item.file)), { force: true });
        if (item.thumb) fs.rmSync(path.join(LIBRARY, item.thumb), { force: true });
      }
      return send(res, 200, { items: writeLibrary(items.filter((x) => x.id !== parts[1])) });
    }
  }

  if (parts[0] === 'voices' && m === 'GET') return send(res, 200, { voices: await listVoices() });

  if (parts[0] === 'emoji' && parts[1] && m === 'PUT') {
    const key = parts[1];
    if (!/^[0-9a-f]{2,6}(-[0-9a-f]{2,6}){0,8}$/.test(key)) throw httpError(400, 'Bad emoji name');
    const chunks = [];
    let size = 0;
    for await (const c of req) { size += c.length; if (size > 2e6) throw httpError(413, 'Too big'); chunks.push(c); }
    const buf = Buffer.concat(chunks);
    if (buf.slice(0, 8).toString('hex') !== '89504e470d0a1a0a') throw httpError(400, 'Not a PNG');
    fs.writeFileSync(path.join(EMOJI, `${key}.png`), buf);
    return send(res, 200, { ok: true });
  }

  if (parts[0] === 'jobs' && parts[1]) {
    const job = jobs.get(parts[1]);
    if (!job) throw httpError(404, 'No such job');
    if (parts[2] === 'cancel' && m === 'POST') { job.controller.abort(); return send(res, 200, publicJob(job)); }
    return send(res, 200, publicJob(job));
  }

  if (parts[0] !== 'projects') throw httpError(404, 'Unknown API');

  if (!parts[1]) {
    if (m === 'GET') return send(res, 200, listProjects());
    if (m === 'POST') {
      const body = await readJson(req);
      const template = templates.get(body.template) || templates.get('roblox-rant') || [...templates.values()][0];
      if (!template) throw httpError(500, 'No templates found.');
      const id = newId();
      fs.mkdirSync(path.join(projDir(id), 'assets'), { recursive: true });
      const p = {
        id, name: String(body.name || 'Untitled video').slice(0, 80), template: template.id, templateVersion: template.version,
        createdAt: new Date().toISOString(), settings: { ...(template.defaults || {}) }, script: '',
        voice: null, clips: [], media: [], music: null, sfx: [], images: [], avatar: null, words: [], renders: [],
      };
      return send(res, 200, withPlan(writeProject(p)));
    }
  }

  const id = parts[1];
  const sub = parts[2];

  if (!sub) {
    if (m === 'GET') return send(res, 200, withPlan(readProject(id)));
    if (m === 'PUT') {
      const body = await readJson(req);
      const p = readProject(id);
      if (typeof body.name === 'string') p.name = body.name.slice(0, 80);
      if (typeof body.script === 'string') p.script = body.script.slice(0, 200000);
      if (body.settings && typeof body.settings === 'object') {
        const before = context(p).settings.removeFillers;
        p.settings = { ...p.settings, ...body.settings };
        if (body.settings.removeFillers !== undefined && body.settings.removeFillers !== before) {
          for (const w of p.words || []) if (w.filler && !w.userCut) w.cut = !!body.settings.removeFillers;
        }
      }
      if (Array.isArray(body.words) && body.words.length === (p.words || []).length) {
        p.words = p.words.map((w, i) => {
          const n = body.words[i] || {};
          return { ...w, text: typeof n.text === 'string' ? n.text.slice(0, 60) : w.text, cut: !!n.cut, userCut: !!n.userCut, fx: { ...w.fx, ...(n.fx || {}) } };
        });
      }
      if (Array.isArray(body.mediaOrder)) {
        const byId = Object.fromEntries((p.media || []).map((c) => [c.id, c]));
        const ordered = body.mediaOrder.map((cid) => byId[cid]).filter(Boolean);
        p.media = [...ordered, ...(p.media || []).filter((c) => !body.mediaOrder.includes(c.id))];
      }
      if (Array.isArray(body.clipOrder)) {
        const byId = Object.fromEntries((p.clips || []).map((c) => [c.id, c]));
        const ordered = body.clipOrder.map((cid) => byId[cid]).filter(Boolean);
        p.clips = [...ordered, ...(p.clips || []).filter((c) => !body.clipOrder.includes(c.id))];
      }
      return send(res, 200, withPlan(writeProject(p)));
    }
    if (m === 'DELETE') {
      const trash = path.join(PROJECTS, '.trash');
      fs.mkdirSync(trash, { recursive: true });
      await moveFolder(projDir(id), path.join(trash, `${id}_${Date.now()}`));
      return send(res, 200, { ok: true });
    }
  }

  if (sub === 'upload' && m === 'PUT') return send(res, 200, withPlan(await handleUpload(req, id, url)));
  if (sub === 'assets' && m === 'DELETE') return send(res, 200, withPlan(removeAsset(id, parts[3], parts[4])));

  if (sub === 'analyze' && m === 'POST') {
    const start = readProject(id);
    const scriptText = (start.script || '').replace(/\*/g, '').trim();
    if (!start.voice && !scriptText) throw httpError(400, 'Add a voiceover or write a script first.');
    const job = startJob(id, 'Auto-edit', async ({ onProgress, signal }) => {
      // No recording: read the script out. (Again, if the script changed since the last time.)
      if (!start.voice || (start.voice.auto && scriptText && start.voice.said !== scriptText)) {
        onProgress(0.01, 'Reading the script out');
        await speak(id, { auto: true, voice: start.voice?.tts });
      }
      // No gameplay: use a built-in background. It's prepared while the voiceover is transcribed.
      const backdrop = (start.clips || []).length ? null : addBackground(id, defaultBackground(id), { auto: true, signal });
      backdrop?.catch(() => {});
      const p = readProject(id);
      const { pipeline, template, settings } = context(p);
      onProgress(0.03, 'Listening to the voiceover');
      const result = await pipeline.analyze({ project: p, template, settings, projectDir: projDir(id), assetPath: assetPathFor(id), onProgress, signal });
      if (backdrop) { onProgress(0.97, 'Preparing the background'); await backdrop; }
      const fresh = readProject(id);
      const now = context(fresh);
      const mode = fresh.picsMode === 'gaps' ? 'gaps' : 'auto';
      dropAutoPictures(fresh);
      fresh.words = result.words;
      fresh.silences = result.silences || [];
      now.pipeline.autoPick({ project: fresh, template: now.template, settings: now.settings, library: readLibrary() });
      // The page draws the pictures (it has the fonts and emojis), right after this job.
      if (now.settings.autoPictures && editorOf(now).autoPictures && (!(fresh.media || []).length || mode === 'gaps')) fresh.picsTodo = (fresh.media || []).length ? 'gaps' : 'auto';
      writeProject(fresh);
      return { words: fresh.words.length };
    });
    return send(res, 200, publicJob(job));
  }

  // Built-in background, chosen on the page.
  if (sub === 'background' && m === 'POST') {
    const body = await readJson(req);
    return send(res, 200, withPlan(await addBackground(id, String(body.background || ''))));
  }

  // Automatic story pictures. mode: auto | gaps -> what to draw; done -> all drawn; off -> take them out.
  if (sub === 'pictures' && m === 'POST') {
    const body = await readJson(req);
    const p = readProject(id);
    if (body.mode === 'done') { p.picsTodo = null; return send(res, 200, withPlan(writeProject(p))); }
    if (body.mode === 'off') { dropAutoPictures(p); return send(res, 200, withPlan(writeProject(p))); }
    const ctx = context(p);
    if (typeof ctx.pipeline.pictures !== 'function') throw httpError(400, 'This template has no automatic pictures.');
    if (!p.words?.length) throw httpError(400, 'Press Auto-edit first.');
    dropAutoPictures(p);
    const mode = p.media.length ? 'gaps' : 'auto';
    const { list, cast } = ctx.pipeline.pictures({ project: p, template: ctx.template, settings: ctx.settings, mode });
    p.picsMode = mode;
    p.picsTodo = mode;
    return send(res, 200, { list, cast, ...withPlan(writeProject(p)) });
  }

  if (sub === 'autopick' && m === 'POST') {
    const p = readProject(id);
    const { pipeline, template, settings } = context(p);
    pipeline.autoPick({ project: p, template, settings, library: readLibrary() });
    return send(res, 200, withPlan(writeProject(p)));
  }

  if (sub === 'automemes' && m === 'POST') {
    const p = readProject(id);
    const { pipeline, settings } = context(p);
    if (typeof pipeline.autoMemes !== 'function') throw httpError(400, 'This template has no auto memes.');
    pipeline.autoMemes({ project: p, settings, library: readLibrary() });
    return send(res, 200, withPlan(writeProject(p)));
  }

  if (sub === 'tts' && m === 'POST') {
    const body = await readJson(req);
    return send(res, 200, withPlan(await speak(id, { text: body.text, voice: body.voice, rate: body.rate })));
  }

  if (sub === 'render' && m === 'POST') {
    const body = await readJson(req);
    const p = readProject(id);
    const { pipeline, template, settings } = context(p);
    const job = startJob(id, body.draft ? 'Draft' : 'Export', async ({ onProgress, signal }) => {
      const result = await pipeline.render({ project: { ...p, library: readLibrary() }, template, settings, projectDir: projDir(id), sfxDir: SFX, emojiDir: EMOJI, libraryDir: LIBRARY, draft: !!body.draft, onProgress, signal });
      const fresh = readProject(id);
      (fresh.renders ||= []).unshift({ at: new Date().toISOString(), ...result });
      fresh.renders = fresh.renders.slice(0, 30);
      writeProject(fresh);
      return result;
    });
    return send(res, 200, publicJob(job));
  }

  if (sub === 'template' && m === 'POST') {
    const body = await readJson(req);
    const t = templates.get(body.template);
    if (!t) throw httpError(404, 'No such template');
    const p = readProject(id);
    const keepOwn = body.keepSettings ? p.settings : {};
    p.template = t.id;
    p.templateVersion = t.version;
    p.settings = { ...(t.defaults || {}), ...keepOwn };
    return send(res, 200, withPlan(writeProject(p)));
  }

  if (sub === 'save-template' && m === 'POST') {
    const body = await readJson(req);
    if (!String(body.name || '').trim()) throw httpError(400, 'Give the template a name.');
    const p = readProject(id);
    const { template, settings } = context(p);
    const newIdT = saveAsTemplate(TEMPLATES, template, { name: String(body.name).trim().slice(0, 60), description: body.description }, settings);
    templates = await loadTemplates(TEMPLATES);
    p.template = newIdT;
    p.templateVersion = templates.get(newIdT)?.version;
    writeProject(p);
    return send(res, 200, { template: newIdT, ...withPlan(p) });
  }

  if (sub === 'reveal' && m === 'POST') {
    const dir = path.join(projDir(id), 'renders');
    fs.mkdirSync(dir, { recursive: true });
    spawn('explorer.exe', [dir], { detached: true, stdio: 'ignore' }).unref();
    return send(res, 200, { ok: true });
  }

  throw httpError(404, 'Unknown API');
}

// ---------------------------------------------------------------- server
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, URL_BASE);
  try {
    // Only this computer's own pages may call the API.
    const origin = req.headers.origin;
    if (origin && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) throw httpError(403, 'Not allowed');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (url.pathname.startsWith('/files/')) {
      const [, , pid, ...rest] = url.pathname.split('/');
      return serveFile(req, res, inside(projDir(pid), decodeURIComponent(rest.join('/'))));
    }
    if (url.pathname.startsWith('/sfx/')) return serveFile(req, res, inside(SFX, decodeURIComponent(url.pathname.slice(5))));
    if (url.pathname.startsWith('/emoji/')) return serveFile(req, res, inside(EMOJI, decodeURIComponent(url.pathname.slice(7))));
    if (url.pathname.startsWith('/backgrounds/')) return serveFile(req, res, inside(BACKDROPS, decodeURIComponent(url.pathname.slice(13))));
    if (url.pathname.startsWith('/library/')) return serveFile(req, res, inside(LIBRARY, decodeURIComponent(url.pathname.slice(9))));
    const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    return serveFile(req, res, inside(PUBLIC, rel));
  } catch (e) {
    if (!res.headersSent) send(res, e.status || 500, { error: e.message });
    else res.end();
    if (!e.status) console.error(e);
  }
});

function openBrowser() {
  spawn('cmd', ['/c', 'start', '', URL_BASE], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

server.requestTimeout = 0; // big recordings can take longer than Node's 5-minute default

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.log(`Cutroom is already running at ${URL_BASE}`);
    if (process.argv.includes('--open')) openBrowser();
    setTimeout(() => process.exit(0), 300);
  } else throw e;
});

(async () => {
  templates = await loadTemplates(TEMPLATES);
  pipelines = await loadPipelines();
  await ensureBuiltinSfx(SFX);
  await ensureStarterPack(LIBRARY, readLibrary, writeLibrary).catch((e) => console.warn('Starter memes:', e.message));
  await ensureBackgroundThumbs(BACKDROPS).catch((e) => console.warn('Built-in backgrounds:', e.message));
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Cutroom is running at ${URL_BASE}`);
    console.log(`Templates: ${[...templates.values()].map((t) => t.name).join(', ') || 'none'}`);
    console.log(`Pipelines: ${[...pipelines.keys()].join(', ') || 'none'}`);
    console.log('Keep this window open while you use it. Close it to stop.');
    if (process.argv.includes('--open')) openBrowser();
  });
})();
