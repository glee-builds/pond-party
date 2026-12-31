// Berry grab: two animals swim around one pond and race to eat berries.
// The round ends when the 20th berry is eaten; whoever ate more wins.
// See docs/architecture.md for what each exported function must do.
import { clamp, lerp, dist, makeRandom, moveToward, fitField, PLAYER_COLORS, PLAYER_LIGHT, POND } from './common.js';
import { EASY_FACTOR, STEP_HZ } from '../config.js';
import { drawAnimal } from '../animals.js';

export const id = 'berry';
export const snapEvery = 2;

// The pond, in game units (portrait).
const FW = 100, FH = 160;
const SPEED = 70;            // units per second
const BASE_R = 7;            // animal radius before any berries
const GROW_R = 3;            // extra radius after eating all of them
const BERRY_R = 3.5;
const TOTAL = 20;            // berries in one round
const ON_POND = 3;           // berries floating at once
const PAUSE_STEPS = Math.round(STEP_HZ * 0.5); // short wait before the next berry plops in
const KINDS = 3;             // strawberry, blueberry, raspberry
const HUD = 76;              // pixels kept above the pond for the progress row and the exit button

// ---------- rules ----------

const radiusFor = (count) => BASE_R + GROW_R * Math.min(count / TOTAL, 1);

export function create(opts) {
  const seed = (opts.seed >>> 0) || 1;
  const state = {
    over: false,
    winner: -1,
    seed,
    players: [0, 1].map((i) => ({
      animal: opts.players[i].animal,
      easy: !!opts.players[i].easy,
      x: FW / 2,
      y: i === 0 ? 135 : 25,   // player 0 starts at the bottom, player 1 at the top
      count: 0,
    })),
    berries: [],
    eaten: '',                 // who ate each berry, in order, e.g. '0110'
    spawned: 0,
    waiting: [],               // steps left before each replacement berry arrives
    decor: makeDecor(seed),
    view: null,                // smoothed positions, only used by draw()
  };
  for (let i = 0; i < ON_POND; i++) spawnBerry(state);
  return state;
}

// Adds one berry at a random spot, keeping clear of both animals and the other berries.
function spawnBerry(state) {
  if (state.spawned >= TOTAL) return;
  // Each berry gets its own random numbers from the seed, so the state stays a plain object.
  const random = makeRandom((state.seed + Math.imul(state.spawned + 1, 0x9E3779B1)) >>> 0);
  const kind = Math.floor(random() * KINDS);
  let best = null, bestRoom = -Infinity;
  for (let tries = 0; tries < 30; tries++) {
    const x = 8 + random() * (FW - 16);
    const y = 10 + random() * (FH - 20);
    // "room" is how far this spot is beyond the distances we would like to keep.
    let room = Infinity;
    for (const p of state.players) room = Math.min(room, dist(x, y, p.x, p.y) - 30);
    for (const b of state.berries) room = Math.min(room, dist(x, y, b.x, b.y) - 14);
    if (room > bestRoom) { best = { x, y }; bestRoom = room; }
    if (room >= 0) break;
  }
  state.berries.push({ x: best.x, y: best.y, kind, age: 0 });
  state.spawned++;
}

export function step(state, inputs, dt) {
  if (state.over) return;
  const t = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0;

  // Swim toward each finger. A lifted finger still counts as the last place pointed at.
  state.players.forEach((p, i) => {
    const input = inputs && inputs[i];
    const r = radiusFor(p.count);
    if (input && Number.isFinite(input.x) && Number.isFinite(input.y)) {
      const speed = SPEED * (p.easy ? EASY_FACTOR : 1);
      moveToward(p, clamp(input.x, r, FW - r), clamp(input.y, r, FH - r), speed, t);
    }
    // Also after eating: a bigger animal must not poke over the edge.
    p.x = clamp(p.x, r, FW - r);
    p.y = clamp(p.y, r, FH - r);
  });

  for (const b of state.berries) b.age += t;
  eatBerries(state);

  // Count down the pauses; each one that finishes drops a new berry.
  state.waiting = state.waiting.map((n) => n - 1);
  while (state.waiting.length && state.waiting[0] <= 0) {
    state.waiting.shift();
    spawnBerry(state);
  }

  if (state.eaten.length >= TOTAL) {
    const [a, b] = state.players;
    state.over = true;
    state.winner = a.count === b.count ? -1 : a.count > b.count ? 0 : 1;
  }
}

function eatBerries(state) {
  state.berries = state.berries.filter((berry) => {
    // How deep each animal overlaps this berry (above 0 means touching).
    const [d0, d1] = state.players.map((p) => radiusFor(p.count) + BERRY_R - dist(p.x, p.y, berry.x, berry.y));
    if (d0 <= 0 && d1 <= 0) return true;
    // If both touch it, the closer one gets it; an exact draw takes turns.
    const who = d0 > d1 ? 0 : d1 > d0 ? 1 : state.eaten.length % 2;
    state.players[who].count++;
    state.eaten += who;
    if (state.spawned < TOTAL) state.waiting.push(PAUSE_STEPS);
    return false;
  });
}

// ---------- network ----------

const round2 = (v) => Math.round(v * 100) / 100;

export function snapshot(state) {
  return {
    p: state.players.map((p) => [round2(p.x), round2(p.y)]),
    c: state.players.map((p) => p.count),
    b: state.berries.map((b) => [round2(b.x), round2(b.y), b.kind, round2(b.age)]),
    e: state.eaten,
    o: state.over,
    w: state.winner,
  };
}

// Is `a` an array of exactly n finite numbers?
const numbers = (a, n) => Array.isArray(a) && a.length === n && a.every((v) => Number.isFinite(v));

// A snapshot is used only if every part of it makes sense; otherwise it is ignored.
function validSnapshot(s) {
  if (!s || typeof s !== 'object') return false;
  if (!Array.isArray(s.p) || s.p.length !== 2 || !s.p.every((p) => numbers(p, 2))) return false;
  if (typeof s.e !== 'string' || s.e.length > TOTAL || !/^[01]*$/.test(s.e)) return false;
  const ones = s.e.split('1').length - 1;
  if (!numbers(s.c, 2) || s.c[0] !== s.e.length - ones || s.c[1] !== ones) return false;
  if (!Array.isArray(s.b) || s.b.length > ON_POND) return false;
  if (!s.b.every((b) => numbers(b, 4) && (b[2] === 0 || b[2] === 1 || b[2] === 2) && b[3] >= 0)) return false;
  return typeof s.o === 'boolean' && (s.w === -1 || s.w === 0 || s.w === 1);
}

export function applySnapshot(state, snap) {
  if (!validSnapshot(snap)) return;
  state.players.forEach((p, i) => {
    p.x = clamp(snap.p[i][0], 0, FW);
    p.y = clamp(snap.p[i][1], 0, FH);
    p.count = snap.c[i];
  });
  state.berries = snap.b.map(([x, y, kind, age]) => ({ x: clamp(x, 0, FW), y: clamp(y, 0, FH), kind, age }));
  state.eaten = snap.e;
  state.over = snap.o;
  state.winner = snap.w;
}

// ---------- input and computer player ----------

// Where the pond sits on screen. draw() and toInput() must agree, so both use this.
function layout(w, h) {
  const fit = fitField(w, h - HUD, FW, FH, 4);
  return { scale: fit.scale, ox: fit.ox, oy: fit.oy + HUD };
}

export function toInput(px, py, w, h, me) {
  const { scale, ox, oy } = layout(w, h); // both players see the pond the same way up
  const x = (px - ox) / scale, y = (py - oy) / scale;
  return {
    x: Number.isFinite(x) ? clamp(x, 0, FW) : FW / 2,
    y: Number.isFinite(y) ? clamp(y, 0, FH) : FH / 2,
    down: true,
  };
}

// The computer player is deliberately easy to beat: it takes a moment to notice a new berry,
// wobbles off course, and paddles slower than a person can.
export function bot(state, me, time) {
  const p = state.players[me];
  const t = Number.isFinite(time) ? time : 0;
  let target = null, best = Infinity;
  for (const b of state.berries) {
    const d = dist(p.x, p.y, b.x, b.y);
    if (b.age >= 0.8 && d < best) { target = b; best = d; }
  }
  if (!target) return { x: p.x, y: p.y, down: true };

  const aim = { x: p.x, y: p.y };
  const ax = target.x + 5 * Math.sin(t * 1.3 + me);
  const ay = target.y + 5 * Math.cos(t * 0.9 + me);
  // Ask for a point only a short way ahead, so step() moves it at 65% of full speed.
  moveToward(aim, ax, ay, SPEED * 0.65, 1 / STEP_HZ);
  return { x: clamp(aim.x, 0, FW), y: clamp(aim.y, 0, FH), down: true };
}

// ---------- drawing ----------

// Lily pads and reeds: decoration only, placed from the seed so both screens match.
function makeDecor(seed) {
  const random = makeRandom((seed ^ 0x5EED) >>> 0);
  const pads = [], reeds = [];
  for (let i = 0; i < 6; i++) {
    pads.push({ x: 8 + random() * 84, y: 10 + random() * 140, r: 4 + random() * 4, a: random() * Math.PI * 2 });
  }
  // Reeds stay along the left and right banks, out of the way.
  for (let i = 0; i < 8; i++) {
    reeds.push({ x: i % 2 ? 2 + random() * 4 : 94 + random() * 4, y: 14 + random() * 140, h: 7 + random() * 6 });
  }
  return { pads, reeds };
}

function circle(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function drawDecor(ctx, decor) {
  for (const pad of decor.pads) {
    // A round leaf with a notch cut out.
    ctx.globalAlpha = 0.6; // faded, so pads are not mistaken for things to collect
    ctx.fillStyle = POND.pad;
    ctx.beginPath();
    ctx.moveTo(pad.x, pad.y);
    ctx.arc(pad.x, pad.y, pad.r, pad.a + 0.35, pad.a + Math.PI * 2 - 0.35);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.strokeStyle = POND.padDark;
  ctx.lineWidth = 0.9;
  ctx.lineCap = 'round';
  for (const reed of decor.reeds) {
    ctx.beginPath();
    ctx.moveTo(reed.x, reed.y);
    ctx.lineTo(reed.x, reed.y - reed.h);
    ctx.moveTo(reed.x, reed.y);
    ctx.lineTo(reed.x + 2, reed.y - reed.h * 0.7);
    ctx.stroke();
    ctx.fillStyle = '#8a5a2b'; // cattail head
    ctx.fillRect(reed.x - 0.9, reed.y - reed.h, 1.8, 3.5);
  }
}

// One berry of radius r centered at (x, y).
function drawBerry(ctx, kind, x, y, r) {
  if (kind === 0) {          // strawberry: pointed bottom, seeds, leaves
    ctx.fillStyle = '#e8364f';
    ctx.beginPath();
    ctx.moveTo(x, y + r * 1.15);
    ctx.bezierCurveTo(x - r * 1.5, y, x - r, y - r, x, y - r * 0.6);
    ctx.bezierCurveTo(x + r, y - r, x + r * 1.5, y, x, y + r * 1.15);
    ctx.fill();
    for (const [sx, sy] of [[-0.45, 0], [0.45, 0], [0, 0.45]]) circle(ctx, x + sx * r, y + sy * r, r * 0.12, '#ffe27a');
    ctx.fillStyle = POND.padDark;
    ctx.beginPath();
    ctx.moveTo(x - r * 0.8, y - r * 0.8);
    ctx.lineTo(x, y - r * 0.35);
    ctx.lineTo(x + r * 0.8, y - r * 0.8);
    ctx.lineTo(x, y - r * 1.15);
    ctx.fill();
  } else if (kind === 1) {   // blueberry: one round berry with a little crown
    circle(ctx, x, y, r, '#3447b5');
    circle(ctx, x - r * 0.35, y - r * 0.35, r * 0.25, '#8fa0f0');
    circle(ctx, x + r * 0.1, y - r * 0.55, r * 0.22, '#1d2766');
  } else {                   // raspberry: a bunch of small bumps
    for (const [bx, by] of [[-0.5, -0.35], [0.5, -0.35], [0, -0.45], [-0.45, 0.3], [0.45, 0.3], [0, 0.65], [0, 0.1]]) {
      circle(ctx, x + bx * r, y + by * r, r * 0.48, '#c2246f');
      circle(ctx, x + bx * r - r * 0.12, y + by * r - r * 0.12, r * 0.13, '#f590c0');
    }
    circle(ctx, x, y - r, r * 0.25, POND.padDark);
  }
}

// The row of 20 berries along the top: empty outlines that fill with the eater's color and pattern.
function drawProgress(ctx, w, eaten) {
  const gap = Math.min((w - 12) / TOTAL, 24);
  const r = gap * 0.42;
  const left = (w - gap * TOTAL) / 2 + gap / 2;
  const y = HUD - 16;        // low in the strip, so a corner button stays clear of it
  ctx.lineCap = 'round';
  for (let i = 0; i < TOTAL; i++) {
    const x = left + i * gap;
    const who = eaten[i];
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    if (who !== undefined) {
      ctx.fillStyle = PLAYER_COLORS[who];
      ctx.fill();
    }
    ctx.strokeStyle = who === undefined ? '#ffffff' : PLAYER_LIGHT[who];
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.beginPath();         // stem, so the circle reads as a berry
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r * 0.5, y - r * 1.5);
    ctx.stroke();
    if (who === '0') circle(ctx, x, y, r * 0.4, '#ffffff');       // player 0: a dot
    if (who === '1') {                                            // player 1: a stripe
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = r * 0.5;
      ctx.beginPath();
      ctx.moveTo(x - r * 0.55, y + r * 0.55);
      ctx.lineTo(x + r * 0.55, y - r * 0.55);
      ctx.stroke();
    }
  }
}

// Moves the on-screen positions smoothly toward the latest known ones.
function updateView(state, time) {
  if (!state.view) {
    state.view = { time, players: state.players.map((p) => ({ x: p.x, y: p.y, flip: false })) };
  }
  const view = state.view;
  const k = 1 - Math.exp(-18 * clamp(time - view.time, 0, 0.1));
  view.time = time;
  view.players.forEach((v, i) => {
    const p = state.players[i];
    if (Math.abs(p.x - v.x) > 0.5) v.flip = p.x < v.x; // face the way it is swimming
    v.x = lerp(v.x, p.x, k);
    v.y = lerp(v.y, p.y, k);
  });
  return view;
}

export function draw(ctx, w, h, state, me, time, localInput) {
  const { scale, ox, oy } = layout(w, h);
  ctx.fillStyle = POND.deep;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);
  ctx.fillStyle = POND.water; // the part the animals can swim in
  ctx.fillRect(0, 0, FW, FH);
  drawDecor(ctx, state.decor);

  for (const b of state.berries) {
    if (b.age < 0.6) {       // splash ring where the berry plopped in
      ctx.strokeStyle = POND.light;
      ctx.globalAlpha = 1 - b.age / 0.6;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(b.x, b.y, BERRY_R + b.age * 14, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    const pop = Math.min(1, 0.4 + b.age * 3); // grows as it surfaces
    drawBerry(ctx, b.kind, b.x, b.y + Math.sin(time * 2 + b.x) * 0.4, BERRY_R * pop);
  }
  ctx.restore();

  const view = updateView(state, time);
  state.players.forEach((p, i) => {
    const v = view.players[i];
    const hop = state.over ? Math.abs(Math.sin(time * 5 + i)) * 3 : 0; // both dance at the end
    drawAnimal(ctx, p.animal, ox + v.x * scale, oy + (v.y - hop) * scale, radiusFor(p.count) * scale, {
      player: i,
      round: Math.min(p.count / TOTAL, 1),
      crown: state.over && (state.winner === i || state.winner === -1), // a tie crowns both
      bob: time,
      flip: v.flip,
    });
  });

  drawProgress(ctx, w, state.eaten);
}

// A little pile of berries on pond blue.
export function drawCard(ctx, size) {
  ctx.fillStyle = POND.water;
  ctx.fillRect(0, 0, size, size);
  circle(ctx, size * 0.5, size * 0.72, size * 0.34, POND.pad);
  const r = size * 0.15;
  drawBerry(ctx, 1, size * 0.33, size * 0.64, r);
  drawBerry(ctx, 2, size * 0.67, size * 0.64, r);
  drawBerry(ctx, 0, size * 0.5, size * 0.4, r * 1.15);
}
