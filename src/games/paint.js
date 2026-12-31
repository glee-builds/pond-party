// Paint the pond. Both players see the same whole pond and swim after their finger, leaving a
// wide trail of their own color. When nearly all of the pond is painted, the bigger share wins.

import { EASY_FACTOR } from '../config.js';
import { clamp, moveToward, fitField, PLAYER_COLORS, PLAYER_LIGHT, POND } from './common.js';
import { drawAnimal } from '../animals.js';

export const id = 'paint';
export const snapEvery = 2;

// The pond, in game units (portrait).
const FIELD_W = 100;
const FIELD_H = 160;
// Paint is remembered on a grid of small squares.
const CELL = 5;
const COLS = FIELD_W / CELL; // 20
const ROWS = FIELD_H / CELL; // 32
const CELLS = COLS * ROWS;

const ANIMAL_R = 7;
const BRUSH_R = 11;
const SPEED = 70; // units per second
const END_SHARE = 0.92;
const END_COUNT = Math.ceil(CELLS * END_SHARE);
const MAX_DT = 0.1; // a long pause must not let an animal jump and leave gaps in its trail

// Where each cell's middle is. Worked out once so no loop has to redo it.
const CELL_X = Array.from({ length: CELLS }, (_, i) => (i % COLS + 0.5) * CELL);
const CELL_Y = Array.from({ length: CELLS }, (_, i) => (Math.floor(i / COLS) + 0.5) * CELL);

// Keep a whole animal inside the pond.
const inPondX = (x) => clamp(x, ANIMAL_R, FIELD_W - ANIMAL_R);
const inPondY = (y) => clamp(y, ANIMAL_R, FIELD_H - ANIMAL_R);

export function create(opts) {
  const player = (i, y) => ({
    animal: opts.players[i].animal,
    easy: !!opts.players[i].easy,
    x: FIELD_W / 2,
    y,
  });
  return {
    // Player 0 starts at the bottom, player 1 at the top.
    players: [player(0, FIELD_H - 20), player(1, 20)],
    grid: new Array(CELLS).fill(0), // 0 = water, 1 = player 0, 2 = player 1
    tick: 0,
    over: false,
    winner: -1,
    brain: [null, null], // what the computer player is aiming for
  };
}

// ---------- rules ----------

function paintAround(grid, p, color) {
  // Only look at the block of cells the brush could touch.
  const c0 = Math.max(0, Math.floor((p.x - BRUSH_R) / CELL));
  const c1 = Math.min(COLS - 1, Math.floor((p.x + BRUSH_R) / CELL));
  const r0 = Math.max(0, Math.floor((p.y - BRUSH_R) / CELL));
  const r1 = Math.min(ROWS - 1, Math.floor((p.y + BRUSH_R) / CELL));
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const i = r * COLS + c;
      const dx = CELL_X[i] - p.x, dy = CELL_Y[i] - p.y;
      if (dx * dx + dy * dy <= BRUSH_R * BRUSH_R) grid[i] = color;
    }
  }
}

export function step(state, inputs, dt) {
  if (state.over || !Number.isFinite(dt) || dt <= 0) return;
  const t = Math.min(dt, MAX_DT);
  state.tick++;
  // Take turns going first, so neither player always ends up on top where trails cross.
  for (let n = 0; n < 2; n++) {
    const i = (state.tick + n) % 2;
    const input = inputs && inputs[i];
    if (!input || !Number.isFinite(input.x) || !Number.isFinite(input.y)) continue;
    const p = state.players[i];
    const speed = SPEED * (p.easy ? EASY_FACTOR : 1);
    // Only a swimming animal paints, so two resting animals do not flicker over each other.
    if (moveToward(p, inPondX(input.x), inPondY(input.y), speed, t) > 0) {
      paintAround(state.grid, p, i + 1);
    }
  }
  const one = count(state.grid, 1), two = count(state.grid, 2);
  if (one + two >= END_COUNT) {
    state.over = true;
    state.winner = one === two ? -1 : one > two ? 0 : 1;
  }
}

function count(grid, color) {
  let n = 0;
  for (let i = 0; i < CELLS; i++) if (grid[i] === color) n++;
  return n;
}

// ---------- network ----------

const round1 = (v) => Math.round(v * 10) / 10;

export function snapshot(state) {
  return {
    p: state.players.map((p) => [round1(p.x), round1(p.y)]),
    g: state.grid.join(''),
    over: state.over,
    winner: state.winner,
  };
}

const isPoint = (a) => Array.isArray(a) && a.length === 2 && Number.isFinite(a[0]) && Number.isFinite(a[1]);

export function applySnapshot(state, snap) {
  // Check everything first: a damaged message is ignored as a whole, never half applied.
  if (!snap || typeof snap !== 'object') return;
  const { p, g, over, winner } = snap;
  if (!Array.isArray(p) || p.length !== 2 || !isPoint(p[0]) || !isPoint(p[1])) return;
  if (typeof g !== 'string' || g.length !== CELLS || !/^[012]+$/.test(g)) return;
  if (typeof over !== 'boolean' || (winner !== -1 && winner !== 0 && winner !== 1)) return;

  for (let i = 0; i < 2; i++) {
    state.players[i].x = inPondX(p[i][0]);
    state.players[i].y = inPondY(p[i][1]);
  }
  for (let i = 0; i < CELLS; i++) state.grid[i] = g.charCodeAt(i) - 48; // 48 is '0'
  state.over = over;
  state.winner = winner;
}

// ---------- screen layout and input ----------

// Where the pond and the share bar go. draw() and toInput() both use this, so they always agree.
function layout(w, h) {
  const barH = clamp(h * 0.07, 36, 64);
  const fit = fitField(w, h - barH, FIELD_W, FIELD_H, 4);
  return { barH, scale: fit.scale, ox: fit.ox, oy: fit.oy + barH };
}

export function toInput(px, py, w, h, me) {
  const { scale, ox, oy } = layout(w, h);
  const x = (px - ox) / scale, y = (py - oy) / scale;
  return {
    x: Number.isFinite(x) ? clamp(x, 0, FIELD_W) : FIELD_W / 2,
    y: Number.isFinite(y) ? clamp(y, 0, FIELD_H) : FIELD_H / 2,
    down: true,
  };
}

// ---------- computer player ----------

const BOT_KEEP = 1.3; // seconds before it picks a new spot
const BOT_DAWDLE = 0.35; // seconds it rests after picking, so it is beatable

// A repeatable "random" value from 0 to 1 for this cell at this moment.
function noise(i, n) {
  const v = Math.sin(i * 12.9898 + n * 78.233) * 43758.5453;
  return v - Math.floor(v);
}

function pickCell(state, me, time) {
  const p = state.players[me];
  const second = Math.floor(time);
  let best = 0, bestScore = Infinity;
  for (let i = 0; i < CELLS; i++) {
    if (state.grid[i] === me + 1) continue;
    const d = Math.hypot(CELL_X[i] - p.x, CELL_Y[i] - p.y);
    // Near is good, with some wandering. Spots right underneath are skipped: swimming
    // there would hardly move it.
    const score = d + noise(i, second + me * 100) * 30 + (d < BRUSH_R ? 1000 : 0);
    if (score < bestScore) { best = i; bestScore = score; }
  }
  return best;
}

export function bot(state, me, time) {
  const p = state.players[me];
  let aim = state.brain[me];
  const stale = !aim || time < aim.since || time - aim.since >= BOT_KEEP || state.grid[aim.cell] === me + 1;
  if (stale) aim = state.brain[me] = { cell: pickCell(state, me, time), since: time };
  if (time - aim.since < BOT_DAWDLE) return { x: p.x, y: p.y, down: true };
  return { x: CELL_X[aim.cell], y: CELL_Y[aim.cell], down: true };
}

// ---------- drawing ----------

const TAU = Math.PI * 2;

// Adds a circle to the current path as its own shape.
function dot(ctx, x, y, r) {
  ctx.moveTo(x + r, y);
  ctx.arc(x, y, r, 0, TAU);
}

// All the paint of one player, as one path each for color and pattern (much faster than
// filling cell by cell). Works in field units.
function drawPaint(ctx, grid, who, time) {
  const color = who + 1;
  ctx.fillStyle = PLAYER_COLORS[who];
  ctx.beginPath();
  for (let i = 0; i < CELLS; i++) {
    // Circles a bit bigger than a cell overlap into soft blobs; they breathe like water.
    if (grid[i] === color) dot(ctx, CELL_X[i], CELL_Y[i], CELL * 0.74 + Math.sin(time * 2 + i) * 0.12);
  }
  ctx.fill();

  ctx.fillStyle = PLAYER_LIGHT[who];
  ctx.strokeStyle = PLAYER_LIGHT[who];
  ctx.lineWidth = 0.9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < CELLS; i++) {
    if (grid[i] !== color) continue;
    const x = CELL_X[i], y = CELL_Y[i];
    if (who === 0) dot(ctx, x, y, 1); // spots
    else { ctx.moveTo(x - 1.5, y + 1.5); ctx.lineTo(x + 1.5, y - 1.5); } // stripes
  }
  if (who === 0) ctx.fill(); else ctx.stroke();
}

// Little twinkles on water that still needs paint.
function drawSparkles(ctx, grid, time) {
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  for (let i = 0; i < CELLS; i++) {
    if (grid[i] !== 0) continue;
    const glow = Math.sin(time * 1.5 + i * 2.4);
    if (glow < 0.97) continue; // only a few at a time, so the pond stays calm
    const x = CELL_X[i], y = CELL_Y[i], r = (glow - 0.97) * 45;
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r * 0.3, y);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r * 0.3, y);
    ctx.closePath();
    ctx.moveTo(x - r, y);
    ctx.lineTo(x, y - r * 0.3);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x, y + r * 0.3);
    ctx.closePath();
  }
  ctx.fill();
}

// The bar at the top: orange grows from the left, purple from the right, water is what's left.
function drawShareBar(ctx, w, barH, state, time) {
  const head = barH * 0.4;
  // Leave room at the sides for the corner buttons.
  const width = Math.min(w - 112, 520);
  const left = (w - width) / 2;
  const x = left + head * 2;
  const len = width - head * 4;
  const y = barH * 0.25, h = barH * 0.5;
  const len0 = len * count(state.grid, 1) / CELLS;
  const len1 = len * count(state.grid, 2) / CELLS;

  ctx.fillStyle = POND.light;
  ctx.fillRect(x, y, len, h);
  ctx.fillStyle = PLAYER_COLORS[0];
  ctx.fillRect(x, y, len0, h);
  ctx.fillStyle = PLAYER_COLORS[1];
  ctx.fillRect(x + len - len1, y, len1, h);

  const gap = h * 0.55;
  ctx.fillStyle = PLAYER_LIGHT[0];
  ctx.beginPath();
  for (let d = gap / 2; d + h * 0.16 <= len0; d += gap) dot(ctx, x + d, y + h / 2, h * 0.16);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.rect(x + len - len1, y, len1, h);
  ctx.clip();
  ctx.strokeStyle = PLAYER_LIGHT[1];
  ctx.lineWidth = h * 0.18;
  ctx.beginPath();
  for (let d = x + len - len1 - h; d < x + len + h; d += gap) {
    ctx.moveTo(d, y + h);
    ctx.lineTo(d + h, y);
  }
  ctx.stroke();
  ctx.restore();

  for (let i = 0; i < 2; i++) {
    const cx = i === 0 ? left + head : left + width - head;
    drawAnimal(ctx, state.players[i].animal, cx, barH / 2, head, { player: i, bob: time, flip: i === 1 });
  }
}

// Positions on screen ease toward the latest known ones, so the guest (who hears from the
// host only now and then) still sees smooth swimming.
function updateView(state, time) {
  if (!state.view || time < state.view.time) {
    state.view = { time, at: state.players.map((p) => ({ x: p.x, y: p.y, flip: false })) };
  }
  const view = state.view;
  const ease = 1 - Math.exp(-15 * Math.min(time - view.time, MAX_DT));
  view.time = time;
  for (let i = 0; i < 2; i++) {
    const p = state.players[i], at = view.at[i];
    // Turn to face the way it is going, ignoring tiny wiggles.
    if (Math.abs(p.x - at.x) > 1) at.flip = p.x < at.x;
    at.x += (p.x - at.x) * ease;
    at.y += (p.y - at.y) * ease;
  }
  return view;
}

export function draw(ctx, w, h, state, me, time, localInput) {
  const { barH, scale, ox, oy } = layout(w, h);
  const view = updateView(state, time);

  ctx.fillStyle = POND.water;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);
  ctx.fillStyle = POND.deep;
  ctx.fillRect(0, 0, FIELD_W, FIELD_H);
  // Paint stays inside the pond's edge.
  ctx.beginPath();
  ctx.rect(0, 0, FIELD_W, FIELD_H);
  ctx.clip();
  drawPaint(ctx, state.grid, 0, time);
  drawPaint(ctx, state.grid, 1, time);
  drawSparkles(ctx, state.grid, time);
  ctx.restore();

  // Animals are drawn in pixels. The one belonging to this device goes on top.
  for (let n = 0; n < 2; n++) {
    const i = n === 0 ? 1 - me : me;
    const at = view.at[i];
    // At the end both animals hop.
    const hop = state.over ? Math.abs(Math.sin(time * 6 + i * 1.5)) * 4 : 0;
    drawAnimal(ctx, state.players[i].animal, ox + at.x * scale, oy + (at.y - hop) * scale, ANIMAL_R * scale, {
      player: i,
      bob: time,
      flip: at.flip,
      crown: state.over && state.winner === i,
    });
  }

  drawShareBar(ctx, w, barH, state, time);
}

// One wavy brush stroke across the card, with its player's pattern on it.
function cardStroke(ctx, size, who, top) {
  const x0 = 0.18, x1 = 0.82;
  const yAt = (t) => (top + Math.sin(t * TAU) * 0.07) * size;
  const xAt = (t) => (x0 + (x1 - x0) * t) * size;

  ctx.lineCap = 'round';
  ctx.strokeStyle = PLAYER_COLORS[who];
  ctx.lineWidth = size * 0.22;
  ctx.beginPath();
  ctx.moveTo(xAt(0), yAt(0));
  for (let k = 1; k <= 20; k++) ctx.lineTo(xAt(k / 20), yAt(k / 20));
  ctx.stroke();

  ctx.fillStyle = PLAYER_LIGHT[who];
  ctx.strokeStyle = PLAYER_LIGHT[who];
  ctx.lineWidth = size * 0.035;
  const d = size * 0.045;
  for (let k = 0; k <= 4; k++) {
    const x = xAt(k / 4), y = yAt(k / 4);
    ctx.beginPath();
    if (who === 0) { dot(ctx, x, y, d * 0.8); ctx.fill(); }
    else { ctx.moveTo(x - d, y + d); ctx.lineTo(x + d, y - d); ctx.stroke(); }
  }
}

export function drawCard(ctx, size) {
  ctx.save();
  ctx.fillStyle = POND.water;
  ctx.fillRect(0, 0, size, size);
  cardStroke(ctx, size, 0, 0.33);
  cardStroke(ctx, size, 1, 0.69);
  // A few splash drops.
  const drops = [[0.86, 0.14, 0, 0.045], [0.75, 0.09, 0, 0.025], [0.13, 0.87, 1, 0.045], [0.25, 0.92, 1, 0.025]];
  for (const [x, y, who, r] of drops) {
    ctx.fillStyle = PLAYER_COLORS[who];
    ctx.beginPath();
    dot(ctx, x * size, y * size, r * size);
    ctx.fill();
  }
  ctx.restore();
}
