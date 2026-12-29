// Captions as an .ass subtitle file, burned in by FFmpeg's libass.
// Two styles:
//   word   - short chunks, the word being spoken lights up, punch words in their own color
//   phrase - the whole phrase at once, sentence case, anchored at its bottom edge (an emoji can sit under it)
// Input: phrases [{ start, end, text, words: [{ text, start, end, emph }] }] from the pipeline's plan.
// Also draws "pop" numbers (tl.pops: [{ text, start, end }]) big over the story card, like "65%".

const assColor = (hex, alpha = '00') => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '') || [null, 'FFFFFF'];
  const [r, g, b] = [m[1].slice(0, 2), m[1].slice(2, 4), m[1].slice(4, 6)];
  return `&H${alpha}${b}${g}${r}`.toUpperCase();
};
const inline = (hex) => `${assColor(hex).replace(/^&H00/, '&H')}&`;

const ts = (t) => {
  const cs = Math.round(Math.max(0, t) * 100);
  const h = Math.floor(cs / 360000), m = Math.floor((cs % 360000) / 6000), s = Math.floor((cs % 6000) / 100), c = cs % 100;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
};

const safe = (t) => String(t).replace(/[{}\\]/g, '').replace(/\*/g, '');

export function captionLayout(s) {
  const W = s.aspect === '16:9' ? 1920 : 1080;
  const H = s.aspect === '16:9' ? 1080 : 1920;
  const phrase = s.captionMode === 'phrase';
  const base = Math.round((phrase ? (s.aspect === '16:9' ? 84 : 112) : (s.aspect === '16:9' ? 92 : 118)) * (s.captionSize || 1));
  const y = Math.round(H * Math.min(0.95, Math.max(0.05, s.captionPos)));
  const margin = Math.round(W * (phrase ? (s.aspect === '16:9' ? 0.3 : 0.2) : 0.07));
  return { W, H, phrase, base, y, margin };
}

export function buildAss(tl) {
  const s = tl.settings;
  const { W, H, phrase, base, y, margin } = captionLayout(s);
  const k = s.captionOutline ?? 1;
  const outline = Math.max(0, Math.round(base * (phrase ? 0.06 : 0.075) * k));
  const shadow = Math.max(0, Math.round(base * (phrase ? 0.045 : 0.04) * Math.min(1, k + 0.5)));
  const font = String(s.captionFont || 'Arial Black').replace(/[,\r\n]/g, '');
  const align = phrase ? 2 : 5; // 2 = bottom centre (grows upwards), 5 = middle centre
  const x = Math.round(W / 2);
  const popBase = Math.round((s.aspect === '16:9' ? 150 : 200) * (s.popSize || 1));
  const popY = Math.round(H * (s.layout === 'card' ? s.cardY : 0.45));
  const popLines = (tl.pops || []).filter((p) => p.end - p.start > 0.1).map((p, i) =>
    `Dialogue: 1,${ts(p.start)},${ts(p.end)},Pop,,0,0,0,,{\\pos(${x},${popY})\\frz${i % 2 ? 4 : -4}\\fad(0,120)\\fscx30\\fscy30\\t(0,110,\\fscx118\\fscy118)\\t(110,210,\\fscx100\\fscy100)}${safe(p.text)}`);

  const lines = [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, 'WrapStyle: 0',
    'ScaledBorderAndShadow: yes', 'YCbCr Matrix: TV.709', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Cap,${font},${base},${assColor(s.captionColor)},&H000000FF,&H00000000,&H8C000000,-1,0,0,0,100,100,${phrase ? 0 : 1},0,1,${outline},${shadow},${align},${margin},${margin},0,1`,
    `Style: Pop,Impact,${popBase},${assColor(s.popColor || '#FFE11A')},&H000000FF,&H00000000,&H64000000,-1,0,0,0,100,100,2,0,1,${Math.round(popBase * 0.075)},${Math.round(popBase * 0.06)},5,0,0,0,1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  const up = (t) => (s.captionUpper ? t.toUpperCase() : t);

  if (s.captions === false) return [...lines, ...popLines].join('\r\n') + '\r\n';
  if (phrase) {
    tl.phrases.forEach((p, i) => {
      const next = tl.phrases[i + 1];
      const end = next ? Math.min(p.end, next.start) : p.end;
      if (end - p.start < 0.04) return;
      const text = p.words.map((w) => {
        const t = up(safe(w.text));
        return w.emph && s.emphColor && s.phraseEmph ? `{\\c${inline(s.emphColor)}}${t}{\\c${inline(s.captionColor)}}` : t;
      }).join(' ');
      lines.push(`Dialogue: 0,${ts(p.start)},${ts(end)},Cap,,0,0,0,,{\\pos(${x},${y})}${text}`);
    });
    return [...lines, ...popLines].join('\r\n') + '\r\n';
  }

  const main = inline(s.captionColor), hi = inline(s.highlightColor), em = inline(s.emphColor);
  tl.phrases.forEach((p, ci) => {
    const next = tl.phrases[ci + 1];
    const nextStart = next ? Math.max(0, next.start - 0.04) : Infinity;
    const chunkEnd = Math.min(p.words[p.words.length - 1].end + 0.25, nextStart);
    const isEmph = p.words.length === 1 && p.words[0].emph;
    const size = isEmph ? `\\fs${Math.round(base * 1.3)}` : '';
    p.words.forEach((w, wi) => {
      const start = wi === 0 ? Math.max(0, w.start - 0.04) : w.start;
      const end = wi + 1 < p.words.length ? p.words[wi + 1].start : chunkEnd;
      if (end - start < 0.02) return;
      const pop = wi === 0 ? '\\fscx78\\fscy78\\t(0,90,\\fscx100\\fscy100)' : '';
      const text = p.words.map((cw, j) => {
        const t = up(safe(cw.text).replace(/[.,;:"“”]+/g, ''));
        if (j === wi) return `{\\c${cw.emph ? em : hi}}${t}{\\c${main}}`;
        if (cw.emph) return `{\\c${em}}${t}{\\c${main}}`;
        return t;
      }).join(' ');
      lines.push(`Dialogue: 0,${ts(start)},${ts(end)},Cap,,0,0,0,,{\\pos(${x},${y})${size}${pop}}${text}`);
    });
  });
  return [...lines, ...popLines].join('\r\n') + '\r\n';
}
