// Berry Gobble: two animals swim around one pond and race to eat berries.
// The round ends when the 20th berry is eaten; the higher score wins. An ordinary berry is worth 1,
// and a lucky golden berry 3. In together mode both players are a team against a clumsy crab.
// See docs/architecture.md for what each exported function must do.
import {
  clamp, lerp, dist, makeRandom, moveToward, fitField, PLAYER_COLORS, PLAYER_LIGHT, POND,
  CRAB_COLOR, CRAB_LIGHT, TIE, TEAM_WON, CRAB_WON, catchUp, CATCH_UP_SPEED, CATCH_UP_SIZE,
} from './common.js';
import { STEP_HZ } from '../config.js';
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
const HUD = 92;              // pixels kept above the pond for the progress row and the exit button
const END = 38;              // pixels at each end of that row for a head and its score bar

const GOLD_WORTH = 3;
const MAX_GOLD = 3;          // golden berries in one round, at most
const MAX_SCORE = TOTAL + MAX_GOLD * (GOLD_WORTH - 1);
const EVENT_STEPS = STEP_HZ; // eat events are remembered for one second
const MAX_EVENTS = 8;
const CRAB = 2;              // the crab's digit in `eaten` and in events (players are 0 and 1)
const HELP_GAP = 4;          // points behind at which catch-up help is strongest
const EASE_SECONDS = 1;      // catch-up help arrives and leaves over this long, so nothing snaps

// The crab is slow and clumsy on purpose.
const CRAB_SPEED = SPEED * 0.45;
const CRAB_R = BASE_R + 1.5;  // a wide crab: a bit more reach makes up for being slow
const CRAB_NOTICE = 0.3;     // seconds before it reacts to a new target
const CRAB_PARTY = 1;        // seconds it celebrates after eating
const CRAB_ZIG_STEPS = 12;   // steps before the sideways walk switches side
const CRAB_ZIG = 0.7;        // radians off the straight line
const CRAB_LOST_EVERY = 150; // every so many steps...
const CRAB_LOST_FOR = 15;    // ...it scuttles the wrong way for this many

// ---------- rules ----------

const radiusFor = (score) => BASE_R + GROW_R * Math.min(score / TOTAL, 1);

// Which plopped-in berries are golden (by spawn number), picked from the seed. Never one of the
// first three, so it is always a surprise arriving, with at least 4 ordinary ones in between.
function goldenSpawns(seed) {
  const random = makeRandom((seed ^ 0x601D) >>> 0);
  const list = [];
  let n = ON_POND + Math.floor(random() * 4);
  while (n < TOTAL && list.length < MAX_GOLD) {
    list.push(n);
    n += 5 + Math.floor(random() * 4);
  }
  return list;
}

// Each side's score and berry count, worked out from the record of who ate what.
function tally(state) {
  const sides = state.crab ? [...state.players, state.crab] : state.players;
  for (const side of sides) { side.count = 0; side.score = 0; }
  for (let i = 0; i < state.eaten.length; i++) {
    const side = sides[state.eaten[i]];
    side.count++;
    side.score += state.gold[i] === '1' ? GOLD_WORTH : 1;
  }
}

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
      count: 0,                // berries eaten
      score: 0,                // golden berries count three times
    })),
    team: !!opts.team,
    catchUp: helpable(opts.catchUp),
    help: [0, 0],              // catch-up help each side has right now, 0 to 1
    crab: null,
    berries: [],
    eaten: '',                 // who ate each berry, in order, e.g. '0110' (2 is the crab)
    gold: '',                  // same length: '1' where that berry was golden
    goldSpawns: goldenSpawns(seed),
    step: 0,                   // steps run so far
    events: [],                // recent things to cheer about, only used for drawing
    spawned: 0,
    waiting: [],               // steps left before each replacement berry arrives
    decor: makeDecor(seed),
    view: null,                // smoothed positions, only used by draw()
  };
  if (state.team) {
    // aim: which berry it is after; think, rest: seconds left noticing or celebrating.
    state.crab = { x: FW / 2, y: FH / 2, count: 0, score: 0, aim: -1, think: 0, rest: 0 };
  }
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
    if (state.crab) room = Math.min(room, dist(x, y, state.crab.x, state.crab.y) - 12);
    for (const b of state.berries) room = Math.min(room, dist(x, y, b.x, b.y) - 14);
    if (room > bestRoom) { best = { x, y }; bestRoom = room; }
    if (room >= 0) break;
  }
  const golden = state.goldSpawns.includes(state.spawned);
  state.berries.push({ x: best.x, y: best.y, kind, age: 0, golden, n: state.spawned });
  state.spawned++;
}

export function step(state, inputs, dt) {
  if (state.over) return;
  const t = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0;
  state.step++;
  while (state.events.length && state.step - state.events[0].step >= EVENT_STEPS) state.events.shift();

  easeHelp(state, state.players.map((p) => p.score), HELP_GAP, t);

  // Swim toward each finger. A lifted finger still counts as the last place pointed at.
  state.players.forEach((p, i) => {
    const input = inputs && inputs[i];
    const r = radiusFor(p.score);
    if (input && Number.isFinite(input.x) && Number.isFinite(input.y)) {
      const speed = SPEED * (1 + CATCH_UP_SPEED * state.help[i]);
      moveToward(p, clamp(input.x, r, FW - r), clamp(input.y, r, FH - r), speed, t);
    }
    // Also after eating: a bigger animal must not poke over the edge.
    p.x = clamp(p.x, r, FW - r);
    p.y = clamp(p.y, r, FH - r);
  });

  for (const b of state.berries) b.age += t;
  if (state.crab) moveCrab(state, t);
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
    if (state.crab) state.winner = a.score + b.score >= state.crab.score ? TEAM_WON : CRAB_WON;
    else state.winner = a.score === b.score ? TIE : a.score > b.score ? 0 : 1;
  }
}

// The crab walks sideways toward one berry at a time. Everything it does comes from the state and
// the step count, so the same round always plays out the same way.
function moveCrab(state, t) {
  const crab = state.crab;
  if (crab.rest > 0) { crab.rest -= t; return; } // busy celebrating

  // It sticks with its berry until that one is gone, even if a nearer one plops in.
  let target = state.berries.find((b) => b.n === crab.aim);
  if (!target) {
    let best = Infinity;
    for (const b of state.berries) {
      const d = dist(crab.x, crab.y, b.x, b.y);
      if (!b.golden && d < best) { target = b; best = d; }
    }
    if (!target) return;
    crab.aim = target.n;
    crab.think = CRAB_NOTICE;
  }
  if (crab.think > 0) { crab.think -= t; return; }

  const d = dist(crab.x, crab.y, target.x, target.y);
  let angle = Math.atan2(target.y - crab.y, target.x - crab.x);
  // Zigzag, but walk straight at the end so it does not circle the berry.
  if (d > 12) angle += Math.floor(state.step / CRAB_ZIG_STEPS) % 2 ? CRAB_ZIG : -CRAB_ZIG;
  if ((state.step + state.seed % CRAB_LOST_EVERY) % CRAB_LOST_EVERY < CRAB_LOST_FOR) angle += Math.PI;
  crab.x += Math.cos(angle) * CRAB_SPEED * t;
  crab.y += Math.sin(angle) * CRAB_SPEED * t;

  // Golden berries are not for crabs: it scuttles around them.
  const keep = CRAB_R + BERRY_R + 1;
  for (const b of state.berries) {
    const gap = dist(crab.x, crab.y, b.x, b.y);
    if (!b.golden || gap >= keep) continue;
    const away = gap > 0 ? Math.atan2(crab.y - b.y, crab.x - b.x) : 0;
    const around = away + 0.25; // a little sideways too, so it does not get stuck behind it
    crab.x = b.x + Math.cos(around) * keep;
    crab.y = b.y + Math.sin(around) * keep;
  }
  crab.x = clamp(crab.x, CRAB_R, FW - CRAB_R);
  crab.y = clamp(crab.y, CRAB_R, FH - CRAB_R);
}

function eatBerries(state) {
  state.berries = state.berries.filter((berry) => {
    // How deep each animal overlaps this berry (above 0 means touching).
    const [d0, d1] = state.players.map((p, i) => (radiusFor(p.score) + BERRY_R) * (1 + CATCH_UP_SIZE * state.help[i])
      - dist(p.x, p.y, berry.x, berry.y));
    let who;
    if (d0 > 0 || d1 > 0) {
      // If both touch it, the closer one gets it; an exact draw takes turns.
      who = d0 > d1 ? 0 : d1 > d0 ? 1 : state.eaten.length % 2;
    } else {
      // The crab only gets what neither player is touching.
      const crab = state.crab;
      if (!crab || berry.golden || dist(crab.x, crab.y, berry.x, berry.y) >= CRAB_R + BERRY_R) return true;
      who = CRAB;
      crab.rest = CRAB_PARTY;
    }
    state.eaten += who;
    state.gold += berry.golden ? '1' : '0';
    state.events.push({
      kind: 'eat', who, x: berry.x, y: berry.y, golden: berry.golden, berry: berry.kind, step: state.step,
    });
    if (state.events.length > MAX_EVENTS) state.events.shift();
    tally(state);
    if (state.spawned < TOTAL) state.waiting.push(PAUSE_STEPS);
    return false;
  });
}

// ---------- network ----------

const round2 = (v) => Math.round(v * 100) / 100;

export function snapshot(state) {
  const snap = {
    t: state.team,
    n: state.step,
    p: state.players.map((p) => [round2(p.x), round2(p.y)]),
    c: state.players.map((p) => p.count),
    b: state.berries.map((b) => [round2(b.x), round2(b.y), b.kind, round2(b.age), b.golden ? 1 : 0]),
    e: state.eaten,
    g: state.gold, // scores are worked out from e and g
    v: state.events.map((v) => [v.who, round2(v.x), round2(v.y), v.golden ? 1 : 0, v.berry, v.step]),
    o: state.over,
    w: state.winner,
    h: state.help.map(round2),
  };
  if (state.crab) snap.k = [round2(state.crab.x), round2(state.crab.y)];
  return snap;
}

// Is `a` an array of exactly n finite numbers?
const numbers = (a, n) => Array.isArray(a) && a.length === n && a.every((v) => Number.isFinite(v));
const isFlag = (v) => v === 0 || v === 1;
const isKind = (v) => v === 0 || v === 1 || v === 2;

// A snapshot is used only if every part of it makes sense; otherwise it is ignored.
function validSnapshot(s, team) {
  if (!s || typeof s !== 'object' || s.t !== team) return false;
  if (!Number.isInteger(s.n) || s.n < 0) return false;
  if (!Array.isArray(s.p) || s.p.length !== 2 || !s.p.every((p) => numbers(p, 2))) return false;
  if (team ? !numbers(s.k, 2) : s.k !== undefined) return false;
  if (!numbers(s.h, 2)) return false;

  if (typeof s.e !== 'string' || s.e.length > TOTAL || !(team ? /^[012]*$/ : /^[01]*$/).test(s.e)) return false;
  if (typeof s.g !== 'string' || s.g.length !== s.e.length || !/^[01]*$/.test(s.g)) return false;
  if ([...s.g].some((g, i) => g === '1' && s.e[i] === '2')) return false; // crabs never eat gold
  const ate = (who) => s.e.split(who).length - 1;
  if (!numbers(s.c, 2) || s.c[0] !== ate('0') || s.c[1] !== ate('1')) return false;

  if (!Array.isArray(s.b) || s.b.length > ON_POND) return false;
  if (!s.b.every((b) => numbers(b, 5) && isKind(b[2]) && b[3] >= 0 && isFlag(b[4]))) return false;
  if (s.g.split('1').length - 1 + s.b.filter((b) => b[4] === 1).length > MAX_GOLD) return false;

  if (!Array.isArray(s.v) || s.v.length > MAX_EVENTS) return false;
  if (!s.v.every((v) => numbers(v, 6)
    && (v[0] === 0 || v[0] === 1 || (team && v[0] === CRAB))
    && isFlag(v[3]) && !(v[0] === CRAB && v[3] === 1) && isKind(v[4])
    && Number.isInteger(v[5]) && v[5] >= 0 && v[5] <= s.n)) return false;

  const winners = team ? [TIE, TEAM_WON, CRAB_WON] : [TIE, 0, 1];
  return typeof s.o === 'boolean' && winners.includes(s.w);
}

export function applySnapshot(state, snap) {
  if (!validSnapshot(snap, state.team)) return;
  state.players.forEach((p, i) => {
    p.x = clamp(snap.p[i][0], 0, FW);
    p.y = clamp(snap.p[i][1], 0, FH);
  });
  if (state.crab) {
    state.crab.x = clamp(snap.k[0], 0, FW);
    state.crab.y = clamp(snap.k[1], 0, FH);
  }
  state.step = snap.n;
  state.berries = snap.b.map(([x, y, kind, age, golden]) => (
    { x: clamp(x, 0, FW), y: clamp(y, 0, FH), kind, age, golden: golden === 1 }
  ));
  state.eaten = snap.e;
  state.gold = snap.g;
  tally(state);
  state.events = snap.v.map(([who, x, y, golden, berry, step]) => (
    { kind: 'eat', who, x: clamp(x, 0, FW), y: clamp(y, 0, FH), golden: golden === 1, berry, step }
  ));
  state.over = snap.o;
  state.winner = snap.w;
  state.help = snap.h.map((v) => clamp(v, 0, 1));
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
// `level` is 'easy', 'medium' or 'hard' (anything else means medium): how soon it notices a
// berry, how fast it swims and how straight it aims.
const BOT_SKILL = {
  easy: { notice: 1.6, speed: 0.42, wobble: 8 },
  medium: { notice: 0.8, speed: 0.65, wobble: 5 },
  hard: { notice: 0.3, speed: 0.95, wobble: 2 },
};

export function bot(state, me, time, level) {
  const skill = BOT_SKILL[level] || BOT_SKILL.medium;
  const p = state.players[me];
  const t = Number.isFinite(time) ? time : 0;
  let target = null, best = Infinity;
  for (const b of state.berries) {
    const d = dist(p.x, p.y, b.x, b.y);
    if (b.age >= skill.notice && d < best) { target = b; best = d; }
  }
  if (!target) return { x: p.x, y: p.y, down: true };

  const aim = { x: p.x, y: p.y };
  const ax = target.x + skill.wobble * Math.sin(t * 1.3 + me);
  const ay = target.y + skill.wobble * Math.cos(t * 0.9 + me);
  // Ask for a point only a short way ahead, so step() moves it at part of full speed.
  moveToward(aim, ax, ay, SPEED * skill.speed, 1 / STEP_HZ);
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

// A star path with `points` tips; `inner` is how deep the notches go (0..1).
function starPath(ctx, x, y, r, points, inner, turn = 0) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = turn - Math.PI / 2 + (i * Math.PI) / points;
    const d = i % 2 ? r * inner : r;
    ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
  }
  ctx.closePath();
}

function star(ctx, x, y, r, color, points = 5, inner = 0.5, turn = 0) {
  ctx.fillStyle = color;
  starPath(ctx, x, y, r, points, inner, turn);
  ctx.fill();
}

// The lucky berry: bigger, star shaped, glowing, with sparkles turning around it.
function drawGolden(ctx, x, y, r, time) {
  ctx.globalAlpha = 0.25;
  circle(ctx, x, y, r * 2.1 + Math.sin(time * 4) * 0.5, '#fff3a0');
  circle(ctx, x, y, r * 1.6, '#fff3a0');
  ctx.globalAlpha = 1;
  star(ctx, x, y, r * 1.35, '#ffcf2e', 5, 0.62);
  ctx.strokeStyle = '#9a6a00';
  ctx.lineWidth = r * 0.16;
  ctx.stroke();
  circle(ctx, x - r * 0.25, y - r * 0.2, r * 0.22, '#fff8d0');
  for (let i = 0; i < 3; i++) {
    const a = time * 2.2 + (i * Math.PI * 2) / 3;
    star(ctx, x + Math.cos(a) * r * 1.9, y + Math.sin(a) * r * 1.9, r * 0.55, '#ffffff', 4, 0.3);
  }
}

// How long ago (seconds) an event happened. The guest hears about steps in jumps, so the time
// since the last new step is added to keep the effects moving smoothly.
const ageOf = (state, view, event, time) =>
  (state.step - event.step) / STEP_HZ + clamp(time - view.stepAt, 0, 0.1);

// Crumbs and a berry (or three golden stars) popping up where something was eaten.
function drawCheers(ctx, state, view, time) {
  for (const e of state.events) {
    const age = ageOf(state, view, e, time);
    if (age < 0 || age >= 0.9) continue;
    ctx.globalAlpha = clamp((0.9 - age) * 2.5, 0, 1);
    const color = e.golden ? '#ffd84d' : ['#ff5a70', '#5066e0', '#e04590'][e.berry];
    const spread = 4 + 18 * Math.min(age, 0.5);
    const crumbs = e.golden ? 12 : 8;
    for (let i = 0; i < crumbs; i++) {
      const a = (i / crumbs) * Math.PI * 2 + e.step;
      circle(ctx, e.x + Math.cos(a) * spread, e.y + Math.sin(a) * spread, i % 2 ? 0.8 : 1.3, i % 3 ? color : '#ffffff');
    }
    const rise = 8 + age * 16;
    if (e.golden) {
      for (const side of [-1, 0, 1]) {
        star(ctx, e.x + side * (5 + age * 10), e.y - rise - (side ? 0 : 4), 4, '#ffd84d');
        ctx.strokeStyle = '#9a6a00';
        ctx.lineWidth = 0.6;
        ctx.stroke();
      }
    } else {
      circle(ctx, e.x, e.y - rise, 4.6, '#ffffff'); // a white bubble so the icon shows on water
      drawBerry(ctx, e.berry, e.x, e.y - rise, 3);
    }
    ctx.globalAlpha = 1;
  }
}

// The splash where a berry plopped in: two rings and some droplets.
function drawSplash(ctx, b) {
  if (b.age >= 0.7) return;
  const k = b.age / 0.7;
  ctx.globalAlpha = 1 - k;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.2;
  for (const ring of [1, 0.55]) {
    ctx.beginPath();
    ctx.arc(b.x, b.y, BERRY_R + k * 14 * ring, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + b.x;
    const d = BERRY_R + k * 11;
    const hop = Math.sin(k * Math.PI) * 4; // up and back down
    circle(ctx, b.x + Math.cos(a) * d, b.y + Math.sin(a) * d - hop, 1.1, '#dff4ff');
  }
  ctx.globalAlpha = 1;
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

// One swimmer on screen. Just after eating it squashes, stretches and grins.
function drawSwimmer(ctx, animal, x, y, r, opts, ateAgo) {
  const chewing = ateAgo < 0.6;
  const squash = chewing ? Math.sin(ateAgo * 22) * 0.22 * (1 - ateAgo / 0.6) : 0;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1 + squash, 1 - squash);
  drawAnimal(ctx, animal, 0, 0, r, opts);
  if (chewing) {             // a big open grin
    ctx.fillStyle = '#7a1f2b';
    ctx.beginPath();
    ctx.arc(0, r * 0.12, r * 0.3, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1, r * 0.07);
    ctx.stroke();
  }
  ctx.restore();
}

// One slot of the progress row. `who` is undefined while the berry is not eaten yet.
function drawSlot(ctx, x, y, r, who, golden) {
  const color = who === '2' ? CRAB_COLOR : PLAYER_COLORS[who];
  const light = who === '2' ? CRAB_LIGHT : PLAYER_LIGHT[who];
  if (golden) {              // golden berries leave a bigger star
    starPath(ctx, x, y, r * 1.6, 5, 0.6);
  } else {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
  }
  if (who !== undefined) {
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.strokeStyle = who === undefined ? '#ffffff' : golden ? '#ffd84d' : light;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  if (!golden) {
    ctx.beginPath();         // stem, so the circle reads as a berry
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r * 0.5, y - r * 1.5);
    ctx.stroke();
  }
  if (who === '0') circle(ctx, x, y, r * 0.4, '#ffffff');       // player 0: a dot
  if (who === '1' || who === '2') {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = r * 0.4;
    ctx.beginPath();
    if (who === '1') {       // player 1: a stripe
      ctx.moveTo(x - r * 0.55, y + r * 0.55);
      ctx.lineTo(x + r * 0.55, y - r * 0.55);
    } else {                 // the crab: a zigzag
      ctx.moveTo(x - r * 0.65, y + r * 0.2);
      ctx.lineTo(x - r * 0.22, y - r * 0.3);
      ctx.lineTo(x + r * 0.22, y + r * 0.3);
      ctx.lineTo(x + r * 0.65, y - r * 0.2);
    }
    ctx.stroke();
  }
}

// A score bar that grows upward. Team bars show both players' colors, one on top of the other.
function drawBar(ctx, x, bottom, parts) {
  const H = 26, W = 7;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.fillRect(x - W / 2, bottom - H, W, H);
  let top = bottom;
  for (const [score, color] of parts) {
    const h = (Math.min(score, MAX_SCORE) / MAX_SCORE) * H;
    ctx.fillStyle = color;
    ctx.fillRect(x - W / 2, top - h, W, h);
    top -= h;
  }
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1;
  ctx.strokeRect(x - W / 2, bottom - H, W, H);
}

// The row of 20 berries along the top, with each side's head and score bar at the two ends.
function drawProgress(ctx, w, state) {
  const gap = Math.min((w - END * 2 - 4) / TOTAL, 22);
  const r = gap * 0.42;
  const left = (w - gap * TOTAL) / 2 + gap / 2;
  const y = HUD - 20;        // low in the strip, so a corner button stays clear of it
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < TOTAL; i++) drawSlot(ctx, left + i * gap, y, r, state.eaten[i], state.gold[i] === '1');

  // The ends hug the row, so on a wide screen they do not drift into the corners.
  const lx = left - gap / 2 - END / 2, rx = w - lx;
  const [a, b] = state.players;
  if (state.crab) {
    drawAnimal(ctx, a.animal, lx - 5, y - 7, 9, { player: 0 });
    drawAnimal(ctx, b.animal, lx - 5, y + 9, 9, { player: 1 });
    drawBar(ctx, lx + 11, y + 14, [[a.score, PLAYER_COLORS[0]], [b.score, PLAYER_COLORS[1]]]);
    drawAnimal(ctx, 'crab', rx + 5, y, 11, {});
    drawBar(ctx, rx - 11, y + 14, [[state.crab.score, CRAB_COLOR]]);
  } else {
    drawAnimal(ctx, a.animal, lx - 5, y, 11, { player: 0 });
    drawBar(ctx, lx + 11, y + 14, [[a.score, PLAYER_COLORS[0]]]);
    drawAnimal(ctx, b.animal, rx + 5, y, 11, { player: 1 });
    drawBar(ctx, rx - 11, y + 14, [[b.score, PLAYER_COLORS[1]]]);
  }
}

// Moves the on-screen positions smoothly toward the latest known ones.
function updateView(state, time) {
  const swimmers = state.crab ? [...state.players, state.crab] : state.players;
  if (!state.view) {
    state.view = { time, step: state.step, stepAt: time, swimmers: swimmers.map((p) => ({ x: p.x, y: p.y, flip: false })) };
  }
  const view = state.view;
  const k = 1 - Math.exp(-18 * clamp(time - view.time, 0, 0.1));
  view.time = time;
  if (view.step !== state.step) { view.step = state.step; view.stepAt = time; }
  view.swimmers.forEach((v, i) => {
    const p = swimmers[i];
    if (Math.abs(p.x - v.x) > 0.5) v.flip = p.x < v.x; // face the way it is swimming
    v.x = lerp(v.x, p.x, k);
    v.y = lerp(v.y, p.y, k);
  });
  return view;
}

export function draw(ctx, w, h, state, me, time, localInput) {
  const { scale, ox, oy } = layout(w, h);
  const view = updateView(state, time);
  ctx.fillStyle = POND.deep;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);
  ctx.fillStyle = POND.water; // the part the animals can swim in
  ctx.fillRect(0, 0, FW, FH);
  drawDecor(ctx, state.decor);

  for (const b of state.berries) {
    drawSplash(ctx, b);
    const pop = Math.min(1, 0.4 + b.age * 3); // grows as it surfaces
    const y = b.y + Math.sin(time * 2 + b.x) * 0.4;
    if (b.golden) drawGolden(ctx, b.x, y, BERRY_R * 1.35 * pop, time);
    else drawBerry(ctx, b.kind, b.x, y, BERRY_R * pop);
  }
  ctx.restore();

  // Seconds since swimmer `who` last ate.
  const ateAgo = (who) => {
    let ago = Infinity;
    for (const e of state.events) if (e.who === who) ago = ageOf(state, view, e, time);
    return ago;
  };
  if (state.crab) {
    const v = view.swimmers[CRAB];
    const ago = ateAgo(CRAB);
    const hop = ago < CRAB_PARTY ? Math.abs(Math.sin(ago * 10)) * 4 : 0; // its little celebration
    drawSwimmer(ctx, 'crab', ox + v.x * scale, oy + (v.y - hop) * scale, CRAB_R * scale, { bob: time, flip: v.flip }, ago);
  }
  state.players.forEach((p, i) => {
    const v = view.swimmers[i];
    const hop = state.over ? Math.abs(Math.sin(time * 5 + i)) * 3 : 0; // both dance at the end
    const won = state.winner === i || state.winner === TIE || state.winner === TEAM_WON;
    drawSwimmer(ctx, p.animal, ox + v.x * scale, oy + (v.y - hop) * scale, radiusFor(p.score) * scale, {
      player: i,
      round: Math.min(p.score / TOTAL, 1),
      crown: state.over && won, // a tie or a team win crowns both
      bob: time,
      flip: v.flip,
    }, ateAgo(i));
    if (!state.over) {
      const r = radiusFor(p.score) * scale;
      drawHelp(ctx, ox + v.x * scale, oy + v.y * scale, r * 1.5, r * 0.28, i, state.help[i], time);
    }
  });

  // Cheers go on top, so the animal that just ate does not hide them.
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);
  drawCheers(ctx, state, view, time);
  ctx.restore();

  drawProgress(ctx, w, state);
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

// The final scores for the end screen: { players: [a, b], crab: number or null }.
export function finalScores(state) {
  tally(state);
  return { players: [state.players[0].score, state.players[1].score], crab: state.crab ? state.crab.score : null };
}
