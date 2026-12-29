# Templates

A template is a video style. Each one is a folder here with a `template.json`:

```
templates/
  roblox-rant/template.json
  gameplay-commentary/template.json
  my-new-style/template.json      <- add a folder, reload the page, it's on the home screen
```

The easiest way to make one: open a video, change its Style settings, then **⋯ → Save style as template**. That writes a new folder here that `extends` the original and keeps only what you changed.

## The quick way: extend a template

Copy only what's different. Everything else comes from the parent.

```json
{
  "id": "rant-big-captions",
  "name": "Rant — Big Captions",
  "description": "Roblox Rant with bigger captions and the card a bit lower.",
  "extends": "roblox-rant",
  "defaults": {
    "captionSize": 1.25,
    "cardY": 0.6
  }
}
```

## Every field

| Field | What it does |
| --- | --- |
| `id` | Unique name (defaults to the folder name). Exported files start with it. |
| `name`, `description`, `version` | Shown on the home screen. |
| `pipeline` | Which editing engine runs it, e.g. `voiceover-broll`. See `engine/pipelines/`. |
| `extends` | Another template's `id`. Its fields are merged in first. |
| `inputs` | Which files to ask for, in this order, with your own labels and hints. Keys for `voiceover-broll`: `voice`, `script`, `clips`, `media`, `music`, `sfx`, `images`, `avatar`. Leave one out to hide it. |
| `defaults` | Starting values for the settings. Any setting the pipeline knows (see below). |
| `settings` | Which settings appear in the Style tab, in order. A name like `"captionSize"` uses the pipeline's control. An object relabels or limits it: `{ "key": "captionSize", "label": "Text size", "min": 0.8, "max": 1.6 }`. |
| `emoji` | Emoji under each caption: `cycle` (used in turn) and `rules` (`{ "emoji": "😭", "words": ["sad", "worst"] }` — a phrase with one of those words gets that emoji). |
| `autoEffects` | What Auto-edit adds: `fillers` (words to cut), `punchWords` (get a zoom/sound/color), `strong` / `medium` (which zoom and sound they get), `sfxEvery`. |

### Settings the `voiceover-broll` pipeline understands

- **Format:** `aspect` (`9:16`, `16:9`), `layout` (`card` = story cards over gameplay, `full` = gameplay fills the screen and cuts between clips), `fit` (`crop`, `blur`)
- **Voice:** `voiceSpeed` (1 = as recorded, 1.3 = sped up), `voicePitch` (`up` = higher like a sped-up tape, `keep` = same voice)
- **Story cards:** `cardWidth`, `cardHeight`, `cardY` (0 top – 1 bottom), `cardBorder`, `cardMin`, `cardMax` (seconds per card), `cardFade` (dissolve, s), `insertMax` and `insertVolume` (clips that play with their own sound)
- **Memes & callouts:** `autoMemes`, `memeGap`, `memeDur`, `memeSize`, `memePos` (`card`, `low`, `side`), `memeSfx`, `popNumbers`, `popColor`, `popSize`, `markSize`, `markDur`
- **Pacing:** `pauseGap` (pauses longer than this are cut), `pad`, `removeFillers`, `shotMin`, `shotMax` (full layout)
- **Auto effects:** `autoZoom`, `autoSfx`, `zoomGap`, `sfxGap`, `zoomPunch`, `zoomShake`, `sfxOnCard`
- **Captions:** `captions`, `captionMode` (`phrase` or `word`), `captionWords`, `captionSize`, `captionPos`, `captionFont`, `captionUpper`, `captionOutline`, `captionColor`, `highlightColor`, `emphColor`, `emoji`, `emojiSize`
- **Sound:** `musicVolume`, `duckMusic`, `sfxVolume`, `gameVolume`
- **Extras:** `avatarCorner`, `avatarSize`, `model` (Whisper model)

The full list with ranges is in `engine/pipelines/voiceover-broll/schema.js`.

## Hooks: custom logic in JavaScript (optional)

Put a `template.js` next to `template.json` to change how Auto-edit picks effects. Templates that extend yours inherit it.

```js
// templates/my-new-style/template.js
export function autoPick({ words, settings, template, library, voiceDuration, defaultAutoPick }) {
  defaultAutoPick(words, settings, template, voiceDuration, library); // start from the normal picks (memes included)
  for (const w of words) {
    if (/^(bro|bruh)$/i.test(w.text)) w.fx = { ...w.fx, emoji: '💀', sfx: 'boom' };
  }
}
```

Each word looks like `{ i, text, start, end, cut, fx: { zoom, sfx, image, clip, card, emoji, emph, insert, mark, pop, meme, memeUser } }`.
`insert` is a story clip id to play with its sound after the word, `mark` is `{ type: 'circle' | 'arrow' | 'arrow-l', x, y }` (0–1 across the card), `pop` is `true`/`false`/`null` (auto), `meme` is a library id (or `'none'`).

## A completely different kind of video

A template only restyles what its pipeline can do. A new kind of automation, for example stitching numbered scene clips with a voiceover, needs a new pipeline. See `engine/pipelines/README.md`.

## Automatic story pictures

Set `"autoPictures": true` in `defaults` (card layout only) and a video without its own pictures gets simple drawn ones. The built-in rules live in `engine/pipelines/voiceover-broll/pictures.js` and the drawings in `public/storypics.js`. A template can add its own rules, which win over the built-in ones:

```json
"pictures": {
  "rules": [
    { "words": ["raid", "raided"], "scene": "warning", "text": "RAID" },
    { "words": ["golden sword"], "scene": "item", "params": { "kind": "sword", "label": "GOLDEN SWORD" } }
  ]
}
```

Scenes: `friends`, `group`, `scam`, `trade`, `blocked`, `banned`, `report`, `left`, `poll`, `follow`, `skill`, `percent`, `hacker`, `admin`, `versus`, `win`, `dead`, `update`, `crash`, `later`, `calendar`, `item`, `empty`, `money`, `profile`, `love`, `parent`, `school`, `phone`, `join`, `noob`, `warning`, `mood`, `say`, `dm`, `talk`.
