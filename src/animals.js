// Draws the six animals (and the team-mode crab) with plain canvas paths.
//
// Every animal is drawn in "unit space": the circle it must fit in has radius 1,
// with (0, 0) in the middle and y pointing down. drawAnimal() moves and scales the
// canvas first, so the animal functions never need to know the real size.

import { PLAYER_COLORS, CRAB_COLOR, CRAB_LIGHT } from './games/common.js';

export const ANIMAL_COLORS = {
  frog: '#7ed348',
  duck: '#ffd84d',
  turtle: '#c4893b',
  fish: '#ff7896',
  otter: '#a8714a',
  dragonfly: '#2fc9a6',
  crab: CRAB_COLOR,       // the computer opponent: not in the animal chooser
};

const INK = '#1f2d3a';
const WHITE = '#ffffff';
const ORANGE = '#ff8a3d';
const BLUSH = 'rgba(255, 90, 130, 0.45)';
const LINE = 0.07;          // outline thickness
const TAU = Math.PI * 2;

// Adds an oval to the current path as its own separate piece.
function oval(ctx, x, y, rx, ry, turn = 0) {
  ctx.moveTo(x + rx * Math.cos(turn), y + rx * Math.sin(turn));
  ctx.ellipse(x, y, rx, ry, turn, 0, TAU);
}

// Fills the current path and gives it an outline around the outside only.
// (Stroke first, then fill over the inner half, so overlapping pieces merge.)
function paint(ctx, fill, line) {
  ctx.strokeStyle = line;
  ctx.lineWidth = LINE * 2;
  ctx.stroke();
  ctx.fillStyle = fill;
  ctx.fill();
}

// One outlined oval.
function blob(ctx, x, y, rx, ry, fill, line, turn = 0) {
  ctx.beginPath();
  oval(ctx, x, y, rx, ry, turn);
  paint(ctx, fill, line);
}

// One oval with no outline.
function dot(ctx, x, y, rx, ry, fill) {
  ctx.beginPath();
  oval(ctx, x, y, rx, ry);
  ctx.fillStyle = fill;
  ctx.fill();
}

// A big shiny eye.
function eye(ctx, x, y, r, line) {
  blob(ctx, x, y, r, r, WHITE, line);
  dot(ctx, x, y + r * 0.08, r * 0.62, r * 0.62, INK);
  dot(ctx, x + r * 0.22, y - r * 0.18, r * 0.22, r * 0.22, WHITE);
}

// A curved smile from (x - hw, y) to (x + hw, y).
function smile(ctx, x, y, hw, depth, color) {
  ctx.beginPath();
  ctx.moveTo(x - hw, y);
  ctx.quadraticCurveTo(x, y + depth * 2, x + hw, y);
  ctx.strokeStyle = color;
  ctx.lineWidth = LINE;
  ctx.stroke();
}

// White spots (player 0) or slanted white stripes (player 1), clipped to the current path.
function pattern(ctx, player, cx, cy, hw, hh) {
  ctx.save();
  ctx.clip();
  ctx.beginPath();
  if (player === 0) {
    // One row of big round spots.
    const across = hw > hh;
    for (let i = -1; i <= 1; i++) {
      if (across) oval(ctx, cx + i * hw * 0.62, cy + (i ? 0 : 0.05), 0.1, 0.1);
      else oval(ctx, cx + (i ? 0 : 0.04), cy + i * hh * 0.55, 0.1, 0.1);
    }
    ctx.fillStyle = WHITE;
    ctx.fill();
  } else {
    // Slanted stripes.
    const reach = Math.max(hw, hh) + 0.3;
    for (let d = -reach; d <= reach; d += 0.34) {
      if (hw > hh) {          // wide band: stripes side by side
        ctx.moveTo(cx + d - 0.25, cy + 0.45);
        ctx.lineTo(cx + d + 0.25, cy - 0.45);
      } else {                // tall band: stripes one above another
        ctx.moveTo(cx - 0.45, cy + d + 0.25);
        ctx.lineTo(cx + 0.45, cy + d - 0.25);
      }
    }
    ctx.strokeStyle = WHITE;
    ctx.lineWidth = 0.11;
    ctx.stroke();
  }
  ctx.restore();
}

// The player's swim band: a curved ring around the middle, `hw` wide on each side.
function bandPath(ctx, cy, hw) {
  ctx.beginPath();
  ctx.moveTo(-hw, cy - 0.17);
  ctx.quadraticCurveTo(0, cy - 0.01, hw, cy - 0.17);
  ctx.quadraticCurveTo(hw + 0.1, cy, hw, cy + 0.14);
  ctx.quadraticCurveTo(0, cy + 0.34, -hw, cy + 0.14);
  ctx.quadraticCurveTo(-hw - 0.1, cy, -hw, cy - 0.17);
  ctx.closePath();
}

function band(ctx, player, cy, hw) {
  if (player !== 0 && player !== 1) return;
  bandPath(ctx, cy, hw);
  paint(ctx, PLAYER_COLORS[player], INK);
  bandPath(ctx, cy, hw);
  pattern(ctx, player, 0, cy + 0.03, hw, 0.18);
}

// In each function below, `w` is how wide the body is (1 = normal, 1.35 = very round).

function frog(ctx, w, player) {
  const skin = ANIMAL_COLORS.frog, line = '#2a6b2c';
  for (let s = -1; s <= 1; s += 2) blob(ctx, s * 0.4, 0.75, 0.25, 0.12, skin, line);
  // Body and eye bumps are one shape.
  ctx.beginPath();
  oval(ctx, 0, 0.2, 0.67 * w, 0.58);
  oval(ctx, -0.36, -0.42, 0.31, 0.31);
  oval(ctx, 0.36, -0.42, 0.31, 0.31);
  paint(ctx, skin, line);
  dot(ctx, 0, 0.45, 0.42 * w, 0.29, '#c9f08f');
  eye(ctx, -0.36, -0.43, 0.23, line);
  eye(ctx, 0.36, -0.43, 0.23, line);
  dot(ctx, -0.45 * w, 0.06, 0.12, 0.08, BLUSH);
  dot(ctx, 0.45 * w, 0.06, 0.12, 0.08, BLUSH);
  smile(ctx, 0, 0.02, 0.3, 0.1, line);
  band(ctx, player, 0.45, 0.63 * w);
}

function duck(ctx, w, player) {
  const down = ANIMAL_COLORS.duck, line = '#b97a12';
  for (let s = -1; s <= 1; s += 2) blob(ctx, s * 0.27, 0.8, 0.19, 0.09, ORANGE, line);
  ctx.beginPath();                               // body with little wings
  oval(ctx, 0, 0.35, 0.64 * w, 0.46);
  oval(ctx, -0.6 * w, 0.24, 0.15, 0.24, -0.6);
  oval(ctx, 0.6 * w, 0.24, 0.15, 0.24, 0.6);
  paint(ctx, down, line);
  ctx.beginPath();                               // head with a feather tuft
  oval(ctx, 0, -0.3, 0.5, 0.48);
  oval(ctx, 0.06, -0.8, 0.08, 0.15, 0.6);
  paint(ctx, down, line);
  eye(ctx, -0.22, -0.4, 0.17, line);
  eye(ctx, 0.22, -0.4, 0.17, line);
  blob(ctx, 0, -0.08, 0.3, 0.15, ORANGE, '#b4521a');
  smile(ctx, 0, -0.09, 0.25, 0.04, '#b4521a');
  band(ctx, player, 0.42, 0.63 * w);
}

function turtle(ctx, w, player) {
  const shell = ANIMAL_COLORS.turtle, skin = '#a9de5c', line = '#2f5b27';
  const footX = Math.min(0.53 * w, 0.58);
  for (let s = -1; s <= 1; s += 2) {
    blob(ctx, s * footX, 0.62, 0.19, 0.13, skin, line, s * 0.5);
  }
  blob(ctx, 0, 0.18, 0.68 * w, 0.57, shell, '#6e4316');
  // Shell plates.
  const plate = '#eab964';
  dot(ctx, -0.46 * w, 0.13, 0.13, 0.17, plate);
  dot(ctx, 0.46 * w, 0.13, 0.13, 0.17, plate);
  dot(ctx, -0.27 * w, 0.54, 0.17, 0.13, plate);
  dot(ctx, 0.27 * w, 0.54, 0.17, 0.13, plate);
  dot(ctx, 0, 0.3, 0.17, 0.14, plate);
  blob(ctx, 0, -0.36, 0.43, 0.41, skin, line);   // head in front of the shell
  eye(ctx, -0.18, -0.45, 0.16, line);
  eye(ctx, 0.18, -0.45, 0.16, line);
  dot(ctx, -0.29, -0.23, 0.08, 0.055, BLUSH);
  dot(ctx, 0.29, -0.23, 0.08, 0.055, BLUSH);
  smile(ctx, 0, -0.2, 0.17, 0.07, line);
  band(ctx, player, 0.42, 0.64 * w);
}

// The fish is seen from the side (facing right), so "rounder" mostly means taller.
function fish(ctx, w, player) {
  const skin = ANIMAL_COLORS.fish, line = '#a8305a', fin = '#ffb04d';
  const ry = 0.52 * w;
  const rx = 0.66 + (w - 1) * 0.2;
  ctx.beginPath();                               // tail
  ctx.moveTo(-0.38, 0);
  ctx.quadraticCurveTo(-0.7, -0.45, -0.9, -0.38);
  ctx.quadraticCurveTo(-0.72, 0, -0.9, 0.38);
  ctx.quadraticCurveTo(-0.7, 0.45, -0.38, 0);
  paint(ctx, fin, line);
  blob(ctx, 0.02, -ry + 0.03, 0.27, 0.19, fin, line, -0.35);   // top fin
  blob(ctx, 0.14, 0.03, rx, ry, skin, line);
  if (player === 0 || player === 1) {            // band around the middle
    ctx.save();
    ctx.beginPath();
    oval(ctx, 0.14, 0.03, rx, ry);
    ctx.clip();
    ctx.beginPath();
    ctx.rect(-0.3, -1, 0.38, 2);
    ctx.fillStyle = PLAYER_COLORS[player];
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = LINE;
    ctx.stroke();
    pattern(ctx, player, -0.11, 0.03, 0.19, ry);
    ctx.restore();
  }
  eye(ctx, 0.41, -0.15, 0.24, line);
  dot(ctx, 0.48, 0.2, 0.09, 0.065, BLUSH);
  smile(ctx, 0.62, 0.16, 0.12, 0.07, line);
  blob(ctx, 0.17, 0.3, 0.17, 0.1, fin, line, 0.6);              // side fin
}

function otter(ctx, w, player) {
  const fur = ANIMAL_COLORS.otter, line = '#5a3620', cream = '#f6dfbd';
  blob(ctx, Math.min(0.52 * w, 0.66), 0.57, 0.3, 0.13, fur, line, -0.6);   // tail
  for (let s = -1; s <= 1; s += 2) blob(ctx, s * 0.29, 0.8, 0.18, 0.1, fur, line);
  blob(ctx, 0, 0.36, 0.55 * w, 0.48, fur, line);
  dot(ctx, 0, 0.45, 0.34 * w, 0.33, cream);
  ctx.beginPath();                               // head and round ears
  oval(ctx, 0, -0.26, 0.6, 0.49);
  oval(ctx, -0.46, -0.6, 0.18, 0.18);
  oval(ctx, 0.46, -0.6, 0.18, 0.18);
  paint(ctx, fur, line);
  dot(ctx, -0.47, -0.61, 0.08, 0.08, cream);
  dot(ctx, 0.47, -0.61, 0.08, 0.08, cream);
  dot(ctx, 0, -0.06, 0.38, 0.25, cream);
  eye(ctx, -0.24, -0.38, 0.15, line);
  eye(ctx, 0.24, -0.38, 0.15, line);
  dot(ctx, 0, -0.16, 0.12, 0.085, INK);
  smile(ctx, -0.08, 0.02, 0.08, 0.05, line);
  smile(ctx, 0.08, 0.02, 0.08, 0.05, line);
  ctx.beginPath();                               // whiskers
  for (let s = -1; s <= 1; s += 2) {
    ctx.moveTo(s * 0.27, -0.09); ctx.lineTo(s * 0.7, -0.15);
    ctx.moveTo(s * 0.27, 0.0); ctx.lineTo(s * 0.68, 0.06);
  }
  ctx.strokeStyle = line;
  ctx.lineWidth = 0.035;
  ctx.stroke();
  band(ctx, player, 0.46, 0.55 * w);
}

function dragonfly(ctx, w, player) {
  const skin = ANIMAL_COLORS.dragonfly, line = '#12655c';
  const wing = '#e6f8ff', wingLine = '#4f8fb8';
  for (let s = -1; s <= 1; s += 2) {
    blob(ctx, s * 0.55, -0.07, 0.42, 0.18, wing, wingLine, s * -0.3);
    blob(ctx, s * 0.5, 0.34, 0.37, 0.16, wing, wingLine, s * 0.35);
  }
  blob(ctx, 0, 0.77, 0.12 * w, 0.14, skin, line);              // tail, tip first
  blob(ctx, 0, 0.6, 0.16 * w, 0.14, '#f7e463', line);
  blob(ctx, 0, 0.22, 0.31 * w, 0.37, skin, line);              // middle
  ctx.beginPath();                                             // feelers
  for (let s = -1; s <= 1; s += 2) {
    ctx.moveTo(s * 0.1, -0.55);
    ctx.quadraticCurveTo(s * 0.1, -0.82, s * 0.3, -0.85);
  }
  ctx.strokeStyle = line;
  ctx.lineWidth = LINE;
  ctx.stroke();
  blob(ctx, 0, -0.32, 0.38, 0.33, skin, line);                 // head
  eye(ctx, -0.27, -0.42, 0.24, line);
  eye(ctx, 0.27, -0.42, 0.24, line);
  smile(ctx, 0, -0.14, 0.14, 0.06, line);
  band(ctx, player, 0.26, 0.34 * w);
}

// One crab claw: a disc with a wedge cut out, the cut pointing up and outward.
function claw(ctx, x, y, side, open, fill, line) {
  const aim = -Math.PI / 2 + side * 0.3;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.arc(x, y, 0.24, aim + open, aim - open + TAU);
  ctx.closePath();
  paint(ctx, fill, line);
}

// The silly crab, seen from the front. It has no swim band (`player` is ignored);
// its zigzag is its own pattern. With `bob` (seconds) the claws snap open and shut.
function crab(ctx, w, player, bob) {
  const shell = ANIMAL_COLORS.crab, line = '#8e1f28';
  const open = Number.isFinite(bob) ? 0.08 + 0.55 * Math.abs(Math.sin(bob * 8)) : 0.42;
  ctx.beginPath();                               // little legs and the two arms
  for (let s = -1; s <= 1; s += 2) {
    ctx.moveTo(s * 0.45, 0.3); ctx.lineTo(s * 0.77, 0.36); ctx.lineTo(s * 0.85, 0.5);
    ctx.moveTo(s * 0.4, 0.45); ctx.lineTo(s * 0.66, 0.57); ctx.lineTo(s * 0.68, 0.72);
    ctx.moveTo(s * 0.25, 0.5); ctx.lineTo(s * 0.38, 0.72); ctx.lineTo(s * 0.34, 0.86);
    ctx.moveTo(s * 0.45, 0.1); ctx.quadraticCurveTo(s * 0.8, 0.05, s * 0.67, -0.3);
  }
  ctx.strokeStyle = line;
  ctx.lineWidth = 0.15;
  ctx.stroke();
  claw(ctx, -0.66, -0.37, -1, open, shell, line);
  claw(ctx, 0.66, -0.37, 1, open, shell, line);
  ctx.beginPath();                               // eye stalks, one taller than the other
  ctx.moveTo(-0.17, -0.05); ctx.lineTo(-0.23, -0.5);
  ctx.moveTo(0.17, -0.05); ctx.lineTo(0.23, -0.39);
  ctx.strokeStyle = line;
  ctx.lineWidth = 0.14;
  ctx.stroke();
  blob(ctx, 0, 0.24, 0.62 * w, 0.43, shell, line);   // wide shell
  // Goofy eyes: each one looks its own way.
  for (const [x, y, r, lookX, lookY] of [[-0.23, -0.52, 0.19, -0.3, -0.25], [0.23, -0.4, 0.16, 0.35, 0.3]]) {
    blob(ctx, x, y, r, r, WHITE, line);
    dot(ctx, x + lookX * r, y + lookY * r, r * 0.52, r * 0.52, INK);
  }
  dot(ctx, -0.4 * w, 0.2, 0.1, 0.07, CRAB_LIGHT);    // cheeks
  dot(ctx, 0.4 * w, 0.2, 0.1, 0.07, CRAB_LIGHT);
  ctx.beginPath();                               // wobbly smile
  ctx.moveTo(-0.24, 0.12);
  ctx.bezierCurveTo(-0.12, 0.32, -0.02, 0.14, 0.06, 0.22);
  ctx.bezierCurveTo(0.14, 0.3, 0.2, 0.2, 0.25, 0.09);
  ctx.strokeStyle = INK;
  ctx.lineWidth = LINE;
  ctx.stroke();
  ctx.beginPath();                               // zigzag across the shell
  ctx.moveTo(-0.42 * w, 0.46);
  [-0.28, -0.14, 0, 0.14, 0.28, 0.42].forEach((x, i) => ctx.lineTo(x * w, i % 2 ? 0.46 : 0.57));
  ctx.strokeStyle = WHITE;
  ctx.lineWidth = 0.09;
  ctx.stroke();
}

// A small gold crown whose bottom edge sits at height `y`.
function crown(ctx, y) {
  ctx.beginPath();
  ctx.moveTo(-0.3, y);
  ctx.lineTo(-0.36, y - 0.36);
  ctx.lineTo(-0.15, y - 0.19);
  ctx.lineTo(0, y - 0.44);
  ctx.lineTo(0.15, y - 0.19);
  ctx.lineTo(0.36, y - 0.36);
  ctx.lineTo(0.3, y);
  ctx.closePath();
  paint(ctx, '#ffcf2e', '#9a6a00');
  dot(ctx, 0, y - 0.11, 0.06, 0.06, '#ff5d7a');
}

const DRAWERS = { frog, duck, turtle, fish, otter, dragonfly, crab };
// Where the bottom of the crown goes for each animal (top of its head).
const CROWN_Y = { frog: -0.64, duck: -0.76, turtle: -0.75, fish: -0.6, otter: -0.72, dragonfly: -0.68, crab: -0.6 };

export function drawAnimal(ctx, animalId, x, y, r, opts) {
  const o = opts || {};
  const id = Object.hasOwn(DRAWERS, animalId) ? animalId : 'frog';
  const round = o.round > 0 ? Math.min(o.round, 1) : 0;
  const w = 1 + 0.35 * round;
  const size = r * 0.92;                         // a little room for outline and wobble

  ctx.save();
  ctx.translate(x, y);
  if (Number.isFinite(o.bob)) {
    const beat = Math.sin(o.bob * 5);
    ctx.translate(0, (0.02 - Math.abs(beat) * 0.07) * r);   // little hop
    ctx.rotate(beat * 0.09);                                // about 5 degrees each way
    if (id === 'crab') {                                    // the crab rocks side to side more
      ctx.translate(beat * 0.04 * r, 0);
      ctx.rotate(beat * 0.07);
    }
  }
  ctx.scale(o.flip ? -size : size, size);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  DRAWERS[id](ctx, w, o.player, o.bob);
  if (o.crown) {
    if (id === 'crab') {                         // clumsy: its crown sits crooked
      ctx.translate(0.05, CROWN_Y.crab);
      ctx.rotate(0.3);
      crown(ctx, 0);
    } else crown(ctx, CROWN_Y[id]);
  }
  ctx.restore();
}
