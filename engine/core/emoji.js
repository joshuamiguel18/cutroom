// Emojis are drawn as color PNGs by the web page (Chrome renders Windows' color emoji font),
// saved to the emoji/ folder, and overlaid by FFmpeg. This is the shared file name for one emoji.
export function emojiKey(e) {
  return [...String(e)].map((c) => c.codePointAt(0).toString(16)).filter((cp) => cp !== 'fe0f').join('-');
}
