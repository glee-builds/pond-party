// Lily pad hockey: air hockey across two screens laid head to head.
//
// The table is 100 units wide and 300 long. Player 0 owns y 150..300 (goal at y = 300) and
// player 1 owns y 0..150 (goal at y = 0). Each device shows only its own half, with its own
// goal at the bottom and the center line at the top, so player 1's view is turned 180 degrees.
// Everything in the rules uses table coordinates; only toInput() and draw() care about turning.

import { clamp, dist, makeRandom, moveToward, fitField, PLAYER_COLORS, PLAYER_LIGHT, POND } from './common.js';
import { EASY_FACTOR } from '../config.js';
import { drawAnimal } from '../animals.js';

export const id = 'hockey';
export const snapEvery = 1;

const W = 100;             // table width
const L = 300;             // table length
const MID = L / 2;         // the center line
const PUCK_R = 7;
const PADDLE_R = 11;
const PADDLE_SPEED = 260;  // units per second
const PUCK_SPEED = 170;
const GOAL_HALF = 22;      // the goal mouth is the middle 44 units of each end
const FRICTION = 0.25;     // share of speed lost each second, roughly
const WALL_BOUNCE = 0.9;
const WIN_SCORE = 5;
const PAUSE_TIME = 1.2;    // celebration after a goal
const STILL_SPEED = 6;     // slower than this counts as "nearly still"
const STILL_TIME = 3;
const NUDGE_SPEED = 25;
const NUDGE_ZONE = 30;     // only a puck this close to the center line gets nudged
const BOT_SPEED = 65;      // much slower than a finger, so the computer is beatable

const num = (v, fallback) => (Number.isFinite(v) ? v : fallback);
const paddleRadius = (player) => (player.easy ? PADDLE_R * EASY_FACTOR : PADDLE_R);
const paddleSpeed = (player) => (player.easy ? PADDLE_SPEED * EASY_FACTOR : PADDLE_SPEED);
// +1 means "toward my own goal" is up the y axis (player 0), -1 is down (player 1).
const goalward = (i) => (i === 0 ? 1 : -1);

// Keeps a paddle center inside its own half.
function clampToHalf(i, x, y, r) {
  return {
    x: clamp(x, r, W - r),
    y: i === 0 ? clamp(y, MID + r, L - r) : clamp(y, r, MID - r),
  };
}

// ---------------------------------------------------------------- rules

export function create(opts) {
  const given = (opts && opts.players) || [];
  const players = [0, 1].map((i) => ({
    animal: (given[i] && given[i].animal) || (i === 0 ? 'frog' : 'duck'),
    easy: !!(given[i] && given[i].easy),
  }));
  const random = makeRandom(num(opts && opts.seed, 1));
  const firstSide = random() < 0.5 ? 0 : 1;
  return {
    players,
    puck: { x: W / 2, y: MID, vx: 0, vy: 0 },
    paddles: [
      { x: W / 2, y: L - 30, vx: 0, vy: 0 },
      { x: W / 2, y: 30, vx: 0, vy: 0 },
    ],
    scores: [0, 0],
    pause: 0,
    scoredOn: -1,      // who was scored on last
    firstSide,         // where the very first nudge goes
    still: 0,          // how long the puck has been nearly still
    over: false,
    winner: -1,
    view: null,        // draw() keeps its smoothed puck position here
  };
}

export function step(state, inputs, dt) {
  if (state.over || !Number.isFinite(dt) || dt <= 0) return;
  dt = Math.min(dt, 0.1);

  // Where each finger wants its paddle. No usable input means "stay put".
  const targets = [0, 1].map((i) => {
    const input = inputs && inputs[i];
    const p = state.paddles[i];
    if (!input || !Number.isFinite(input.x) || !Number.isFinite(input.y)) return { x: p.x, y: p.y };
    return clampToHalf(i, input.x, input.y, paddleRadius(state.players[i]));
  });

  // Small sub-steps: in each one nothing moves farther than about 3 units, so a fast
  // paddle and a fast puck cannot jump past each other.
  const count = Math.max(1, Math.ceil((dt * (PADDLE_SPEED + PUCK_SPEED)) / 3));
  const h = dt / count;

  if (state.pause > 0) {
    for (let n = 0; n < count; n++) movePaddles(state, targets, h);
    state.pause = Math.max(0, state.pause - dt);
    if (state.pause < 1e-9) { state.pause = 0; servePuck(state); }
    return;
  }

  for (let n = 0; n < count; n++) {
    movePaddles(state, targets, h);
    const puck = state.puck;
    puck.x += puck.vx * h;
    puck.y += puck.vy * h;
    for (let i = 0; i < 2; i++) hitPaddle(state, i);
    limitSpeed(puck);
    const scoredOn = walls(puck);
    if (scoredOn >= 0) { goal(state, scoredOn); return; }
    // If a wall pinned the puck against a paddle, the paddle gives way, not the puck.
    for (let i = 0; i < 2; i++) backOff(state, i);
  }

  const slow = Math.exp(-FRICTION * dt);
  state.puck.vx *= slow;
  state.puck.vy *= slow;
  nudgeIfStuck(state, dt);
}

function movePaddles(state, targets, h) {
  for (let i = 0; i < 2; i++) {
    const p = state.paddles[i];
    const fromX = p.x, fromY = p.y;
    moveToward(p, targets[i].x, targets[i].y, paddleSpeed(state.players[i]), h);
    p.vx = (p.x - fromX) / h;
    p.vy = (p.y - fromY) / h;
  }
}

function hitPaddle(state, i) {
  const puck = state.puck, p = state.paddles[i];
  const reach = PUCK_R + paddleRadius(state.players[i]);
  const d = dist(p.x, p.y, puck.x, puck.y);
  if (d >= reach) return;
  // The line from paddle center to puck center. If they sit exactly on top, push away from my goal.
  const nx = d > 0 ? (puck.x - p.x) / d : 0;
  const ny = d > 0 ? (puck.y - p.y) / d : -goalward(i);
  puck.x = p.x + nx * reach;
  puck.y = p.y + ny * reach;
  // How fast the two are closing along that line (negative means closing).
  const closing = (puck.vx - p.vx * 0.8) * nx + (puck.vy - p.vy * 0.8) * ny;
  if (closing < 0) {
    puck.vx -= 1.8 * closing * nx;
    puck.vy -= 1.8 * closing * ny;
  }
}

function backOff(state, i) {
  const puck = state.puck, p = state.paddles[i];
  const r = paddleRadius(state.players[i]);
  const reach = PUCK_R + r;
  const d = dist(p.x, p.y, puck.x, puck.y);
  if (d >= reach || d === 0) return;
  const spot = clampToHalf(i, puck.x + ((p.x - puck.x) / d) * reach, puck.y + ((p.y - puck.y) / d) * reach, r);
  p.x = spot.x;
  p.y = spot.y;
}

function limitSpeed(puck) {
  const speed = Math.hypot(puck.vx, puck.vy);
  if (speed > PUCK_SPEED) {
    puck.vx *= PUCK_SPEED / speed;
    puck.vy *= PUCK_SPEED / speed;
  }
}

// Bounces off the walls. Returns the player who was scored on, or -1.
function walls(puck) {
  if (puck.x < PUCK_R) { puck.x = PUCK_R; puck.vx = Math.abs(puck.vx) * WALL_BOUNCE; }
  if (puck.x > W - PUCK_R) { puck.x = W - PUCK_R; puck.vx = -Math.abs(puck.vx) * WALL_BOUNCE; }
  const inMouth = Math.abs(puck.x - W / 2) <= GOAL_HALF;
  if (puck.y < PUCK_R) {
    puck.y = PUCK_R;
    if (inMouth) return 1;
    puck.vy = Math.abs(puck.vy) * WALL_BOUNCE;
  }
  if (puck.y > L - PUCK_R) {
    puck.y = L - PUCK_R;
    if (inMouth) return 0;
    puck.vy = -Math.abs(puck.vy) * WALL_BOUNCE;
  }
  return -1;
}

function goal(state, scoredOn) {
  const scorer = 1 - scoredOn;
  state.scores[scorer] += 1;
  state.scoredOn = scoredOn;
  state.puck.vx = 0;
  state.puck.vy = 0;
  state.still = 0;
  if (state.scores[scorer] >= WIN_SCORE) {
    state.over = true;
    state.winner = scorer;
  } else {
    state.pause = PAUSE_TIME;
  }
}

// Puts the puck at rest in front of the player who was scored on, in a spot their paddle is not on.
function servePuck(state) {
  const i = state.scoredOn === 1 ? 1 : 0;
  const y = i === 0 ? MID + 70 : MID - 70;
  const p = state.paddles[i];
  const reach = PUCK_R + paddleRadius(state.players[i]);
  const x = [50, 25, 75].find((spot) => dist(p.x, p.y, spot, y) > reach + 1) || 50;
  state.puck = { x, y, vx: 0, vy: 0 };
  state.still = 0;
}

// A puck resting by the center line gets a gentle push so play keeps going. A puck that has just
// been served sits well inside one half, so it waits there for that player.
function nudgeIfStuck(state, dt) {
  const puck = state.puck;
  const still = Math.hypot(puck.vx, puck.vy) < STILL_SPEED && Math.abs(puck.y - MID) <= NUDGE_ZONE;
  state.still = still ? state.still + dt : 0;
  if (state.still < STILL_TIME) return;
  const side = state.scoredOn >= 0 ? state.scoredOn : state.firstSide;
  puck.vx = puck.x < W / 2 ? 6 : -6;
  puck.vy = goalward(side) * NUDGE_SPEED;
  state.still = 0;
}

// ---------------------------------------------------------------- network

const round = (v) => Math.round(v * 100) / 100;

export function snapshot(state) {
  const { puck, paddles } = state;
  return {
    puck: [puck.x, puck.y, puck.vx, puck.vy].map(round),
    paddles: paddles.map((p) => [round(p.x), round(p.y)]),
    scores: state.scores.slice(),
    pause: round(state.pause),
    scoredOn: state.scoredOn,
    over: state.over,
    winner: state.winner,
  };
}

export function applySnapshot(state, snap) {
  if (!snap || typeof snap !== 'object') return;
  const numbers = (a, n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite);
  if (numbers(snap.puck, 4)) {
    const [x, y, vx, vy] = snap.puck;
    state.puck = {
      x: clamp(x, 0, W), y: clamp(y, 0, L),
      vx: clamp(vx, -PUCK_SPEED, PUCK_SPEED), vy: clamp(vy, -PUCK_SPEED, PUCK_SPEED),
    };
  }
  if (Array.isArray(snap.paddles)) {
    for (let i = 0; i < 2; i++) {
      const p = snap.paddles[i];
      if (numbers(p, 2)) state.paddles[i] = { x: clamp(p[0], 0, W), y: clamp(p[1], 0, L), vx: 0, vy: 0 };
    }
  }
  if (numbers(snap.scores, 2)) state.scores = snap.scores.map((s) => clamp(Math.floor(s), 0, WIN_SCORE));
  if (Number.isFinite(snap.pause)) state.pause = clamp(snap.pause, 0, PAUSE_TIME);
  if ([-1, 0, 1].includes(snap.scoredOn)) state.scoredOn = snap.scoredOn;
  if (typeof snap.over === 'boolean') state.over = snap.over;
  if ([-1, 0, 1].includes(snap.winner)) state.winner = snap.winner;
}

// ---------------------------------------------------------------- input and computer player

export function toInput(px, py, w, h, me) {
  const { scale, ox, oy } = fitField(num(w, W), num(h, MID), W, MID);
  const s = scale > 0 ? scale : 1;
  // Position on my screen's half: u across, v down from the center line.
  const u = clamp(num((px - ox) / s, W / 2), 0, W);
  const v = clamp(num((py - oy) / s, MID / 2), 0, MID);
  return me === 1 ? { x: W - u, y: MID - v, down: true } : { x: u, y: MID + v, down: true };
}

// A gentle goalie. It only ever asks for a spot a little way from where it is, which keeps it slow.
export function bot(state, me, time) {
  const i = me === 1 ? 1 : 0;
  const back = goalward(i);
  const p = state.paddles[i], puck = state.puck;
  const home = i === 0 ? L - 30 : 30;
  const mine = state.pause === 0 && (puck.y - MID) * back > -PUCK_R;
  // A slow sway so its aim is never perfect.
  const sway = Math.sin(num(time, 0) * 1.7 + i) * 7;
  let tx = W / 2 + (puck.x - W / 2) * 0.4 + sway;
  let ty = home;
  if (mine) {
    if ((puck.y - p.y) * back > 4) {
      // The puck got behind me: go around it instead of knocking it into my own goal.
      tx = puck.x + (puck.x < W / 2 ? 24 : -24);
      ty = puck.y + back * 16;
    } else {
      tx = puck.x + sway * 0.6;
      ty = puck.y - back * 6;
    }
  }
  const want = clampToHalf(i, tx, ty, paddleRadius(state.players[i]));
  const next = { x: p.x, y: p.y };
  moveToward(next, want.x, want.y, BOT_SPEED, 1 / 30);
  return { x: next.x, y: next.y, down: true };
}

// ---------------------------------------------------------------- drawing

const TAU = Math.PI * 2;

function circle(ctx, x, y, r, fill) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
}

// A lily pad: a round leaf with a slice cut out and a few veins.
function drawPad(ctx, x, y, r, turn) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.arc(x, y, r, turn + 0.3, turn + TAU - 0.3);
  ctx.closePath();
  ctx.fillStyle = POND.pad;
  ctx.fill();
  ctx.lineWidth = Math.max(1, r * 0.14);
  ctx.strokeStyle = POND.padDark;
  ctx.stroke();
  ctx.beginPath();
  for (let k = 1; k <= 4; k++) {
    const a = turn + (k * TAU) / 5;
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * r * 0.7, y + Math.sin(a) * r * 0.7);
  }
  ctx.stroke();
}

// The float ring: spots for player 0, stripes for player 1.
function drawRing(ctx, x, y, r, i) {
  circle(ctx, x, y, r, PLAYER_COLORS[i]);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = r * 0.14;
  for (let k = 0; k < 8; k++) {
    const a = (k * TAU) / 8;
    const c = Math.cos(a), s = Math.sin(a);
    if (i === 0) {
      circle(ctx, x + c * r * 0.83, y + s * r * 0.83, r * 0.1, '#ffffff');
    } else {
      ctx.beginPath();
      ctx.moveTo(x + c * r * 0.7, y + s * r * 0.7);
      ctx.lineTo(x + c * r * 0.97, y + s * r * 0.97);
      ctx.stroke();
    }
  }
  circle(ctx, x, y, r * 0.68, PLAYER_LIGHT[i]);
}

function drawPaddle(ctx, state, i, x, y, r, time) {
  drawRing(ctx, x, y, r, i);
  drawAnimal(ctx, state.players[i].animal, x, y, r * 0.66, { player: i, bob: time });
}

// Five dots: filled ones are goals. A filled dot carries its player's spot or stripe.
function drawScore(ctx, i, score, x, y, r) {
  for (let k = 0; k < WIN_SCORE; k++) {
    const cx = x + k * r * 2.5;
    circle(ctx, cx, y, r, k < score ? PLAYER_COLORS[i] : POND.deep);
    ctx.lineWidth = r * 0.3;
    ctx.strokeStyle = PLAYER_LIGHT[i];
    ctx.stroke();
    if (k >= score) continue;
    if (i === 0) {
      circle(ctx, cx, y, r * 0.35, '#ffffff');
    } else {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.65, y + r * 0.65);
      ctx.lineTo(cx + r * 0.65, y - r * 0.65);
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }
  }
}

// Where to draw the puck: it keeps gliding between snapshots and eases onto the true spot.
function smoothPuck(state, time) {
  const puck = state.puck;
  let view = state.view;
  const dt = view ? clamp(num(time - view.t, 0), 0, 0.1) : 0;
  // Snap after a jump (a serve), so the pad does not streak across the screen.
  if (!view || state.pause > 0 || state.over || dist(view.x, view.y, puck.x, puck.y) > 25) {
    view = { x: puck.x, y: puck.y };
  } else {
    const ease = 1 - Math.exp(-20 * dt);
    view.x += puck.vx * dt;
    view.y += puck.vy * dt;
    view.x = clamp(view.x + (puck.x - view.x) * ease, PUCK_R, W - PUCK_R);
    view.y = clamp(view.y + (puck.y - view.y) * ease, PUCK_R, L - PUCK_R);
  }
  view.t = time;
  state.view = view;
  return view;
}

export function draw(ctx, w, h, state, me, time, localInput) {
  const mine = me === 1 ? 1 : 0;
  const other = 1 - mine;
  const { scale: s, ox, oy } = fitField(w, h, W, MID);
  // Table position to pixels on this screen (turned around for player 1).
  const sx = (x) => ox + (mine ? W - x : x) * s;
  const sy = (y) => oy + (mine ? MID - y : y - MID) * s;

  // Water and my half of the table.
  ctx.fillStyle = POND.deep;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = POND.water;
  ctx.fillRect(ox, oy, W * s, MID * s);

  // Side and end walls, leaving the goal mouth open.
  const left = ox, right = ox + W * s, top = oy, bottom = oy + MID * s;
  const mouthL = ox + (W / 2 - GOAL_HALF) * s, mouthR = ox + (W / 2 + GOAL_HALF) * s;
  ctx.fillStyle = PLAYER_LIGHT[mine];
  ctx.fillRect(mouthL, bottom - 4 * s, mouthR - mouthL, 4 * s);
  ctx.strokeStyle = POND.light;
  ctx.lineWidth = 2 * s;
  ctx.beginPath();
  ctx.moveTo(left, top);
  ctx.lineTo(left, bottom);
  ctx.lineTo(mouthL, bottom);
  ctx.moveTo(mouthR, bottom);
  ctx.lineTo(right, bottom);
  ctx.lineTo(right, top);
  ctx.stroke();
  circle(ctx, mouthL, bottom, 2 * s, PLAYER_COLORS[mine]);
  circle(ctx, mouthR, bottom, 2 * s, PLAYER_COLORS[mine]);

  // "Over there": the other animal peeking over the top edge, and ripples shaped like arrows.
  drawAnimal(ctx, state.players[other].animal, ox + 50 * s, top + 2 * s, 7 * s, { player: other, bob: time });
  ctx.strokeStyle = POND.light;
  ctx.lineWidth = 1.5 * s;
  ctx.beginPath();
  for (let k = 0; k < 3; k++) {
    const y = top + (26 - k * 6 - (time * 4) % 6) * s;
    ctx.moveTo(ox + 43 * s, y);
    ctx.lineTo(ox + 50 * s, y - 4 * s);
    ctx.lineTo(ox + 57 * s, y);
  }
  ctx.stroke();

  drawScore(ctx, mine, state.scores[mine], ox + 5 * s, top + 6 * s, 2.8 * s);
  drawScore(ctx, other, state.scores[other], ox + 67 * s, top + 6 * s, 2.8 * s);

  // The lily pad, or a marker at the top edge showing where it is on the other half.
  const view = smoothPuck(state, time);
  const px = sx(view.x), py = sy(view.y);
  if (py > top - PUCK_R * s) {
    drawPad(ctx, px, py, PUCK_R * s, view.x * 0.04);
  } else {
    // The closer it is, the bigger the marker.
    const near = 1 - clamp((top - py) / (MID * s), 0, 1);
    drawPad(ctx, px, top + 13 * s, (2.5 + 2 * near) * s, Math.PI / 2 - 0.3);
  }

  // My paddle follows my finger at once; without a finger it comes from the state.
  const r = paddleRadius(state.players[mine]);
  let at = state.paddles[mine];
  if (localInput && Number.isFinite(localInput.x) && Number.isFinite(localInput.y)) {
    at = clampToHalf(mine, localInput.x, localInput.y, r);
  }
  drawPaddle(ctx, state, mine, sx(at.x), sy(at.y), r * s, time);

  if (state.pause > 0) drawParty(ctx, state, ox, oy, s, time);
}

// After a goal: ripples and the scorer's animal. (main.js draws the end-of-round dance.)
function drawParty(ctx, state, ox, oy, s, time) {
  const scorer = 1 - state.scoredOn;
  if (scorer !== 0 && scorer !== 1) return;
  const cx = ox + 50 * s, cy = oy + 75 * s;
  ctx.strokeStyle = PLAYER_COLORS[scorer];
  ctx.lineWidth = 2.5 * s;
  for (let k = 0; k < 3; k++) {
    ctx.beginPath();
    ctx.arc(cx, cy, (8 + ((time * 40 + k * 16) % 48)) * s, 0, TAU);
    ctx.stroke();
  }
  drawPaddle(ctx, state, scorer, cx, cy, 14 * s, time);
}

export function drawCard(ctx, size) {
  const u = size / 100;
  ctx.fillStyle = POND.water;
  ctx.fillRect(0, 0, size, size);
  // Center line and the two goals.
  ctx.strokeStyle = POND.light;
  ctx.lineWidth = 2 * u;
  ctx.beginPath();
  ctx.moveTo(8 * u, 50 * u);
  ctx.lineTo(92 * u, 50 * u);
  ctx.stroke();
  for (const i of [0, 1]) {
    ctx.fillStyle = PLAYER_COLORS[i];
    ctx.fillRect(28 * u, (i === 0 ? 94 : 0) * u, 44 * u, 6 * u);
  }
  drawRing(ctx, 38 * u, 76 * u, 14 * u, 0);
  drawRing(ctx, 62 * u, 24 * u, 14 * u, 1);
  drawPad(ctx, 58 * u, 54 * u, 12 * u, -0.6);
}
