// Lily Pad Hockey: air hockey for two screens. Each screen shows the whole table.
//
// The table is 100 units wide and 220 long. Player 0 owns y 110..220 (goal at y = 220) and
// player 1 owns y 0..110 (goal at y = 0). Each device draws its own player's goal at the bottom,
// so player 1's view is turned 180 degrees. The players can sit anywhere.
// Everything in the rules uses table coordinates; only toInput() and draw() care about turning.
//
// Now and then the lily pad grows giant for a few seconds (a lucky surprise). There is no sound,
// so hits, bounces and goals are recorded as short-lived "events" that draw() turns into cheering.

import {
  clamp, dist, makeRandom, moveToward, fitField, PLAYER_COLORS, PLAYER_LIGHT, POND,
  catchUp, CATCH_UP_SPEED, CATCH_UP_SIZE,
} from './common.js';
import { drawAnimal } from '../animals.js';

export const id = 'hockey';
export const snapEvery = 1;

const W = 100;             // table width
const L = 220;             // table length, short enough to fit a phone held upright
const MID = L / 2;         // the center line
const SERVE_GAP = MID / 2; // a served puck waits halfway between the center line and the goal
const HOME_GAP = 30;       // a resting paddle sits this far in front of its own goal
const TOP_STRIP = 60;      // screen pixels kept free for the app's exit button
const EDGE = 8;            // screen pixels around the table, so the walls are not cut off
const PUCK_R = 7;
const PADDLE_R = 11;
const PADDLE_SPEED = 260;  // units per second
const PUCK_SPEED = 170;
const GOAL_HALF = 22;      // the goal mouth is the middle 44 units of each end
const FRICTION = 0.25;     // share of speed lost each second, roughly
const WALL_BOUNCE = 0.9;
const WIN_SCORE = 5;
const HELP_GAP = 3;        // goals behind at which catch-up help is strongest
const EASE_SECONDS = 1;    // catch-up help arrives and leaves over this long, so nothing snaps
const PAUSE_TIME = 1.2;    // celebration after a goal
const STILL_SPEED = 6;     // slower than this counts as "nearly still"
const STILL_TIME = 3;
const NUDGE_SPEED = 25;
const NUDGE_ZONE = MID / 4; // only a puck this close to the center line gets nudged
const BOT_SPEED = 65;      // much slower than a finger, so the computer is beatable

const GIANT_SCALE = 2.2;   // how many times wider the giant pad is
const GIANT_TIME = 7;      // seconds, including growing and shrinking
const GIANT_FADE = 0.4;    // seconds to grow, and again to shrink
const FIRST_GIANT = [8, 14];  // seconds of play before the first one
const GIANT_EVERY = [14, 22]; // seconds of play from one to the next
const DRIFT_SPEED = 38;    // top speed of the gentle help toward whoever is behind (a hit is 170)
const DRIFT_IF_UNDER = 30; // a puck faster than this is left alone
const DRIFT_END_X = 10;    // the drift line meets the end wall here (or W minus this): beside the goal
const EVENT_KINDS = ['hit', 'wall', 'goal', 'giant'];
const EVENT_STEPS = 36;    // how long an event is remembered (about 1.2 seconds)
const MAX_EVENTS = 10;

const num = (v, fallback) => (Number.isFinite(v) ? v : fallback);
const paddleRadius = (state, i) => PADDLE_R * (1 + CATCH_UP_SIZE * state.help[i]);
const paddleSpeed = (state, i) => PADDLE_SPEED * (1 + CATCH_UP_SPEED * state.help[i]);
// +1 means "toward my own goal" is up the y axis (player 0), -1 is down (player 1).
const goalward = (i) => (i === 0 ? 1 : -1);

// Keeps a paddle center inside its own half.
function clampToHalf(i, x, y, r) {
  return {
    x: clamp(x, r, W - r),
    y: i === 0 ? clamp(y, MID + r, L - r) : clamp(y, r, MID - r),
  };
}

// The pad's radius right now. It depends only on how much of a giant spell is left, so the
// guest can work it out from that one number.
export function puckRadius(state) {
  const left = state.giant;
  if (!(left > 0)) return PUCK_R;
  const g = clamp(Math.min(left, GIANT_TIME - left) / GIANT_FADE, 0, 1);
  return PUCK_R * (1 + (GIANT_SCALE - 1) * g * g * (3 - 2 * g)); // eased, so it swells smoothly
}

// Remembers something that just happened, for the cheering. `gap` stops a puck that keeps
// touching the same thing from recording it over and over.
function record(state, kind, who, x, y, gap = 0) {
  const events = state.events;
  if (gap && events.some((e) => e.kind === kind && e.who === who && state.step - e.step < gap)) return;
  events.push({ kind, who, x: round(x), y: round(y), step: state.step });
  if (events.length > MAX_EVENTS) events.shift();
}

// ---------------------------------------------------------------- rules

// Which sides may get catch-up help. Anything but two booleans means both.
const helpable = (v) => (Array.isArray(v) && v.length === 2 && v.every((f) => typeof f === 'boolean')
  ? [v[0], v[1]] : [true, true]);

// Moves each side's help a little toward what the scores call for.
function easeHelp(state, scores, full, t) {
  const most = t / EASE_SECONDS;
  for (let i = 0; i < 2; i++) {
    const want = state.catchUp[i] ? catchUp(scores[i], scores[1 - i], full) : 0;
    state.help[i] += clamp(want - state.help[i], -most, most);
  }
}

export function create(opts) {
  const given = (opts && opts.players) || [];
  const players = [0, 1].map((i) => ({
    animal: (given[i] && given[i].animal) || (i === 0 ? 'frog' : 'duck'),
    easy: !!(given[i] && given[i].easy),
  }));
  const random = makeRandom(num(opts && opts.seed, 1));
  const firstSide = random() < 0.5 ? 0 : 1;
  // All the lucky-surprise times are drawn up front, so the state stays plain data.
  const between = ([lo, hi]) => lo + random() * (hi - lo);
  const giantGaps = Array.from({ length: 32 }, () => between(GIANT_EVERY));
  const nextGiant = between(FIRST_GIANT);
  return {
    players,
    step: 0,           // steps taken, used to age the events
    events: [],
    giant: 0,          // seconds left of the current giant spell
    played: 0,         // seconds the puck has been in play
    nextGiant,         // the value of `played` when the next spell starts
    giantCount: 0,
    giantGaps,
    puck: { x: W / 2, y: MID, vx: 0, vy: 0 },
    paddles: [
      { x: W / 2, y: L - HOME_GAP, vx: 0, vy: 0 },
      { x: W / 2, y: HOME_GAP, vx: 0, vy: 0 },
    ],
    scores: [0, 0],
    catchUp: helpable(opts && opts.catchUp),
    help: [0, 0],      // catch-up help each side has right now, 0 to 1
    pause: 0,
    scoredOn: -1,      // who was scored on last
    firstSide,         // where the very first nudge goes
    still: 0,          // how long the puck has been nearly still
    over: false,
    winner: -1,
    view: null,        // draw() keeps its smoothed positions here
  };
}

export function step(state, inputs, dt) {
  if (state.over || !Number.isFinite(dt) || dt <= 0) return;
  dt = Math.min(dt, 0.1);
  state.step += 1;
  while (state.events.length && state.step - state.events[0].step > EVENT_STEPS) state.events.shift();

  easeHelp(state, state.scores, HELP_GAP, dt);

  // Where each finger wants its paddle. No usable input means "stay put".
  const targets = [0, 1].map((i) => {
    const input = inputs && inputs[i];
    const p = state.paddles[i];
    if (!input || !Number.isFinite(input.x) || !Number.isFinite(input.y)) return { x: p.x, y: p.y };
    return clampToHalf(i, input.x, input.y, paddleRadius(state, i));
  });

  // Small sub-steps: in each one nothing moves farther than about 3 units, so a fast
  // paddle and a fast puck cannot jump past each other.
  const fastest = Math.max(paddleSpeed(state, 0), paddleSpeed(state, 1));
  const count = Math.max(1, Math.ceil((dt * (fastest + PUCK_SPEED)) / 3));
  const h = dt / count;

  if (state.pause > 0) {
    for (let n = 0; n < count; n++) movePaddles(state, targets, h);
    state.pause = Math.max(0, state.pause - dt);
    if (state.pause < 1e-9) { state.pause = 0; servePuck(state); }
    return;
  }

  tickGiant(state, dt);
  const r = puckRadius(state);
  for (let n = 0; n < count; n++) {
    movePaddles(state, targets, h);
    const puck = state.puck;
    puck.x += puck.vx * h;
    puck.y += puck.vy * h;
    for (let i = 0; i < 2; i++) hitPaddle(state, i, r);
    limitSpeed(puck);
    const scoredOn = walls(state, r);
    if (scoredOn >= 0) { goal(state, scoredOn); return; }
    // If a wall pinned the puck against a paddle, the paddle gives way, not the puck.
    for (let i = 0; i < 2; i++) backOff(state, i, r);
  }

  const slow = Math.exp(-FRICTION * dt);
  state.puck.vx *= slow;
  state.puck.vy *= slow;
  nudgeIfStuck(state, dt);
}

// Only called while the puck is in play, so goal pauses do not count toward the next spell.
function tickGiant(state, dt) {
  state.played += dt;
  state.giant = Math.max(0, state.giant - dt);
  if (state.played < state.nextGiant) return;
  state.giant = GIANT_TIME;
  state.nextGiant += state.giantGaps[state.giantCount % state.giantGaps.length];
  state.giantCount += 1;
  const [a, b] = state.scores;
  const behind = a === b ? -1 : a < b ? 0 : 1;
  record(state, 'giant', behind, state.puck.x, state.puck.y);
  if (behind >= 0) driftToward(state.puck, behind);
}

// A slow drift into the half of the player who is behind, so the easy hit is theirs. The line it
// follows meets their end wall beside the goal, and friction stops it well short of that.
function driftToward(puck, i) {
  const back = goalward(i);
  if (Math.hypot(puck.vx, puck.vy) >= DRIFT_IF_UNDER) return;
  if ((puck.y - MID) * back > 0) return; // already on their side
  const endX = puck.x < W / 2 ? DRIFT_END_X : W - DRIFT_END_X;
  const share = (MID + back * SERVE_GAP - puck.y) / ((i === 0 ? L : 0) - puck.y);
  const dx = (endX - puck.x) * share, dy = MID + back * SERVE_GAP - puck.y;
  const far = Math.hypot(dx, dy);
  // A puck launched at speed v slides about v / FRICTION, so this never carries it past the spot.
  const speed = Math.min(DRIFT_SPEED, far * FRICTION);
  puck.vx = (dx / far) * speed;
  puck.vy = (dy / far) * speed;
}

function movePaddles(state, targets, h) {
  for (let i = 0; i < 2; i++) {
    const p = state.paddles[i];
    const fromX = p.x, fromY = p.y;
    moveToward(p, targets[i].x, targets[i].y, paddleSpeed(state, i), h);
    p.vx = (p.x - fromX) / h;
    p.vy = (p.y - fromY) / h;
  }
}

function hitPaddle(state, i, r) {
  const puck = state.puck, p = state.paddles[i];
  const reach = r + paddleRadius(state, i);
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
  if (closing < -15) { // a real knock, not just resting against each other
    const edge = paddleRadius(state, i);
    record(state, 'hit', i, p.x + nx * edge, p.y + ny * edge, 6);
  }
}

function backOff(state, i, puckR) {
  const puck = state.puck, p = state.paddles[i];
  const r = paddleRadius(state, i);
  const reach = puckR + r;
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
// A puck only loses speed when it was heading into the wall: a pad that grows while resting
// against one is simply pushed back inside.
function walls(state, r) {
  const puck = state.puck;
  const bounced = (speed, x, y) => { if (speed > 15) record(state, 'wall', -1, x, y, 4); };
  if (puck.x < r) {
    puck.x = r;
    if (puck.vx < 0) { bounced(-puck.vx, 0, puck.y); puck.vx = -puck.vx * WALL_BOUNCE; }
  }
  if (puck.x > W - r) {
    puck.x = W - r;
    if (puck.vx > 0) { bounced(puck.vx, W, puck.y); puck.vx = -puck.vx * WALL_BOUNCE; }
  }
  // In a goal mouth the center can travel as far as a normal puck's before it counts,
  // whatever size the pad is, so a giant pad does not score from farther out.
  if (Math.abs(puck.x - W / 2) <= GOAL_HALF) {
    if (puck.y < PUCK_R) { puck.y = PUCK_R; return 1; }
    if (puck.y > L - PUCK_R) { puck.y = L - PUCK_R; return 0; }
    return -1;
  }
  if (puck.y < r) {
    puck.y = r;
    if (puck.vy < 0) { bounced(-puck.vy, puck.x, 0); puck.vy = -puck.vy * WALL_BOUNCE; }
  }
  if (puck.y > L - r) {
    puck.y = L - r;
    if (puck.vy > 0) { bounced(puck.vy, puck.x, L); puck.vy = -puck.vy * WALL_BOUNCE; }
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
  state.giant = 0;
  record(state, 'goal', scorer, state.puck.x, scoredOn === 0 ? L : 0);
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
  const y = MID + goalward(i) * SERVE_GAP;
  const p = state.paddles[i];
  const reach = PUCK_R + paddleRadius(state, i);
  const x = [W / 2, W / 4, (W * 3) / 4].find((spot) => dist(p.x, p.y, spot, y) > reach + 1) || W / 2;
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
    step: state.step,
    giant: round(state.giant),
    help: state.help.map(round),
    events: state.events.map((e) => ({ kind: e.kind, who: e.who, x: e.x, y: e.y, step: e.step })),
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
  if (Number.isFinite(snap.step) && snap.step >= 0) state.step = Math.floor(snap.step);
  if (Number.isFinite(snap.giant)) state.giant = clamp(snap.giant, 0, GIANT_TIME);
  if (numbers(snap.help, 2)) state.help = snap.help.map((v) => clamp(v, 0, 1));
  if (Array.isArray(snap.events)) {
    state.events = snap.events.slice(-MAX_EVENTS)
      .filter((e) => e && EVENT_KINDS.includes(e.kind) && [-1, 0, 1].includes(e.who)
        && [e.x, e.y, e.step].every(Number.isFinite))
      .map((e) => ({ kind: e.kind, who: e.who, x: clamp(e.x, 0, W), y: clamp(e.y, 0, L), step: Math.floor(e.step) }));
  }
}

// ---------------------------------------------------------------- input and computer player

// Where the whole table sits on a w x h screen. draw() and toInput() both use this, so a finger
// always lands exactly where the picture says it is.
function layout(w, h) {
  const fit = fitField(num(w, W), num(h, L) - TOP_STRIP, W, L, EDGE);
  const scale = fit.scale > 0 ? fit.scale : 1; // a tiny or unknown screen must not break drawing
  return { scale, ox: fit.ox, oy: fit.oy + TOP_STRIP };
}

export function toInput(px, py, w, h, me) {
  const { scale, ox, oy } = layout(w, h);
  const mine = me === 1 ? 1 : 0;
  // The finger on my screen: u across the table, v down from its top end.
  const u = clamp(num((px - ox) / scale, W / 2), 0, W);
  const v = clamp(num((py - oy) / scale, L - SERVE_GAP), 0, L);
  const x = mine ? W - u : u;
  const y = mine ? L - v : v;
  // A finger on the far half still means something: go as far as the center line.
  return { x, y: mine ? clamp(y, 0, MID) : clamp(y, MID, L), down: true };
}

// A gentle goalie. It only ever asks for a spot a little way from where it is, which keeps it slow.
// `level` is 'easy', 'medium' or 'hard' (anything else means medium): how fast the paddle moves
// and how far its aim sways.
const BOT_SKILL = {
  easy: { speed: 0.6, sway: 12 },
  medium: { speed: 1, sway: 7 },
  hard: { speed: 1.75, sway: 3 },
};

export function bot(state, me, time, level) {
  const skill = BOT_SKILL[level] || BOT_SKILL.medium;
  const i = me === 1 ? 1 : 0;
  const back = goalward(i);
  const p = state.paddles[i], puck = state.puck;
  const home = i === 0 ? L - HOME_GAP : HOME_GAP;
  const r = puckRadius(state);
  const extra = r - PUCK_R; // stand farther off a giant pad
  const mine = state.pause === 0 && (puck.y - MID) * back > -r;
  // A slow sway so its aim is never perfect.
  const sway = Math.sin(num(time, 0) * 1.7 + i) * skill.sway;
  let tx = W / 2 + (puck.x - W / 2) * 0.4 + sway;
  let ty = home;
  if (mine) {
    if ((puck.y - p.y) * back > 4) {
      // The puck got behind me: go around it instead of knocking it into my own goal.
      tx = puck.x + (puck.x < W / 2 ? 24 + extra : -24 - extra);
      ty = puck.y + back * (16 + extra);
    } else {
      tx = puck.x + sway * 0.6;
      ty = puck.y - back * 6;
    }
  }
  const want = clampToHalf(i, tx, ty, paddleRadius(state, i));
  const next = { x: p.x, y: p.y };
  // A touch keener on a giant pad, because it is such an inviting target.
  const speed = BOT_SPEED * skill.speed;
  moveToward(next, want.x, want.y, state.giant > 0 ? speed * 1.15 : speed, 1 / 30);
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

// The float ring. It is plain: the animal's own swim band carries the spots or stripes.
function drawRing(ctx, x, y, r, i) {
  circle(ctx, x, y, r, PLAYER_COLORS[i]);
  circle(ctx, x, y, r * 0.74, PLAYER_LIGHT[i]);
}

// Seconds since the newest event of a kind (by one player, if given), or Infinity.
function since(state, kind, who) {
  for (let k = state.events.length - 1; k >= 0; k--) {
    const e = state.events[k];
    if (e.kind === kind && (who === undefined || e.who === who)) return Math.max(0, state.step - e.step) / 30;
  }
  return Infinity;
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

// The animal squashes a little when it hits. Nothing else moves, to keep the table calm.
function drawPaddle(ctx, state, i, x, y, r, time) {
  drawRing(ctx, x, y, r, i);
  const hit = since(state, 'hit', i);
  const squash = hit < 0.3 ? Math.sin((hit / 0.3) * Math.PI) * 0.18 : 0;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1 + squash, 1 - squash);
  drawAnimal(ctx, state.players[i].animal, 0, 0, r * 0.7, { player: i, bob: time });
  ctx.restore();
  if (!state.over) drawHelp(ctx, x, y, r * 1.3, r * 0.22, i, state.help[i], time);
}

// A star with `points` tips, filled with the current fillStyle.
function star(ctx, x, y, r, points, turn) {
  ctx.beginPath();
  for (let k = 0; k < points * 2; k++) {
    const a = turn + (k * Math.PI) / points, d = k % 2 ? r * 0.45 : r;
    ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
  }
  ctx.closePath();
  ctx.fill();
}

// What a giant pad wears, so it is special by shape and not only by size: a flower in the
// middle. `grown` is 0 (normal size) to 1 (full size).
function drawBloom(ctx, x, y, r, grown) {
  if (grown <= 0) return;
  ctx.fillStyle = '#ff8fbd';
  for (let k = 0; k < 6; k++) {
    const a = (k * TAU) / 6;
    ctx.beginPath();
    ctx.ellipse(x + Math.cos(a) * r * 0.24 * grown, y + Math.sin(a) * r * 0.24 * grown,
      r * 0.26 * grown, r * 0.14 * grown, a, 0, TAU);
    ctx.fill();
  }
  circle(ctx, x, y, r * 0.17 * grown, '#ffe36e');
}

// The only effect on the table: a few stars out of the goal mouth after a goal.
function drawEvents(ctx, state, sx, sy, s, middle) {
  for (const e of state.events) {
    const age = (state.step - e.step) / 30;
    if (e.kind !== 'goal' || age < 0 || age >= 1.1 || (e.who !== 0 && e.who !== 1)) continue;
    drawStars(ctx, e.who, sx(e.x), sy(e.y), age / 1.1, sy(e.y) > middle ? -1 : 1, s);
    ctx.globalAlpha = 1;
  }
}

// A fan of stars out of a goal mouth, `up` being -1 or +1 (into the table). Each star carries
// its scorer's pattern: a spot for player 0, a short stripe for player 1.
function drawStars(ctx, i, x, y, t, up, s) {
  const out = 1 - (1 - t) * (1 - t); // quick at first, then slowing
  ctx.globalAlpha = Math.min(1, (1 - t) * 2);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.3 * s;
  for (let k = 0; k < 6; k++) {
    const a = ((k + 0.5) / 6) * Math.PI;
    const far = (20 + (k % 2) * 14) * out * s;
    const px = x + Math.cos(a) * far, py = y + up * Math.sin(a) * far;
    const size = (5 + (k % 2) * 2) * s;
    ctx.fillStyle = PLAYER_COLORS[i];
    star(ctx, px, py, size, 5, k + t * 4);
    if (i === 0) {
      circle(ctx, px, py, size * 0.28, '#ffffff');
    } else {
      ctx.beginPath();
      ctx.moveTo(px - size * 0.35, py + size * 0.35);
      ctx.lineTo(px + size * 0.35, py - size * 0.35);
      ctx.stroke();
    }
  }
}

// Five dots in a column, starting at y and going `dir` (-1 up, +1 down). Filled ones are goals.
// A filled dot carries its player's spot or stripe.
function drawScore(ctx, i, score, x, y, size, dir, goalAge) {
  for (let k = 0; k < WIN_SCORE; k++) {
    const cy = y + dir * k * size * 2.7;
    // The dot that was just filled pops.
    const r = k === score - 1 && goalAge < 0.6 ? size * (1 + Math.sin((goalAge / 0.6) * Math.PI) * 0.9) : size;
    circle(ctx, x, cy, r, k < score ? PLAYER_COLORS[i] : POND.water);
    ctx.lineWidth = r * 0.3;
    ctx.strokeStyle = PLAYER_LIGHT[i];
    ctx.stroke();
    if (k >= score) continue;
    if (i === 0) {
      circle(ctx, x, cy, r * 0.35, '#ffffff');
    } else {
      ctx.beginPath();
      ctx.moveTo(x - r * 0.65, cy + r * 0.65);
      ctx.lineTo(x + r * 0.65, cy - r * 0.65);
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }
  }
}

// A goal mouth: a bar in its owner's color, with that player's spots or stripes.
// x, y is the bar's top left corner.
function drawGoal(ctx, i, x, y, width, height) {
  ctx.fillStyle = PLAYER_COLORS[i];
  ctx.fillRect(x, y, width, height);
  const gap = width / 8;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = height * 0.3;
  for (let k = 0; k < 8; k++) {
    const cx = x + (k + 0.5) * gap;
    if (i === 0) {
      circle(ctx, cx, y + height / 2, height * 0.28, '#ffffff');
    } else {
      ctx.beginPath();
      ctx.moveTo(cx - height * 0.35, y + height);
      ctx.lineTo(cx + height * 0.35, y);
      ctx.stroke();
    }
  }
}

// Where to draw the puck and the other player's paddle. Snapshots arrive in jumps, so each drawn
// position eases toward the true one.
function smooth(state, other, time) {
  const puck = state.puck, paddle = state.paddles[other];
  const old = state.view;
  const dt = old ? clamp(num(time - old.t, 0), 0, 0.1) : 0;
  const ease = 1 - Math.exp(-20 * dt);
  const view = { t: time, puck: { x: puck.x, y: puck.y }, paddle: { x: paddle.x, y: paddle.y } };
  if (!old) return (state.view = view);
  view.paddle.x = old.paddle.x + (paddle.x - old.paddle.x) * ease;
  view.paddle.y = old.paddle.y + (paddle.y - old.paddle.y) * ease;
  // The puck also keeps gliding at its own speed. After a jump (a serve) it snaps instead,
  // so the pad does not streak across the screen.
  if (state.pause === 0 && !state.over && dist(old.puck.x, old.puck.y, puck.x, puck.y) <= 25) {
    const x = old.puck.x + puck.vx * dt, y = old.puck.y + puck.vy * dt;
    const r = puckRadius(state);
    view.puck.x = clamp(x + (puck.x - x) * ease, r, W - r);
    view.puck.y = clamp(y + (puck.y - y) * ease, PUCK_R, L - PUCK_R);
  }
  return (state.view = view);
}

export function draw(ctx, w, h, state, me, time, localInput) {
  const mine = me === 1 ? 1 : 0;
  const other = 1 - mine;
  const { scale: s, ox, oy } = layout(w, h);
  // Table position to pixels on this screen (turned around for player 1).
  const sx = (x) => ox + (mine ? W - x : x) * s;
  const sy = (y) => oy + (mine ? L - y : y) * s;
  const left = ox, right = ox + W * s, top = oy, middle = oy + MID * s, bottom = oy + L * s;

  // Pond water all around, and a darker table.
  ctx.fillStyle = POND.water;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = POND.deep;
  ctx.fillRect(left, top, W * s, L * s);

  // Center line and circle.
  ctx.strokeStyle = POND.light;
  ctx.lineWidth = 2 * s;
  ctx.beginPath();
  ctx.moveTo(left, middle);
  ctx.lineTo(right, middle);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(ox + (W / 2) * s, middle, 16 * s, 0, TAU);
  ctx.stroke();

  // Walls, open at both goal mouths.
  const mouthL = ox + (W / 2 - GOAL_HALF) * s, mouthR = ox + (W / 2 + GOAL_HALF) * s;
  ctx.beginPath();
  for (const end of [top, bottom]) {
    ctx.moveTo(mouthL, end);
    ctx.lineTo(left, end);
    ctx.lineTo(left, middle);
    ctx.moveTo(mouthR, end);
    ctx.lineTo(right, end);
    ctx.lineTo(right, middle);
  }
  ctx.stroke();

  // My goal is at the bottom, the other player's at the top.
  drawGoal(ctx, mine, mouthL, bottom - 5 * s, mouthR - mouthL, 5 * s);
  drawGoal(ctx, other, mouthL, top, mouthR - mouthL, 5 * s);

  // Each player's dots sit beside their own goal, on their own left.
  drawScore(ctx, mine, state.scores[mine], left + 7 * s, bottom - 8 * s, 3.2 * s, -1, since(state, 'goal', mine));
  drawScore(ctx, other, state.scores[other], right - 7 * s, top + 8 * s, 3.2 * s, 1, since(state, 'goal', other));

  const view = smooth(state, other, time);
  const puckR = puckRadius(state);
  const px = sx(view.puck.x), py = sy(view.puck.y);
  drawPad(ctx, px, py, puckR * s, view.puck.x * 0.04);
  drawBloom(ctx, px, py, puckR * s, (puckR - PUCK_R) / (PUCK_R * (GIANT_SCALE - 1)));

  drawPaddle(ctx, state, other, sx(view.paddle.x), sy(view.paddle.y), paddleRadius(state, other) * s, time);

  // My paddle follows my finger at once; without a finger it comes from the state.
  const r = paddleRadius(state, mine);
  let at = state.paddles[mine];
  if (localInput && Number.isFinite(localInput.x) && Number.isFinite(localInput.y)) {
    at = clampToHalf(mine, localInput.x, localInput.y, r);
  }
  drawPaddle(ctx, state, mine, sx(at.x), sy(at.y), r * s, time);

  drawEvents(ctx, state, sx, sy, s, middle);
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

// The final scores for the end screen: goals. { players: [a, b], crab: null }.
export function finalScores(state) {
  return { players: [state.scores[0], state.scores[1]], crab: null };
}
