import Matter from "matter-js";
import { sfx, setMuted, isMuted, unlockAudio } from "./sound";
import { store } from "./store";
import { HOLES, FIELD_W, FIELD_H, type Hole, type Rect } from "./holes";

const { Engine, Bodies, Body, Composite, Events } = Matter;
type MBody = Matter.Body;

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

type Mode = "full" | "quick";
type State = "menu" | "aiming" | "rolling" | "sinking" | "between" | "paused" | "over";

const BALL_R = 10;
const CUP_R = 17;
const MAX_PULL = 170; // screen-independent world units of drag for full power
const MAX_SPEED = 21; // matter velocity units per step
const MAX_STROKES = 10;
const STEP_MS = 1000 / 60;

// ---------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>("game");
const ctx = canvas.getContext("2d")!;
const ui = {
  hud: $("hud"), hole: $("hud-hole"), par: $("hud-par"), strokes: $("hud-strokes"),
  mute: $("btn-mute"), toast: $("toast"),
  start: $("screen-start"), between: $("screen-hole"), pauseScreen: $("screen-pause"), over: $("screen-over"),
  startBest: $("start-best"), pauseStats: $("pause-stats"),
  verdict: $("hole-verdict"), holeDetail: $("hole-detail"), next: $<HTMLButtonElement>("btn-next"),
  overTitle: $("over-title"), overStars: $("over-stars"), overScore: $("over-score"), overSub: $("over-sub"), overNewBest: $("over-newbest"), overCard: $("over-card"),
};

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const engine = Engine.create({ gravity: { x: 0, y: 0 } });
const world = engine.world;

let mode: Mode = (store.get("mode") as Mode) || "full";
let state: State = "menu";
let pausedFrom: State = "aiming";

let holeIndex = 0;
let hole: Hole = HOLES[0];
let ball: MBody | null = null;
let statics: MBody[] = [];
let windmill: MBody | null = null;
let movers: { body: MBody; base: { x: number; y: number }; axis: "x" | "y"; range: number; speed: number }[] = [];
let strokes = 0;
let card: number[] = [];
let lastSafe = { x: 0, y: 0 };
let stillT = 0;
let sinkT = 0;
let holeTime = 0;
let accumulator = 0;
let last = performance.now();
let toastTimer = 0;
let splashes: { x: number; y: number; t: number }[] = [];

// Aim
let dragging = false;
let dragStart = { x: 0, y: 0 };
let aim = { angle: 0, power: 0 }; // power 0..1
let keyAim = false;

// View
let dpr = 1, scale = 1, offX = 0, offY = 0, rotated = false;

const holesInRound = () => (mode === "quick" ? 3 : HOLES.length);

// ---------------------------------------------------------------------------
// Layout and coordinates
// ---------------------------------------------------------------------------

function layout() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth, h = window.innerHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  rotated = h > w * 1.05; // turn the course on its side for phones held upright
  const top = 64, pad = 8;
  const aw = w - pad * 2, ah = h - top - pad;
  const fw = rotated ? FIELD_H : FIELD_W, fh = rotated ? FIELD_W : FIELD_H;
  scale = Math.min(aw / fw, ah / fh);
  offX = pad + (aw - fw * scale) / 2;
  offY = top + (ah - fh * scale) / 2;
}

function setWorldTransform() {
  if (rotated) ctx.setTransform(0, dpr * scale, -dpr * scale, 0, dpr * (offX + FIELD_H * scale), dpr * offY);
  else ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * offX, dpr * offY);
}

function screenToWorld(sx: number, sy: number) {
  if (rotated) return { x: (sy - offY) / scale, y: (offX + FIELD_H * scale - sx) / scale };
  return { x: (sx - offX) / scale, y: (sy - offY) / scale };
}

// ---------------------------------------------------------------------------
// Building a hole
// ---------------------------------------------------------------------------

function buildHole(i: number) {
  holeIndex = i;
  hole = HOLES[i];
  Composite.clear(world, false);
  statics = [];
  movers = [];
  windmill = null;

  const wallOpts = { isStatic: true, restitution: 0.75, friction: 0, label: "wall" };
  const T = 60;
  statics.push(
    Bodies.rectangle(FIELD_W / 2, -T / 2 + 12, FIELD_W + T * 2, T, wallOpts),
    Bodies.rectangle(FIELD_W / 2, FIELD_H + T / 2 - 12, FIELD_W + T * 2, T, wallOpts),
    Bodies.rectangle(-T / 2 + 12, FIELD_H / 2, T, FIELD_H + T * 2, wallOpts),
    Bodies.rectangle(FIELD_W + T / 2 - 12, FIELD_H / 2, T, FIELD_H + T * 2, wallOpts),
  );
  for (const w of hole.walls ?? []) {
    statics.push(Bodies.rectangle(w.x + w.w / 2, w.y + w.h / 2, w.w, w.h, { ...wallOpts, angle: w.angle ?? 0 }));
  }
  for (const b of hole.bumpers ?? []) {
    statics.push(Bodies.circle(b.x, b.y, b.r, { isStatic: true, restitution: 1.25, friction: 0, label: "bumper" }));
  }
  if (hole.windmill) {
    const wm = hole.windmill;
    windmill = Bodies.rectangle(wm.x, wm.y, wm.len, 16, { isStatic: true, restitution: 0.8, friction: 0, label: "wall" });
    statics.push(windmill);
  }
  for (const m of hole.movers ?? []) {
    const body = Bodies.rectangle(m.x + m.w / 2, m.y + m.h / 2, m.w, m.h, { isStatic: true, restitution: 0.8, friction: 0, label: "wall" });
    movers.push({ body, base: { x: body.position.x, y: body.position.y }, axis: m.axis, range: m.range, speed: m.speed });
    statics.push(body);
  }
  Composite.add(world, statics);

  ball = Bodies.circle(hole.tee.x, hole.tee.y, BALL_R, { restitution: 0.72, friction: 0, frictionAir: 0.018, density: 0.002, label: "ball" });
  Composite.add(world, ball);
  lastSafe = { ...hole.tee };
  strokes = 0;
  holeTime = 0;
  stillT = 0;
  aim = { angle: Math.atan2(hole.cup.y - hole.tee.y, hole.cup.x - hole.tee.x), power: 0 };
  state = "aiming";
  renderHud();
  showToast(`Hole ${i + 1}<small>Par ${hole.par}${hole.name ? ` · ${hole.name}` : ""}</small>`, 1.8);
}

// ---------------------------------------------------------------------------
// Shooting and rolling
// ---------------------------------------------------------------------------

function shoot() {
  if (state !== "aiming" || !ball || aim.power < 0.04) return;
  lastSafe = { x: ball.position.x, y: ball.position.y };
  const v = aim.power * MAX_SPEED;
  Body.setVelocity(ball, { x: Math.cos(aim.angle) * v, y: Math.sin(aim.angle) * v });
  strokes++;
  sfx.putt(aim.power);
  state = "rolling";
  stillT = 0;
  renderHud();
}

const inRect = (p: { x: number; y: number }, r: Rect) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

function physicsStep() {
  const t = holeTime;
  if (windmill && hole.windmill) {
    const a = t * hole.windmill.speed;
    Body.setAngle(windmill, a);
    Body.setAngularVelocity(windmill, hole.windmill.speed * (STEP_MS / 1000));
  }
  for (const m of movers) {
    const off = Math.sin(t * m.speed) * m.range;
    const pos = m.axis === "x" ? { x: m.base.x + off, y: m.base.y } : { x: m.base.x, y: m.base.y + off };
    Body.setVelocity(m.body, { x: pos.x - m.body.position.x, y: pos.y - m.body.position.y });
    Body.setPosition(m.body, pos);
  }
  if (ball && state === "rolling") {
    const p = ball.position;
    ball.frictionAir = (hole.sand ?? []).some((r) => inRect(p, r)) ? 0.085 : 0.018;
    for (const s of hole.slopes ?? []) {
      if (inRect(p, s)) Body.applyForce(ball, p, { x: s.fx * ball.mass * 0.00012, y: s.fy * ball.mass * 0.00012 });
    }
    // Cup: slow enough and close enough drops in, a bit faster gets pulled toward it
    const dx = hole.cup.x - p.x, dy = hole.cup.y - p.y, d = Math.hypot(dx, dy);
    if (d < CUP_R) {
      if (ball.speed < 7.5) { sink(); return; }
      Body.applyForce(ball, p, { x: (dx / d) * ball.mass * 0.0012, y: (dy / d) * ball.mass * 0.0012 });
    }
  }
  Engine.update(engine, STEP_MS);
}

function afterStep(dt: number) {
  if (!ball || state !== "rolling") return;
  const p = ball.position;
  if ((hole.water ?? []).some((r) => inRect(p, r))) {
    splashes.push({ x: p.x, y: p.y, t: 0.8 });
    sfx.splash();
    strokes++;
    showToast("Splash! +1 stroke", 1.2);
    Body.setVelocity(ball, { x: 0, y: 0 });
    Body.setPosition(ball, lastSafe);
    finishRoll();
    return;
  }
  if (ball.speed < 0.1) {
    stillT += dt;
    if (stillT > 0.25) finishRoll();
  } else stillT = 0;
}

function finishRoll() {
  if (!ball) return;
  Body.setVelocity(ball, { x: 0, y: 0 });
  state = "aiming";
  aim.power = 0;
  aim.angle = Math.atan2(hole.cup.y - ball.position.y, hole.cup.x - ball.position.x);
  renderHud();
  if (strokes >= MAX_STROKES) {
    showToast("Picked up after 10", 1.4);
    holeDone(MAX_STROKES + 1);
  }
}

function sink() {
  if (!ball) return;
  state = "sinking";
  sinkT = 0.6;
  Body.setVelocity(ball, { x: 0, y: 0 });
  sfx.cup();
}

function holeDone(score = strokes) {
  card[holeIndex] = score;
  state = "between";
  const diff = score - hole.par;
  const names: Record<string, string> = { "-3": "Albatross!", "-2": "Eagle!", "-1": "Birdie!", "0": "Par!", "1": "Bogey", "2": "Double bogey" };
  ui.verdict.textContent = score === 1 ? "Hole in one!" : score > MAX_STROKES ? "Picked up" : names[String(diff)] ?? `${diff > 0 ? "+" : ""}${diff}`;
  ui.holeDetail.textContent = `Hole ${holeIndex + 1}: ${Math.min(score, MAX_STROKES)} ${score === 1 ? "stroke" : "strokes"}, par ${hole.par}. Round so far: ${fmtDiff(roundDiff())}.`;
  const lastHole = holeIndex + 1 >= holesInRound();
  ui.next.textContent = lastHole ? "See scorecard" : `Hole ${holeIndex + 2}`;
  setTimeout(() => { if (state === "between") { show(ui.between, true); ui.next.focus({ preventScroll: true }); } }, score === 1 ? 900 : 450);
}

function roundDiff() {
  let d = 0;
  card.forEach((s, i) => { if (s != null) d += Math.min(s, MAX_STROKES) - HOLES[i].par; });
  return d;
}
const fmtDiff = (d: number) => (d === 0 ? "level par" : d > 0 ? `${d} over par` : `${-d} under par`);

// ---------------------------------------------------------------------------
// Flow
// ---------------------------------------------------------------------------

const show = (el: HTMLElement, on: boolean) => { el.hidden = !on; };

function goMenu() {
  state = "menu";
  buildHole(0);
  state = "menu";
  ui.toast.classList.remove("show");
  show(ui.start, true); show(ui.between, false); show(ui.pauseScreen, false); show(ui.over, false); show(ui.hud, false);
  renderStart();
}

function startRound() {
  unlockAudio();
  card = [];
  show(ui.start, false); show(ui.over, false); show(ui.pauseScreen, false); show(ui.between, false); show(ui.hud, true);
  buildHole(0);
}

function nextHole() {
  if (state !== "between") return;
  show(ui.between, false);
  if (holeIndex + 1 >= holesInRound()) endRound("Round complete");
  else buildHole(holeIndex + 1);
}

function pause() {
  if (state !== "aiming" && state !== "rolling" && state !== "sinking") return;
  pausedFrom = state;
  state = "paused";
  dragging = false;
  ui.pauseStats.textContent = `Hole ${holeIndex + 1} of ${holesInRound()} · ${strokes} ${strokes === 1 ? "stroke" : "strokes"} · ${fmtDiff(roundDiff())}`;
  show(ui.pauseScreen, true);
  $<HTMLButtonElement>("btn-resume").focus({ preventScroll: true });
}

function resume() {
  if (state !== "paused") return;
  show(ui.pauseScreen, false);
  state = pausedFrom;
  last = performance.now();
}

function endRound(title: string) {
  state = "over";
  show(ui.pauseScreen, false); show(ui.between, false); show(ui.hud, false);
  ui.toast.classList.remove("show");
  sfx.over();

  const played = card.map((s, i) => ({ s: Math.min(s, MAX_STROKES), par: HOLES[i].par })).filter((x) => x.s != null);
  const total = played.reduce((a, b) => a + b.s, 0);
  const par = played.reduce((a, b) => a + b.par, 0);
  const diff = total - par;
  const complete = played.length === holesInRound();

  const key = `best-${mode}`;
  const prev = store.get(key);
  const isBest = complete && (prev === null || diff < Number(prev));
  if (isBest) store.set(key, String(diff));

  const stars = !complete ? (diff <= 0 && played.length ? 1 : 0) : diff <= -2 ? 3 : diff <= 0 ? 2 : diff <= 4 ? 1 : 0;
  ui.overTitle.textContent = complete ? title : "Round ended early";
  ui.overScore.textContent = played.length ? (diff === 0 ? "E" : diff > 0 ? `+${diff}` : String(diff)) : "–";
  ui.overSub.textContent = played.length ? `${total} strokes over ${played.length} ${played.length === 1 ? "hole" : "holes"}, par ${par}. ${fmtDiff(diff)[0].toUpperCase()}${fmtDiff(diff).slice(1)}.` : "No holes finished.";
  ui.overNewBest.hidden = !isBest;
  ui.overStars.innerHTML = [0, 1, 2].map(() => `<span>⭐</span>`).join("");
  ui.overStars.querySelectorAll("span").forEach((s, i) => { if (i < stars) setTimeout(() => s.classList.add("on"), 250 + i * 280); });

  const n = holesInRound();
  const cells = (f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join("");
  ui.overCard.innerHTML =
    `<tr><th>Hole</th>${cells((i) => `<th>${i + 1}</th>`)}<th>Tot</th></tr>` +
    `<tr><th>Par</th>${cells((i) => `<td>${HOLES[i].par}</td>`)}<td>${HOLES.slice(0, n).reduce((a, h) => a + h.par, 0)}</td></tr>` +
    `<tr class="total"><th>You</th>${cells((i) => {
      const s = card[i];
      if (s == null) return `<td>–</td>`;
      const v = Math.min(s, MAX_STROKES);
      return `<td class="${v < HOLES[i].par ? "under" : v > HOLES[i].par ? "over" : ""}">${v}</td>`;
    })}<td>${total}</td></tr>`;
  show(ui.over, true);
  $<HTMLButtonElement>("btn-again").focus({ preventScroll: true });
}

// ---------------------------------------------------------------------------
// Update
// ---------------------------------------------------------------------------

function update(dt: number) {
  if (toastTimer > 0 && (toastTimer -= dt) <= 0) ui.toast.classList.remove("show");
  for (const s of splashes) s.t -= dt;
  splashes = splashes.filter((s) => s.t > 0);

  if (state === "paused" || state === "over") return;

  holeTime += dt;
  accumulator += dt * 1000;
  let n = 0;
  while (accumulator >= STEP_MS && n++ < 5) {
    physicsStep();
    accumulator -= STEP_MS;
  }
  if (n >= 5) accumulator = 0;
  afterStep(dt);

  if (state === "sinking") {
    sinkT -= dt;
    if (ball) Body.setPosition(ball, { x: ball.position.x + (hole.cup.x - ball.position.x) * 0.2, y: ball.position.y + (hole.cup.y - ball.position.y) * 0.2 });
    if (sinkT <= 0) holeDone();
  }
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

function draw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
  g.addColorStop(0, "#0f3b2a");
  g.addColorStop(1, "#1b5c3f");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  setWorldTransform();

  // Grass with mown stripes
  ctx.fillStyle = "#3fae6a";
  roundRect(0, 0, FIELD_W, FIELD_H, 24); ctx.fill();
  ctx.save();
  roundRect(0, 0, FIELD_W, FIELD_H, 24); ctx.clip();
  ctx.fillStyle = "rgba(255,255,255,.05)";
  for (let x = 0; x < FIELD_W; x += 80) ctx.fillRect(x, 0, 40, FIELD_H);

  const t = performance.now() / 1000;
  for (const r of hole.slopes ?? []) {
    ctx.fillStyle = "rgba(20,80,45,.25)";
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.strokeStyle = "rgba(255,255,255,.35)"; ctx.lineWidth = 3; ctx.lineCap = "round";
    const ang = Math.atan2(r.fy, r.fx);
    for (let x = r.x + 40; x < r.x + r.w; x += 80) for (let y = r.y + 40; y < r.y + r.h; y += 80) {
      const shift = ((t * 30) % 20) - 10;
      ctx.save(); ctx.translate(x + Math.cos(ang) * shift, y + Math.sin(ang) * shift); ctx.rotate(ang);
      ctx.beginPath(); ctx.moveTo(-10, -7); ctx.lineTo(2, 0); ctx.lineTo(-10, 7); ctx.stroke();
      ctx.restore();
    }
  }
  for (const r of hole.sand ?? []) {
    ctx.fillStyle = "#e8d39a";
    roundRect(r.x, r.y, r.w, r.h, 40); ctx.fill();
    ctx.fillStyle = "rgba(160,130,70,.25)";
    for (let i = 0; i < 30; i++) circle(r.x + ((i * 97) % r.w), r.y + ((i * 53) % r.h), 2);
  }
  for (const r of hole.water ?? []) {
    ctx.fillStyle = "#3aa0d8";
    roundRect(r.x, r.y, r.w, r.h, 16); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,.35)"; ctx.lineWidth = 2;
    for (let y = r.y + 20; y < r.y + r.h - 10; y += 28) {
      ctx.beginPath();
      for (let x = r.x + 10; x < r.x + r.w - 10; x += 8) ctx.lineTo(x, y + Math.sin(x / 14 + t * 2 + y) * 3);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Cup and flag
  ctx.fillStyle = "rgba(0,0,0,.15)";
  circle(hole.cup.x, hole.cup.y, CUP_R + 6);
  ctx.fillStyle = "#0d2b1c";
  circle(hole.cup.x, hole.cup.y, CUP_R);
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(hole.cup.x, hole.cup.y); ctx.lineTo(hole.cup.x, hole.cup.y - 60); ctx.stroke();
  ctx.fillStyle = "#ff5f6d";
  const wave = Math.sin(t * 4) * 3;
  ctx.beginPath(); ctx.moveTo(hole.cup.x, hole.cup.y - 60); ctx.lineTo(hole.cup.x + 30, hole.cup.y - 52 + wave); ctx.lineTo(hole.cup.x, hole.cup.y - 42); ctx.closePath(); ctx.fill();

  // Tee
  ctx.fillStyle = "rgba(255,255,255,.25)";
  roundRect(hole.tee.x - 22, hole.tee.y - 22, 44, 44, 8); ctx.fill();

  // Walls, bumpers, windmill, movers
  for (const b of statics) {
    if (b.label === "bumper") {
      const r = (b as MBody & { circleRadius: number }).circleRadius;
      ctx.fillStyle = "#ff5f6d"; circle(b.position.x, b.position.y, r);
      ctx.fillStyle = "#ffd6db"; circle(b.position.x, b.position.y, r * 0.55);
      ctx.fillStyle = "#ff5f6d"; circle(b.position.x, b.position.y, r * 0.3);
      continue;
    }
    if (b.position.x < 0 || b.position.x > FIELD_W || b.position.y < 0 || b.position.y > FIELD_H) continue; // outer walls drawn as a border
    poly(b, b === windmill ? "#f4f1ea" : "#9a6a3f", b === windmill ? "#c9c2b5" : "#6d4527");
  }
  if (hole.windmill) {
    ctx.fillStyle = "#b8463d";
    circle(hole.windmill.x, hole.windmill.y, 14);
  }
  // Border
  ctx.strokeStyle = "#6d4527"; ctx.lineWidth = 24;
  roundRect(0, 0, FIELD_W, FIELD_H, 24); ctx.stroke();
  ctx.strokeStyle = "#9a6a3f"; ctx.lineWidth = 14;
  roundRect(0, 0, FIELD_W, FIELD_H, 24); ctx.stroke();

  for (const s of splashes) {
    ctx.strokeStyle = `rgba(255,255,255,${s.t})`; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(s.x, s.y, (1 - s.t) * 40 + 6, 0, Math.PI * 2); ctx.stroke();
  }

  // Aim guide
  if (ball && state === "aiming" && aim.power > 0) {
    const len = 30 + aim.power * 220;
    const col = aim.power < 0.5 ? mix("#ffffff", "#ffd23f", aim.power * 2) : mix("#ffd23f", "#ff5f6d", (aim.power - 0.5) * 2);
    ctx.fillStyle = col;
    for (let d = 18; d < len; d += 14) circle(ball.position.x + Math.cos(aim.angle) * d, ball.position.y + Math.sin(aim.angle) * d, 3.5 * (1 - d / (len + 40)) + 1.5);
  } else if (ball && state === "aiming" && !dragging) {
    // Gentle pulse to show the ball is ready
    ctx.strokeStyle = `rgba(255,255,255,${0.4 + Math.sin(t * 5) * 0.25})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(ball.position.x, ball.position.y, BALL_R + 8 + Math.sin(t * 5) * 2, 0, Math.PI * 2); ctx.stroke();
  }

  // Ball
  if (ball) {
    const s = state === "sinking" ? Math.max(0.2, sinkT / 0.6) : 1;
    ctx.fillStyle = "rgba(0,0,0,.25)";
    circle(ball.position.x + 3, ball.position.y + 4, BALL_R * s);
    ctx.fillStyle = "#ffffff";
    circle(ball.position.x, ball.position.y, BALL_R * s);
    ctx.fillStyle = "rgba(0,0,0,.08)";
    circle(ball.position.x + 2, ball.position.y + 2, BALL_R * 0.6 * s);
  }
}

function poly(b: MBody, fill: string, stroke: string) {
  ctx.beginPath();
  b.vertices.forEach((v, i) => (i ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y)));
  ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
  ctx.strokeStyle = stroke; ctx.lineWidth = 3; ctx.stroke();
}

function circle(x: number, y: number, r: number) { ctx.beginPath(); ctx.arc(x, y, Math.max(0, r), 0, Math.PI * 2); ctx.fill(); }
function roundRect(x: number, y: number, w: number, h: number, r: number) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function mix(a: string, b: string, f: number) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = (s: number) => Math.round(((pa >> s) & 255) * (1 - f) + ((pb >> s) & 255) * f);
  return `#${((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1)}`;
}

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------

function renderHud() {
  ui.hole.textContent = `Hole ${holeIndex + 1}/${holesInRound()}`;
  ui.par.textContent = `Par ${hole.par}`;
  ui.strokes.textContent = `${strokes} ${strokes === 1 ? "stroke" : "strokes"}`;
  ui.mute.textContent = isMuted() ? "🔇" : "🔊";
}

function renderStart() {
  document.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((b) => {
    const on = b.dataset.mode === mode;
    b.classList.toggle("active", on); b.setAttribute("aria-checked", String(on));
  });
  const best = store.get(`best-${mode}`);
  ui.startBest.textContent = best !== null ? `Your best ${mode === "quick" ? "quick round" : "round"}: ${Number(best) === 0 ? "level par" : Number(best) > 0 ? `+${best}` : best}` : "";
}

function showToast(html: string, secs = 1.2) {
  ui.toast.innerHTML = html;
  ui.toast.classList.add("show");
  toastTimer = secs;
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

canvas.addEventListener("pointerdown", (e) => {
  if (state !== "aiming") return;
  dragging = true;
  keyAim = false;
  dragStart = screenToWorld(e.clientX, e.clientY);
  aim.power = 0;
  canvas.setPointerCapture?.(e.pointerId);
});
canvas.addEventListener("pointermove", (e) => {
  if (!dragging || state !== "aiming") return;
  const p = screenToWorld(e.clientX, e.clientY);
  const dx = dragStart.x - p.x, dy = dragStart.y - p.y;
  const d = Math.hypot(dx, dy);
  // Pull back like a catapult: the ball goes the opposite way to the drag
  if (d > 6) aim.angle = Math.atan2(dy, dx);
  aim.power = Math.min(1, d / MAX_PULL);
});
canvas.addEventListener("pointerup", () => {
  if (!dragging) return;
  dragging = false;
  if (aim.power >= 0.04) shoot(); else aim.power = 0;
});
canvas.addEventListener("pointercancel", () => { dragging = false; aim.power = 0; });

window.addEventListener("keydown", (e) => {
  if (state === "aiming") {
    if (e.key === "ArrowLeft") { aim.angle -= 0.05; keyAim = true; e.preventDefault(); }
    if (e.key === "ArrowRight") { aim.angle += 0.05; keyAim = true; e.preventDefault(); }
    if (e.key === "ArrowUp") { aim.power = Math.min(1, aim.power + 0.05); keyAim = true; e.preventDefault(); }
    if (e.key === "ArrowDown") { aim.power = Math.max(0, aim.power - 0.05); keyAim = true; e.preventDefault(); }
    if ((e.key === " " || e.key === "Enter") && keyAim && document.activeElement === document.body) { e.preventDefault(); shoot(); }
  }
  if (e.key === "p" || e.key === "P" || e.key === "Escape") {
    if (state === "paused") resume(); else pause();
  }
});

document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
window.addEventListener("blur", pause);
window.addEventListener("resize", layout);

Events.on(engine, "collisionStart", (ev) => {
  for (const pair of ev.pairs) {
    const other = pair.bodyA.label === "ball" ? pair.bodyB : pair.bodyB.label === "ball" ? pair.bodyA : null;
    if (!other || !ball) continue;
    if (other.label === "bumper") sfx.bumper(); else sfx.bounce(ball.speed);
  }
});

document.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((b) =>
  b.addEventListener("click", () => { mode = b.dataset.mode as Mode; store.set("mode", mode); renderStart(); }),
);
$("btn-start").addEventListener("click", startRound);
$("btn-pause").addEventListener("click", pause);
$("btn-resume").addEventListener("click", resume);
$("btn-restart").addEventListener("click", startRound);
$("btn-end").addEventListener("click", () => endRound("Round complete"));
$("btn-pause-menu").addEventListener("click", goMenu);
$("btn-again").addEventListener("click", startRound);
$("btn-menu").addEventListener("click", goMenu);
ui.next.addEventListener("click", nextHole);
ui.mute.addEventListener("click", () => { unlockAudio(); setMuted(!isMuted()); renderHud(); });

// ---------------------------------------------------------------------------
// Loop
// ---------------------------------------------------------------------------

function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}

layout();
goMenu();
requestAnimationFrame(frame);

// Handy for automated checks
(window as unknown as { __game: object }).__game = {
  get state() { return state; },
  get hole() { return holeIndex; },
  get strokes() { return strokes; },
  get ball() { return ball ? { x: ball.position.x, y: ball.position.y } : null; },
  shootAt(angle: number, power: number) { aim = { angle, power }; shoot(); },
  aimAtCup(power: number) { if (ball) { aim = { angle: Math.atan2(hole.cup.y - ball.position.y, hole.cup.x - ball.position.x), power }; shoot(); } },
  goto(i: number) { show(ui.between, false); show(ui.start, false); show(ui.hud, true); buildHole(i); },
};
