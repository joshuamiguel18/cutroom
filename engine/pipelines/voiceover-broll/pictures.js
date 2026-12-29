// Automatic story pictures: reads the timed words and decides which simple picture fits each moment.
// Nothing is drawn here. The result is a list of { wordI, scene, params, name }; the page draws each
// one (public/storypics.js) and saves it like any other story picture.
// To teach it something new: add a rule below with a scene from storypics.js, or give a template
// "pictures": { "rules": [{ "words": ["raid"], "scene": "warning", "text": "RAID" }] }.
import { norm, sentenceEnd } from '../../core/words.js';

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const UNITS = 'seconds?|minutes?|hours?|days?|weeks?|months?|years?';
const NUMS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, a: 1, an: 1 };

// weight: how sure we are that the picture fits. Text rules see one caption plus the start of the next.
const RULES = [
  { scene: 'skill', weight: 4, re: /\bskill issue\b/ },
  { scene: 'percent', weight: 4, re: /(\d+(?:\.\d+)?) ?(?:%|percent)/, params: (m) => ({ value: Math.min(100, Number(m[1])) }) },
  { scene: 'blocked', weight: 4, re: /\b(?:blocked|unfriended)\b|\bblock(?:s|ing)? (?:me|him|her|them)\b/ },
  { scene: 'banned', weight: 4, re: /\b(?:banned|terminated|suspended)\b|\bban(?:s)? (?:me|him|her|them)\b|\bgot (?:a )?ban\b/ },
  { scene: 'report', weight: 3.5, re: /\breport(?:ed|s|ing)?\b/ },
  { scene: 'left', weight: 4, re: /\b(?:left|leaves|leave|leaving|quits?) (?:the |my |our )?(?:game|server|match|lobby|chat|party)\b|\bdisconnected\b|\blog(?:s|ged)? (?:off|out)\b/ },
  { scene: 'trade', weight: 3.6, re: /\btrad(?:e|es|ed|ing)\b|\b(?:click(?:ed)?|hit|press(?:ed)?) accept\b|\baccept(?:ed)? (?:it|the)\b/ },
  { scene: 'poll', weight: 3.6, re: /\b(?:comments?|would you|what would you|let me know|what do you (?:guys )?think)\b/, params: (m, c) => pollParams(c) },
  { scene: 'follow', weight: 3.6, re: /\b(?:subscribe|follow (?:me|for)|like and)\b/ },
  { scene: 'scam', weight: 3.3, re: /\b(?:scam(?:med|mer|mers|s|ming)?|stole|steals?|stolen|robbed)\b/ },
  { scene: 'hacker', weight: 3.4, re: /\b(?:hack(?:ed|er|ers|ing|s)?|exploit(?:ed|er|ers|ing|s)?|cheat(?:ed|er|ers|ing|s)?)\b/ },
  { scene: 'admin', weight: 3.2, re: /\b(?:admins?|moderators?|mods?|developers?|devs?|owner)\b/, params: (m) => ({ label: /admin/.test(m[0]) ? 'ADMIN' : /mod/.test(m[0]) ? 'MOD' : /dev/.test(m[0]) ? 'DEV' : 'OWNER' }) },
  { scene: 'versus', weight: 3, re: /\b(?:1v1|1 v 1|versus|vs|fight|fought|challenged?)\b/ },
  { scene: 'win', weight: 3, re: /\b(?:won|win|wins|winner|winning|first place|beat (?:him|her|them|me|it))\b/ },
  { scene: 'dead', weight: 3, re: /\b(?:died|dies|killed|kills?|fell|dead)\b/ },
  { scene: 'update', weight: 3, re: /\bupdate[ds]?\b/ },
  { scene: 'crash', weight: 3, re: /\b(?:crash(?:ed|es)?|lag(?:s|ged|gy|ging)?|glitch(?:ed|es|y)?|bug(?:s|ged|gy)?|broke|broken|error)\b/ },
  { scene: 'later', weight: 3.2, re: new RegExp(`\\b(\\d+|[a-z]+) (${UNITS}) (?:later|passed|go by)\\b|\\b(?:the )?next (day|morning|week|month)\\b|\\b(?:suddenly|eventually)\\b`), params: (m) => ({ text: m[1] && m[2] ? `${m[1]} ${m[2]} later` : m[3] ? `The next ${m[3]}` : 'Suddenly...' }) },
  { scene: 'calendar', weight: 2.8, re: new RegExp(`\\b(\\d+|one|two|three|four|five|six|seven|eight|nine|ten) (days?|weeks?|months?|years?|hours?)\\b`), params: (m) => ({ value: String(NUMS[m[1]] || m[1]), unit: m[2].toUpperCase() }) },
  { scene: 'item', weight: 2.8, re: /\b(limited|rare|legendary)\b|\b(items?|skins?|swords?|pets?|crowns?|hats?)\b/, params: (m, c) => itemParams(c) },
  { scene: 'empty', weight: 2.9, re: /\b(?:lost|lose) (?:it all|everything|all)\b|\beverything (?:was |is )?gone\b|\binventory\b|\bnothing left\b/ },
  { scene: 'money', weight: 2.7, re: /[$£€]\d[\d,.]*|\b(?:robux|money|dollars?|coins?|cash|paid|pays?|expensive|bought|buy(?:ing)?|costs?)\b/, params: (m, c) => { const n = /[$£€]\d[\d,.]*\d|[$£€]\d|\d[\d,.]* ?(?:robux|dollars?|coins?|bucks)/.exec(c.wide); return { text: n ? n[0] : '' }; } },
  { scene: 'profile', weight: 2.6, re: /\b(?:profile|username|account)\b/ },
  { scene: 'love', weight: 2.8, re: /\b(?:girlfriend|boyfriend|crush|dating|in love)\b/ },
  { scene: 'parent', weight: 2.8, re: /\b(mom|mum|mother|dad|father|parents?)\b/, params: (m) => ({ label: /dad|father/.test(m[1]) ? 'DAD' : /parent/.test(m[1]) ? 'PARENTS' : 'MOM' }) },
  { scene: 'school', weight: 2.6, re: /\b(?:school|teacher|class|homework)\b/ },
  { scene: 'phone', weight: 2.4, re: /\b(?:phone|notification|video|youtube|tiktok)\b/ },
  { scene: 'friends', weight: 2.7, re: /\bbest friends?\b/, params: () => ({ label: 'BEST FRIENDS' }) },
  { scene: 'group', weight: 2.3, re: /\b(?:friends|everyone|everybody|people|players|kids|they all)\b/ },
  { scene: 'friends', weight: 2.2, re: /\b(?:friend|buddy)\b/, params: () => ({ label: 'FRIENDS' }) },
  { scene: 'join', weight: 2.2, re: /\b(?:join(?:ed|s|ing)?|logged in|log(?:s)? in|new game|loading|servers?|lobby)\b/ },
  { scene: 'noob', weight: 2.4, re: /\b(?:noobs?|newbie|beginner)\b/ },
  { scene: 'warning', weight: 2.4, re: /\b(?:warning|careful|rules?|illegal|dangerous)\b/ },
  { scene: 'mood', weight: 1.8, re: /\b(?:crazy|insane|no way|wild|unbelievable|can't believe|shocked|suddenly|what the)\b/, params: () => ({ face: 'shock', text: '?!' }) },
  { scene: 'mood', weight: 1.7, re: /\b(?:why|how come|wonder|confus(?:ed|ing)|wait|realized?|think|thought)\b/, params: () => ({ face: 'think', text: '???' }) },
  { scene: 'mood', weight: 1.8, re: /\b(?:angry|mad|furious|rage|hate[ds]?|annoy(?:ed|ing)|worst)\b/, params: () => ({ face: 'angry', text: '!!!' }) },
  { scene: 'mood', weight: 1.8, re: /\b(?:sad|cry|cried|crying|hurt|upset|sorry)\b/, params: () => ({ face: 'sad', text: '...' }) },
  { scene: 'mood', weight: 1.8, re: /\b(?:funny|laugh(?:ed|ing|s)?|lol|hilarious|joke)\b/, params: () => ({ face: 'laugh', text: 'HAHA' }) },
];
// Shown when nothing in the script matches: the storyteller, in a few poses.
const ENDING = new Set(['poll', 'follow']);
const TALK = ['point', 'shrug', 'wave', 'phone'];

function pollParams(c) {
  const t = c.around;
  if (/\bforgive\b/.test(t)) return { title: 'WOULD YOU FORGIVE?', a: 'FORGIVE', b: 'NEVER' };
  if (/\bbann?(?:ed)?\b/.test(t)) return { title: 'WHAT WOULD YOU DO?', a: 'LET IT GO', b: 'BAN' };
  if (/\bwould you\b/.test(t)) return { title: 'WHAT WOULD YOU DO?', a: 'YES', b: 'NO' };
  return { title: 'TELL ME IN THE COMMENTS', a: '', b: '' };
}
function itemParams(c) {
  const kind = /sword/.test(c.text) ? 'sword' : /pet/.test(c.text) ? 'pet' : 'crown';
  return { kind, label: /limited/.test(c.text) ? 'LIMITED ITEM' : /legendary/.test(c.text) ? 'LEGENDARY' : /rare/.test(c.text) ? 'RARE ITEM' : /skin/.test(c.text) ? 'NEW SKIN' : /pet/.test(c.text) ? 'PET' : 'ITEM' };
}
const SAY = new Set(['say', 'says', 'said', 'goes', 'went', 'like', 'asks', 'asked', 'replies', 'replied', 'yells', 'yelled', 'texts', 'texted', 'messages', 'messaged', 'types', 'typed', 'told']);

// Find what characters say: "quoted text", or without quotes, what follows 'he goes,' / 'she said,'.
function findQuotes(words) {
  const of = new Array(words.length).fill(null);
  const starts = (t) => /^[("“]*["“]/.test(t);
  const ends = (t) => /["”][.,!?)]*$/.test(t) && !(starts(t) && t.replace(/[^"“”]/g, '').length < 2);
  for (let i = 0; i < words.length; i++) {
    if (!starts(words[i].text)) continue;
    // Up to the closing quote mark. If that one went missing, up to the end of the sentence.
    let stop = -1, sentence = -1;
    for (let k = i; k < Math.min(words.length, i + 40); k++) {
      if (k > i && starts(words[k].text)) break;
      if (sentence < 0 && sentenceEnd(words[k].text)) sentence = k;
      if (ends(words[k].text)) { stop = k; break; }
    }
    if (stop < 0) stop = sentence;
    if (stop < 0) continue;
    const q = { from: i, words: [] };
    for (let k = i; k <= stop; k++) { q.words.push(words[k].text); of[k] = q; }
    i = stop;
  }
  if (!of.some(Boolean)) {
    for (let i = 1; i < words.length; i++) {
      if (!/,$/.test(words[i - 1].text)) continue;
      const near = [norm(words[i - 1].text), norm(words[i - 2]?.text || '')];
      if (!SAY.has(near[0]) && !(SAY.has(near[1]) && ['me', 'him', 'her', 'them', 'us'].includes(near[0]))) continue;
      const q = { from: i, words: [] };
      for (let k = i; k < words.length && q.words.length < 16; k++) { q.words.push(words[k].text); of[k] = q; if (sentenceEnd(words[k].text)) break; }
      i += q.words.length;
    }
  }
  let lastWho = 'them';
  for (const q of new Set(of.filter(Boolean))) {
    const before = words.slice(Math.max(0, q.from - 14), q.from).map((w) => norm(w.text));
    const near = before.slice(-4);
    q.text = q.words.join(' ').replace(/["“”]/g, '').trim();
    const mine = near.some((w, k) => ['i', "i'm", 'im'].includes(w) && near.slice(k + 1).some((v) => SAY.has(v) || v === 'was'));
    const many = before.some((w) => ['friends', 'they', 'everyone', 'everybody', 'people', 'them', 'chat', 'comments'].includes(w));
    q.who = mine ? 'me' : near.some((w) => SAY.has(w)) || before.length ? (many ? 'group' : 'them') : lastWho;
    q.dm = before.slice(-6).some((w) => /^(messag|text|dm|typed|types)/.test(w));
    lastWho = q.who;
  }
  return of;
}

// phrases: the plan's captions ([{ start, end, words: [{ i, text }] }]), total: video length.
export function choosePictures({ phrases, total, settings: s, template = {}, projectId = '' }) {
  if (!phrases.length) return [];
  const words = phrases.flatMap((p, pi) => p.words.map((w) => ({ ...w, pi })));
  const quotes = findQuotes(words);
  const extra = (template.pictures?.rules || []).filter((r) => r?.scene && r.words?.length).map((r) => ({
    scene: r.scene, weight: r.weight || 4.5, re: new RegExp(`\\b(?:${r.words.map((w) => String(w).toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`),
    params: () => ({ ...(r.params || {}), ...(r.text ? { text: r.text } : {}) }),
  }));
  const rules = [...extra, ...RULES];
  const clean = (list) => list.map((w) => w.text).join(' ').toLowerCase().replace(/[’‘]/g, "'").replace(/["“”*]/g, '');
  const min = Math.max(0.8, s.cardMin || 1.2), max = Math.max(min + 0.6, s.cardMax || 3);

  // 1) What could each caption show?
  let k = 0;
  const caps = phrases.map((p, pi) => {
    const from = k;
    k += p.words.length;
    const own = clean(p.words);
    const next = sentenceEnd(p.words[p.words.length - 1].text) ? '' : clean(words.slice(k, k + 3));
    const ctx = { text: own, wide: `${own} ${next}`, around: clean(words.slice(from, k + 14)) };
    const options = [];
    const q = quotes.slice(from, k).find(Boolean);
    if (q && q.text.length > 1) {
      const skill = /\bskill issue\b/i.test(q.text);
      options.push(skill ? { scene: 'skill', score: 5, params: {} } : { scene: q.dm ? 'dm' : 'say', score: 4.6, params: { text: q.text.slice(0, 110), who: q.who } });
    }
    for (const r of rules) {
      const m = r.re.exec(next ? `${own} ${next}` : own);
      if (m && m.index < own.length) options.push({ scene: r.scene, score: r.weight, params: r.params?.(m, ctx) || {} });
    }
    return { start: p.start, wordI: p.words[0].i, ends: sentenceEnd(p.words[p.words.length - 1].text), options };
  });

  // 2) Group captions into moments of about cardMin..cardMax seconds, cutting where the story changes.
  const key = (o) => o.scene + JSON.stringify(o.params);
  const used = new Map();
  const pick = (options, prev) => {
    let best = null;
    for (const o of options) {
      const same = prev && key(prev) === key(o);
      const score = o.score - (same ? 0 : (used.get(o.scene) || 0) * 0.45) - (!same && prev?.scene === o.scene ? 1.2 : 0);
      if (!best || score > best.value) best = { ...o, value: score };
    }
    return best;
  };
  const slots = [];
  let cur = null;
  let talk = [...String(projectId)].reduce((n, c) => n + c.charCodeAt(0), 0);
  const filler = () => ({ scene: 'talk', score: 0, value: 0, params: { pose: TALK[talk++ % TALK.length] } });
  const open = (c, scene) => { cur = { start: c.start, wordI: c.wordI, ...(scene || filler()) }; used.set(cur.scene, (used.get(cur.scene) || 0) + 1); slots.push(cur); };
  caps.forEach((c, i) => {
    const o = pick(c.options, cur);
    if (!cur) { open(c, o); return; }
    const dur = c.start - cur.start;
    const same = o && key(o) === key(cur);
    if (same && dur < max * 1.6) return;
    if (ENDING.has(cur.scene) && total - cur.start < 7) return; // the closing question stays up to the end
    if (o && dur >= 0.8) { open(c, o); return; }
    if (o && dur < 0.8 && o.score > cur.score + 0.3) { // the moment barely started: show the better picture from here
      used.set(cur.scene, used.get(cur.scene) - 1);
      Object.assign(cur, { scene: o.scene, params: o.params, score: o.score });
      used.set(o.scene, (used.get(o.scene) || 0) + 1);
      return;
    }
    const end = caps[i + 1]?.start ?? total;
    if (dur >= min && (end - cur.start > max || (caps[i - 1].ends && dur >= Math.min(2, max)))) open(c, null);
  });
  if (slots.length > 1 && total - slots[slots.length - 1].start < 0.7) slots.pop();
  return slots.map((x, i) => ({ wordI: x.wordI, scene: x.scene, params: x.params, sure: x.score, start: x.start, end: slots[i + 1]?.start ?? total, name: nameOf(x) }));
}
const nameOf = (x) => cap((x.params.text && x.scene !== 'mood' ? `${x.params.text}` : x.params.label || x.params.title || x.params.face || { talk: 'storyteller', empty: 'empty inventory', left: 'left the game', skill: 'skill issue', calendar: `${x.params.value} ${x.params.unit}` }[x.scene] || x.scene).toLowerCase()).slice(0, 48).replace(/[^\w%]+$/, '');

// Words that hint the other person is "she", so the pictures match the story.
export function castFrom(words) {
  const n = { he: 0, she: 0 };
  for (const w of words) { const t = norm(w.text); if (['he', 'him', 'his'].includes(t)) n.he++; if (['she', 'her', 'hers'].includes(t)) n.she++; }
  return { them: n.she > n.he ? 'long' : 'short' };
}

// "Fill the gaps": your own pictures come first, spread in order over the moments that need them
// most (where no picture is a sure match). Everything else gets an automatic picture.
// taken: word index -> your picture already pinned there. Returns { auto, own: [{ wordI, mediaId }] }.
export function mixWithOwn(slots, ownIds, taken = new Map()) {
  const starts = slots.map((x) => x.wordI);
  const isTaken = (x, i) => [...taken.keys()].some((w) => w >= x.wordI && (i + 1 >= starts.length || w < starts[i + 1]));
  const free = slots.filter((x, i) => !isTaken(x, i));
  const own = [];
  const n = Math.min(ownIds.length, free.length);
  for (let g = 0; g < n; g++) {
    const group = free.slice(Math.floor((g * free.length) / n), Math.floor(((g + 1) * free.length) / n));
    const best = group.reduce((a, b) => (b.sure < a.sure ? b : a));
    own.push({ wordI: best.wordI, mediaId: ownIds[g] });
  }
  const mine = new Set(own.map((x) => x.wordI));
  return { auto: free.filter((x) => !mine.has(x.wordI)), own };
}
