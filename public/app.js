// Cutroom page. Everything here is built from what the server sends:
// the template decides the inputs and style settings, the pipeline decides which word effects exist.

import { pictureBlob, castFor } from './storypics.js';

// ================================================================== helpers
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v)) if (sv != null) el.style.setProperty(sk.startsWith('--') ? sk : sk.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase()), sv); }
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  return el;
}
// Like el.append, but skips empty values and flattens lists.
function add(el, ...kids) {
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k.nodeType ? k : String(k));
  return el;
}
const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };
async function api(path, opts = {}) {
  const body = opts.body && typeof opts.body !== 'string' && !(opts.body instanceof Blob) ? JSON.stringify(opts.body) : opts.body;
  const r = await fetch(path, { ...opts, body, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  const t = await r.text();
  let j;
  try { j = JSON.parse(t); } catch { j = { error: t }; }
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
let toastTimer;
function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast' + (err ? ' err' : '') + (S.project ? '' : ' home-pos');
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, err ? 7000 : 2800);
}
const fmt = (s) => {
  if (!Number.isFinite(s)) return '–';
  const m = Math.floor(s / 60), r = s - m * 60;
  return `${m}:${r.toFixed(1).padStart(4, '0')}`;
};
const ago = (iso) => {
  const d = (Date.now() - new Date(iso).getTime()) / 1000;
  if (!Number.isFinite(d)) return '';
  if (d < 60) return 'just now';
  if (d < 3600) return `${Math.round(d / 60)} min ago`;
  if (d < 86400) return `${Math.round(d / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
};
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const emojiKey = (e) => [...String(e)].map((c) => c.codePointAt(0).toString(16)).filter((cp) => cp !== 'fe0f').join('-');
const fileUrl = (rel) => `/files/${S.project.id}/${rel.split('/').map(encodeURIComponent).join('/')}`;
const assetUrl = (file) => fileUrl(`assets/${file}`);
const libUrl = (rel) => `/library/${rel.split('/').map(encodeURIComponent).join('/')}`;
const EMOJI_PALETTE = ['😐', '🙏', '😭', '🤔', '😳', '💀', '😂', '😡', '💸', '🔥', '😱', '🤯', '😬', '🫠', '👀', '🤡', '😎', '🥶', '🙄', '😤', '🥲', '✅', '❌', '⚠️', '💯', '🎮'];
const hash = (s) => { let x = 2166136261; for (const c of String(s)) x = Math.imul(x ^ c.charCodeAt(0), 16777619); return x >>> 0; };

// ================================================================== state
const S = {
  state: null, project: null, plan: null, editor: {}, job: null,
  sel: null,            // selected word index
  tab: 'style',         // inspector tab: style | word
  bin: 'media',         // bin tab: media | exports
  stage: 'live',        // live | result
  result: null,         // render file shown in the stage
  openGroups: null,
  rerunPending: false,
  editSeq: 0,
  library: [],          // memes & GIFs
  placing: null,        // word index whose red circle/arrow is being placed
  libFilter: '',
  drawing: null,        // { n, total } while the automatic story pictures are being made
};
const tpl = () => S.state.templates.find((t) => t.id === S.project?.template) || S.state.templates[0];
const settings = () => ({ ...(tpl()?.defaults || {}), ...(S.project?.settings || {}) });
const isCard = () => settings().layout === 'card';
const isWide = () => settings().aspect === '16:9';
const busy = () => S.job?.status === 'running' || !!S.drawing;
const hasScript = () => !!(S.project?.script || '').trim();
const canStart = () => !!S.project?.voice || hasScript(); // no recording: the script is read out
const fx = (name) => (S.editor.wordEffects || []).includes(name);

// ================================================================== boot + routing
async function boot() {
  try { S.state = await api('/api/state'); } catch (e) {
    clear($('#app')).append(h('div', { class: 'boot' }, `Can't reach the editor (${e.message}). Is its window still open?`));
    return;
  }
  route();
}
window.addEventListener('hashchange', route);
async function route() {
  stopPlayback();
  closeMenu();
  const m = /^#\/p\/([a-f0-9]+)/.exec(location.hash);
  if (m) return openProject(m[1]);
  S.project = null;
  try { S.state = await api('/api/state'); } catch {}
  renderHome();
}

// ================================================================== home
function mockFor(t) {
  const d = t.defaults || {};
  const full = d.layout !== 'card';
  const capY = Math.round((d.captionPos ?? 0.3) * 100);
  return h('div', { class: 'mock' + (full ? ' full' : '') },
    full ? null : h('div', { class: 'm-card' }),
    d.captionMode === 'word'
      ? h('div', { class: 'm-word', style: { top: `${capY - 4}%` } }, 'THIS IS ', h('b', {}, 'CRAZY'))
      : [h('div', { class: 'm-cap', style: { top: `${capY - 12}%` } }), h('div', { class: 'm-cap', style: { top: `${capY - 6}%`, left: '26%', right: '26%' } }),
        d.emoji ? h('div', { class: 'm-emoji', style: { top: `${capY}%` } }) : null],
    h('span', { class: 'm-tag' }, full ? 'Full-screen gameplay' : 'Story over gameplay'));
}

function renderHome() {
  const st = S.state;
  const create = async (t) => {
    try {
      const n = st.projects.filter((p) => p.template === t.id).length + 1;
      const res = await api('/api/projects', { method: 'POST', body: { name: `${t.name} #${n}`, template: t.id } });
      location.hash = `#/p/${res.project.id}`;
    } catch (e) { toast(e.message, true); }
  };
  clear($('#app')).append(h('div', { class: 'home' },
    h('div', { class: 'home-top' },
      h('a', { class: 'logo', href: '#/' }, h('span', { class: 'mk' }, h('i'), h('i'), h('i')), 'Cutroom'),
      h('span', { class: 'pill' }, `${/nvenc|qsv|amf/.test(String(st.encoder)) ? 'GPU' : 'CPU'} rendering · runs on this PC`)),
    h('main', { class: 'home-main' },
      h('div', { class: 'eyebrow' }, 'Templates'),
      h('h1', { class: 'hero' }, 'Drop in a voiceover. ', h('em', {}, 'Get back a finished Short.')),
      h('p', { class: 'lede' }, 'Pick a style. Add your narration, gameplay and story pictures. It writes the captions, cuts the dead air, times every picture to your words, and exports a ready-to-post video.'),
      h('div', { class: 'posters' }, st.templates.map((t) => h('button', { class: 'poster', onclick: () => !t.pipelineMissing && create(t), title: `Start a ${t.name} video` },
        mockFor(t),
        h('div', { class: 'txt' }, h('h3', {}, t.name), h('p', {}, t.description || '')),
        h('div', { class: 'meta' },
          t.pipelineMissing ? h('span', { class: 'pill' }, 'Missing pipeline') : h('span', { class: 'pill lime' }, '＋ New video'),
          h('span', { class: 'pill' }, t.custom ? 'Yours' : `v${t.version || '1'}`))))),
      st.projects.length ? h('div', { class: 'shelf-head', style: { marginTop: '48px' } }, h('div', { class: 'eyebrow' }, 'Recent videos')) : null,
      h('div', { class: 'recent' }, st.projects.map((p) => h('a', { class: 'rc', href: `#/p/${p.id}` },
        h('div', { class: 'cv', style: { backgroundImage: p.cover ? `url("${p.cover}")` : null } }),
        h('div', { class: 'grow' },
          h('div', { class: 'nm' }, p.name),
          h('div', { class: 'sub' }, [st.templates.find((t) => t.id === p.template)?.name || p.template, p.voice ? fmt(p.voice) + ' voice' : 'no voice yet', ago(p.updatedAt)].join(' · '))),
        p.exports ? h('span', { class: 'pill lime' }, `${p.exports} export${p.exports > 1 ? 's' : ''}`) : p.edited ? h('span', { class: 'pill' }, 'Edited') : null))),
      h('div', { class: 'footnote' },
        h('div', {}, h('b', {}, 'Make your own templates'),
          'Tune any video\'s style, then choose ', h('code', {}, '⋯ → Save as template'), '. Or copy a folder inside ', h('code', {}, 'templates'),
          ' and edit its ', h('code', {}, 'template.json'), '. New templates show up here when you reload.')))));
}

// ================================================================== project shell
async function openProject(id) {
  try {
    const [res, lib] = await Promise.all([api(`/api/projects/${id}`), api('/api/library').catch(() => ({ items: [] }))]);
    S.library = lib.items || [];
    if (S.project?.id !== id) Object.assign(S, { sel: null, tab: 'style', bin: 'media', stage: 'live', result: null, rerunPending: false, job: null, placing: null });
    apply(res);
    renderProject();
    if (res.job) trackJob(res.job);
    else if (S.project.picsTodo) makePictures(S.project.picsTodo); // the page was closed before they were all drawn
  } catch (e) {
    toast(e.message, true);
    location.hash = '#/';
  }
}
function apply(res) {
  S.project = res.project;
  S.plan = res.plan;
  S.editor = res.editor || {};
  if (S.sel != null && !S.project.words?.[S.sel]) { S.sel = null; S.tab = 'style'; }
}

function renderProject() {
  clear($('#app')).append(h('div', { class: 'ws' },
    h('header', { class: 'hdr', id: 'hdr' }),
    h('aside', { class: 'panel', id: 'bin' }),
    h('section', { class: 'center', id: 'center' }, h('div', { class: 'stage', id: 'stage' }), h('div', { class: 'caps', id: 'caps' })),
    h('aside', { class: 'panel', id: 'insp' }),
    h('footer', { class: 'dock', id: 'dock' })));
  renderAll();
}
function renderAll() {
  renderHeader();
  renderBin();
  renderCenter();
  renderInspector();
  renderDock();
}
function renderCenter() {
  $('#center').classList.toggle('stack', isWide());
  renderStage();
  renderCaps();
}

// ================================================================== header + status
function renderHeader() {
  const p = S.project;
  const ready = !!p.voice && (p.clips || []).length > 0;
  const edited = (p.words || []).length > 0;
  const name = h('input', { class: 'name', value: p.name, title: 'Rename this video', spellcheck: 'false' });
  name.addEventListener('change', async () => {
    try { const res = await api(`/api/projects/${p.id}`, { method: 'PUT', body: { name: name.value.trim() || p.name } }); S.project.name = res.project.name; } catch (e) { toast(e.message, true); }
  });
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.blur(); });
  const more = h('button', { class: 'ib', title: 'More', onclick: (e) => projectMenu(e.currentTarget) }, '⋯');
  clear($('#hdr')).append(
    h('a', { class: 'logo', href: '#/', title: 'All videos' }, h('span', { class: 'mk' }, h('i'), h('i'), h('i'))),
    name,
    h('button', { class: 'pill', style: { border: '0', cursor: 'pointer' }, title: 'Template', onclick: () => { S.tab = 'style'; renderInspector(); } }, tpl().name),
    h('div', { class: 'status', id: 'status' }),
    h('button', { class: 'b ' + (edited ? 'quiet' : 'go'), disabled: !canStart() || busy(), onclick: analyze, title: p.voice ? 'Transcribe the voiceover and build the edit' : hasScript() ? 'Read the script out and build the edit' : 'Add a voiceover or paste a script first' }, edited ? '↻ Re-edit' : '⚡ Auto-edit'),
    h('button', { class: 'b line', disabled: !edited || !ready || busy(), onclick: () => exportVideo(true), title: 'Fast, lower-quality render to check the edit' }, 'Draft'),
    h('button', { class: 'b ' + (edited ? 'go' : 'line'), disabled: !edited || !ready || busy(), onclick: () => exportVideo(false) }, 'Export video'),
    more);
  renderStatus();
}

function renderStatus() {
  const box = $('#status');
  if (!box) return;
  const j = S.job;
  clear(box);
  box.className = 'status';
  if (S.drawing) {
    const { n, total } = S.drawing;
    box.classList.add('run');
    add(box, h('span', { class: 'dot' }), h('span', { class: 't' }, h('b', {}, 'Story pictures'), ` · Drawing ${Math.min(n + 1, total || 1)} of ${total || '…'}`),
      h('span', { class: 'bar' }, h('i', { style: { width: `${total ? Math.round((n / total) * 100) : 0}%` } })));
    return;
  }
  if (j && j.status === 'running') {
    const pct = Math.round((j.progress || 0) * 100);
    box.classList.add('run');
    add(box, h('span', { class: 'dot' }), h('span', { class: 't' }, h('b', {}, j.kind), ` · ${j.message || ''}`),
      h('span', { class: 'bar' }, h('i', { style: { width: `${pct}%` } })), h('span', { class: 'mono' }, `${pct}%`),
      h('button', { class: 'b sm quiet', onclick: () => api(`/api/jobs/${j.id}/cancel`, { method: 'POST' }).catch(() => {}) }, 'Stop'));
    return;
  }
  if (j && (j.status === 'error' || j.status === 'stopped')) {
    box.classList.add('err');
    add(box, h('span', { class: 'dot' }), h('span', { class: 't' }, h('b', {}, j.status === 'stopped' ? `${j.kind} stopped` : `${j.kind} failed`), j.status === 'error' ? ` · ${(j.error || '').split('\n')[0]}` : ''),
      j.status === 'error' ? h('button', { class: 'b sm quiet', onclick: () => errorDialog(j) }, 'Details') : null,
      h('button', { class: 'ib', title: 'Dismiss', onclick: () => { S.job = null; renderStatus(); } }, '✕'));
    return;
  }
  const st = S.plan?.stats;
  if (S.plan?.error) { box.classList.add('err'); add(box, h('span', { class: 'dot' }), h('span', { class: 't' }, S.plan.error)); return; }
  if (!st) {
    const p = S.project;
    add(box, h('span', { class: 'dot' }), h('span', { class: 't' }, p.voice ? 'Ready — press Auto-edit' : hasScript() ? 'Ready — Auto-edit reads your script out' : 'Add a voiceover or paste a script to start'));
    return;
  }
  const saved = st.voice - st.total;
  add(box, h('span', { class: 'dot', style: { background: 'var(--lime)' } }), h('span', { class: 't' },
    h('b', {}, fmt(st.total)), ' video',
    saved > 0.5 ? ` · ${saved.toFixed(1)}s of pauses cut` : '',
    isCard() ? ` · ${st.cards} cards` : ` · ${st.shots} shots`,
    ` · ${st.phrases} captions`,
    st.zooms ? ` · ${st.zooms} zooms` : '', st.sounds ? ` · ${st.sounds} sounds` : '', st.images ? ` · ${st.images} pop-ups` : ''));
}

function projectMenu(anchor) {
  const m = clear($('#menu'));
  add(m,
    h('button', { onclick: () => { closeMenu(); saveAsTemplateDialog(); } }, 'Save style as template…'),
    h('button', { onclick: () => { closeMenu(); api(`/api/projects/${S.project.id}/reveal`, { method: 'POST' }).catch((e) => toast(e.message, true)); } }, 'Open exports folder'),
    S.project.words?.length ? h('button', { onclick: () => { closeMenu(); redoAuto(); } }, 'Redo auto effects') : null,
    h('hr'),
    h('button', { class: 'warn', onclick: () => { closeMenu(); deleteProject(); } }, 'Delete video project'));
  m.hidden = false;
  const r = anchor.getBoundingClientRect();
  m.style.top = `${r.bottom + 6}px`;
  m.style.left = `${Math.max(8, r.right - m.offsetWidth)}px`;
}
function closeMenu() { $('#menu').hidden = true; }
document.addEventListener('mousedown', (e) => { if (!$('#menu').hidden && !$('#menu').contains(e.target)) closeMenu(); });

function errorDialog(j) {
  const d = $('#dlg');
  clear(d).append(h('h3', {}, `${j.kind} failed`), h('p', {}, 'What went wrong:'), h('pre', {}, j.error || 'Unknown error'),
    h('div', { class: 'acts' }, h('button', { class: 'b go', onclick: () => d.close() }, 'OK')));
  d.showModal();
}

// ================================================================== bin (media + exports)
const INPUT_KINDS = {
  voice: { kind: 'voice', single: true, accept: 'audio/*,video/*' },
  clips: { kind: 'clip', field: 'clips', accept: 'video/*', order: 'clipOrder' },
  media: { kind: 'media', field: 'media', accept: 'image/*,video/*', order: 'mediaOrder' },
  music: { kind: 'music', single: true, accept: 'audio/*,video/*' },
  sfx: { kind: 'sfx', field: 'sfx', accept: 'audio/*' },
  images: { kind: 'image', field: 'images', accept: 'image/*' },
  avatar: { kind: 'avatar', single: true, accept: 'image/*' },
};

function renderBin() {
  const box = clear($('#bin'));
  const n = (S.project.renders || []).length;
  const tab = (id, label, extra) => h('button', { class: S.bin === id ? 'on' : '', onclick: () => { S.bin = id; renderBin(); } }, label, extra);
  const memesOn = fx('meme');
  if (S.bin === 'memes' && !memesOn) S.bin = 'media';
  box.append(h('div', { class: 'tabs' }, tab('media', 'Media'), memesOn ? tab('memes', 'Memes', S.library.length ? h('span', { class: 'n' }, S.library.length) : null) : null,
    tab('exports', 'Exports', n ? h('span', { class: 'n' }, n) : null)));
  const body = h('div', { class: 'panel-body' });
  box.append(body);
  if (S.bin === 'exports') return exportsPane(body);
  if (S.bin === 'memes') return memesPane(body);
  for (const [key, info] of Object.entries(tpl().inputs || {})) {
    if (key === 'script') { body.append(scriptSect(info)); continue; }
    if (INPUT_KINDS[key]) body.append(mediaSect(key, info, INPUT_KINDS[key]));
  }
}

function scriptSect(info) {
  const ta = h('textarea', { class: 'field-in script', placeholder: 'Paste your script. With a voiceover it makes the captions spell everything right. Without one, a computer voice reads it.' });
  ta.value = S.project.script || '';
  const tip = h('div', { class: 'tip warm', hidden: true }, 'Press Re-edit to line the captions up with the new script.');
  const save = debounce(async () => {
    try { await api(`/api/projects/${S.project.id}`, { method: 'PUT', body: { script: ta.value } }); } catch (e) { toast(e.message, true); }
  }, 600);
  ta.addEventListener('input', () => {
    const could = canStart();
    S.project.script = ta.value;
    save();
    if (S.project.words?.length) tip.hidden = false;
    if (could !== canStart()) { renderHeader(); if (!S.project.words?.length) renderCaps(); }
  });
  return h('div', { class: 'sect' }, h('div', { class: 'sect-h' }, h('span', { class: 'lbl' }, info.label || 'Script')), h('p', { class: 'hint' }, info.hint || ''), ta, tip);
}

function pickFiles(spec, after) {
  const inp = h('input', { type: 'file', accept: spec.accept, multiple: !spec.single, hidden: true });
  inp.addEventListener('change', () => { uploadFiles(spec, [...inp.files], after); inp.remove(); });
  document.body.append(inp);
  inp.click();
}
function droppable(el, spec, progressBox) {
  el.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); el.classList.add('over'); } });
  el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove('over'); });
  el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('over'); uploadFiles(spec, [...e.dataTransfer.files], progressBox); });
  return el;
}

function mediaSect(key, info, spec) {
  const p = S.project;
  const required = (S.editor.requires || []).includes(key) && !(key === 'voice' && !p.voice && hasScript());
  const list = spec.single ? (p[key] ? [p[key]] : []) : (p[spec.field] || []);
  const prog = h('div');
  const sect = droppable(h('div', { class: 'sect' }), spec, prog);
  sect.append(h('div', { class: 'sect-h' },
    h('span', { class: 'lbl' }, info.label || key),
    !spec.single && list.length ? h('span', { class: 'cnt' }, list.length) : null,
    required ? (list.length ? h('span', { class: 'have' }, '✓') : h('span', { class: 'need', title: 'Needed' })) : null));
  if (info.hint && !list.length) sect.append(h('p', { class: 'hint' }, info.hint));

  if (key === 'voice' || key === 'music') {
    if (list[0]) sect.append(audioRow(list[0], spec));
    if (key === 'voice') sect.append(voiceStyle());
  } else if (key === 'avatar') {
    if (list[0]) sect.append(h('div', { class: 'row' }, h('img', { class: 'av', src: assetUrl(list[0].file) }), h('span', { class: 'nm' }, list[0].name), removeBtn(spec, list[0])));
  } else if (key === 'sfx') {
    sect.append(h('div', { class: 'chips' }, S.state.builtinSfx.map((x) => h('button', { class: 'chip', title: 'Listen', onclick: () => playSound(`/sfx/${x.id}.wav`) }, h('span', { class: 'pl' }, '▶'), x.name))));
    for (const a of list) sect.append(h('div', { class: 'row' }, h('button', { class: 'ib', title: 'Listen', onclick: () => playSound(assetUrl(a.file)) }, '▶'), h('span', { class: 'nm' }, a.name), removeBtn(spec, a)));
  } else if (list.length) {
    const grid = h('div', { class: key === 'clips' ? 'grid2' : 'grid3' });
    list.forEach((a, i) => grid.append(tile(key, spec, a, i, list.length)));
    sect.append(grid);
  }
  if (!spec.single || !list.length) {
    sect.append(h('div', { class: 'dropline', style: { marginTop: '8px' }, onclick: () => pickFiles(spec, prog) }, h('span', { class: 'plus' }, '+'), list.length ? 'Add more' : `Drop or pick ${spec.single ? 'a file' : 'files'}`));
  } else {
    sect.append(h('div', { class: 'dropline', style: { marginTop: '6px', height: '30px' }, onclick: () => pickFiles(spec, prog) }, 'Replace'));
  }
  sect.append(prog);
  if (key === 'clips') sect.append(backgroundPicker());
  if (key === 'media' && S.editor.autoPictures) sect.append(pictureTools());
  if (key === 'media' && S.plan?.total && !list.some((m) => m.auto)) {
    const want = Math.max(1, Math.round(S.plan.total / 2.2));
    const n = list.length;
    sect.append(h('div', { class: 'tip' + (n < want * 0.6 ? ' warm' : '') }, `About ${want} fit this ${fmt(S.plan.total)} video (one every ~2 s). You have ${n}${n && n < want ? ', so some repeat' : ''}.`));
  }
  return sect;
}

// Built-in backgrounds: one click puts a moving background in.
function backgroundPicker() {
  const cur = (S.project.clips || []).find((c) => c.builtin);
  const pick = async (b, el) => {
    if (busy() || cur?.builtin === b.id) return;
    el.classList.add('wait');
    try { apply(await api(`/api/projects/${S.project.id}/background`, { method: 'POST', body: { background: b.id } })); renderAll(); toast(`Background: ${b.name}`); } catch (e) { toast(e.message, true); el.classList.remove('wait'); }
  };
  return h('div', { class: 'bgs' }, h('p', { class: 'hint' }, (S.project.clips || []).length ? 'Built-in backgrounds' : 'Or click a built-in one. If you add nothing, Auto-edit picks one.'),
    h('div', { class: 'bg-row' }, (S.state.backgrounds || []).map((b) => h('button', { class: cur?.builtin === b.id ? 'on' : '', title: b.name, style: { backgroundImage: `url("/backgrounds/${b.id}.jpg")` }, onclick: (e) => pick(b, e.currentTarget) }, h('span', {}, b.name)))));
}

// Automatic story pictures: on/off switch and the buttons that go with it.
function pictureTools() {
  const media = S.project.media || [];
  const autos = media.filter((m) => m.auto).length, own = media.length - autos;
  const edited = (S.project.words || []).length > 0;
  const inp = h('input', { type: 'checkbox', checked: !!settings().autoPictures });
  inp.addEventListener('change', () => setAutoPictures(inp.checked));
  const btn = (label, mode, title) => h('button', { class: 'b sm line', style: { width: '100%', marginTop: '6px' }, disabled: busy(), title, onclick: () => makePictures(mode, true) }, label);
  return h('div', { class: 'autopics' },
    h('label', { class: 'fld inline' }, h('span', { class: 'lb' }, 'Make pictures when I add none'), h('span', { class: 'sw' }, inp, h('i'))),
    !edited ? null
      : own ? btn(autos ? 'Fill the gaps again' : 'Fill the gaps', 'gaps', 'Keeps your pictures and draws simple ones for the other parts of the story')
        : autos || inp.checked ? btn(autos ? 'Draw them again' : 'Make story pictures', 'auto', 'Draws a simple picture for each part of the story') : null,
    autos ? h('button', { class: 'linkish', onclick: removeAutoPictures }, `Remove the ${autos} automatic picture${autos > 1 ? 's' : ''}`) : null);
}
async function setAutoPictures(on) {
  try {
    apply(await api(`/api/projects/${S.project.id}`, { method: 'PUT', body: { settings: { autoPictures: on } } }));
    if (!on && (S.project.media || []).some((m) => m.auto)) apply(await api(`/api/projects/${S.project.id}/pictures`, { method: 'POST', body: { mode: 'off' } }));
    renderAll();
    if (on && S.project.words?.length && !(S.project.media || []).length) await makePictures('auto');
  } catch (e) { toast(e.message, true); }
}
async function removeAutoPictures() {
  try { apply(await api(`/api/projects/${S.project.id}/pictures`, { method: 'POST', body: { mode: 'off' } })); renderAll(); toast('Automatic pictures removed'); } catch (e) { toast(e.message, true); }
}
// The server decides which picture goes where; this draws each one and adds it to the video.
async function makePictures(mode, clicked = false) {
  const pid = S.project.id;
  if (busy()) return;
  const autos = (S.project.media || []).filter((m) => m.auto).length;
  if (clicked && autos && !confirm('Draw the automatic pictures again? The current automatic ones are replaced. Your own pictures stay.')) return;
  const here = () => S.project?.id === pid;
  S.drawing = { n: 0, total: 0 };
  renderHeader();
  try {
    const plan = await api(`/api/projects/${pid}/pictures`, { method: 'POST', body: { mode } });
    const cast = castFor(pid, plan.cast);
    if (here()) apply(plan);
    S.drawing = { n: 0, total: plan.list.length };
    for (const pic of plan.list) {
      if (!here()) return; // left the page: it carries on when the video is opened again
      renderStatus();
      const blob = await pictureBlob(pic.scene, pic.params, cast);
      const res = await api(`/api/projects/${pid}/upload?kind=media&auto=1&word=${pic.wordI}&name=${encodeURIComponent(`${pic.name}.png`)}`, { method: 'PUT', body: blob });
      if (here()) apply(res);
      S.drawing.n++;
    }
    const res = await api(`/api/projects/${pid}/pictures`, { method: 'POST', body: { mode: 'done' } });
    if (!here()) return;
    apply(res);
    const made = plan.list.length;
    toast(made ? `${made} story picture${made > 1 ? 's' : ''} made. Swap any of them in Media.` : 'Your own pictures already cover the whole video.');
  } catch (e) { toast(`Story pictures: ${e.message}`, true); } finally {
    S.drawing = null;
    if (here()) renderAll();
  }
}

// Voice style presets (the references use a sped-up, higher narration) + built-in Windows voices.
const VOICE_PRESETS = [
  { id: 'normal', label: 'Normal', speed: 1, pitch: 'keep' },
  { id: 'fast', label: 'Faster', speed: 1.15, pitch: 'keep' },
  { id: 'sped', label: 'Sped-up', speed: 1.3, pitch: 'up' },
  { id: 'chip', label: 'Chipmunk', speed: 1.5, pitch: 'up' },
];
function voiceStyle() {
  const s = settings();
  const cur = VOICE_PRESETS.find((p) => Math.abs(p.speed - (s.voiceSpeed || 1)) < 0.01 && (p.speed === 1 || p.pitch === (s.voicePitch || 'keep')));
  const pick = (p) => {
    saveSettings('voiceSpeed', p.speed);
    saveSettings('voicePitch', p.pitch);
    renderBin();
    if (S.tab === 'style') renderInspector();
  };
  return h('div', { class: 'voice-style' },
    h('div', { class: 'vs-h' }, h('span', {}, 'Voice style'), h('span', { class: 'mono' }, `${(s.voiceSpeed || 1).toFixed(2)}× ${s.voicePitch === 'up' && s.voiceSpeed > 1 ? '· higher' : ''}`)),
    h('div', { class: 'seg four' }, VOICE_PRESETS.map((p) => h('button', { class: cur?.id === p.id ? 'on' : '', title: `${p.speed}× speed${p.pitch === 'up' ? ', higher pitch' : ''}`, onclick: () => pick(p) }, p.label))),
    h('button', { class: 'linkish', onclick: ttsDialog }, S.project.voice ? 'Or replace it with a computer voice reading the script' : 'No recording? Make one from the script with a computer voice'));
}

async function ttsDialog() {
  const d = $('#dlg');
  clear(d).append(h('h3', {}, 'Computer voice'), h('p', {}, 'Loading the voices on this PC…'));
  d.showModal();
  let voices = [];
  try { voices = (await api('/api/voices')).voices; } catch (e) { toast(e.message, true); }
  const sel = h('select', { class: 'field-in' }, voices.map((v) => h('option', { value: v.name }, `${v.name.replace(/^Microsoft /, '').replace(/ Desktop$/, '')} · ${v.gender}, ${v.culture}`)));
  const rate = h('input', { type: 'range', class: 'rng', min: -3, max: 5, step: 1, value: 1, style: { '--p': '50%' } });
  const rv = h('span', { class: 'val' }, '+1');
  rate.addEventListener('input', () => { rv.textContent = (rate.value > 0 ? '+' : '') + rate.value; rate.style.setProperty('--p', `${((rate.value - -3) / 8) * 100}%`); });
  const text = h('textarea', { class: 'field-in', rows: 6, placeholder: 'What the voice should say' });
  text.value = S.project.script || '';
  const go = h('button', { class: 'b go' }, 'Make the voiceover');
  go.addEventListener('click', async () => {
    if (!text.value.trim()) { text.focus(); return; }
    go.disabled = true;
    go.textContent = 'Speaking…';
    try {
      if (text.value !== (S.project.script || '')) await api(`/api/projects/${S.project.id}`, { method: 'PUT', body: { script: text.value } });
      apply(await api(`/api/projects/${S.project.id}/tts`, { method: 'POST', body: { voice: sel.value, rate: Number(rate.value), text: text.value } }));
      d.close();
      renderAll();
      toast('Voiceover made. Press Auto-edit to build the video from it.');
    } catch (e) { toast(e.message, true); go.disabled = false; go.textContent = 'Make the voiceover'; }
  });
  clear(d).append(h('h3', {}, 'Computer voice'),
    h('p', {}, voices.length ? 'Uses the voices built into Windows, so nothing leaves this PC. The "Voice style" speed-up is added on top when the video is made.' : 'No English Windows voices were found on this PC.'),
    h('div', { class: 'fld' }, h('div', { class: 'lb' }, 'Voice'), sel),
    h('div', { class: 'fld' }, h('div', { class: 'lb' }, h('span', {}, 'Talking speed'), rv), rate),
    h('div', { class: 'fld' }, h('div', { class: 'lb' }, 'Script'), text),
    S.project.voice ? h('p', { class: 'hint warm' }, 'This replaces the current voiceover, and the captions are made again.') : null,
    h('div', { class: 'acts' }, h('button', { class: 'b quiet', onclick: () => d.close() }, 'Cancel'), voices.length ? go : null));
}

function audioRow(a, spec) {
  const bars = h('div', { class: 'wave' });
  let x = hash(a.name);
  for (let i = 0; i < 34; i++) { x = Math.imul(x ^ (x >>> 13), 1274126177) >>> 0; bars.append(h('i', { style: { height: `${5 + (x % 17)}px` } })); }
  const btn = h('button', { class: 'ib', title: 'Listen' }, '▶');
  btn.addEventListener('click', () => {
    if (sound && sound.dataset.src === a.file && !sound.paused) { sound.pause(); return; }
    playSound(assetUrl(a.file), a.file);
    bars.classList.add('on');
    btn.textContent = '❚❚';
    sound.addEventListener('pause', () => { bars.classList.remove('on'); btn.textContent = '▶'; }, { once: true });
    sound.addEventListener('ended', () => { bars.classList.remove('on'); btn.textContent = '▶'; }, { once: true });
  });
  return h('div', { class: 'row' }, btn, bars, h('span', { class: 'mono' }, fmt(a.duration)), removeBtn(spec, a));
}

function removeBtn(spec, a, cls = 'ib') {
  return h('button', { class: cls, title: `Remove ${a.name}`, onclick: async (e) => {
    e.stopPropagation();
    if (!confirm(`Remove "${a.name}" from this video?`)) return;
    try { apply(await api(`/api/projects/${S.project.id}/assets/${spec.kind}/${a.id}`, { method: 'DELETE' })); renderAll(); } catch (err) { toast(err.message, true); }
  } }, '✕');
}

// Swap one picture for a file of yours. It keeps its place in the video.
function replacePicture(a) {
  const inp = h('input', { type: 'file', accept: 'image/*,video/*', hidden: true });
  inp.addEventListener('change', async () => {
    const f = inp.files[0];
    inp.remove();
    if (!f) return;
    try { apply(await upload('media', f, () => {}, `&replace=${a.id}`)); renderAll(); toast('Picture replaced'); } catch (e) { toast(e.message, true); }
  });
  document.body.append(inp);
  inp.click();
}
function tile(key, spec, a, i, count) {
  const img = a.thumb ? fileUrl(a.thumb) : (a.kind === 'image' || key === 'images') ? assetUrl(a.file) : null;
  const move = async (dir) => {
    const list = [...S.project[spec.field]];
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    try { apply(await api(`/api/projects/${S.project.id}`, { method: 'PUT', body: { [spec.order]: list.map((x) => x.id) } })); renderAll(); } catch (e) { toast(e.message, true); }
  };
  return h('div', { class: 'tile' + (key === 'clips' ? '' : ' sq'), style: { backgroundImage: img ? `url("${img}")` : null }, title: a.name },
    spec.order ? h('span', { class: 'ord' }, i + 1) : null,
    a.duration ? h('span', { class: 'dur' }, fmt(a.duration)) : null,
    a.kind === 'video' && key === 'media' ? h('span', { class: 'vid' }, '▶ clip') : null,
    a.auto && key === 'media' ? h('span', { class: 'vid' }, 'auto') : null,
    h('span', { class: 'nm' }, a.name),
    h('div', { class: 'acts' },
      key === 'media' ? h('button', { class: 'ib dark', title: 'Replace with your own picture', onclick: () => replacePicture(a) }, '⇄') : null,
      spec.order && !a.auto && i > 0 ? h('button', { class: 'ib dark', title: 'Earlier', onclick: () => move(-1) }, '←') : null,
      spec.order && !a.auto && i < count - 1 ? h('button', { class: 'ib dark', title: 'Later', onclick: () => move(1) }, '→') : null,
      removeBtn(spec, a, 'ib dark')));
}

function upload(kind, file, onProgress, extra = '') {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('PUT', `/api/projects/${S.project.id}/upload?kind=${kind}&name=${encodeURIComponent(file.name)}${extra}`);
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.onload = () => {
      let j;
      try { j = JSON.parse(x.responseText); } catch { j = { error: x.responseText }; }
      if (x.status < 300) resolve(j); else reject(new Error(j.error || 'Upload failed'));
    };
    x.onerror = () => reject(new Error('Upload failed'));
    x.send(file);
  });
}
async function uploadFiles(spec, files, progressBox) {
  if (!files.length) return;
  if (spec.single) files = files.slice(0, 1);
  const autosBefore = (S.project.media || []).filter((m) => m.auto).length;
  for (const f of files) {
    const bar = h('i');
    const row = h('div', { class: 'upl' }, `Adding ${f.name}`, h('div', { class: 'bar' }, bar));
    progressBox?.append(row);
    try { apply(await upload(spec.kind, f, (p) => { bar.style.width = `${Math.round(p * 100)}%`; })); } catch (e) { toast(e.message, true); }
    row.remove();
  }
  renderAll();
  if (spec.kind !== 'media' || !autosBefore) return;
  if (S.project.picsMode === 'gaps') await makePictures('gaps');
  else if (!(S.project.media || []).some((m) => m.auto)) toast('Using only your pictures now. "Fill the gaps" adds automatic ones for the rest.');
}

let sound;
function playSound(src, tag) {
  if (sound) sound.pause();
  sound = new Audio(src);
  sound.dataset.src = tag || src;
  sound.play().catch(() => {});
}

function memesPane(body) {
  const s = settings();
  const prog = h('div');
  const uploadLib = async (files) => {
    for (const f of files) {
      const bar = h('i');
      const row = h('div', { class: 'upl' }, `Adding ${f.name}`, h('div', { class: 'bar' }, bar));
      prog.append(row);
      try {
        const res = await new Promise((resolve, reject) => {
          const x = new XMLHttpRequest();
          x.open('PUT', `/api/library/upload?name=${encodeURIComponent(f.name)}`);
          x.upload.onprogress = (e) => e.lengthComputable && (bar.style.width = `${Math.round((e.loaded / e.total) * 100)}%`);
          x.onload = () => { let j; try { j = JSON.parse(x.responseText); } catch { j = { error: x.responseText }; } x.status < 300 ? resolve(j) : reject(new Error(j.error || 'Upload failed')); };
          x.onerror = () => reject(new Error('Upload failed'));
          x.send(f);
        });
        S.library = res.items;
      } catch (e) { toast(e.message, true); }
      row.remove();
    }
    renderBin();
  };
  const pick = () => {
    const inp = h('input', { type: 'file', accept: 'image/*,video/mp4,video/webm,.gif', multiple: true, hidden: true });
    inp.addEventListener('change', () => { uploadLib([...inp.files]); inp.remove(); });
    document.body.append(inp);
    inp.click();
  };
  const sect = h('div', { class: 'sect' });
  sect.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); sect.classList.add('over'); } });
  sect.addEventListener('dragleave', (e) => { if (!sect.contains(e.relatedTarget)) sect.classList.remove('over'); });
  sect.addEventListener('drop', (e) => { e.preventDefault(); sect.classList.remove('over'); uploadLib([...e.dataTransfer.files]); });
  const autoInp = h('input', { type: 'checkbox', checked: !!s.autoMemes });
  autoInp.addEventListener('change', async () => {
    try {
      await api(`/api/projects/${S.project.id}`, { method: 'PUT', body: { settings: { autoMemes: autoInp.checked } } });
      S.project.settings = { ...S.project.settings, autoMemes: autoInp.checked };
      if (S.project.words?.length) await placeMemes(); else renderBin();
    } catch (e) { toast(e.message, true); }
  });
  sect.append(h('div', { class: 'sect-h' }, h('span', { class: 'lbl' }, 'Meme & GIF library'), h('span', { class: 'cnt' }, S.library.length)),
    h('p', { class: 'hint' }, 'Shared by all your videos. When the voice says a tag, that meme pops up. Name files after what they mean (e.g. "bruh.gif") or edit the tags.'),
    h('label', { class: 'fld inline', style: { margin: '4px 0 8px' } }, h('span', { class: 'lb' }, 'Auto memes in this video'), h('span', { class: 'sw' }, autoInp, h('i'))),
    S.project.words?.length && s.autoMemes ? h('button', { class: 'b sm line', style: { width: '100%', marginBottom: '8px' }, onclick: placeMemes }, 'Place memes again') : null);
  const q = h('input', { class: 'field-in', placeholder: 'Find by tag', value: S.libFilter });
  q.addEventListener('input', () => { S.libFilter = q.value; draw(); });
  const grid = h('div', { class: 'lib' });
  const used = new Set((S.plan?.memes || []).map((m) => m.id));
  const draw = () => {
    clear(grid);
    const f = S.libFilter.trim().toLowerCase();
    for (const m of S.library.filter((x) => !f || x.name.toLowerCase().includes(f) || (x.tags || []).some((t) => t.includes(f)))) {
      grid.append(h('div', { class: 'lt' + (used.has(m.id) ? ' used' : ''), title: `${m.name}\nTags: ${(m.tags || []).join(', ') || 'none'}`, onclick: () => memeDialog(m) },
        m.kind === 'video' && m.thumb ? h('img', { src: libUrl(m.thumb) }) : m.kind === 'video' ? h('span', { class: 'ph' }, '▶') : h('img', { src: libUrl('files/' + m.file), loading: 'lazy' }),
        m.kind !== 'image' ? h('span', { class: 'kd' }, m.kind === 'gif' ? 'GIF' : 'CLIP') : null,
        h('span', { class: 'tg' }, (m.tags || [])[0] || 'no tags')));
    }
    if (!grid.children.length) grid.append(h('div', { class: 'hint', style: { gridColumn: '1 / -1' } }, 'Nothing matches.'));
  };
  draw();
  sect.append(q, grid, h('div', { class: 'dropline', style: { marginTop: '8px' }, onclick: pick }, h('span', { class: 'plus' }, '+'), 'Add memes, GIFs or short clips'), prog,
    h('p', { class: 'hint', style: { marginTop: '10px' } }, 'Only add memes you\'re allowed to use. The starter stickers were made here and are yours to use.'));
  body.append(sect);
}

async function placeMemes() {
  try { apply(await api(`/api/projects/${S.project.id}/automemes`, { method: 'POST' })); renderAll(); toast(settings().autoMemes ? `${S.plan?.memes?.length || 0} memes placed` : 'Auto memes off'); } catch (e) { toast(e.message, true); }
}

function memeDialog(m) {
  const d = $('#dlg');
  const tags = h('input', { class: 'field-in', value: (m.tags || []).join(', ') });
  const save = async () => {
    try { S.library = (await api(`/api/library/${m.id}`, { method: 'PATCH', body: { tags: tags.value } })).items; d.close(); renderBin(); toast('Tags saved. Use "Place memes again" to use them.'); } catch (e) { toast(e.message, true); }
  };
  const del = async () => {
    if (!confirm(`Remove "${m.name}" from the library? Videos that use it won't show it any more.`)) return;
    try { S.library = (await api(`/api/library/${m.id}`, { method: 'DELETE' })).items; d.close(); apply(await api(`/api/projects/${S.project.id}`)); renderAll(); } catch (e) { toast(e.message, true); }
  };
  tags.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
  clear(d).append(h('h3', {}, m.name),
    h('div', { class: 'meme-big' }, m.kind === 'video' ? h('video', { src: libUrl('files/' + m.file), autoplay: true, loop: true, muted: true, playsinline: true }) : h('img', { src: libUrl('files/' + m.file) })),
    h('div', { class: 'fld' }, h('div', { class: 'lb' }, 'Tags: words or phrases that trigger it, separated by commas'), tags),
    S.sel != null ? h('button', { class: 'b sm line', onclick: () => { d.close(); editWord(S.sel, (w) => { w.fx = { ...w.fx, meme: m.id, memeUser: true }; }); } }, `Put it on "${S.project.words[S.sel].text}"`) : null,
    h('div', { class: 'acts' }, h('button', { class: 'b quiet danger', onclick: del }, 'Remove'), h('span', { style: { flex: 1 } }), h('button', { class: 'b quiet', onclick: () => d.close() }, 'Cancel'), h('button', { class: 'b go', onclick: save }, 'Save')));
  d.showModal();
}

function exportsPane(body) {
  const renders = S.project.renders || [];
  if (!renders.length) {
    body.append(h('div', { class: 'hint', style: { padding: '20px 6px', color: 'var(--faint)' } }, 'Nothing exported yet. Use Draft for a fast check, or Export video for the final file.'));
    return;
  }
  body.append(h('div', { style: { display: 'flex', justifyContent: 'flex-end', margin: '0 0 6px' } },
    h('button', { class: 'b sm quiet', onclick: () => api(`/api/projects/${S.project.id}/reveal`, { method: 'POST' }).catch((e) => toast(e.message, true)) }, 'Open folder')));
  for (const r of renders) {
    const nm = r.file.split('/').pop();
    body.append(h('div', { class: 'exp' + (S.stage === 'result' && S.result === r.file ? ' on' : ''), onclick: () => { S.stage = 'result'; S.result = r.file; renderStage(); renderBin(); } },
      h('div', { class: 'cv' + (r.draft ? '' : ' final') }, r.draft ? '◐' : '★'),
      h('div', { class: 'grow' }, h('div', { class: 'nm', title: nm }, r.draft ? 'Draft' : 'Final video'), h('div', { class: 'sub' }, `${fmt(r.duration)} · ${r.at ? ago(r.at) : nm}`)),
      h('a', { class: 'ib', href: fileUrl(r.file), download: nm, title: 'Save a copy', onclick: (e) => e.stopPropagation() }, '⬇')));
  }
}

// ================================================================== stage (live preview / exported video)
const P = { audio: null, playing: false, raf: 0, out: 0, bgClip: null, cardMedia: null, livePhrase: -1, liveWord: -1 };

function renderStage() {
  const box = clear($('#stage'));
  P.bgClip = null;
  P.cardMedia = null;
  P.livePhrase = -1;
  const renders = S.project.renders || [];
  if (S.stage === 'result' && !renders.some((r) => r.file === S.result)) S.stage = 'live';
  const top = h('div', { class: 'stage-top' }, h('span', { class: 'eyebrow' }, S.stage === 'result' ? 'Exported' : 'Live preview'),
    renders.length ? h('div', { class: 'seg', style: { width: '150px' } },
      h('button', { class: S.stage === 'live' ? 'on' : '', onclick: () => { S.stage = 'live'; renderStage(); renderBin(); } }, 'Live'),
      h('button', { class: S.stage === 'result' ? 'on' : '', onclick: () => { S.stage = 'result'; S.result = S.result || renders[0].file; stopPlayback(); renderStage(); renderBin(); } }, 'Export')) : null);
  box.append(top);
  if (S.stage === 'result') {
    stopPlayback();
    const r = renders.find((x) => x.file === S.result);
    box.append(h('div', { class: 'phone' + (isWide() ? ' wide' : '') }, h('video', { class: 'result', src: fileUrl(r.file), controls: true, preload: 'metadata' })),
      h('div', { class: 'transport', style: { justifyContent: 'center' } },
        h('a', { class: 'b go sm', href: fileUrl(r.file), download: r.file.split('/').pop() }, '⬇ Save video'),
        h('button', { class: 'b sm quiet', onclick: () => api(`/api/projects/${S.project.id}/reveal`, { method: 'POST' }).catch((e) => toast(e.message, true)) }, 'Open folder')));
    return;
  }
  const s = settings();
  const hasClip = (S.project.clips || []).length > 0;
  box.append(h('div', { class: 'phone' + (isWide() ? ' wide' : ''), id: 'phone' },
    hasClip ? h('video', { class: 'pv-bg' + (s.fit === 'blur' ? ' fit' : ''), id: 'pvBg', muted: true, playsinline: true, preload: 'auto' }) : h('div', { class: 'pv-empty' }, 'Your gameplay plays here'),
    h('img', { class: 'pv-card', id: 'pvCardImg', hidden: true }),
    h('video', { class: 'pv-card', id: 'pvCardVid', muted: true, playsinline: true, hidden: true }),
    h('img', { class: 'pv-pop', id: 'pvPop', hidden: true }),
    h('div', { class: 'pv-mark', id: 'pvMark', hidden: true }),
    h('img', { class: 'pv-meme', id: 'pvMemeImg', hidden: true }),
    h('video', { class: 'pv-meme', id: 'pvMemeVid', muted: true, loop: true, playsinline: true, hidden: true }),
    h('div', { class: 'pv-num', id: 'pvNum', hidden: true }),
    S.project.avatar ? h('img', { class: 'pv-avatar', id: 'pvAvatar', src: assetUrl(S.project.avatar.file) }) : null,
    h('div', { class: 'pv-cap', id: 'pvCap' }),
    h('div', { class: 'pv-emoji', id: 'pvEmoji' })));
  const total = S.plan?.total || 0;
  const scrub = h('input', { type: 'range', class: 'rng', id: 'scrub', min: 0, max: total || 1, step: 0.01, value: P.out, disabled: !total });
  scrub.addEventListener('input', () => seekOut(Number(scrub.value)));
  box.append(h('div', { class: 'transport' },
    h('button', { class: 'play', id: 'playBtn', disabled: !total, title: 'Play the edit (Space)', onclick: togglePlay }, P.playing ? '❚❚' : '▶'),
    scrub,
    h('span', { class: 'mono', id: 'pvTime' }, `${fmt(P.out)} / ${fmt(total)}`)));
  const bg = $('#pvBg');
  if (bg) bg.addEventListener('loadeddata', () => renderPreviewFrame(), { once: true });
  // Placing a red circle / arrow: click on the story card.
  $('#phone').addEventListener('click', (e) => {
    if (S.placing == null) return;
    const el = [$('#pvCardImg'), $('#pvCardVid')].find((x) => x && !x.hidden);
    if (!el) { toast('Move to a moment where the story card shows, then click on it.', true); return; }
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    if (x < -0.05 || x > 1.05 || y < -0.05 || y > 1.05) { toast('Click on the story card.', true); return; }
    const i = S.placing;
    S.placing = null;
    $('#phone').classList.remove('placing');
    editWord(i, (w) => { w.fx = { ...w.fx, mark: { ...(w.fx.mark || { type: 'circle' }), x: +Math.max(0, Math.min(1, x)).toFixed(3), y: +Math.max(0, Math.min(1, y)).toFixed(3) } }; });
  });
  if (S.placing != null) $('#phone').classList.add('placing');
  renderPreviewFrame(P.out);
}

// ================================================================== time mapping (voice <-> output)
// The voice can be sped up (plan.speed), and story clips with their own sound sit in gaps between stretches.
const speed = () => S.plan?.speed || 1;
function voiceToOut(t) {
  for (const g of S.plan?.segs || []) if (t >= g.a - 0.001 && t <= g.b + 0.001) return g.outStart + (Math.min(t, g.b) - g.a) / speed();
  return null;
}
function outToVoice(o) {
  const segs = S.plan?.segs || [];
  for (const g of segs) if (o >= g.outStart && o < g.outEnd) return g.a + (o - g.outStart) * speed();
  const next = segs.find((g) => g.outStart >= o);
  return next ? next.a : segs.length ? segs[segs.length - 1].b : null;
}
const insertAt = (o) => (S.plan?.inserts || []).find((x) => o >= x.start - 0.001 && o < x.end);
function segOfVoice(t) {
  const segs = S.plan?.segs || [];
  for (let i = 0; i < segs.length; i++) if (t >= segs[i].a - 0.001 && t <= segs[i].b + 0.001) return i;
  return -1;
}

// ================================================================== captions list (center)
function onboarding() {
  const p = S.project;
  const inputs = tpl().inputs || {};
  const job = busy() && S.job.kind === 'Auto-edit' ? S.job : null;
  const items = ['voice', 'script', 'clips', 'media'].filter((k) => inputs[k]).map((k) => {
    if (k === 'script') {
      if (p.voice) return null;
      return h('div', { class: 'need-item' + (hasScript() ? ' done' : ''), onclick: () => { if (S.bin !== 'media') { S.bin = 'media'; renderBin(); } const t = $('#bin .script'); t?.scrollIntoView({ block: 'center' }); t?.focus(); } },
        h('div', { class: 'k' }, 'Or just a script'), h('div', { class: 'v' }, hasScript() ? 'A computer voice will read it' : 'No recording? Paste a script and a computer voice reads it'));
    }
    const spec = INPUT_KINDS[k];
    const n = spec.single ? (p[k] ? 1 : 0) : (p[spec.field] || []).length;
    const value = k === 'voice' ? (p.voice ? `${fmt(p.voice.duration)} narration` : 'Your narration — MP3, WAV, or an AI voice')
      : k === 'clips' ? (n ? `${n} clip${n > 1 ? 's' : ''}` : 'Your footage, or leave it empty for a built-in background')
        : (n ? `${n} picture${n > 1 ? 's' : ''} / clip${n > 1 ? 's' : ''}` : S.editor.autoPictures && settings().autoPictures ? 'Yours, or leave it empty and they\'re drawn for you' : 'Screenshots and clips about the story (optional)');
    const el = h('div', { class: 'need-item' + (n ? ' done' : ''), onclick: () => pickFiles(spec, null) },
      h('div', { class: 'k' }, inputs[k].label || k), h('div', { class: 'v' }, value));
    return droppable(el, spec, null);
  });
  return h('div', { class: 'onboard' },
    h('div', { class: 'eyebrow' }, 'Start here'),
    h('h2', {}, job ? 'Editing your video…' : 'Add a voiceover or a script, then Auto-edit'),
    h('p', {}, job ? job.message : 'It writes down every word, cuts the pauses, times your pictures to what you say, and adds the captions. You can change anything after.'),
    job ? h('div', { class: 'big-prog' }, h('i', { style: { width: `${Math.round((job.progress || 0) * 100)}%` } })) : h('div', { class: 'need-list' }, items),
    job ? null : h('div', {}, h('button', { class: 'b go lg', disabled: !canStart() || busy(), onclick: analyze }, '⚡ Auto-edit'),
      !canStart() ? h('span', { style: { color: 'var(--faint)', marginLeft: '12px', fontSize: '12px' } }, 'Needs a voiceover or a script.') : null));
}

function captionRows() {
  const words = S.project.words || [];
  const phrases = S.plan?.phrases || [];
  const byFirst = new Map(phrases.map((ph, k) => [ph.first, k]));
  const rows = [];
  let cur = null;
  for (const w of words) {
    if (byFirst.has(w.i) || !cur) { cur = { phrase: byFirst.has(w.i) ? byFirst.get(w.i) : null, words: [], cards: [] }; rows.push(cur); }
    cur.words.push(w);
  }
  if (isCard()) {
    const media = S.project.media || [];
    for (const c of S.plan?.cards || []) {
      // the row whose words are playing when this card appears
      let row = rows[0];
      for (const r of rows) { const ph = phrases[r.phrase]; if (ph && ph.start <= c.start + 0.02) row = r; }
      row?.cards.push({ ...c, media: media.find((m) => m.id === c.mediaId) });
    }
  }
  return rows;
}

function renderCaps() {
  const box = $('#caps');
  const keep = box.querySelector('.caps-list')?.scrollTop || 0;
  clear(box);
  const words = S.project.words || [];
  if (!words.length) { box.append(onboarding()); return; }
  const s = settings();
  const phrases = S.plan?.phrases || [];
  box.append(h('div', { class: 'panel-head' }, h('span', { class: 'eyebrow' }, `Captions · ${phrases.length}`),
    h('span', { style: { color: 'var(--faint)', fontSize: '11.5px' } }, 'Click a word to edit it')));
  const list = h('div', { class: 'caps-list', id: 'capsList' });
  let prevSeg = null;
  captionRows().forEach((r) => {
    const kept = r.words.filter((w) => !w.cut);
    const seg = kept.length ? segOfVoice(kept[0].start) : prevSeg;
    if (prevSeg != null && seg !== prevSeg && seg >= 0) list.append(h('div', { class: 'cut-gap' }, '✂ pause cut'));
    if (kept.length) prevSeg = segOfVoice(kept[kept.length - 1].start);
    for (const c of r.cards) {
      const firstWord = r.words[0];
      list.append(h('div', { class: 'card-in', title: 'Change this story card', onclick: () => selectWord(firstWord.i, { focus: 'card' }) },
        c.media ? h('img', { src: c.media.thumb ? fileUrl(c.media.thumb) : assetUrl(c.media.file) }) : null,
        h('span', {}, `${c.forced ? '📌 ' : ''}${c.media?.name || 'Card'}`)));
    }
    const hidden = r.words.find((w) => w.fx?.card === 'none');
    if (hidden && isCard()) list.append(h('div', { class: 'card-in hide', onclick: () => selectWord(hidden.i, { focus: 'card' }) }, h('span', {}, 'Card hidden here')));
    const ph = phrases[r.phrase];
    const line = h('div', { class: 'ws-line' });
    for (const w of r.words) {
      const f = w.fx || {};
      const marks = [f.sfx ? '🔊' : '', f.image ? '🖼' : '', f.clip ? '🎬' : '', f.meme && f.meme !== 'none' ? '🤣' : '', f.mark ? '⭕' : '', f.pop === true ? '💥' : ''].join('');
      const cls = ['wd', w.cut && 'cut', f.emph && 'emph', f.zoom && f.zoom !== 'none' && 'zoom', S.sel === w.i && 'sel'].filter(Boolean).join(' ');
      line.append(h('span', { class: cls, 'data-i': w.i, onclick: () => selectWord(w.i) }, w.text, marks ? h('sup', {}, marks) : null), ' ');
    }
    const showEmoji = s.emoji && fx('emoji');
    list.append(h('div', { class: 'cap', 'data-ph': r.phrase ?? '' },
      h('span', { class: 'tm' }, ph ? fmt(ph.start) : ''),
      showEmoji && ph ? h('button', { class: 'em' + (ph.emoji ? '' : ' none'), title: 'Emoji for this caption', onclick: () => selectWord(ph.first, { focus: 'emoji' }) }, ph.emoji || '∅') : h('span'),
      line));
    for (const w of r.words) {
      const ins = w.fx?.insert && (S.plan?.inserts || []).find((x) => x.wordI === w.i);
      if (!ins) continue;
      const m = (S.project.media || []).find((x) => x.id === ins.mediaId);
      list.append(h('div', { class: 'card-in ins', title: 'Change this clip', onclick: () => selectWord(w.i, { focus: 'insert' }) },
        m?.thumb ? h('img', { src: fileUrl(m.thumb) }) : null, h('span', {}, `🔊 ${m?.name || 'Clip'} plays with its sound · ${fmt(ins.d)}`)));
    }
  });
  box.append(list);
  list.scrollTop = keep;
}

// ================================================================== selection + word edits
function selectWord(i, { focus = null, seek = true } = {}) {
  const w = S.project.words?.[i];
  if (!w) return;
  S.sel = i;
  S.tab = 'word';
  $$('.wd.sel').forEach((x) => x.classList.remove('sel'));
  const el = $(`.wd[data-i="${i}"]`);
  el?.classList.add('sel');
  el?.scrollIntoView({ block: 'nearest' });
  renderInspector(focus);
  if (seek && !P.playing) {
    const out = voiceToOut(w.start);
    if (out != null) renderPreviewFrame(out, w.start);
  }
}
function deselect() {
  S.sel = null;
  S.tab = 'style';
  $$('.wd.sel').forEach((x) => x.classList.remove('sel'));
  renderInspector();
}

function editWord(i, change) {
  change(S.project.words[i]);
  S.editSeq++;
  saveWords();
  renderCaps();
  renderInspector();
}
const saveWords = debounce(async () => {
  const seq = S.editSeq;
  const words = S.project.words.map((w) => ({ text: w.text, cut: !!w.cut, userCut: !!w.userCut, fx: w.fx }));
  try {
    const res = await api(`/api/projects/${S.project.id}`, { method: 'PUT', body: { words } });
    S.plan = res.plan;
    if (seq === S.editSeq) S.project.words = res.project.words;
    renderCaps();
    renderDock();
    renderStatus();
    renderPreviewFrame();
  } catch (e) { toast(e.message, true); }
}, 300);

// ================================================================== inspector
function renderInspector(focus) {
  const box = $('#insp');
  const body0 = box.querySelector('.insp-body');
  const keep = body0 && box.dataset.tab === S.tab ? body0.scrollTop : 0;
  clear(box);
  box.dataset.tab = S.tab;
  const hasSel = S.sel != null && S.project.words?.[S.sel];
  if (S.tab === 'word' && !hasSel) S.tab = 'style';
  box.append(h('div', { class: 'tabs' },
    h('button', { class: S.tab === 'style' ? 'on' : '', onclick: () => { S.tab = 'style'; renderInspector(); } }, 'Style'),
    h('button', { class: S.tab === 'word' ? 'on' : '', disabled: !hasSel, style: { opacity: hasSel ? null : '.4' }, onclick: () => { if (hasSel) { S.tab = 'word'; renderInspector(); } } }, 'Word')));
  const body = h('div', { class: 'insp-body' });
  box.append(body);
  if (S.tab === 'word') wordPane(body, focus); else stylePane(body);
  body.scrollTop = keep;
  if (focus) body.querySelector(`[data-sec="${focus}"]`)?.scrollIntoView({ block: 'nearest' });
}

function stylePane(body) {
  const t = tpl();
  const sel = h('select', { class: 'field-in' }, S.state.templates.map((x) => h('option', { value: x.id }, x.name)));
  sel.value = S.project.template;
  sel.addEventListener('change', () => switchTemplate(sel.value, sel));
  body.append(h('div', { class: 'tpl-box' }, h('span', { class: 'eyebrow' }, 'Template'), sel, t.description ? h('div', { class: 'd' }, t.description) : null,
    h('button', { class: 'b sm line', onclick: saveAsTemplateDialog }, 'Save this style as a new template')));
  if (S.rerunPending && S.project.words?.length) {
    body.append(h('div', { class: 'redo' }, h('span', {}, 'Auto-effect settings changed. Apply them to this video?'), h('button', { class: 'b sm', onclick: redoAuto }, 'Apply')));
  }
  const groups = [];
  for (const f of t.settings || []) {
    let g = groups.find((x) => x.name === (f.group || 'Settings'));
    if (!g) groups.push(g = { name: f.group || 'Settings', fields: [] });
    g.fields.push(f);
  }
  if (!S.openGroups) S.openGroups = new Set(groups.slice(0, 2).map((g) => g.name));
  for (const g of groups) {
    const el = h('div', { class: 'grp' + (S.openGroups.has(g.name) ? ' open' : '') },
      h('button', { onclick: () => { el.classList.toggle('open'); S.openGroups[el.classList.contains('open') ? 'add' : 'delete'](g.name); } }, g.name),
      h('div', { class: 'fields' }, g.fields.map(fieldControl)));
    body.append(el);
  }
}

const saveSettings = (() => {
  let pending = {};
  const flush = debounce(async () => {
    const body = { settings: pending };
    const keys = Object.keys(pending);
    pending = {};
    try {
      const res = await api(`/api/projects/${S.project.id}`, { method: 'PUT', body });
      S.project.settings = res.project.settings;
      if (keys.includes('removeFillers')) S.project.words = res.project.words;
      S.plan = res.plan;
      S.editor = res.editor || S.editor;
      if (keys.some((k) => ['aspect', 'layout', 'fit'].includes(k))) renderCenter(); else { renderCaps(); renderPreviewFrame(); }
      renderDock();
      renderStatus();
      if (keys.some((k) => ['layout', 'emoji'].includes(k))) renderInspector();
    } catch (e) { toast(e.message, true); }
  }, 300);
  return (key, value) => { pending[key] = value; S.project.settings = { ...S.project.settings, [key]: value }; renderPreviewFrame(); flush(); };
})();

function fieldControl(f) {
  const v = settings()[f.key];
  const change = (val) => {
    if (f.key === 'autoPictures') { setAutoPictures(val); return; }
    saveSettings(f.key, val);
    if (f.rerun && S.project.words?.length && !S.rerunPending) { S.rerunPending = true; setTimeout(() => renderInspector(), 350); }
  };
  if (f.type === 'toggle') {
    const inp = h('input', { type: 'checkbox', checked: !!v });
    inp.addEventListener('change', () => change(inp.checked));
    return h('label', { class: 'fld inline' }, h('span', { class: 'lb' }, f.label), h('span', { class: 'sw' }, inp, h('i')));
  }
  if (f.type === 'range') {
    const show = (x) => (f.pct ? `${Math.round(x * 100)}%` : `${Number(x).toFixed(f.step < 0.1 ? 2 : f.step < 1 ? 1 : 0)}${f.unit === 'x' ? '×' : f.unit && f.unit !== 'of screen' ? ` ${f.unit}` : ''}`);
    const pct = (x) => `${((x - f.min) / (f.max - f.min)) * 100}%`;
    const cur = v ?? f.min;
    const val = h('span', { class: 'val' }, show(cur));
    const inp = h('input', { type: 'range', class: 'rng', min: f.min, max: f.max, step: f.step, value: cur, style: { '--p': pct(cur) } });
    inp.addEventListener('input', () => { const x = Number(inp.value); val.textContent = show(x); inp.style.setProperty('--p', pct(x)); change(x); });
    return h('div', { class: 'fld' }, h('div', { class: 'lb' }, h('span', {}, f.label), val), inp);
  }
  if (f.type === 'color') {
    const inp = h('input', { type: 'color', value: v || '#ffffff' });
    inp.addEventListener('input', () => change(inp.value));
    return h('label', { class: 'fld inline' }, h('span', { class: 'lb' }, f.label), inp);
  }
  if (f.type === 'sfx') {
    const sel = h('select', { class: 'field-in' }, h('option', { value: '' }, 'None'), sfxOptions());
    sel.value = v || '';
    sel.addEventListener('change', () => { change(sel.value || null); if (sel.value) previewSfx(sel.value); });
    return h('div', { class: 'fld' }, h('div', { class: 'lb' }, f.label), sel);
  }
  const short = (o) => o.label.replace(/\s*\(.*\)$/, '');
  if (f.type === 'select' && !f.allowCustom && f.options?.length <= 3 && f.options.every((o) => short(o).length <= 14)) {
    let segEl;
    const pick = (val) => { change(val); $$('button', segEl).forEach((b) => b.classList.toggle('on', b.dataset.v === String(val))); };
    segEl = h('div', { class: 'seg' }, f.options.map((o) => h('button', { 'data-v': o.value, class: String(v) === String(o.value) ? 'on' : '', onclick: () => pick(o.value) }, short(o))));
    return h('div', { class: 'fld' }, h('div', { class: 'lb' }, f.label), segEl);
  }
  if (f.type === 'select' && f.allowCustom) {
    const id = `dl_${f.key}`;
    const inp = h('input', { class: 'field-in', list: id, value: v || '' });
    inp.addEventListener('change', () => change(inp.value.trim()));
    return h('div', { class: 'fld' }, h('div', { class: 'lb' }, f.label), inp, h('datalist', { id }, (f.options || []).map((o) => h('option', { value: o.value }, o.label))));
  }
  const sel = h('select', { class: 'field-in' }, (f.options || []).map((o) => h('option', { value: o.value }, o.label)));
  sel.value = v ?? '';
  sel.addEventListener('change', () => change(sel.value));
  return h('div', { class: 'fld' }, h('div', { class: 'lb' }, f.label), sel);
}

function sfxOptions() {
  return [...S.state.builtinSfx.map((x) => h('option', { value: x.id }, x.name)), ...(S.project.sfx || []).map((x) => h('option', { value: x.id }, x.name))];
}
function previewSfx(id) {
  const custom = (S.project.sfx || []).find((x) => x.id === id);
  playSound(custom ? assetUrl(custom.file) : `/sfx/${id}.wav`);
}

function wordPane(body, focus) {
  const i = S.sel;
  const w = S.project.words[i];
  const f = w.fx || {};
  const set = (k, v) => editWord(i, (x) => { x.fx = { ...x.fx, [k]: v }; });
  const sec = (id, label, ...kids) => h('div', { class: 'wsec', 'data-sec': id }, h('div', { class: 'lb' }, h('span', {}, label)), kids);
  const words = S.project.words;
  body.append(h('div', { class: 'word-hd' },
    h('button', { class: 'ib', title: 'Previous word (←)', disabled: i === 0, onclick: () => selectWord(i - 1) }, '‹'),
    h('span', { class: 'w' + (w.cut ? ' cut' : '') }, w.text),
    h('button', { class: 'ib', title: 'Next word (→)', disabled: i >= words.length - 1, onclick: () => selectWord(i + 1) }, '›')));
  body.append(h('div', { style: { display: 'flex', gap: '6px', marginBottom: '6px' } },
    h('button', { class: 'b sm go', onclick: () => startPlayback(voiceToOut(w.start) ?? 0) }, '▶ Play from here'),
    h('span', { class: 'mono', style: { color: 'var(--faint)', fontSize: '12px', alignSelf: 'center' } }, `voice ${fmt(w.start)}`)));

  const text = h('input', { class: 'field-in', value: w.text });
  text.addEventListener('change', () => editWord(i, (x) => { x.text = text.value.trim() || x.text; }));
  text.addEventListener('keydown', (e) => { if (e.key === 'Enter') text.blur(); });
  body.append(sec('text', 'Caption spelling', text));

  if (fx('cut')) {
    body.append(sec('cut', 'In the video', segBtns([['keep', 'Keep'], ['cut', 'Cut out']], w.cut ? 'cut' : 'keep', (v) => editWord(i, (x) => { x.cut = v === 'cut'; x.userCut = true; }))));
  }
  if (fx('card') && isCard()) {
    const sel = h('select', { class: 'field-in' }, h('option', { value: '' }, 'Automatic'), h('option', { value: 'none' }, 'Hide the card (gameplay only)'),
      (S.project.media || []).map((m, k) => h('option', { value: m.id }, `${k + 1}. ${m.name}`)));
    sel.value = f.card || '';
    sel.addEventListener('change', () => editWord(i, (x) => { x.fx = { ...x.fx, card: sel.value || null, cardAuto: false }; }));
    body.append(sec('card', 'Story card from this word', sel));
  }
  if (fx('insert')) {
    const vids = (S.project.media || []).filter((m) => m.kind === 'video');
    const sel = h('select', { class: 'field-in' }, h('option', { value: '' }, vids.length ? 'No' : 'No — add story clips in Media first'),
      vids.map((m) => h('option', { value: m.id }, `${m.name} (${fmt(Math.min(m.duration || 0, settings().insertMax || 8))}${m.hasAudio ? '' : ', no sound'})`)));
    sel.value = f.insert || '';
    sel.addEventListener('change', () => set('insert', sel.value || null));
    body.append(sec('insert', 'After this word, play a clip with its own sound', sel,
      h('div', { class: 'hint' }, 'The narration pauses and the captions hide while the clip plays, like showing what someone said.')));
  }
  if (fx('mark') && isCard()) {
    const mk = f.mark;
    const place = () => { S.placing = i; $('#phone')?.classList.add('placing'); const o = voiceToOut(w.start); if (o != null) renderPreviewFrame(o + 0.05); toast('Click on the story card in the preview to place it'); };
    body.append(sec('mark', 'Red circle or arrow on the card',
      segBtns([['none', 'None'], ...(S.editor.markTypes || []).map((m) => [m.id, m.name])], mk?.type || 'none', (v) => {
        if (v === 'none') set('mark', null);
        else { set('mark', { x: 0.5, y: 0.5, ...(mk || {}), type: v }); if (!mk) setTimeout(place, 50); }
      }),
      mk ? h('button', { class: 'b sm line', style: { marginTop: '6px' }, onclick: place }, S.placing === i ? 'Click the card in the preview…' : 'Move it: click on the card') : null));
  }
  if (fx('meme')) {
    const cur = f.meme;
    const grid = h('div', { class: 'lib mini' },
      h('button', { class: 'txt' + (!f.memeUser ? ' on' : ''), title: 'Automatic: chosen from the tags', onclick: () => editWord(i, (x) => { x.fx = { ...x.fx, memeUser: false }; }) }, 'AUTO'),
      h('button', { class: 'txt' + (cur === 'none' ? ' on' : ''), title: 'No meme on this word', onclick: () => editWord(i, (x) => { x.fx = { ...x.fx, meme: 'none', memeUser: true }; }) }, 'NONE'),
      S.library.map((m) => h('button', { class: cur === m.id ? 'on' : '', title: `${m.name} · ${(m.tags || []).join(', ')}`, onclick: () => editWord(i, (x) => { x.fx = { ...x.fx, meme: m.id, memeUser: true }; }) },
        h('img', { src: libUrl(m.kind === 'video' && m.thumb ? m.thumb : 'files/' + m.file), loading: 'lazy' }))));
    const auto = !f.memeUser && cur && cur !== 'none' ? S.library.find((m) => m.id === cur) : null;
    body.append(sec('meme', 'Meme or GIF on this word', auto ? h('div', { class: 'hint' }, `Auto picked: ${auto.name}`) : null, grid,
      h('button', { class: 'linkish', onclick: () => { S.bin = 'memes'; renderBin(); } }, 'Manage the library')));
  }
  if (fx('pop')) {
    body.append(sec('pop', 'Show this word big (like "65%")', segBtns([['auto', 'Auto'], ['yes', 'Big'], ['no', 'Off']], f.pop === true ? 'yes' : f.pop === false ? 'no' : 'auto',
      (v) => set('pop', v === 'yes' ? true : v === 'no' ? false : null)),
    h('div', { class: 'hint' }, 'Auto shows numbers big when "Show numbers big" is on.')));
  }
  if (fx('emoji') && settings().emoji) {
    const cur = f.emoji;
    const grid = h('div', { class: 'emojis' },
      h('button', { class: 'txt' + (!cur ? ' on' : ''), title: 'Automatic', onclick: () => set('emoji', null) }, 'AUTO'),
      h('button', { class: 'txt' + (cur === 'none' ? ' on' : ''), title: 'No emoji', onclick: () => set('emoji', 'none') }, 'NONE'),
      EMOJI_PALETTE.map((e) => h('button', { class: cur === e ? 'on' : '', onclick: () => set('emoji', e) }, e)));
    const custom = h('input', { class: 'field-in', placeholder: 'Any other emoji (Win + .)' });
    custom.addEventListener('change', () => { const e = custom.value.trim(); if (e) set('emoji', [...e].slice(0, 4).join('')); });
    body.append(sec('emoji', 'Emoji under this caption', grid, custom));
  }
  if (fx('zoom')) {
    body.append(sec('zoom', 'Zoom', segBtns((S.editor.zoomTypes || []).map((z) => [z.id, z.name]), f.zoom || 'none', (v) => set('zoom', v))));
  }
  if (fx('sfx')) {
    const sel = h('select', { class: 'field-in' }, h('option', { value: '' }, 'None'), sfxOptions());
    sel.value = f.sfx || '';
    sel.addEventListener('change', () => { set('sfx', sel.value || null); if (sel.value) previewSfx(sel.value); });
    body.append(sec('sfx', 'Sound effect', sel));
  }
  if (fx('image')) {
    const imgs = S.project.images || [];
    const sel = h('select', { class: 'field-in' }, h('option', { value: '' }, imgs.length ? 'None' : 'None — add pop-up images in Media'), imgs.map((m) => h('option', { value: m.id }, m.name)));
    sel.value = f.image || '';
    sel.addEventListener('change', () => set('image', sel.value || null));
    body.append(sec('image', 'Pop-up image', sel));
  }
  if (fx('clip') && !isCard()) {
    const sel = h('select', { class: 'field-in' }, h('option', { value: '' }, 'Automatic'), (S.project.clips || []).map((c, k) => h('option', { value: c.id }, `${k + 1}. ${c.name}`)));
    sel.value = f.clip || '';
    sel.addEventListener('change', () => set('clip', sel.value || null));
    body.append(sec('clip', 'Switch gameplay to', sel));
  }
  if (fx('emph')) {
    body.append(sec('emph', 'Punch word', segBtns([['no', 'Normal'], ['yes', 'Colored']], f.emph ? 'yes' : 'no', (v) => set('emph', v === 'yes'))));
  }
  body.append(h('div', { class: 'keys' },
    h('kbd', {}, 'Space'), ' play / pause · ', h('kbd', {}, '←'), ' ', h('kbd', {}, '→'), ' move between words · ',
    fx('cut') ? [h('kbd', {}, 'Del'), ' cut / keep · '] : null, h('kbd', {}, 'Esc'), ' back to Style'));
}

function segBtns(opts, value, onPick) {
  return h('div', { class: 'seg' }, opts.map(([v, label]) => h('button', { class: v === value ? 'on' : '', onclick: () => onPick(v) }, label)));
}

// ================================================================== timeline dock
function renderDock() {
  const box = clear($('#dock'));
  const pl = S.plan;
  if (!pl?.total) { box.append(h('div', { class: 'dock-empty' }, 'The timeline shows up after Auto-edit.')); return; }
  const T = pl.total;
  const pct = (t) => `${(t / T) * 100}%`;
  add(box, h('div', { class: 'lab' }), h('div', { class: 'lab' }, isCard() ? 'Cards' : 'Shots'), h('div', { class: 'lab' }, 'Captions'), h('div', { class: 'lab' }, 'Effects'));
  const lanes = h('div', { class: 'lanes', id: 'lanes' });
  const ruler = h('div', { class: 'ruler' });
  const step = T > 120 ? 20 : T > 60 ? 10 : T > 24 ? 5 : 2;
  for (let t = 0; t <= T; t += step) ruler.append(h('span', { style: { left: pct(t) } }, t < 60 ? `${t}s` : fmt(t).replace(/\.\d$/, '')));
  const story = h('div', { class: 'lane' });
  if (isCard()) {
    for (const c of pl.cards || []) {
      const m = (S.project.media || []).find((x) => x.id === c.mediaId);
      const img = m ? (m.thumb ? fileUrl(m.thumb) : assetUrl(m.file)) : null;
      story.append(h('div', { class: 'blk' + (c.insert ? ' ins' : c.forced ? ' forced' : ''), title: (c.insert ? '🔊 ' : '') + (m?.name || ''), style: { left: pct(c.start), width: pct(c.end - c.start), backgroundImage: img ? `url("${img}")` : null } }));
    }
  } else {
    for (const sh of pl.shots || []) {
      const c = (S.project.clips || []).find((x) => x.id === sh.clipId);
      story.append(h('div', { class: 'blk', title: c?.name || '', style: { left: pct(sh.outStart), width: pct(sh.outEnd - sh.outStart), backgroundImage: c?.thumb ? `url("${fileUrl(c.thumb)}")` : null } }));
    }
  }
  const caps = h('div', { class: 'lane' });
  const words = S.project.words || [];
  (pl.phrases || []).forEach((ph, k) => {
    const txt = words.filter((w) => w.i >= ph.first && w.i <= ph.last && !w.cut).map((w) => w.text).join(' ');
    caps.append(h('div', { class: 'blk capb', 'data-ph': k, title: txt, style: { left: pct(ph.start), width: pct(Math.max(0.05, ph.end - ph.start)) },
      onclick: (e) => { e.stopPropagation(); selectWord(ph.first); } }, settings().emoji && ph.emoji ? ph.emoji : null, h('span', {}, txt)));
  });
  const efx = h('div', { class: 'lane' });
  for (const z of pl.zooms || []) efx.append(h('div', { class: 'mk zoom', title: `${z.type} zoom`, style: { left: pct(z.start), width: pct(Math.max(0.08, z.end - z.start)) } }));
  for (const m of pl.images || []) efx.append(h('div', { class: 'mk img', title: 'Pop-up image', style: { left: pct(m.start), width: pct(Math.max(0.1, m.end - m.start)) } }));
  for (const m of pl.memes || []) efx.append(h('div', { class: 'mk meme', title: `Meme: ${S.library.find((x) => x.id === m.id)?.name || ''}`, style: { left: pct(m.start), width: pct(Math.max(0.1, m.end - m.start)) } }));
  for (const m of pl.pops || []) efx.append(h('div', { class: 'mk num', title: `Big: ${m.text}`, style: { left: pct(m.start), width: pct(Math.max(0.1, m.end - m.start)) } }));
  for (const m of pl.marks || []) efx.append(h('div', { class: 'mk mark', title: m.type === 'circle' ? 'Red circle' : 'Red arrow', style: { left: pct(m.start), width: pct(Math.max(0.1, m.end - m.start)) } }));
  if (!isCard()) for (const x of pl.inserts || []) story.append(h('div', { class: 'blk ins', title: 'Clip with its own sound', style: { left: pct(x.start), width: pct(x.end - x.start) } }));
  for (const s of pl.sfx || []) efx.append(h('div', { class: 'mk sfx', title: 'Sound', style: { left: pct(s.t) } }));
  lanes.append(ruler, story, caps, efx, h('div', { class: 'playhead', id: 'playhead', style: { left: pct(P.out) } }));
  lanes.addEventListener('click', (e) => {
    const r = lanes.getBoundingClientRect();
    seekOut(Math.max(0, Math.min(T, ((e.clientX - r.left) / r.width) * T)));
  });
  box.append(lanes);
}

// ================================================================== live preview drawing
function renderPreviewFrame(out = P.out, voiceT = null) {
  const pl = S.plan;
  P.out = out || 0;
  const total = pl?.total || 0;
  const t = $('#pvTime');
  if (t) t.textContent = `${fmt(P.out)} / ${fmt(total)}`;
  const scrub = $('#scrub');
  if (scrub && document.activeElement !== scrub) { scrub.value = P.out; scrub.style.setProperty('--p', `${total ? (P.out / total) * 100 : 0}%`); }
  const ph = $('#playhead');
  if (ph && total) ph.style.left = `${(P.out / total) * 100}%`;
  const box = $('#phone');
  if (!box) return;
  const s = settings();
  const W = box.clientWidth || 300;
  const wide = isWide();
  const fullW = wide ? 1920 : 1080;
  const px = (v) => `${(v / fullW) * W}px`;

  // gameplay
  const bg = $('#pvBg');
  const shot = (pl?.shots || []).find((x) => P.out >= x.outStart && P.out < x.outEnd) || (pl?.shots || [])[0];
  const clip = shot ? (S.project.clips || []).find((c) => c.id === shot.clipId) : (S.project.clips || [])[0];
  if (bg && clip) {
    const src = assetUrl(clip.file);
    if (P.bgClip !== src) { bg.src = src; P.bgClip = src; }
    const want = shot ? (shot.srcStart + (P.out - shot.outStart)) % (clip.duration || 1) : 0.5;
    if (!P.playing || Math.abs(bg.currentTime - want) > 0.5) { try { bg.currentTime = want; } catch {} }
    if (P.playing && bg.paused) bg.play().catch(() => {});
    if (!P.playing && !bg.paused) bg.pause();
    const zoom = (pl?.zooms || []).find((z) => P.out >= z.start && P.out < z.end);
    const zs = zoom ? (zoom.type === 'shake' ? s.zoomShake : s.zoomPunch) || 1.15 : 1;
    const jig = zoom?.type === 'shake' ? `translate(${Math.sin(P.out * 37) * 1.5}%, ${Math.cos(P.out * 43) * 1.5}%) ` : '';
    bg.style.transform = `${jig}scale(${zs})`;
  }

  // story card
  const ci = $('#pvCardImg'), cv = $('#pvCardVid');
  const cards = pl?.cards || [];
  const insNow = insertAt(P.out);
  const card = isCard() ? cards.find((c) => P.out >= c.start && P.out < c.end) : insNow ? { mediaId: insNow.mediaId, start: insNow.start, end: insNow.end, srcStart: 0, insert: true } : null;
  const media = card && (S.project.media || []).find((m) => m.id === card.mediaId);
  const fadeD = s.cardFade || 0;
  const cardAlpha = card && fadeD && card.start > 0.01 ? Math.min(1, (P.out - card.start) / fadeD) : 1;
  const place = (el) => {
    Object.assign(el.style, { top: `${s.cardY * 100}%`, maxWidth: `${s.cardWidth * 100}%`, maxHeight: `${s.cardHeight * 100}%`, height: 'auto' });
    el.style.border = s.cardBorder ? `${px(s.cardBorder)} solid white` : 'none';
  };
  if (media && media.kind === 'video') {
    ci.hidden = true;
    cv.hidden = false;
    place(cv);
    cv.style.width = `${s.cardWidth * 100}%`;
    if (!isCard()) Object.assign(cv.style, { top: '50%', maxWidth: '100%', maxHeight: '100%', width: '100%', height: '100%' });
    cv.style.opacity = cardAlpha;
    const loud = !!card.insert && P.playing;
    cv.muted = !loud;
    cv.volume = Math.min(1, s.insertVolume ?? 1);
    const src = assetUrl(media.file);
    if (P.cardMedia !== src) { cv.src = src; P.cardMedia = src; }
    const want = ((card.srcStart || 0) + (P.out - card.start)) % (media.duration || 9999);
    if (!P.playing || Math.abs(cv.currentTime - want) > 0.5) { try { cv.currentTime = want; } catch {} }
    if (P.playing && cv.paused) cv.play().catch(() => {});
    if (!P.playing && !cv.paused) cv.pause();
  } else if (media) {
    cv.hidden = true;
    if (!cv.paused) cv.pause();
    ci.hidden = false;
    place(ci);
    ci.style.width = 'auto';
    ci.style.opacity = cardAlpha;
    const src = assetUrl(media.file);
    if (ci.dataset.src !== src) { ci.src = src; ci.dataset.src = src; }
  } else {
    ci.hidden = true;
    cv.hidden = true;
    if (!cv.paused) cv.pause();
  }

  // pop-up image
  const popEl = $('#pvPop');
  const pop = (pl?.images || []).find((m) => P.out >= m.start && P.out < m.end);
  const popImg = pop && (S.project.images || []).find((x) => x.id === pop.id);
  if (popImg) {
    popEl.hidden = false;
    if (popEl.dataset.src !== popImg.file) { popEl.src = assetUrl(popImg.file); popEl.dataset.src = popImg.file; }
    Object.assign(popEl.style, { top: `${(isCard() ? s.cardY : wide ? 0.45 : 0.36) * 100}%`, maxWidth: wide ? '42%' : '72%', maxHeight: wide ? '55%' : '36%' });
  } else popEl.hidden = true;

  // meme / GIF
  const mi = $('#pvMemeImg'), mv = $('#pvMemeVid');
  const memeK = (pl?.memes || []).findIndex((m) => P.out >= m.start && P.out < m.end);
  const meme = memeK >= 0 ? pl.memes[memeK] : null;
  const item = meme && S.library.find((x) => x.id === meme.id);
  if (item) {
    const el = item.kind === 'video' ? mv : mi;
    (item.kind === 'video' ? mi : mv).hidden = true;
    el.hidden = false;
    const src = libUrl('files/' + item.file);
    if (el.dataset.src !== src) { el.src = src; el.dataset.src = src; }
    let cy = isCard() ? s.cardY : wide ? 0.5 : 0.45, cx = 0.5;
    if (s.memePos === 'low') cy = 0.8;
    if (s.memePos === 'side') { cx = memeK % 2 ? 0.72 : 0.28; cy = 0.78; }
    const side = (s.memeSize || 0.42) * 100;
    Object.assign(el.style, { left: `${cx * 100}%`, top: `${cy * 100}%`, width: `${side}%`, height: 'auto', maxHeight: `${side * (wide ? 1.78 : 0.5625)}%` });
    el.style.opacity = Math.max(0, Math.min(1, (P.out - meme.start) / 0.08, (meme.end - P.out) / 0.12));
    if (item.kind === 'video') { el.muted = !P.playing || !item.hasAudio; if (P.playing && el.paused) el.play().catch(() => {}); }
  } else { mi.hidden = true; mv.hidden = true; if (!mv.paused) mv.pause(); }

  // big number
  const num = $('#pvNum');
  const big = (pl?.pops || []).find((m) => P.out >= m.start && P.out < m.end);
  if (big) {
    num.hidden = false;
    num.textContent = big.text;
    const age = P.out - big.start;
    const k = age < 0.11 ? 0.3 + (1.18 - 0.3) * (age / 0.11) : age < 0.21 ? 1.18 - 0.18 * ((age - 0.11) / 0.1) : 1;
    const base = (wide ? 150 : 200) * (s.popSize || 1);
    Object.assign(num.style, { top: `${(isCard() ? s.cardY : 0.45) * 100}%`, fontSize: px(base), color: s.popColor || '#FFE11A', webkitTextStroke: `${px(base * 0.15)} black`,
      transform: `translate(-50%, -50%) rotate(${pl.pops.indexOf(big) % 2 ? -4 : 4}deg) scale(${k})`, opacity: Math.max(0, Math.min(1, (big.end - P.out) / 0.12)) });
  } else num.hidden = true;

  // red circle / arrow, placed on the card
  const markEl = $('#pvMark');
  const mk = (pl?.marks || []).find((m) => P.out >= m.start && P.out < m.end);
  const cardEl = [ci, cv].find((x) => !x.hidden);
  if (mk && cardEl && box.offsetWidth) {
    const r = cardEl.getBoundingClientRect(), b = box.getBoundingClientRect();
    const x = r.left - b.left + mk.x * r.width, y = r.top - b.top + mk.y * r.height;
    const size = W * (mk.type === 'circle' ? 0.22 : 0.2) * (s.markSize || 1);
    const tall = mk.type === 'circle' ? size : size / 2;
    markEl.hidden = false;
    markEl.className = 'pv-mark ' + mk.type;
    Object.assign(markEl.style, { width: `${size}px`, height: `${tall}px`, top: `${y - tall / 2}px`,
      left: `${mk.type === 'circle' ? x - size / 2 : mk.type === 'arrow-l' ? x : x - size}px` });
    if (markEl.dataset.t !== mk.type) {
      markEl.dataset.t = mk.type;
      markEl.innerHTML = mk.type === 'circle'
        ? '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" fill="none" stroke="#eb1c1c" stroke-width="7.5"/></svg>'
        : `<svg viewBox="0 0 100 50"${mk.type === 'arrow-l' ? ' style="transform:scaleX(-1)"' : ''}><path d="M0 18 H56 V0 L100 25 L56 50 V32 H0 Z" fill="#eb1c1c"/></svg>`;
    }
  } else markEl.hidden = true;

  // avatar
  const av = $('#pvAvatar');
  if (av) {
    const c = s.avatarCorner || 'br';
    Object.assign(av.style, { width: `${(wide ? 17 : 27) * (s.avatarSize || 1)}%`, height: 'auto', left: '', right: '', top: '', bottom: '' });
    av.style[c.includes('l') ? 'left' : 'right'] = '3%';
    av.style[c.includes('t') ? 'top' : 'bottom'] = wide ? '5%' : '1.7%';
  }

  // caption + emoji
  const cap = $('#pvCap'), em = $('#pvEmoji');
  clear(cap);
  em.textContent = '';
  const k = (pl?.phrases || []).findIndex((p) => P.out >= p.start && P.out < p.end);
  const vt = voiceT ?? outToVoice(P.out);
  markLive(k, vt);
  if (!s.captions || k < 0) return;
  const phrase = pl.phrases[k];
  const words = (S.project.words || []).filter((w) => w.i >= phrase.first && w.i <= phrase.last && !w.cut);
  const phraseMode = s.captionMode === 'phrase';
  const base = (phraseMode ? (wide ? 84 : 112) : (wide ? 92 : 118)) * (s.captionSize || 1);
  const stroke = base * (phraseMode ? 0.06 : 0.075) * (s.captionOutline ?? 1);
  Object.assign(cap.style, {
    fontFamily: `"${s.captionFont}", "Segoe UI", sans-serif`, fontSize: px(base), fontWeight: '700', color: s.captionColor,
    webkitTextStroke: `${px(stroke * 2)} black`, paintOrder: 'stroke fill', textShadow: `0 ${px(base * 0.04)} ${px(base * 0.06)} rgba(0,0,0,.6)`,
  });
  if (phraseMode) Object.assign(cap.style, { top: '', bottom: `${(1 - s.captionPos) * 100}%`, transform: '', padding: `0 ${wide ? 30 : 20}%` });
  else Object.assign(cap.style, { bottom: '', top: `${s.captionPos * 100}%`, transform: 'translateY(-50%)', padding: '0 7%' });
  words.forEach((w, j) => {
    let txt = s.captionUpper ? w.text.toUpperCase() : w.text;
    if (!phraseMode) txt = txt.replace(/[.,;:"“”]+/g, '');
    const speaking = !phraseMode && vt != null && vt >= w.start && (j === words.length - 1 || vt < words[j + 1].start);
    const color = speaking ? (w.fx?.emph ? s.emphColor : s.highlightColor) : (w.fx?.emph && (!phraseMode || s.phraseEmph)) ? s.emphColor : null;
    cap.append(h('span', { style: color ? { color } : null }, txt), ' ');
  });
  if (phrase.emoji && s.emoji) {
    em.textContent = phrase.emoji;
    em.style.top = `${(s.captionPos + 0.008) * 100}%`;
    em.style.fontSize = px(fullW * (wide ? 0.038 : 0.085) * (s.emojiSize || 1));
  }
}

// Highlight the caption row, timeline block and word being shown.
function markLive(k, vt) {
  if (k !== P.livePhrase) {
    $$('.cap.live, .blk.capb.live').forEach((x) => x.classList.remove('live'));
    if (k >= 0) $$(`.cap[data-ph="${k}"], .blk.capb[data-ph="${k}"]`).forEach((x) => x.classList.add('live'));
    if (k >= 0 && P.playing) $(`.cap[data-ph="${k}"]`)?.scrollIntoView({ block: 'nearest' });
    P.livePhrase = k;
  }
  let wi = -1;
  if (P.playing && vt != null) {
    const words = S.project.words || [];
    for (let i = 0; i < words.length; i++) if (!words[i].cut && vt >= words[i].start && vt < words[i].end + 0.05) { wi = i; break; }
  }
  if (wi !== P.liveWord) {
    $('.wd.now')?.classList.remove('now');
    if (wi >= 0) $(`.wd[data-i="${wi}"]`)?.classList.add('now');
    P.liveWord = wi;
  }
}

// ================================================================== playback (voice audio drives the clock)
function seekOut(out) {
  if (P.playing) startPlayback(out); else renderPreviewFrame(out);
}
function togglePlay() {
  if (P.playing) { stopPlayback(); return; }
  const total = S.plan?.total || 0;
  startPlayback(P.out >= total - 0.05 ? 0 : P.out);
}
// Plays the edit from an output time. While the voice talks, the voice audio is the clock;
// while a story clip plays its own sound, the voice waits and a plain timer is the clock.
function startPlayback(out) {
  if (!S.project.voice || !S.plan?.segs?.length) return;
  if (S.stage !== 'live') { S.stage = 'live'; renderStage(); renderBin(); }
  if (!P.audio) P.audio = new Audio();
  const src = assetUrl(S.project.voice.file);
  if (P.audio.dataset.src !== src) { P.audio.src = src; P.audio.dataset.src = src; }
  const s = settings();
  P.audio.playbackRate = speed();
  P.audio.preservesPitch = s.voicePitch !== 'up';
  const segs = S.plan.segs;
  const total = S.plan.total;
  out = Math.max(0, Math.min(out || 0, total));
  let si = segs.findIndex((g) => out >= g.outStart && out < g.outEnd);
  const gapAt = (o) => { const ins = insertAt(o); if (!ins) return false; P.mode = 'gap'; P.gapEnd = ins.end; P.gapFrom = o; P.gapT0 = performance.now(); P.audio.pause(); return true; };
  if (si < 0 && !gapAt(out)) { si = segs.findIndex((g) => g.outStart >= out); if (si < 0) return; out = segs[si].outStart; }
  if (si >= 0) { P.mode = 'voice'; P.seg = si; P.audio.currentTime = outToVoice(out); P.audio.play().catch(() => {}); }
  else P.seg = segs.findIndex((g) => g.outStart >= P.gapEnd - 0.002) - 1;
  P.playing = true;
  const b = $('#playBtn');
  if (b) b.textContent = '❚❚';
  cancelAnimationFrame(P.raf);
  const next = (o) => {
    // the stretch at P.seg just ended at output time o
    if (gapAt(o)) return o;
    P.seg++;
    const g = segs[P.seg];
    if (!g) { stopPlayback(); renderPreviewFrame(total); return null; }
    P.mode = 'voice';
    P.audio.currentTime = g.a;
    if (P.audio.paused) P.audio.play().catch(() => {});
    return g.outStart;
  };
  const tick = () => {
    if (!P.playing) return;
    let o, vt = null;
    if (P.mode === 'gap') {
      o = P.gapFrom + (performance.now() - P.gapT0) / 1000;
      if (o >= P.gapEnd) {
        const g = segs[P.seg + 1];
        if (!g) { stopPlayback(); renderPreviewFrame(total); return; }
        P.seg++; P.mode = 'voice'; P.audio.currentTime = g.a; P.audio.play().catch(() => {});
        o = g.outStart;
      }
    } else {
      const g = segs[P.seg];
      const t = P.audio.currentTime;
      if (t >= g.b - 0.004 || P.audio.ended) { o = next(g.outEnd); if (o == null) return; }
      else { vt = Math.max(t, g.a); o = g.outStart + (vt - g.a) / speed(); }
    }
    renderPreviewFrame(o, vt);
    P.raf = requestAnimationFrame(tick);
  };
  P.raf = requestAnimationFrame(tick);
}
function stopPlayback() {
  P.playing = false;
  cancelAnimationFrame(P.raf);
  if (P.audio) P.audio.pause();
  for (const id of ['#pvBg', '#pvCardVid', '#pvMemeVid']) { const v = $(id); if (v && !v.paused) v.pause(); if (v) v.muted = true; }
  $('.wd.now')?.classList.remove('now');
  P.liveWord = -1;
  const b = $('#playBtn');
  if (b) b.textContent = '▶';
}

// ================================================================== jobs
async function analyze() {
  if (S.project.words?.length && !confirm('Re-edit from scratch? The voiceover is transcribed again, so word changes you made are replaced. Automatic pictures are drawn again.')) return;
  try {
    await api(`/api/projects/${S.project.id}`, { method: 'PUT', body: { script: S.project.script || '' } }); // in case it was typed just now
    trackJob(await api(`/api/projects/${S.project.id}/analyze`, { method: 'POST' }));
  } catch (e) { toast(e.message, true); }
}
async function exportVideo(draft) {
  try {
    if (S.plan?.emojis?.length) await ensureEmojis(S.plan.emojis);
    stopPlayback();
    trackJob(await api(`/api/projects/${S.project.id}/render`, { method: 'POST', body: { draft } }));
  } catch (e) { toast(e.message, true); }
}

// Color emojis are drawn here (the browser has the system emoji font) and saved as PNGs for the renderer.
async function ensureEmojis(list) {
  for (const e of list) {
    const key = emojiKey(e);
    const head = await fetch(`/emoji/${key}.png`, { method: 'HEAD' });
    if (head.ok) continue;
    const c = document.createElement('canvas');
    c.width = c.height = 160;
    const x = c.getContext('2d');
    x.font = '128px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(e, 80, 86);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    await fetch(`/api/emoji/${key}`, { method: 'PUT', body: blob });
  }
}

let jobTimer;
function trackJob(job) {
  S.job = job;
  renderHeader();
  if (job.kind === 'Auto-edit' && !S.project.words?.length) renderCaps();
  clearTimeout(jobTimer);
  const pid = S.project.id;
  const poll = async () => {
    if (S.project?.id !== pid) return;
    try {
      const j = await api(`/api/jobs/${job.id}`);
      S.job = j;
      renderStatus();
      if (j.kind === 'Auto-edit' && !S.project.words?.length) renderCaps();
      if (j.status === 'running') { jobTimer = setTimeout(poll, 700); return; }
      apply(await api(`/api/projects/${pid}`));
      if (j.status === 'done') {
        if (j.result?.file) {
          S.stage = 'result';
          S.result = j.result.file;
          S.bin = 'exports';
          toast(j.kind === 'Draft' ? 'Draft ready' : 'Video exported');
        } else {
          S.rerunPending = false;
          toast('Edit ready — check the captions, then export');
        }
        S.job = null;
      }
      renderAll();
      if (j.status === 'done' && S.project.picsTodo) makePictures(S.project.picsTodo);
    } catch { jobTimer = setTimeout(poll, 1500); }
  };
  jobTimer = setTimeout(poll, 500);
}

// ================================================================== project actions
async function redoAuto() {
  if (!confirm('Redo the automatic effects (zooms, sounds, colored words, auto memes) with the current settings? Zooms and sounds you set by hand are replaced. Cards, emojis, cuts, clips, marks and memes you picked stay.')) return;
  try { apply(await api(`/api/projects/${S.project.id}/autopick`, { method: 'POST' })); S.rerunPending = false; renderAll(); toast('Auto effects updated'); } catch (e) { toast(e.message, true); }
}
async function switchTemplate(id, sel) {
  const t = S.state.templates.find((x) => x.id === id);
  if (!confirm(`Switch to "${t.name}"? Its style replaces this video's style settings. Files and captions stay.`)) { sel.value = S.project.template; return; }
  try { apply(await api(`/api/projects/${S.project.id}/template`, { method: 'POST', body: { template: id } })); S.openGroups = null; renderAll(); } catch (e) { toast(e.message, true); }
}
function saveAsTemplateDialog() {
  const d = $('#dlg');
  const name = h('input', { class: 'field-in', placeholder: 'Name, e.g. My Rant Style' });
  const desc = h('textarea', { class: 'field-in', rows: 3, placeholder: 'What is this style for? (optional)' });
  const go = async () => {
    if (!name.value.trim()) { name.focus(); return; }
    try {
      const res = await api(`/api/projects/${S.project.id}/save-template`, { method: 'POST', body: { name: name.value.trim(), description: desc.value.trim() } });
      S.state = await api('/api/state');
      apply(res);
      d.close();
      renderAll();
      toast(`Saved "${name.value.trim()}" — new videos can start from it`);
    } catch (e) { toast(e.message, true); }
  };
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  clear(d).append(h('h3', {}, 'Save as template'), h('p', {}, `Saves this video's style as a new template based on ${tpl().name}. It's stored in the templates folder.`),
    name, desc, h('div', { class: 'acts' }, h('button', { class: 'b quiet', onclick: () => d.close() }, 'Cancel'), h('button', { class: 'b go', onclick: go }, 'Save template')));
  d.showModal();
  name.focus();
}
async function deleteProject() {
  if (!confirm(`Delete "${S.project.name}"? It moves to the projects/.trash folder, so it can still be recovered from there.`)) return;
  try { await api(`/api/projects/${S.project.id}`, { method: 'DELETE' }); location.hash = '#/'; } catch (e) { toast(e.message, true); }
}

// ================================================================== keyboard
document.addEventListener('keydown', (e) => {
  if (!S.project || $('#dlg').open) return;
  if (e.key === 'Escape') {
    closeMenu();
    if (S.placing != null) { S.placing = null; $('#phone')?.classList.remove('placing'); renderInspector(); return; }
    if (S.sel != null) deselect();
    return;
  }
  const t = e.target;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable) return;
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); return; }
  if (S.sel == null) return;
  const n = S.project.words.length;
  if (e.key === 'ArrowRight') { e.preventDefault(); selectWord(Math.min(n - 1, S.sel + 1)); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); selectWord(Math.max(0, S.sel - 1)); }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && fx('cut')) { e.preventDefault(); editWord(S.sel, (x) => { x.cut = !x.cut; x.userCut = true; }); }
});
window.addEventListener('resize', debounce(() => renderPreviewFrame(), 120));
boot();
