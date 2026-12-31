import { test, assert, done } from './harness.js';
import { create, step, snapshot, applySnapshot, toInput, bot, id, snapEvery } from '../src/games/paint.js';

const DT = 1 / 30;
const make = (easy0 = false, easy1 = false) =>
  create({ players: [{ animal: 'frog', easy: easy0 }, { animal: 'duck', easy: easy1 }], seed: 7 });
const run = (s, inputs, n) => { for (let i = 0; i < n; i++) step(s, inputs, DT); };
const at = (x, y) => ({ x, y, down: true });
const painted = (s, c) => s.grid.filter((v) => v === c).length;
const inside = (p) => p.x >= 7 && p.x <= 93 && p.y >= 7 && p.y <= 153;
// A grid with `one` cells for player 0, `two` for player 1, rest water.
const gridOf = (one, two) => new Array(640).fill(0).map((_, i) => (i < one ? 1 : i < one + two ? 2 : 0));

test('create gives a valid state', () => {
  const s = make(false, true);
  assert.equal(id, 'paint');
  assert.equal(snapEvery, 2);
  assert.equal(s.over, false);
  assert.equal(s.winner, -1);
  assert.equal(s.grid.length, 640);
  assert.equal(s.players[0].animal, 'frog');
  assert.equal(s.players[1].easy, true);
  assert(s.players[0].y > 80 && s.players[1].y < 80, 'start at bottom and top');
});

test('animals stay put and paint nothing before a touch', () => {
  const s = make();
  const before = JSON.stringify(s.players);
  run(s, [null, null], 30);
  assert.equal(JSON.stringify(s.players), before);
  assert.equal(painted(s, 0), 640);
});

test('an animal swims toward its finger and never leaves the pond', () => {
  const s = make();
  const y = s.players[0].y;
  step(s, [at(50, 0), null], DT);
  assert.near(y - s.players[0].y, 70 * DT, 1e-6);
  run(s, [at(-500, 9999), at(9999, -500)], 300);
  assert(inside(s.players[0]) && inside(s.players[1]), 'inside');
  assert.near(s.players[0].x, 7);
  assert.near(s.players[1].x, 93);
});

test('cells get painted and can be painted over', () => {
  const s = make();
  run(s, [at(7, 153), null], 90);
  assert(painted(s, 1) > 20, 'painted');
  const corner = 31 * 20; // bottom left cell
  assert.equal(s.grid[corner], 1);
  run(s, [null, at(7, 153)], 150);
  assert.equal(s.grid[corner], 2);
});

test('every corner can be reached by the brush', () => {
  const s = make();
  for (const [x, y] of [[0, 0], [100, 0], [100, 160], [0, 160]]) run(s, [at(x, y), null], 120);
  for (const i of [0, 19, 620, 639]) assert.equal(s.grid[i], 1, 'corner ' + i);
});

test('an easy player is slower', () => {
  const s = make(false, true);
  const y0 = s.players[0].y, y1 = s.players[1].y;
  step(s, [at(50, 80), at(50, 80)], DT);
  assert.near(s.players[1].y - y1, (y0 - s.players[0].y) * 0.7, 1e-6);
});

test('junk inputs never throw or make NaN', () => {
  const junk = [null, undefined, 0, 'hi', [], {}, { x: NaN, y: 1 }, { x: '5', y: '5' },
    { x: Infinity, y: -Infinity }, { x: 1e308, y: -1e308 }, { x: null, y: null }];
  const s = make();
  for (const a of junk) for (const b of junk) step(s, [a, b], DT);
  step(s, null, DT);
  step(s, [], DT);
  for (const dt of [NaN, -1, 0, Infinity, 1e9, 'x']) step(s, [at(0, 0), at(100, 160)], dt);
  for (const p of s.players) assert(Number.isFinite(p.x) && Number.isFinite(p.y) && inside(p), 'position');
});

test('the round ends at 92% with the right winner', () => {
  // 92% of 640 is 588.8, so 589 cells are needed.
  const short = make();
  short.grid = gridOf(300, 288);
  step(short, [null, null], DT);
  assert.equal(short.over, false);

  for (const [one, two, winner] of [[400, 189, 0], [189, 400, 1], [295, 295, -1]]) {
    const s = make();
    s.grid = gridOf(one, two);
    step(s, [null, null], DT);
    assert.equal(s.over, true);
    assert.equal(s.winner, winner);
  }
});

test('step does nothing once over', () => {
  const s = make();
  s.grid = gridOf(400, 200);
  step(s, [null, null], DT);
  const before = JSON.stringify(s);
  run(s, [at(0, 0), at(100, 160)], 30);
  assert.equal(JSON.stringify(s), before);
});

test('snapshot and applySnapshot round trip, and stay small', () => {
  const host = make(), guest = make();
  run(host, [at(10, 40), at(90, 120)], 45);
  const wire = JSON.stringify(snapshot(host));
  assert(wire.length < 2000, 'size ' + wire.length);
  applySnapshot(guest, JSON.parse(wire));
  assert.equal(guest.grid.join(''), host.grid.join(''));
  assert.near(guest.players[0].x, host.players[0].x, 0.051);
  assert.near(guest.players[1].y, host.players[1].y, 0.051);
  assert.equal(guest.over, host.over);
  assert.equal(guest.winner, host.winner);
});

test('applySnapshot ignores junk', () => {
  const s = make();
  const before = JSON.stringify(s);
  const good = snapshot(make());
  const bad = [null, undefined, 5, 'x', [], {},
    { ...good, p: null }, { ...good, p: [[1, 2]] }, { ...good, p: [[1, 2], [NaN, 3]] },
    { ...good, p: [[1, 2], ['4', 3]] }, { ...good, g: 12 }, { ...good, g: '012' },
    { ...good, g: '3'.repeat(640) }, { ...good, over: 'yes' }, { ...good, winner: 7 }];
  for (const snap of bad) applySnapshot(s, snap);
  assert.equal(JSON.stringify(s), before);
  applySnapshot(s, { ...good, p: [[1e308, -1e308], [50, 50]] });
  assert(inside(s.players[0]), 'huge positions are clamped');
});

test('toInput turns pixels into pond units and stays in the pond', () => {
  for (const [w, h] of [[320, 560], [390, 844], [1180, 820]]) {
    const middle = toInput(w / 2, h / 2, w, h, 0);
    assert.near(middle.x, 50, 0.01);
    const corner = toInput(-99, 99999, w, h, 1);
    assert.equal(corner.x, 0);
    assert.equal(corner.y, 160);
    assert.equal(corner.down, true);
  }
  const junk = toInput(NaN, undefined, 390, 844, 0);
  assert(Number.isFinite(junk.x) && Number.isFinite(junk.y));
});

test('bot gives valid, repeatable input and can finish a round', () => {
  const play = () => {
    const s = make();
    for (let n = 0; n < 30 * 300 && !s.over; n++) {
      const inputs = [bot(s, 0, n * DT), bot(s, 1, n * DT)];
      for (const i of inputs) {
        assert(Number.isFinite(i.x) && Number.isFinite(i.y) && i.down === true, 'shape');
        assert(i.x >= 0 && i.x <= 100 && i.y >= 0 && i.y <= 160, 'range');
      }
      step(s, inputs, DT);
    }
    return s;
  };
  const a = play();
  assert(a.over, 'finished within five minutes');
  assert.equal(snapshot(a).g, snapshot(play()).g);
});

done();
