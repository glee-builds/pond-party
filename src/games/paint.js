// Splash Paint. Both players see the same whole pond and swim after their finger, leaving a
// wide trail of their own color. When the time bar runs out (or no water is left), a count-up
// shows who painted more squares. Now and then a rainbow bubble floats up: whoever swims into
// it paints a big splash. In "together" mode both players are a team against a clumsy crab.

import {
  clamp, moveToward, fitField, makeRandom, PLAYER_COLORS, PLAYER_LIGHT, POND,
  CRAB_COLOR, CRAB_LIGHT, TIE, TEAM_WON, CRAB_WON, catchUp, CATCH_UP_SPEED, CATCH_UP_SIZE,
} from './common.js';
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
const HELP_GAP = CELLS / 6; // squares behind at which catch-up help is strongest
const EASE_SECONDS = 1; // catch-up help arrives and leaves over this long, so nothing snaps
// The brush of a side with this much catch-up help.
const brushFor = (help) => BRUSH_R * (1 + CATCH_UP_SIZE * help);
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
const RED = 3; // the grid value for the crab's paint (1 and 2 are the players)

// The lucky rainbow bubble. Times are seconds on the round's clock.
const BUBBLE_R = 7;
const SPLASH_R = 26;
const BUBBLE_LIFE = 7;
const BUBBLE_LAST = ROUND_SECONDS - 4; // no new bubble in the last 4 seconds
const BUBBLE_CLEAR = 30; // it appears at least this far from both animals
const BUBBLE_LUCK = 0.7; // chance it appears in the half where the player who is behind swims
const EVENT_TICKS = 30; // events are remembered for about a second
const MAX_EVENTS = 4;

// The crab: slow and clumsy on purpose. These numbers were tuned with the simulation in the tests.
const CRAB_SPEED = SPEED * 0.45;
const CRAB_BRUSH_R = 9;
const CRAB_ZIG = 0.8; // how far (radians) it walks off to each side of where it is heading
const CRAB_ZIG_TICKS = 15; // steps before it switches sides
const CRAB_MIND_TICKS = 90; // steps before it thinks of a new place to go
const CRAB_CYCLE_TICKS = 150; // every 5 seconds...
const CRAB_REST_TICKS = 30; // ...it stops for 1 second

// Where each cell's middle is. Worked out once so no loop has to redo it.
const CELL_X = Array.from({ length: CELLS }, (_, i) => (i % COLS + 0.5) * CELL);
const CELL_Y = Array.from({ length: CELLS }, (_, i) => (Math.floor(i / COLS) + 0.5) * CELL);

// Keep a whole animal inside the pond.
const inPondX = (x) => clamp(x, ANIMAL_R, FIELD_W - ANIMAL_R);
const inPondY = (y) => clamp(y, ANIMAL_R, FIELD_H - ANIMAL_R);

// Which sides may get catch-up help. Anything but two booleans means both.
const helpable = (v) => (Array.isArray(v) && v.length === 2 && v.every((f) => typeof f === 'boolean')
  ? [v[0], v[1]] : [true, true]);

// Moves each side's help a little toward what the scores call for. Teammates get none.
function easeHelp(state, scores, full, t) {
  const most = t / EASE_SECONDS;
  for (let i = 0; i < 2; i++) {
    const want = !state.team && state.catchUp[i] ? catchUp(scores[i], scores[1 - i], full) : 0;
    state.help[i] += clamp(want - state.help[i], -most, most);
  }
}

export function create(opts) {
  const player = (i, y) => ({
    animal: opts.players[i].animal,
    easy: !!opts.players[i].easy,
    x: FIELD_W / 2,
    y,
  });
  const seed = opts.seed >>> 0;
  const state = {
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
    team: opts.team === true,
    catchUp: helpable(opts.catchUp),
    help: [0, 0], // catch-up help each side has right now, 0 to 1
    seed,
    bubble: null, // { x, y, age } while one is on the pond
    bubbleNo: 0, // how many bubble times have come and gone
    nextBubble: 6 + bubbleRandom(seed, -1)() * 4, // when the next one is due
    events: [], // recent things to cheer about, for drawing only
  };
  if (state.team) {
    state.crab = { x: FIELD_W / 2, y: FIELD_H / 2, aimX: FIELD_W / 2, aimY: FIELD_H / 2, mindAt: 0 };
  }
  return state;
}

// ---------- rules ----------

function paintAround(grid, p, color, radius = BRUSH_R) {
  // Only look at the block of cells the brush could touch.
  const c0 = Math.max(0, Math.floor((p.x - radius) / CELL));
  const c1 = Math.min(COLS - 1, Math.floor((p.x + radius) / CELL));
  const r0 = Math.max(0, Math.floor((p.y - radius) / CELL));
  const r1 = Math.min(ROWS - 1, Math.floor((p.y + radius) / CELL));
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const i = r * COLS + c;
      const dx = CELL_X[i] - p.x, dy = CELL_Y[i] - p.y;
      if (dx * dx + dy * dy <= radius * radius) grid[i] = color;
    }
  }
}

export function step(state, inputs, dt) {
  if (state.over || !Number.isFinite(dt) || dt <= 0) return;
  const t = Math.min(dt, MAX_DT);
  state.tick++;
  state.events = state.events.filter((e) => state.tick - e.step < EVENT_TICKS);
  if (state.phase === 'tally') { stepTally(state, t); return; }

  easeHelp(state, [count(state.grid, 1), count(state.grid, 2)], HELP_GAP, t);

  // The clock waits for the first touch, so nobody loses time before they are ready.
  let ticking = state.timeLeft < ROUND_SECONDS;
  // The crab goes before the players, so a player wins where their trails cross.
  const started = ticking || (inputs && [inputs[0], inputs[1]].some(isTouch));
  if (state.team && started) stepCrab(state, t);
  // Take turns going first, so neither player always ends up on top where trails cross.
  for (let n = 0; n < 2; n++) {
    const i = (state.tick + n) % 2;
    const input = inputs && inputs[i];
    if (!isTouch(input)) continue;
    ticking = true;
    const p = state.players[i];
    const speed = SPEED * (1 + CATCH_UP_SPEED * state.help[i]);
    // Only a swimming animal paints, so two resting animals do not flicker over each other.
    if (moveToward(p, inPondX(input.x), inPondY(input.y), speed, t) > 0) {
      paintAround(state.grid, p, i + 1, brushFor(state.help[i]));
      popBubble(state, i);
    }
  }
  if (ticking) {
    state.timeLeft -= t;
    stepBubble(state, t);
  }
  // The tiny margin absorbs rounding from adding up many small steps.
  if (state.timeLeft < 1e-6) state.timeLeft = 0;
  if (state.timeLeft === 0 || count(state.grid, 0) === 0) {
    state.phase = 'tally';
    state.bubble = null;
  }
}

const isTouch = (input) => !!input && Number.isFinite(input.x) && Number.isFinite(input.y);

// ---------- the rainbow bubble ----------

// Each bubble gets its own random numbers from the round's seed and its number, so the state
// stays a plain object and the same seed always gives the same bubbles.
const bubbleRandom = (seed, n) => makeRandom((seed + Math.imul(n + 2, 0x9E3779B1)) >>> 0);

function stepBubble(state, t) {
  if (state.bubble) {
    state.bubble.age += t;
    if (state.bubble.age >= BUBBLE_LIFE) state.bubble = null; // it drifts away
  }
  const elapsed = ROUND_SECONDS - state.timeLeft;
  if (elapsed < state.nextBubble) return;
  const random = bubbleRandom(state.seed, state.bubbleNo);
  state.bubbleNo++;
  state.nextBubble += 8 + random() * 4; // longer than BUBBLE_LIFE, so there is never more than one
  if (elapsed <= BUBBLE_LAST && !state.bubble) state.bubble = placeBubble(state, random);
}

// A spot away from both animals, leaning toward whoever has painted less.
function placeBubble(state, random) {
  const one = count(state.grid, 1), two = count(state.grid, 2);
  let low = 12, high = FIELD_H - 12;
  if (one !== two && random() < BUBBLE_LUCK) {
    const behind = state.players[one < two ? 0 : 1];
    if (behind.y < FIELD_H / 2) high = FIELD_H / 2;
    else low = FIELD_H / 2;
  }
  let best = null, bestRoom = -1;
  for (let k = 0; k < 12; k++) {
    const x = 12 + random() * (FIELD_W - 24);
    const y = low + random() * (high - low);
    const room = Math.min(...state.players.map((p) => Math.hypot(p.x - x, p.y - y)));
    if (room > bestRoom) { best = { x, y, age: 0 }; bestRoom = room; }
    if (room >= BUBBLE_CLEAR) break;
  }
  return best;
}

// Only players call this: the crab never pops a bubble.
function popBubble(state, who) {
  const b = state.bubble, p = state.players[who];
  if (!b || Math.hypot(p.x - b.x, p.y - b.y) > ANIMAL_R + BUBBLE_R) return;
  paintAround(state.grid, b, who + 1, SPLASH_R);
  state.events.push({ kind: 'pop', who, x: b.x, y: b.y, step: state.tick });
  if (state.events.length > MAX_EVENTS) state.events.shift();
  state.bubble = null;
}

// ---------- the crab ----------

// A nearby cell that is not red yet, with enough chance in it that the crab wanders.
function crabAim(state) {
  const crab = state.crab;
  const mood = Math.floor(state.tick / CRAB_MIND_TICKS) + (state.seed % 997);
  let best = -1, bestScore = Infinity;
  for (let i = 0; i < CELLS; i++) {
    if (state.grid[i] === RED) continue;
    const d = Math.hypot(CELL_X[i] - crab.x, CELL_Y[i] - crab.y);
    const score = d + noise(i, mood) * 60 + (d < CRAB_BRUSH_R * 2 ? 1000 : 0);
    if (score < bestScore) { best = i; bestScore = score; }
  }
  return best;
}

function stepCrab(state, t) {
  const crab = state.crab;
  if (state.tick % CRAB_CYCLE_TICKS >= CRAB_CYCLE_TICKS - CRAB_REST_TICKS) return; // resting
  if (state.tick >= crab.mindAt || Math.hypot(crab.aimX - crab.x, crab.aimY - crab.y) < 6) {
    const cell = crabAim(state);
    if (cell >= 0) { crab.aimX = inPondX(CELL_X[cell]); crab.aimY = inPondY(CELL_Y[cell]); }
    crab.mindAt = state.tick + CRAB_MIND_TICKS;
  }
  // It scuttles off to one side of its goal, then the other.
  const side = Math.floor(state.tick / CRAB_ZIG_TICKS) % 2 === 0 ? 1 : -1;
  const heading = Math.atan2(crab.aimY - crab.y, crab.aimX - crab.x) + side * CRAB_ZIG;
  const x = inPondX(crab.x + Math.cos(heading) * CRAB_SPEED * t);
  const y = inPondY(crab.y + Math.sin(heading) * CRAB_SPEED * t);
  if (x === crab.x && y === crab.y) return;
  crab.x = x;
  crab.y = y;
  paintAround(state.grid, crab, RED, CRAB_BRUSH_R);
}

function stepTally(state, t) {
  state.tallyT += t;
  if (state.tallyT < TALLY_SECONDS - 1e-6) return;
  state.tallyT = TALLY_SECONDS;
  const one = count(state.grid, 1), two = count(state.grid, 2);
  state.over = true;
  if (state.team) state.winner = one + two >= count(state.grid, RED) ? TEAM_WON : CRAB_WON;
  else state.winner = one === two ? TIE : one > two ? 0 : 1;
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
    help: state.help.map(round2),
    tick: state.tick,
    team: state.team,
    crab: state.team ? [round1(state.crab.x), round1(state.crab.y)] : null,
    bubble: state.bubble ? [round1(state.bubble.x), round1(state.bubble.y), round2(state.bubble.age)] : null,
    events: state.events.map((e) => ({ kind: e.kind, who: e.who, x: round1(e.x), y: round1(e.y), step: e.step })),
  };
}

const isPoint = (a) => Array.isArray(a) && a.length === 2 && Number.isFinite(a[0]) && Number.isFinite(a[1]);
const isStep = (n) => Number.isInteger(n) && n >= 0;
const isBubble = (b) => b === null || (Array.isArray(b) && b.length === 3 && b.every(Number.isFinite));
const isEvent = (e) => !!e && e.kind === 'pop' && (e.who === 0 || e.who === 1) &&
  Number.isFinite(e.x) && Number.isFinite(e.y) && isStep(e.step);

export function applySnapshot(state, snap) {
  // Check everything first: a damaged message is ignored as a whole, never half applied.
  if (!snap || typeof snap !== 'object') return;
  const { p, g, phase, left, tally, over, winner } = snap;
  if (!Array.isArray(p) || p.length !== 2 || !isPoint(p[0]) || !isPoint(p[1])) return;
  const { tick, team, crab, bubble, events, help } = snap;
  if (team !== state.team) return; // the other device thinks this is a different kind of round
  if (typeof g !== 'string' || g.length !== CELLS || !(team ? /^[0123]+$/ : /^[012]+$/).test(g)) return;
  if (team ? !isPoint(crab) : crab !== null) return;
  if (!isStep(tick) || !isBubble(bubble) || !isPoint(help)) return;
  if (!Array.isArray(events) || events.length > MAX_EVENTS || !events.every(isEvent)) return;
  if ((phase !== 'play' && phase !== 'tally') || !Number.isFinite(left) || !Number.isFinite(tally)) return;
  const winners = team ? [TIE, TEAM_WON, CRAB_WON] : [TIE, 0, 1];
  if (typeof over !== 'boolean' || !winners.includes(winner)) return;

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
  state.tick = tick;
  state.help = help.map((v) => clamp(v, 0, 1));
  if (team) {
    state.crab.x = inPondX(crab[0]);
    state.crab.y = inPondY(crab[1]);
  }
  state.bubble = bubble && {
    x: clamp(bubble[0], 0, FIELD_W),
    y: clamp(bubble[1], 0, FIELD_H),
    age: clamp(bubble[2], 0, BUBBLE_LIFE),
  };
  state.events = events.map((e) => ({
    kind: e.kind, who: e.who, x: clamp(e.x, 0, FIELD_W), y: clamp(e.y, 0, FIELD_H), step: e.step,
  }));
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
    // As a teammate, painting over the other player gains nothing.
    const ours = state.team && (state.grid[i] === 1 || state.grid[i] === 2);
    const d = Math.hypot(CELL_X[i] - p.x, CELL_Y[i] - p.y);
    // Near is good, with some wandering. Spots right underneath are skipped: swimming
    // there would hardly move it.
    const score = d + noise(i, second + me * 100) * 30 + (d < BRUSH_R ? 1000 : 0) + (ours ? 200 : 0);
    if (score < bestScore) { best = i; bestScore = score; }
  }
  return best;
}

// `level` is 'easy', 'medium' or 'hard' (anything else means medium): how long it rests after
// picking a spot, how fast it swims, and how keen it is on the rainbow bubble.
const BOT_SKILL = {
  easy: { dawdle: 0.8, speed: 0.55, bubbles: 0.2, wait: 3.5 },
  medium: { dawdle: BOT_DAWDLE, speed: 1, bubbles: 0.5, wait: 2 },
  hard: { dawdle: 0, speed: 1, bubbles: 0.9, wait: 0.6 },
};

export function bot(state, me, time, level) {
  const skill = BOT_SKILL[level] || BOT_SKILL.medium;
  const p = state.players[me];
  // A slower swimmer asks for a point only a short way ahead of where it is.
  const swim = (x, y) => {
    if (skill.speed >= 1) return { x, y, down: true };
    const next = { x: p.x, y: p.y };
    moveToward(next, x, y, SPEED * skill.speed, 1 / 30);
    return { x: next.x, y: next.y, down: true };
  };
  if (state.phase === 'tally') return { x: p.x, y: p.y, down: true };
  // It goes for about half of the bubbles, and only after giving the other player a head start.
  const b = state.bubble;
  if (b && b.age > skill.wait && noise(state.bubbleNo, me) < skill.bubbles) return swim(b.x, b.y);
  let aim = state.brain[me];
  const stale = !aim || time < aim.since || time - aim.since >= BOT_KEEP || state.grid[aim.cell] === me + 1;
  if (stale) aim = state.brain[me] = { cell: pickCell(state, me, time), since: time };
  if (time - aim.since < skill.dawdle) return { x: p.x, y: p.y, down: true };
  return swim(CELL_X[aim.cell], CELL_Y[aim.cell]);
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

// The crab's paint: red blobs with a zigzag on each.
function drawCrabPaint(ctx, grid, time) {
  ctx.fillStyle = CRAB_COLOR;
  ctx.beginPath();
  for (let i = 0; i < CELLS; i++) {
    if (grid[i] === RED) dot(ctx, CELL_X[i], CELL_Y[i], CELL * 0.74 + Math.sin(time * 2 + i) * 0.12);
  }
  ctx.fill();

  ctx.strokeStyle = CRAB_LIGHT;
  ctx.lineWidth = 0.8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < CELLS; i++) {
    if (grid[i] === RED) zigzag(ctx, CELL_X[i] - 1.8, CELL_Y[i], 1.2, 0.8);
  }
  ctx.stroke();
}

// Three teeth of a zigzag line, starting at (x, y), added to the current path.
function zigzag(ctx, x, y, step, rise) {
  ctx.moveTo(x, y + rise);
  ctx.lineTo(x + step, y - rise);
  ctx.lineTo(x + step * 2, y + rise);
  ctx.lineTo(x + step * 3, y - rise);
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
// In together mode both team colors grow from the left and the crab's red from the right.
function drawShareBar(ctx, { barH, stripX: left, stripW: width }, state, time, view) {
  const head = barH * 0.4;
  const team = state.team;
  const x = left + head * (team ? 3.3 : 2); // two animals need more room at the team's end
  const len = left + width - head * 2 - x;
  const y = barH * 0.25, h = barH * 0.5;
  const len0 = len * count(state.grid, 1) / CELLS;
  const len1 = len * count(state.grid, 2) / CELLS;
  const lenRed = len * count(state.grid, RED) / CELLS;
  const start1 = team ? x + len0 : x + len - len1; // where purple begins

  ctx.fillStyle = POND.light;
  ctx.fillRect(x, y, len, h);
  ctx.fillStyle = PLAYER_COLORS[0];
  ctx.fillRect(x, y, len0, h);
  ctx.fillStyle = PLAYER_COLORS[1];
  ctx.fillRect(start1, y, len1, h);

  const gap = h * 0.55;
  ctx.fillStyle = PLAYER_LIGHT[0];
  ctx.beginPath();
  for (let d = gap / 2; d + h * 0.16 <= len0; d += gap) dot(ctx, x + d, y + h / 2, h * 0.16);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.rect(start1, y, len1, h);
  ctx.clip();
  ctx.strokeStyle = PLAYER_LIGHT[1];
  ctx.lineWidth = h * 0.18;
  ctx.beginPath();
  for (let d = start1 - h; d < start1 + len1; d += gap) {
    ctx.moveTo(d, y + h);
    ctx.lineTo(d + h, y);
  }
  ctx.stroke();
  ctx.restore();

  if (team && lenRed > 0) {
    const from = x + len - lenRed;
    ctx.fillStyle = CRAB_COLOR;
    ctx.fillRect(from, y, lenRed, h);
    ctx.save();
    ctx.beginPath();
    ctx.rect(from, y, lenRed, h);
    ctx.clip();
    ctx.strokeStyle = CRAB_LIGHT;
    ctx.lineWidth = h * 0.14;
    ctx.beginPath();
    for (let d = from; d < x + len; d += h * 0.9) zigzag(ctx, d, y + h / 2, h * 0.3, h * 0.2);
    ctx.stroke();
    ctx.restore();
  }

  // The side that just took the lead gives a little hop.
  const since = time - view.bounceAt;
  const hop = (side) => (view.leader === side && since < 0.6 ? Math.abs(Math.sin(since / 0.3 * Math.PI)) * head * 0.35 : 0);
  if (team) {
    for (let i = 0; i < 2; i++) {
      drawAnimal(ctx, state.players[i].animal, left + head * (0.8 + i * 1.5), barH / 2 - hop(0), head * 0.85, { player: i, bob: time });
    }
    drawAnimal(ctx, 'crab', left + width - head, barH / 2 - hop(1), head, { bob: time });
    return;
  }
  for (let i = 0; i < 2; i++) {
    const cx = i === 0 ? left + head : left + width - head;
    drawAnimal(ctx, state.players[i].animal, cx, barH / 2 - hop(i), head, { player: i, bob: time, flip: i === 1 });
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

// The count-up panel, over the middle of the painted pond. Each side has one upright bar. In
// versus a side is one player; in together mode it is the two players (stacked) or the crab.
function drawTally(ctx, { scale, ox, oy }, state, t, time) {
  const pondW = FIELD_W * scale, pondH = FIELD_H * scale;
  const pw = Math.min(pondW * 0.86, 380), ph = Math.min(pondH * 0.72, 480);
  const px = ox + (pondW - pw) / 2, py = oy + (pondH - ph) / 2;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(px, py, pw, ph);
  ctx.strokeStyle = POND.deep;
  ctx.lineWidth = 4;
  ctx.strokeRect(px, py, pw, ph);

  const own = [count(state.grid, 1), count(state.grid, 2)];
  const scores = state.team ? [own[0] + own[1], count(state.grid, RED)] : own;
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
    // Both on a versus tie. A team that draws level with the crab has won.
    const won = cheering && (state.team && i === 1 ? scores[1] > scores[0] : scores[i] >= scores[1 - i]);
    const hop = won ? Math.abs(Math.sin((t - CHEER_AT) * 7)) * r * 0.35 : 0;
    const height = tallest * shown / best;
    const animalY = bottom + r * 1.8 - hop;

    ctx.fillStyle = '#12405c';
    ctx.fillText(String(Math.round(shown)), cx, bottom - height - numberH * 0.35 - hop * 0.5);
    if (!state.team) {
      drawTallyBar(ctx, i, cx - barW / 2, bottom, barW, height);
      drawAnimal(ctx, state.players[i].animal, cx, animalY, r, { player: i, bob: time, crown: won });
    } else if (i === 0) {
      // One bar in two colors: player 0 counts first, player 1 goes on top.
      const first = tallest * Math.min(own[0], shown) / best;
      drawTallyBar(ctx, 0, cx - barW / 2, bottom, barW, first);
      drawTallyBar(ctx, 1, cx - barW / 2, bottom - first, barW, height - first);
      for (let k = 0; k < 2; k++) {
        drawAnimal(ctx, state.players[k].animal, cx + (k - 0.5) * r * 1.7, animalY, r * 0.85, { player: k, bob: time, crown: won });
      }
    } else {
      drawCrabBar(ctx, cx - barW / 2, bottom, barW, height);
      drawAnimal(ctx, 'crab', cx, animalY, r, { bob: time, crown: won });
    }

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

function drawCrabBar(ctx, x, bottom, width, height) {
  if (height <= 0) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, bottom - height, width, height);
  ctx.fillStyle = CRAB_COLOR;
  ctx.fill();
  ctx.clip();
  const gap = width / 3;
  ctx.strokeStyle = CRAB_LIGHT;
  ctx.lineWidth = gap * 0.25;
  ctx.beginPath();
  for (let y = bottom - gap / 2; y > bottom - height - gap; y -= gap) zigzag(ctx, x, y, width / 3, gap * 0.25);
  ctx.stroke();
  ctx.restore();
}

// ---------- the bubble and the cheering (drawing only) ----------

const RAINBOW = ['#ff4d6d', '#ff9f1c', '#ffe94a', '#59d65a', '#38a8ff', '#a259ff'];
const POP_SECONDS = 0.8;
const DROP_SECONDS = 0.45;
const MAX_DROPS = 40;

function drawBubble(ctx, { scale, ox, oy }, bubble, time) {
  const left = BUBBLE_LIFE - bubble.age;
  const r = BUBBLE_R * scale * (1 + Math.sin(time * 4) * 0.06);
  const x = ox + bubble.x * scale + Math.sin(time * 1.7) * scale;
  // In its last second it floats up and fades, to show it is leaving.
  const leaving = clamp(1 - left, 0, 1);
  const y = oy + bubble.y * scale + Math.sin(time * 3) * scale * 1.2 - leaving * 8 * scale;

  ctx.save();
  ctx.globalAlpha = 1 - leaving * 0.7;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
  // Rainbow bands, one inside the other.
  ctx.lineWidth = r * 0.11;
  RAINBOW.forEach((color, k) => {
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(x, y + r * 0.1, r * (0.9 - k * 0.1), Math.PI * 1.02, Math.PI * 1.98);
    ctx.stroke();
  });
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = r * 0.12;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.stroke();
  // A shine and a turning sparkle.
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  dot(ctx, x - r * 0.4, y + r * 0.4, r * 0.14);
  star(ctx, x + r * 0.75, y - r * 0.75, r * 0.45, 4, time * 2);
  ctx.fill();
  ctx.restore();
}

// A ring of droplets in the popper's color across the splash, and a burst of rainbow sparkles.
function drawPops(ctx, { scale, ox, oy }, view, time) {
  view.pops = view.pops.filter((pop) => time - pop.start < POP_SECONDS);
  for (const pop of view.pops) {
    const age = (time - pop.start) / POP_SECONDS;
    const out = 1 - (1 - age) * (1 - age); // fast at first, then slowing
    const x = ox + pop.x * scale, y = oy + pop.y * scale;
    ctx.globalAlpha = 1 - age * age;
    ctx.fillStyle = PLAYER_COLORS[pop.who];
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = scale * 0.6;
    ctx.beginPath();
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * TAU;
      const d = SPLASH_R * scale * out;
      dot(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d, scale * (2.4 - age));
    }
    ctx.fill();
    ctx.stroke();
    RAINBOW.forEach((color, k) => {
      const a = (k / RAINBOW.length) * TAU + 0.5;
      const d = SPLASH_R * scale * out * 0.6;
      ctx.fillStyle = color;
      ctx.beginPath();
      star(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d, scale * 4 * (1 - age * 0.6), 4, age * 4);
      ctx.fill();
    });
  }
  ctx.globalAlpha = 1;
}

// Little paint drops flicked out behind a swimming animal.
function drawDrops(ctx, { scale, ox, oy }, view, time) {
  view.drops = view.drops.filter((d) => time - d.start < DROP_SECONDS);
  for (const d of view.drops) {
    const age = time - d.start;
    ctx.fillStyle = PLAYER_COLORS[d.who];
    ctx.strokeStyle = PLAYER_LIGHT[d.who];
    ctx.lineWidth = scale * 0.5;
    ctx.beginPath();
    dot(ctx, ox + (d.x + d.vx * age) * scale, oy + (d.y + d.vy * age) * scale, scale * 1.8 * (1 - age / DROP_SECONDS));
    ctx.fill();
    ctx.stroke();
  }
}

// A ring of small sparkles, slowly turning, around a side that is getting catch-up help.
// It fades in with the help, and there is no flashing. (x, y, ring and size are in pixels.)
function drawHelp(ctx, x, y, ring, size, who, help, time) {
  if (!(help > 0.15)) return;
  ctx.save();
  ctx.globalAlpha = clamp((help - 0.15) * 4, 0, 0.9);
  ctx.fillStyle = PLAYER_LIGHT[who];
  ctx.beginPath();
  for (let k = 0; k < 5; k++) {
    const a = time * 0.7 + (k * Math.PI * 2) / 5;
    const cx = x + Math.cos(a) * ring, cy = y + Math.sin(a) * ring;
    ctx.moveTo(cx, cy - size);
    for (let n = 1; n < 8; n++) {
      const b = (n * Math.PI) / 4 - Math.PI / 2, d = n % 2 ? size * 0.35 : size;
      ctx.lineTo(cx + Math.cos(b) * d, cy + Math.sin(b) * d);
    }
    ctx.closePath();
  }
  ctx.fill();
  ctx.restore();
}

// Notices what changed since the last frame. It works from the state alone, so the guest sees
// the same cheering as the host.
function watchForCheers(view, state, time) {
  // Newly painted squares mean that animal is splashing right now.
  for (let i = 0; i < CELLS; i++) {
    const color = state.grid[i];
    if (color === view.grid[i]) continue;
    view.grid[i] = color;
    if (color === 1 || color === 2) view.splashUntil[color - 1] = time + 0.25;
  }
  for (const e of state.events) {
    const key = e.step + ':' + e.who;
    if (view.seen.includes(key)) continue;
    view.seen.push(key);
    if (view.seen.length > 8) view.seen.shift();
    view.pops.push({ who: e.who, x: e.x, y: e.y, start: time });
  }
  // Who is ahead on the share bar: player against player, or team (0) against crab (1).
  const one = count(state.grid, 1), two = count(state.grid, 2);
  const a = state.team ? one + two : one;
  const b = state.team ? count(state.grid, RED) : two;
  if (a !== b) {
    const leader = a > b ? 0 : 1;
    if (view.leader !== null && leader !== view.leader) view.bounceAt = time;
    view.leader = leader;
  }
}

// Positions on screen ease toward the latest known ones, so the guest (who hears from the
// host only now and then) still sees smooth swimming.
function updateView(state, time) {
  if (!state.view || time < state.view.time) {
    const spot = (p) => ({ x: p.x, y: p.y, flip: false });
    state.view = {
      time, tally: state.tallyT,
      at: state.players.map(spot),
      crab: state.team ? spot(state.crab) : null,
      grid: state.grid.slice(), splashUntil: [0, 0], nextDrop: [0, 0], dropNo: 0,
      drops: [], pops: [], seen: [], leader: null, bounceAt: -9,
    };
  }
  const view = state.view;
  const ease = 1 - Math.exp(-15 * Math.min(time - view.time, MAX_DT));
  view.time = time;
  view.tally += (state.tallyT - view.tally) * ease; // the guest's bars grow smoothly too
  const glide = (p, at) => {
    // Turn to face the way it is going, ignoring tiny wiggles.
    if (Math.abs(p.x - at.x) > 1) at.flip = p.x < at.x;
    at.x += (p.x - at.x) * ease;
    at.y += (p.y - at.y) * ease;
  };
  for (let i = 0; i < 2; i++) {
    const p = state.players[i], at = view.at[i];
    const dx = p.x - at.x, dy = p.y - at.y;
    glide(p, at);
    watchSplash(view, i, at, dx, dy, time);
  }
  if (view.crab) glide(state.crab, view.crab);
  return view;
}

// Adds a new drop behind a splashing animal, a few times a second.
function watchSplash(view, i, at, dx, dy, time) {
  const moved = Math.hypot(dx, dy);
  if (time >= view.splashUntil[i] || time < view.nextDrop[i] || moved < 0.5 || view.drops.length >= MAX_DROPS) return;
  view.nextDrop[i] = time + 0.05;
  const n = view.dropNo++;
  const spread = noise(n, i) * 2 - 1; // left or right of straight back
  const vx = (-dx / moved) * 22 - (dy / moved) * spread * 26;
  const vy = (-dy / moved) * 22 + (dx / moved) * spread * 26;
  view.drops.push({ who: i, x: at.x, y: at.y, vx, vy, start: time });
}

export function draw(ctx, w, h, state, me, time, localInput) {
  const spot = layout(w, h);
  const { scale, ox, oy } = spot;
  const view = updateView(state, time);
  watchForCheers(view, state, time);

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
  if (state.team) drawCrabPaint(ctx, state.grid, time);
  drawSparkles(ctx, state.grid, time);
  ctx.restore();

  drawDrops(ctx, spot, view, time);
  if (view.crab) {
    drawAnimal(ctx, 'crab', ox + view.crab.x * scale, oy + view.crab.y * scale, ANIMAL_R * scale, { bob: time, flip: view.crab.flip });
  }

  // Animals are drawn in pixels. The one belonging to this device goes on top.
  for (let n = 0; n < 2; n++) {
    const i = n === 0 ? 1 - me : me;
    const at = view.at[i];
    // While splashing it wobbles faster and puffs up a little with joy.
    const happy = time < view.splashUntil[i];
    drawAnimal(ctx, state.players[i].animal, ox + at.x * scale, oy + at.y * scale, ANIMAL_R * scale * (happy ? 1.08 : 1), {
      player: i,
      bob: happy ? time * 1.8 : time,
      flip: at.flip,
    });
    // The ring sits at the edge of the helped brush, so it also shows how wide the brush is.
    if (state.phase === 'play') {
      drawHelp(ctx, ox + at.x * scale, oy + at.y * scale, brushFor(state.help[i]) * scale, 2.2 * scale, i, state.help[i], time);
    }
  }

  if (state.bubble) drawBubble(ctx, spot, state.bubble, time);
  drawPops(ctx, spot, view, time);
  drawShareBar(ctx, spot, state, time, view);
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

// The final scores for the end screen: painted squares. { players: [a, b], crab: number or null }.
export function finalScores(state) {
  return { players: [count(state.grid, 1), count(state.grid, 2)], crab: state.team ? count(state.grid, RED) : null };
}
