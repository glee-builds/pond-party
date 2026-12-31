import { test, assert, done } from './harness.js';
import * as hockey from '../src/games/hockey.js';
import { EASY_FACTOR } from '../src/config.js';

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
  s.paddles = [{ x: 11, y: 180, vx: 0, vy: 0 }, { x: 11, y: 120, vx: 0, vy: 0 }];
  return s;
}
const finite = (s) => [s.puck.x, s.puck.y, s.puck.vx, s.puck.vy, ...s.paddles.flatMap((p) => [p.x, p.y])].every(Number.isFinite);
const inside = (s) => s.puck.x >= 7 && s.puck.x <= 93 && s.puck.y >= 7 && s.puck.y <= 293;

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
  run(s, 2, [at(-500, 0), at(900, 300)]);
  assert(s.paddles[0].x >= 11 && s.paddles[0].y >= 161, 'player 0 left its half');
  assert(s.paddles[1].x <= 89 && s.paddles[1].y <= 139, 'player 1 left its half');
});

test('paddles obey the speed cap, slower and smaller when easy', () => {
  const s = hockey.create(opts(true, false));
  s.puck = { x: 50, y: 150, vx: 0, vy: 0 };
  s.paddles = [{ x: 15, y: 280, vx: 0, vy: 0 }, { x: 15, y: 20, vx: 0, vy: 0 }];
  hockey.step(s, [at(95, 280), at(95, 20)], DT);
  assert.near(s.paddles[0].x - 15, 260 * EASY_FACTOR * DT, 0.001);
  assert.near(s.paddles[1].x - 15, 260 * DT, 0.001);
  run(s, 1, [at(0, 280), null]);
  assert.near(s.paddles[0].x, 11 * EASY_FACTOR, 0.001);
});

test('the puck bounces off both side walls', () => {
  const s = clearTable();
  s.puck = { x: 90, y: 150, vx: 100, vy: 0 };
  run(s, 0.2);
  assert(s.puck.vx < 0 && inside(s), 'right wall');
  s.puck = { x: 10, y: 150, vx: -100, vy: 0 };
  run(s, 0.2);
  assert(s.puck.vx > 0 && inside(s), 'left wall');
});

test('60 seconds of wiggling paddles stays finite and inside the table', () => {
  for (const easy of [false, true]) {
    const s = hockey.create(opts(easy, easy));
    for (let i = 0; i < 1800; i++) {
      const t = i * DT;
      hockey.step(s, [
        at(50 + 48 * Math.sin(t * 2.3), 225 + 74 * Math.sin(t * 3.1)),
        at(50 + 48 * Math.sin(t * 1.7 + 1), 75 + 74 * Math.sin(t * 4.3)),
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
  s.puck = { x: 50, y: 270, vx: 0, vy: 150 };
  run(s, 0.3);
  assert.equal(s.scores.join(), '0,1');
  assert.equal(s.scoredOn, 0);
  assert(s.pause > 0);
  run(s, 1.2);
  assert.equal(s.pause, 0);
  assert(s.puck.y > 150 && s.puck.vx === 0 && s.puck.vy === 0, 'not served at rest to player 0');
  run(s, 5);
  assert(s.puck.vy === 0, 'a served puck should wait for the player');
});

test('a puck in the top mouth scores for player 0 and is served to player 1', () => {
  const s = clearTable();
  s.puck = { x: 40, y: 30, vx: 0, vy: -150 };
  run(s, 0.3);
  assert.equal(s.scores.join(), '1,0');
  run(s, 1.3);
  assert(s.puck.y < 150);
});

test('the serve avoids a paddle already standing there', () => {
  const s = clearTable();
  s.paddles[0] = { x: 50, y: 220, vx: 0, vy: 0 };
  s.scoredOn = 0;
  s.pause = 0.01;
  run(s, DT);
  assert(Math.hypot(s.puck.x - 50, s.puck.y - 220) > 18);
});

test('the end wall outside the mouth bounces', () => {
  for (const [y, vy] of [[280, 150], [20, -150]]) {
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
      s.paddles = [{ x: 11, y: 180, vx: 0, vy: 0 }, { x: 11, y: 120, vx: 0, vy: 0 }];
      s.puck = winner === 0 ? { x: 50, y: 20, vx: 0, vy: -150 } : { x: 50, y: 280, vx: 0, vy: 150 };
      run(s, 0.2);
      run(s, 1.3);
    }
    assert.equal(s.over, true);
    assert.equal(s.winner, winner);
    assert.equal(s.scores[winner], 5);
    const before = JSON.stringify(s);
    run(s, 1, [at(80, 200), at(80, 80)]);
    assert.equal(JSON.stringify(s), before);
  }
});

test('a fast paddle cannot pass through the puck', () => {
  for (const easy of [false, true]) {
    const s = hockey.create(opts(easy, easy));
    s.puck = { x: 50, y: 200, vx: 0, vy: 0 };
    s.paddles[0] = { x: 50, y: 280, vx: 0, vy: 0 };
    let touched = false;
    for (let i = 0; i < 20; i++) {
      hockey.step(s, [at(50, 165), null], DT);
      if (s.puck.vy < 0) touched = true;
      assert(s.puck.y < s.paddles[0].y, 'paddle got past the puck');
    }
    assert(touched);
  }
});

test('a fast puck cannot pass through a waiting paddle', () => {
  const s = hockey.create(opts(true, true));
  s.paddles[0] = { x: 50, y: 270, vx: 0, vy: 0 };
  s.puck = { x: 50, y: 180, vx: 0, vy: 170 };
  run(s, 1);
  assert.equal(s.scores.join(), '0,0');
});

test('a paddle pushing the puck into a corner does not get through it', () => {
  const s = hockey.create(opts());
  s.puck = { x: 7, y: 250, vx: 0, vy: 0 };
  s.paddles[0] = { x: 40, y: 250, vx: 0, vy: 0 };
  for (let i = 0; i < 30; i++) {
    hockey.step(s, [at(0, 250), null], DT);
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
  for (const dt of [NaN, -1, 0, Infinity, 1e9]) hockey.step(s, [at(50, 200), null], dt);
  assert(finite(s) && inside(s));
});

test('toInput maps both players, mirrored for player 1', () => {
  // 200 x 300 canvas: exactly 2 pixels per unit, no margins.
  let p = hockey.toInput(20, 40, 200, 300, 0);
  assert.near(p.x, 10); assert.near(p.y, 170); assert.equal(p.down, true);
  p = hockey.toInput(20, 40, 200, 300, 1);
  assert.near(p.x, 90); assert.near(p.y, 130);
  assert.near(hockey.toInput(0, 300, 200, 300, 0).y, 300);
  assert.near(hockey.toInput(0, 300, 200, 300, 1).y, 0);
});

test('toInput clamps to my own half and survives junk', () => {
  for (const me of [0, 1]) {
    for (const [px, py, w, h] of [[-999, -999, 390, 800], [9999, 9999, 390, 800], [NaN, null, 390, 800], [5, 5, 0, 0], [1, 1, NaN, NaN]]) {
      const p = hockey.toInput(px, py, w, h, me);
      assert(Number.isFinite(p.x) && p.x >= 0 && p.x <= 100, 'x ' + p.x);
      assert(me === 0 ? p.y >= 150 && p.y <= 300 : p.y >= 0 && p.y <= 150, 'y ' + p.y);
    }
  }
});

test('snapshot and applySnapshot round trip', () => {
  const s = hockey.create(opts());
  s.puck = { x: 12.3456, y: 222.2222, vx: 33.333, vy: -44.444 };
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
    assert(me === 0 ? a.y >= 150 : a.y <= 150);
  }
});

test('bot pushes back a puck resting on its half, and can be scored on', () => {
  const s = hockey.create(opts());
  s.puck = { x: 40, y: 70, vx: 0, vy: 0 };
  let returned = false;
  for (let i = 0; i < 300 && !returned; i++) {
    hockey.step(s, [null, hockey.bot(s, 1, i * DT)], DT);
    returned = s.puck.y > 150;
  }
  assert(returned, 'bot never sent the puck back');
  const g = hockey.create(opts());
  g.paddles[1] = { x: 11, y: 30, vx: 0, vy: 0 };
  g.puck = { x: 65, y: 90, vx: 0, vy: -170 };
  for (let i = 0; i < 30; i++) hockey.step(g, [null, hockey.bot(g, 1, i * DT)], DT);
  assert.equal(g.scores[0], 1);
});

// A stand-in canvas: accepts any call, so drawing code can run without a screen.
const fakeCtx = () => new Proxy({}, {
  get: (t, k) => (k in t ? t[k] : () => ({ addColorStop() {} })),
  set: (t, k, v) => { t[k] = v; return true; },
});

test('draw and drawCard run in every state for both players', () => {
  const ctx = fakeCtx();
  const s = hockey.create(opts(true, false));
  for (const me of [0, 1]) {
    hockey.draw(ctx, 390, 800, s, me, 0, null);
    s.puck = { x: 30, y: me === 0 ? 40 : 260, vx: 10, vy: 10 };
    hockey.draw(ctx, 390, 800, s, me, 0.02, at(50, 200));
    s.pause = 1; s.scoredOn = 0;
    hockey.draw(ctx, 1024, 768, s, me, 0.04, at(NaN, 0));
    s.over = true; s.winner = 1;
    hockey.draw(ctx, 320, 560, s, me, 0.06, null);
    s.over = false; s.pause = 0;
  }
  assert(Number.isFinite(s.view.x) && Number.isFinite(s.view.y));
  hockey.drawCard(ctx, 120);
});

done();
