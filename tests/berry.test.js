import { test, assert, done } from './harness.js';
import * as berry from '../src/games/berry.js';

const DT = 1 / 30;
const make = (seed = 7, easy = [false, false]) =>
  berry.create({ players: [{ animal: 'frog', easy: easy[0] }, { animal: 'duck', easy: easy[1] }], seed });
const run = (s, inputs, steps) => { for (let i = 0; i < steps; i++) berry.step(s, inputs, DT); };
// Puts one berry right on top of a player and steps once.
const feed = (s, who) => {
  const p = s.players[who];
  Object.assign(s.berries[0], { x: p.x, y: p.y });
  berry.step(s, [null, null], DT);
};
const allFinite = (s) => s.players.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.count))
  && s.berries.every((b) => Number.isFinite(b.x) && Number.isFinite(b.y) && Number.isFinite(b.age));

test('create gives a valid state with 3 berries', () => {
  const s = make();
  assert.equal(s.over, false);
  assert.equal(s.winner, -1);
  assert.equal(s.berries.length, 3);
  assert.equal(s.players[1].animal, 'duck');
  assert(s.players[0].y > s.players[1].y, 'player 0 starts below player 1');
  assert(allFinite(s));
});

test('animals stay put until touched, then swim toward the finger', () => {
  const s = make();
  run(s, [null, null], 30);
  assert.equal(s.players[0].y, 135);
  run(s, [{ x: 50, y: 90, down: true }, null], 6);
  assert.near(s.players[0].y, 121, 0.01); // 6 steps at 70 units a second
  assert.equal(s.players[1].y, 25);
});

test('an animal never leaves the field', () => {
  const s = make();
  for (const [x, y] of [[-1e9, -1e9], [1e9, 1e9], [-50, 500], [500, -50]]) {
    run(s, [{ x, y }, { x, y }], 200);
    for (const p of s.players) assert(p.x >= 7 && p.x <= 93 && p.y >= 7 && p.y <= 153, 'outside: ' + p.x + ',' + p.y);
  }
});

test('touching eats a berry and a new one arrives after a pause', () => {
  const s = make();
  feed(s, 0);
  assert.equal(s.players[0].count, 1);
  assert.equal(s.eaten, '0');
  assert.equal(s.berries.length, 2);
  run(s, [null, null], 13);
  assert.equal(s.berries.length, 2, 'too soon');
  run(s, [null, null], 2);
  assert.equal(s.berries.length, 3);
});

test('new berries keep away from the animals', () => {
  for (let seed = 1; seed < 100; seed++) {
    const s = make(seed);
    for (const b of s.berries) for (const p of s.players) assert(Math.hypot(b.x - p.x, b.y - p.y) > 20, 'seed ' + seed);
  }
});

test('same seed gives the same berries, another seed does not', () => {
  const a = make(42), b = make(42), c = make(43);
  assert.equal(JSON.stringify(a.berries), JSON.stringify(b.berries));
  assert(JSON.stringify(a.berries) !== JSON.stringify(c.berries));
  feed(a, 0); feed(b, 0);
  run(a, [null, null], 30); run(b, [null, null], 30);
  assert.equal(JSON.stringify(a.berries), JSON.stringify(b.berries));
});

test('an easy player is slower', () => {
  const s = make(7, [true, false]);
  run(s, [{ x: 10, y: 135 }, { x: 10, y: 25 }], 10);
  assert.near(50 - s.players[0].x, (50 - s.players[1].x) * 0.7, 0.001);
});

test('junk inputs never throw or make NaN', () => {
  const s = make();
  const junk = [null, undefined, 'hello', 5, {}, { x: NaN, y: NaN }, { x: 'a', y: 'b' }, { x: 1e308, y: -1e308 }, { x: Infinity, y: 0 }];
  for (const j of junk) {
    berry.step(s, [j, j], DT);
    berry.step(s, j, DT);
  }
  for (const dt of [NaN, -5, 1e9, undefined]) berry.step(s, [{ x: 0, y: 0 }, null], dt);
  assert(allFinite(s));
  const input = berry.toInput(NaN, 1e12, 390, 700, 0);
  assert(Number.isFinite(input.x) && Number.isFinite(input.y));
});

test('toInput maps screen points into the field, the same for both players', () => {
  const low = berry.toInput(-100, -100, 390, 700, 0), high = berry.toInput(9999, 9999, 390, 700, 1);
  assert.equal(low.x, 0); assert.equal(low.y, 0);
  assert.equal(high.x, 100); assert.equal(high.y, 160);
  assert.equal(berry.toInput(100, 300, 390, 700, 0).y, berry.toInput(100, 300, 390, 700, 1).y);
});

test('the round ends after 20 berries with the right winner and no 21st', () => {
  const s = make();
  for (let i = 0; i < 20; i++) {
    assert(!s.over, 'over too early at ' + i);
    feed(s, i < 12 ? 1 : 0);
    run(s, [null, null], 20);
  }
  assert.equal(s.over, true);
  assert.equal(s.winner, 1);
  assert.equal(s.eaten.length, 20);
  assert.equal(s.spawned, 20);
  assert.equal(s.berries.length, 0);
});

test('equal counts are a tie', () => {
  const s = make();
  for (let i = 0; i < 20; i++) { feed(s, i % 2); run(s, [null, null], 20); }
  assert.equal(s.winner, -1);
});

test('step does nothing once over', () => {
  const s = make();
  s.over = true;
  const before = JSON.stringify(s);
  run(s, [{ x: 0, y: 0 }, { x: 0, y: 0 }], 5);
  assert.equal(JSON.stringify(s), before);
});

test('snapshot round trip', () => {
  const host = make(), guest = make();
  feed(host, 1);
  run(host, [{ x: 20, y: 40 }, { x: 80, y: 90 }], 25);
  const snap = JSON.stringify(berry.snapshot(host));
  assert(snap.length < 2000);
  berry.applySnapshot(guest, JSON.parse(snap));
  assert.equal(JSON.stringify(berry.snapshot(guest)), snap);
});

test('applySnapshot ignores junk', () => {
  const s = make();
  const good = berry.snapshot(s);
  const before = JSON.stringify(s);
  const bad = [null, undefined, 3, 'x', [], {},
    { ...good, p: [[NaN, 1], [1, 1]] }, { ...good, p: [[1, 1]] }, { ...good, c: [1, 0] }, { ...good, e: '2' },
    { ...good, e: '0'.repeat(21), c: [21, 0] }, { ...good, b: 'no' }, { ...good, b: [[1, 1, 9, 0]] },
    { ...good, b: [null] }, { ...good, o: 'yes' }, { ...good, w: 5 }];
  for (const j of bad) berry.applySnapshot(s, j);
  assert.equal(JSON.stringify(s), before);
});

test('the bot returns a valid input and can finish a round slowly', () => {
  const s = make();
  let steps = 0;
  for (; steps < 30 * 600 && !s.over; steps++) {
    const input = berry.bot(s, 1, steps * DT);
    assert(input.x >= 0 && input.x <= 100 && input.y >= 0 && input.y <= 160 && input.down === true);
    const { x, y } = s.players[1];
    berry.step(s, [null, input], DT);
    assert(Math.hypot(s.players[1].x - x, s.players[1].y - y) < 70 * DT * 0.7, 'bot too fast');
  }
  assert.equal(s.over, true);
  assert.equal(s.winner, 1);
});

// A stand-in canvas: every method does nothing, but bad numbers are reported.
const fakeCanvas = () => new Proxy({}, {
  get: (t, key) => key in t ? t[key] : (...args) => {
    if (args.some((a) => typeof a === 'number' && !Number.isFinite(a))) throw new Error(String(key) + ' got a bad number');
  },
});

test('draw and drawCard run without bad numbers', () => {
  const s = make();
  feed(s, 0); feed(s, 1);
  for (const [w, h] of [[320, 560], [1024, 768]]) berry.draw(fakeCanvas(), w, h, s, 0, 1.5, null);
  s.over = true;
  berry.draw(fakeCanvas(), 390, 700, s, 1, 2, null);
  berry.drawCard(fakeCanvas(), 120);
});

done();
