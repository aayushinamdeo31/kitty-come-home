/* =====================================================================
   Kitty Come Home — game.js
   A cozy Canvas game: toss hearts to coax a playful cat into the girl's arms.

   Sections
     1. ART CONFIG    swap the placeholder drawings for image files here
     2. TUNING        gameplay numbers
     3. SETUP         canvas, layout, safe areas, resize/rotation
     4. ART LOADING
     5. SOUND         tiny synthesized sounds (no audio files)
     6. GAME STATE
     7. INPUT         touch, mouse, pen, keyboard
     8. UPDATE
     9. PLACEHOLDER ART   background, girl, cat, heart, effects
    10. RENDER
    11. HTML UI       progress paws, buttons, tutorial, win card
    12. MAIN LOOP
   ===================================================================== */
'use strict';

/* ---------------------------------------------------------------------
   1. ART CONFIG
   Leave `src` as null to use the built-in Canvas drawings.
   Set a path (for example 'assets/girl.png') to use your own image.
   `poses` is optional: give a separate image per pose, and any pose
   without an image falls back to `src`.
   `width`/`height` are the size the image is drawn at, in game units
   (the play area is always 420 units wide).
   --------------------------------------------------------------------- */
const ART = {
  // Drawn to cover the whole play area (like CSS background-size: cover).
  // focusY picks which part stays visible when the screen is shorter than the image:
  // 0 keeps the top, 0.5 the middle, 1 the bottom (where the girl kneels).
  background: { src: 'assets/background.jpg', focusY: 0.7 },

  // Anchored at the bottom-centre of her feet/knees.
  // Poses: idle, aim, happy, arms (reaching for the cat), hold (cat in arms).
  // hand: where hearts appear, as a fraction of the image (0..1 across, 0..1 down).
  // hold: where the cat sits when it lands in her arms, same units.
  // flip: mirror the image (true puts the cat-food bag on her right, nearer the cat).
  girl: {
    src: 'assets/girl.png',
    poses: { idle: null, aim: null, happy: null, arms: null, hold: null, cry: 'assets/girl-cry.png' },  // cry: same 535x820 canvas as girl.png; missing file = painted fallback
    width: 176, height: 270,
    hand: [0.295, 0.52], hold: [0.47, 0.6], flip: true,
  },

  // Anchored at the centre of the image. Draw the cat facing RIGHT; the game mirrors it.
  // Poses: run, leap, happy (just got a heart), held (in her arms).
  // width: how wide the RUN image is drawn, in game units. Every pose uses the same
  // units-per-pixel, so poses cut from one sheet keep their relative sizes.
  cat: {
    src: 'assets/cat-run.png',
    poses: { run: 'assets/cat-run.png', leap: 'assets/cat-leap.png', happy: 'assets/cat-happy.png', held: 'assets/cat-held.png' },
    width: 130,
  },

  // Anchored at the centre.
  heart: { src: null, width: 30, height: 28 },
};

/* ---------------------------------------------------------------------
   2. TUNING
   --------------------------------------------------------------------- */
const DEG = Math.PI / 180;
const CFG = {
  W: 420,                    // play area width in game units; height adapts to the screen
  HITS_TO_WIN: 5,
  START_HEARTS: 10,          // hearts the player can toss before Mochi gives up
  MUSIC_VOLUME: 0.35,
  MUSIC_SRC: 'assets/Saturday_Morning_Quest.mp3',
  GRAVITY: 620,              // units/s², gives hearts a soft arc
  MIN_SPEED: 260,
  POWER_PER_UNIT: 5.6,       // how much speed each unit of drag adds
  DEAD_ZONE: 16,             // drags shorter than this are ignored (accidental taps)
  ANGLE_MIN: 12 * DEG,       // aim clamp, measured upward from pointing right
  ANGLE_MAX: 128 * DEG,
  HEART_R: 13,
  CAT_R: 36,                 // generous hit circle so it feels kind
  HEART_LIFE: 2.6,           // seconds before a missed heart starts fading
  MAX_HEARTS: 4,
  THROW_COOLDOWN: 0.18,
  CAT_SPEED: [118, 72],      // [start, final] horizontal speed
  CAT_HOP: [74, 38],         // [start, final] hop height
  CAT_HOP_TIME: [0.78, 0.92],
  GIRL_SCALE: 1.1,
  CAT_SCALE: 1.05,
  CAT_NAME: 'Mochi',
};

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const easeInOut = t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
const easeOutBack = t => { const c = 1.7; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };

/* ---------------------------------------------------------------------
   3. SETUP
   --------------------------------------------------------------------- */
const $ = id => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const column = $('column');
const bgCanvas = document.createElement('canvas');
const bgCtx = bgCanvas.getContext('2d');
let bgDirty = true;

const reducedMotionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
let reducedMotion = !!(reducedMotionQuery && reducedMotionQuery.matches);
if (reducedMotionQuery && reducedMotionQuery.addEventListener) {
  reducedMotionQuery.addEventListener('change', e => { reducedMotion = e.matches; });
}

// Layout values, all in game units unless noted.
const L = { H: 800, scale: 1, dpr: 1, cssW: 0, cssH: 0, safeT: 0, safeB: 0, hudBottom: 100, floorY: 700, horizon: 480, girlX: 105 };

function readSafeArea() {
  const cs = getComputedStyle($('safeProbe'));
  return { t: parseFloat(cs.paddingTop) || 0, b: parseFloat(cs.paddingBottom) || 0 };
}

function layout() {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  // Portrait column: on landscape/desktop screens, the game keeps a 3:4 or taller shape.
  const cssW = Math.min(vw, Math.round(vh * 0.75));
  const cssH = vh;
  column.style.width = cssW + 'px';
  column.style.height = cssH + 'px';

  L.cssW = cssW; L.cssH = cssH;
  L.dpr = Math.min(window.devicePixelRatio || 1, 3);
  L.scale = cssW / CFG.W;
  L.H = cssH / L.scale;
  canvas.width = bgCanvas.width = Math.round(cssW * L.dpr);
  canvas.height = bgCanvas.height = Math.round(cssH * L.dpr);

  const safe = readSafeArea();
  // HUD row height in CSS px. On landscape phones the HUD sits beside the column (see styles.css).
  const hudBeside = window.matchMedia('(orientation: landscape) and (max-height: 520px)').matches;
  const hudPx = hudBeside ? -4 : 94;
  L.safeT = safe.t / L.scale;
  L.safeB = safe.b / L.scale;
  L.hudBottom = (safe.t + 12 + hudPx) / L.scale + 6;
  L.floorY = L.H - L.safeB - Math.max(26, L.H * 0.045);
  L.horizon = L.floorY - Math.max(140, (L.floorY - L.hudBottom) * 0.36);
  L.girlX = CFG.W * 0.25;
  bgDirty = true;
  positionTutorial();
}

let resizeTimer = 0;
function onResize() {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(layout, 60);  // wait for rotation to settle
}
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', onResize);
if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);

/* ---------------------------------------------------------------------
   4. ART LOADING
   --------------------------------------------------------------------- */
function loadArt() {
  for (const [key, entry] of Object.entries(ART)) {
    entry.images = {};
    const sources = Object.assign({ default: entry.src }, entry.poses || {});
    for (const [pose, src] of Object.entries(sources)) {
      if (!src) continue;
      const img = new Image();
      img.onload = () => { entry.images[pose] = img; if (key === 'background') bgDirty = true; if (key === 'girl') positionTutorial(); };
      img.onerror = () => console.warn(`[art] Could not load "${src}". Using the placeholder drawing instead.`);
      img.src = src;
    }
  }
}
function artImage(key, pose) {
  const imgs = ART[key].images || {};
  return imgs[pose] || imgs.default || null;
}

/* ---------------------------------------------------------------------
   5. SOUND (Web Audio, synthesized so there are no files to load)
   --------------------------------------------------------------------- */
const Sound = {
  ctx: null,
  enabled: true,
  unlock() {
    Music.start();
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try { this.ctx = new AC(); } catch (e) { return; }
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  },
  tone(freq, dur, { type = 'sine', vol = 0.12, slide = 0, delay = 0 } = {}) {
    if (!this.enabled || !this.ctx) return;
    const c = this.ctx, t = c.currentTime + delay;
    const osc = c.createOscillator(), gain = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(c.destination);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  },
  toss() { this.tone(380, 0.16, { vol: 0.07, slide: 1.9 }); },
  hit() {
    this.tone(880, 0.25, { type: 'triangle', vol: 0.11 });
    this.tone(1318, 0.32, { type: 'triangle', vol: 0.07, delay: 0.07 });
  },
  mew() { this.tone(760, 0.3, { vol: 0.05, slide: 0.62, delay: 0.16 }); },
  fizzle() { this.tone(330, 0.12, { vol: 0.025, slide: 0.75 }); },
  sad() {
    [440, 392, 330, 262].forEach((f, i) => this.tone(f, 0.5, { type: 'triangle', vol: 0.08, delay: i * 0.22 }));
  },
  win() {
    [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.45, { type: 'triangle', vol: 0.09, delay: i * 0.12 }));
  },
};

/* Background music: loops while the sound toggle is on. Browsers only allow audio after a
   tap, so it starts on the first pointer/key press (Sound.unlock calls Music.start). */
const Music = {
  el: null,
  wanted: false,        // a tap has happened and sound is on
  init() {
    if (this.el) return;
    try {
      this.el = new Audio(CFG.MUSIC_SRC);
      this.el.loop = true;
      this.el.preload = 'auto';
      this.el.volume = CFG.MUSIC_VOLUME;
    } catch (_) { this.el = null; }
  },
  start() {
    this.wanted = true;
    this.sync();
  },
  sync() {
    this.init();
    if (!this.el) return;
    if (this.wanted && Sound.enabled && !document.hidden) {
      const p = this.el.play();
      if (p && p.catch) p.catch(() => { /* blocked until the next tap */ });
    } else {
      this.el.pause();
    }
  },
};

/* ---------------------------------------------------------------------
   6. GAME STATE
   --------------------------------------------------------------------- */
const S = {
  mode: 'play',              // 'play' → 'reunion' → 'won', or 'play' → 'lost'
  left: 10,                  // hearts still available to toss
  loseT: 0,
  t: 0,
  hits: 0,
  thrown: 0,
  hearts: [],
  particles: [],
  texts: [],
  motes: [],
  cat: null,
  girl: null,
  aim: null,                 // active pointer drag
  kb: { active: false, angle: 58 * DEG, power: 0.62 },
  cooldown: 0,
  tutorial: true,
  idleT: 0,
  reunionT: 0,
  caught: false,
  heartRain: 0,
};

function newCat() {
  return {
    x: CFG.W * 0.66, y: 0, baseY: null, dir: -1,
    hopT: 0, hopDur: CFG.CAT_HOP_TIME[0], squash: 0,
    happyT: 0, pose: 'run', rot: 0, from: null,
  };
}
function newGirl() {
  return { mood: 'idle', moodT: 0, throwT: 0, lastAng: 60 * DEG, blinkT: 2.5, blink: 0 };
}

function resetGame() {
  S.mode = 'play';
  S.hits = 0; S.thrown = 0; S.left = CFG.START_HEARTS; S.loseT = 0;
  S.hearts = []; S.particles = []; S.texts = [];
  S.cat = newCat(); S.girl = newGirl();
  S.aim = null; S.cooldown = 0; S.idleT = 0;
  S.reunionT = 0; S.caught = false; S.heartRain = 0;
  canvas.classList.remove('aiming');
  hideWin(); hideLose();
  renderProgress(false);
  renderHearts(false);
}

function initMotes() {
  S.motes = [];
  for (let i = 0; i < 16; i++) S.motes.push({ x: rand(110, 330), y: rand(0.15, 0.8), r: rand(0.8, 2), sp: rand(4, 10), ph: rand(0, 6.28) });
}

/* ---------------------------------------------------------------------
   7. INPUT
   --------------------------------------------------------------------- */
function toWorld(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / L.scale, y: (e.clientY - r.top) / L.scale };
}
// Where the girl's hand, head and arms are, for either the image or the drawn placeholder.
function girlImageMode() { return !!artImage('girl'); }
// On short screens (landscape, desktop) the image girl shrinks so the cat keeps room to play.
function girlSize() {
  const a = ART.girl, h = Math.min(a.height, L.H * 0.32);
  return { w: a.width * h / a.height, h };
}
function girlPoint(fr) {
  const a = ART.girl, z = girlSize(), fx = a.flip ? 1 - fr[0] : fr[0];
  return { x: L.girlX + (fx - 0.5) * z.w, y: L.floorY - z.h + fr[1] * z.h };
}
function girlTop() { return girlImageMode() ? L.floorY - girlSize().h : L.floorY - 165 * CFG.GIRL_SCALE; }
function shoulder() {
  if (girlImageMode()) return girlPoint(ART.girl.hand);
  return { x: L.girlX + 17 * CFG.GIRL_SCALE, y: L.floorY - 76 * CFG.GIRL_SCALE };
}
function launchOrigin(ang) {
  const s = shoulder(), r = girlImageMode() ? 14 : 30;
  return { x: s.x + Math.cos(ang) * r, y: s.y - Math.sin(ang) * r };
}
function maxSpeed() {
  // Cap power so even the strongest throw peaks just below the HUD.
  const o = launchOrigin(90 * DEG);
  return Math.sqrt(2 * CFG.GRAVITY * Math.max(140, o.y - (L.hudBottom + 8)));
}
// Turn a pull vector (pointing where the heart should go) into a clamped launch.
function launchFromPull(px, py) {
  const len = Math.hypot(px, py);
  if (len < CFG.DEAD_ZONE) return null;
  let ang = Math.atan2(-py, px);                           // upward-positive angle
  ang = ang < -Math.PI / 2 ? CFG.ANGLE_MAX : clamp(ang, CFG.ANGLE_MIN, CFG.ANGLE_MAX);
  const vmax = maxSpeed();
  const speed = clamp(CFG.MIN_SPEED + (len - CFG.DEAD_ZONE) * CFG.POWER_PER_UNIT, CFG.MIN_SPEED, vmax);
  return launch(ang, speed);
}
function launch(ang, speed) {
  return { ang, speed, vx: Math.cos(ang) * speed, vy: -Math.sin(ang) * speed };
}
function keyboardLaunch() {
  return launch(S.kb.angle, lerp(CFG.MIN_SPEED, maxSpeed(), S.kb.power));
}

canvas.addEventListener('pointerdown', e => {
  Sound.unlock();
  if (S.mode !== 'play' || S.aim) return;
  const p = toWorld(e), s = shoulder();
  // Start near the girl, or anywhere in the lower part of the screen (easy one-thumb reach).
  if (p.y < L.H * 0.45 && Math.hypot(p.x - s.x, p.y - s.y) > 160) return;
  e.preventDefault();
  try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* older browsers */ }
  S.aim = { id: e.pointerId, sx: p.x, sy: p.y, x: p.x, y: p.y };
  S.kb.active = false;
  canvas.classList.add('aiming');
});
canvas.addEventListener('pointermove', e => {
  if (!S.aim || e.pointerId !== S.aim.id) return;
  e.preventDefault();
  const p = toWorld(e);
  S.aim.x = p.x; S.aim.y = p.y;
});
function endAim(e, cancelled) {
  if (!S.aim || e.pointerId !== S.aim.id) return;
  const v = cancelled ? null : launchFromPull(S.aim.sx - S.aim.x, S.aim.sy - S.aim.y);
  S.aim = null;
  canvas.classList.remove('aiming');
  if (v) throwHeart(v);
}
canvas.addEventListener('pointerup', e => endAim(e, false));
canvas.addEventListener('pointercancel', e => endAim(e, true));
canvas.addEventListener('contextmenu', e => e.preventDefault());
// Belt and braces for iOS Safari: stop page scroll, pinch and double-tap zoom during play.
document.addEventListener('touchmove', e => { if (e.target === canvas || e.touches.length > 1) e.preventDefault(); }, { passive: false });
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('dblclick', e => e.preventDefault());

// Keyboard: arrows aim, Space/Enter tosses.
window.addEventListener('keydown', e => {
  if (S.mode !== 'play') return;
  const kb = S.kb;
  const tag = (document.activeElement && document.activeElement.tagName) || '';
  const k = e.key;
  if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowUp' || k === 'ArrowDown') {
    e.preventDefault();
    Sound.unlock();
    kb.active = true;
    if (k === 'ArrowLeft') kb.angle = clamp(kb.angle + 3 * DEG, CFG.ANGLE_MIN, CFG.ANGLE_MAX);
    if (k === 'ArrowRight') kb.angle = clamp(kb.angle - 3 * DEG, CFG.ANGLE_MIN, CFG.ANGLE_MAX);
    if (k === 'ArrowUp') kb.power = clamp(kb.power + 0.04, 0, 1);
    if (k === 'ArrowDown') kb.power = clamp(kb.power - 0.04, 0, 1);
  } else if ((k === ' ' || k === 'Enter') && tag !== 'BUTTON') {
    e.preventDefault();
    Sound.unlock();
    kb.active = true;
    throwHeart(keyboardLaunch());
  }
});

function throwHeart(v) {
  if (S.mode !== 'play' || S.cooldown > 0) return;
  if (S.hearts.filter(h => h.state === 'fly').length >= CFG.MAX_HEARTS) return;
  const o = launchOrigin(v.ang);
  S.hearts.push({ x: o.x, y: o.y, vx: v.vx, vy: v.vy, age: 0, state: 'fly', fadeT: 0, spin: 0, wob: rand(0, 6) });
  S.thrown++;
  S.left--;
  renderHearts(true);
  S.cooldown = CFG.THROW_COOLDOWN;
  S.idleT = 0;
  S.girl.throwT = 0.35;
  S.girl.lastAng = v.ang;
  Sound.toss();
  if (S.tutorial) { S.tutorial = false; setTutorialVisible(false); }
}

/* ---------------------------------------------------------------------
   8. UPDATE
   --------------------------------------------------------------------- */
function catZone(p, hopH) {
  const minBase = L.hudBottom + 44 + hopH;                       // keep the hop's peak below the HUD
  const maxBase = Math.max(minBase, girlTop() - 52);           // stay above the girl's head
  const span = maxBase - minBase;
  const wander = Math.min(60, span * 0.3) * (1 - p) * (0.5 + 0.5 * Math.sin(S.t * 0.45));
  return clamp(lerp(minBase, maxBase, p * 0.92) + wander, minBase, maxBase);
}

function updateCat(dt) {
  const c = S.cat, p = S.hits / CFG.HITS_TO_WIN;
  const motion = reducedMotion ? 0.55 : 1;
  const speed = lerp(CFG.CAT_SPEED[0], CFG.CAT_SPEED[1], p) * (reducedMotion ? 0.8 : 1);
  const hopH = lerp(CFG.CAT_HOP[0], CFG.CAT_HOP[1], p) * motion;
  const target = catZone(p, hopH);
  if (c.baseY == null) c.baseY = target;
  c.baseY += (target - c.baseY) * Math.min(1, dt * 2.4);
  c.squash = Math.max(0, c.squash - dt * 4);

  if (c.happyT > 0) {
    // Just got a heart: pause, float, and look pleased.
    c.happyT = Math.max(0, c.happyT - dt);
    c.pose = 'happy';
    c.rot *= 0.85;
    c.y += ((c.baseY - 14 - Math.abs(Math.sin(S.t * 9)) * 6 * motion) - c.y) * Math.min(1, dt * 10);
    if (c.happyT === 0) { c.hopT = 0; }
    return;
  }

  c.hopT += dt / c.hopDur;
  if (c.hopT >= 1) {
    c.hopT -= 1;
    c.squash = 1;
    c.hopDur = lerp(CFG.CAT_HOP_TIME[0], CFG.CAT_HOP_TIME[1], p) * rand(0.9, 1.12);
    if (Math.random() < 0.22) c.dir *= -1;                     // occasional change of mind
  }
  c.x += c.dir * speed * dt;
  const margin = 56;
  if (c.x < margin) { c.x = margin; c.dir = 1; }
  if (c.x > CFG.W - margin) { c.x = CFG.W - margin; c.dir = -1; }

  const lift = Math.sin(Math.PI * c.hopT) * hopH;
  c.y = c.baseY - lift;
  c.rot = -Math.cos(Math.PI * c.hopT) * 0.2 * motion;
  c.pose = (c.hopT > 0.12 && c.hopT < 0.88) ? 'leap' : 'run';
}

function updateHearts(dt) {
  const c = S.cat;
  const R = CFG.HEART_R;
  for (const h of S.hearts) {
    h.age += dt;
    if (h.state === 'fly') {
      h.vy += CFG.GRAVITY * dt;
      h.x += h.vx * dt;
      h.y += h.vy * dt;
      h.spin = Math.sin(h.age * 6 + h.wob) * 0.25;
      // Soft side walls keep stray hearts on screen.
      if (h.x < R) { h.x = R; h.vx = Math.abs(h.vx) * 0.55; }
      if (h.x > CFG.W - R) { h.x = CFG.W - R; h.vx = -Math.abs(h.vx) * 0.55; }

      if (S.mode === 'play' && c.happyT < 0.35 && Math.hypot(h.x - c.x, h.y - c.y) < CFG.CAT_R + R) {
        onHit(h);
        continue;
      }
      // A miss just drifts up and fades. No penalty.
      if (h.age > CFG.HEART_LIFE || (h.vy > 0 && h.y > L.floorY - 30)) {
        h.state = 'fade';
        h.fadeT = 0;
        Sound.fizzle();
      }
    } else if (h.state === 'fade') {
      h.fadeT += dt;
      h.vx *= 0.92;
      h.vy += (-36 - h.vy) * Math.min(1, dt * 5);
      h.x += h.vx * dt;
      h.y += h.vy * dt;
    }
  }
  S.hearts = S.hearts.filter(h => h.state !== 'dead' && !(h.state === 'fade' && h.fadeT > 0.7));
}

const HIT_WORDS = ['Mrrp!', 'Purr~', 'Closer!', 'Almost home!', 'Gotcha!'];

function onHit(h) {
  h.state = 'dead';
  S.hits++;
  const c = S.cat;
  burst(h.x, h.y, reducedMotion ? 6 : 14);
  S.texts.push({ text: HIT_WORDS[Math.min(S.hits, HIT_WORDS.length) - 1], x: clamp(c.x, 70, CFG.W - 70), y: c.y - 54, life: 1.2, max: 1.2 });
  c.happyT = 0.85;
  c.squash = 1;
  c.dir = c.x > L.girlX ? -1 : 1;           // turn toward the girl
  S.girl.mood = 'happy';
  S.girl.moodT = 1.0;
  Sound.hit();
  Sound.mew();
  if (navigator.vibrate && !reducedMotion) { try { navigator.vibrate(18); } catch (_) {} }
  renderProgress(true);
  announce(S.hits < CFG.HITS_TO_WIN
    ? `A heart reached ${CFG.CAT_NAME}! ${S.hits} of ${CFG.HITS_TO_WIN}. ${CFG.CAT_NAME} comes a little closer.`
    : `${CFG.CAT_NAME} is coming home!`);
  if (S.hits >= CFG.HITS_TO_WIN) startReunion();
}

function startReunion() {
  S.mode = 'reunion';
  S.reunionT = 0;
  S.aim = null;
  S.kb.active = false;
  canvas.classList.remove('aiming');
  for (const h of S.hearts) if (h.state === 'fly') { h.state = 'fade'; h.fadeT = 0; }
}

function armsPoint() {
  if (girlImageMode()) return girlPoint(ART.girl.hold);
  return { x: L.girlX + 3 * CFG.GIRL_SCALE, y: L.floorY - 66 * CFG.GIRL_SCALE };
}

function updateReunion(dt) {
  S.reunionT += dt;
  const c = S.cat, g = S.girl, t = S.reunionT;
  const T1 = reducedMotion ? 0.25 : 0.7;          // happy wiggle
  const T2 = T1 + (reducedMotion ? 0.8 : 1.15);   // leap into arms
  if (t < T1) {
    c.pose = 'happy';
    c.rot = reducedMotion ? 0 : (t / T1) * Math.PI * 2;
    c.from = { x: c.x, y: c.y };
    g.mood = 'arms';
  } else if (t < T2) {
    const k = easeInOut((t - T1) / (T2 - T1));
    const a = c.from, b = armsPoint();
    const ctrl = { x: (a.x + b.x) / 2 + 30, y: Math.min(a.y, b.y) - (reducedMotion ? 30 : 110) };
    c.x = (1 - k) * (1 - k) * a.x + 2 * (1 - k) * k * ctrl.x + k * k * b.x;
    c.y = (1 - k) * (1 - k) * a.y + 2 * (1 - k) * k * ctrl.y + k * k * b.y;
    c.dir = b.x < a.x ? -1 : 1;
    c.pose = 'leap';
    c.rot = reducedMotion ? 0 : Math.sin(k * Math.PI) * -0.3;
    g.mood = 'arms';
  } else {
    if (!S.caught) {
      S.caught = true;
      const b = armsPoint();
      c.x = b.x; c.y = b.y; c.rot = 0; c.dir = 1;
      burst(b.x, b.y - 30, reducedMotion ? 8 : 24, true);
      Sound.win();
      announce(`${CFG.CAT_NAME} landed safely in her arms. Home at last!`);
    }
    c.pose = 'held';
    g.mood = 'hold';
    if (t > T2 + (reducedMotion ? 0.6 : 1.4) && S.mode === 'reunion') {
      S.mode = 'won';
      showWin();
    }
  }
}

// Out of hearts with the cat still away: the girl cries.
function loseGame() {
  S.mode = 'lost';
  S.loseT = 0;
  S.aim = null;
  S.kb.active = false;
  S.girl.mood = 'cry';
  canvas.classList.remove('aiming');
  Sound.sad();
  announce(`No hearts left, and ${CFG.CAT_NAME} is still away. The girl is crying. Press Play again to try once more.`);
}

function burst(x, y, n, big) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2), sp = rand(60, big ? 230 : 170);
    const isHeart = i % 3 === 0;
    S.particles.push({
      kind: isHeart ? 'heart' : 'spark',
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40,
      life: rand(0.6, 1.1), max: 1, size: isHeart ? rand(5, 8) : rand(4, 8),
      rot: rand(0, 6), vr: rand(-4, 4),
      color: isHeart ? (Math.random() < 0.5 ? '#ff7aa2' : '#ff9fbd') : (Math.random() < 0.5 ? '#ffd76a' : '#fff4c2'),
    });
    S.particles[S.particles.length - 1].max = S.particles[S.particles.length - 1].life;
  }
  S.particles.push({ kind: 'ring', x, y, life: 0.5, max: 0.5, size: 10 });
}

function updateEffects(dt) {
  for (const p of S.particles) {
    p.life -= dt;
    if (p.kind === 'ring') continue;
    p.vx *= 1 - dt * 2.2;
    p.vy = p.vy * (1 - dt * 2.2) + (p.kind === 'heart' ? -30 : 60) * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rot += p.vr * dt;
  }
  S.particles = S.particles.filter(p => p.life > 0);
  for (const t of S.texts) { t.life -= dt; t.y -= 34 * dt; }
  S.texts = S.texts.filter(t => t.life > 0);

  // Gentle rising hearts once the cat is home.
  if (S.caught) {
    S.heartRain -= dt;
    if (S.heartRain <= 0) {
      S.heartRain = reducedMotion ? 0.9 : 0.28;
      const b = armsPoint();
      S.particles.push({ kind: 'heart', x: b.x + rand(-50, 60), y: b.y - rand(40, 90), vx: rand(-10, 10), vy: -40, life: 2, max: 2, size: rand(6, 10), rot: 0, vr: 0, color: '#ff8fb0' });
    }
  }
}

function updateGirl(dt) {
  const g = S.girl;
  g.throwT = Math.max(0, g.throwT - dt);
  g.blinkT -= dt;
  if (g.blinkT <= 0) { g.blink = 0.14; g.blinkT = rand(2.2, 4.5); }
  g.blink = Math.max(0, g.blink - dt);
  if (S.mode === 'play') {
    if (g.moodT > 0) { g.moodT -= dt; if (g.moodT <= 0) g.mood = 'idle'; }
    if (g.mood !== 'happy') g.mood = (S.aim || S.kb.active) ? 'aim' : 'idle';
  }
}

function update(dt) {
  S.t += dt;
  S.cooldown = Math.max(0, S.cooldown - dt);
  if (S.mode === 'play' || S.mode === 'lost') {
    updateCat(dt);
    if (S.mode === 'lost') {
      S.loseT += dt;
      if (S.loseT > 1.4 && ui.lose.hidden) showLose();
    } else if (S.left <= 0 && !S.hearts.some(h => h.state === 'fly')) {
      loseGame();
    }
    S.idleT += dt;
    // Bring the tip back if nobody has thrown for a while on the first try.
    if (!S.tutorial && S.hits === 0 && S.thrown === 0 && S.idleT > 8) { S.tutorial = true; setTutorialVisible(true); }
  } else {
    updateReunion(dt);
  }
  updateHearts(dt);
  updateGirl(dt);
  updateEffects(dt);
}

/* ---------------------------------------------------------------------
   9. PLACEHOLDER ART
   Each draw function first checks for an image from ART, then falls back
   to the Canvas drawing. Coordinates are in game units.
   --------------------------------------------------------------------- */
const OUTLINE = '#4f2a38';
const PAL = {
  skin: '#f8d5bf', skinShade: '#efbca3', blush: 'rgba(240,120,135,0.45)',
  hair: '#6e1f3a', hairLight: '#8f3354', bow: '#f2c14e', bowShade: '#d9a434',
  shirt: '#b99ad6', shirtShade: '#a283c4', pants: '#7b2b45', pantsStripe: '#984460', shoe: '#5a1d33',
  catGrey: '#a5a8b5', catGreyDark: '#878a98', catWhite: '#fbf9f5', catPink: '#f4a7b6', eye: '#2d2430',
};

function drawImageAnchored(g, img, x, y, w, h, ax, ay, flip) {
  g.save();
  g.translate(x, y);
  if (flip) g.scale(-1, 1);
  g.drawImage(img, -w * ax, -h * ay, w, h);
  g.restore();
}

function ell(g, x, y, rx, ry, rot = 0) { g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); }
function circ(g, x, y, r) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); }
function fillStroke(g, fill, lw = 2.4, stroke = OUTLINE) {
  g.fillStyle = fill; g.fill();
  if (lw) { g.lineWidth = lw; g.strokeStyle = stroke; g.stroke(); }
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
// Scalloped ellipse: the "fluffy" outline used for the cat.
function fluffPath(g, cx, cy, rx, ry, bumps, depth) {
  g.beginPath();
  for (let i = 0; i <= bumps; i++) {
    const a = (i / bumps) * Math.PI * 2;
    const px = cx + Math.cos(a) * rx, py = cy + Math.sin(a) * ry;
    if (i === 0) { g.moveTo(px, py); continue; }
    const m = a - Math.PI / bumps;
    g.quadraticCurveTo(cx + Math.cos(m) * rx * (1 + depth), cy + Math.sin(m) * ry * (1 + depth), px, py);
  }
  g.closePath();
}
function limb(g, x1, y1, x2, y2, w, color, cx, cy) {
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const [col, lw] of [[OUTLINE, w + 4.4], [color, w]]) {
    g.beginPath();
    g.moveTo(x1, y1);
    if (cx !== undefined) g.quadraticCurveTo(cx, cy, x2, y2); else g.lineTo(x2, y2);
    g.strokeStyle = col; g.lineWidth = lw; g.stroke();
  }
}

/* ---- Heart ---- */
function heartPath(g, s) {
  g.beginPath();
  g.moveTo(0, s * 0.85);
  g.bezierCurveTo(-s * 1.45, -s * 0.15, -s * 0.72, -s * 1.15, 0, -s * 0.45);
  g.bezierCurveTo(s * 0.72, -s * 1.15, s * 1.45, -s * 0.15, 0, s * 0.85);
  g.closePath();
}
function drawHeart(g, x, y, s, alpha = 1, rot = 0) {
  g.save();
  g.globalAlpha *= alpha;
  g.translate(x, y);
  g.rotate(rot);
  const img = artImage('heart');
  if (img) {
    const k = s / 14;
    g.drawImage(img, -ART.heart.width * k / 2, -ART.heart.height * k / 2, ART.heart.width * k, ART.heart.height * k);
  } else {
    heartPath(g, s);
    const gr = g.createLinearGradient(0, -s, 0, s);
    gr.addColorStop(0, '#ff8fb0'); gr.addColorStop(1, '#e2557a');
    fillStroke(g, gr, Math.max(1.4, s * 0.16), '#8a2442');
    ell(g, -s * 0.42, -s * 0.38, s * 0.22, s * 0.14, -0.6);
    g.fillStyle = 'rgba(255,255,255,0.85)'; g.fill();
  }
  g.restore();
}

/* ---- Background: the girl's cozy living room ---- */
function paintBackground() {
  const g = bgCtx;
  g.setTransform(L.dpr * L.scale, 0, 0, L.dpr * L.scale, 0, 0);
  g.clearRect(0, 0, CFG.W, L.H);
  const img = artImage('background');
  if (img) {
    const k = Math.max(CFG.W / img.width, L.H / img.height);
    const fy = ART.background.focusY == null ? 0.5 : ART.background.focusY;
    g.drawImage(img, (CFG.W - img.width * k) / 2, (L.H - img.height * k) * fy, img.width * k, img.height * k);
  } else {
    drawRoom(g);
  }
  bgDirty = false;
}

function drawRoom(g) {
  const W = CFG.W, H = L.H, hz = L.horizon;

  // Wall
  let gr = g.createLinearGradient(0, 0, 0, hz);
  gr.addColorStop(0, '#e8d9e5');
  gr.addColorStop(1, '#f5e7de');
  g.fillStyle = gr; g.fillRect(0, 0, W, hz);
  g.fillStyle = 'rgba(255,255,255,0.18)';
  for (let x = 14; x < W; x += 30) g.fillRect(x, 0, 12, hz);

  // Window with sheer curtains and afternoon light
  const wTop = Math.max(L.hudBottom - 6, hz * 0.14);
  const wh = Math.min((hz - wTop) * 0.62, 270);
  const wx = 132, ww = 158;
  // light rays to the floor
  g.save();
  g.globalAlpha = 0.22;
  gr = g.createLinearGradient(wx, wTop, wx + 120, L.floorY);
  gr.addColorStop(0, '#fff3cf'); gr.addColorStop(1, 'rgba(255,236,190,0)');
  g.fillStyle = gr;
  g.beginPath();
  g.moveTo(wx + 10, wTop + wh); g.lineTo(wx + ww - 6, wTop + wh);
  g.lineTo(wx + ww + 120, L.floorY + 20); g.lineTo(wx + 50, L.floorY + 20);
  g.closePath(); g.fill();
  g.restore();

  roundRect(g, wx - 10, wTop - 10, ww + 20, wh + 20, 8);
  fillStroke(g, '#fbf4ea', 2, 'rgba(120,80,80,0.25)');
  gr = g.createLinearGradient(0, wTop, 0, wTop + wh);
  gr.addColorStop(0, '#fffdf6'); gr.addColorStop(0.65, '#fff1d6'); gr.addColorStop(1, '#f6e2bf');
  g.fillStyle = gr; g.fillRect(wx, wTop, ww, wh);
  // soft garden outside
  g.fillStyle = 'rgba(170,200,150,0.45)';
  for (let i = 0; i < 6; i++) { circ(g, wx + 12 + i * 28, wTop + wh - 6, 22 + (i % 2) * 8); g.fill(); }
  g.fillStyle = 'rgba(150,185,135,0.35)';
  for (let i = 0; i < 4; i++) { circ(g, wx + 30 + i * 40, wTop + wh + 4, 26); g.fill(); }
  g.fillStyle = '#fbf4ea';
  g.fillRect(wx + ww / 2 - 3, wTop, 6, wh);
  g.fillRect(wx, wTop + wh * 0.48, ww, 6);
  g.fillRect(wx - 16, wTop + wh + 8, ww + 32, 9);              // sill
  g.fillStyle = 'rgba(120,80,80,0.15)'; g.fillRect(wx - 16, wTop + wh + 16, ww + 32, 3);
  // curtain rod + sheer curtains
  g.fillStyle = '#c9a27a'; roundRect(g, wx - 34, wTop - 22, ww + 68, 5, 2.5); g.fill();
  for (const side of [-1, 1]) {
    const cx = side < 0 ? wx - 30 : wx + ww + 30;
    const inner = side < 0 ? wx + 18 : wx + ww - 18;
    g.beginPath();
    g.moveTo(cx, wTop - 20);
    g.lineTo(inner, wTop - 20);
    g.quadraticCurveTo(inner - side * 30, wTop + wh * 0.5, cx + side * 4, wTop + wh + 30);
    g.lineTo(cx, wTop + wh + 30);
    g.closePath();
    g.fillStyle = 'rgba(255,255,255,0.62)'; g.fill();
    g.strokeStyle = 'rgba(200,170,170,0.18)'; g.lineWidth = 1.2;
    for (let i = 1; i < 4; i++) {
      g.beginPath();
      const fx = lerp(cx, inner, i / 4);
      g.moveTo(fx, wTop - 18); g.quadraticCurveTo(fx - side * 14, wTop + wh * 0.5, lerp(cx, cx + side * 4, i / 4) + side * 2, wTop + wh + 28);
      g.stroke();
    }
  }

  // Picture frame
  const pfY = Math.max(L.hudBottom + 4, hz * 0.2);
  roundRect(g, 26, pfY, 54, 44, 3); fillStroke(g, '#f7efe6', 3, '#b98e72');
  g.fillStyle = '#e9cfd6'; g.fillRect(32, pfY + 6, 42, 32);
  g.fillStyle = '#c98fa0'; heartPath(g, 6); g.save(); g.translate(53, pfY + 22); heartPath(g, 7); g.fill(); g.restore();

  // Bookshelf on the right
  const bx = W - 86, bTop = Math.max(L.hudBottom - 10, hz - 330), bBot = hz + 14;
  roundRect(g, bx, bTop, 96, bBot - bTop, 4); fillStroke(g, '#f6efe7', 2, 'rgba(120,80,80,0.25)');
  g.fillStyle = '#e4d6d6'; g.fillRect(bx + 8, bTop + 8, 88, bBot - bTop - 16);
  const shelves = 4, sh = (bBot - bTop - 16) / shelves;
  const bookColors = ['#6f86aa', '#8e4a5c', '#7f9c7b', '#d6b26b', '#a8738b', '#5f7393', '#c27b5d'];
  for (let s = 0; s < shelves; s++) {
    const y = bTop + 8 + sh * (s + 1);
    g.fillStyle = '#f6efe7'; g.fillRect(bx + 8, y - 5, 88, 6);
    if (s % 2 === 1) {
      let x = bx + 12;
      for (let b = 0; b < 7 && x < W; b++) {
        const bw = 8 + (b * 7) % 5, bh = sh * (0.55 + ((b * 13) % 5) * 0.06);
        g.fillStyle = bookColors[(b + s) % bookColors.length];
        roundRect(g, x, y - 5 - bh, bw, bh, 1.5); g.fill();
        x += bw + 1.5;
      }
    } else {
      drawPottedPlant(g, bx + 34, y - 5, 0.8);
    }
  }

  // Wood floor
  gr = g.createLinearGradient(0, hz, 0, H);
  gr.addColorStop(0, '#c48e66'); gr.addColorStop(1, '#a3704d');
  g.fillStyle = gr; g.fillRect(0, hz, W, H - hz);
  g.strokeStyle = 'rgba(90,50,30,0.16)'; g.lineWidth = 1.2;
  for (let i = 1, y = hz; y < H; i++) {
    y = hz + i * i * 3.2 + i * 8;
    g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
    const off = (i * 97) % W;
    g.beginPath(); g.moveTo(off, y); g.lineTo(off, y - (i * 2 + 8)); g.stroke();
  }
  // baseboard
  g.fillStyle = '#f7efe6'; g.fillRect(0, hz - 9, W, 10);
  g.fillStyle = 'rgba(120,80,60,0.18)'; g.fillRect(0, hz, W, 2);

  // Sofa with a knit throw (left)
  drawSofa(g, -36, hz);

  // Floor plant beside the bookshelf
  drawPottedPlant(g, W - 112, hz + 18, 1.25);

  // Rug (burgundy with a cream pattern, in gentle perspective)
  const rTop = hz + (L.floorY - hz) * 0.3, rBot = H + 30;
  const quad = (inset) => {
    const t = inset / (rBot - rTop);
    g.beginPath();
    g.moveTo(40 + inset * 1.2, rTop + inset);
    g.lineTo(W - 40 - inset * 1.2, rTop + inset);
    g.lineTo(W + 40 - inset * 1.2, rBot - inset);
    g.lineTo(-40 + inset * 1.2, rBot - inset);
    g.closePath();
    return t;
  };
  quad(0); fillStroke(g, '#7d2a3e', 0);
  g.save(); g.globalAlpha = 0.25; quad(-3); g.strokeStyle = '#4f1a27'; g.lineWidth = 3; g.stroke(); g.restore();
  quad(9); g.strokeStyle = '#e9d0bd'; g.lineWidth = 2; g.stroke();
  quad(16); g.fillStyle = '#93394f'; g.fill();
  quad(24); g.strokeStyle = 'rgba(233,208,189,0.8)'; g.lineWidth = 1.5; g.stroke();
  quad(26); g.fillStyle = '#7d2a3e'; g.fill();
  // dotted border motif
  g.fillStyle = 'rgba(240,215,190,0.7)';
  for (let x = 62; x < W - 50; x += 14) { circ(g, x, rTop + 12.5, 1.6); g.fill(); }
  // central medallion
  const mx = W * 0.56, my = rTop + (L.floorY - rTop) * 0.55;
  g.save();
  g.translate(mx, my); g.scale(1, 0.42);
  for (const [r, c, w] of [[95, 'rgba(233,208,189,0.55)', 2], [70, 'rgba(233,208,189,0.4)', 6], [40, 'rgba(233,208,189,0.55)', 2]]) {
    circ(g, 0, 0, r); g.strokeStyle = c; g.lineWidth = w; g.stroke();
  }
  g.fillStyle = 'rgba(233,208,189,0.5)';
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; circ(g, Math.cos(a) * 55, Math.sin(a) * 55, 6); g.fill(); }
  g.restore();
  g.fillStyle = 'rgba(230,200,180,0.25)';
  for (let i = 0; i < 40; i++) {
    const x = 50 + ((i * 73) % (W - 100)), y = rTop + 30 + ((i * 41) % Math.max(10, (H - rTop - 40)));
    circ(g, x, y, 2.2); g.fill();
  }

  // Afternoon glow from the window, and a soft vignette.
  gr = g.createRadialGradient(wx + ww / 2, wTop + wh / 2, 20, wx + ww / 2, wTop + wh / 2, 420);
  gr.addColorStop(0, 'rgba(255,232,180,0.35)'); gr.addColorStop(1, 'rgba(255,232,180,0)');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  gr = g.createRadialGradient(W / 2, H * 0.45, H * 0.3, W / 2, H * 0.5, H * 0.85);
  gr.addColorStop(0, 'rgba(80,40,50,0)'); gr.addColorStop(1, 'rgba(80,40,50,0.18)');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  // A light haze pushes the room back so the characters pop.
  g.fillStyle = 'rgba(255,246,238,0.1)'; g.fillRect(0, 0, W, H);
}

function drawPottedPlant(g, x, y, s) {
  g.save();
  g.translate(x, y); g.scale(s, s);
  g.fillStyle = '#6f9a6a';
  for (const [lx, ly, r, a] of [[-10, -26, 9, -0.6], [10, -28, 9, 0.6], [0, -36, 10, 0], [-14, -16, 8, -1], [14, -17, 8, 1]]) {
    ell(g, lx, ly, r * 0.6, r, a); g.fill();
  }
  g.fillStyle = '#5c8659';
  ell(g, 0, -24, 5, 10, 0); g.fill();
  g.beginPath(); g.moveTo(-12, -12); g.lineTo(12, -12); g.lineTo(9, 4); g.lineTo(-9, 4); g.closePath();
  g.fillStyle = '#c97b5a'; g.fill();
  g.fillStyle = '#b56a4c'; g.fillRect(-13, -14, 26, 5);
  g.restore();
}

function drawSofa(g, x, hz) {
  g.save();
  g.translate(x, hz);
  const base = '#d9c7b7', shade = '#c5b0a0';
  // legs
  g.fillStyle = '#7a5038';
  roundRect(g, 30, 4, 8, 14, 2); g.fill();
  roundRect(g, 150, 4, 8, 14, 2); g.fill();
  // back
  roundRect(g, 8, -112, 160, 92, 22); fillStroke(g, base, 2, 'rgba(110,80,70,0.35)');
  // seat
  roundRect(g, 0, -42, 178, 48, 14); fillStroke(g, shade, 2, 'rgba(110,80,70,0.35)');
  roundRect(g, 14, -54, 140, 22, 10); fillStroke(g, base, 1.5, 'rgba(110,80,70,0.3)');
  // arm (right side, facing the room)
  roundRect(g, 148, -76, 42, 82, 18); fillStroke(g, base, 2, 'rgba(110,80,70,0.35)');
  // knit throw draped over the back
  g.beginPath();
  g.moveTo(40, -112); g.quadraticCurveTo(80, -122, 112, -110);
  g.lineTo(118, -30); g.quadraticCurveTo(84, -20, 50, -34);
  g.closePath();
  fillStroke(g, '#f3ebe0', 1.5, 'rgba(160,130,110,0.4)');
  g.strokeStyle = 'rgba(190,165,145,0.55)'; g.lineWidth = 1.4;
  for (let cx = 54; cx <= 104; cx += 12) {
    for (let cy = -104; cy < -40; cy += 9) {
      g.beginPath(); g.moveTo(cx - 3, cy); g.lineTo(cx, cy + 4); g.lineTo(cx + 3, cy); g.stroke();
    }
  }
  g.restore();
}

/* ---- Girl ---- */
function drawGirl(g, layer) {
  const gs = S.girl;
  const x = L.girlX, y = L.floorY;
  const img = artImage('girl', gs.mood);
  if (img) {
    if (layer === 'base') drawGirlImage(g, img, gs, x, y);
    return;
  }
  g.save();
  g.translate(x, y);
  g.scale(CFG.GIRL_SCALE, CFG.GIRL_SCALE);
  if (layer === 'arms') { if (gs.mood === 'hold') drawHoldArms(g); g.restore(); return; }

  const breathe = reducedMotion ? 0 : Math.sin(S.t * 2.2) * 0.8;
  const happy = gs.mood === 'happy' || gs.mood === 'hold';
  const hop = (gs.mood === 'happy' && !reducedMotion) ? -Math.abs(Math.sin(gs.moodT * 9)) * 4 : 0;

  // shadow
  ell(g, 0, 1, 36, 7); g.fillStyle = 'rgba(70,25,35,0.22)'; g.fill();
  g.translate(0, hop);

  // legs + shoes
  for (const sx of [-9, 9]) {
    roundRect(g, sx - 7, -40, 14, 34, 6); fillStroke(g, PAL.pants, 2.2);
    g.save(); roundRect(g, sx - 7, -40, 14, 34, 6); g.clip();
    g.fillStyle = PAL.pantsStripe; for (let s = -5; s <= 5; s += 5) g.fillRect(sx + s - 1, -40, 2, 34);
    g.restore();
    ell(g, sx + sx * 0.25, -4, 9.5, 5.5); fillStroke(g, PAL.shoe, 2);
  }

  g.translate(0, breathe * 0.3);
  const armAngles = girlArmAngles(gs);
  // back arm (her right, screen left)
  if (gs.mood !== 'hold') drawArm(g, -16, -74, armAngles.back);

  // shirt
  g.beginPath();
  g.moveTo(-17, -84);
  g.quadraticCurveTo(0, -88, 17, -84);
  g.quadraticCurveTo(25, -60, 27, -38);
  g.quadraticCurveTo(0, -32, -27, -38);
  g.quadraticCurveTo(-25, -60, -17, -84);
  g.closePath();
  fillStroke(g, PAL.shirt, 2.4);
  g.fillStyle = PAL.shirtShade; ell(g, 0, -40, 22, 3.5); g.fill();
  // sleeves
  for (const sx of [-1, 1]) { ell(g, sx * 18, -78, 9, 8, sx * 0.4); fillStroke(g, PAL.shirt, 2.2); }
  // little heart on the shirt
  g.save(); g.translate(8, -62); heartPath(g, 4.5); g.fillStyle = '#f6c6d6'; g.fill(); g.restore();

  // front arm (her left, screen right): this is the throwing arm
  if (gs.mood !== 'hold') {
    const hand = drawArm(g, 16, -74, armAngles.front);
    if (gs.mood === 'aim' && S.mode === 'play') drawHeart(g, hand.x, hand.y - 2, 7 + Math.sin(S.t * 8) * 0.6);
  }

  drawGirlHead(g, gs, happy);
  g.restore();
}

// One still image can't move its arms, so the image girl reacts with gentle squash, hops and leans.
function drawGirlImage(g, img, gs, x, y) {
  const a = ART.girl, z = girlSize(), rm = reducedMotion;
  let sx = 1, sy = 1, dy = 0, rot = 0;
  if (!rm) sy = 1 + Math.sin(S.t * 2.2) * 0.008;                          // breathing
  if (gs.mood === 'happy' && !rm) { dy = -Math.abs(Math.sin(gs.moodT * 9)) * 7; }
  if (gs.mood === 'aim' && !rm) rot = (Math.PI / 2 - gs.lastAng) * 0.04;   // lean toward the aim
  if (gs.mood === 'cry') { rot = 0.03; dy = 3; if (!rm) { sx = 1 + Math.sin(S.t * 14) * 0.006; dy += Math.abs(Math.sin(S.t * 7)) * 1.5; } }   // shoulders shake
  if (gs.throwT > 0 && !rm) { const k = gs.throwT / 0.35; sy *= 1 - 0.035 * k; sx *= 1 + 0.03 * k; }
  if ((gs.mood === 'hold' || gs.mood === 'arms') && !rm) rot = Math.sin(S.t * 2) * 0.025;
  // soft contact shadow
  ell(g, x, y - 4, z.w * 0.44, 9); g.fillStyle = 'rgba(60,20,30,0.25)'; g.fill();
  g.save();
  g.translate(x, y + dy);
  g.rotate(rot);
  g.scale(sx * (a.flip ? -1 : 1), sy);
  g.drawImage(img, -z.w / 2, -z.h, z.w, z.h);
  g.restore();
  if (gs.mood === 'cry' && !ART.girl.images.cry) drawCry(g, x, y, z, sx, sy, rot, dy);   // painted fallback only when there's no girl-cry.png
  // a heart ready in her hand while aiming
  if (gs.mood === 'aim' && S.mode === 'play') {
    const h = shoulder();
    drawHeart(g, h.x, h.y - 4, 8 + Math.sin(S.t * 8) * 0.7);
  }
}

// Crying face painted over the girl image: hides the smile, adds a frown, wet eyes and tear streams.
// Coordinates are fractions of the 535x820 girl image (before mirroring).
function drawCry(g, x, y, z, sx, sy, rot, dy) {
  const a = ART.girl, k = z.w / 535, flip = a.flip ? -1 : 1;
  g.save();
  g.translate(x, y + dy); g.rotate(rot); g.scale(sx * flip, sy);
  g.translate(-z.w / 2, -z.h);
  g.scale(k, k);                       // now in image pixels
  g.lineCap = 'round'; g.lineJoin = 'round';
  // cover the smile with skin tone along the same curve
  g.beginPath(); g.moveTo(148, 359); g.quadraticCurveTo(212, 372, 282, 311);
  g.strokeStyle = '#f2bd98'; g.lineWidth = 11; g.stroke();
  // wobbly open frown
  g.beginPath(); g.moveTo(172, 352); g.quadraticCurveTo(212, 322, 262, 340);
  g.strokeStyle = '#8a3b46'; g.lineWidth = 6; g.stroke();
  g.beginPath(); g.moveTo(190, 340); g.quadraticCurveTo(214, 332, 242, 340);
  g.quadraticCurveTo(216, 352, 190, 340); g.fillStyle = '#9b3a4a'; g.fill();
  // sad slanted brows
  g.strokeStyle = '#5a2a2a'; g.lineWidth = 6;
  g.beginPath(); g.moveTo(86, 246); g.lineTo(118, 226); g.stroke();
  g.beginPath(); g.moveTo(238, 188); g.lineTo(274, 202); g.stroke();
  // watery shine on the eyes
  for (const [ex, ey, r] of [[128, 292, 36], [276, 254, 35]]) {
    g.beginPath(); g.ellipse(ex, ey + 14, r * 0.8, r * 0.28, 0, 0, Math.PI * 2);
    g.fillStyle = 'rgba(150,210,255,0.55)'; g.fill();
  }
  // tear streams running down the cheeks, with a falling drop
  const rm = reducedMotion;
  for (const [ex, ey, len] of [[118, 322, 90], [286, 284, 100]]) {
    const ph = rm ? 0.5 : (S.t * 0.9 + ex * 0.01) % 1;
    g.beginPath(); g.moveTo(ex, ey);
    g.quadraticCurveTo(ex - 6, ey + len * 0.5, ex - 2, ey + len);
    g.strokeStyle = 'rgba(120,190,245,0.75)'; g.lineWidth = 9; g.stroke();
    g.strokeStyle = 'rgba(220,242,255,0.8)'; g.lineWidth = 3; g.stroke();
    const dy2 = ey + len * ph + ph * 40, da = 1 - ph * 0.6;
    g.globalAlpha = da;
    g.beginPath(); g.moveTo(ex - 3, dy2 - 15); g.quadraticCurveTo(ex + 11, dy2 + 6, ex - 3, dy2 + 10);
    g.quadraticCurveTo(ex - 17, dy2 + 6, ex - 3, dy2 - 15);
    g.fillStyle = '#8fd0ff'; g.fill(); g.strokeStyle = '#4a98d8'; g.lineWidth = 2.5; g.stroke();
    g.globalAlpha = 1;
  }
  g.restore();
}

function girlArmAngles(gs) {
  const sway = reducedMotion ? 0 : Math.sin(S.t * 2) * 0.05;
  switch (gs.mood) {
    case 'aim': {
      const v = S.aim ? launchFromPull(S.aim.sx - S.aim.x, S.aim.sy - S.aim.y) : (S.kb.active ? keyboardLaunch() : null);
      const a = v ? v.ang : gs.lastAng;
      return { front: -a, back: 1.95 + sway };
    }
    case 'happy': {
      const w = reducedMotion ? 0 : Math.sin(S.t * 12) * 0.25;
      return { front: -0.9 + w, back: Math.PI + 0.9 - w };
    }
    case 'arms': return { front: -0.55, back: Math.PI + 0.55 };
    default: {
      if (gs.throwT > 0) {
        const k = gs.throwT / 0.35;
        return { front: lerp(1.2, -gs.lastAng, k), back: 1.95 };
      }
      return { front: 1.2 + sway, back: 1.95 - sway };
    }
  }
}

function drawArm(g, sx, sy, ang) {
  const len = 25;
  const ex = sx + Math.cos(ang) * len, ey = sy + Math.sin(ang) * len;
  limb(g, sx, sy, ex, ey, 8, PAL.skin);
  circ(g, ex, ey, 5.2); fillStroke(g, PAL.skin, 2.2);
  return { x: ex, y: ey };
}

function drawHoldArms(g) {
  // Arms wrapped around the cat, drawn on top of it.
  limb(g, -17, -76, -2, -50, 8, PAL.skin, -26, -52);
  circ(g, 0, -51, 5.2); fillStroke(g, PAL.skin, 2.2);
  limb(g, 17, -76, 12, -60, 8, PAL.skin, 28, -60);
  circ(g, 10, -61, 5.2); fillStroke(g, PAL.skin, 2.2);
}

function drawBraid(g, side) {
  const bx = side * 34;
  for (let i = 0; i < 3; i++) {
    ell(g, bx + side * (i * 2.5), -106 + i * 11, 7.5, 7, side * 0.3);
    fillStroke(g, PAL.hair, 2.2);
  }
  // tuft + yellow bow
  const ty = -106 + 3 * 11 - 2, tx = bx + side * 8;
  g.beginPath(); g.moveTo(tx - 4, ty); g.lineTo(tx + side * 3, ty + 12); g.lineTo(tx + 5, ty); g.closePath();
  fillStroke(g, PAL.hair, 1.8);
  const kx = bx + side * 6, ky = ty - 3;
  for (const d of [-1, 1]) {
    g.beginPath(); g.moveTo(kx, ky); g.lineTo(kx + d * 9, ky - 6); g.lineTo(kx + d * 9, ky + 6); g.closePath();
    fillStroke(g, PAL.bow, 1.8);
  }
  circ(g, kx, ky, 2.6); fillStroke(g, PAL.bowShade, 1.5);
}

function drawGirlHead(g, gs, happy) {
  const tilt = gs.mood === 'aim' ? -0.05 : (reducedMotion ? 0 : Math.sin(S.t * 1.3) * 0.03);
  g.save();
  g.translate(0, -84); g.rotate(tilt); g.translate(0, 84);

  drawBraid(g, -1);
  drawBraid(g, 1);
  // back of hair
  circ(g, 0, -120, 38); fillStroke(g, PAL.hair, 2.4);
  // ears
  for (const sx of [-1, 1]) { circ(g, sx * 32, -108, 6); fillStroke(g, PAL.skin, 2); }
  // face
  ell(g, 0, -110, 31, 29); fillStroke(g, PAL.skin, 2.4);
  // bangs
  g.beginPath();
  g.moveTo(-34, -112);
  g.bezierCurveTo(-38, -150, 38, -150, 34, -112);
  g.lineTo(30, -121);
  for (let i = 0; i < 6; i++) {
    const x0 = 30 - i * 10, x1 = x0 - 10;
    g.quadraticCurveTo((x0 + x1) / 2, -116 + (i % 2) * 2, x1, -122);
  }
  g.lineTo(-34, -112);
  g.closePath();
  fillStroke(g, PAL.hair, 0);
  g.beginPath();
  g.moveTo(30, -121);
  for (let i = 0; i < 6; i++) {
    const x0 = 30 - i * 10, x1 = x0 - 10;
    g.quadraticCurveTo((x0 + x1) / 2, -116 + (i % 2) * 2, x1, -122);
  }
  g.strokeStyle = OUTLINE; g.lineWidth = 2; g.lineCap = 'round'; g.stroke();
  g.strokeStyle = PAL.hairLight; g.lineWidth = 3; g.lineCap = 'round';
  g.beginPath(); g.arc(0, -126, 24, -2.6, -1.9); g.stroke();

  // eyes look toward the aim direction
  let lx = 0, ly = 0;
  if (gs.mood === 'aim') { const a = gs.lastAng; lx = Math.cos(a) * 1.6; ly = -Math.sin(a) * 1.6; }
  const blink = gs.blink > 0 && !happy;
  for (const sx of [-1, 1]) {
    const ex = sx * 12, ey = -105;
    if (happy) {
      g.beginPath(); g.arc(ex, ey + 2, 5.5, Math.PI * 1.1, Math.PI * 1.9);
      g.strokeStyle = PAL.eye; g.lineWidth = 2.6; g.stroke();
    } else if (blink) {
      g.beginPath(); g.moveTo(ex - 5, ey); g.quadraticCurveTo(ex, ey + 3, ex + 5, ey);
      g.strokeStyle = PAL.eye; g.lineWidth = 2.4; g.stroke();
    } else {
      ell(g, ex + lx, ey + ly, 5.6, 6.6); g.fillStyle = '#3b2219'; g.fill();
      circ(g, ex + lx - 1.8, ey + ly - 2.4, 2); g.fillStyle = '#fff'; g.fill();
      circ(g, ex + lx + 1.8, ey + ly + 2, 0.9); g.fill();
      // tiny outer lash flick
      g.beginPath(); g.moveTo(ex + sx * 5.2, ey - 1.5); g.lineTo(ex + sx * 7.6, ey - 2.6);
      g.strokeStyle = PAL.eye; g.lineWidth = 1.4; g.stroke();
    }
  }
  // blush, nose
  for (const sx of [-1, 1]) { ell(g, sx * 20, -96, 6, 3.6); g.fillStyle = PAL.blush; g.fill(); }
  g.beginPath(); g.arc(0, -98.5, 2.2, 0.2, Math.PI - 0.2);
  g.strokeStyle = '#b97a68'; g.lineWidth = 1.5; g.stroke();
  // mouth
  g.strokeStyle = '#8a3b46'; g.lineWidth = 2;
  if (happy || gs.mood === 'arms') {
    g.beginPath(); g.moveTo(-7, -93); g.quadraticCurveTo(0, -83, 7, -93); g.closePath();
    g.fillStyle = '#9b3a4a'; g.fill(); g.stroke();
    ell(g, 0, -89, 3.2, 1.8); g.fillStyle = '#f08a9a'; g.fill();
  } else if (gs.mood === 'aim') {
    g.beginPath(); g.arc(1, -92, 3.2, 0.3, Math.PI - 0.3); g.stroke();
  } else {
    g.beginPath(); g.arc(0, -94, 6, 0.35, Math.PI - 0.35); g.stroke();
  }
  g.restore();
}

/* ---- Cat ---- */
function drawCat(g) {
  const c = S.cat;
  const held = c.pose === 'held';
  const img = artImage('cat', c.pose);
  const sq = c.squash * (reducedMotion ? 0.4 : 1);
  let sx = 1 + sq * 0.14, sy = 1 - sq * 0.14;
  if (c.pose === 'leap') { sx *= 1.06; sy *= 0.96; }
  const scale = CFG.CAT_SCALE * (held ? 0.82 : 1);

  g.save();
  g.translate(c.x, c.y);
  g.scale(c.dir, 1);
  g.rotate(c.rot);
  g.scale(sx * scale, sy * scale);
  if (img) {
    const ref = artImage('cat', 'run') || img;
    const k = ART.cat.width / ref.naturalWidth;
    const w = img.naturalWidth * k, h = img.naturalHeight * k;
    g.drawImage(img, -w / 2, -h / 2, w, h);
    g.restore();
    return;
  }

  const t = S.t;
  const run = c.pose === 'run', leap = c.pose === 'leap';
  const cyc = Math.sin(t * 14);
  const sway = reducedMotion ? 0 : Math.sin(t * (held ? 2 : 6)) * (held ? 4 : 7);

  // shadow only when held? (the cat is in the air otherwise)
  // tail
  const tailPts = [];
  const p0 = { x: -26, y: -2 }, p1 = { x: -52, y: held ? 8 : -4 + sway * 0.4 }, p2 = held ? { x: -36, y: 18 } : { x: -46, y: -34 + sway };
  for (let i = 0; i <= 9; i++) {
    const k = i / 9;
    tailPts.push({ x: (1 - k) * (1 - k) * p0.x + 2 * (1 - k) * k * p1.x + k * k * p2.x, y: (1 - k) * (1 - k) * p0.y + 2 * (1 - k) * k * p1.y + k * k * p2.y, r: lerp(8.5, 7.5, k) });
  }
  for (const p of tailPts) { circ(g, p.x, p.y, p.r + 2.2); g.fillStyle = OUTLINE; g.fill(); }
  tailPts.forEach((p, i) => { circ(g, p.x, p.y, p.r); g.fillStyle = i > 6 ? PAL.catWhite : PAL.catGrey; g.fill(); });

  // far legs
  const legs = (near) => {
    const col = near ? PAL.catGrey : PAL.catGreyDark;
    const items = [[16, 15, near ? 1 : -1], [-14, 15, near ? -1 : 1]];
    for (const [lx, ly, ph] of items) {
      let a = 0;
      if (run) a = cyc * 0.55 * ph;
      if (leap) a = lx > 0 ? -0.95 : 0.95;
      if (held) continue;
      g.save(); g.translate(lx + (near ? 3 : -3), ly - 4); g.rotate(a);
      roundRect(g, -5, 0, 10, 15, 5); fillStroke(g, col, 2.2);
      ell(g, 0, 14, 6, 4); fillStroke(g, PAL.catWhite, 2);
      g.restore();
    }
  };
  legs(false);

  // body
  fluffPath(g, 0, 2, 30, 21, 16, 0.1);
  const bg = g.createLinearGradient(0, -20, 0, 24);
  bg.addColorStop(0, '#b0b3bf'); bg.addColorStop(1, PAL.catGreyDark);
  fillStroke(g, bg, 2.4);
  // soft back stripes
  g.strokeStyle = 'rgba(110,112,128,0.55)'; g.lineWidth = 2.4; g.lineCap = 'round';
  for (const sx2 of [-14, -5, 4]) { g.beginPath(); g.arc(sx2, -2, 14, -1.9, -1.3); g.stroke(); }
  // white chest and belly
  fluffPath(g, 11, 10, 16, 10.5, 10, 0.16); g.fillStyle = PAL.catWhite; g.fill();

  legs(true);
  if (held) {
    // tucked white paws
    for (const px of [6, 18]) { ell(g, px, 19, 6.5, 4.5); fillStroke(g, PAL.catWhite, 2); }
  }

  // head
  g.save();
  g.translate(24, -14);
  if (c.pose === 'happy' && !reducedMotion) g.rotate(Math.sin(t * 10) * 0.12);
  // ears
  for (const [x1, x2, x3] of [[-15, -11, -2], [4, 12, 16]]) {
    g.beginPath(); g.moveTo(x1, -10); g.lineTo(x2, -29); g.lineTo(x3, -14); g.closePath();
    fillStroke(g, PAL.catGrey, 2.2);
    g.beginPath(); g.moveTo(x1 + 3.5, -12); g.lineTo(x2 + 0.3, -24); g.lineTo(x3 - 3, -14); g.closePath();
    g.fillStyle = PAL.catPink; g.fill();
  }
  fluffPath(g, 0, 0, 21, 18.5, 14, 0.09);
  fillStroke(g, PAL.catGrey, 2.4);
  // white blaze + muzzle
  g.beginPath(); g.moveTo(1, -17); g.quadraticCurveTo(7, -6, 11, 2); g.lineTo(-6, 2); g.quadraticCurveTo(-3, -6, 1, -17); g.closePath();
  g.fillStyle = PAL.catWhite; g.fill();
  fluffPath(g, 3, 7, 12.5, 8.5, 9, 0.16); g.fillStyle = PAL.catWhite; g.fill();
  // forehead tabby marks
  g.strokeStyle = 'rgba(115,118,132,0.7)'; g.lineWidth = 1.8;
  for (const mx of [-6, 8]) { g.beginPath(); g.moveTo(mx, -16); g.lineTo(mx + (mx < 0 ? 1.5 : -1.5), -10); g.stroke(); }
  // eyes
  const blinkCat = !held && Math.sin(t * 0.9 + 1) > 0.985;
  for (const ex of [-6, 9]) {
    const ey = -3;
    g.strokeStyle = PAL.eye; g.lineWidth = 2.2; g.lineCap = 'round';
    if (c.pose === 'happy') {
      g.beginPath(); g.arc(ex, ey + 1.5, 3.6, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
    } else if (held || blinkCat) {
      g.beginPath(); g.arc(ex, ey - 1, 3.4, 0.25, Math.PI - 0.25); g.stroke();
    } else {
      ell(g, ex, ey, 3.8, 4.8); g.fillStyle = PAL.eye; g.fill();
      circ(g, ex - 1.2, ey - 1.8, 1.5); g.fillStyle = '#fff'; g.fill();
    }
  }
  // blush, nose, mouth, whiskers
  for (const bx of [-11, 14]) { ell(g, bx, 4, 3.6, 2.2); g.fillStyle = 'rgba(240,130,150,0.5)'; g.fill(); }
  g.beginPath(); g.moveTo(0.5, 3); g.lineTo(5, 3); g.lineTo(2.75, 5.8); g.closePath(); g.fillStyle = '#e88a9c'; g.fill();
  g.strokeStyle = PAL.eye; g.lineWidth = 1.4;
  g.beginPath(); g.moveTo(2.75, 5.8); g.quadraticCurveTo(1, 9, -1.5, 7.5); g.moveTo(2.75, 5.8); g.quadraticCurveTo(4.5, 9, 7, 7.5); g.stroke();
  g.strokeStyle = 'rgba(80,70,85,0.6)'; g.lineWidth = 1;
  for (const [x1, y1, x2, y2] of [[13, 5, 28, 2], [13, 7, 28, 8], [-8, 5, -20, 2], [-8, 7, -20, 8]]) {
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  }
  g.restore();
  g.restore();
}

/* ---- Effects ---- */
function drawSparkle(g, x, y, s, rot, color, alpha) {
  g.save();
  g.globalAlpha *= alpha;
  g.translate(x, y); g.rotate(rot);
  g.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    g.lineTo(Math.cos(a) * s, Math.sin(a) * s);
    g.lineTo(Math.cos(a + Math.PI / 4) * s * 0.32, Math.sin(a + Math.PI / 4) * s * 0.32);
  }
  g.closePath();
  g.fillStyle = color; g.fill();
  g.strokeStyle = 'rgba(160,110,40,0.5)'; g.lineWidth = 0.8; g.stroke();
  g.restore();
}

function drawTrajectory(g, v, alpha = 1) {
  const o = launchOrigin(v.ang);
  let x = o.x, y = o.y, vx = v.vx, vy = v.vy;
  const step = 1 / 60, total = 70;
  for (let i = 1; i <= total; i++) {
    vy += CFG.GRAVITY * step; x += vx * step; y += vy * step;
    if (x < CFG.HEART_R) { x = CFG.HEART_R; vx = Math.abs(vx) * 0.55; }
    if (x > CFG.W - CFG.HEART_R) { x = CFG.W - CFG.HEART_R; vx = -Math.abs(vx) * 0.55; }
    if (vy > 0 && y > L.floorY - 30) break;
    if (i % 4 === 0) {
      const k = 1 - i / total;
      const r = 1.6 + 2.6 * k;
      circ(g, x, y, r + 1.6); g.fillStyle = `rgba(255,255,255,${0.55 * k * alpha})`; g.fill();
      circ(g, x, y, r); g.fillStyle = `rgba(123,43,69,${(0.2 + 0.55 * k) * alpha})`; g.fill();
    }
  }
}

function drawAimGuide(g) {
  if (S.aim) {
    const a = S.aim;
    const v = launchFromPull(a.sx - a.x, a.sy - a.y);
    // anchor + band to the finger
    circ(g, a.sx, a.sy, 10); g.strokeStyle = 'rgba(123,43,69,0.35)'; g.lineWidth = 2; g.stroke();
    g.setLineDash([4, 5]);
    g.beginPath(); g.moveTo(a.sx, a.sy); g.lineTo(a.x, a.y); g.strokeStyle = 'rgba(123,43,69,0.3)'; g.stroke();
    g.setLineDash([]);
    if (v) drawTrajectory(g, v);
  } else if (S.kb.active && S.mode === 'play') {
    drawTrajectory(g, keyboardLaunch());
  }
}

// An animated "ghost finger" that shows the drag gesture on the first screen.
function drawTutorialGhost(g) {
  if (!S.tutorial || S.aim || S.mode !== 'play') return;
  const cycle = 2.6, k = (S.t % cycle) / cycle;
  const s = shoulder();
  const start = { x: s.x + 62, y: s.y + 10 };
  const end = { x: start.x - 50, y: start.y + 58 };
  let fx, fy, alpha = 1, pressed = false;
  if (k < 0.15) { fx = start.x; fy = start.y; alpha = k / 0.15; }
  else if (k < 0.55) { const e = easeInOut((k - 0.15) / 0.4); fx = lerp(start.x, end.x, e); fy = lerp(start.y, end.y, e); pressed = true; }
  else if (k < 0.75) { fx = end.x; fy = end.y; pressed = true; }
  else { fx = end.x; fy = end.y; alpha = 1 - (k - 0.75) / 0.25; }
  fy = Math.min(fy, L.H - L.safeB - 16);
  g.save();
  g.globalAlpha = alpha * 0.9;
  if (pressed) {
    const v = launchFromPull(start.x - fx, start.y - fy);
    if (v) drawTrajectory(g, v, 0.8);
  }
  circ(g, fx, fy, pressed ? 13 : 15);
  g.fillStyle = 'rgba(255,255,255,0.85)'; g.fill();
  g.lineWidth = 2.5; g.strokeStyle = '#7b2b45'; g.stroke();
  if (!pressed && k > 0.75 && !reducedMotion) {
    circ(g, fx, fy, 15 + (k - 0.75) * 80); g.strokeStyle = 'rgba(123,43,69,0.35)'; g.stroke();
  }
  g.restore();
}

/* ---------------------------------------------------------------------
   10. RENDER
   --------------------------------------------------------------------- */
function render() {
  if (bgDirty) paintBackground();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(bgCanvas, 0, 0);
  ctx.setTransform(L.dpr * L.scale, 0, 0, L.dpr * L.scale, 0, 0);

  // dust motes floating in the window light
  if (!reducedMotion) {
    for (const m of S.motes) {
      const y = L.hudBottom + ((m.y * L.horizon + S.t * m.sp) % Math.max(1, L.horizon - L.hudBottom));
      const x = m.x + Math.sin(S.t * 0.6 + m.ph) * 8;
      circ(ctx, x, y, m.r); ctx.fillStyle = 'rgba(255,245,215,0.7)'; ctx.fill();
    }
  }

  drawGirl(ctx, 'base');
  drawCat(ctx);
  drawGirl(ctx, 'arms');

  for (const h of S.hearts) {
    const a = h.state === 'fade' ? Math.max(0, 1 - h.fadeT / 0.7) : 1;
    const s = (h.state === 'fade' ? 14 * (1 - h.fadeT * 0.3) : 14) * Math.min(1, 0.6 + h.age * 4);
    drawHeart(ctx, h.x, h.y, s, a, h.spin);
  }

  for (const p of S.particles) {
    const a = clamp(p.life / p.max, 0, 1);
    if (p.kind === 'spark') drawSparkle(ctx, p.x, p.y, p.size, p.rot, p.color, a);
    else if (p.kind === 'heart') drawHeart(ctx, p.x, p.y, p.size, a, p.rot * 0.2);
    else if (p.kind === 'ring') {
      circ(ctx, p.x, p.y, p.size + (1 - a) * 40);
      ctx.strokeStyle = `rgba(255,200,90,${a * 0.8})`; ctx.lineWidth = 3; ctx.stroke();
    }
  }

  ctx.font = '800 22px ui-rounded, "SF Pro Rounded", Nunito, "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const t of S.texts) {
    const a = clamp(t.life / t.max * 1.6, 0, 1);
    const pop = easeOutBack(clamp((t.max - t.life) * 5, 0, 1));
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(t.x, t.y); ctx.scale(pop, pop);
    ctx.lineWidth = 6; ctx.strokeStyle = '#fff8f0'; ctx.strokeText(t.text, 0, 0);
    ctx.fillStyle = '#b8325a'; ctx.fillText(t.text, 0, 0);
    ctx.restore();
  }

  drawAimGuide(ctx);
  drawTutorialGhost(ctx);
}

/* ---------------------------------------------------------------------
   11. HTML UI
   --------------------------------------------------------------------- */
const PAW_SVG = '<svg viewBox="0 0 26 26"><ellipse cx="13" cy="17" rx="6.2" ry="5.2"/><ellipse cx="5.6" cy="10.6" rx="2.6" ry="3.2"/><ellipse cx="10.2" cy="6.3" rx="2.6" ry="3.3"/><ellipse cx="15.8" cy="6.3" rx="2.6" ry="3.3"/><ellipse cx="20.4" cy="10.6" rx="2.6" ry="3.2"/></svg>';
const SOUND_ON_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
const SOUND_OFF_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M15.5 9.5l5 5M20.5 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';

const ui = {
  paws: $('paws'), count: $('count'), progress: $('progress'),
  sound: $('soundBtn'), replay: $('replayBtn'), again: $('againBtn'),
  hearts: $('heartRow'), heartCount: $('heartCount'), heartsLeft: $('heartsLeft'), lose: $('lose'), retry: $('retryBtn'),
  tutorial: $('tutorial'), win: $('win'), winText: $('winText'), live: $('live'),
};

function buildPaws() {
  ui.paws.innerHTML = '';
  for (let i = 0; i < CFG.HITS_TO_WIN; i++) {
    const span = document.createElement('span');
    span.className = 'paw';
    span.innerHTML = PAW_SVG;
    ui.paws.appendChild(span);
  }
  ui.progress.setAttribute('aria-valuemax', String(CFG.HITS_TO_WIN));
}

function renderProgress(animateNew) {
  [...ui.paws.children].forEach((el, i) => {
    const on = i < S.hits;
    el.classList.toggle('on', on);
    if (animateNew && i === S.hits - 1) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
  });
  ui.count.textContent = `${S.hits}/${CFG.HITS_TO_WIN}`;
  ui.progress.setAttribute('aria-valuenow', String(S.hits));
  ui.progress.setAttribute('aria-valuetext', `${S.hits} of ${CFG.HITS_TO_WIN} hearts`);
}

const HEART_SVG = '<svg viewBox="0 0 32 30"><path d="M16 28C5 20 1 14 1 9a7.5 7.5 0 0 1 15-1 7.5 7.5 0 0 1 15 1c0 5-4 11-15 19z"/></svg>';
function buildHearts() {
  ui.hearts.innerHTML = HEART_SVG.repeat(CFG.START_HEARTS);
}
function renderHearts(animateSpent) {
  [...ui.hearts.children].forEach((el, i) => {
    const used = i >= S.left;
    const wasUsed = el.classList.contains('used');
    el.classList.toggle('used', used);
    el.classList.remove('spent');
    if (animateSpent && used && !wasUsed) { void el.getBoundingClientRect(); el.classList.add('spent'); }
  });
  ui.heartCount.textContent = String(S.left);
  ui.heartsLeft.classList.toggle('low', S.left <= 3);
  ui.heartsLeft.setAttribute('aria-label', `${S.left} heart${S.left === 1 ? '' : 's'} left`);
  if (animateSpent && S.left > 0 && S.left <= 3) announce(`${S.left} heart${S.left === 1 ? '' : 's'} left.`);
}

function setSound(on) {
  Sound.enabled = on;
  Music.sync();
  ui.sound.innerHTML = on ? SOUND_ON_SVG : SOUND_OFF_SVG;
  ui.sound.setAttribute('aria-pressed', String(on));
  ui.sound.setAttribute('aria-label', on ? 'Sound is on. Turn sound off' : 'Sound is off. Turn sound on');
  try { localStorage.setItem('kitty-sound', on ? '1' : '0'); } catch (_) { /* storage unavailable */ }
}

function positionTutorial() {
  if (!ui.tutorial) return;
  const s = shoulder();
  const left = Math.max(12, (L.girlX - 30) * L.scale);
  ui.tutorial.style.left = left + 'px';
  ui.tutorial.style.top = 'auto';
  ui.tutorial.style.bottom = Math.max(0, (L.H - (girlTop() - 8)) * L.scale) + 'px';
  void s;
}
function setTutorialVisible(v) { ui.tutorial.classList.toggle('hidden', !v); }

function showWin() {
  const n = S.thrown;
  const praise = n <= CFG.HITS_TO_WIN + 1 ? 'Perfect aim!' : n < CFG.START_HEARTS ? 'Well tossed!' : 'Just in time!';
  ui.winText.textContent = `${praise} ${CFG.CAT_NAME} is safe and snuggly. You tossed ${n} heart${n === 1 ? '' : 's'} of love.`;
  ui.win.hidden = false;
  setTimeout(() => ui.again.focus({ preventScroll: true }), 50);
}
function hideWin() { ui.win.hidden = true; }
function showLose() {
  ui.lose.hidden = false;
  setTimeout(() => ui.retry.focus({ preventScroll: true }), 50);
}
function hideLose() { ui.lose.hidden = true; }

let liveTimer = 0;
function announce(msg) {
  clearTimeout(liveTimer);
  ui.live.textContent = '';
  liveTimer = setTimeout(() => { ui.live.textContent = msg; }, 30);
}

ui.sound.addEventListener('click', () => { Sound.unlock(); setSound(!Sound.enabled); });
ui.replay.addEventListener('click', () => { Sound.unlock(); resetGame(); ui.replay.blur(); });
ui.again.addEventListener('click', () => { Sound.unlock(); resetGame(); ui.again.blur(); });
ui.retry.addEventListener('click', () => { Sound.unlock(); resetGame(); ui.retry.blur(); });

/* ---------------------------------------------------------------------
   12. MAIN LOOP
   --------------------------------------------------------------------- */
let last = 0;
function frame(now) {
  const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;  // clamp so a background tab doesn't jump
  last = now;
  update(dt);
  render();
  requestAnimationFrame(frame);
}

function start() {
  let soundPref = '1';
  try { soundPref = localStorage.getItem('kitty-sound') || '1'; } catch (_) { /* ignore */ }
  setSound(soundPref !== '0');
  buildPaws();
  buildHearts();
  loadArt();
  layout();
  initMotes();
  resetGame();
  setTutorialVisible(true);
  document.addEventListener('visibilitychange', () => { last = 0; Music.sync(); });
  requestAnimationFrame(frame);
}

// Debug/test hook (harmless in production): lets automated tests read state.
window.__kitty = { S, L, CFG, ART, Music, throwHeart, launch, resetGame, shoulder };

start();
