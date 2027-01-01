import { test, assert, done } from './harness.js';
import * as hockey from '../src/games/hockey.js';
import { PLAYER_COLORS } from '../src/games/common.js';

const DT = 1 / 30;
const opts = (easy0 = false, easy1 = false) => ({
  players: [{ animal: 'frog', easy: easy0 }, { animal: 'duck', easy: easy1 }],
  seed: 7,
});
const at = (x, y) => ({ x, y, down: true });
const run = (s, seconds, inputs = [null, null]) => { for (let i = 0; i < Math.round(seconds * 30); i++) hockey.step(s, inputs, DT); };
// Moves both paddles out of the way so a test can send the puck wherever it likes.
function clearTable() {
  const s = hockey.create(opts());
  s.paddles = [{ x: 11, y: 140, vx: 0, vy: 0 }, { x: 11, y: 80, vx: 0, vy: 0 }];
  return s;
}
const finite = (s) => [s.puck.x, s.puck.y, s.puck.vx, s.puck.vy, ...s.paddles.flatMap((p) => [p.x, p.y])].every(Number.isFinite);
const inside = (s) => s.puck.x >= 7 && s.puck.x <= 93 && s.puck.y >= 7 && s.puck.y <= 213;

// A stand-in canvas: accepts any call, so drawing code can run without a screen.
const fakeCtx = () => new Proxy({}, {
  get: (t, k) => (k in t ? t[k] : () => ({ addColorStop() {} })),
  set: (t, k, v) => { t[k] = v; return true; },
});

test('create gives a valid state', () => {
  const s = hockey.create(opts(true, false));
  assert.equal(hockey.id, 'hockey');
  assert.equal(hockey.snapEvery, 1);
  assert.equal(s.over, false);
  assert.equal(s.winner, -1);
  assert.equal(s.players[0].animal, 'frog');
  assert.equal(s.players[0].easy, true);
  assert.equal(s.scores.join(), '0,0');
  assert(finite(s) && inside(s));
});

test('paddles stay in their own half', () => {
  const s = hockey.create(opts());
  run(s, 2, [at(-500, 0), at(900, 220)]);
  assert(s.paddles[0].x >= 11 && s.paddles[0].y >= 121, 'player 0 left its half');
  assert(s.paddles[1].x <= 89 && s.paddles[1].y <= 99, 'player 1 left its half');
});

test('paddles obey the speed cap, and the old easy flag has no effect', () => {
  const s = hockey.create(opts(true, false));
  s.puck = { x: 50, y: 110, vx: 0, vy: 0 };
  s.paddles = [{ x: 15, y: 200, vx: 0, vy: 0 }, { x: 15, y: 20, vx: 0, vy: 0 }];
  hockey.step(s, [at(95, 200), at(95, 20)], DT);
  assert.near(s.paddles[0].x - 15, 260 * DT, 0.001);
  assert.near(s.paddles[1].x - 15, 260 * DT, 0.001);
  run(s, 1, [at(0, 200), null]);
  assert.near(s.paddles[0].x, 11, 0.001);
});

test('the puck bounces off both side walls', () => {
  const s = clearTable();
  s.puck = { x: 90, y: 110, vx: 100, vy: 0 };
  run(s, 0.2);
  assert(s.puck.vx < 0 && inside(s), 'right wall');
  s.puck = { x: 10, y: 110, vx: -100, vy: 0 };
  run(s, 0.2);
  assert(s.puck.vx > 0 && inside(s), 'left wall');
});

test('60 seconds of wiggling paddles stays finite and inside the table', () => {
  for (const easy of [false, true]) {
    const s = hockey.create(opts(easy, easy));
    for (let i = 0; i < 1800; i++) {
      const t = i * DT;
      hockey.step(s, [
        at(50 + 48 * Math.sin(t * 2.3), 165 + 54 * Math.sin(t * 3.1)),
        at(50 + 48 * Math.sin(t * 1.7 + 1), 55 + 54 * Math.sin(t * 4.3)),
      ], DT);
      assert(finite(s), 'not finite at step ' + i);
      assert(inside(s), 'outside at step ' + i + ': ' + s.puck.x + ',' + s.puck.y);
      assert(Math.hypot(s.puck.vx, s.puck.vy) <= 170.001, 'too fast');
      if (s.over) break;
    }
  }
});

test('a puck in the bottom mouth scores for player 1 and is served to player 0', () => {
  const s = clearTable();
  s.puck = { x: 50, y: 190, vx: 0, vy: 150 };
  run(s, 0.3);
  assert.equal(s.scores.join(), '0,1');
  assert.equal(s.scoredOn, 0);
  assert(s.pause > 0);
  run(s, 1.2);
  assert.equal(s.pause, 0);
  assert(s.puck.y === 165 && s.puck.vx === 0 && s.puck.vy === 0, 'not served at rest to player 0');
  run(s, 5);
  assert(s.puck.vy === 0, 'a served puck should wait for the player');
});

test('a puck in the top mouth scores for player 0 and is served to player 1', () => {
  const s = clearTable();
  s.puck = { x: 40, y: 30, vx: 0, vy: -150 };
  run(s, 0.3);
  assert.equal(s.scores.join(), '1,0');
  run(s, 1.3);
  assert.equal(s.puck.y, 55);
});

test('the serve avoids a paddle already standing there', () => {
  const s = clearTable();
  s.paddles[0] = { x: 50, y: 165, vx: 0, vy: 0 };
  s.scoredOn = 0;
  s.pause = 0.01;
  run(s, DT);
  assert(Math.hypot(s.puck.x - 50, s.puck.y - 165) > 18);
});

test('the end wall outside the mouth bounces', () => {
  for (const [y, vy] of [[200, 150], [20, -150]]) {
    const s = clearTable();
    s.puck = { x: 85, y, vx: 0, vy };
    run(s, 0.3);
    assert.equal(s.scores.join(), '0,0');
    assert(s.puck.vy * vy < 0 && inside(s), 'did not bounce');
  }
});

test('five goals ends the round with the right winner, then nothing changes', () => {
  for (const winner of [0, 1]) {
    const s = clearTable();
    for (let n = 0; n < 5; n++) {
      assert.equal(s.over, false);
      s.paddles = [{ x: 11, y: 140, vx: 0, vy: 0 }, { x: 11, y: 80, vx: 0, vy: 0 }];
      s.puck = winner === 0 ? { x: 50, y: 20, vx: 0, vy: -150 } : { x: 50, y: 200, vx: 0, vy: 150 };
      run(s, 0.2);
      run(s, 1.3);
    }
    assert.equal(s.over, true);
    assert.equal(s.winner, winner);
    assert.equal(s.scores[winner], 5);
    const before = JSON.stringify(s);
    run(s, 1, [at(80, 160), at(80, 60)]);
    assert.equal(JSON.stringify(s), before);
  }
});

test('a fast paddle cannot pass through the puck', () => {
  for (const easy of [false, true]) {
    const s = hockey.create(opts(easy, easy));
    s.puck = { x: 50, y: 150, vx: 0, vy: 0 };
    s.paddles[0] = { x: 50, y: 200, vx: 0, vy: 0 };
    let touched = false;
    for (let i = 0; i < 20; i++) {
      hockey.step(s, [at(50, 121), null], DT);
      if (s.puck.vy < 0) touched = true;
      assert(s.puck.y < s.paddles[0].y, 'paddle got past the puck');
    }
    assert(touched);
  }
});

test('a fast puck cannot pass through a waiting paddle', () => {
  const s = hockey.create(opts(true, true));
  s.paddles[0] = { x: 50, y: 190, vx: 0, vy: 0 };
  s.puck = { x: 50, y: 125, vx: 0, vy: 170 };
  run(s, 1);
  assert.equal(s.scores.join(), '0,0');
});

test('a paddle pushing the puck into a corner does not get through it', () => {
  const s = hockey.create(opts());
  s.puck = { x: 7, y: 170, vx: 0, vy: 0 };
  s.paddles[0] = { x: 40, y: 170, vx: 0, vy: 0 };
  for (let i = 0; i < 30; i++) {
    hockey.step(s, [at(0, 170), null], DT);
    assert(finite(s) && inside(s));
    assert(Math.hypot(s.puck.x - s.paddles[0].x, s.puck.y - s.paddles[0].y) > 10, 'deep overlap');
  }
});

test('a puck resting by the center line gets nudged after 3 seconds', () => {
  const s = clearTable();
  s.scoredOn = 1;
  run(s, 2.8);
  assert.equal(s.puck.vy, 0);
  run(s, 0.4);
  assert(s.puck.vy < 0, 'should drift toward player 1');
});

test('junk input never throws or makes NaN', () => {
  const s = hockey.create(opts());
  const junk = [null, undefined, 'x', 5, {}, { x: NaN, y: NaN }, { x: 'a', y: null }, { x: 1e308, y: -1e308 }, { x: Infinity, y: 2 }, []];
  for (const a of junk) for (const b of junk) hockey.step(s, [a, b], DT);
  for (const bad of [null, undefined, 'no', []]) hockey.step(s, bad, DT);
  for (const dt of [NaN, -1, 0, Infinity, 1e9]) hockey.step(s, [at(50, 160), null], dt);
  assert(finite(s) && inside(s));
});

// A 216 x 516 canvas: 60 px top strip, 8 px edges, then exactly 2 pixels per table unit.
const touch = (u, v, me) => hockey.toInput(8 + u * 2, 68 + v * 2, 216, 516, me);

test('toInput maps the whole table, turned around for player 1', () => {
  let p = touch(10, 150, 0);
  assert.near(p.x, 10); assert.near(p.y, 150); assert.equal(p.down, true);
  p = touch(10, 150, 1);
  assert.near(p.x, 90); assert.near(p.y, 70);
  // My own goal end is the bottom of my screen.
  assert.near(touch(0, 220, 0).y, 220);
  assert.near(touch(0, 220, 1).y, 0);
});

test('a finger on the far half, or in the top strip, means the center line', () => {
  for (const me of [0, 1]) {
    assert.near(touch(30, 10, me).y, 110);
    assert.near(hockey.toInput(100, 0, 216, 516, me).y, 110);
  }
});

test('toInput clamps to my own half and survives junk', () => {
  for (const me of [0, 1]) {
    for (const [px, py, w, h] of [[-999, -999, 390, 800], [9999, 9999, 390, 800], [NaN, null, 390, 800], [5, 5, 0, 0], [1, 1, NaN, NaN]]) {
      const p = hockey.toInput(px, py, w, h, me);
      assert(Number.isFinite(p.x) && p.x >= 0 && p.x <= 100, 'x ' + p.x);
      assert(me === 0 ? p.y >= 110 && p.y <= 220 : p.y >= 0 && p.y <= 110, 'y ' + p.y);
    }
  }
});

// A canvas that remembers where each player's float ring (their biggest circle) and the table went.
function recordCtx() {
  const seen = { rings: [], rects: [] };
  let arc = null;
  const ctx = new Proxy({
    arc: (x, y, r) => { arc = { x, y, r }; },
    fill() { if (arc) seen.rings.push({ ...arc, color: this.fillStyle }); },
    fillRect: (x, y, w, h) => { seen.rects.push({ x, y, w, h }); },
  }, {
    get: (t, k) => (k in t ? t[k] : () => ({ addColorStop() {} })),
    set: (t, k, v) => { t[k] = v; return true; },
  });
  return { ctx, seen };
}

test('a finger on the drawn paddle maps back to the same table point', () => {
  for (const [w, h] of [[390, 844], [320, 560], [1024, 768], [844, 390]]) {
    for (const me of [0, 1]) {
      const want = me === 0 ? at(23, 151) : at(71, 42);
      const { ctx, seen } = recordCtx();
      hockey.draw(ctx, w, h, hockey.create(opts()), me, 0, want);
      const ring = seen.rings.filter((c) => c.color === PLAYER_COLORS[me]).sort((a, b) => b.r - a.r)[0];
      const got = hockey.toInput(ring.x, ring.y, w, h, me);
      assert.near(got.x, want.x, 1e-6, w + 'x' + h + ' player ' + me + ' x');
      assert.near(got.y, want.y, 1e-6, w + 'x' + h + ' player ' + me + ' y');
      // The table (second rectangle, after the water) stays below the exit button and on screen.
      const table = seen.rects[1];
      assert(table.y >= 60 && table.x >= 0 && table.x + table.w <= w && table.y + table.h <= h, 'table off screen');
    }
  }
});

test("the other player's paddle glides between snapshots", () => {
  const s = hockey.create(opts());
  const ctx = fakeCtx();
  hockey.draw(ctx, 390, 844, s, 0, 0, null);
  s.paddles[1] = { x: 80, y: 30, vx: 0, vy: 0 };
  hockey.draw(ctx, 390, 844, s, 0, 1 / 60, null);
  assert(s.view.paddle.x > 50 && s.view.paddle.x < 80, 'jumped or stuck: ' + s.view.paddle.x);
  for (let i = 2; i < 40; i++) hockey.draw(ctx, 390, 844, s, 0, i / 60, null);
  assert.near(s.view.paddle.x, 80, 0.1);
});

test('snapshot and applySnapshot round trip', () => {
  const s = hockey.create(opts());
  s.puck = { x: 12.3456, y: 202.2222, vx: 33.333, vy: -44.444 };
  s.scores = [2, 3];
  s.pause = 0.5;
  s.scoredOn = 1;
  const snap = JSON.parse(JSON.stringify(hockey.snapshot(s)));
  assert(JSON.stringify(snap).length < 2000);
  assert.equal(snap.puck[0], 12.35);
  const g = hockey.create(opts());
  hockey.applySnapshot(g, snap);
  assert.equal(JSON.stringify(hockey.snapshot(g)), JSON.stringify(snap));
});

test('applySnapshot ignores junk', () => {
  const s = hockey.create(opts());
  const before = JSON.stringify(s);
  const junk = [null, undefined, 7, 'hi', [], {}, { puck: null, paddles: 'x', scores: [1] },
    { puck: [1, 2, NaN, 4], paddles: [null, [1]], pause: 'a', over: 'yes', winner: 9, scoredOn: {} }];
  for (const j of junk) hockey.applySnapshot(s, j);
  assert.equal(JSON.stringify(s), before);
  hockey.applySnapshot(s, { puck: [1e9, -1e9, 1e9, -1e9], scores: [99, -4] });
  assert(finite(s));
  assert.equal(s.scores.join(), '5,0');
});

test('bot gives a valid, repeatable input in its own half', () => {
  const s = hockey.create(opts());
  for (const me of [0, 1]) {
    const a = hockey.bot(s, me, 1.5);
    assert.equal(JSON.stringify(a), JSON.stringify(hockey.bot(s, me, 1.5)));
    assert(Number.isFinite(a.x) && a.x >= 0 && a.x <= 100 && a.down === true);
    assert(me === 0 ? a.y >= 110 : a.y <= 110);
  }
});

test('bot pushes back a puck resting on its half, and can be scored on', () => {
  const s = hockey.create(opts());
  s.puck = { x: 40, y: 50, vx: 0, vy: 0 };
  let returned = false;
  for (let i = 0; i < 300 && !returned; i++) {
    hockey.step(s, [null, hockey.bot(s, 1, i * DT)], DT);
    returned = s.puck.y > 110;
  }
  assert(returned, 'bot never sent the puck back');
  const g = hockey.create(opts());
  g.paddles[1] = { x: 11, y: 30, vx: 0, vy: 0 };
  g.puck = { x: 65, y: 70, vx: 0, vy: -170 };
  for (let i = 0; i < 30; i++) hockey.step(g, [null, hockey.bot(g, 1, i * DT)], DT);
  assert.equal(g.scores[0], 1);
});

test('draw and drawCard run in every state for both players', () => {
  const ctx = fakeCtx();
  const s = hockey.create(opts(true, false));
  for (const me of [0, 1]) {
    hockey.draw(ctx, 390, 800, s, me, 0, null);
    s.puck = { x: 30, y: me === 0 ? 40 : 180, vx: 10, vy: 10 };
    hockey.draw(ctx, 390, 800, s, me, 0.02, at(50, 200));
    s.pause = 1; s.scoredOn = 0;
    hockey.draw(ctx, 1024, 768, s, me, 0.04, at(NaN, 0));
    s.over = true; s.winner = 1;
    hockey.draw(ctx, 320, 560, s, me, 0.06, null);
    s.over = false; s.pause = 0;
  }
  assert(Number.isFinite(s.view.puck.x) && Number.isFinite(s.view.paddle.y));
  hockey.drawCard(ctx, 120);
});

// ---- the giant lily pad ----

// Steps a match and notes the play time at which each giant spell begins.
function giantStarts(seed, seconds, goals = false) {
  const s = hockey.create({ ...opts(), seed });
  const starts = [];
  let count = 0;
  for (let i = 0; i < seconds * 30; i++) {
    s.paddles = [{ x: 11, y: 140, vx: 0, vy: 0 }, { x: 11, y: 80, vx: 0, vy: 0 }];
    // A goal every five seconds, or else a puck parked out of the way.
    if (s.pause === 0) s.puck = goals && i % 150 === 149 ? { x: 50, y: 7.1, vx: 0, vy: -100 } : { x: 70, y: 170, vx: 0, vy: 0 };
    s.scores = [0, 0];
    const paused = s.pause > 0;
    hockey.step(s, [null, null], DT);
    if (s.giantCount > count) {
      count = s.giantCount;
      assert(!paused, 'a spell began during a goal pause');
      starts.push(s.played);
    }
  }
  return starts;
}

test('giant spells start at seeded play times, never in a goal pause', () => {
  const a = giantStarts(7, 90);
  assert(a.length >= 4, 'too few: ' + a.length);
  assert(a[0] >= 8 && a[0] <= 14.1, 'first at ' + a[0]);
  for (let i = 1; i < a.length; i++) assert(a[i] - a[i - 1] >= 13.9 && a[i] - a[i - 1] <= 22.1, 'gap ' + (a[i] - a[i - 1]));
  assert.equal(JSON.stringify(giantStarts(7, 90)), JSON.stringify(a));
  assert(JSON.stringify(giantStarts(8, 90)) !== JSON.stringify(a), 'seed ignored');
  const withGoals = giantStarts(7, 90, true);
  assert(withGoals.length >= 3);
  withGoals.forEach((t, i) => assert.near(t, a[i], 0.05, 'goal pauses should not count'));
});

test('the pad grows smoothly to 2.2 times and shrinks back', () => {
  const s = clearTable();
  s.puck = { x: 70, y: 170, vx: 0, vy: 0 };
  s.nextGiant = 0;
  let last = hockey.puckRadius(s), most = last, steps = 0;
  assert.equal(last, 7);
  do {
    hockey.step(s, [null, null], DT);
    s.nextGiant = 1e9;
    const r = hockey.puckRadius(s);
    assert(Math.abs(r - last) < 1.3, 'jumped from ' + last + ' to ' + r);
    last = r; most = Math.max(most, r); steps++;
  } while (s.giant > 0);
  assert.near(most, 15.4, 1e-6);
  assert.equal(last, 7);
  assert.near(steps * DT, 7, 0.1);
});

test('a pad growing beside a wall or in a corner is pushed inside', () => {
  for (const [x, y] of [[7, 170], [93, 50], [7, 7], [93, 213], [7, 213], [93, 7], [20, 7]]) {
    const s = clearTable();
    s.paddles = [{ x: 50, y: 150, vx: 0, vy: 0 }, { x: 50, y: 60, vx: 0, vy: 0 }];
    s.puck = { x, y, vx: 0, vy: 0 };
    s.nextGiant = 0;
    run(s, 1);
    const r = hockey.puckRadius(s);
    assert.near(r, 15.4, 1e-6);
    assert(s.puck.x >= r && s.puck.x <= 100 - r && s.puck.y >= r && s.puck.y <= 220 - r, x + ',' + y + ' -> ' + s.puck.x + ',' + s.puck.y);
    assert.equal(s.scores.join(), '0,0');
  }
  // A slow pad leaving a wall while it grows keeps its speed.
  const s = clearTable();
  s.puck = { x: 7, y: 170, vx: 10, vy: 0 };
  s.nextGiant = 0;
  run(s, 0.5);
  assert(s.puck.vx > 8, 'growth slowed it to ' + s.puck.vx);
});

test('long giant-heavy play stays finite and inside, and goals still count', () => {
  for (let seed = 1; seed <= 4; seed++) {
    const s = hockey.create({ ...opts(), seed });
    let goals = 0, giantSteps = 0;
    for (let i = 0; i < 5400; i++) {
      const t = i * DT + seed;
      if (i % 240 === 0) s.nextGiant = s.played; // far more spells than usual
      if (s.over) break;
      const before = s.scores[0] + s.scores[1];
      hockey.step(s, [
        at(50 + 60 * Math.sin(t * 2.3), 165 + 70 * Math.sin(t * 3.1)),
        at(50 + 60 * Math.sin(t * 1.7 + 1), 55 + 70 * Math.sin(t * 4.3)),
      ], DT);
      assert(finite(s), 'not finite');
      assert(s.events.length <= 10, 'too many events');
      if (s.scores[0] + s.scores[1] > before) { goals++; assert.equal(s.giant, 0); continue; }
      if (s.pause > 0) continue;
      const r = hockey.puckRadius(s), { x, y } = s.puck;
      if (s.giant > 0) giantSteps++;
      const endGap = Math.abs(x - 50) <= 22 ? 7 : r; // the goal mouth lets the pad in
      assert(x >= r - 1e-6 && x <= 100 - r + 1e-6 && y >= endGap - 1e-6 && y <= 220 - endGap + 1e-6,
        'outside at ' + i + ': ' + x + ',' + y + ' r ' + r);
    }
    assert(giantSteps > 100, 'hardly any giant play: ' + giantSteps);
  }
});

test('a giant pad scores only when its center reaches the end', () => {
  const s = clearTable();
  s.giant = 4;
  s.puck = { x: 50, y: 30, vx: 0, vy: -100 };
  run(s, 0.1);
  assert(s.puck.y > 7 && s.scores[0] === 0, 'scored early');
  run(s, 0.3);
  assert.equal(s.scores.join(), '1,0');
  assert.equal(s.giant, 0, 'a goal ends the spell');
  assert.equal(hockey.puckRadius(s), 7);
});

test('a fast paddle cannot tunnel through a giant pad, nor the pad through a paddle', () => {
  const s = hockey.create(opts());
  s.giant = 5;
  s.puck = { x: 50, y: 150, vx: 0, vy: 0 };
  s.paddles[0] = { x: 50, y: 205, vx: 0, vy: 0 };
  for (let i = 0; i < 20; i++) {
    hockey.step(s, [at(50, 121), null], DT);
    assert(s.puck.y < s.paddles[0].y, 'paddle got past the pad');
  }
  const g = hockey.create(opts(true, true));
  g.giant = 5;
  g.paddles[0] = { x: 50, y: 190, vx: 0, vy: 0 };
  g.puck = { x: 50, y: 125, vx: 0, vy: 170 };
  run(g, 1);
  assert.equal(g.scores.join(), '0,0');
});

// Starts a spell with the given score and puck, and returns the state right after.
function startSpell(scores, puck) {
  const s = clearTable();
  for (const p of s.paddles) p.x = -500; // off the table, so only the drift is measured
  s.scores = scores;
  s.puck = puck;
  s.nextGiant = 0;
  hockey.step(s, [null, null], DT);
  return s;
}

test('the drift happens only for someone behind, and only to a slow pad', () => {
  for (const scores of [[0, 0], [2, 2]]) {
    const s = startSpell(scores, { x: 60, y: 110, vx: 0, vy: 0 });
    assert(s.puck.vx === 0 && s.puck.vy === 0, 'drifted when level');
  }
  assert(startSpell([0, 1], { x: 60, y: 90, vx: 0, vy: 0 }).puck.vy > 0, 'player 0 is behind');
  assert(startSpell([3, 1], { x: 60, y: 130, vx: 0, vy: 0 }).puck.vy < 0, 'player 1 is behind');
  assert.near(startSpell([0, 1], { x: 60, y: 90, vx: 90, vy: 0 }).puck.vy, 0, 1e-9, 'a fast pad is left alone');
});

test('the drift is gentle, never aimed at a goal, and stops short of one', () => {
  for (const i of [0, 1]) {
    for (let x = 16; x <= 84; x += 4) {
      for (let off = 0; off <= 90; off += 10) {
        const y = i === 0 ? 110 - off : 110 + off;
        const s = startSpell(i === 0 ? [0, 2] : [2, 0], { x, y, vx: 0, vy: 0 });
        const { vx, vy } = s.puck;
        assert(Math.hypot(vx, vy) <= 38.001, 'too fast');
        assert((i === 0 ? vy : -vy) > 0, 'not toward the player behind');
        const endX = s.puck.x + vx * (((i === 0 ? 220 : 0) - s.puck.y) / vy);
        assert(Math.abs(endX - 50) > 22, 'aimed into the goal from ' + x + ',' + y);
        run(s, 12);
        assert(Math.abs(s.puck.y - 110) < 70 && s.scores[1 - i] === 2, 'slid too far: ' + s.puck.y);
      }
    }
  }
});

// ---- events for cheering ----

test('hits, wall bounces and goals are recorded, then expire', () => {
  const s = hockey.create(opts());
  s.puck = { x: 50, y: 170, vx: 0, vy: 100 };
  s.paddles = [{ x: 50, y: 190, vx: 0, vy: 0 }, { x: 11, y: 30, vx: 0, vy: 0 }]; // nothing to hit on the way back
  run(s, 0.1);
  const hit = s.events.find((e) => e.kind === 'hit');
  assert(hit && hit.who === 0 && hit.y > 170 && hit.y < 190, 'no hit');
  run(s, 2);
  assert(!s.events.some((e) => e.kind === 'hit'), 'did not expire');

  const w = clearTable();
  w.puck = { x: 90, y: 110, vx: 100, vy: 0 };
  run(w, 0.1);
  assert(w.events.length === 1 && w.events[0].kind === 'wall' && w.events[0].x === 100);

  const g = clearTable();
  g.puck = { x: 50, y: 30, vx: 0, vy: -150 };
  run(g, 0.3);
  const goalEvent = g.events.find((e) => e.kind === 'goal');
  assert(goalEvent && goalEvent.who === 0 && goalEvent.y === 0);
  run(g, 1.5);
  assert.equal(g.events.length, 0);
});

test('events and the giant spell reach the guest, and draw for both players', () => {
  const s = clearTable();
  s.scores = [1, 0];
  s.puck = { x: 50, y: 30, vx: 0, vy: -150 };
  run(s, 0.3);
  s.giant = 3;
  s.events.push({ kind: 'hit', who: 1, x: 40, y: 60, step: s.step }, { kind: 'wall', who: -1, x: 0, y: 60, step: s.step });
  const snap = JSON.parse(JSON.stringify(hockey.snapshot(s)));
  const g = hockey.create(opts());
  hockey.applySnapshot(g, snap);
  assert.equal(JSON.stringify(hockey.snapshot(g)), JSON.stringify(snap));
  assert.equal(hockey.puckRadius(g), hockey.puckRadius(s));
  g.pause = 0; // the trail only follows a pad in play
  for (const me of [0, 1]) {
    for (let i = 0; i < 20; i++) {
      g.puck = { x: 20 + i * 3, y: 100, vx: 90, vy: 0 };
      hockey.draw(fakeCtx(), 390, 844, g, me, i / 60, null);
    }
  }
});

test('applySnapshot rejects junk in the new fields', () => {
  const s = hockey.create(opts());
  const before = JSON.stringify(s);
  for (const j of [{ step: -1, giant: 'x', events: 'no' }, { step: NaN, giant: NaN, events: {} }]) hockey.applySnapshot(s, j);
  assert.equal(JSON.stringify(s), before);
  const bad = [null, 5, {}, { kind: 'boom', who: 0, x: 1, y: 1, step: 1 }, { kind: 'hit', who: 7, x: 1, y: 1, step: 1 },
    { kind: 'hit', who: 0, x: NaN, y: 1, step: 1 }];
  hockey.applySnapshot(s, { events: bad, giant: 1e9 });
  assert.equal(s.events.length, 0);
  assert.equal(s.giant, 7);
  hockey.applySnapshot(s, { events: Array(500).fill({ kind: 'goal', who: 1, x: 1e9, y: -5, step: 2, extra: 'z' }) });
  assert.equal(s.events.length, 10);
  assert.equal(JSON.stringify(s.events[0]), JSON.stringify({ kind: 'goal', who: 1, x: 100, y: 0, step: 2 }));
});

// ---- quiet catch-up help ----

const withHelp = (catchUp) => hockey.create({ ...opts(), catchUp });

test('no catch-up help when level or ahead', () => {
  const s = hockey.create(opts());
  run(s, 2);
  assert.equal(s.help.join(), '0,0');
  s.scores = [3, 0];
  run(s, 2);
  assert.equal(s.help[0], 0);
});

test('a side three goals behind eases up to a bigger, faster paddle, then loses it', () => {
  const s = clearTable();
  s.scores = [0, 3];
  run(s, DT);
  assert(s.help[0] > 0 && s.help[0] < 0.1, 'jumped to ' + s.help[0]);
  run(s, 1.5);
  assert.equal(s.help.join(), '1,0');
  s.paddles[0] = { x: 50, y: 180, vx: 0, vy: 0 };
  hockey.step(s, [at(100, 180), null], DT);
  assert.near(s.paddles[0].x - 50, 260 * 1.25 * DT, 0.001);
  run(s, 1, [at(0, 220), null]);
  assert.near(s.paddles[0].x, 11 * 1.3, 0.001);
  assert.near(s.paddles[0].y, 220 - 11 * 1.3, 0.001);
  // A puck 19 units away is clear of a normal paddle (reach 18) and touches the helped one.
  s.paddles[0] = { x: 50, y: 180, vx: 0, vy: 0 };
  s.puck = { x: 50, y: 161, vx: 0, vy: 0 };
  hockey.step(s, [null, null], DT);
  assert.near(s.paddles[0].y - s.puck.y, 7 + 11 * 1.3, 0.001);
  s.scores = [3, 3];
  run(s, 1.5);
  assert.equal(s.help.join(), '0,0');
});

test('a side that may not be helped never is, and junk means both may', () => {
  const s = withHelp([true, false]);
  s.scores = [4, 0];
  run(s, 2);
  assert.equal(s.help.join(), '0,0');
  for (const junk of [undefined, null, 'no', 5, [], [false], [0, 1], [false, false, false], {}]) {
    assert.equal(withHelp(junk).catchUp.join(), 'true,true');
  }
  assert.equal(withHelp([false, false]).catchUp.join(), 'false,false');
});

test('the guest gets the same help as the host, junk help is refused, and it draws', () => {
  const host = clearTable(), guest = hockey.create(opts());
  host.scores = [0, 3];
  run(host, 0.5);
  hockey.applySnapshot(guest, JSON.parse(JSON.stringify(hockey.snapshot(host))));
  assert.near(guest.help[0], host.help[0], 0.006);
  assert.equal(guest.help[1], 0);
  const before = JSON.stringify(guest);
  for (const help of [undefined, null, 'x', [1], [NaN, 0], ['1', 0]]) hockey.applySnapshot(guest, { help });
  assert.equal(JSON.stringify(guest), before);
  hockey.applySnapshot(guest, { help: [99, -99] });
  assert.equal(guest.help.join(), '1,0');
  for (const me of [0, 1]) hockey.draw(fakeCtx(), 390, 844, guest, me, 1, at(50, 160));
});

done();
