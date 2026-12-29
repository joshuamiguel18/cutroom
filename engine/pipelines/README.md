# Pipelines

A pipeline is an editing engine: it turns a project's files into a finished video. Templates choose a pipeline and restyle it, so one pipeline can power many templates.

```
engine/pipelines/
  voiceover-broll/   <- voiceover + gameplay + story media (Roblox Rant, Gameplay Commentary)
  my-pipeline/       <- add a folder with an index.js, restart the app
```

Each folder's `index.js` is loaded on start. Shared building blocks live in `engine/core/`: Whisper transcription, word timing, script alignment, captions (ASS), FFmpeg helpers, and built-in sounds.

## What index.js exports

```js
export const id = 'my-pipeline';          // templates use this in "pipeline"
export const name = 'My pipeline';
export const defaults = { /* every setting's starting value */ };
export const settingsSchema = [            // controls the Style tab can show
  { key: 'captionSize', label: 'Caption size', group: 'Captions', type: 'range', min: 0.6, max: 1.8, step: 0.05, unit: 'x' },
  { key: 'layout', label: 'Layout', group: 'Format', type: 'select', options: [{ value: 'a', label: 'A' }] },
  // types: select (allowCustom: true for free text), range (pct: true shows %), toggle, color, sfx
  // rerun: true -> changing it offers "Redo auto effects"
];

// What the page offers. Called with the current settings.
export function editor(settings) {
  return {
    requires: ['voice'],                                // inputs marked as needed (a script counts as a voice; missing clips get a built-in background)
    autoPictures: true,                                 // show the automatic story picture controls (needs pictures() below)
    wordEffects: ['cut', 'card', 'insert', 'mark', 'emoji', 'meme', 'pop', 'sfx', 'image', 'zoom', 'clip', 'emph'], // Word inspector sections (and 'meme' shows the Memes tab)
    zoomTypes: [{ id: 'none', name: 'None' }, { id: 'punch', name: 'Punch' }],
  };
}

// 1. Auto-edit, step 1: understand the files. Return the word list.
export async function analyze({ project, template, settings, projectDir, assetPath, onProgress, signal }) {
  // onProgress(0..1, 'message'); stop when signal.aborted
  return { words: [/* { i, text, start, end, cut, fx } */], silences: [] };
}

// 2. Auto-edit, step 2: choose effects. Change project.words in place.
export function autoPick({ project, template, settings, library }) {}
// Optional: re-place only the automatic memes after the library changed.
export function autoMemes({ project, settings, library }) {}

// Optional: automatic story pictures. mode 'auto' = every moment, 'gaps' = only where the user's own don't cover.
// Return what to draw; the page draws it with public/storypics.js and pins each picture to its word.
export function pictures({ project, template, settings, mode }) {
  return { list: [/* { wordI, scene, params, name } */], cast: { them: 'short' } };
}

// 3. The edit plan, recalculated after every change. The page draws the preview and timeline from it.
export function plan({ project, template, settings }) {
  return {
    total,            // video length (s)
    segs,             // kept voice ranges: [{ a, b, outStart, outEnd }] (voice time -> video time)
    speed,            // voice speed; video time = outStart + (voice time - a) / speed
    inserts,          // clips playing with their own sound between segs: [{ mediaId, start, end, d, wordI }]
    shots,            // background footage: [{ clipId, srcStart, outStart, outEnd }]
    cards,            // story cards: [{ mediaId, start, end, srcStart, forced }]
    phrases,          // captions: [{ start, end, emoji, words: [...] }]
    zooms, sfx, images, emojis,
    memes,            // [{ id (library item), start, end }]
    pops,             // big words: [{ text, start, end }]
    marks,            // red circles/arrows: [{ type, x, y, mediaId, start, end }]
    stats,            // { voice, total, shots, cards, phrases, zooms, sounds, images, cutWords }
  };
}

// 4. Make the MP4. Return where it is.
// project.library holds the meme library; its files are in libraryDir/files.
export async function render({ project, template, settings, projectDir, sfxDir, emojiDir, libraryDir, draft, onProgress, signal }) {
  return { file: 'renders/name.mp4', duration, draft };
}
```

Settings reach every function already merged: pipeline `defaults`, then the template's `defaults`, then the video's own changes.

## Ideas for new pipelines

- **Scene sequence**: numbered clips (`scene_01_video.mp4`, `scene_02_video.mp4`…) plus a voiceover. Each scene is timed to its line of the script, with word-by-word captions and punch-ins.
- **Two-up reaction**: a source clip on top, your face cam below, with captions in the middle.
- **Slideshow story**: only pictures, with slow zooms and captions.

Start by copying `voiceover-broll` and replacing `plan` and `render`. `analyze` (Whisper) and the caption code usually stay as they are.
