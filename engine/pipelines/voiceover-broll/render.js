// Turns the edit plan into an MP4 with FFmpeg.
// 1. voice: keep only the kept stretches, speed it up if asked, leave room for story clips' own sound, level it
// 2. gameplay: one short file per shot, with zoom punches / shakes baked in
// 3. join the shots, add sound effects, music, meme images, avatar and captions in one final pass
import fs from 'node:fs';
import path from 'node:path';
import { FPS, buildTimeline, outputSize } from './plan.js';
import { buildAss, captionLayout } from '../../core/captions.js';
import { emojiKey } from '../../core/emoji.js';
import { run, probe, detectEncoder, videoCodecArgs } from '../../core/media.js';

const even = (n) => Math.max(2, Math.round(n / 2) * 2);
const f3 = (n) => Number(n).toFixed(3);

async function pool(items, size, fn) {
  let next = 0;
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i], i);
    }
  });
  await Promise.all(workers);
}

function splitIntoPieces(tl, clipsById) {
  const F = (t) => Math.round(t * FPS);
  const pieces = [];
  for (const sh of tl.shots) {
    const clip = clipsById[sh.clipId];
    let f0 = F(sh.outStart);
    const f1 = F(sh.outEnd);
    let src = sh.srcStart;
    while (f0 < f1) {
      const remain = Math.floor((clip.duration - src) * FPS) - 1;
      let n = f1 - f0;
      if (remain < n) {
        if (remain >= 3) n = remain;
        else { src = 0; continue; }
      }
      const t0 = f0 / FPS, t1 = (f0 + n) / FPS;
      const windows = tl.zooms
        .filter((z) => z.end > t0 && z.start < t1)
        .map((z) => ({ type: z.type, a: Math.max(0, z.start - t0), b: Math.min(t1, z.end) - t0 }));
      pieces.push({ clip, src, f0, n, windows });
      f0 += n;
      src += n / FPS;
      if (src >= clip.duration - 0.1) src = 0;
    }
  }
  return pieces;
}

function pieceFilter(p, W, H, s, gameAudio) {
  const parts = [];
  const D = p.n / FPS;
  const head = '[0:v]setpts=PTS-STARTPTS,fps=30';
  if (s.fit === 'blur') {
    const bw = even(W / 4), bh = even(H / 4);
    parts.push(`${head},split[f0][f1]`);
    parts.push(`[f0]scale=${bw}:${bh}:force_original_aspect_ratio=increase,crop=${bw}:${bh},boxblur=8:2,scale=${W}:${H},setsar=1[bg]`);
    parts.push(`[f1]scale=${W}:${H}:force_original_aspect_ratio=decrease,setsar=1[fg]`);
    parts.push(`[bg][fg]overlay=(W-w)/2:(H-h)/2,tpad=stop_mode=clone:stop_duration=2[base]`);
  } else {
    parts.push(`${head},scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,tpad=stop_mode=clone:stop_duration=2[base]`);
  }
  const punch = p.windows.filter((w) => w.type === 'punch');
  const shake = p.windows.filter((w) => w.type === 'shake');
  const en = (ws) => ws.map((w) => `between(t,${f3(w.a)},${f3(Math.max(w.a, w.b - 0.001))})`).join('+');
  let cur = '[base]';
  if (punch.length || shake.length) {
    const n = 1 + (punch.length ? 1 : 0) + (shake.length ? 1 : 0);
    parts.push(`[base]split=${n}[b0]${punch.length ? '[bp]' : ''}${shake.length ? '[bs]' : ''}`);
    cur = '[b0]';
    if (punch.length) {
      parts.push(`[bp]scale=${even(W * s.zoomPunch)}:${even(H * s.zoomPunch)},crop=${W}:${H}[zp]`);
      parts.push(`${cur}[zp]overlay=0:0:enable='${en(punch)}'[o1]`);
      cur = '[o1]';
    }
    if (shake.length) {
      const A = Math.round(W * 0.016);
      parts.push(`[bs]scale=${even(W * s.zoomShake)}:${even(H * s.zoomShake)},crop=${W}:${H}:x='(iw-ow)/2+${A}*sin(t*37)+${Math.round(A / 2)}*sin(t*71)':y='(ih-oh)/2+${A}*cos(t*43)+${Math.round(A / 2)}*sin(t*59)'[zs]`);
      parts.push(`${cur}[zs]overlay=0:0:enable='${en(shake)}'[o2]`);
      cur = '[o2]';
    }
  }
  parts.push(`${cur}format=yuv420p[v]`);
  if (gameAudio) {
    const src = p.clip.hasAudio ? `[0:a]asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo,volume=${s.gameVolume}` : '[1:a]anull';
    parts.push(`${src},apad=whole_dur=${f3(D)},atrim=end=${f3(D)}[a]`);
  }
  return parts.join(';\n');
}

export async function render({ project, settings, template, projectDir, sfxDir, emojiDir, libraryDir, draft = false, namePrefix = 'video', onProgress, signal }) {
  const tl = buildTimeline(project, settings, template);
  if (!project.voice) throw new Error('Add a voiceover first.');
  if (!tl.total) throw new Error('Nothing to render yet: press Auto-edit first so the voiceover gets transcribed.');
  if (!tl.shots.length) throw new Error('Add at least one gameplay / background clip.');
  const s = tl.settings;
  const { W, H } = outputSize(s, draft);
  const enc = await detectEncoder();
  const work = path.join(projectDir, 'work', 'render');
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  const asset = (f) => path.join(projectDir, 'assets', f);
  const step = (p, msg) => onProgress?.(Math.min(1, p), msg);
  const ff = (args, opts = {}) => run('ffmpeg', ['-y', '-hide_banner', '-v', 'error', ...args], { cwd: work, signal, ...opts });
  const writeFc = (name, text) => { fs.writeFileSync(path.join(work, name), text); return name; };

  // 1. Voice
  step(0.02, 'Cutting the pauses out of the voiceover');
  const segs = tl.segs;
  const sp = tl.speed || 1;
  // "keep": faster, same pitch. "up": faster and higher, like a sped-up tape.
  const speedF = sp === 1 ? '' : s.voicePitch === 'up' ? `,asetrate=${Math.round(48000 * sp)},aresample=48000` : `,atempo=${sp}`;
  const vfc = [`[0:a]aformat=sample_rates=48000:channel_layouts=stereo,asplit=${segs.length}${segs.map((_, i) => `[i${i}]`).join('')}`];
  const order = [];
  segs.forEach((g, i) => {
    const d = g.b - g.a;
    const fo = Math.min(0.012, d / 3);
    vfc.push(`[i${i}]atrim=start=${f3(g.a)}:end=${f3(g.b)},asetpts=PTS-STARTPTS,afade=t=in:d=${f3(fo)},afade=t=out:st=${f3(Math.max(0, d - fo))}:d=${f3(fo)}${speedF}[s${i}]`);
    order.push(`[s${i}]`);
    const ins = (tl.inserts || []).find((x) => Math.abs(x.start - g.outEnd) < 0.002);
    if (ins) { vfc.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${f3(ins.d)}[g${i}]`); order.push(`[g${i}]`); }
  });
  vfc.push(`${order.join('')}concat=n=${order.length}:v=0:a=1,highpass=f=70,loudnorm=I=-15:TP=-1.5:LRA=11,aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo[out]`);
  await ff(['-i', asset(project.voice.file), '-/filter_complex', writeFc('voice.txt', vfc.join(';\n')), '-map', '[out]', '-c:a', 'pcm_s16le', 'voice_only.wav']);
  // Story clips that play with their own sound fill the gaps left in the voice.
  const loud = (tl.inserts || []).map((x) => ({ ...x, m: (project.media || []).find((mm) => mm.id === x.mediaId) })).filter((x) => x.m?.hasAudio);
  if (loud.length) {
    step(0.04, 'Adding the story clips\' own sound');
    const ins = ['-i', 'voice_only.wav'], fc = [];
    loud.forEach((x, k) => {
      ins.push('-t', f3(x.d), '-i', asset(x.m.file));
      fc.push(`[${k + 1}:a]aformat=sample_rates=48000:channel_layouts=stereo,loudnorm=I=-16:TP=-1.5,aresample=48000,volume=${s.insertVolume ?? 1},afade=t=out:st=${f3(Math.max(0, x.d - 0.08))}:d=0.08,adelay=${Math.round(x.start * 1000)}:all=1[c${k}]`);
    });
    fc.push(`[0:a]${loud.map((_, k) => `[c${k}]`).join('')}amix=inputs=${loud.length + 1}:normalize=0:duration=first:dropout_transition=0[out]`);
    await ff([...ins, '-/filter_complex', writeFc('voice_mix.txt', fc.join(';\n')), '-map', '[out]', '-c:a', 'pcm_s16le', 'voice.wav']);
  } else fs.renameSync(path.join(work, 'voice_only.wav'), path.join(work, 'voice.wav'));

  // 2. Gameplay shots
  const clipsById = Object.fromEntries(project.clips.map((c) => [c.id, c]));
  const pieces = splitIntoPieces(tl, clipsById);
  const gameAudio = s.gameVolume > 0;
  let done = 0;
  step(0.06, `Cutting gameplay: 0 of ${pieces.length} shots`);
  await pool(pieces, enc === 'nvenc' ? 3 : 2, async (p, i) => {
    const name = `p${String(i).padStart(4, '0')}.mkv`;
    const fcName = writeFc(`p${i}.txt`, pieceFilter(p, W, H, s, gameAudio));
    const args = ['-ss', f3(p.src), '-i', asset(p.clip.file)];
    if (gameAudio && !p.clip.hasAudio) args.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo');
    args.push('-/filter_complex', fcName, '-map', '[v]');
    if (gameAudio) args.push('-map', '[a]', '-c:a', 'pcm_s16le');
    else args.push('-an');
    args.push('-frames:v', String(p.n), '-r', String(FPS), ...videoCodecArgs(enc, 'piece'), '-g', '60', name);
    await ff(args);
    done++;
    step(0.06 + 0.64 * (done / pieces.length), `Cutting gameplay: ${done} of ${pieces.length} shots`);
  });
  fs.writeFileSync(path.join(work, 'list.txt'), pieces.map((_, i) => `file 'p${String(i).padStart(4, '0')}.mkv'`).join('\n') + '\n');
  step(0.71, 'Joining the shots');
  await ff(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-c', 'copy', 'video.mkv']);

  // 3. Sound effects track
  const sfxPath = (id) => {
    if (String(id).startsWith('c_')) {
      const c = (project.sfx || []).find((x) => x.id === id);
      return c ? asset(c.file) : null;
    }
    const f = path.join(sfxDir, `${id}.wav`);
    return fs.existsSync(f) ? f : null;
  };
  const library = project.library || [];
  const libFile = (item) => path.join(libraryDir || '', 'files', item.file);
  const hits = tl.sfx.map((x) => ({ ...x, file: sfxPath(x.id) })).filter((x) => x.file);
  for (const m of tl.memes || []) {
    const item = library.find((x) => x.id === m.id);
    if (item?.kind === 'video' && item.hasAudio) hits.push({ t: m.start, file: libFile(item), dur: m.end - m.start });
  }
  hits.sort((a, b) => a.t - b.t);
  let haveSfx = false;
  if (hits.length) {
    step(0.73, 'Placing sound effects');
    const ins = [], fc = [];
    hits.forEach((h, k) => {
      ins.push('-i', h.file);
      const ms = Math.round(h.t * 1000);
      fc.push(`[${k}:a]aformat=sample_rates=48000:channel_layouts=stereo,${h.dur ? `atrim=end=${f3(h.dur)},` : ''}volume=${s.sfxVolume},adelay=${ms}:all=1[x${k}]`);
    });
    const mix = hits.length > 1
      ? `${hits.map((_, k) => `[x${k}]`).join('')}amix=inputs=${hits.length}:normalize=0:duration=longest:dropout_transition=0`
      : '[x0]anull';
    fc.push(`${mix},apad=whole_dur=${f3(tl.total)},atrim=end=${f3(tl.total)}[out]`);
    await ff([...ins, '-/filter_complex', writeFc('sfx.txt', fc.join(';\n')), '-map', '[out]', '-c:a', 'pcm_s16le', 'sfx.wav']);
    haveSfx = true;
  }

  // 4. Story cards, meme images, avatar and emojis, resized once
  const vertical = s.aspect !== '16:9';
  const imgBox = vertical ? [even(W * 0.72), even(H * 0.36)] : [even(W * 0.42), even(H * 0.55)];
  const cardBox = [even(W * s.cardWidth), even(H * s.cardHeight)];
  const border = Math.round((s.cardBorder || 0) * (W / 1080));
  const padF = border > 0 ? `,pad=iw+${border * 2}:ih+${border * 2}:${border}:${border}:color=white` : '';
  const prepped = {};
  const prepImage = async (file, [bw, bh], name, pad = '') => {
    if (prepped[name]) return prepped[name];
    await ff(['-i', file, '-frames:v', '1', '-vf', `scale=${bw}:${bh}:force_original_aspect_ratio=decrease${pad},format=rgba`, name]);
    prepped[name] = name;
    return name;
  };
  const cards = [];
  for (const c of tl.cards || []) {
    const m = (project.media || []).find((x) => x.id === c.mediaId);
    if (!m) continue;
    if (m.kind === 'video') cards.push({ ...c, video: asset(m.file) });
    else cards.push({ ...c, png: await prepImage(asset(m.file), cardBox, `card_${m.id}.png`, padF) });
  }
  const shows = [];
  for (const m of tl.images) {
    const img = (project.images || []).find((x) => x.id === m.id);
    if (!img) continue;
    shows.push({ ...m, png: await prepImage(asset(img.file), imgBox, `img_${img.id}.png`) });
  }
  let avatarPng = null;
  if (project.avatar) {
    const side = even((vertical ? W * 0.27 : W * 0.17) * (s.avatarSize || 1));
    avatarPng = await prepImage(asset(project.avatar.file), [side, side], 'avatar.png');
  }
  const emojiShows = [];
  if (emojiDir && s.captions) {
    const size = even((vertical ? W * 0.1 : H * 0.08) * (s.emojiSize || 1)); // small enough to fit between caption and card
    const groups = {};
    tl.phrases.forEach((p, i) => {
      if (!p.emoji) return;
      const next = tl.phrases[i + 1];
      const end = next ? Math.min(p.end, next.start) : p.end;
      if (end - p.start > 0.04) (groups[p.emoji] ||= []).push([p.start, end]);
    });
    for (const [e, ranges] of Object.entries(groups)) {
      const src = path.join(emojiDir, `${emojiKey(e)}.png`);
      if (!fs.existsSync(src)) continue;
      emojiShows.push({ ranges, png: await prepImage(src, [size, size], `emoji_${emojiKey(e)}.png`) });
    }
  }

  // Memes and GIFs from the library
  const memeSide = even(W * (s.memeSize || 0.42));
  const memeShows = [];
  for (const [j, m] of (tl.memes || []).entries()) {
    const item = library.find((x) => x.id === m.id);
    if (!item) continue;
    const file = libFile(item);
    if (!fs.existsSync(file)) continue;
    const show = { ...m, item };
    if (item.kind === 'image') show.png = await prepImage(file, [memeSide, memeSide], `meme_${item.id}.png`);
    else show.file = file;
    let cx = W / 2, cy = H * (s.layout === 'card' ? s.cardY : vertical ? 0.45 : 0.5);
    if (s.memePos === 'low') cy = H * 0.8;
    if (s.memePos === 'side') { cx = W * (j % 2 ? 0.72 : 0.28); cy = H * 0.78; }
    show.cx = Math.round(cx); show.cy = Math.round(cy);
    memeShows.push(show);
  }

  // Red circles and arrows, drawn once
  const markShows = [];
  if ((tl.marks || []).length) {
    const S = even(W * 0.22 * (s.markSize || 1)), T = Math.max(4, Math.round(S * 0.075)), r = S / 2 - T;
    await ff(['-f', 'lavfi', '-i', `color=c=black@0.0:s=${S}x${S},format=rgba`, '-frames:v', '1', '-vf',
      `geq=r='235':g='28':b='28':a='255*min(1,max(0,${T / 2}-abs(hypot(X-${S / 2},Y-${S / 2})-${r})+0.7))'`, 'mark_circle.png']);
    const AW = even(W * 0.2 * (s.markSize || 1)), AH = even(AW * 0.5);
    const arrowA = `255*(lt(X,${AW * 0.56})*lt(abs(Y-${AH / 2}),${AH * 0.14})+gte(X,${AW * 0.5})*lt(abs(Y-${AH / 2}),(${AW}-X)*${(AH * 0.5) / (AW * 0.5)}))`;
    await ff(['-f', 'lavfi', '-i', `color=c=black@0.0:s=${AW}x${AH},format=rgba`, '-frames:v', '1', '-vf', `geq=r='235':g='28':b='28':a='min(255,${arrowA})'`, 'mark_arrow.png']);
    await ff(['-i', 'mark_arrow.png', '-vf', 'hflip', 'mark_arrow_l.png']);
    const rectFor = async (mediaId) => {
      const m = (project.media || []).find((x) => x.id === mediaId);
      let w = m?.width, h = m?.height;
      if (m && (!w || !h)) { try { const info = await probe(asset(m.file)); w = info.width; h = info.height; } catch {} }
      let dw = cardBox[0], dh = cardBox[1];
      if (w && h) { const k = Math.min(cardBox[0] / w, cardBox[1] / h); dw = w * k + border * 2; dh = h * k + border * 2; }
      return { x0: (W - dw) / 2, y0: H * s.cardY - dh / 2, dw, dh };
    };
    for (const mk of tl.marks) {
      const R = await rectFor(mk.mediaId);
      const px = R.x0 + mk.x * R.dw, py = R.y0 + mk.y * R.dh;
      if (mk.type === 'circle') markShows.push({ ...mk, png: 'mark_circle.png', x: Math.round(px - S / 2), y: Math.round(py - S / 2) });
      else if (mk.type === 'arrow-l') markShows.push({ ...mk, png: 'mark_arrow_l.png', x: Math.round(px), y: Math.round(py - AH / 2) });
      else markShows.push({ ...mk, png: 'mark_arrow.png', x: Math.round(px - AW), y: Math.round(py - AH / 2) });
    }
  }

  // 5. Captions (and big pop numbers)
  const haveAss = s.captions || (tl.pops || []).length > 0;
  if (haveAss) fs.writeFileSync(path.join(work, 'captions.ass'), buildAss(tl), 'utf8');

  // 6. Final pass
  step(0.76, 'Putting it all together');
  const ins = ['-i', 'video.mkv', '-i', 'voice.wav'];
  let idx = 2;
  let musicIdx = -1, sfxIdx = -1;
  if (project.music) { ins.push('-stream_loop', '-1', '-i', asset(project.music.file)); musicIdx = idx++; }
  if (haveSfx) { ins.push('-i', 'sfx.wav'); sfxIdx = idx++; }
  const vfc2 = ['[0:v]format=yuv420p[v0]'];
  let vcur = '[v0]';
  const between = (ranges) => ranges.map(([a, b]) => `between(t,${f3(a)},${f3(b - 0.001)})`).join('+');
  const cardY = Math.round(H * s.cardY);
  const fadeD = Math.max(0, Math.min(0.5, s.cardFade || 0));
  cards.forEach((c, j) => {
    // Dissolve: the next card fades in over this one; before a gap, this one fades out.
    const next = cards[j + 1];
    const touching = next && Math.abs(next.start - c.end) < 0.02;
    const fin = fadeD && c.start > 0.01 ? fadeD : 0;
    const end = fadeD ? Math.min(tl.total, c.end + fadeD) : c.end;
    const dur = end - c.start;
    const fout = fadeD && !touching && end > c.end ? end - c.end : 0;
    const fades = `${fin ? `,fade=t=in:st=0:d=${f3(fin)}:alpha=1` : ''}${fout ? `,fade=t=out:st=${f3(dur - fout)}:d=${f3(fout)}:alpha=1` : ''}`;
    let k;
    if (c.png) {
      ins.push('-loop', '1', '-framerate', String(FPS), '-t', f3(dur), '-i', c.png);
      k = idx++;
      vfc2.push(`[${k}:v]format=rgba${fades},setpts=PTS-STARTPTS+${f3(c.start)}/TB[cd${j}]`);
    } else {
      ins.push('-stream_loop', '-1', '-ss', f3(c.srcStart || 0), '-t', f3(dur), '-i', c.video);
      k = idx++;
      vfc2.push(`[${k}:v]setpts=PTS-STARTPTS,fps=${FPS},scale=${cardBox[0]}:${cardBox[1]}:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1${padF},format=rgba${fades},setpts=PTS+${f3(c.start)}/TB[cd${j}]`);
    }
    vfc2.push(`${vcur}[cd${j}]overlay=x=(W-w)/2:y=${cardY}-h/2:eof_action=pass:enable='${between([[c.start, end]])}'[vc${j}]`);
    vcur = `[vc${j}]`;
  });
  shows.forEach((m, j) => {
    const dur = m.end - m.start;
    ins.push('-loop', '1', '-framerate', String(FPS), '-t', f3(dur), '-i', m.png);
    const k = idx++;
    const cy = Math.round(H * (s.layout === 'card' ? s.cardY : vertical ? 0.36 : 0.45));
    vfc2.push(`[${k}:v]format=rgba,fade=t=in:st=0:d=0.08:alpha=1,fade=t=out:st=${f3(Math.max(0, dur - 0.12))}:d=0.12:alpha=1,setpts=PTS-STARTPTS+${f3(m.start)}/TB[im${j}]`);
    vfc2.push(`${vcur}[im${j}]overlay=x=(W-w)/2:y=${cy}-h/2:eof_action=pass:enable='${between([[m.start, m.end]])}'[vi${j}]`);
    vcur = `[vi${j}]`;
  });
  memeShows.forEach((m, j) => {
    const dur = m.end - m.start;
    if (m.png) ins.push('-loop', '1', '-framerate', String(FPS), '-t', f3(dur), '-i', m.png);
    else if (m.item.kind === 'gif') ins.push('-ignore_loop', '0', '-t', f3(dur), '-i', m.file);
    else ins.push(...(m.file.toLowerCase().endsWith('.webm') ? ['-c:v', 'libvpx-vp9'] : []), '-stream_loop', '-1', '-t', f3(dur), '-i', m.file);
    const k = idx++;
    const sc = m.png ? '' : `fps=${FPS},scale=${memeSide}:${memeSide}:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,`;
    vfc2.push(`[${k}:v]setpts=PTS-STARTPTS,${sc}format=rgba,fade=t=in:st=0:d=0.08:alpha=1,fade=t=out:st=${f3(Math.max(0, dur - 0.12))}:d=0.12:alpha=1,setpts=PTS+${f3(m.start)}/TB[mm${j}]`);
    vfc2.push(`${vcur}[mm${j}]overlay=x=${m.cx}-w/2:y=${m.cy}-h/2:eof_action=pass:enable='${between([[m.start, m.end]])}'[vm${j}]`);
    vcur = `[vm${j}]`;
  });
  markShows.forEach((m, j) => {
    const dur = m.end - m.start;
    ins.push('-loop', '1', '-framerate', String(FPS), '-t', f3(dur), '-i', m.png);
    const k = idx++;
    vfc2.push(`[${k}:v]format=rgba,fade=t=in:st=0:d=0.1:alpha=1,setpts=PTS-STARTPTS+${f3(m.start)}/TB[mk${j}]`);
    vfc2.push(`${vcur}[mk${j}]overlay=x=${m.x}:y=${m.y}:eof_action=pass:enable='${between([[m.start, m.end]])}'[vk${j}]`);
    vcur = `[vk${j}]`;
  });
  if (avatarPng) {
    ins.push('-loop', '1', '-framerate', String(FPS), '-t', f3(tl.total + 1), '-i', avatarPng);
    const k = idx++;
    const m = Math.round(W * 0.03);
    const c = s.avatarCorner || 'br';
    const x = c.includes('l') ? `${m}` : `W-w-${m}`;
    const y = c.includes('t') ? `${m}` : `H-h-${m}`;
    vfc2.push(`[${k}:v]format=rgba[av]`, `${vcur}[av]overlay=x=${x}:y=${y}:eof_action=pass[va]`);
    vcur = '[va]';
  }
  if (haveAss) { vfc2.push(`${vcur}ass=captions.ass[vass]`); vcur = '[vass]'; }
  if (emojiShows.length) {
    const lay = captionLayout(s);
    const ey = Math.round((lay.y + lay.H * 0.008) * (H / lay.H));
    emojiShows.forEach((e, j) => {
      ins.push('-loop', '1', '-framerate', String(FPS), '-t', f3(tl.total + 1), '-i', e.png);
      const k = idx++;
      vfc2.push(`[${k}:v]format=rgba[em${j}]`, `${vcur}[em${j}]overlay=x=(W-w)/2:y=${ey}:eof_action=pass:enable='${between(e.ranges)}'[ve${j}]`);
      vcur = `[ve${j}]`;
    });
  }
  vfc2.push(`${vcur}null[vout]`);

  const afc = ['[1:a]aformat=sample_rates=48000:channel_layouts=stereo[vo0]'];
  const mixIn = [];
  if (musicIdx >= 0) {
    if (s.duckMusic) {
      afc.push('[vo0]asplit=2[vo][vsc]');
      afc.push(`[${musicIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=${s.musicVolume}[mu0]`);
      afc.push('[mu0][vsc]sidechaincompress=threshold=0.015:ratio=8:attack=20:release=400[mu]');
    } else {
      afc.push('[vo0]anull[vo]');
      afc.push(`[${musicIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=${s.musicVolume}[mu]`);
    }
    mixIn.push('[vo]', '[mu]');
  } else {
    afc.push('[vo0]anull[vo]');
    mixIn.push('[vo]');
  }
  if (sfxIdx >= 0) { afc.push(`[${sfxIdx}:a]anull[sx]`); mixIn.push('[sx]'); }
  if (gameAudio) { afc.push('[0:a]aformat=sample_rates=48000:channel_layouts=stereo[ga]'); mixIn.push('[ga]'); }
  afc.push(mixIn.length > 1
    ? `${mixIn.join('')}amix=inputs=${mixIn.length}:normalize=0:duration=first:dropout_transition=0,alimiter=limit=0.97:level=0[aout]`
    : `${mixIn[0]}alimiter=limit=0.97:level=0[aout]`);

  const rendersDir = path.join(projectDir, 'renders');
  fs.mkdirSync(rendersDir, { recursive: true });
  const d = new Date(), p2 = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
  const outName = `${namePrefix}_${stamp}${draft ? '_preview' : ''}.mp4`;
  const outPath = path.join(rendersDir, outName);
  const onLine = (line) => {
    const m = /time=(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(line);
    if (m) {
      const t = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
      step(0.76 + 0.24 * Math.min(1, t / tl.total), 'Putting it all together');
    }
  };
  await run('ffmpeg', ['-y', '-hide_banner', '-v', 'error', '-stats', ...ins,
    '-/filter_complex', writeFc('final.txt', [...vfc2, ...afc].join(';\n')),
    '-map', '[vout]', '-map', '[aout]', '-t', f3(tl.total), '-r', String(FPS),
    ...videoCodecArgs(enc, draft ? 'draft' : 'final'),
    '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', outPath], { cwd: work, signal, onLine });

  if (!process.env.CUTROOM_KEEP_WORK) fs.rmSync(work, { recursive: true, force: true });
  step(1, 'Done');
  return { file: `renders/${outName}`, duration: tl.total, draft, stats: tl.stats, at: new Date().toISOString() };
}
