import { test, assert, done } from './harness.js';
import * as berry from '../src/games/berry.js';

const DT = 1 / 30;
const make = (seed = 7, easy = [false, false], team = false) =>
  berry.create({ players: [{ animal: 'frog', easy: easy[0] }, { animal: 'duck', easy: easy[1] }], seed, team });
const makeTeam = (seed = 7) => make(seed, [false, false], true);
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

test('the old easy flag has no effect', () => {
  const s = make(7, [true, false]);
  run(s, [{ x: 10, y: 135 }, { x: 10, y: 25 }], 10);
  assert.near(s.players[0].x, s.players[1].x, 1e-9);
  assert(s.players[0].x < 50);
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
  const [a, b] = s.players;
  assert.equal(s.winner, a.score === b.score ? -1 : a.score > b.score ? 0 : 1);
  assert.equal(a.count, 8);
  assert.equal(b.count, 12);
  assert.equal(s.eaten.length, 20);
  assert.equal(s.spawned, 20);
  assert.equal(s.berries.length, 0);
});

test('equal scores are a tie', () => {
  const s = make();
  s.goldSpawns = [];          // no lucky berries, so equal counts are equal scores
  for (const b of s.berries) b.golden = false;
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

// Lists which plopped-in berries were golden, by eating them one at a time.
const goldenPlaces = (seed) => {
  const s = make(seed), found = [], seen = new Set();
  while (!s.over) {
    for (const b of s.berries) if (!seen.has(b.n)) { seen.add(b.n); if (b.golden) found.push([b.n, b.x, b.y]); }
    feed(s, 0);
    run(s, [null, null], 20);
  }
  return found;
};

test('golden berries: same seed same places, never first, well spaced', () => {
  let total = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const found = goldenPlaces(seed);
    total += found.length;
    assert(found.length >= 2 && found.length <= 3, 'count ' + found.length);
    assert(found[0][0] >= 3, 'too early');
    for (let i = 1; i < found.length; i++) assert(found[i][0] - found[i - 1][0] >= 5, 'too close');
    if (seed < 5) assert.equal(JSON.stringify(found), JSON.stringify(goldenPlaces(seed)));
  }
  assert(total > 260, 'usually three, got ' + total);
});

test('a golden berry is worth 3', () => {
  const s = make();
  s.berries[0].golden = true;
  feed(s, 1);
  assert.equal(s.players[1].count, 1);
  assert.equal(s.players[1].score, 3);
  assert.equal(s.gold, '1');
});

test('the higher score wins even with fewer berries', () => {
  const s = make();
  s.goldSpawns = [];
  for (const b of s.berries) b.golden = false;
  for (let i = 0; i < 20; i++) {
    if (i < 8) s.berries[0].golden = true; // player 0: 8 golden = 24
    feed(s, i < 8 ? 0 : 1);                // player 1: 12 ordinary = 12
    run(s, [null, null], 20);
  }
  assert.equal(s.over, true);
  assert(s.players[0].count < s.players[1].count);
  assert.equal(s.winner, 0);
});

test('eat events are recorded, round-trip and expire', () => {
  const host = make(), guest = make();
  feed(host, 1);
  assert.equal(host.events.length, 1);
  assert.equal(host.events[0].kind, 'eat');
  assert.equal(host.events[0].who, 1);
  berry.applySnapshot(guest, JSON.parse(JSON.stringify(berry.snapshot(host))));
  assert.equal(JSON.stringify(guest.events), JSON.stringify(host.events.map((e) => ({ ...e, x: Math.round(e.x * 100) / 100, y: Math.round(e.y * 100) / 100 }))));
  run(host, [null, null], 30);
  assert.equal(host.events.length, 0);
});

// Steers each player to the nearest berry, the way someone who keeps at it would.
const chase = (s, who) => {
  const p = s.players[who];
  let best = null, d = Infinity;
  for (const b of s.berries) {
    const e = Math.hypot(b.x - p.x, b.y - p.y);
    if (e < d) { best = b; d = e; }
  }
  return best ? { x: best.x, y: best.y, down: true } : null;
};

const inPond = (c) => Number.isFinite(c.x) && Number.isFinite(c.y) && c.x >= 7 && c.x <= 93 && c.y >= 7 && c.y <= 153;

test('team mode has a crab that moves, stays in the pond and never eats gold', () => {
  assert.equal(make().crab, null);
  for (let seed = 1; seed <= 20; seed++) {
    const s = makeTeam(seed);
    assert.equal(s.crab.x, 50); assert.equal(s.crab.y, 80);
    let moved = 0;
    for (let i = 0; i < 3000; i++) {
      const { x, y } = s.crab;
      berry.step(s, [null, null], DT);
      moved += Math.hypot(s.crab.x - x, s.crab.y - y);
      assert(inPond(s.crab), 'outside');
    }
    assert(moved > 50, 'crab hardly moved');
    assert([...s.gold].every((g) => g === '0'), 'crab ate gold');
    assert([...s.eaten].every((w) => w === '2' || w === '0' || w === '1'));
  }
});

test('team mode survives junk inputs', () => {
  const s = makeTeam();
  const junk = [null, undefined, 'x', {}, { x: NaN, y: 1 }, { x: 1e308, y: -1e308 }];
  for (let i = 0; i < 300; i++) berry.step(s, [junk[i % 6], junk[(i + 1) % 6]], i % 7 ? DT : NaN);
  assert(inPond(s.crab) && allFinite(s));
});

// Plays team rounds over many seeds and returns how many berries the crab got in each.
const teamRounds = (move, easy) => {
  const scores = [];
  for (let seed = 1; seed <= 40; seed++) {
    const s = make(seed, [false, easy], true);
    for (let i = 0; i < 30 * 300 && !s.over; i++) berry.step(s, [move(s, 0, i * DT), move(s, 1, i * DT)], DT);
    assert.equal(s.over, true);
    assert.equal(s.winner, 2, 'seed ' + seed);
    assert.equal(s.crab.score + s.players[0].count + s.players[1].count, 20);
    scores.push(s.crab.score);
  }
  return scores.sort((a, b) => a - b);
};
const summary = (label, c) => (typeof console !== 'undefined' ? console.log : print)(
  'crab berries, ' + label + ': min ' + c[0] + ', median ' + c[20] + ', max ' + c[39]
  + ', mean ' + (c.reduce((a, b) => a + b, 0) / c.length).toFixed(1));

test('players who never stop chasing beat the crab, though it still gets some', () => {
  for (const easy of [false, true]) {
    const scores = teamRounds(chase, easy);
    summary('full-speed chasing' + (easy ? ', one easy' : ''), scores);
    assert(scores.reduce((a, b) => a + b, 0) >= 20, 'crab hardly competes');
  }
});

test('against relaxed players (the computer player\'s pace) the crab visibly competes', () => {
  const scores = teamRounds(berry.bot, false);
  summary('relaxed pace', scores);
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
  assert(mean >= 2.5 && mean <= 6, 'mean ' + mean);
});

test('a team round where nobody moves keeps running, waiting on the golden berries', () => {
  const s = makeTeam();
  run(s, [null, null], 30 * 600);
  assert.equal(s.over, false);
  assert(s.crab.score > 5);
});

test('the crab can win', () => {
  const s = makeTeam();
  s.goldSpawns = [];
  for (const b of s.berries) b.golden = false;
  for (let i = 0; i < 30 * 600 && !s.over; i++) berry.step(s, [null, null], DT);
  assert.equal(s.over, true);
  assert.equal(s.winner, 3);
});

test('team snapshot round trip, and bad team snapshots are rejected', () => {
  const host = makeTeam(), guest = makeTeam();
  for (let i = 0; i < 200; i++) berry.step(host, [chase(host, 0), null], DT);
  const snap = JSON.stringify(berry.snapshot(host));
  assert(snap.length < 2000);
  berry.applySnapshot(guest, JSON.parse(snap));
  assert.equal(JSON.stringify(berry.snapshot(guest)), snap);
  assert.equal(guest.crab.score, host.crab.score);

  const good = berry.snapshot(makeTeam());
  const s = makeTeam(), before = JSON.stringify(s);
  const bad = [{ ...good, t: false }, { ...good, k: undefined }, { ...good, k: [NaN, 1] }, { ...good, k: 'crab' },
    { ...good, w: 0 }, { ...good, e: '2', g: '1' }, { ...good, e: '2', g: '' },
    { ...good, v: [[2, 1, 1, 1, 0, 0]] }, { ...good, v: [[0, 1, 1, 0, 0, 99]] }, { ...good, v: 'no' }, { ...good, n: -1 }];
  for (const j of bad) berry.applySnapshot(s, j);
  assert.equal(JSON.stringify(s), before);

  const versus = make(), was = JSON.stringify(versus);
  berry.applySnapshot(versus, good);
  berry.applySnapshot(versus, { ...berry.snapshot(make()), e: '2', g: '0' });
  assert.equal(JSON.stringify(versus), was);
});

test('team draw runs without bad numbers', () => {
  const s = makeTeam();
  s.berries[0].golden = true;
  feed(s, 0);
  berry.draw(fakeCanvas(), 320, 560, s, 0, 1, null);
  for (let i = 0; i < 100; i++) berry.step(s, [null, null], DT);
  berry.draw(fakeCanvas(), 1024, 768, s, 1, 4, null);
});

test('finalScores gives each side a number for the end screen', () => {
  const s = berry.create({ players: [{ animal: 'frog', easy: false }, { animal: 'duck', easy: false }], seed: 3 });
  const f = berry.finalScores(s);
  assert.equal(f.players.length, 2);
  assert.equal(f.players[0], 0);
  assert.equal(f.crab, null);
  const t = berry.create({ players: [{ animal: 'frog', easy: false }, { animal: 'duck', easy: false }], seed: 3, team: true });
  assert.equal(berry.finalScores(t).crab, 0);
});

// ---------- quiet catch-up help ----------

const withHelp = (catchUp, team = false) =>
  berry.create({ players: [{ animal: 'frog' }, { animal: 'duck' }], seed: 7, team, catchUp });

test('no catch-up help when level or ahead', () => {
  const s = make();
  run(s, [null, null], 60);
  assert.equal(s.help.join(), '0,0');
  s.players[0].score = 6;
  run(s, [null, null], 60);
  assert.equal(s.help[0], 0);
});

test('a side behind by the full gap eases up to faster, longer-reaching help, then loses it', () => {
  const s = make();
  s.players[1].score = 4;
  run(s, [null, null], 1);
  assert(s.help[0] > 0 && s.help[0] < 0.1, 'jumped to ' + s.help[0]);
  run(s, [null, null], 40);
  assert.equal(s.help[0], 1);
  assert.equal(s.help[1], 0);
  const x = s.players[0].x;
  berry.step(s, [{ x: 0, y: 135 }, null], DT);
  assert.near(x - s.players[0].x, 70 * 1.25 * DT, 1e-9);
  // 12 units away is out of reach normally (10.5) and within it when helped (13.65).
  Object.assign(s.berries[0], { x: s.players[0].x + 12, y: s.players[0].y });
  const level = make();
  Object.assign(level.berries[0], { x: level.players[0].x + 12, y: level.players[0].y });
  berry.step(level, [null, null], DT);
  berry.step(s, [null, null], DT);
  assert.equal(level.eaten, '');
  assert.equal(s.eaten, '0');
  s.players[0].score = s.players[1].score = 4;
  run(s, [null, null], 40);
  assert.equal(s.help.join(), '0,0');
});

test('a side that may not be helped never is, and junk means both may', () => {
  const s = withHelp([true, false]);
  s.players[0].score = 8;
  run(s, [null, null], 60);
  assert.equal(s.help.join(), '0,0');
  for (const junk of [undefined, null, 'no', 5, [], [false], [0, 1], [false, false, false], {}]) {
    assert.equal(withHelp(junk).catchUp.join(), 'true,true');
  }
  assert.equal(withHelp([false, false]).catchUp.join(), 'false,false');
});

test('teammates and the crab get no catch-up help', () => {
  const s = withHelp(undefined, true);
  s.players[1].score = 9;
  s.crab.score = 9;
  run(s, [null, null], 60);
  assert.equal(s.help.join(), '0,0');
});

test('the guest gets the same help as the host, and junk help is refused', () => {
  const host = make(), guest = make();
  host.goldSpawns = [];
  for (const b of host.berries) b.golden = false;
  for (let i = 0; i < 4; i++) { feed(host, 1); run(host, [null, null], 20); }
  assert(host.help[0] > 0.9, 'help ' + host.help[0]);
  berry.applySnapshot(guest, JSON.parse(JSON.stringify(berry.snapshot(host))));
  assert.near(guest.help[0], host.help[0], 0.006);
  assert.equal(guest.help[1], 0);
  berry.draw(fakeCanvas(), 390, 700, guest, 0, 2, null);
  const before = JSON.stringify(guest), good = berry.snapshot(host);
  for (const h of [undefined, null, 'x', [1], [NaN, 0], ['1', 0]]) berry.applySnapshot(guest, { ...good, h });
  assert.equal(JSON.stringify(guest), before);
  berry.applySnapshot(guest, { ...good, h: [99, -99] });
  assert.equal(guest.help.join(), '1,0');
});

done();
