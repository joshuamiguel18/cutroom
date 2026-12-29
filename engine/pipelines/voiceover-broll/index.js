// Pipeline: "voiceover + b-roll".
// The voiceover drives the video. Pauses and filler words are cut, footage plays behind the voice,
// and words can carry effects. Layout "full" (footage fills the screen) or "card" (continuous
// background + story pictures/clips in the middle). Used by: Roblox Rant, Gameplay Commentary.
//
// Every pipeline exports the same things (see engine/pipelines/README.md):
//   id, name, defaults, editor(settings), analyze(), autoPick(), plan(), render()
import { transcribe } from '../../core/transcribe.js';
import { wordsFromWhisper, snapToSpeech, alignScript, norm } from '../../core/words.js';
import { autoPick as pick, pickMemes, buildTimeline, PIPELINE_DEFAULTS } from './plan.js';
import { render as renderVideo } from './render.js';
import { SETTINGS_SCHEMA } from './schema.js';
import { choosePictures, castFrom, mixWithOwn } from './pictures.js';

export const id = 'voiceover-broll';
export const name = 'Voiceover + footage';
export const defaults = PIPELINE_DEFAULTS;
export const settingsSchema = SETTINGS_SCHEMA;

// Which parts of the web page this pipeline uses, for the given settings.
export function editor(settings = {}) {
  const card = settings.layout === 'card';
  return {
    transcript: true,
    autoPictures: card, // the page can draw story pictures from the script (see pictures() below)
    requires: ['voice'], // a script is enough (it's read out); without clips a built-in background is used
    wordEffects: card
      ? ['cut', 'card', 'insert', 'mark', 'emoji', 'meme', 'pop', 'sfx', 'image', 'zoom', 'emph']
      : ['cut', 'zoom', 'insert', 'meme', 'pop', 'sfx', 'image', 'clip', 'emph'],
    markTypes: [{ id: 'circle', name: 'Circle' }, { id: 'arrow', name: 'Arrow →' }, { id: 'arrow-l', name: '← Arrow' }],
    zoomTypes: [{ id: 'none', name: 'None' }, { id: 'punch', name: 'Punch' }, { id: 'shake', name: 'Shake' }],
  };
}

// Step 1: understand the inputs (here: transcribe the voice). Returns the project's new words.
export async function analyze({ project, template, settings, projectDir, assetPath, onProgress, signal }) {
  const { json, silences } = await transcribe({
    voicePath: assetPath(project.voice.file),
    workDir: `${projectDir}/work/transcribe`,
    model: settings.model || 'base.en',
    script: project.script || '',
    duration: project.voice.duration,
    onProgress: (p, line) => onProgress?.(p * 0.95, line ? `Heard: "${line.slice(0, 70)}"` : 'Listening to the voiceover'),
    signal,
  });
  const fillers = template.autoEffects?.fillers || [];
  let words = wordsFromWhisper(json, { fillers, removeFillers: settings.removeFillers });
  words = snapToSpeech(words, silences, project.voice.duration);
  words = alignScript(words, project.script || '');
  return { words, silences };
}

// Step 2: automatic effects. A template can replace this with its own autoPick hook.
export function autoPick({ project, template, settings, library = [] }) {
  const fillers = new Set((template.autoEffects?.fillers || []).map(norm));
  for (const w of project.words || []) {
    w.filler = fillers.has(norm(w.text));
    if (w.filler && !w.userCut) w.cut = !!settings.removeFillers;
  }
  if (typeof template.hooks?.autoPick === 'function') {
    return template.hooks.autoPick({ words: project.words, settings, template, library, voiceDuration: project.voice?.duration, defaultAutoPick: pick });
  }
  return pick(project.words || [], settings, template, project.voice?.duration, library);
}

// Re-place only the automatic memes (after the meme library changed).
export function autoMemes({ project, settings, library = [] }) {
  return pickMemes(project.words || [], settings, library, project.voice?.duration);
}

// Automatic story pictures. mode 'auto': one for every moment. mode 'gaps': your own pictures are
// placed first and only the moments without one get an automatic picture. Changes project.words
// (which picture shows from which word) and returns what the page should draw.
export function pictures({ project, template, settings, mode }) {
  const words = project.words || [];
  const own = (project.media || []).filter((m) => !m.auto);
  const ownIds = new Set(own.map((m) => m.id));
  for (const w of words) if (w.fx?.cardAuto) { w.fx.card = null; w.fx.cardAuto = false; }
  const { phrases, total } = buildTimeline({ ...project, media: [], words: words.map((w) => ({ ...w, fx: { ...w.fx, card: null } })) }, settings, template);
  let slots = choosePictures({ phrases, total, settings, template, projectId: project.id });
  if (mode === 'gaps') {
    const taken = new Map(words.filter((w) => !w.cut && w.fx?.card && (w.fx.card === 'none' || ownIds.has(w.fx.card))).map((w) => [w.i, w.fx.card]));
    const placed = new Set(taken.values());
    const mix = mixWithOwn(slots, own.map((m) => m.id).filter((id) => !placed.has(id)), taken);
    for (const o of mix.own) { const w = words.find((x) => x.i === o.wordI); w.fx = { ...w.fx, card: o.mediaId, cardAuto: true }; }
    slots = mix.auto;
  }
  return { list: slots.map(({ wordI, scene, params, name: label }) => ({ wordI, scene, params, name: label })), cast: castFrom(words) };
}

// The edit plan (used for the timeline strip, stats and audio preview).
export function plan({ project, template, settings }) {
  return buildTimeline(project, settings, template);
}

// Step 3: make the video.
export function render({ project, template, settings, projectDir, sfxDir, emojiDir, libraryDir, draft, onProgress, signal }) {
  return renderVideo({ project, settings, template, projectDir, sfxDir, emojiDir, libraryDir, draft, namePrefix: template.id, onProgress, signal });
}
