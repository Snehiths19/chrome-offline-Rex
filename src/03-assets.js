// == SECTION 3: ASSET LOADING ==

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
if (typeof process === 'undefined') {
  window.addEventListener('resize', handleResize);
  if (window.visualViewport && window.visualViewport.addEventListener) {
    window.visualViewport.addEventListener('resize', handleResize);
  }
}
const a11yLive = document.getElementById('a11y-live');

function announce(message) {
  if (a11yLive && typeof a11yLive.textContent !== 'undefined') {
    a11yLive.textContent = message;
  }
}

const dino = {
  x: GAME_CONFIG.DINO_X,
  y: 150,
  width: GAME_CONFIG.DINO_WIDTH,
  height: GAME_CONFIG.DINO_HEIGHT,
  velocityY: 0,
  gravity: GAME_CONFIG.GRAVITY,
  jumpPower: GAME_CONFIG.JUMP_POWER,
  isJumping: false,
  // Sim frames left on a jump pressed in the air (see JUMP_BUFFER_FRAMES).
  jumpBufferFrames: 0,
  // Variable jump and fast fall (F3). jumpHeld is whether the jump input is
  // still down (the input handlers set and clear it); dropping is true from a
  // fast-fall press until landing.
  jumpHeld: false,
  dropping: false,
  // Squash and stretch (M1): sim frames left on the landing squash, and
  // whether that landing ended a fast fall. Visual only.
  landSquashFrames: 0,
  landSquashHard: false,
  // Second jump (M3): spent for this flight, and sim frames left on the flip.
  doubleJumped: false,
  flipFrames: 0,
  // Slide (M6): sim frames left on the slide, and sim frames since take-off.
  slideFrames: 0,
  airFrames: 0,
  dashed: false, // air dash spent this flight (M5)
  dashFrames: 0, // sim frames of air dash left (M5)
  inPit: false, // feet have dropped below the ground line inside a gap (G1)
  takeoffY: 0, // y at the last take-off, for the jump cut (G2: ramps lift it)
  launched: false, // this flight started at a ramp's lip (G2)
  image: new Image(),
};

dino.image.src = 'assets/dino-stationary.png';

const dinoRunImages = [new Image(), new Image()];
dinoRunImages[0].src = 'assets/dino-run-0.png';
dinoRunImages[1].src = 'assets/dino-run-1.png';

const dinoLoseImage = new Image();
dinoLoseImage.src = 'assets/dino-lose.png';

const groundImage = new Image();
groundImage.src = 'assets/ground.png';

const obstacleImage = new Image();
obstacleImage.src = 'assets/cactus.png';

let imagesLoaded = 0;
// The game starts once both the sprites and every game file are ready. A
// browser can fire an image's onload, or the timeout below, between two game
// files, before the later files' functions exist, so the sprites alone must
// not start it. src/09-init.js marks the files ready at the end of the load.
const bootGate = { assets: false, files: false, started: false };
const totalImages = 6;

function imageReady(img) {
  return img && img.complete && img.naturalWidth !== 0;
}

// Horizontal padding on #game-wrapper in style.css. The browser path reads
// computed padding when it can; this is the reserve used when that read is
// empty (Node, or before layout). Keep it in sync with that padding.
const SHELL_GUTTER_X = 8;

// Vertical chrome the canvas must clear. The row matches #game-wrapper
// padding-top: 6px top offset + 44px touch targets + 6px gap. Jump and share match their margin plus used height in Chrome
// (12+53 and 10+38), reserved even while share is hidden so a Daily result
// does not push the stack under the home indicator. Keep them in sync with
// style.css.
const SHELL_CHROME_ROW = 56;
const SHELL_JUMP_BLOCK = 65;
const SHELL_SHARE_BLOCK = 48;

// CSS width of the canvas inside the padded shell. Floors so a fractional
// inset cannot round the bitmap up into the padding and clip. A non-positive
// result becomes 1 so the canvas stays drawable. Logical CANVAS_W/H are not
// involved — this is display size only.
function computeCanvasCssWidth(viewportWidth, horizontalInset) {
  const width = Number(viewportWidth);
  if (!Number.isFinite(width) || width <= 0) return 1;
  const inset = Number(horizontalInset);
  const used = Number.isFinite(inset) && inset > 0 ? inset : 0;
  const available = Math.floor(width - used);
  return available >= 1 ? available : 1;
}

function readPaddingPx(el, side) {
  if (!el) return 0;
  let raw = '';
  const reader =
    window && typeof window.getComputedStyle === 'function' ? window.getComputedStyle : null;
  if (reader) {
    let cs = null;
    try {
      cs = reader(el);
    } catch {
      cs = null;
    }
    if (cs) raw = cs['padding' + side] || '';
  }
  if (!raw && el.style) raw = el.style['padding' + side] || '';
  const n = parseFloat(raw);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// Prefer the wrapper's laid-out content box. clientWidth already sits inside
// body safe-area padding, so only the wrapper's own horizontal padding comes
// off. When the wrapper has not been laid out, subtract body safe-area (if
// readable) plus the shell gutter from the viewport width.
function measureCanvasCssWidth(wrapper, viewportWidth) {
  if (wrapper && typeof wrapper.clientWidth === 'number' && wrapper.clientWidth > 0) {
    const pad = readPaddingPx(wrapper, 'Left') + readPaddingPx(wrapper, 'Right');
    const gutter = pad > 0 ? pad : SHELL_GUTTER_X * 2;
    return computeCanvasCssWidth(wrapper.clientWidth, gutter);
  }
  const body = typeof document !== 'undefined' ? document.body : null;
  const bodyPad = readPaddingPx(body, 'Left') + readPaddingPx(body, 'Right');
  return computeCanvasCssWidth(viewportWidth, bodyPad + SHELL_GUTTER_X * 2);
}

// Height available to the canvas after safe-area and the shell controls.
// A non-positive viewport means "no height cap" so a width-only call stays
// width-first.
function computeCanvasMaxHeight(viewportHeight, verticalChrome) {
  const height = Number(viewportHeight);
  if (!Number.isFinite(height) || height <= 0) return 0;
  const chrome = Number(verticalChrome);
  const used = Number.isFinite(chrome) && chrome > 0 ? chrome : 0;
  const available = Math.floor(height - used);
  return available >= 1 ? available : 1;
}

// Fit a 3:1 display size inside both limits. Width-first when the height
// has room. When the height is the limit, shrink the width too so the
// canvas letterboxes instead of running under jump and share.
function fitCanvasCssSize(maxWidth, maxHeight) {
  const cssWFromWidth = computeCanvasCssWidth(maxWidth, 0);
  let cssW = cssWFromWidth;
  let cssH = Math.max(1, Math.round(cssW / 3));
  const cap = Number(maxHeight);
  if (Number.isFinite(cap) && cap >= 1 && cssH > cap) {
    cssH = Math.floor(cap);
    if (cssH < 1) cssH = 1;
    cssW = cssH * 3;
    if (cssW > cssWFromWidth) {
      cssW = cssWFromWidth;
      cssH = Math.max(1, Math.round(cssW / 3));
    }
  }
  return { cssW: cssW, cssH: cssH };
}

function readViewportHeight() {
  const vv = window.visualViewport;
  if (vv && typeof vv.height === 'number' && vv.height > 0) return vv.height;
  if (typeof window.innerHeight === 'number' && window.innerHeight > 0) return window.innerHeight;
  return 0;
}

function shellVerticalChrome(wrapper) {
  const body = typeof document !== 'undefined' ? document.body : null;
  const safeY = readPaddingPx(body, 'Top') + readPaddingPx(body, 'Bottom');
  const row = wrapper ? readPaddingPx(wrapper, 'Top') : 0;
  const chromeRow = row > 0 ? row : SHELL_CHROME_ROW;
  return safeY + chromeRow + SHELL_JUMP_BLOCK + SHELL_SHARE_BLOCK;
}

function measureCanvasCssSize(wrapper, viewportWidth, viewportHeight) {
  const maxW = measureCanvasCssWidth(wrapper, viewportWidth);
  const maxH = computeCanvasMaxHeight(viewportHeight, shellVerticalChrome(wrapper));
  return fitCanvasCssSize(maxW, maxH);
}

// On-screen CSS px per logical canvas px (600 logical px wide). Below 1 on
// a phone, where small canvas labels would shrink below readable; labelPx()
// in src/05-rendering.js reads it.
let canvasCssScale = 1;

// Tall view (preview): on a touch phone held upright, Updated and Daily get
// a canvas twice as tall as the 3:1 strip. The world is drawn a quarter
// larger (the left TALL_VIEW_W of the 600px road is in view), sits on the
// bottom edge, and the extra height above it is more sky. Words on the
// canvas (score, Game Over) keep their size and sit in a band at the top.
// It is paint only: the sim, hitboxes, spawns and the score never read it.
// Classic and every other screen shape keep the 3:1 canvas.
const TALL_VIEW_W = 480;
const TALL_VIEW_RATIO = 2 / 3; // canvas height over width
// Device px per logical px and the offset of each paint layer: [sx, sy, tx, ty].
const view = { tall: false, world: [1, 1, 0, 0], hud: [1, 1, 0, 0] };

function tallViewWanted() {
  return (
    bootGate.files &&
    game.mode !== MODES.CLASSIC &&
    mediaMatches('(hover: none) and (pointer: coarse) and (orientation: portrait)')
  );
}

// Point the canvas at a layer. Outside the tall view the two layers are the
// same transform, so this does nothing and old paint paths stay as they were.
// dx, dy shift the layer in its own logical px (death shake, slam kick).
function useLayer(name, dx, dy) {
  if (!view.tall) return;
  const m = view[name];
  ctx.setTransform(m[0], 0, 0, m[1], m[2] + (dx || 0) * m[0], m[3] + (dy || 0) * m[1]);
}

// Fill the whole canvas with the current fillStyle: a wash, flash or dim.
function fillCanvas() {
  if (!view.tall) {
    ctx.fillRect(0, 0, GAME_CONFIG.CANVAS_W, GAME_CONFIG.CANVAS_H);
    return;
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
}

function initCanvasScale() {
  applyQaSafeShell();
  const dpr = window.devicePixelRatio || 1;
  const wrapper = document.getElementById('game-wrapper');
  const size = measureCanvasCssSize(wrapper, window.innerWidth, readViewportHeight());
  const cssW = size.cssW;
  let cssH = size.cssH;
  canvasCssScale = cssW / GAME_CONFIG.CANVAS_W;
  view.tall = false;
  if (tallViewWanted()) {
    const maxH = computeCanvasMaxHeight(readViewportHeight(), shellVerticalChrome(wrapper));
    const tallH = Math.round(cssW * TALL_VIEW_RATIO);
    if (!(maxH >= 1) || tallH <= maxH) {
      view.tall = true;
      cssH = tallH;
    }
  }
  canvas.style.width = cssW + 'px';
  canvas.style.height = cssH + 'px';
  canvas.width = Math.round(cssW * dpr);
  if (view.tall) {
    canvas.height = Math.round(canvas.width * TALL_VIEW_RATIO);
    const ws = canvas.width / TALL_VIEW_W;
    const hs = canvas.width / GAME_CONFIG.CANVAS_W;
    view.world = [ws, ws, 0, canvas.height - GAME_CONFIG.CANVAS_H * ws];
    // The words band sits a little below the top edge, over open sky.
    view.hud = [hs, hs, 0, Math.round((canvas.height - GAME_CONFIG.CANVAS_H * hs) * 0.3)];
  } else {
    canvas.height = Math.round(canvas.width / 3);
    const sx = canvas.width / GAME_CONFIG.CANVAS_W;
    const sy = canvas.height / GAME_CONFIG.CANVAS_H;
    view.world = [sx, sy, 0, 0];
    view.hud = [sx, sy, 0, 0];
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.setTransform(view.hud[0], 0, 0, view.hud[1], view.hud[2], view.hud[3]);
}

// The tall view depends on the mode, so a mode change or the end of boot
// re-fits the canvas when the answer changed.
function syncCanvasView() {
  if (tallViewWanted() !== view.tall) initCanvasScale();
}

initCanvasScale();

// One-time "turn sideways" hint for portrait phones (S2). Shown under the
// canvas on the start screen until the player starts a run or turns the
// phone to landscape, then never again (dino-rotate-hint-seen). It is page
// text at the edge of play, never drawn on the canvas or shown mid-run.
const ROTATE_HINT_KEY = 'dino-rotate-hint-seen';
const PORTRAIT_TOUCH_QUERY = '(hover: none) and (pointer: coarse) and (orientation: portrait)';
const LANDSCAPE_TOUCH_QUERY = '(hover: none) and (pointer: coarse) and (orientation: landscape)';

function mediaMatches(query) {
  return !!(
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia(query).matches
  );
}

function rotateHintSeen() {
  return safeStorage.get(ROTATE_HINT_KEY, '0') === '1';
}

function refreshRotateHint() {
  const el = document.getElementById('rotate-hint');
  if (!el) return;
  el.hidden = rotateHintSeen() || !mediaMatches(PORTRAIT_TOUCH_QUERY);
}

function markRotateHintSeen() {
  if (!rotateHintSeen()) safeStorage.set(ROTATE_HINT_KEY, '1');
  refreshRotateHint();
}

refreshRotateHint();

// A resize can fire while later game files are still loading, before `game`
// exists, so only repaint once every file is in (bootGate.files).
function handleResize() {
  initCanvasScale();
  if (mediaMatches(LANDSCAPE_TOUCH_QUERY)) markRotateHintSeen();
  else refreshRotateHint();
  if (bootGate.files && game.state === STATE.DEAD) drawGameOverScreen();
}

function bootWhenReady(part) {
  bootGate[part] = true;
  if (!bootGate.assets || !bootGate.files || bootGate.started) return;
  bootGate.started = true;
  dino.y = GAME_CONFIG.CANVAS_H - dino.height;
  syncCanvasView();
  initClouds();
  initHills();
  drawDino();
  game.state = STATE.IDLE;
  gameLoop();
}

function onImageLoad() {
  imagesLoaded++;
  if (imagesLoaded === totalImages) bootWhenReady('assets');
}

function onImageError() {
  // Don't block the game on a missing asset — drawing code falls back to rectangles.
  console.warn('A game asset failed to load. Continuing with fallback rendering.');
  onImageLoad();
}

dino.image.onload = onImageLoad;
dino.image.onerror = onImageError;
dinoRunImages[0].onload = onImageLoad;
dinoRunImages[0].onerror = onImageError;
dinoRunImages[1].onload = onImageLoad;
dinoRunImages[1].onerror = onImageError;
dinoLoseImage.onload = onImageLoad;
dinoLoseImage.onerror = onImageError;
groundImage.onload = onImageLoad;
groundImage.onerror = onImageError;
obstacleImage.onload = onImageLoad;
obstacleImage.onerror = onImageError;

// Safety net: if the network stalls, start after a timeout so the user isn't
// stuck on a blank screen. Drawing will fall back to rectangles for any
// unloaded sprites. Skipped in Node so tests don't keep the event loop alive.
const isNode = typeof process !== 'undefined' && process.versions && process.versions.node;
if (typeof setTimeout !== 'undefined' && !isNode) {
  setTimeout(() => {
    if (!bootGate.assets) {
      console.warn('Asset load timeout — starting with whatever is available.');
      bootWhenReady('assets');
    }
  }, GAME_CONFIG.ASSET_LOAD_TIMEOUT_MS);
}
