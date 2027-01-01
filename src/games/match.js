// Memory Match: twelve lily pads lie face down, hiding six pairs of pond pictures. Players take
// turns flipping two pads. A matching pair stays face up, scores 1 and gives the same player
// another go; otherwise both flip back and the turn passes. Versus only: no lucky surprise and
// no catch-up help. The round ends when every pair has been found.
// See docs/architecture.md for what each exported function must do.
import { clamp, dist, makeRandom, fitField, PLAYER_COLORS, POND, TIE } from './common.js';
import { STEP_HZ } from '../config.js';
import { drawAnimal } from '../animals.js';

export const id = 'match';
// Nothing glides in this game, but a flipped pad must show at once on the other device, so the
// snapshot goes out as often as in the swimming games.
export const snapEvery = 2;

// The board, in game units (portrait): 3 pads across and 4 down, each in a square of side CELL.
const COLS = 3, ROWS = 4;
const CELL = 32;
const FW = COLS * CELL, FH = ROWS * CELL; // 96 x 128
const PADS = COLS * ROWS;
const PAD_R = 14.5;          // radius of a drawn pad
const HIT_R = 17;            // a tap this close to a pad's middle counts: generous for small fingers
const PAIRS = PADS / 2;
const HUD = 112;             // pixels kept above the board for the two players and the corner buttons

// What a pad is doing. FOUND + 0 or FOUND + 1 says who found it.
const DOWN = 0, UP = 1, FOUND = 2;

const MISS_WAIT = 1.4;       // seconds two different pictures stay showing
const END_WAIT = 1.5;        // seconds the last pair stays in view before the round ends
const EVENT_STEPS = STEP_HZ; // events are remembered for one second
const MAX_EVENTS = 6;
const KINDS = ['flip', 'match', 'miss'];

// ---------- rules ----------

const centerOf = (i) => ({ x: (i % COLS + 0.5) * CELL, y: (Math.floor(i / COLS) + 0.5) * CELL });

// Which pad a point in game units lands on, or -1 for none.
function padAt(x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return -1;
  let best = -1, near = HIT_R;
  for (let i = 0; i < PADS; i++) {
    const c = centerOf(i);
    const d = dist(x, y, c.x, c.y);
    if (d <= near) { best = i; near = d; }
  }
  return best;
}

// Six pairs, shuffled from the seed.
function deal(seed) {
  const random = makeRandom(seed);
  const pics = Array.from({ length: PADS }, (_, i) => i % PAIRS);
  for (let i = PADS - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pics[i], pics[j]] = [pics[j], pics[i]];
  }
  return pics;
}

const pairsOf = (state, who) => state.face.filter((f) => f === FOUND + who).length / 2;
const upPads = (state) => state.face.flatMap((f, i) => (f === UP ? [i] : []));

export function create(opts) {
  const seed = (opts.seed >>> 0) || 1;
  return {
    over: false,
    winner: -1,
    seed,
    players: [0, 1].map((i) => ({ animal: opts.players[i].animal, score: 0 })),
    pics: deal(seed),            // the picture (0 to 5) under each pad; -1 where a guest cannot know
    face: new Array(PADS).fill(DOWN),
    turn: 0,
    wait: 0,                     // seconds left of a pause (a miss, or the last pair)
    step: 0,                     // steps run so far
    events: [],                  // recent things to cheer about, only used for drawing
    lastTap: [0, 0],             // the last tap number handled for each player
    shown: new Array(PADS).fill(0), // how often each pad has been flipped, for the computer player
    brain: [null, null],         // what the computer player remembers
    view: null,                  // flip animations, only used by draw()
  };
}

function addEvent(state, kind, who, a, b) {
  state.events.push({ kind, who, a, b, step: state.step });
  if (state.events.length > MAX_EVENTS) state.events.shift();
}

// One tap by the player whose turn it is, on pad i.
function flip(state, i) {
  if (state.face[i] !== DOWN) return;
  const who = state.turn;
  const [first] = upPads(state);
  state.face[i] = UP;
  state.shown[i]++;
  addEvent(state, 'flip', who, i, i);
  if (first === undefined) return;

  if (state.pics[first] === state.pics[i]) {
    state.face[first] = state.face[i] = FOUND + who;
    state.players[who].score = pairsOf(state, who);
    addEvent(state, 'match', who, first, i);
    if (state.face.every((f) => f >= FOUND)) state.wait = END_WAIT;
  } else {
    state.wait = MISS_WAIT;
    addEvent(state, 'miss', who, first, i);
  }
}

// A pause has run out: hide a missed pair and pass the turn, or finish the round.
function endPause(state) {
  const up = upPads(state);
  if (up.length) {
    for (const i of up) state.face[i] = DOWN;
    state.turn = 1 - state.turn;
    return;
  }
  if (state.face.every((f) => f >= FOUND)) {
    const [a, b] = finalScores(state).players;
    state.over = true;
    state.winner = a === b ? TIE : a > b ? 0 : 1;
  }
}

export function step(state, inputs, dt) {
  if (state.over) return;
  const t = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0;
  state.step++;
  while (state.events.length && state.step - state.events[0].step >= EVENT_STEPS) state.events.shift();

  if (state.wait > 0) {
    state.wait -= t;
    // The tiny margin absorbs rounding from adding up many small steps.
    if (state.wait < 1e-6) { state.wait = 0; endPause(state); }
  }

  for (let who = 0; who < 2; who++) {
    const input = inputs && inputs[who];
    // The count starts at 0 each round, so 1 or more is a real touch. Every new number is used
    // up right here, even when ignored, so an early tap cannot fire later on.
    const tap = input ? input.tap : undefined;
    if (!Number.isSafeInteger(tap) || tap < 1 || tap === state.lastTap[who]) continue;
    state.lastTap[who] = tap;
    if (state.over || state.wait > 0 || who !== state.turn) continue;
    const i = padAt(input.tx, input.ty);
    if (i >= 0) flip(state, i);
  }
}

// ---------- network ----------

// Only pictures that are on show are sent; a face-down pad carries -1.
export function snapshot(state) {
  return {
    n: state.step,
    f: state.face.join(''),
    p: state.pics.map((pic, i) => (state.face[i] === DOWN ? -1 : pic)),
    t: state.turn,
    s: state.players.map((p) => p.score),
    q: Math.round(state.wait * 100) / 100,
    v: state.events.map((e) => [KINDS.indexOf(e.kind), e.who, e.a, e.b, e.step]),
    o: state.over,
    w: state.winner,
  };
}

const isPad = (v) => Number.isInteger(v) && v >= 0 && v < PADS;
const isPlayer = (v) => v === 0 || v === 1;

// A snapshot is used only if every part of it makes sense; otherwise it is ignored.
function validSnapshot(s) {
  if (!s || typeof s !== 'object') return false;
  if (!Number.isInteger(s.n) || s.n < 0) return false;
  if (typeof s.f !== 'string' || s.f.length !== PADS || !/^[0-3]*$/.test(s.f)) return false;
  if (!Array.isArray(s.p) || s.p.length !== PADS) return false;
  const face = [...s.f].map(Number);
  if (!s.p.every((pic, i) => (face[i] === DOWN ? pic === -1 : Number.isInteger(pic) && pic >= 0 && pic < PAIRS))) return false;
  if (face.filter((f) => f === UP).length > 2) return false;
  // Every found picture is on exactly two pads, both marked for the same player.
  for (let pic = 0; pic < PAIRS; pic++) {
    const found = face.filter((f, i) => f >= FOUND && s.p[i] === pic);
    if (found.length && (found.length !== 2 || found[0] !== found[1])) return false;
    if (s.p.filter((p) => p === pic).length > 2) return false;
  }
  if (!Array.isArray(s.s) || s.s.length !== 2) return false;
  if (![0, 1].every((who) => s.s[who] === face.filter((f) => f === FOUND + who).length / 2)) return false;
  if (!isPlayer(s.t) || !Number.isFinite(s.q) || s.q < 0 || s.q > END_WAIT) return false;
  if (!Array.isArray(s.v) || s.v.length > MAX_EVENTS) return false;
  if (!s.v.every((v) => Array.isArray(v) && v.length === 5
    && Number.isInteger(v[0]) && v[0] >= 0 && v[0] < KINDS.length
    && isPlayer(v[1]) && isPad(v[2]) && isPad(v[3])
    && Number.isInteger(v[4]) && v[4] >= 0 && v[4] <= s.n)) return false;
  return typeof s.o === 'boolean' && (s.w === TIE || isPlayer(s.w));
}

export function applySnapshot(state, snap) {
  if (!validSnapshot(snap)) return;
  state.step = snap.n;
  state.face = [...snap.f].map(Number);
  state.pics = snap.p.slice();
  state.turn = snap.t;
  state.players.forEach((p, i) => { p.score = snap.s[i]; });
  state.wait = snap.q;
  state.events = snap.v.map(([kind, who, a, b, step]) => ({ kind: KINDS[kind], who, a, b, step }));
  state.over = snap.o;
  state.winner = snap.w;
}

// ---------- input and computer player ----------

// Where the board sits on screen. draw() and toInput() must agree, so both use this.
function layout(w, h) {
  const fit = fitField(w, h - HUD, FW, FH, 6);
  return { scale: fit.scale, ox: fit.ox, oy: fit.oy + HUD };
}

// Unlike the swimming games the point is not pulled into the board: a touch well outside it
// must not turn into a tap on the nearest pad.
export function toInput(px, py, w, h, me) {
  const { scale, ox, oy } = layout(w, h); // both players see the board the same way up
  const x = (px - ox) / scale, y = (py - oy) / scale;
  const safe = (v) => (Number.isFinite(v) ? clamp(v, -1000, 1000) : -1000);
  return { x: safe(x), y: safe(y), down: true };
}

// `remember` is the chance of keeping a pad in mind each time it is shown.
const BOT_SKILL = {
  easy: { remember: 0.2 },
  medium: { remember: 0.5 },
  hard: { remember: 0.9 },
};
const BOT_WAIT = 1.2; // seconds before each tap, so the move is easy to follow

// A repeatable number from 0 to 1 for a few whole numbers, worked out from the round's seed.
const chance = (...parts) =>
  makeRandom(parts.reduce((a, n) => (Math.imul(a ^ n, 0x9E3779B1) + 0x5EED) >>> 0, 0xB07))();

// The pad the computer player flips next. It knows only what it remembers and what is face up.
function choose(state, me, memory) {
  const down = [];
  for (let i = 0; i < PADS; i++) if (state.face[i] === DOWN) down.push(i);
  const known = (i) => memory[i] >= 0;
  const [first] = upPads(state);

  if (first !== undefined) {
    const partner = down.find((i) => memory[i] === state.pics[first]);
    if (partner !== undefined) return partner;
  } else {
    for (const i of down) {
      if (known(i) && down.some((j) => j !== i && memory[j] === memory[i])) return i;
    }
  }
  const fresh = down.filter((i) => !known(i));
  const from = fresh.length ? fresh : down;
  return from[Math.floor(chance(state.seed, me, state.step) * from.length)];
}

export function bot(state, me, time, level) {
  const skill = BOT_SKILL[level] || BOT_SKILL.medium;
  const t = Number.isFinite(time) ? time : 0;
  const brain = state.brain[me] || (state.brain[me] = {
    memory: new Array(PADS).fill(-1), // the picture it remembers under each pad, -1 for none
    looked: new Array(PADS).fill(0),  // how many showings of each pad it has already seen
    since: null,                      // when it started thinking about the next tap
    tap: 0,
    tx: FW / 2,
    ty: FH / 2,
  });

  // Watch every showing, on both players' turns.
  for (let i = 0; i < PADS; i++) {
    if (state.face[i] === DOWN || brain.looked[i] === state.shown[i]) continue;
    brain.looked[i] = state.shown[i];
    if (chance(state.seed, me, i, state.shown[i]) < skill.remember) brain.memory[i] = state.pics[i];
  }

  const myMove = !state.over && state.turn === me && state.wait === 0 && state.face.includes(DOWN);
  if (!myMove) {
    brain.since = null;
  } else if (brain.since === null) {
    brain.since = t;
  } else if (t - brain.since >= BOT_WAIT - 1e-6) {
    const c = centerOf(choose(state, me, brain.memory));
    brain.tap++;
    brain.tx = c.x;
    brain.ty = c.y;
    brain.since = null;
  }
  return { x: brain.tx, y: brain.ty, down: true, tap: brain.tap, tx: brain.tx, ty: brain.ty };
}

// ---------- drawing ----------

const FLIP_TIME = 0.28; // seconds for a pad to turn over
const BURST_TIME = 0.9; // seconds the stars of a match last

function circle(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function ring(ctx, x, y, r, color, width) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
}

// A star with `points` tips; `inner` is how deep the notches go (0..1).
function starPath(ctx, x, y, r, points, inner) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    const d = i % 2 ? r * inner : r;
    ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
  }
  ctx.closePath();
}

// Fills the current path and gives it a dark edge, so each shape reads clearly.
function paintShape(ctx, fill, line, r) {
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = line;
  ctx.lineWidth = r * 0.1;
  ctx.stroke();
}

function lines(ctx, segments, color, width) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  for (const [x0, y0, x1, y1] of segments) {
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
  }
  ctx.stroke();
}

// The six pictures, each a different shape as well as a different color, about radius r.
const PICTURES = [
  (ctx, x, y, r) => {            // star
    starPath(ctx, x, y + r * 0.08, r * 1.1, 5, 0.5);
    paintShape(ctx, '#ffcf2e', '#9a6a00', r);
  },
  (ctx, x, y, r) => {            // flower: five round petals
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * r * 0.57, y + Math.sin(a) * r * 0.57, r * 0.45, 0, Math.PI * 2);
      paintShape(ctx, '#ff77b0', '#a8305a', r);
    }
    circle(ctx, x, y, r * 0.36, '#ffe27a');
  },
  (ctx, x, y, r) => {            // shell: a ribbed fan with a little foot
    const hx = x, hy = y + r * 0.65;
    ctx.beginPath();
    ctx.moveTo(hx - r * 0.3, hy);
    ctx.lineTo(x - r, y - r * 0.1);
    for (let i = 0; i < 4; i++) {
      const x0 = x - r + i * r * 0.5;
      const top = i === 0 || i === 3 ? y - r * 0.75 : y - r * 1.15;
      ctx.quadraticCurveTo(x0 + r * 0.15, top, x0 + r * 0.5, i === 3 ? y - r * 0.1 : i === 1 ? y - r * 0.75 : y - r * 0.55);
    }
    ctx.lineTo(hx + r * 0.3, hy);
    ctx.lineTo(hx + r * 0.4, hy + r * 0.28);
    ctx.lineTo(hx - r * 0.4, hy + r * 0.28);
    ctx.closePath();
    paintShape(ctx, '#ffab7a', '#a8502a', r);
    lines(ctx, [-0.6, -0.2, 0.2, 0.6].map((k) => [hx, hy, x + k * r, y - r * 0.4]), '#a8502a', r * 0.08);
  },
  (ctx, x, y, r) => {            // mushroom: a dotted dome on a stem
    ctx.beginPath();
    ctx.rect(x - r * 0.35, y, r * 0.7, r * 0.9);
    paintShape(ctx, '#fff0d0', '#8a6a40', r);
    ctx.beginPath();
    ctx.arc(x, y + r * 0.1, r, Math.PI, Math.PI * 2);
    ctx.closePath();
    paintShape(ctx, '#e5484d', '#8e1f28', r);
    for (const [dx, dy, s] of [[-0.5, -0.28, 0.17], [0.05, -0.6, 0.2], [0.52, -0.22, 0.15]]) {
      circle(ctx, x + dx * r, y + dy * r, s * r, '#ffffff');
    }
  },
  (ctx, x, y, r) => {            // leaf: pointed both ends, on a stalk, tilted
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(0.6);
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.15);
    ctx.quadraticCurveTo(r * 1.15, -r * 0.15, 0, r * 0.75);
    ctx.quadraticCurveTo(-r * 1.15, -r * 0.15, 0, -r * 1.15);
    paintShape(ctx, '#c8732c', '#6e3a12', r);
    lines(ctx, [[0, -r * 0.8, 0, r * 1.15], [0, -r * 0.2, r * 0.38, -r * 0.5], [0, -r * 0.2, -r * 0.38, -r * 0.5],
      [0, r * 0.25, r * 0.35, -r * 0.05], [0, r * 0.25, -r * 0.35, -r * 0.05]], '#6e3a12', r * 0.1);
    ctx.restore();
  },
  (ctx, x, y, r) => {            // raindrop
    ctx.beginPath();
    ctx.moveTo(x, y - r * 1.15);
    ctx.bezierCurveTo(x + r * 0.25, y - r * 0.55, x + r * 0.75, y - r * 0.1, x + r * 0.75, y + r * 0.3);
    ctx.arc(x, y + r * 0.3, r * 0.75, 0, Math.PI);
    ctx.bezierCurveTo(x - r * 0.75, y - r * 0.1, x - r * 0.25, y - r * 0.55, x, y - r * 1.15);
    ctx.closePath();
    paintShape(ctx, '#3f7fe8', '#1c3f8a', r);
    circle(ctx, x - r * 0.3, y + r * 0.2, r * 0.18, '#cfe4ff');
  },
];

function drawPicture(ctx, pic, x, y, r) {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (PICTURES[pic]) PICTURES[pic](ctx, x, y, r);
}

// A face-down pad: a round leaf with a notch and veins. `turn` is where the notch points.
function drawLeafPad(ctx, x, y, r, turn) {
  circle(ctx, x + r * 0.07, y + r * 0.1, r, 'rgba(10, 60, 90, 0.25)'); // shadow on the water
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.arc(x, y, r, turn + 0.25, turn + Math.PI * 2 - 0.25);
  ctx.closePath();
  ctx.lineJoin = 'round';
  paintShape(ctx, POND.pad, POND.padDark, r * 0.7);
  ctx.lineCap = 'round';
  lines(ctx, [1, 2, 3, 4, 5, 6].map((k) => {
    const a = turn + (k * Math.PI * 2) / 7;
    return [x, y, x + Math.cos(a) * r * 0.72, y + Math.sin(a) * r * 0.72];
  }), POND.padDark, r * 0.07);
}

// A face-up pad: a pale middle with a green rim, and the picture on it.
function drawOpenPad(ctx, x, y, r, pic) {
  circle(ctx, x + r * 0.07, y + r * 0.1, r, 'rgba(10, 60, 90, 0.25)');
  circle(ctx, x, y, r, POND.padDark);
  circle(ctx, x, y, r * 0.88, '#fdf6e3');
  drawPicture(ctx, pic, x, y, r * 0.55);
}

// The finder's ring: their color, carrying spots (player 0) or slanted stripes (player 1), and
// their small animal on the corner.
function drawOwner(ctx, x, y, r, who, animal) {
  ring(ctx, x, y, r * 0.94, PLAYER_COLORS[who], r * 0.18);
  ctx.lineCap = 'round';
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const px = x + Math.cos(a) * r * 0.94, py = y + Math.sin(a) * r * 0.94;
    if (who === 0) circle(ctx, px, py, r * 0.055, '#ffffff');
    else lines(ctx, [[px - r * 0.06, py + r * 0.06, px + r * 0.06, py - r * 0.06]], '#ffffff', r * 0.055);
  }
  drawAnimal(ctx, animal, x + r * 0.68, y + r * 0.68, r * 0.42, { player: who });
}

// Follows which pads are showing, to turn them over smoothly. Only drawing uses this.
function updateView(state, time) {
  if (!state.view) {
    state.view = {
      step: state.step,
      stepAt: time,
      open: state.face.map((f) => f !== DOWN),
      since: new Array(PADS).fill(-Infinity),
      pics: new Array(PADS).fill(-1),
    };
  }
  const view = state.view;
  if (view.step !== state.step) { view.step = state.step; view.stepAt = time; }
  state.face.forEach((f, i) => {
    const open = f !== DOWN;
    // The picture is kept so it can still be shown while the pad turns back.
    if (open) view.pics[i] = state.pics[i];
    if (open !== view.open[i]) { view.open[i] = open; view.since[i] = time; }
  });
  return view;
}

// How long ago (seconds) an event happened. The guest hears about steps in jumps, so the time
// since the last new step is added to keep the effects moving smoothly.
const ageOf = (state, view, event, time) =>
  (state.step - event.step) / STEP_HZ + clamp(time - view.stepAt, 0, 0.1);

function drawBoard(ctx, state, view, time) {
  for (let i = 0; i < PADS; i++) {
    const c = centerOf(i);
    const k = clamp((time - view.since[i]) / FLIP_TIME, 0, 1);
    // Squash to nothing and back; the other side appears halfway.
    const squash = k < 1 ? Math.max(0.04, Math.abs(Math.cos(Math.PI * k))) : 1;
    const open = k < 0.5 ? !view.open[i] : view.open[i];
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.scale(squash, 1);
    if (open) drawOpenPad(ctx, 0, 0, PAD_R, view.pics[i]);
    else drawLeafPad(ctx, 0, 0, PAD_R, i * 2.4);
    if (state.face[i] >= FOUND) {
      const who = state.face[i] - FOUND;
      drawOwner(ctx, 0, 0, PAD_R, who, state.players[who].animal);
    }
    ctx.restore();
  }
}

// A small burst of stars on both pads of a new match.
function drawBursts(ctx, state, view, time) {
  for (const e of state.events) {
    if (e.kind !== 'match') continue;
    const age = ageOf(state, view, e, time);
    if (age < 0 || age >= BURST_TIME) continue;
    ctx.globalAlpha = clamp((BURST_TIME - age) * 2.5, 0, 1);
    for (const pad of [e.a, e.b]) {
      const c = centerOf(pad);
      const spread = PAD_R * (0.5 + age);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + age * 2;
        starPath(ctx, c.x + Math.cos(a) * spread, c.y + Math.sin(a) * spread, 2.8, 5, 0.5);
        ctx.fillStyle = i % 2 ? '#ffffff' : '#ffd84d';
        ctx.fill();
        ctx.strokeStyle = '#9a6a00';
        ctx.lineWidth = 0.4;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }
}

// Both players along the top: animal, a dot for each pair found, and an arrow over whoever's
// turn it is. They sit near the middle, which leaves both top corners clear.
function drawPlayers(ctx, w, state, view, time) {
  const spread = clamp(w * 0.2, 62, 110);
  state.players.forEach((p, i) => {
    const x = w / 2 + (i ? spread : -spread);
    const active = !state.over && state.turn === i;
    const cheering = state.events.some((e) => e.kind === 'match' && e.who === i && ageOf(state, view, e, time) < BURST_TIME);
    const hop = cheering ? Math.abs(Math.sin(time * 10)) * 6 : 0;
    ctx.globalAlpha = active || state.over || cheering ? 1 : 0.5;
    drawAnimal(ctx, p.animal, x, 58 - hop, active ? 32 : 24, { player: i, bob: active || cheering ? time : undefined });
    ctx.globalAlpha = 1;

    if (active) {                 // the bouncing arrow
      const y = 22 + Math.sin(time * 5) * 3;
      ctx.beginPath();
      ctx.moveTo(x - 11, y - 8);
      ctx.lineTo(x + 11, y - 8);
      ctx.lineTo(x, y + 7);
      ctx.closePath();
      ctx.lineJoin = 'round';
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = PLAYER_COLORS[i];
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    for (let k = 0; k < p.score; k++) {
      const dx = x + (k - (PAIRS - 1) / 2) * 11;
      circle(ctx, dx, 96, 4.5, PLAYER_COLORS[i]);
      ring(ctx, dx, 96, 4.5, '#ffffff', 1.5);
    }
  });
}

export function draw(ctx, w, h, state, me, time, localInput) {
  const { scale, ox, oy } = layout(w, h);
  const view = updateView(state, time);
  ctx.fillStyle = POND.deep;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);
  ctx.fillStyle = POND.water;
  ctx.fillRect(0, 0, FW, FH);
  // A soft glow round the board makes "my turn" obvious.
  if (!state.over && state.turn === me && state.face.includes(DOWN)) {
    const beat = 0.75 + Math.sin(time * 3) * 0.25;
    for (const [width, alpha] of [[9, 0.18], [6, 0.3], [2.5, 0.9]]) {
      ctx.globalAlpha = alpha * beat;
      ctx.strokeStyle = '#fff3a0';
      ctx.lineWidth = width;
      ctx.strokeRect(0, 0, FW, FH);
    }
    ctx.globalAlpha = 1;
  }
  drawBoard(ctx, state, view, time);
  drawBursts(ctx, state, view, time);
  ctx.restore();

  drawPlayers(ctx, w, state, view, time);
}

// Four lily pads, two of them turned over to show the same picture.
export function drawCard(ctx, size) {
  ctx.fillStyle = POND.water;
  ctx.fillRect(0, 0, size, size);
  const r = size * 0.21;
  const near = size * 0.27, far = size * 0.73;
  drawOpenPad(ctx, near, near, r, 0);
  drawLeafPad(ctx, far, near, r, -0.8);
  drawLeafPad(ctx, near, far, r, 2.2);
  drawOpenPad(ctx, far, far, r, 0);
}

// The final scores for the end screen: pairs found by each player. There is no crab here.
export function finalScores(state) {
  return { players: [pairsOf(state, 0), pairsOf(state, 1)], crab: null };
}
