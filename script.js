"use strict";
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const els = {
  score: document.getElementById("score"), combo: document.getElementById("combo"),
  lives: document.getElementById("lives"), best: document.getElementById("best"),
  overlay: document.getElementById("overlay"), overlayTitle: document.getElementById("overlayTitle"),
  overlayText: document.getElementById("overlayText"), overlayBtn: document.getElementById("overlayBtn"),
  difficulty: document.getElementById("difficulty"), startBtn: document.getElementById("startBtn"),
  pauseBtn: document.getElementById("pauseBtn"), restartBtn: document.getElementById("restartBtn"),
  status: document.getElementById("status")
};
const FRUITS = [
  { name: "Apple", skin: "#d63a3a", flesh: "#ffe9d6", leaf: "#3fae5a" },
  { name: "Orange", skin: "#f28c28", flesh: "#ffd9a8", leaf: "#3fae5a" },
  { name: "Watermelon", skin: "#1e8a4c", flesh: "#ff5d73", leaf: "#145c33" },
  { name: "Lemon", skin: "#f2c531", flesh: "#fff3b0", leaf: "#3fae5a" },
  { name: "Plum", skin: "#7b4bb7", flesh: "#e3c8ff", leaf: "#3fae5a" },
  { name: "Kiwi", skin: "#7a5a36", flesh: "#9ed45a", leaf: "#4c7a2e" }
];
const LEVELS = {
  easy:   { gravity: 900,  spawnMs: 1050, bombChance: 0.08, maxBatch: 2, speed: 0.92 },
  normal: { gravity: 1050, spawnMs: 820,  bombChance: 0.13, maxBatch: 3, speed: 1.0 },
  hard:   { gravity: 1200, spawnMs: 620,  bombChance: 0.18, maxBatch: 4, speed: 1.12 }
};
let W = 0, H = 0, dpr = 1;
let state = "ready"; // ready | playing | paused | over
let items = [], particles = [], trail = [], floaters = [];
let score = 0, lives = 3, best = Number(localStorage.getItem("fruitSliceBest") || 0);
let lastTime = 0, spawnTimer = 0, swipeCount = 0, swiping = false, lastPoint = null, rafId = null;

function resize() {
  const rect = canvas.getBoundingClientRect();
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = rect.width; H = rect.height;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener("resize", resize);

function level() { return LEVELS[els.difficulty.value] || LEVELS.normal; }
function rand(a, b) { return a + Math.random() * (b - a); }

function spawn() {
  const lv = level();
  const batch = 1 + Math.floor(Math.random() * lv.maxBatch);
  for (let i = 0; i < batch; i++) {
    const isBomb = Math.random() < lv.bombChance;
    const r = isBomb ? rand(24, 30) : rand(26, 38);
    const x = rand(r + 10, Math.max(r + 11, W - r - 10));
    const vx = rand(-90, 90) + (W / 2 - x) * 0.25;
    const vy = -Math.sqrt(2 * lv.gravity * rand(H * 0.62, H * 0.92)) * lv.speed;
    items.push({
      x, y: H + r + 6, vx, vy, r, isBomb, sliced: false, counted: false,
      fruit: FRUITS[Math.floor(Math.random() * FRUITS.length)],
      angle: rand(0, Math.PI * 2), spin: rand(-2.2, 2.2)
    });
  }
}

function burst(x, y, colour, n) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2), s = rand(60, 340);
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 60, life: rand(0.35, 0.8), max: 0.8, colour, r: rand(2, 5) });
  }
}
function floater(x, y, text, colour) { floaters.push({ x, y, text, colour: colour || "#f5f7f9", life: 1 }); }

function updateHud() {
  els.score.textContent = score;
  els.best.textContent = best;
  els.lives.textContent = "●".repeat(Math.max(0, lives)) + "○".repeat(Math.max(0, 3 - lives));
  els.lives.setAttribute("aria-label", lives + " lives left");
  els.combo.textContent = "×" + (swipeCount >= 3 ? swipeCount : 1);
}

function loseLife(reason, x, y) {
  lives -= 1;
  floater(x || W / 2, y || H / 3, reason, "#ff8a8a");
  updateHud();
  if (lives <= 0) gameOver();
}

function sliceItem(item) {
  item.sliced = true;
  if (item.isBomb) {
    burst(item.x, item.y, "#ffb347", 42); burst(item.x, item.y, "#555", 24);
    els.status.textContent = "Boom! You sliced a bomb and lost a life.";
    loseLife("BOMB! -1 LIFE", item.x, item.y);
    return;
  }
  swipeCount += 1;
  const points = 10 + (swipeCount >= 3 ? (swipeCount - 2) * 5 : 0);
  score += points;
  burst(item.x, item.y, item.fruit.flesh, 18);
  burst(item.x, item.y, item.fruit.skin, 12);
  floater(item.x, item.y - item.r, "+" + points + (swipeCount >= 3 ? " COMBO ×" + swipeCount : ""));
  if (score > best) { best = score; localStorage.setItem("fruitSliceBest", String(best)); }
  updateHud();
}

// Distance from point to segment — the core slicing test.
function segmentHitsCircle(x1, y1, x2, y2, cx, cy, r) {
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((cx - x1) * dx + (cy - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const px = x1 + t * dx, py = y1 + t * dy;
  return (cx - px) * (cx - px) + (cy - py) * (cy - py) <= r * r;
}

function pointerPos(e) {
  const rect = canvas.getBoundingClientRect();
  return { x: e.clientX - rect.left, y: e.clientY - rect.top };
}
canvas.addEventListener("pointerdown", (e) => {
  if (state !== "playing") return;
  canvas.setPointerCapture(e.pointerId);
  swiping = true; swipeCount = 0; lastPoint = pointerPos(e);
  trail = [{ ...lastPoint, life: 1 }];
  updateHud();
});
canvas.addEventListener("pointermove", (e) => {
  if (!swiping || state !== "playing" || !lastPoint) return;
  const p = pointerPos(e);
  trail.push({ ...p, life: 1 });
  if (trail.length > 22) trail.shift();
  for (const item of items) {
    if (!item.sliced && segmentHitsCircle(lastPoint.x, lastPoint.y, p.x, p.y, item.x, item.y, item.r + 4)) {
      sliceItem(item);
      if (state !== "playing") break;
    }
  }
  lastPoint = p;
});
function endSwipe() {
  if (swiping && swipeCount >= 3) els.status.textContent = "Great swipe — " + swipeCount + " fruit combo!";
  swiping = false; lastPoint = null; swipeCount = 0; updateHud();
}
canvas.addEventListener("pointerup", endSwipe);
canvas.addEventListener("pointercancel", endSwipe);

function drawFruit(item) {
  ctx.save(); ctx.translate(item.x, item.y); ctx.rotate(item.angle);
  if (item.isBomb) {
    const g = ctx.createRadialGradient(-8, -10, 4, 0, 0, item.r);
    g.addColorStop(0, "#6a6a72"); g.addColorStop(1, "#0c0c0e");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, item.r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#c9ced6"; ctx.lineWidth = 2; ctx.stroke();
    ctx.strokeStyle = "#d7dbe0"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, -item.r); ctx.quadraticCurveTo(8, -item.r - 12, 16, -item.r - 10); ctx.stroke();
    ctx.fillStyle = "#ffd166"; ctx.beginPath(); ctx.arc(17, -item.r - 10, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.font = "bold " + Math.round(item.r * 0.8) + "px system-ui";
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("✕", 0, 2);
  } else {
    ctx.fillStyle = item.fruit.skin;
    ctx.beginPath(); ctx.arc(0, 0, item.r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.28)";
    ctx.beginPath(); ctx.ellipse(-item.r * 0.35, -item.r * 0.4, item.r * 0.32, item.r * 0.18, -0.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = item.fruit.leaf;
    ctx.beginPath(); ctx.ellipse(8, -item.r - 2, 11, 5, -0.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#5a4028"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, -item.r + 2); ctx.lineTo(2, -item.r - 7); ctx.stroke();
  }
  ctx.restore();
}

function draw() {
  ctx.clearRect(0, 0, W, H);
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#1d1d22"); bg.addColorStop(1, "#0a0a0c");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(215,219,224,.06)"; ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 44) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  for (const item of items) if (!item.sliced) drawFruit(item);
  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = p.colour; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  if (trail.length > 1) {
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    for (let i = 1; i < trail.length; i++) {
      ctx.strokeStyle = "rgba(245,247,249," + (0.15 + 0.75 * i / trail.length) + ")";
      ctx.lineWidth = 2 + 5 * i / trail.length;
      ctx.beginPath(); ctx.moveTo(trail[i - 1].x, trail[i - 1].y); ctx.lineTo(trail[i].x, trail[i].y); ctx.stroke();
    }
  }
  ctx.textAlign = "center";
  for (const f of floaters) {
    ctx.globalAlpha = Math.max(0, f.life);
    ctx.fillStyle = f.colour; ctx.font = "800 18px system-ui";
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;
}

function step(dt) {
  const lv = level();
  spawnTimer -= dt * 1000;
  if (spawnTimer <= 0) { spawn(); spawnTimer = lv.spawnMs * rand(0.75, 1.25); }
  for (const item of items) {
    item.vy += lv.gravity * dt;
    item.x += item.vx * dt; item.y += item.vy * dt; item.angle += item.spin * dt;
    if (item.x < item.r) { item.x = item.r; item.vx = Math.abs(item.vx); }
    if (item.x > W - item.r) { item.x = W - item.r; item.vx = -Math.abs(item.vx); }
    if (!item.sliced && !item.isBomb && !item.counted && item.vy > 0 && item.y - item.r > H) {
      item.counted = true;
      els.status.textContent = "You missed a " + item.fruit.name.toLowerCase() + " — one life lost.";
      loseLife("MISSED! -1 LIFE", Math.min(Math.max(item.x, 70), W - 70), H - 60);
      if (state !== "playing") return;
    }
  }
  items = items.filter((i) => !i.sliced && i.y - i.r < H + 80);
  for (const p of particles) { p.vy += 700 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
  particles = particles.filter((p) => p.life > 0);
  for (const f of floaters) { f.y -= 42 * dt; f.life -= dt * 0.9; }
  floaters = floaters.filter((f) => f.life > 0);
  for (const t of trail) t.life -= dt * 3;
  trail = trail.filter((t) => t.life > 0);
}

function loop(ts) {
  if (state !== "playing") return;
  const dt = Math.min(0.033, lastTime ? (ts - lastTime) / 1000 : 0.016);
  lastTime = ts;
  step(dt); draw();
  if (state === "playing") rafId = requestAnimationFrame(loop);
}

function showOverlay(title, text, btn) {
  els.overlayTitle.textContent = title; els.overlayText.textContent = text; els.overlayBtn.textContent = btn;
  els.overlay.classList.remove("hidden");
}
function startGame() {
  resize();
  items = []; particles = []; trail = []; floaters = [];
  score = 0; lives = 3; swipeCount = 0; spawnTimer = 250; lastTime = 0;
  state = "playing";
  els.overlay.classList.add("hidden");
  els.pauseBtn.disabled = false; els.pauseBtn.textContent = "Pause";
  els.status.textContent = "Slice the fruit — avoid the bombs!";
  updateHud(); draw();
  cancelAnimationFrame(rafId); rafId = requestAnimationFrame(loop);
}
function pauseGame() {
  if (state === "playing") {
    state = "paused"; cancelAnimationFrame(rafId);
    els.pauseBtn.textContent = "Resume";
    showOverlay("Paused", "Score " + score + " · Lives " + lives + ". Tap Resume to keep slicing.", "Resume");
  } else if (state === "paused") {
    state = "playing"; lastTime = 0;
    els.pauseBtn.textContent = "Pause";
    els.overlay.classList.add("hidden");
    rafId = requestAnimationFrame(loop);
  }
}
function gameOver() {
  state = "over"; cancelAnimationFrame(rafId);
  els.pauseBtn.disabled = true;
  updateHud(); draw();
  showOverlay("Game Over", "Final score: " + score + " · Best: " + best + ". Tap Play Again for another round.", "Play Again");
  els.status.textContent = "Game over. Final score " + score + ".";
}
els.startBtn.addEventListener("click", startGame);
els.restartBtn.addEventListener("click", startGame);
els.pauseBtn.addEventListener("click", pauseGame);
els.overlayBtn.addEventListener("click", () => { if (state === "paused") pauseGame(); else startGame(); });
els.difficulty.addEventListener("change", () => { els.status.textContent = "Difficulty set to " + els.difficulty.value + ". Press Start or Restart to apply a fresh round."; });

resize(); updateHud(); draw();
