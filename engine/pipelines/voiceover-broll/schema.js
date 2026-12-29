// Every setting this pipeline understands, with how the web page shows it.
// A template picks which ones to show (and can relabel them) in its "settings" list.
// Types: select, range, toggle, color.
export const SETTINGS_SCHEMA = [
  { group: 'Format', key: 'aspect', label: 'Video shape', type: 'select', options: [
    { value: '9:16', label: 'Vertical 9:16 (Shorts, TikTok, Reels)' },
    { value: '16:9', label: 'Wide 16:9 (YouTube)' }] },
  { group: 'Format', key: 'layout', label: 'Layout', type: 'select', options: [
    { value: 'card', label: 'Story cards over gameplay' },
    { value: 'full', label: 'Gameplay fills the screen' }] },
  { group: 'Format', key: 'fit', label: 'Gameplay framing', type: 'select', options: [
    { value: 'crop', label: 'Fill the screen (crops the sides)' },
    { value: 'blur', label: 'Show all of it on a blurred background' }] },

  { group: 'Voice', key: 'voiceSpeed', label: 'Voice speed', type: 'range', min: 0.8, max: 1.8, step: 0.05, unit: 'x' },
  { group: 'Voice', key: 'voicePitch', label: 'When sped up', type: 'select', options: [
    { value: 'up', label: 'Higher voice' },
    { value: 'keep', label: 'Same voice' }] },

  { group: 'Story cards', key: 'autoPictures', label: 'Make pictures when I add none', type: 'toggle' },
  { group: 'Story cards', key: 'cardWidth', label: 'Card width', type: 'range', min: 0.3, max: 1, step: 0.01, unit: 'of screen', pct: true },
  { group: 'Story cards', key: 'cardHeight', label: 'Card max height', type: 'range', min: 0.15, max: 0.8, step: 0.01, unit: 'of screen', pct: true },
  { group: 'Story cards', key: 'cardY', label: 'Card position (0 top, 1 bottom)', type: 'range', min: 0.2, max: 0.85, step: 0.01 },
  { group: 'Story cards', key: 'cardBorder', label: 'White border', type: 'range', min: 0, max: 20, step: 1, unit: 'px' },
  { group: 'Story cards', key: 'cardMin', label: 'Show each card at least', type: 'range', min: 0.5, max: 5, step: 0.1, unit: 's' },
  { group: 'Story cards', key: 'cardMax', label: '...and at most', type: 'range', min: 1, max: 10, step: 0.1, unit: 's' },
  { group: 'Story cards', key: 'cardFade', label: 'Fade between cards', type: 'range', min: 0, max: 0.5, step: 0.05, unit: 's' },
  { group: 'Story cards', key: 'insertMax', label: 'Clips with their own sound play up to', type: 'range', min: 2, max: 30, step: 0.5, unit: 's' },
  { group: 'Story cards', key: 'insertVolume', label: 'Their sound volume', type: 'range', min: 0, max: 1.5, step: 0.05, pct: true },

  { group: 'Memes & callouts', key: 'autoMemes', label: 'Auto memes from the library', type: 'toggle', rerun: true },
  { group: 'Memes & callouts', key: 'memeGap', label: 'Space between auto memes', type: 'range', min: 1, max: 15, step: 0.5, unit: 's', rerun: true },
  { group: 'Memes & callouts', key: 'memeDur', label: 'Meme on screen for', type: 'range', min: 0.5, max: 4, step: 0.1, unit: 's' },
  { group: 'Memes & callouts', key: 'memeSize', label: 'Meme size', type: 'range', min: 0.15, max: 0.9, step: 0.01, pct: true },
  { group: 'Memes & callouts', key: 'memePos', label: 'Meme position', type: 'select', options: [
    { value: 'card', label: 'Over the story card' },
    { value: 'low', label: 'Bottom' },
    { value: 'side', label: 'Bottom corners, alternating' }] },
  { group: 'Memes & callouts', key: 'memeSfx', label: 'Sound with each meme', type: 'sfx' },
  { group: 'Memes & callouts', key: 'popNumbers', label: 'Show numbers big ("65%")', type: 'toggle' },
  { group: 'Memes & callouts', key: 'popColor', label: 'Big number color', type: 'color' },
  { group: 'Memes & callouts', key: 'popSize', label: 'Big number size', type: 'range', min: 0.5, max: 2, step: 0.05, unit: 'x' },
  { group: 'Memes & callouts', key: 'markSize', label: 'Red circle / arrow size', type: 'range', min: 0.4, max: 2.5, step: 0.05, unit: 'x' },
  { group: 'Memes & callouts', key: 'markDur', label: 'Red circle / arrow stays for', type: 'range', min: 0.5, max: 5, step: 0.1, unit: 's' },

  { group: 'Pacing', key: 'pauseGap', label: 'Cut pauses longer than', type: 'range', min: 0.15, max: 1.5, step: 0.05, unit: 's' },
  { group: 'Pacing', key: 'pad', label: 'Breathing room around words', type: 'range', min: 0, max: 0.25, step: 0.01, unit: 's' },
  { group: 'Pacing', key: 'removeFillers', label: 'Cut um / uh', type: 'toggle' },
  { group: 'Pacing', key: 'shotMin', label: 'Change gameplay after at least', type: 'range', min: 1, max: 10, step: 0.5, unit: 's' },
  { group: 'Pacing', key: 'shotMax', label: '...and at most', type: 'range', min: 2, max: 20, step: 0.5, unit: 's' },

  { group: 'Auto effects', key: 'autoZoom', label: 'Zoom on punch words', type: 'toggle', rerun: true },
  { group: 'Auto effects', key: 'autoSfx', label: 'Sound effects on punch words', type: 'toggle', rerun: true },
  { group: 'Auto effects', key: 'zoomGap', label: 'Space between zooms', type: 'range', min: 0.5, max: 8, step: 0.1, unit: 's', rerun: true },
  { group: 'Auto effects', key: 'sfxGap', label: 'Space between sounds', type: 'range', min: 1, max: 20, step: 0.5, unit: 's', rerun: true },
  { group: 'Auto effects', key: 'zoomPunch', label: 'Punch zoom amount', type: 'range', min: 1.05, max: 1.6, step: 0.05, unit: 'x' },
  { group: 'Auto effects', key: 'zoomShake', label: 'Shake zoom amount', type: 'range', min: 1.1, max: 1.8, step: 0.05, unit: 'x' },
  { group: 'Auto effects', key: 'sfxOnCard', label: 'Sound when the card changes', type: 'sfx' },

  { group: 'Captions', key: 'captions', label: 'Show captions', type: 'toggle' },
  { group: 'Captions', key: 'captionMode', label: 'Caption style', type: 'select', options: [
    { value: 'phrase', label: 'Whole phrase (story style)' },
    { value: 'word', label: 'Word by word, spoken word lights up' }] },
  { group: 'Captions', key: 'captionWords', label: 'Most words on screen at once', type: 'range', min: 1, max: 10, step: 1 },
  { group: 'Captions', key: 'captionSize', label: 'Size', type: 'range', min: 0.5, max: 2, step: 0.05, unit: 'x' },
  { group: 'Captions', key: 'captionPos', label: 'Height on screen (0 top, 1 bottom)', type: 'range', min: 0.08, max: 0.92, step: 0.01 },
  { group: 'Captions', key: 'captionFont', label: 'Font', type: 'select', allowCustom: true, options: [
    { value: 'Segoe UI Semibold', label: 'Segoe UI Semibold' },
    { value: 'Segoe UI Black', label: 'Segoe UI Black' },
    { value: 'Arial Black', label: 'Arial Black' },
    { value: 'Impact', label: 'Impact' },
    { value: 'Bahnschrift', label: 'Bahnschrift' },
    { value: 'Verdana', label: 'Verdana' }] },
  { group: 'Captions', key: 'captionUpper', label: 'ALL CAPS', type: 'toggle' },
  { group: 'Captions', key: 'captionOutline', label: 'Outline thickness', type: 'range', min: 0, max: 2.5, step: 0.1, unit: 'x' },
  { group: 'Captions', key: 'captionColor', label: 'Text color', type: 'color' },
  { group: 'Captions', key: 'highlightColor', label: 'Word being spoken', type: 'color' },
  { group: 'Captions', key: 'emphColor', label: 'Punch words', type: 'color' },
  { group: 'Captions', key: 'emoji', label: 'Emoji under each phrase', type: 'toggle' },
  { group: 'Captions', key: 'emojiSize', label: 'Emoji size', type: 'range', min: 0.5, max: 2.5, step: 0.05, unit: 'x' },

  { group: 'Sound', key: 'musicVolume', label: 'Music volume', type: 'range', min: 0, max: 1, step: 0.01, pct: true },
  { group: 'Sound', key: 'duckMusic', label: 'Lower music while talking', type: 'toggle' },
  { group: 'Sound', key: 'sfxVolume', label: 'Sound effects volume', type: 'range', min: 0, max: 1.5, step: 0.05, pct: true },
  { group: 'Sound', key: 'gameVolume', label: 'Gameplay sound', type: 'range', min: 0, max: 1, step: 0.01, pct: true },

  { group: 'Extras', key: 'avatarCorner', label: 'Avatar corner', type: 'select', options: [
    { value: 'br', label: 'Bottom right' }, { value: 'bl', label: 'Bottom left' },
    { value: 'tr', label: 'Top right' }, { value: 'tl', label: 'Top left' }] },
  { group: 'Extras', key: 'avatarSize', label: 'Avatar size', type: 'range', min: 0.4, max: 2, step: 0.05, unit: 'x' },
  { group: 'Extras', key: 'model', label: 'Transcription', type: 'select', options: [
    { value: 'base.en', label: 'Fast (base.en)' },
    { value: 'small', label: 'More accurate, slower (small)' }] },
];
