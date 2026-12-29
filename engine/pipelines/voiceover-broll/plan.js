// "Voiceover + b-roll" edit plan: the voice drives the timeline, footage plays behind it.
// Two layouts, chosen by the template's "layout" setting:
//   "full" - footage fills the screen and changes shot every few seconds (gameplay commentary)
//   "card" - footage is one continuous background, and story pictures/clips appear as a card
//            in the middle, changing with the narration (story-over-gameplay rants)
// Times are in seconds. "Voice time" = position in the original voiceover file.
// "Output time" = position in the finished video, after pauses and cut words are removed,
// the voice is sped up (voiceSpeed) and story clips with their own sound are inserted.
import { norm, sentenceEnd, blankFx, chunkPhrases } from '../../core/words.js';

export const FPS = 30;

// Fallbacks for any setting a template leaves out.
export const PIPELINE_DEFAULTS = {
  layout: 'full', aspect: '9:16', fit: 'crop',
  pauseGap: 0.4, pad: 0.08, removeFillers: true,
  shotMin: 2.5, shotMax: 6,
  cardMin: 1.2, cardMax: 3.5, cardWidth: 0.66, cardHeight: 0.4, cardY: 0.58, cardBorder: 0,
  autoZoom: true, autoSfx: true, zoomGap: 2.2, sfxGap: 5, zoomPunch: 1.25, zoomShake: 1.45, sfxOnCard: null,
  captions: true, captionMode: 'word', captionWords: 3, captionSize: 1, captionPos: 0.68,
  captionFont: 'Arial Black', captionUpper: true, captionColor: '#FFFFFF', highlightColor: '#FFE11A',
  emphColor: '#FF3B30', captionOutline: 1,
  emoji: false, emojiSize: 1,
  gameVolume: 0, musicVolume: 0.15, sfxVolume: 0.8, duckMusic: true,
  avatarCorner: 'br', avatarSize: 1, model: 'base.en',
  voiceSpeed: 1, voicePitch: 'keep',
  cardFade: 0, insertMax: 8, insertVolume: 1,
  autoMemes: false, memeSize: 0.42, memePos: 'card', memeDur: 1.3, memeGap: 4, memeSfx: null,
  popNumbers: false, popColor: '#FFE11A', popSize: 1,
  markSize: 1, markDur: 1.8,
  autoPictures: false,
};

export const voiceSpeed = (s) => Math.min(2.5, Math.max(0.5, Number(s.voiceSpeed) || 1));

export function outputSize(s, draft = false) {
  const [w, h] = s.aspect === '16:9' ? [1920, 1080] : [1080, 1920];
  return draft ? { W: w / 2, H: h / 2 } : { W: w, H: h };
}

// Which stretches of the voiceover are kept, and where each kept word lands in the output.
// opts.insertLen(word) -> seconds of story clip (with its own sound) to play right after that word.
export function buildSegments(words, s, voiceDur = Infinity, opts = {}) {
  const sp = voiceSpeed(s);
  const segs = [];
  let cur = null;
  let cutUntil = null; // end of the last cut word, so the next stretch doesn't start inside it
  for (const w of words) {
    if (w.cut) {
      if (cur) { cur.b = Math.min(cur.b, Math.max(cur.lastEnd + 0.02, w.start)); cur.closed = true; }
      cutUntil = Math.max(cutUntil ?? 0, w.end);
      continue;
    }
    let a = Math.max(0, w.start - s.pad);
    const b = Math.min(voiceDur, w.end + s.pad);
    if (cur && !cur.closed && w.start - cur.lastEnd <= s.pauseGap) {
      cur.b = Math.max(cur.b, b);
      cur.lastEnd = w.end;
      cur.words.push(w);
    } else {
      if (cutUntil != null) a = Math.max(a, Math.min(cutUntil, w.start));
      if (cur) { segs.push(cur); a = Math.max(a, cur.b); }
      cur = { a, b: Math.max(b, a + 0.05), lastEnd: w.end, closed: false, words: [w] };
    }
    cutUntil = null;
    const ins = opts.insertLen?.(w) || 0;
    if (ins > 0) { cur.closed = true; cur.insert = { mediaId: w.fx.insert, d: ins, wordI: w.i }; }
  }
  if (cur) segs.push(cur);

  let t = 0;
  const kept = [];
  const inserts = [];
  segs.forEach((seg, si) => {
    seg.outStart = t;
    for (const w of seg.words) {
      const ws = Math.min(Math.max(w.start, seg.a), seg.b);
      const we = Math.min(Math.max(w.end, ws + 0.02), seg.b);
      kept.push({ w, seg: si, outStart: t + (ws - seg.a) / sp, outEnd: t + (we - seg.a) / sp });
    }
    t += (seg.b - seg.a) / sp;
    seg.outEnd = t;
    if (seg.insert) { inserts.push({ ...seg.insert, start: t, end: t + seg.insert.d }); t += seg.insert.d; }
  });
  return { segs: segs.map(({ a, b, outStart, outEnd }) => ({ a, b, outStart, outEnd })), kept, inserts, total: t, speed: sp };
}

// Fill in zooms, sounds and caption colors from the template's autoEffects rules.
// Keeps the user's own image, clip, card and emoji choices.
export function autoPick(words, s, template, voiceDur, library = []) {
  const rules = template.autoEffects || {};
  const punch = new Set((rules.punchWords || []).map(norm));
  const strongFx = rules.strong || { zoom: 'shake', sfx: 'boom' };
  const mediumFx = rules.medium || { zoomCycle: ['punch'], sfx: null, sfxEvery: 3 };
  const cycle = mediumFx.zoomCycle?.length ? mediumFx.zoomCycle : ['punch'];
  for (const w of words) {
    const keep = w.fx || {};
    w.fx = {
      ...blankFx(), image: keep.image ?? null, clip: keep.clip ?? null, card: keep.card ?? null, cardAuto: !!(keep.card && keep.cardAuto), emoji: keep.emoji ?? null,
      insert: keep.insert ?? null, mark: keep.mark ?? null, pop: keep.pop ?? null,
      meme: keep.memeUser ? keep.meme ?? null : null, memeUser: !!keep.memeUser,
    };
  }
  const { kept } = buildSegments(words, s, voiceDur);
  let lastZoom = -99, lastSfx = -99, zooms = 0, mediumZooms = 0;
  for (const k of kept) {
    const w = k.w;
    const strong = !!w.scriptEmph || /!/.test(w.text);
    const medium = punch.has(norm(w.text));
    if (!strong && !medium) continue;
    w.fx.emph = true;
    if (!s.autoZoom || k.outStart - lastZoom < s.zoomGap) continue;
    w.fx.zoom = strong ? (strongFx.zoom || 'shake') : cycle[mediumZooms++ % cycle.length];
    lastZoom = k.outStart;
    zooms++;
    if (!s.autoSfx || k.outStart - lastSfx < s.sfxGap) continue;
    const sfx = strong ? strongFx.sfx : (zooms % (mediumFx.sfxEvery || 3) === 1 ? mediumFx.sfx : null);
    if (sfx) { w.fx.sfx = sfx; lastSfx = k.outStart; }
  }
  pickMemes(words, s, library, voiceDur);
  return words;
}

// Auto memes: a library item whose tags match the words being said pops up on that word.
// Tags can be single words ("bruh") or phrases ("no way"). Memes you picked by hand stay.
export function pickMemes(words, s, library = [], voiceDur = Infinity) {
  for (const w of words) if (w.fx && !w.fx.memeUser) w.fx.meme = null;
  if (!s.autoMemes || !library.length) return words;
  const { kept } = buildSegments(words, s, voiceDur);
  const items = library.map((m) => ({ id: m.id, tags: (m.tags || []).map((t) => String(t).toLowerCase().split(/\s+/).map(norm).filter(Boolean)).filter((t) => t.length) }));
  const same = (word, tag) => word === tag || (tag.length > 3 && [tag + 's', tag + 'es', tag + 'ed', tag + 'ing', tag + 'd'].includes(word));
  const used = new Map();
  let last = -99;
  kept.forEach((k, j) => {
    if (k.w.fx?.meme) { if (k.w.fx.meme !== 'none') last = k.outStart; return; }
    if (k.outStart - last < s.memeGap) return;
    const hits = items.filter((m) => m.tags.some((tag) => tag.every((tw, q) => kept[j + q] && same(norm(kept[j + q].w.text), tw))));
    if (!hits.length) return;
    hits.sort((a, b) => (used.get(a.id) || 0) - (used.get(b.id) || 0));
    k.w.fx.meme = hits[0].id;
    used.set(hits[0].id, (used.get(hits[0].id) || 0) + 1);
    last = k.outStart;
  });
  return words;
}

// Numbers worth showing big ("65%", "$100", "24") - the text without trailing punctuation.
export const popText = (t) => String(t).replace(/^[^\w$#£€]+|[^\w%]+$/g, '');

// Pick an emoji for a phrase: first keyword rule that matches, otherwise the template's cycle.
function autoEmoji(phraseText, index, template) {
  const rules = template.emoji?.rules || [];
  const words = phraseText.split(/\s+/).map(norm);
  for (const r of rules) {
    const keys = (r.words || []).map(norm);
    if (words.some((w) => keys.includes(w))) return r.emoji;
  }
  const cycle = template.emoji?.cycle || ['😐', '🙏', '😭', '🤔'];
  return cycle[index % cycle.length];
}

// The full edit: kept audio, background shots, story cards, zooms, sounds, images, captions.
export function buildTimeline(project, s, template = {}) {
  const words = project.words || [];
  const voiceDur = project.voice?.duration || Infinity;
  const media = project.media || [];
  const insertLen = (w) => {
    const id = w.fx?.insert;
    const m = id && media.find((x) => x.id === id && x.kind === 'video');
    return m ? Math.max(0.5, Math.min(m.duration || 0, s.insertMax || 8)) : 0;
  };
  const { segs, kept, inserts, total, speed } = buildSegments(words, s, voiceDur, { insertLen });
  const clips = (project.clips || []).filter((c) => c.duration > 0.3);
  const card = s.layout === 'card';

  // Phrases: what's on screen at once. Used by captions, cards and emojis.
  const timed = kept.map((k) => ({
    i: k.w.i, text: k.w.text, start: k.outStart, end: k.outEnd, emph: !!k.w.fx?.emph, seg: k.seg,
    forceBreak: card && !!k.w.fx?.card, fx: k.w.fx || {},
  }));
  const wordMode = s.captionMode !== 'phrase';
  const chunks = chunkPhrases(timed, {
    maxWords: s.captionWords, soloEmph: wordMode, maxDur: wordMode ? 1.8 : 2.6, maxGap: wordMode ? 0.3 : 0.45,
  });
  const phrases = chunks.map((ch, ci) => {
    const next = chunks[ci + 1];
    const text = ch.map((w) => w.text).join(' ');
    const picked = ch.map((w) => w.fx.emoji).find((e) => e);
    let emoji = null;
    if (picked && picked !== 'none') emoji = picked;
    else if (!picked && s.emoji) emoji = autoEmoji(text, ci, template);
    return {
      start: ch[0].start,
      end: Math.min(ch[ch.length - 1].end + 0.3, next ? next[0].start : total,
        ...inserts.filter((x) => x.start >= ch[ch.length - 1].end - 0.01).map((x) => x.start)),
      text, emoji, words: ch.map(({ i, text: t, start, end, emph }) => ({ i, text: t, start, end, emph })),
    };
  });

  // Background / footage shots.
  const shots = [];
  if (clips.length && total > 0 && card) {
    // One continuous take: each clip plays through, then the next one.
    let t = 0, k = 0;
    while (t < total - 0.001) {
      const c = clips[k % clips.length];
      const d = Math.min(c.duration, total - t);
      shots.push({ clipId: c.id, outStart: t, outEnd: t + d, srcStart: 0, forced: false });
      t += d; k++;
    }
  } else if (clips.length && total > 0) {
    const cuts = [{ t: 0, clip: kept[0]?.w.fx?.clip || null }];
    let last = 0;
    for (let i = 1; i < kept.length; i++) {
      const k = kept[i], prev = kept[i - 1];
      const t = k.outStart;
      const forced = k.w.fx?.clip;
      if (forced) {
        if (t - last < 0.5) cuts[cuts.length - 1].clip = forced;
        else cuts.push({ t, clip: forced });
        last = cuts[cuts.length - 1].t;
        continue;
      }
      const natural = sentenceEnd(prev.w.text) || prev.seg !== k.seg;
      if ((natural && t - last >= s.shotMin) || t - last >= s.shotMax) { cuts.push({ t, clip: null }); last = t; }
    }
    const cursor = {};
    let autoIdx = 0, prevId = null;
    cuts.forEach((c, i) => {
      const end = i + 1 < cuts.length ? cuts[i + 1].t : total;
      if (end - c.t <= 0.001) return;
      let clip = c.clip && clips.find((x) => x.id === c.clip);
      if (!clip) {
        clip = clips[autoIdx % clips.length];
        if (clips.length > 1 && clip.id === prevId) { autoIdx++; clip = clips[autoIdx % clips.length]; }
        autoIdx++;
      }
      prevId = clip.id;
      const src = cursor[clip.id] ?? 0;
      cursor[clip.id] = (src + (end - c.t)) % clip.duration;
      shots.push({ clipId: clip.id, outStart: c.t, outEnd: end, srcStart: src, forced: !!c.clip });
    });
  }

  // Story cards (card layout): spread the media over the phrases, in order.
  let cards = [];
  if (card && media.length && phrases.length) {
    const target = Math.min(s.cardMax, Math.max(s.cardMin, total / media.length));
    const cursor = {};
    let idx = 0;
    let cur = null;
    const open = (t, mediaId, forced) => { cur = { mediaId, start: t, forced }; };
    const close = (t) => {
      if (cur && cur.mediaId && t - cur.start > 0.05) {
        const m = media.find((x) => x.id === cur.mediaId);
        if (m) {
          const src = m.duration ? (cursor[m.id] ?? 0) : 0;
          if (m.duration) cursor[m.id] = (src + (t - cur.start)) % m.duration;
          cards.push({ mediaId: m.id, start: cur.start, end: t, srcStart: src, forced: cur.forced });
        }
      }
      cur = null;
    };
    // Automatic pictures were made for one exact moment, so they only show there: no rotating through them.
    const pinned = media.some((m) => m.auto);
    const nextAuto = () => media[idx++ % media.length].id;
    phrases.forEach((p, j) => {
      const forced = p.words.map((w) => timed.find((x) => x.i === w.i)?.fx.card).find((c) => c);
      if (j === 0) {
        if (forced === 'none') open(0, null, true);
        else if (forced) { open(0, forced, true); idx = media.findIndex((m) => m.id === forced) + 1; }
        else open(0, nextAuto(), false);
        return;
      }
      const t = p.start;
      if (forced) {
        close(t);
        if (forced === 'none') open(t, null, true);
        else { open(t, forced, true); const fi = media.findIndex((m) => m.id === forced); if (fi >= 0) idx = fi + 1; }
        return;
      }
      if (pinned && cur?.mediaId) return;
      if (!cur || !cur.mediaId || t - cur.start >= target) { close(t); open(t, nextAuto(), false); }
    });
    close(total);
  }
  // Story clips played with their own sound: they take over the card while the narration waits.
  if (inserts.length) {
    const split = [];
    for (const c of cards) {
      let pieces = [c];
      for (const ins of inserts) {
        pieces = pieces.flatMap((p) => {
          if (p.end <= ins.start || p.start >= ins.end) return [p];
          const out = [];
          if (p.start < ins.start) out.push({ ...p, end: ins.start });
          if (p.end > ins.end) out.push({ ...p, start: ins.end, srcStart: p.srcStart + (ins.end - p.start) });
          return out;
        });
      }
      split.push(...pieces.filter((p) => p.end - p.start > 0.05));
    }
    for (const ins of inserts) split.push({ mediaId: ins.mediaId, start: ins.start, end: ins.end, srcStart: 0, forced: true, insert: true });
    cards = split.sort((a, b) => a.start - b.start);
  }

  // Zooms, sounds, images, memes, pop numbers, callouts.
  const zooms = [], sfx = [], images = [], memes = [], pops = [], marks = [];
  const libIds = new Set((project.library || []).map((m) => m.id));
  for (const k of kept) {
    const fx = k.w.fx || {};
    if (fx.zoom && fx.zoom !== 'none') {
      zooms.push({ type: fx.zoom, start: k.outStart, end: Math.min(total, Math.max(k.outEnd + 0.3, k.outStart + 0.7)) });
    }
    if (fx.sfx) sfx.push({ id: fx.sfx, t: Math.max(0, k.outStart - (fx.sfx === 'whoosh' ? 0.15 : 0.03)) });
    if (fx.image) images.push({ id: fx.image, start: k.outStart, end: Math.min(total, k.outStart + 1.4) });
    if (fx.meme && fx.meme !== 'none' && (!project.library || libIds.has(fx.meme))) {
      memes.push({ id: fx.meme, start: k.outStart, end: Math.min(total, k.outStart + (s.memeDur || 1.3)) });
      if (s.memeSfx) sfx.push({ id: s.memeSfx, t: Math.max(0, k.outStart - 0.03) });
    }
    const pt = popText(k.w.text);
    if (fx.pop === true || (fx.pop !== false && s.popNumbers && /\d/.test(pt))) {
      pops.push({ i: k.w.i, text: pt || k.w.text, start: k.outStart, end: Math.min(total, k.outStart + 1.1) });
    }
    if (fx.mark?.type) {
      const c = cards.find((x) => k.outStart >= x.start - 0.01 && k.outStart < x.end);
      marks.push({ type: fx.mark.type, x: fx.mark.x ?? 0.5, y: fx.mark.y ?? 0.5, mediaId: c?.mediaId || null, start: k.outStart, end: Math.min(total, c ? c.end : total, k.outStart + (s.markDur || 1.8)) });
    }
  }
  for (const list of [memes, pops]) for (let i = 0; i + 1 < list.length; i++) list[i].end = Math.min(list[i].end, list[i + 1].start);
  if (s.sfxOnCard) for (const c of cards.slice(1)) if (!c.forced || c.mediaId) sfx.push({ id: s.sfxOnCard, t: Math.max(0, c.start - 0.12) });
  sfx.sort((a, b) => a.t - b.t);
  for (let i = 0; i + 1 < zooms.length; i++) zooms[i].end = Math.min(zooms[i].end, zooms[i + 1].start);
  for (let i = 0; i + 1 < images.length; i++) images[i].end = Math.min(images[i].end, images[i + 1].start);

  return {
    settings: s, segs, total, speed, inserts, shots, cards, phrases, memes, pops, marks: marks.filter((m) => m.end - m.start > 0.1),
    zooms: zooms.filter((z) => z.end - z.start > 0.05),
    sfx, images: images.filter((m) => m.end - m.start > 0.1),
    emojis: [...new Set(phrases.map((p) => p.emoji).filter(Boolean))],
    stats: {
      voice: Number.isFinite(voiceDur) ? voiceDur : 0,
      total,
      cutPauses: Math.max(0, segs.length - 1),
      cutWords: words.filter((w) => w.cut).length,
      shots: shots.length,
      cards: cards.length,
      zooms: zooms.length,
      sounds: sfx.length,
      images: images.length,
      memes: memes.length,
      inserts: inserts.length,
      phrases: phrases.length,
    },
  };
}
