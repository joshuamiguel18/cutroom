// Word-level helpers any pipeline can use: Whisper output -> word list, silence trimming, script alignment.

export const norm = (s) => String(s).toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9']/g, '').replace(/^'+|'+$/g, '');

export const sentenceEnd = (text) => /[.?!…]["'”’)\]]*$/.test(text);

export function blankFx() {
  return { zoom: 'none', sfx: null, image: null, clip: null, card: null, cardAuto: false, emoji: null, emph: false, insert: null, mark: null, pop: null, meme: null, memeUser: false };
}

// Group timed words ({ text, start, end, emph, seg }) into short on-screen phrases.
//   maxWords: most words per phrase · maxDur: longest phrase in seconds
//   soloEmph: a punch word gets the screen to itself
export function chunkPhrases(words, { maxWords = 3, maxDur = 1.8, soloEmph = true, maxGap = 0.3 } = {}) {
  // 1) Split at natural breaks: sentence ends, commas, pauses, cuts, solo punch words.
  const runs = [];
  let cur = [];
  const flush = () => { if (cur.length) runs.push(cur); cur = []; };
  words.forEach((w, i) => {
    const next = words[i + 1];
    if (soloEmph && w.emph && cur.length) flush();
    if (w.forceBreak && cur.length) flush();
    cur.push(w);
    const breakHere =
      (soloEmph && w.emph) ||
      sentenceEnd(w.text) || /[,;:]$/.test(w.text) ||
      !next || next.start - w.end > maxGap || next.seg !== w.seg ||
      (soloEmph && next.emph) || next.forceBreak;
    if (breakHere) flush();
  });
  flush();
  // 2) Split long runs into even pieces (7 words -> 4 + 3, never 6 + 1).
  const chunks = [];
  for (const run of runs) {
    let n = Math.ceil(run.length / maxWords);
    for (; n < run.length; n++) {
      const size = Math.ceil(run.length / n);
      let ok = true;
      for (let k = 0; k < run.length; k += size) {
        const part = run.slice(k, k + size);
        if (part.length > 1 && part[part.length - 1].end - part[0].start > maxDur) { ok = false; break; }
      }
      if (ok) break;
    }
    const base = Math.floor(run.length / n), extra = run.length % n;
    let k = 0;
    for (let c = 0; c < n; c++) {
      const size = base + (c < extra ? 1 : 0);
      if (size) chunks.push(run.slice(k, k + size));
      k += size;
    }
  }
  return chunks;
}

// Whisper JSON -> [{ i, text, start, end, filler, cut, fx }]
export function wordsFromWhisper(json, { fillers = [], removeFillers = true } = {}) {
  const fillerSet = new Set(fillers.map(norm));
  const out = [];
  for (const seg of json.segments || []) {
    for (const w of seg.words || []) {
      const text = String(w.word || '').trim();
      if (!text) continue;
      let start = Number(w.start), end = Number(w.end);
      if (!Number.isFinite(start)) continue;
      if (!Number.isFinite(end) || end < start + 0.03) end = start + 0.03;
      const prev = out[out.length - 1];
      // "65" + "%" (or a lone "$", "!") belongs to the word next to it
      if (prev && /^[%!?.,]+$/.test(text)) { prev.text += text; prev.end = Math.max(prev.end, end); continue; }
      if (prev && /^[$£€#]$/.test(prev.text)) { prev.text += text; prev.end = Math.max(prev.end, end); continue; }
      if (prev && start < prev.start) start = prev.start;
      out.push({ i: out.length, text, start, end });
    }
  }
  for (const w of out) {
    w.filler = fillerSet.has(norm(w.text));
    w.cut = !!(w.filler && removeFillers);
    w.fx = blankFx();
  }
  return out;
}

// Whisper's word times are often off by a few tenths of a second, which would clip the end of a
// word right before a pause. FFmpeg's silence detector knows exactly where sound starts and stops,
// so: split the voice into stretches of sound, put each word in the stretch it overlaps most,
// and make the first and last word of every stretch reach its real edges.
// Sound that has no words in it (a breath, an untranscribed "um") ends up between words and gets cut.
export function snapToSpeech(words, silences = [], duration = Infinity) {
  if (!silences.length || !words.length) return words;
  const end = Number.isFinite(duration) ? duration : Math.max(words[words.length - 1].end, silences[silences.length - 1].end);
  const regions = [];
  let t = 0;
  for (const s of silences) {
    if (s.start - t > 0.04) regions.push({ a: t, b: s.start });
    t = Math.max(t, s.end);
  }
  if (end - t > 0.04) regions.push({ a: t, b: end });
  if (!regions.length) return words;

  for (const w of words) {
    let best = -1, bestOv = 0;
    regions.forEach((r, i) => {
      const ov = Math.min(w.end, r.b) - Math.max(w.start, r.a);
      if (ov > bestOv) { bestOv = ov; best = i; }
    });
    if (best < 0) {
      let bd = Infinity;
      regions.forEach((r, i) => {
        const d = w.end <= r.a ? r.a - w.end : w.start >= r.b ? w.start - r.b : 0;
        if (d < bd) { bd = d; best = i; }
      });
    }
    w.region = best;
  }
  for (let i = 1; i < words.length; i++) if (words[i].region < words[i - 1].region) words[i].region = words[i - 1].region;

  // Fit each stretch's words onto the real sound, keeping their relative timing.
  let i = 0;
  while (i < words.length) {
    let j = i;
    while (j + 1 < words.length && words[j + 1].region === words[i].region) j++;
    const group = words.slice(i, j + 1);
    const r = regions[words[i].region];
    const s0 = Math.min(...group.map((w) => w.start));
    const e0 = Math.max(...group.map((w) => w.end));
    if (e0 - s0 >= 0.05) {
      const k = (r.b - r.a) / (e0 - s0);
      for (const w of group) { w.start = r.a + (w.start - s0) * k; w.end = r.a + (w.end - s0) * k; }
    } else {
      // no usable timing: share the stretch out by word length
      const total = group.reduce((n, w) => n + Math.max(1, w.text.length), 0);
      let t = r.a;
      for (const w of group) { const d = (r.b - r.a) * Math.max(1, w.text.length) / total; w.start = t; w.end = t + d; t += d; }
    }
    group[0].start = r.a;
    group[group.length - 1].end = r.b;
    for (let g = 0; g < group.length; g++) {
      const w = group[g];
      if (g > 0 && w.start < group[g - 1].start + 0.03) w.start = Math.min(group[g - 1].start + 0.03, r.b - 0.03);
      if (w.end < w.start + 0.03) w.end = Math.min(r.b, w.start + 0.03);
      delete w.region;
    }
    i = j + 1;
  }
  return words;
}

// Line a written script up with what Whisper heard, so captions use the script's spelling
// and *starred* or ALL-CAPS words count as emphasis (w.scriptEmph).
export function alignScript(words, script) {
  if (!script || !script.trim()) return words;
  const toks = [];
  let inStar = false;
  for (const raw of script.split(/\s+/).filter(Boolean)) {
    const core = raw.replace(/^[^\w*]+/, '');
    const starts = core.startsWith('*');
    const ends = raw.replace(/[^\w*]+$/, '').endsWith('*');
    const clean = raw.replace(/\*/g, '');
    const n = norm(clean);
    const letters = clean.replace(/[^A-Za-z]/g, '');
    const caps = letters.length >= 3 && letters === letters.toUpperCase();
    const emph = inStar || starts || caps;
    if (starts && !(ends && core.length > 1)) inStar = true;
    if (ends) inStar = false;
    if (n) toks.push({ text: clean, n, emph });
  }
  const a = words.map((w) => norm(w.text));
  const b = toks.map((t) => t.n);
  let i = 0, j = 0;
  const apply = (wi, tj) => {
    words[wi].text = toks[tj].text;
    words[wi].scriptEmph = toks[tj].emph;
  };
  while (i < a.length && j < b.length) {
    if (!a[i] || words[i].filler) { i++; continue; }
    if (a[i] === b[j]) { apply(i, j); i++; j++; continue; }
    let found = null;
    for (let d = 1; d <= 12 && !found; d++) {
      for (let k = 0; k <= d; k++) {
        const ii = i + k, jj = j + (d - k);
        if (ii >= a.length || jj >= b.length) continue;
        const confirm = ii + 1 >= a.length || jj + 1 >= b.length || a[ii + 1] === b[jj + 1];
        if (a[ii] === b[jj] && confirm) { found = [ii, jj]; break; }
      }
    }
    if (found) {
      // Same number of words on both sides: they were misheard, so use the script's spelling.
      if (found[0] - i === found[1] - j) for (let k = 0; i + k < found[0]; k++) if (!words[i + k].filler) apply(i + k, j + k);
      [i, j] = found;
      continue;
    }
    apply(i, j); // misheard word: trust the script
    i++; j++;
  }
  return words;
}
