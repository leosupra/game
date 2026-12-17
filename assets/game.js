// Protect Leo 0.4
// Controls: UP/DOWN arrows, or drag / hold the mouse or a finger on the screen.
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
const MAX_PIXEL_DENSITY = 2;       // sharp enough for pixel art, saves work on 3x phone screens
const HIGH_SCORE_KEY = 'protectLeoHighScore';
const FONT = "'Arial Black', 'Arial Bold', Impact, Arial, sans-serif";

// ---------- State ----------
let lion, rockImg, bgMusic;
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

function preload() {
  lion = loadImage('assets/1.chd');
  rockImg = loadImage('assets/2.chd');
  bgMusic = loadSound('assets/4.chd');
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
  return base * constrain(S, 0.6, 3);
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
function outlinedText(str, x, y, size, col) {
  textSize(size);
  const maxW = width * 0.92;
  if (textWidth(str) > maxW) {
    size *= maxW / textWidth(str);
    textSize(size);
  }
  stroke(0);
  strokeWeight(max(3, size / 7));
  strokeJoin(ROUND);
  fill(col);
  text(str, x, y);
  noStroke();
}

function dimScreen(alpha) {
  noStroke();
  fill(0, alpha);
  rect(0, 0, width, height);
}

function displayStartScreen() {
  dimScreen(110);
  textAlign(CENTER, CENTER);
  outlinedText('PROTECT LEO', width / 2, height * 0.22, uiSize(64), color(255, 200, 60));
  outlinedText('The volcano is erupting!', width / 2, height * 0.38, uiSize(30), 255);
  outlinedText('Steer Leo away from the falling rocks', width / 2, height * 0.46, uiSize(24), 255);
  outlinedText(`and grab coins for +${COIN_VALUE} points.`, width / 2, height * 0.52, uiSize(24), 255);
  outlinedText('Move: UP / DOWN arrows, or drag on the screen', width / 2, height * 0.63, uiSize(20), color(200));
  if (highScore > 0) {
    outlinedText(`Best: ${highScore}`, width / 2, height * 0.74, uiSize(26), color(76, 187, 23));
  }
  if (floor(millis() / 500) % 2 === 0) {
    outlinedText('Press SPACE or tap to start', width / 2, height * 0.88, uiSize(30), 255);
  }
}

function drawScore() {
  const m = 14 * constrain(S, 0.6, 3);
  textAlign(LEFT, TOP);
  outlinedText(`Score: ${score}`, m, m, uiSize(28), color(76, 187, 23));
  textAlign(RIGHT, TOP);
  outlinedText(`Best: ${max(score, highScore)}`, width - m, m, uiSize(22), 255);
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
  textAlign(CENTER, CENTER);
  outlinedText('Leo was hit!', width / 2, height * 0.28, uiSize(56), color(255, 90, 60));
  outlinedText(`Score: ${score}`, width / 2, height * 0.45, uiSize(40), color(76, 187, 23));
  if (newHighScore) {
    outlinedText('NEW HIGH SCORE!', width / 2, height * 0.56, uiSize(32), color(255, 200, 60));
  } else {
    outlinedText(`Best: ${highScore}`, width / 2, height * 0.56, uiSize(28), 255);
  }
  if (millis() - hitTime > RESTART_DELAY) {
    outlinedText('Press SPACE or tap to try again', width / 2, height * 0.85, uiSize(30), 255);
  }
}

// ---------- Input ----------
function handleInput() {
  const step = lionSpeed() * timeStep();

  // Finger or mouse held down: Leo glides toward that height.
  let targetY = null;
  if (touches.length > 0) {
    targetY = touches[0].y / S - LION_SIZE / 2;
  } else if (mouseIsPressed) {
    targetY = mouseY / S - LION_SIZE / 2;
  }

  if (keyIsDown(UP_ARROW)) {
    lionY -= step;
  } else if (keyIsDown(DOWN_ARROW)) {
    lionY += step;
  } else if (targetY !== null) {
    lionY += constrain(targetY - lionY, -step, step);
  }

  lionY = constrain(lionY, 0, WORLD_H - LION_SIZE);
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
