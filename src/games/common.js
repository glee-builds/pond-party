// Small helpers every game shares. No drawing-library or network code in here.

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);

// A repeatable random number source: the same seed gives the same numbers.
export function makeRandom(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Moves `pos` ({x, y}) toward (tx, ty) by at most speed * dt. Changes pos in place.
export function moveToward(pos, tx, ty, speed, dt) {
  const dx = tx - pos.x, dy = ty - pos.y;
  const d = Math.hypot(dx, dy);
  const stepLen = speed * dt;
  if (d <= stepLen || d === 0) { pos.x = tx; pos.y = ty; return d; }
  pos.x += (dx / d) * stepLen;
  pos.y += (dy / d) * stepLen;
  return stepLen;
}

// Fits a field of fw x fh game units inside a w x h pixel canvas, centered, keeping its shape.
// Returns { scale, ox, oy }: pixel = game * scale + offset.
export function fitField(w, h, fw, fh, pad = 0) {
  const scale = Math.min((w - pad * 2) / fw, (h - pad * 2) / fh);
  return { scale, ox: (w - fw * scale) / 2, oy: (h - fh * scale) / 2 };
}

// The two players' colors. Player 0 is also drawn with spots and player 1 with stripes,
// so they can be told apart without color.
export const PLAYER_COLORS = ['#ff8a3d', '#8a5cf6'];
export const PLAYER_LIGHT = ['#ffc79e', '#c9b3ff'];
export const POND = { water: '#3ba7d9', deep: '#2a8cc0', light: '#7ccbee', pad: '#4cb65a', padDark: '#2f8f45' };

// The clumsy crab that both players team up against in "together" mode. Red, drawn with a
// zigzag pattern so it can be told apart from both players without color.
export const CRAB_COLOR = '#e5484d';
export const CRAB_LIGHT = '#f7a6a8';

// Who won a round. 0 or 1: that player. TIE: nobody. In together mode: TEAM_WON or CRAB_WON.
export const TIE = -1;
export const TEAM_WON = 2;
export const CRAB_WON = 3;

// Quiet catch-up help, for games where two players play against each other. Returns how much
// help a side gets, from 0 (level, or ahead) up to 1 (far behind). `mine` and `theirs` are the
// two scores so far and `full` is the gap at which the help is at its strongest. A small gap
// gives no help at all, so an even game is left alone.
export function catchUp(mine, theirs, full) {
  const gap = (Number(theirs) || 0) - (Number(mine) || 0);
  const start = full * 0.2;
  if (!(full > 0) || gap <= start) return 0;
  return clamp((gap - start) / (full - start), 0, 1);
}
// The most the help changes things: a side that is far behind moves this much faster and has a
// brush or paddle this much bigger. Gentle on purpose, so it is felt more than seen.
export const CATCH_UP_SPEED = 0.25;
export const CATCH_UP_SIZE = 0.3;
