# Cutroom

A video auto-editor that runs on your own PC. Pick a template, drop in a voiceover and footage, and it builds the edit: captions, cut pauses, story pictures timed to your words, emojis, sounds and music. Then it exports a finished MP4.

Nothing is uploaded anywhere. Transcription (Whisper) and rendering (FFmpeg) run locally.

## Start it

Double-click **Start Cutroom.cmd**. Your browser opens at http://localhost:5178. Keep the black window open while you work, and close it to stop.

(Or run `npm start` in this folder.)

**Needs:** Node.js 18+, FFmpeg, and Python with `openai-whisper` (`pip install openai-whisper`). These are already on this PC.

## Only have a script?

Start a **Roblox Rant** video, paste the script on the left and press **⚡ Auto-edit**. Cutroom fills in whatever you didn't add:

| You add | Cutroom makes |
| --- | --- |
| Background and pictures | Nothing, it uses yours |
| Background only | Simple story pictures |
| Pictures only | A built-in background |
| Only a script | The voice, the background and the pictures |

- **Built-in backgrounds**: six looping ones (sky, sunset, neon night, lava, candy, coin road). Click one under **Background gameplay** to choose. Each takes about 10 seconds to prepare the first time, then it's instant.
- **Automatic story pictures**: drawn from what the script says ("he blocked me" → a blocked screen, "90%" → a chart, `"quotes"` → a speech bubble). They come from ready-made designs, so they won't fit every line. Hover one in **Media** to replace (⇄) or remove it. **Make pictures when I add none** turns them off.
- **Fill the gaps**: when you added a few pictures of your own, this keeps them and draws automatic ones for the other parts.
- Adding your own gameplay or pictures replaces the automatic ones.

## Make a Roblox Rant video

1. On the home screen, click **Roblox Rant**.
2. Drop in your files (left panel, **Media**):
   - **Voiceover**: your narration, or an AI voice. No recording? **Make one from the script with a computer voice** (built into Windows, nothing leaves the PC).
   - **Voice style**: Normal, Faster, **Sped-up** (1.3×, higher, like the reference Shorts) or Chipmunk. It's applied when the video is made, so your file stays as it is.
   - **Background gameplay**: obby, tower or parkour clips. They play nonstop behind everything.
   - **Story pictures & clips**: screenshots and clips about the story, in the order you talk about them. You need about one per 2 seconds of video.
   - Optional: script (for perfect spelling), music, pop-up images, an avatar or logo.
3. Press **⚡ Auto-edit**. It writes down every word, cuts the pauses and um/uh, puts a story card on screen every 1.2–3 s (cards fade into each other), adds a caption with an emoji under each phrase, shows numbers big ("65%"), and pops up memes from your library when you say their tags.
4. Check it. The **live preview** plays the edit with your real voice. The **Captions** list shows every caption:
   - Click a word to open it in the **Word** inspector (right). There you can fix the spelling, cut it, pick the story card from that word, change the caption's emoji, or add a zoom, sound, pop-up image or colored punch word. You can also:
     - **play a clip with its own sound** after the word: the narration pauses and captions hide while it plays (like showing what someone said);
     - put a **red circle or arrow** on the story card: pick one, then click the spot on the card in the preview;
     - choose the **meme or GIF** for that word, or none;
     - show the word **big** in the middle of the screen.
   - Click a card thumbnail or an emoji in the list to jump straight to that setting.
   - The timeline at the bottom shows cards, captions and effects. Click it to jump.
5. Press **Draft** for a fast check render, or **Export video** for the final file. Exports appear in the **Exports** tab and in `projects/<id>/renders/`.

### Memes & GIFs

The **Memes** tab (left) is a library shared by all your videos. It starts with 12 original text stickers (BRUH, NO WAY, SKILL ISSUE, BANNED…) made on your PC. Drop in your own pictures, GIFs or short MP4/WEBM clips. Each one has tags taken from its file name ("bruh.gif" → bruh). Click one to edit its tags. When **Auto memes** is on, a meme pops up whenever the voice says one of its tags, at most one every 2.5 s (Style → Memes & callouts). Only add memes you're allowed to use.

### Keyboard

| Key | Does |
| --- | --- |
| Space | Play / pause the edit |
| ← → | Previous / next word |
| Delete | Cut or keep the selected word |
| Esc | Stop placing a circle/arrow, or back to the Style settings |

## Change the style

The **Style** tab (right) holds the template's settings: card size and position, caption font, size and position, emojis, pause cutting, music volume and more. Changes apply right away in the live preview.

Liked your changes? **⋯ → Save style as template** makes it a new template on the home screen.

## Add templates and automations

The app is built in two layers, so new styles don't need code changes:

- **Templates** (`templates/<name>/template.json`) are styles: which files to ask for, default settings, emoji rules, which settings to show. See [templates/README.md](templates/README.md).
- **Pipelines** (`engine/pipelines/<name>/`) are the editing engines that templates use. Today there's `voiceover-broll` (voiceover + gameplay + story media). A new kind of automation, for example one that assembles numbered scene clips, is a new pipeline folder. See [engine/pipelines/README.md](engine/pipelines/README.md).

New folders are picked up automatically when the page reloads (pipelines need a restart).

## Folders

| Folder | What's in it |
| --- | --- |
| `templates/` | Video styles, one folder each |
| `engine/pipelines/` | Editing engines, one folder each |
| `engine/core/` | Shared parts: transcription, captions, FFmpeg helpers |
| `projects/` | Your videos: files, transcript, exports. Deleted projects go to `projects/.trash/` |
| `sfx/` | Built-in sound effects (made automatically) |
| `backgrounds/` | Built-in backgrounds, drawn the first time each one is used |
| `emoji/` | Color emoji pictures, drawn by the browser the first time each one is used |
| `library/` | Your meme & GIF library (`library.json` holds the tags) |
| `public/` | The web page |

## Good to know

- Filler words are cut only when Whisper writes them down. Whisper often leaves out a quiet "um", and then it can't be found to cut, so a few may stay in. A cleaner take, or an AI voice, avoids it.
- The **small** Whisper model (Style → Extras) is more accurate but slower than **base.en**.
- Rendering uses the NVIDIA encoder when available. Whisper runs on the CPU.
