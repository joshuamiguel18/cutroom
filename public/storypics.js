// Draws the automatic story pictures. Each scene is a function that returns SVG for a 1000 x 970
// picture; pictureBlob() turns it into a PNG. Which scene is used when is decided by
// engine/pipelines/voiceover-broll/pictures.js. Everything is original flat art, no images are loaded.
const W = 1000, H = 970;
const FONT = '"Segoe UI", "Segoe UI Emoji", Arial, sans-serif';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const n = (v) => +Number(v).toFixed(1);

// ------------------------------------------------------------------ text
let ruler;
const widthOf = (t, size, weight) => { ruler ||= document.createElement('canvas').getContext('2d'); ruler.font = `${weight} ${size}px ${FONT}`; return ruler.measureText(t).width; };
function wrap(t, size, weight, max) {
  const lines = [''];
  for (const w of String(t).split(/\s+/)) {
    const last = lines[lines.length - 1];
    const next = last ? `${last} ${w}` : w;
    if (last && widthOf(next, size, weight) > max) lines.push(w); else lines[lines.length - 1] = next;
  }
  return lines;
}
// Fit text into a width and number of lines, shrinking it if needed.
function fit(t, { size = 80, weight = 900, max = 860, lines = 2 } = {}) {
  for (let s = size; ; s -= 4) {
    const l = wrap(t, s, weight, max);
    if (s <= 24 || (l.length <= lines && l.every((x) => widthOf(x, s, weight) <= max))) return { lines: l, size: s, w: Math.max(...l.map((x) => widthOf(x, s, weight))), h: l.length * s * 1.16 };
  }
}
// Text centered on (x, y).
function text(t, x, y, opts = {}) {
  const f = fit(t, opts);
  const { weight = 900, fill = '#fff', anchor = 'middle', extra = '' } = opts;
  const top = y - f.h / 2 + f.size * 0.92;
  return `<text font-family='${FONT}' font-weight="${weight}" font-size="${f.size}" fill="${fill}" text-anchor="${anchor}" ${extra}>${f.lines.map((l, i) => `<tspan x="${n(x)}" y="${n(top + i * f.size * 1.16)}">${esc(l)}</tspan>`).join('')}</text>`;
}
const outlined = (t, x, y, o = {}) => text(t, x, y, { ...o, extra: `stroke="${o.stroke || '#10131c'}" stroke-width="${o.sw || 18}" stroke-linejoin="round" paint-order="stroke"` });

// ------------------------------------------------------------------ building blocks
const rect = (x, y, w, h, r, fill, extra = '') => `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${r}" fill="${fill}" ${extra}/>`;
const circle = (x, y, r, fill, extra = '') => `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${fill}" ${extra}/>`;
const path = (d, fill = 'none', extra = '') => `<path d="${d}" fill="${fill}" ${extra}/>`;
const at = (x, y, s, inner, rot = 0) => `<g transform="translate(${n(x)} ${n(y)})${rot ? ` rotate(${rot})` : ''} scale(${s})">${inner}</g>`;
const panel = (x, y, w, h, fill = '#23262f') => rect(x, y + 12, w, h, 36, '#0004') + rect(x, y, w, h, 36, fill);
const button = (t, x, y, w, fill, o = {}) => rect(x - w / 2, y - 48, w, 96, 22, fill) + text(t, x, y, { size: 46, max: w - 36, lines: 1, ...o });
const GREEN = '#26b45f', RED = '#e8453c', GRAY = '#4a4f5c';

const MOUTH = {
  smile: 'M82 78 Q100 96 118 78', sad: 'M82 90 Q100 72 118 90', evil: 'M80 78 Q104 98 122 72', angry: 'M84 88 Q100 76 116 88', think: 'M86 84 L114 80', flat: 'M84 84 H116',
};
// A blocky character, feet at (0, 0), about 330 units tall.
function guy({ shirt = '#2f9bff', hair = '#5a3a20', style = 'short', face = 'smile', pose = 'down', hat = '', skin = '#f3c69b', pants = '#2d3a55', glasses = false } = {}) {
  const arm = (side, deg) => {
    const px = side < 0 ? 34 : 166;
    return `<g transform="rotate(${deg} ${px} 126)"><rect x="${px - 20}" y="112" width="40" height="104" rx="6" fill="${skin}"/><rect x="${px - 20}" y="110" width="40" height="44" rx="6" fill="${shirt}"/></g>`;
  };
  const arms = { down: [0, 0], up: [165, -165], point: [0, -92], shrug: [62, -62], wave: [0, -155], phone: [0, -128], hold: [-60, 60], think: [0, -140] }[pose] || [0, 0];
  const eye = face === 'laugh'
    ? path('M78 62 Q86 50 94 62 M106 62 Q114 50 122 62', 'none', 'stroke="#222" stroke-width="5" stroke-linecap="round"')
    : face === 'dead' ? path('M79 53 l13 13 M92 53 l-13 13 M108 53 l13 13 M121 53 l-13 13', 'none', 'stroke="#222" stroke-width="5" stroke-linecap="round"')
      : circle(86, 60, face === 'shock' ? 8 : 6, '#222') + circle(114, 60, face === 'shock' ? 8 : 6, '#222');
  const brow = { evil: 'M76 44l18 9M124 44l-18 9', angry: 'M76 44l18 9M124 44l-18 9', sad: 'M76 52l17-7M124 52l-17-7', think: 'M76 46h17M107 42l17-4', shock: 'M77 42l16-3M123 42l-16-3' }[face];
  const mouth = face === 'shock' ? path('M91 84 a9 10 0 1 0 18 0 a9 10 0 1 0 -18 0', '#7a2f2f', 'stroke="#222" stroke-width="4"')
    : face === 'laugh' ? path('M80 74 H120 Q118 98 100 98 Q82 98 80 74Z', '#7a2f2f', 'stroke="#222" stroke-width="4" stroke-linejoin="round"')
      : path(MOUTH[face] || MOUTH.flat, 'none', 'stroke="#222" stroke-width="5" stroke-linecap="round"');
  const long = style === 'long';
  return `<g transform="translate(-100 -318)">${long ? rect(52, 26, 96, 100, 22, hair) : ''}${arm(-1, arms[0])}
${rect(54, 218, 44, 100, 6, pants)}${rect(102, 218, 44, 100, 6, pants)}${rect(54, 110, 92, 112, 6, shirt)}
${rect(62, 24, 76, 82, 14, skin)}${path('M56 48V28q0-18 20-18h48q20 0 20 18v20l-12-14H68z', hair)}${long ? rect(54, 34, 12, 80, 6, hair) + rect(134, 34, 12, 80, 6, hair) : ''}
${eye}${brow ? path(brow, 'none', 'stroke="#222" stroke-width="5" stroke-linecap="round"') : ''}${face === 'sad' ? rect(78, 68, 8, 26, 4, '#6cc7ff') : ''}${mouth}
${glasses ? rect(74, 50, 24, 20, 5, 'none', 'stroke="#222" stroke-width="5"') + rect(102, 50, 24, 20, 5, 'none', 'stroke="#222" stroke-width="5"') : ''}${arm(1, arms[1])}${hat}</g>`;
}
const crown = (x, y, s) => at(x, y, s, path('M-80 60L-92 -30l48 38L0 -58l44 66 48-38-12 90z', '#ffc928', 'stroke="#d18a00" stroke-width="8" stroke-linejoin="round"') + circle(0, 28, 13, RED) + circle(-46, 36, 9, '#2fd07a') + circle(46, 36, 9, '#2fd07a'));
const sword = (x, y, s) => at(x, y, s, `<g transform="rotate(40)">${path('M-14 40V-110L0-134 14-110V40z', '#dfe8f5', 'stroke="#8fa2bd" stroke-width="6" stroke-linejoin="round"')}${rect(-46, 38, 92, 18, 8, '#d18a00')}${rect(-11, 54, 22, 50, 8, '#6b4226')}${circle(0, 110, 14, '#ffc928')}</g>`);
const pet = (x, y, s) => at(x, y, s, rect(-70, -60, 140, 110, 30, '#ffb347') + path('M-66 -36L-60 -96 -18 -60z M66 -36L60 -96 18 -60z', '#ffb347') + circle(-28, -14, 11, '#222') + circle(28, -14, 11, '#222') + path('M-14 14Q0 28 14 14', 'none', 'stroke="#222" stroke-width="7" stroke-linecap="round"') + circle(0, 6, 8, '#e8737a') + rect(-50, 44, 30, 34, 10, '#f39a2b') + rect(20, 44, 30, 34, 10, '#f39a2b'));
const coin = (x, y, r) => circle(x, y, r, '#ffc928', `stroke="#d18a00" stroke-width="${n(r * 0.16)}"`) + rect(x - r * 0.22, y - r * 0.48, r * 0.44, r * 0.96, r * 0.12, '#d18a00');
const rays = (color, x = 500, y = 480) => Array.from({ length: 12 }, (_, i) => `<path transform="rotate(${i * 30} ${x} ${y})" d="M${x} ${y}L${x - 90} ${y - 900}H${x + 90}Z" fill="${color}"/>`).join('');
const bubble = (t, { x = 500, y = 200, max = 700, size = 56, lines = 4, fill = '#fff', color = '#20242e', tail = 0, pad = 40 } = {}) => {
  const f = fit(t, { size, weight: 700, max, lines });
  const w = Math.max(160, f.w + pad * 2), h = f.h + pad * 1.4;
  return rect(x - w / 2, y - h / 2, w, h, 34, fill) + (tail ? path(`M${x + tail} ${y + h / 2 - 4}l-30 0 l${tail > 0 ? 40 : -10} 52z`, fill) : '') + text(t, x, y, { size: f.size, weight: 700, max, lines, fill: color });
};

// ------------------------------------------------------------------ scenes: [top color, bottom color, drawing]
// c.me / c.them: the two characters' looks. p: what the script says (names, numbers, quotes).
const SCENES = {
  friends: (p, c) => ['#5ab0ff', '#2358c9', text(p.label || 'BEST FRIENDS', 500, 170, { size: 92, lines: 1 }) + at(320, 850, 1.75, guy({ ...c.me, pose: 'wave' })) + at(690, 850, 1.75, guy(c.them))],
  group: (p, c) => ['#34a0c9', '#17457a', [['#ffb02e', 'short', '#222', 190, 1.3], ['#a06eff', 'long', '#7a3b12', 400, 1.45], ['#46d678', 'short', '#caa24a', 610, 1.45], ['#ff78c8', 'long', '#2a1a16', 815, 1.3]].map(([shirt, style, hair, x, s], i) => at(x, 860, s, guy({ shirt, style, hair, face: ['smile', 'laugh', 'smile', 'laugh'][i] }))).join('') + bubble('...', { x: 300, y: 250, size: 80 }) + bubble('?!', { x: 700, y: 210, size: 80 })],
  scam: (p, c) => ['#ff7a3d', '#8f1d2c', rays('#ffffff14') + outlined('SCAMMED!', 500, 150, { size: 130, lines: 1, fill: '#ffe11a' }) + at(330, 880, 1.8, guy({ ...c.them, face: 'evil', pose: 'hold' })) + crown(330, 590, 0.95) + at(735, 880, 1.6, guy({ ...c.me, face: 'shock', pose: 'up' }))],
  trade: (p, c) => ['#3a4a78', '#171d33', panel(70, 110, 860, 750) + text('TRADE', 500, 190, { size: 76 }) + rect(110, 260, 375, 390, 28, '#343945') + rect(515, 260, 375, 390, 28, '#343945') + text('You give', 297, 320, { size: 40, weight: 600, fill: '#b9c0cd' }) + text('You get', 702, 320, { size: 40, weight: 600, fill: '#b9c0cd' }) + crown(297, 480, 1.35) + text('?', 702, 485, { size: 190, fill: '#ff7a70' }) + button('ACCEPT', 500, 755, 780, GREEN)],
  blocked: (p, c) => ['#b3262b', '#4c0c12', panel(130, 90, 740, 790) + at(500, 560, 1.35, guy({ ...c.them, face: 'evil' })) + button('Add friend', 500, 650, 640, GRAY, { fill: '#9aa1b0' }) + button('YOU ARE BLOCKED', 500, 778, 640, RED)],
  banned: (p, c) => ['#2a2d38', '#0d0f15', panel(90, 130, 820, 710, '#f2f4f8') + rect(90, 130, 820, 130, 36, RED) + rect(90, 210, 820, 50, 0, RED) + text('ACCOUNT BANNED', 500, 196, { size: 66, lines: 1 }) + at(270, 740, 1.3, guy({ ...c.me, face: 'sad' })) + rect(440, 340, 400, 34, 17, '#cfd5e0') + rect(440, 404, 340, 34, 17, '#cfd5e0') + rect(440, 468, 380, 34, 17, '#cfd5e0') + rect(440, 532, 240, 34, 17, '#cfd5e0') + button('Leave', 640, 680, 380, '#30343f')],
  report: (p, c) => ['#f0832b', '#8a2f16', panel(110, 120, 780, 730) + text('REPORT PLAYER', 500, 205, { size: 66, lines: 1 }) + at(290, 660, 1.1, guy({ ...c.them, face: 'evil' })) + ['Scamming', 'Bad behavior', 'Cheating'].map((t, i) => rect(480, 300 + i * 120, 350, 92, 20, '#343945') + circle(530, 346 + i * 120, 20, 'none', 'stroke="#fff" stroke-width="6"') + (i === 0 ? circle(530, 346, 11, '#ffc928') : '') + text(t, 570, 346 + i * 120, { size: 36, weight: 700, max: 240, lines: 1, anchor: 'start' })).join('') + button('SEND REPORT', 500, 760, 680, RED)],
  left: (p, c) => ['#454b59', '#15171d', at(300, 720, 1.75, guy({ ...c.me, face: 'shock' })) + rect(560, 170, 280, 550, 34, 'none', 'stroke="#ffffff88" stroke-width="10" stroke-dasharray="30 22"') + text('?', 700, 445, { size: 220, fill: '#ffffff99' }) + rect(120, 780, 760, 110, 24, '#0009') + text('Your friend left the game', 500, 835, { size: 50, lines: 1, max: 700 })],
  poll: (p, c) => ['#ff7a3d', '#a3154f', text(p.title || 'WHAT DO YOU THINK?', 500, 185, { size: 92, max: 880, lines: 2 }) + at(500, p.a ? 710 : 780, p.a ? 1.25 : 1.5, guy({ ...c.me, face: 'think', pose: 'shrug' })) + (p.a ? button(p.a, 270, 820, 410, GREEN) + button(p.b, 730, 820, 410, RED) : bubble('...', { x: 230, y: 420, size: 80 }) + bubble('?', { x: 780, y: 420, size: 80 }) + rect(110, 810, 780, 90, 45, '#fff') + text('Add a comment...', 160, 855, { size: 40, weight: 600, fill: '#8a90a0', anchor: 'start', lines: 1 }))],
  follow: (p, c) => ['#7c4dff', '#2b0f7a', rays('#ffffff12') + text('FOLLOW FOR MORE', 500, 180, { size: 96, max: 800 }) + at(330, 830, 1.5, guy({ ...c.me, pose: 'point', face: 'laugh' })) + button('+ FOLLOW', 700, 560, 380, RED) + at(700, 730, 1.5, path('M0 50C-70 0-60-50-28-50-10-50 0-34 0-26 0-34 10-50 28-50 60-50 70 0 0 50Z', '#ff5c8a'))],
  skill: (p, c) => ['#1f8a70', '#0c3b3a', text('Group chat', 500, 110, { size: 46, weight: 600 }) + bubble('skill issue', { x: 270, y: 240 }) + bubble('skill issue lol', { x: 370, y: 400 }) + bubble('SKILL ISSUE', { x: 300, y: 570, fill: '#ffd23f', size: 66 }) + bubble('guys please...', { x: 710, y: 750, fill: '#2f9bff', color: '#fff' })],
  percent: (p) => { const v = Math.max(0, Math.min(100, p.value ?? 50)), r = 250, len = 2 * Math.PI * r; return ['#3140a8', '#141a4d', circle(500, 485, r, 'none', 'stroke="#ffffff22" stroke-width="92"') + circle(500, 485, r, 'none', `stroke="#ffe11a" stroke-width="92" stroke-dasharray="${n((len * v) / 100)} ${n(len)}" transform="rotate(-90 500 485)"`) + text(`${v}%`, 500, 485, { size: 150, lines: 1, max: 380 })]; },
  hacker: (p, c) => ['#07130c', '#0a2a18', Array.from({ length: 11 }, (_, i) => text('01101001011010'.slice(i % 5) + '0110', 60, 60 + i * 86, { size: 52, weight: 700, max: 1400, lines: 1, anchor: 'start', fill: i % 2 ? '#1fae5a55' : '#1fae5a2e' })).join('') + at(500, 800, 1.95, guy({ ...c.them, shirt: '#1b1f27', hair: '#1b1f27', style: 'long', face: 'evil' })) + rect(270, 600, 460, 270, 24, '#2b303b') + rect(295, 625, 410, 215, 14, '#0d1a12') + text('> hacking...', 500, 730, { size: 50, weight: 700, fill: '#3dff8b', lines: 1 })],
  admin: (p, c) => ['#4a55c9', '#1a1f5c', rays('#ffffff10') + at(500, 860, 2, guy({ shirt: '#1f2430', hair: '#2a1a16', face: 'flat', glasses: true, pose: 'point' })) + crown(500, 205, 0.8) + rect(80, 330, 290, 110, 24, '#ffc928') + text(p.label || 'ADMIN', 225, 385, { size: 62, fill: '#2a2100', max: 250, lines: 1 })],
  versus: (p, c) => ['#2358c9', '#b3262b', path('M0 0H1000L0 970Z', '#2f7bff') + at(270, 840, 1.8, guy({ ...c.me, face: 'angry' })) + at(735, 840, 1.8, guy({ ...c.them, face: 'evil' })) + outlined('VS', 500, 300, { size: 220, fill: '#ffe11a', sw: 28 })],
  win: (p, c) => ['#ffb63d', '#d9541e', rays('#ffffff22') + outlined('WINNER!', 500, 150, { size: 130, lines: 1, fill: '#fff' }) + rect(330, 790, 340, 110, 16, '#fff4') + text('1', 500, 845, { size: 84 }) + at(500, 792, 1.6, guy({ ...c.me, pose: 'up', face: 'laugh' })) + crown(500, 280, 0.62)],
  dead: (p, c) => ['#5b1218', '#160507', outlined('YOU DIED', 500, 180, { size: 150, lines: 1, fill: '#ff4d4d' }) + `<g transform="translate(790 640) rotate(-90) scale(1.75)">${guy({ ...c.me, face: 'dead' })}</g>` + button('RESPAWN', 500, 860, 460, GRAY)],
  update: () => ['#3a6df0', '#152a78', panel(110, 170, 780, 620) + text('NEW UPDATE', 500, 270, { size: 90, lines: 1 }) + path('M500 350V530M420 455L500 540 580 455', 'none', 'stroke="#ffe11a" stroke-width="40" stroke-linecap="round" stroke-linejoin="round"') + rect(190, 620, 620, 54, 27, '#3a3f4c') + rect(190, 620, 440, 54, 27, GREEN) + text('Downloading 71%', 500, 730, { size: 38, weight: 600, fill: '#b9c0cd' })],
  crash: (p, c) => ['#30333d', '#101218', panel(110, 150, 780, 480, '#f2f4f8') + rect(110, 150, 780, 96, 36, '#c9cfda') + rect(110, 200, 780, 46, 0, '#c9cfda') + [160, 205, 250].map((x, i) => circle(x, 198, 15, [RED, '#ffb63d', GREEN][i])).join('') + path('M280 330L370 490H190Z', '#ffc928', 'stroke="#ffc928" stroke-width="20" stroke-linejoin="round"') + text('!', 280, 432, { size: 110, fill: '#222' }) + text('Something went wrong', 625, 400, { size: 54, max: 430, fill: '#20242e' }) + button('OK', 640, 540, 230, '#2f7bff') + at(500, 1010, 1.15, guy({ ...c.me, face: 'angry', pose: 'shrug' }))],
  later: (p) => ['#233a8f', '#0b1238', Array.from({ length: 26 }, (_, i) => circle((i * 397) % 1000, (i * 211) % 620, 3 + (i % 3) * 2, '#ffffffaa')).join('') + circle(500, 340, 190, '#fff') + circle(500, 340, 160, '#e8edf8') + path('M500 340V225M500 340L585 390', 'none', 'stroke="#20242e" stroke-width="20" stroke-linecap="round"') + circle(500, 340, 15, RED) + text((p.text || 'later').toUpperCase(), 500, 720, { size: 120, max: 880, lines: 2 })],
  calendar: (p) => ['#ffb63d', '#d9541e', rect(200, 150, 600, 680, 44, '#0003') + rect(200, 135, 600, 680, 44, '#fff') + path('M200 285V179q0-44 44-44h512q44 0 44 44v106z', RED) + rect(320, 95, 34, 96, 17, '#5a2320') + rect(646, 95, 34, 96, 17, '#5a2320') + text(p.unit || 'DAYS', 500, 220, { size: 82, lines: 1, max: 460 }) + text(p.value || '3', 500, 555, { size: 380, lines: 1, max: 540, fill: '#20242e' })],
  item: (p) => ['#8a3ffc', '#2a0b66', rays('#ffffff1c', 500, 520) + rect(500 - 270, 95, 540, 110, 26, '#0006') + text(p.label || 'ITEM', 500, 150, { size: 60, lines: 1, max: 490, fill: '#ffe11a' }) + ({ sword, pet }[p.kind] || crown)(500, 540, p.kind === 'sword' ? 2.1 : 2.5) + [[190, 330], [820, 400], [240, 780], [780, 760]].map(([x, y], i) => path(`M${x} ${y - 36}l10 26 26 10-26 10-10 26-10-26-26-10 26-10z`, '#fff', `opacity="${0.6 + (i % 2) * 0.3}"`)).join('')],
  empty: (p, c) => ['#40506b', '#12182a', text('INVENTORY', 500, 125, { size: 80 }) + [0, 1, 2, 3, 4, 5].map((i) => rect(170 + (i % 3) * 230, 215 + Math.floor(i / 3) * 180, 200, 155, 24, '#0005', 'stroke="#ffffff33" stroke-width="6" stroke-dasharray="18 14"')).join('') + at(500, 930, 1.02, guy({ ...c.me, face: 'sad' }))],
  money: (p) => ['#1f9d63', '#0b4030', rays('#ffffff10') + [0, 1, 2, 3, 4].map((i) => rect(170, 800 - i * 52, 250, 48, 24, '#ffc928', 'stroke="#d18a00" stroke-width="8"')).join('') + [0, 1, 2].map((i) => rect(580, 800 - i * 52, 250, 48, 24, '#ffc928', 'stroke="#d18a00" stroke-width="8"')).join('') + coin(500, p.text ? 480 : 380, p.text ? 130 : 200) + (p.text ? outlined(p.text.toUpperCase(), 500, 210, { size: 150, max: 860, lines: 1 }) : '')],
  profile: (p, c) => ['#2f8f9d', '#123a4d', panel(130, 120, 740, 730) + circle(500, 340, 160, '#3a3f4c') + `<clipPath id="pf"><circle cx="500" cy="340" r="152"/></clipPath><g clip-path="url(#pf)">${at(500, 760, 1.75, guy({ ...c.them, face: 'smile' }))}</g>` + rect(330, 535, 340, 40, 20, '#565c6b') + rect(390, 600, 220, 28, 14, '#3a3f4c') + button('Message', 330, 745, 330, GRAY) + button('Friend', 680, 745, 330, '#2f7bff')],
  love: (p, c) => ['#ff7eb0', '#b81f66', [[180, 200, 1], [820, 180, 1.3], [500, 150, 1.9], [310, 330, 0.7], [700, 340, 0.8]].map(([x, y, s]) => at(x, y, s, path('M0 50C-70 0-60-50-28-50-10-50 0-34 0-26 0-34 10-50 28-50 60-50 70 0 0 50Z', '#fff', 'opacity=".85"'))).join('') + at(330, 880, 1.6, guy(c.me)) + at(670, 880, 1.6, guy({ ...c.them, style: c.them.style }))],
  parent: (p, c) => ['#c98a4b', '#5e3417', (p.label === 'PARENTS' ? at(300, 850, 2, guy({ shirt: '#8a5a9e', hair: '#5a2f17', style: 'long', face: 'angry' })) : '') + at(p.label === 'PARENTS' ? 560 : 380, 850, 2, guy(p.label === 'MOM' ? { shirt: '#8a5a9e', hair: '#5a2f17', style: 'long', face: 'angry', pose: 'point' } : { shirt: '#4a6b52', hair: '#2a2a2a', face: 'angry', glasses: true, pose: 'point' })) + at(830, 880, 1.15, guy({ ...c.me, face: 'sad' })) + text(p.label || 'MOM', 500, 120, { size: 100, lines: 1 })],
  school: (p, c) => ['#d9b27a', '#8a5a2b', rect(110, 90, 780, 430, 20, '#7a4a20') + rect(135, 115, 730, 380, 10, '#1f5b46') + text('2 + 2 = ?', 500, 305, { size: 130, lines: 1, fill: '#e9f5ee' }) + at(270, 900, 1.25, guy({ shirt: '#8a5a9e', hair: '#3a2417', style: 'long', glasses: true, face: 'flat' })) + rect(520, 760, 360, 40, 10, '#a86f35') + rect(545, 800, 30, 130, 6, '#8a5626') + rect(825, 800, 30, 130, 6, '#8a5626') + `<g clip-path="inset(0 0 0 0)">${at(700, 900, 1.05, guy({ ...c.me, face: 'think' }))}</g>` + rect(520, 760, 360, 40, 10, '#a86f35')],
  phone: (p, c) => ['#40c0b0', '#15545c', rect(290, 70, 420, 830, 56, '#14171f') + rect(312, 96, 376, 778, 36, '#e9edf5') + rect(430, 108, 140, 30, 15, '#14171f') + [0, 1, 2].map((i) => rect(336, 200 + i * 170, 328, 140, 26, '#fff') + rect(356, 224 + i * 170, 92, 92, 22, [RED, '#2f7bff', '#ffb63d'][i]) + rect(468, 238 + i * 170, 170, 24, 12, '#b9c0cd') + rect(468, 280 + i * 170, 120, 24, 12, '#d8dde7')).join('') + circle(690, 110, 52, RED, 'stroke="#fff" stroke-width="8"') + text('99', 690, 110, { size: 50 })],
  join: (p, c) => ['#4a7dff', '#182a6e', at(500, 610, 1.55, guy({ ...c.me, pose: 'wave' })) + text('JOINING GAME...', 500, 715, { size: 70, lines: 1 }) + rect(170, 790, 660, 56, 28, '#0006') + rect(178, 798, 430, 40, 20, '#c8ff2e')],
  noob: (p, c) => ['#7fd35b', '#2c7a35', outlined('NOOB', 500, 160, { size: 170, lines: 1, fill: '#ffe11a' }) + at(500, 890, 2, guy({ shirt: '#2f7bff', skin: '#ffd84a', pants: '#58b04a', hair: '#ffd84a', face: 'smile', pose: 'shrug' }))],
  warning: (p) => ['#ffc928', '#e07a10', path('M500 120L890 760H110Z', '#20242e', 'stroke="#20242e" stroke-width="60" stroke-linejoin="round"') + path('M500 200L818 720H182Z', '#ffc928', 'stroke="#ffc928" stroke-width="24" stroke-linejoin="round"') + text('!', 500, 560, { size: 340, fill: '#20242e' }) + (p.text ? text(p.text.toUpperCase(), 500, 875, { size: 80, lines: 1, fill: '#20242e' }) : '')],
  mood: (p, c) => { const [a, b] = { shock: ['#b04dff', '#3b0f80'], think: ['#4d8fd6', '#1c3566'], angry: ['#ff5a3d', '#7d1020'], sad: ['#5f7fa6', '#1d2b45'], laugh: ['#ffc23d', '#e0641c'] }[p.face] || ['#4d8fd6', '#1c3566']; return [a, b, rays('#ffffff14', 500, 560) + outlined(p.text || '?!', 500, 180, { size: 190, lines: 1, fill: '#fff' }) + at(500, 900, 1.95, guy({ ...c.me, face: p.face || 'shock', pose: { shock: 'up', think: 'think', angry: 'down', sad: 'down', laugh: 'shrug' }[p.face] || 'down' }))]; },
  say: (p, c) => {
    const f = fit(p.text || '...', { size: 72, weight: 700, max: 740, lines: 4 }), y = 80 + (f.h + 60) / 2;
    const b = bubble(p.text || '...', { y, size: 72, max: 740, lines: 4, tail: p.who === 'me' ? -60 : 60, pad: 44 });
    const s = Math.min(1.75, (870 - (y + (f.h + 60) / 2 + 50)) / 318);
    const talk = p.who === 'group'
      ? [['#ffb02e', 'short', '#222', 290], ['#a06eff', 'long', '#7a3b12', 510], ['#46d678', 'short', '#caa24a', 720]].map(([shirt, style, hair, x], i) => at(x, 920, s * 0.95, guy({ shirt, style, hair, face: i === 1 ? 'laugh' : 'smile' }))).join('')
      : at(p.who === 'me' ? 420 : 580, 920, s * 1.05, guy({ ...(p.who === 'me' ? c.me : c.them), face: p.who === 'me' ? 'shock' : /[?]|please|sorry/i.test(p.text || '') ? 'smile' : 'evil', pose: 'shrug' }));
    return p.who === 'me' ? ['#4d8fd6', '#1c3566', b + talk] : ['#6d5bd0', '#2c2170', b + talk];
  },
  dm: (p, c) => {
    const mine = p.who === 'me';
    return ['#8a3ffc', '#31107a', panel(90, 90, 820, 790, '#1b1e27') + rect(90, 90, 820, 150, 36, '#2b303b') + rect(90, 190, 820, 50, 0, '#2b303b')
      + `<clipPath id="dm"><circle cx="190" cy="165" r="54"/></clipPath>${circle(190, 165, 54, '#565c6b')}<g clip-path="url(#dm)">${at(190, 318, 0.66, guy(c.them))}</g>` + text('Friend', 270, 165, { size: 50, weight: 700, anchor: 'start', lines: 1 })
      + bubble(p.text || '...', { x: mine ? 530 : 470, y: 470, max: 600, size: 62, lines: 5, fill: mine ? '#2f9bff' : '#fff', color: mine ? '#fff' : '#20242e' }) + rect(130, 770, 740, 76, 38, '#2b303b') + text('Message', 170, 808, { size: 36, weight: 600, anchor: 'start', fill: '#7d8494', lines: 1 })];
  },
  talk: (p, c) => { const i = ['point', 'shrug', 'wave', 'phone'].indexOf(p.pose); const [a, b] = [['#38b6a0', '#145048'], ['#5b8def', '#1f2f7a'], ['#f2994a', '#8f3d14'], ['#b06ae0', '#43186e']][Math.max(0, i)]; return [a, b, rays('#ffffff12', 500, 560) + at(500, 900, 2.25, guy({ ...c.me, pose: p.pose || 'point', face: ['smile', 'think', 'laugh', 'flat'][Math.max(0, i)] })) + (p.pose === 'phone' ? rect(676, 250, 70, 120, 14, '#14171f') : '') + [[170, 230], [840, 210], [150, 620], [860, 640]].map(([x, y], k) => rect(x - 26, y - 26, 52, 52, 10, '#ffffff30', `transform="rotate(${20 + k * 25} ${x} ${y})"`)).join('')]; },
};
export const SCENE_NAMES = Object.keys(SCENES);

const SHIRTS = [['#2f9bff', '#e8453c'], ['#46c46c', '#f08a24'], ['#ffc928', '#8a4dff'], ['#ff6fae', '#22a6a0'], ['#e8453c', '#2f6bff'], ['#8a4dff', '#46c46c']];
const HAIR = [['#5a3a20', '#1d1d22'], ['#1d1d22', '#a35a25'], ['#caa24a', '#3a2417']];
// The two characters keep the same look through a whole video.
export function castFor(projectId, cast = {}) {
  let x = 0;
  for (const c of String(projectId)) x = (x * 31 + c.charCodeAt(0)) >>> 0;
  const s = SHIRTS[x % SHIRTS.length], h = HAIR[(x >>> 4) % HAIR.length];
  return { me: { shirt: s[0], hair: h[0], style: cast.me || 'short' }, them: { shirt: s[1], hair: h[1], style: cast.them || 'short' } };
}
export function pictureSvg(scene, params = {}, cast = castFor('')) {
  const [a, b, body] = (SCENES[scene] || SCENES.talk)(params, cast);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs><linearGradient id="bg" x1="0" y1="0" x2=".5" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#bg)"/>${body}</svg>`;
}
export async function pictureBlob(scene, params, cast) {
  const url = URL.createObjectURL(new Blob([pictureSvg(scene, params, cast)], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error(`Couldn't draw the "${scene}" picture`)); img.src = url; });
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    c.getContext('2d').drawImage(img, 0, 0, W, H);
    return await new Promise((r) => c.toBlob(r, 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}
