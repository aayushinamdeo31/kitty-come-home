# Kitty Come Home

A cozy 2D mobile web game. Drag from the girl to aim, release to toss a heart, and coax Mochi the grey-and-white cat back into her arms. Plain HTML, CSS and Canvas JavaScript with no libraries, no build step and no network requests.

**▶ Play it now: https://aayushinamdeo31.github.io/kitty-come-home/**. No install needed, works on phones. See [INSTALLING.md](INSTALLING.md) for all the ways to run or host it.

## Run it

Any static file server works. From this folder:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

**On your phone:** connect it to the same Wi-Fi as your computer and open `http://<your-computer's-IP>:8000`.
You can also just double-click `index.html`; it works from `file://` too. Image assets load more reliably through a server, though.

## Controls

- **Touch or mouse:** press near the girl (or anywhere in the lower half of the screen), pull back, and let go. The dotted arc shows where the heart will fly.
- **Keyboard:** arrow keys aim (left/right for angle, up/down for power). Space or Enter tosses.
- Buttons at the top: sound on/off (remembered between visits) and start over.
- **Hearts are limited:** you get 10 to toss (shown under the paws in the HUD). Land 5 on Mochi to bring her home. If the 10th heart misses and she's still away, the girl cries and a card offers Play again. Landing the winning heart with your last one still wins.
- **Music:** `assets/Saturday_Morning_Quest.mp3` loops during play. Phones only allow audio after a tap, so it starts on your first tap or key press. The sound button mutes and unmutes it, and it pauses when the tab is hidden.

## Files

| File | What it holds |
|---|---|
| `index.html` | Page shell, HUD (paw progress, sound, replay), tutorial bubble, win card |
| `styles.css` | Full-screen fit, gesture locking, safe areas (notches), HUD and card styles, reduced motion |
| `game.js` | Everything else, in numbered sections: art config, tuning, layout, sound, state, input, update, placeholder art, render, UI |
| `assets/` | The background, girl and cat images, plus the music file (see Art below) |
| `prototype/` | The first grey-box prototype, kept for reference |

## Art

The game now uses your illustration:

- `assets/background.jpg` is the left part of the illustration (armchair, knit throw, window light, rug), with the black kitten and food bowl painted out.
- `assets/girl.png` is the girl cut out of the illustration on a transparent background. She's mirrored so the cat-food bag sits on the side nearer the cat, and hearts come out of the bag.
- `assets/cat-run.png`, `cat-leap.png`, `cat-happy.png` and `cat-held.png` are the four poses from your grey-and-white cat sheet. The sheet's checkerboard was a picture baked into the image rather than real transparency, so I removed it and cut out each pose.

All of this is set in the `ART` block at the top of `game.js`:

```js
const ART = {
  background: { src: 'assets/background.jpg', focusY: 0.7 },
  girl: { src: 'assets/girl.png', poses: { ... }, width: 176, height: 270, hand: [0.295, 0.52], hold: [0.47, 0.6], flip: true },
  cat: { src: 'assets/cat-run.png', poses: { run: '...', leap: '...', happy: '...', held: '...' }, width: 130 },
  heart: { src: null, width: 30, height: 28 },
};
```

- **Set any `src` to `null` to go back to the drawn placeholder.** You can swap one piece at a time.
- **Crying pose:** `assets/girl-cry.png` (same 535x820 canvas and orientation as `girl.png`) is shown when the hearts run out. If the file is missing, the game falls back to a painted crying face.
- **Poses are optional.** Give a separate file per pose (for example `poses: { happy: 'assets/girl-happy.png' }`) and any pose without one uses `src`. With a single still image, the girl reacts with small hops and leans instead of arm movement.
- **Sizes are in game units.** The play area is always 420 units wide. On short screens the girl shrinks to at most 32% of the height.
- **Anchors:** the girl is placed by the bottom-centre of her image. `hand` (where hearts appear) and `hold` (where the cat lands) are fractions of her image (0 to 1 across, 0 to 1 down), measured on the unflipped image.
- **Cat art:** the cat should face right. The game mirrors it when it runs left, and places each image by its centre. `width` is how wide the run pose is drawn; the other poses use the same scale, so poses from one sheet keep their relative sizes. Pose use: `run` between hops, `leap` mid-air, `happy` right after a heart lands, `held` in her arms at the end.
- **Generating new art:** most image tools draw a checkerboard instead of exporting real transparency. If that happens, ask for a plain solid background (pure white or bright green) instead, which is much easier to remove cleanly.
- **Background:** scaled to cover the play area. `focusY` chooses what stays visible when the screen is shorter than the image (0 = top, 1 = bottom).
- If a file fails to load, the game logs a warning in the console and keeps the placeholder.

## Tweaking gameplay

The `CFG` block in `game.js` holds the numbers: `HITS_TO_WIN` (5), `START_HEARTS` (10), `MUSIC_SRC`, `MUSIC_VOLUME`, gravity, throw power, the aim angle clamp, cat speed and hop height (start → end), hit-circle sizes, and `CAT_NAME`.

## Accessibility and mobile notes

- The game is fixed to a portrait column. On landscape phones the HUD moves into the side space.
- The HUD avoids notches and home bars using `env(safe-area-inset-*)`, and its buttons are 52 px.
- Progress is shown as paw shapes (dashed outline vs. solid) **and** as a number. Screen readers hear each hit through a live region.
- `prefers-reduced-motion` gives smaller hops, no spins, fewer particles and no dust motes.
- Every cue is visual, so the game plays fine without sound. Hearts left are shown as filled vs. dashed hearts and as a number, and low counts are announced.
