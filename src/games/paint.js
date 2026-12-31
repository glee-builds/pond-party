// Paint the pond. Both players see the same whole pond and swim after their finger, leaving a
// wide trail of their own color. When the time bar runs out (or no water is left), a count-up
// shows who painted more squares.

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
const ROUND_SECONDS = 40;
const HURRY_SECONDS = 5; // the time bar changes shape for this long at the end

// The count-up takes the same total time whatever the scores are. Both bars climb together to
// the smaller score, then the bigger one goes on alone. Giving that last part a fixed time
// means a one-square difference is just as exciting as a big one.
const TOGETHER_SECONDS = 1.5; // both bars growing
const AHEAD_SECONDS = 0.8; // only the bigger bar growing
const CHEER_AT = TOGETHER_SECONDS + AHEAD_SECONDS;
const TALLY_SECONDS = 3.5; // what is left after CHEER_AT is the sparkle and a short hold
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
    phase: 'play', // then 'tally' while the count-up plays
    timeLeft: ROUND_SECONDS,
    tallyT: 0, // seconds into the count-up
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
  if (state.phase === 'tally') { stepTally(state, t); return; }

  // The clock waits for the first touch, so nobody loses time before they are ready.
  let ticking = state.timeLeft < ROUND_SECONDS;
  // Take turns going first, so neither player always ends up on top where trails cross.
  for (let n = 0; n < 2; n++) {
    const i = (state.tick + n) % 2;
    const input = inputs && inputs[i];
    if (!input || !Number.isFinite(input.x) || !Number.isFinite(input.y)) continue;
    ticking = true;
    const p = state.players[i];
    const speed = SPEED * (p.easy ? EASY_FACTOR : 1);
    // Only a swimming animal paints, so two resting animals do not flicker over each other.
    if (moveToward(p, inPondX(input.x), inPondY(input.y), speed, t) > 0) {
      paintAround(state.grid, p, i + 1);
    }
  }
  if (ticking) state.timeLeft -= t;
  // The tiny margin absorbs rounding from adding up many small steps.
  if (state.timeLeft < 1e-6) state.timeLeft = 0;
  if (state.timeLeft === 0 || count(state.grid, 0) === 0) state.phase = 'tally';
}

function stepTally(state, t) {
  state.tallyT += t;
  if (state.tallyT < TALLY_SECONDS - 1e-6) return;
  state.tallyT = TALLY_SECONDS;
  const one = count(state.grid, 1), two = count(state.grid, 2);
  state.over = true;
  state.winner = one === two ? -1 : one > two ? 0 : 1;
}

// How high the counting has got after `t` seconds. A player's bar shows this, or their own
// score if that is smaller, so both grow at the same rate and the smaller one stops first.
function countSoFar(one, two, t) {
  const low = Math.min(one, two), high = Math.max(one, two);
  if (t < TOGETHER_SECONDS) return low * clamp(t / TOGETHER_SECONDS, 0, 1);
  return low + (high - low) * clamp((t - TOGETHER_SECONDS) / AHEAD_SECONDS, 0, 1);
}

function count(grid, color) {
  let n = 0;
  for (let i = 0; i < CELLS; i++) if (grid[i] === color) n++;
  return n;
}

// ---------- network ----------

const round1 = (v) => Math.round(v * 10) / 10;
const round2 = (v) => Math.round(v * 100) / 100;

export function snapshot(state) {
  return {
    p: state.players.map((p) => [round1(p.x), round1(p.y)]),
    g: state.grid.join(''),
    phase: state.phase,
    left: round2(state.timeLeft),
    tally: round2(state.tallyT),
    over: state.over,
    winner: state.winner,
  };
}

const isPoint = (a) => Array.isArray(a) && a.length === 2 && Number.isFinite(a[0]) && Number.isFinite(a[1]);

export function applySnapshot(state, snap) {
  // Check everything first: a damaged message is ignored as a whole, never half applied.
  if (!snap || typeof snap !== 'object') return;
  const { p, g, phase, left, tally, over, winner } = snap;
  if (!Array.isArray(p) || p.length !== 2 || !isPoint(p[0]) || !isPoint(p[1])) return;
  if (typeof g !== 'string' || g.length !== CELLS || !/^[012]+$/.test(g)) return;
  if ((phase !== 'play' && phase !== 'tally') || !Number.isFinite(left) || !Number.isFinite(tally)) return;
  if (typeof over !== 'boolean' || (winner !== -1 && winner !== 0 && winner !== 1)) return;

  for (let i = 0; i < 2; i++) {
    state.players[i].x = inPondX(p[i][0]);
    state.players[i].y = inPondY(p[i][1]);
  }
  for (let i = 0; i < CELLS; i++) state.grid[i] = g.charCodeAt(i) - 48; // 48 is '0'
  state.phase = phase;
  state.timeLeft = clamp(left, 0, ROUND_SECONDS);
  state.tallyT = clamp(tally, 0, TALLY_SECONDS);
  state.over = over;
  state.winner = winner;
}

// ---------- screen layout and input ----------

// Where the pond, the share bar and the time bar go. draw() and toInput() both use this, so they always agree.
function layout(w, h) {
  const barH = clamp(h * 0.07, 36, 64);
  const timeH = clamp(h * 0.04, 24, 34); // its own row, under the share bar
  const top = barH + timeH;
  const fit = fitField(w, h - top, FIELD_W, FIELD_H, 4);
  // The top strip is kept clear of the corners, where the exit button sits.
  const stripW = Math.min(w - 112, 520);
  return { barH, timeH, stripW, stripX: (w - stripW) / 2, scale: fit.scale, ox: fit.ox, oy: fit.oy + top };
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
  if (state.phase === 'tally') return { x: p.x, y: p.y, down: true };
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
function drawShareBar(ctx, { barH, stripX: left, stripW: width }, state, time) {
  const head = barH * 0.4;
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

// A star with `points` spikes, added to the current path.
function star(ctx, x, y, r, points, turn = 0) {
  for (let k = 0; k < points * 2; k++) {
    const a = turn + (k * Math.PI) / points;
    const d = k % 2 === 0 ? r : r * 0.5;
    const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
    if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

// A strip from x0 to x1 with saw teeth along the top and bottom.
function jagged(ctx, x0, x1, mid, half) {
  const tooth = half * 1.1;
  const n = Math.max(1, Math.round((x1 - x0) / tooth));
  const step = (x1 - x0) / n;
  ctx.beginPath();
  ctx.moveTo(x0, mid - half * 0.55);
  for (let k = 0; k < n; k++) {
    ctx.lineTo(x0 + (k + 0.5) * step, mid - half);
    ctx.lineTo(x0 + (k + 1) * step, mid - half * 0.55);
  }
  ctx.lineTo(x1, mid + half * 0.55);
  for (let k = n; k > 0; k--) {
    ctx.lineTo(x0 + (k - 0.5) * step, mid + half);
    ctx.lineTo(x0 + (k - 1) * step, mid + half * 0.55);
  }
  ctx.closePath();
}

// The time left, as a bar that drains from the right with a sun riding on its end. In the last
// seconds it grows saw teeth, the sun turns into a spiky star and both pulse gently, so the
// change shows even without telling the colors apart.
function drawTimeBar(ctx, { barH, timeH, stripX, stripW }, timeLeft, time) {
  const hurry = timeLeft > 0 && timeLeft <= HURRY_SECONDS;
  const beat = hurry ? 1 + Math.sin(time * 7) * 0.12 : 1;
  const half = timeH * 0.26 * beat;
  const knob = timeH * 0.42 * beat;
  const x = stripX + knob, len = stripW - knob * 2;
  const mid = barH + timeH * 0.45;
  const end = x + len * clamp(timeLeft / ROUND_SECONDS, 0, 1);

  // The empty track shows how much there was.
  ctx.fillStyle = 'rgba(10, 50, 80, 0.45)';
  if (hurry) jagged(ctx, x, x + len, mid, half);
  else { ctx.beginPath(); ctx.rect(x, mid - half, len, half * 2); }
  ctx.fill();

  ctx.fillStyle = hurry ? '#ff5470' : '#ffd84d';
  if (end > x) {
    if (hurry) jagged(ctx, x, end, mid, half);
    else { ctx.beginPath(); ctx.rect(x, mid - half, end - x, half * 2); }
    ctx.fill();
  }
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (hurry) star(ctx, end, mid, knob * 1.35, 8, time);
  else dot(ctx, end, mid, knob);
  ctx.fill();
  ctx.stroke();
}

// One upright bar of the count-up, in its player's color and pattern.
function drawTallyBar(ctx, who, x, bottom, width, height) {
  if (height <= 0) return;
  const top = bottom - height;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, top, width, height);
  ctx.fillStyle = PLAYER_COLORS[who];
  ctx.fill();
  ctx.clip();
  const gap = width / 3;
  ctx.fillStyle = PLAYER_LIGHT[who];
  ctx.strokeStyle = PLAYER_LIGHT[who];
  ctx.lineWidth = gap * 0.3;
  ctx.beginPath();
  // The pattern is anchored at the bottom, so it stays still while the bar grows.
  if (who === 0) {
    for (let row = 0; row * gap < height + gap; row++) {
      for (let c = 0; c < 4; c++) dot(ctx, x + (c + (row % 2 ? 0 : 0.5)) * gap, bottom - (row + 0.5) * gap, gap * 0.2);
    }
    ctx.fill();
  } else {
    for (let y = bottom; y > top - width; y -= gap) { ctx.moveTo(x, y + width); ctx.lineTo(x + width, y); }
    ctx.stroke();
  }
  ctx.restore();
}

// The count-up panel, over the middle of the painted pond.
function drawTally(ctx, { scale, ox, oy }, state, t, time) {
  const pondW = FIELD_W * scale, pondH = FIELD_H * scale;
  const pw = Math.min(pondW * 0.86, 380), ph = Math.min(pondH * 0.72, 480);
  const px = ox + (pondW - pw) / 2, py = oy + (pondH - ph) / 2;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(px, py, pw, ph);
  ctx.strokeStyle = POND.deep;
  ctx.lineWidth = 4;
  ctx.strokeRect(px, py, pw, ph);

  const scores = [count(state.grid, 1), count(state.grid, 2)];
  const best = Math.max(scores[0], scores[1], 1);
  const now = countSoFar(scores[0], scores[1], t);
  const cheering = t >= CHEER_AT;

  const r = Math.min(pw * 0.13, ph * 0.1);
  const barW = pw * 0.24;
  const numberH = Math.min(pw * 0.12, 40);
  const bottom = py + ph - r * 2.9; // room below for the animals and the winner's crown
  const tallest = bottom - py - numberH * 2.1;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `bold ${numberH}px system-ui, sans-serif`;
  for (let i = 0; i < 2; i++) {
    const cx = px + pw * (i === 0 ? 0.28 : 0.72);
    const shown = Math.min(scores[i], now);
    const won = cheering && scores[i] >= scores[1 - i]; // both, when it is a tie
    const hop = won ? Math.abs(Math.sin((t - CHEER_AT) * 7)) * r * 0.35 : 0;
    const height = tallest * shown / best;

    drawTallyBar(ctx, i, cx - barW / 2, bottom, barW, height);
    ctx.fillStyle = '#12405c';
    ctx.fillText(String(Math.round(shown)), cx, bottom - height - numberH * 0.35 - hop * 0.5);
    drawAnimal(ctx, state.players[i].animal, cx, bottom + r * 1.8 - hop, r, { player: i, bob: time, crown: won });

    if (won) {
      // Sparkles either side of the winning bar's top.
      ctx.fillStyle = '#f5b300';
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const side = k % 2 === 0 ? -1 : 1;
        const size = r * (0.22 + 0.16 * Math.abs(Math.sin(time * 6 + k * 1.7)));
        star(ctx, cx + side * barW * (0.72 + (k % 3) * 0.1), bottom - height + (k - 1) * r * 0.55, size, 4);
      }
      ctx.fill();
    }
  }
}

// Positions on screen ease toward the latest known ones, so the guest (who hears from the
// host only now and then) still sees smooth swimming.
function updateView(state, time) {
  if (!state.view || time < state.view.time) {
    state.view = { time, tally: state.tallyT, at: state.players.map((p) => ({ x: p.x, y: p.y, flip: false })) };
  }
  const view = state.view;
  const ease = 1 - Math.exp(-15 * Math.min(time - view.time, MAX_DT));
  view.time = time;
  view.tally += (state.tallyT - view.tally) * ease; // the guest's bars grow smoothly too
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
  const spot = layout(w, h);
  const { scale, ox, oy } = spot;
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
    drawAnimal(ctx, state.players[i].animal, ox + at.x * scale, oy + at.y * scale, ANIMAL_R * scale, {
      player: i,
      bob: time,
      flip: at.flip,
    });
  }

  drawShareBar(ctx, spot, state, time);
  drawTimeBar(ctx, spot, state.timeLeft, time);
  if (state.phase === 'tally') drawTally(ctx, spot, state, view.tally, time);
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
