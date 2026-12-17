// Protect Leo 0.4.4
// Controls: UP/DOWN arrows, or hold the top / bottom half of the screen.
//
// SCALING: the game is played in "world units". The world is always
// WORLD_H units tall; its width follows the screen's shape. Everything is
// drawn with one scale() call, so Leo, rocks and coins are the same size
// relative to the screen on a phone, a laptop or a 4K monitor.
// Speeds are set as "seconds to cross the screen", so the game is equally
// hard on every screen shape.

// ---------- Settings ----------
const WORLD_H = 720;               // world height in units (1 unit = 1 px on a 720p screen)
const LION_SIZE = 80;              // world units
const LION_X = 20;
const LION_CROSS_TIME = 0.82;      // seconds for Leo to go from top to bottom
const ROCK_CROSS_TIME = 1.64;      // seconds for a rock to cross the screen at the start
const SPEEDUP_EVERY = 5000;        // ms
const SPEEDUP_AMOUNT = 0.5 / 13;   // +3.8% speed every 5 s (same as the original +0.5)
const MAX_SPEED_FACTOR = 2.5;      // rocks never get faster than 2.5x the starting speed
const START_MAX_ROCKS = 3;
const MAX_ROCKS_LIMIT = 10;
const ROCK_SPAWN_CHANCE = 0.05;    // per frame at 60 fps
const COIN_SPAWN_CHANCE = 0.008;
const COIN_VALUE = 5;
const COIN_SIZE = 36;
const SAFE_GAP = LION_SIZE + 50;   // free vertical space always left near the spawn edge
const SHAKE_TIME = 450;            // ms of screen shake after a hit
const RESTART_DELAY = 700;         // ms before a tap/space can restart
// Touch / mouse: hold the top half to go up, the bottom half to go down.
const HOLD_DELAY = 80;             // ms a press must last before Leo moves (taps are ignored)
const HOLD_RAMP = 250;             // ms to go from HOLD_MIN_SPEED to full speed
const HOLD_MIN_SPEED = 0.4;        // speed share right after HOLD_DELAY
const IS_TOUCH = typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0);
const MAX_PIXEL_DENSITY = 2;       // sharp enough for pixel art, saves work on 3x phone screens
const HIGH_SCORE_KEY = 'protectLeoHighScore';
const FONT = "'Arial Black', 'Arial Bold', Impact, Arial, sans-serif";

// ---------- State ----------
let lion, rockImg, bgMusic, bgImg;
let lumMap = null;    // brightness of the background, one value per LUM_CELL px
let sceneDim = 0;     // how much the screen behind the text is darkened (0..1)
let baseDim = 0;      // darkening from dimScreen() alone, before any panel
let canvas, stage;
let S = 1;            // pixels per world unit
let worldW = 1280;    // world width in units
let lionY;
let score = 0;
let highScore = 0;
let newHighScore = false;
let rocks = [];
let coins = [];
let popups = [];      // floating "+5" texts
let speedFactor = 1;
let maxRocks = START_MAX_ROCKS;
let speedIncreaseTimer;
let gameStarted = false;
let gameOver = false;
let hitTime = 0;
let holdDir = 0;      // -1 up, 1 down, 0 nothing held
let holdStart = 0;
let roundStart = 0;

function preload() {
  lion = loadImage('assets/1.chd');
  rockImg = loadImage('assets/2.chd');
  bgMusic = loadSound('assets/4.chd');
  bgImg = loadImage('assets/3.chd'); // only sampled for text contrast; the page draws it
  // The background (assets/3.chd) is drawn by the page itself (see index.html),
  // so it costs nothing per frame, even on a 4K screen.
}

function setup() {
  pixelDensity(min(MAX_PIXEL_DENSITY, displayDensity()));
  canvas = createCanvas(windowWidth, windowHeight);
  stage = select('#stage');
  if (stage) canvas.parent(stage);
  textFont(FONT);
  updateScale();
  buildLumMap();
  highScore = loadHighScore();
  resetGame();
}

function updateScale() {
  S = height / WORLD_H;
  worldW = width / S;
}

function windowResized() {
  const oldW = worldW;
  resizeCanvas(windowWidth, windowHeight);
  updateScale();
  buildLumMap();
  // Keep rocks and coins at the same relative position across the screen.
  const k = worldW / oldW;
  for (const r of rocks) r.x *= k;
  for (const c of coins) c.x *= k;
  lionY = constrain(lionY, 0, WORLD_H - LION_SIZE);
}

// Movement is scaled by real elapsed time so the game runs at the same
// speed on 60 Hz, 120 Hz and 144 Hz screens.
function timeStep() {
  return min(deltaTime / (1000 / 60), 3);
}

// Speeds in world units per 60 fps frame.
function lionSpeed() {
  return (WORLD_H - LION_SIZE) / (LION_CROSS_TIME * 60);
}
function rockSpeed() {
  return worldW / (ROCK_CROSS_TIME * 60) * speedFactor;
}

// Text size in screen pixels: grows with the screen.
// (outlinedText shrinks a line further if it would not fit across the screen.)
function uiSize(base) {
  return base * ui();
}

// ---------- Main loop ----------
function draw() {
  clear();
  setShake();

  if (!gameStarted) {
    displayStartScreen();
    return;
  }

  if (!gameOver) {
    handleInput();
    updateGame();
  }

  push();
  scale(S);
  drawGame();
  pop();

  if (gameOver) {
    drawHitFlash();
    if (millis() - hitTime >= SHAKE_TIME) drawGameOver();
  } else {
    drawTouchZones();
    drawScore();
  }
}

// Shake the whole stage (background + canvas) with a CSS transform.
function setShake() {
  if (!stage) return;
  const t = millis() - hitTime;
  if (gameOver && t < SHAKE_TIME) {
    const s = map(t, 0, SHAKE_TIME, 14, 0) * constrain(S, 0.6, 3);
    stage.style('transform', `translate(${random(-s, s)}px, ${random(-s, s)}px) scale(1.04)`);
  } else {
    stage.style('transform', 'none');
  }
}

// ---------- Text helpers (screen pixels) ----------
// Text colours.
const GOLD = [255, 205, 60];
const GREEN = [130, 235, 80];
const WHITE = 255;
const SOFT = 225;
const RED = [255, 120, 95];

function ui() {
  return constrain(S, 0.6, 3);
}

// ---------- Adaptive text contrast ----------
// The background is drawn at "cover" size by the page. We draw the same crop
// into a small hidden buffer once (and on resize), and store how bright each
// cell is. Every text line then looks at what is really behind it and gets a
// soft shadow just strong enough to reach the WCAG contrast level:
// 4.5:1 for small text, 3:1 for large text. Over dark rock: no shadow.
const LUM_CELL = 8;
const lumCache = new Map();

function srgbToLinear(c) {
  c /= 255;
  return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4);
}
function luminance(r, g, b) {
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

function buildLumMap() {
  lumCache.clear();
  const cols = ceil(width / LUM_CELL), rows = ceil(height / LUM_CELL);
  const g = createGraphics(cols, rows);
  g.pixelDensity(1);
  const s = max(cols / bgImg.width, rows / bgImg.height);
  g.image(bgImg, (cols - bgImg.width * s) / 2, (rows - bgImg.height * s) / 2, bgImg.width * s, bgImg.height * s);
  g.loadPixels();
  const map = new Float32Array(cols * rows);
  for (let i = 0; i < map.length; i++) {
    map[i] = luminance(g.pixels[i * 4], g.pixels[i * 4 + 1], g.pixels[i * 4 + 2]);
  }
  g.remove();
  lumMap = { cols, rows, map };
}

// Brightness behind a box: the 90th-percentile value, so text stays readable
// over the brightest spots it touches, not just on average.
function backgroundLum(x, y, w, h) {
  const { cols, rows, map } = lumMap;
  const c0 = constrain(floor(x / LUM_CELL), 0, cols - 1), c1 = constrain(ceil((x + w) / LUM_CELL), 1, cols);
  const r0 = constrain(floor(y / LUM_CELL), 0, rows - 1), r1 = constrain(ceil((y + h) / LUM_CELL), 1, rows);
  const vals = [];
  for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) vals.push(map[r * cols + c]);
  vals.sort((a, b) => a - b);
  return vals[floor(vals.length * 0.9)] || 0;
}

// How dark (0..1) the shadow behind the text must be to reach the target contrast.
function scrimAlpha(textLum, bgLum, large) {
  const target = large ? 3 : 4.5;
  const maxBg = (textLum + 0.05) / target - 0.05;      // brightest background allowed
  const shown = bgLum * (1 - sceneDim);                 // after the screen's own darkening
  if (shown <= maxBg) return 0;
  // Black at opacity a leaves shown * (1 - a) of the brightness.
  return maxBg <= 0 ? 0.88 : constrain(1 - maxBg / shown, 0, 0.88);
}

// Soft, feathered dark area behind a box (a canvas shadow of an off-screen rect).
function softScrim(x, y, w, h, alpha, blur) {
  if (alpha <= 0.01) return;
  const ctx = drawingContext, pd = pixelDensity(), off = 100000;
  ctx.save();
  ctx.shadowColor = `rgba(0,0,0,${alpha})`;
  ctx.shadowBlur = blur * pd;
  ctx.shadowOffsetX = off * pd;
  ctx.fillStyle = '#000';
  ctx.fillRect(x - off, y, w, h);
  ctx.restore();
}

function outlinedText(str, x, y, size, col) {
  textSize(size);
  const maxW = width * 0.86;
  if (textWidth(str) > maxW) {
    size *= maxW / textWidth(str);
    textSize(size);
  }

  // Where the text box is, from the current alignment.
  const w = textWidth(str), h = size * 1.15;
  const ha = _renderer._textAlign, va = _renderer._textBaseline;
  const left = ha === CENTER ? x - w / 2 : ha === RIGHT ? x - w : x;
  const top = va === CENTER ? y - h / 2 : va === TOP ? y : y - h * 0.8;

  const key = `${str}|${round(left)}|${round(top)}|${round(size)}|${sceneDim}`;
  let a = lumCache.get(key);
  if (a === undefined) {
    const c = color(col);
    const tl = luminance(red(c), green(c), blue(c));
    a = scrimAlpha(tl, backgroundLum(left, top, w, h), size >= 24);
    if (lumCache.size > 500) lumCache.clear();
    lumCache.set(key, a);
  }
  const pad = size * 0.45;
  // A blurred shadow is ~15% lighter in the middle than its set value, so compensate.
  softScrim(left - pad * 0.4, top - h * 0.15, w + pad * 0.8, h * 1.3, min(0.92, a / 0.85), pad * 1.6);

  // Thin outline + slight shadow for crisp edges.
  const ctx = drawingContext;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
  ctx.shadowBlur = size * 0.2;
  stroke(0);
  strokeWeight(max(2, size / 9));
  strokeJoin(ROUND);
  fill(col);
  text(str, x, y);
  ctx.restore();
  noStroke();
}

// Dark rounded box for menu screens. It also tells the WCAG check how dark the
// box is, so text on it only gets an extra shadow if the box alone isn't enough.
function panel(cx, top, bottom, w, alpha = 175) {
  w = min(w, width * 0.94);
  const r = 18 * ui();
  noStroke();
  fill(0, alpha);
  rect(cx - w / 2, top, w, bottom - top, r);
  stroke(255, 200, 60, 90);
  strokeWeight(2);
  noFill();
  rect(cx - w / 2, top, w, bottom - top, r);
  noStroke();
  sceneDim = 1 - (1 - baseDim) * (1 - alpha / 255);
}

function dimScreen(alpha) {
  baseDim = sceneDim = alpha / 255;
  noStroke();
  fill(0, alpha);
  rect(0, 0, width, height);
}

function displayStartScreen() {
  dimScreen(110);
  const cx = width / 2;
  panel(cx, height * 0.12, height * 0.81, 760 * ui());
  textAlign(CENTER, CENTER);
  outlinedText('PROTECT LEO', cx, height * 0.22, uiSize(64), GOLD);
  outlinedText('The volcano is erupting!', cx, height * 0.37, uiSize(30), WHITE);
  outlinedText('Dodge the falling rocks', cx, height * 0.46, uiSize(24), WHITE);
  outlinedText(`Grab coins for +${COIN_VALUE} points`, cx, height * 0.52, uiSize(24), WHITE);
  outlinedText(IS_TOUCH ? 'Hold top or bottom of screen to move' : 'Move: UP / DOWN arrow keys', cx, height * 0.63, uiSize(20), SOFT);
  if (highScore > 0) {
    outlinedText(`Best: ${highScore}`, cx, height * 0.73, uiSize(26), GOLD);
  }
  if (floor(millis() / 500) % 2 === 0) {
    panel(cx, height * 0.84, height * 0.92, 560 * ui());
    outlinedText(IS_TOUCH ? 'Tap to start' : 'Press SPACE to start', cx, height * 0.88, uiSize(30), WHITE);
  }
}

function drawScore() {
  const m = 18 * ui();
  baseDim = sceneDim = 0; // no box: the WCAG shadow does the work
  textAlign(LEFT, TOP);
  outlinedText(`Score: ${score}`, m, m, uiSize(28), GREEN);
  textAlign(RIGHT, TOP);
  outlinedText(`Best: ${max(score, highScore)}`, width - m, m, uiSize(22), GOLD);
}

function drawHitFlash() {
  const t = millis() - hitTime;
  const alpha = t < SHAKE_TIME ? map(t, 0, SHAKE_TIME, 170, 70) : 70;
  noStroke();
  fill(200, 0, 0, alpha);
  rect(0, 0, width, height);
}

function drawGameOver() {
  dimScreen(90);
  const cx = width / 2;
  panel(cx, height * 0.17, height * 0.65, 680 * ui());
  textAlign(CENTER, CENTER);
  outlinedText('Leo was hit!', cx, height * 0.28, uiSize(56), RED);
  outlinedText(`Score: ${score}`, cx, height * 0.45, uiSize(40), GREEN);
  if (newHighScore) {
    outlinedText('NEW HIGH SCORE!', cx, height * 0.56, uiSize(32), GOLD);
  } else {
    outlinedText(`Best: ${highScore}`, cx, height * 0.56, uiSize(28), GOLD);
  }
  if (millis() - hitTime > RESTART_DELAY) {
    panel(cx, height * 0.81, height * 0.89, 620 * ui());
    outlinedText(IS_TOUCH ? 'Tap to try again' : 'Press SPACE to try again', cx, height * 0.85, uiSize(30), WHITE);
  }
}

// ---------- Input ----------
function handleInput() {
  const step = lionSpeed() * timeStep();

  if (keyIsDown(UP_ARROW)) {
    lionY -= step;
  } else if (keyIsDown(DOWN_ARROW)) {
    lionY += step;
  } else {
    // Which half is held? The newest finger wins if several are down.
    let py = null;
    if (touches.length > 0) py = touches[touches.length - 1].y;
    else if (mouseIsPressed) py = mouseY;
    const dir = py === null ? 0 : (py < height / 2 ? -1 : 1);

    if (dir !== holdDir) {          // new press, or finger moved to the other half
      holdDir = dir;
      holdStart = millis();
    }
    const held = millis() - holdStart;
    if (dir !== 0 && held >= HOLD_DELAY) {
      const ramp = constrain(map(held, HOLD_DELAY, HOLD_DELAY + HOLD_RAMP, HOLD_MIN_SPEED, 1), HOLD_MIN_SPEED, 1);
      lionY += dir * step * ramp;
    }
  }

  lionY = constrain(lionY, 0, WORLD_H - LION_SIZE);
}

// Phone only: faint up/down arrows. Shown for the first seconds of a round,
// and on the half being held so the player sees their press is working.
function drawTouchZones() {
  if (!IS_TOUCH) return;
  const intro = millis() - roundStart < 2500;
  const halfH = height / 2;
  const sz = uiSize(54);
  textAlign(CENTER, CENTER);
  textSize(sz);
  noStroke();
  for (const dir of [-1, 1]) {
    const active = holdDir === dir && millis() - holdStart >= HOLD_DELAY;
    if (!intro && !active) continue;
    const top = dir < 0 ? 0 : halfH;
    fill(255, 255, 255, active ? 22 : 12);
    rect(0, top, width, halfH);
    fill(255, 255, 255, active ? 150 : 90);
    text(dir < 0 ? '\u25B2' : '\u25BC', width * 0.82, top + halfH / 2);
  }
  if (intro) {
    stroke(255, 60);
    strokeWeight(2);
    drawingContext.setLineDash([10, 10]);
    line(0, halfH, width, halfH);
    drawingContext.setLineDash([]);
    noStroke();
  }
}

function startOrRestart() {
  if (!gameStarted) {
    gameStarted = true;
    resetGame();
    userStartAudio();
    if (!bgMusic.isPlaying()) {
      bgMusic.setVolume(0.5);
      bgMusic.loop();
    }
  } else if (gameOver && millis() - hitTime > RESTART_DELAY) {
    resetGame();
  }
}

function keyPressed() {
  if (key === ' ') {
    startOrRestart();
    return false; // stop the page from scrolling
  }
  if (keyCode === UP_ARROW || keyCode === DOWN_ARROW) return false;
}

function mousePressed() {
  startOrRestart();
}

function touchStarted() {
  startOrRestart();
  return false; // stops the phone from also sending a mouse click, scrolling or zooming
}

function touchMoved() {
  return false;
}

// ---------- Game logic (world units) ----------
function resetGame() {
  score = 0;
  rocks = [];
  coins = [];
  popups = [];
  lionY = WORLD_H / 2 - LION_SIZE / 2;
  speedFactor = 1;
  maxRocks = START_MAX_ROCKS;
  gameOver = false;
  newHighScore = false;
  speedIncreaseTimer = millis();
  roundStart = millis();
  holdDir = 0;
}

function updateGame() {
  const k = timeStep();

  // Increase difficulty over time, up to a limit so it stays possible.
  if (millis() - speedIncreaseTimer > SPEEDUP_EVERY) {
    speedFactor = min(MAX_SPEED_FACTOR, speedFactor + SPEEDUP_AMOUNT);
    maxRocks = min(MAX_ROCKS_LIMIT, maxRocks + 1);
    speedIncreaseTimer = millis();
  }

  const v = rockSpeed() * k;

  // Rocks
  for (let i = rocks.length - 1; i >= 0; i--) {
    const rock = rocks[i];
    rock.x -= v;
    rock.angle += rock.spin * k;

    if (rock.x < -rock.w) {
      rocks.splice(i, 1);
      score++;
    } else if (hitsLion(rock.x + rock.w / 2, rock.y + rock.h / 2, min(rock.w, rock.h) * 0.4)) {
      onHit();
      return;
    }
  }

  // Coins
  for (let i = coins.length - 1; i >= 0; i--) {
    const coin = coins[i];
    coin.x -= v * 0.8;
    if (coin.x < -COIN_SIZE) {
      coins.splice(i, 1);
    } else if (hitsLion(coin.x, coin.y, COIN_SIZE / 2)) {
      score += COIN_VALUE;
      popups.push({ x: coin.x, y: coin.y, born: millis() });
      coins.splice(i, 1);
    }
  }

  // Spawning (chance scaled by time so it's the same at any frame rate)
  if (random() < 1 - pow(1 - ROCK_SPAWN_CHANCE, k) && rocks.length < maxRocks) {
    spawnRock();
  }
  if (random() < 1 - pow(1 - COIN_SPAWN_CHANCE, k) && coins.length < 2) {
    spawnCoin();
  }

  popups = popups.filter(p => millis() - p.born < 700);
}

function onHit() {
  gameOver = true;
  hitTime = millis();
  if (score > highScore) {
    highScore = score;
    newHighScore = true;
    saveHighScore(highScore);
  }
}

// Leo's hitbox is a circle that fits his body, not the whole picture.
function hitsLion(cx, cy, r) {
  const lx = LION_X + LION_SIZE * 0.5;
  const ly = lionY + LION_SIZE * 0.55;
  const lr = LION_SIZE * 0.34;
  return dist(cx, cy, lx, ly) < r + lr;
}

// Rocks near the right edge must always leave a gap big enough for Leo.
function leavesSafeGap(newY, newH) {
  const spans = rocks
    .filter(r => r.x > worldW * 0.73)
    .map(r => [r.y, r.y + r.h]);
  spans.push([newY, newY + newH]);
  spans.sort((a, b) => a[0] - b[0]);

  let freeFrom = 0;
  for (const [top, bottom] of spans) {
    if (top - freeFrom >= SAFE_GAP) return true;
    freeFrom = max(freeFrom, bottom);
  }
  return WORLD_H - freeFrom >= SAFE_GAP;
}

function spawnRock() {
  const w = random(40, 60);
  const h = random(40, 60);
  for (let attempt = 0; attempt < 8; attempt++) {
    const y = random(WORLD_H - h);
    if (leavesSafeGap(y, h)) {
      rocks.push({ x: worldW, y, w, h, angle: random(TWO_PI), spin: random(-0.08, 0.08) });
      return;
    }
  }
  // No fair spot this frame: skip it and try again next frame.
}

function spawnCoin() {
  const y = random(COIN_SIZE, WORLD_H - COIN_SIZE);
  for (const r of rocks) {
    if (r.x > worldW - 120 && abs(r.y + r.h / 2 - y) < 70) return;
  }
  coins.push({ x: worldW + COIN_SIZE, y, phase: random(TWO_PI) });
}

// ---------- Drawing (world units, inside scale(S)) ----------
function drawGame() {
  for (const coin of coins) drawCoin(coin);

  image(lion, LION_X, lionY, LION_SIZE, LION_SIZE);

  imageMode(CENTER);
  for (const rock of rocks) {
    push();
    translate(rock.x + rock.w / 2, rock.y + rock.h / 2);
    rotate(rock.angle);
    image(rockImg, 0, 0, rock.w, rock.h);
    pop();
  }
  imageMode(CORNER);

  textAlign(CENTER, CENTER);
  for (const p of popups) {
    const age = (millis() - p.born) / 700;
    textSize(24);
    stroke(0, 255 * (1 - age));
    strokeWeight(4);
    fill(255, 215, 0, 255 * (1 - age));
    text(`+${COIN_VALUE}`, p.x, p.y - age * 50);
    noStroke();
  }
}

function drawCoin(coin) {
  const t = millis() / 200 + coin.phase;
  const squash = abs(cos(t)); // spinning look
  push();
  translate(coin.x, coin.y);
  noStroke();
  fill(255, 200, 0, 90);
  ellipse(0, 0, COIN_SIZE * 1.5, COIN_SIZE * 1.5); // glow
  stroke(150, 100, 0);
  strokeWeight(3);
  fill(255, 205, 40);
  ellipse(0, 0, COIN_SIZE * max(squash, 0.15), COIN_SIZE);
  if (squash > 0.5) {
    noStroke();
    fill(180, 120, 0);
    textAlign(CENTER, CENTER);
    textSize(COIN_SIZE * 0.5);
    text('L', 0, 1);
  }
  pop();
}

// ---------- High score (saved in the browser) ----------
function loadHighScore() {
  try {
    return parseInt(localStorage.getItem(HIGH_SCORE_KEY), 10) || 0;
  } catch (e) {
    return 0;
  }
}

function saveHighScore(value) {
  try {
    localStorage.setItem(HIGH_SCORE_KEY, String(value));
  } catch (e) {
    // Storage not available (private mode etc.) - the game still works.
  }
}
