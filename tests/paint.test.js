import { test, assert, done } from './harness.js';
import { create, step, snapshot, applySnapshot, toInput, bot, id, snapEvery } from '../src/games/paint.js';
import { TIE, TEAM_WON, CRAB_WON } from '../src/games/common.js';

const DT = 1 / 30;
const make = (easy0 = false, easy1 = false) =>
  create({ players: [{ animal: 'frog', easy: easy0 }, { animal: 'duck', easy: easy1 }], seed: 7 });
const run = (s, inputs, n) => { for (let i = 0; i < n; i++) step(s, inputs, DT); };
const at = (x, y) => ({ x, y, down: true });
const painted = (s, c) => s.grid.filter((v) => v === c).length;
const inside = (p) => p.x >= 7 && p.x <= 93 && p.y >= 7 && p.y <= 153;
// A grid with `one` cells for player 0, `two` for player 1, rest water.
const gridOf = (one, two) => new Array(640).fill(0).map((_, i) => (i < one ? 1 : i < one + two ? 2 : 0));

// Steps until the count-up begins, or until a limit.
const toTally = (s, inputs) => { for (let n = 0; n < 30 * 60 && s.phase === 'play'; n++) step(s, inputs, DT); };
const finish = (s) => run(s, [null, null], 30 * 5);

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

test('the old easy flag has no effect', () => {
  const s = make(false, true);
  const y0 = s.players[0].y, y1 = s.players[1].y;
  step(s, [at(50, 80), at(50, 80)], DT);
  assert.near(s.players[1].y - y1, y0 - s.players[0].y, 1e-6);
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
  assert(Number.isFinite(s.timeLeft) && Number.isFinite(s.tallyT), 'clock');
  toTally(s, [{ x: NaN }, at(1, 1)]);
  for (const a of junk) for (const dt of [NaN, 'x', Infinity, DT]) step(s, [a, a], dt);
  assert(Number.isFinite(s.tallyT), 'count-up');
});

test('the clock does not run until someone gives an input', () => {
  const s = make();
  run(s, [null, null], 30 * 60);
  run(s, [{ x: NaN, y: 1 }, {}], 30);
  assert.equal(s.timeLeft, 40);
  assert.equal(s.phase, 'play');
  step(s, [null, at(50, 80)], DT);
  assert.near(s.timeLeft, 40 - DT);
  run(s, [null, null], 30); // once started it keeps going
  assert.near(s.timeLeft, 39 - DT);
});

test('the round enters the count-up after 40 seconds, then nothing moves or paints', () => {
  const s = make();
  run(s, [at(10, 150), null], 30 * 40 - 1);
  assert.equal(s.phase, 'play');
  step(s, [at(10, 150), null], DT);
  assert.equal(s.phase, 'tally');
  assert.equal(s.timeLeft, 0);
  assert.equal(s.over, false);
  const before = JSON.stringify([s.players, s.grid]);
  run(s, [at(90, 10), at(10, 90)], 60);
  assert.equal(JSON.stringify([s.players, s.grid]), before);
});

test('over comes only after the count-up, with the right winner', () => {
  for (const [one, two, winner] of [[300, 200, 0], [200, 300, 1], [250, 250, -1], [301, 300, 0], [0, 0, -1]]) {
    const s = make();
    s.grid = gridOf(one, two);
    s.timeLeft = DT;
    step(s, [at(s.players[0].x, s.players[0].y), null], DT);
    assert.equal(s.phase, 'tally');
    run(s, [null, null], 104); // one step short of 3.5 seconds
    assert.equal(s.over, false);
    assert.equal(s.winner, -1);
    step(s, [null, null], DT);
    assert.equal(s.over, true);
    assert.equal(s.winner, winner, one + ' to ' + two);
  }
});

test('nearly full is not the end, completely full is', () => {
  const near = make();
  near.grid = gridOf(400, 239);
  step(near, [null, null], DT);
  assert.equal(near.phase, 'play');

  const full = make();
  full.grid = gridOf(400, 240);
  step(full, [null, null], DT);
  assert.equal(full.phase, 'tally');
  finish(full);
  assert.equal(full.over, true);
  assert.equal(full.winner, 0);
});

test('step does nothing once over', () => {
  const s = make();
  s.grid = gridOf(400, 240);
  finish(s);
  assert.equal(s.over, true);
  const before = JSON.stringify(s);
  run(s, [at(0, 0), at(100, 160)], 30);
  assert.equal(JSON.stringify(s), before);
});

test('the snapshot carries the phase, time left and count-up progress', () => {
  const host = make(), guest = make();
  run(host, [at(10, 40), at(90, 120)], 45);
  applySnapshot(guest, JSON.parse(JSON.stringify(snapshot(host))));
  assert.equal(guest.phase, 'play');
  assert.near(guest.timeLeft, 38.5, 0.006);
  toTally(host, [at(10, 40), at(90, 120)]);
  run(host, [null, null], 30);
  const wire = JSON.stringify(snapshot(host));
  assert(wire.length < 2000, 'size ' + wire.length);
  applySnapshot(guest, JSON.parse(wire));
  assert.equal(guest.phase, 'tally');
  assert.equal(guest.timeLeft, 0);
  assert.near(guest.tallyT, 1, 0.006);
  assert.equal(guest.grid.join(''), host.grid.join(''));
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
    { ...good, g: '3'.repeat(640) }, { ...good, phase: 'party' }, { ...good, left: '3' },
    { ...good, left: NaN }, { ...good, tally: null }, { ...good, tally: Infinity }, { ...good, over: 'yes' }, { ...good, winner: 7 }];
  for (const snap of bad) applySnapshot(s, snap);
  assert.equal(JSON.stringify(s), before);
  applySnapshot(s, { ...good, p: [[1e308, -1e308], [50, 50]] });
  assert(inside(s.players[0]), 'huge positions are clamped');
  applySnapshot(s, { ...good, left: 1e9, tally: -5 });
  assert.equal(s.timeLeft, 40);
  assert.equal(s.tallyT, 0);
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

// ---------- the rainbow bubble ----------

const seeded = (seed, team = false) =>
  create({ players: [{ animal: 'frog' }, { animal: 'duck' }], seed, team });
const rest = (s) => [at(s.players[0].x, s.players[0].y), at(s.players[1].x, s.players[1].y)];
const elapsed = (s) => 40 - s.timeLeft;
const copy = (s) => JSON.parse(JSON.stringify(snapshot(s)));

// Plays a round where nobody swims, noting when and where each bubble came and went.
const watchBubbles = (seed) => {
  const s = seeded(seed), seen = [];
  let open = null;
  while (s.phase === 'play') {
    step(s, rest(s), DT);
    if (s.bubble && !open) seen.push(open = { at: elapsed(s), x: s.bubble.x, y: s.bubble.y });
    if (!s.bubble && open) { open.gone = elapsed(s); open = null; }
  }
  return seen;
};

test('bubbles follow the seed, never come in the last 4 seconds, and expire', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const seen = watchBubbles(seed);
    assert.equal(JSON.stringify(seen), JSON.stringify(watchBubbles(seed)));
    assert(seen.length >= 2, 'bubbles ' + seen.length);
    assert(seen[0].at >= 6 - DT && seen[0].at <= 10 + DT, 'first at ' + seen[0].at);
    seen.forEach((b, i) => {
      assert(b.at <= 36 + DT, 'late bubble ' + b.at);
      assert(b.x >= 12 && b.x <= 88 && b.y >= 12 && b.y <= 148, 'inside');
      if (b.gone !== undefined && b.at < 32) assert.near(b.gone - b.at, 7, 0.05);
      if (i) assert(b.at - seen[i - 1].at >= 8 - DT && b.at - seen[i - 1].at <= 12 + DT, 'gap');
    });
  }
  assert(JSON.stringify(watchBubbles(1)) !== JSON.stringify(watchBubbles(2)), 'seeds differ');
});

test('a bubble leans toward the player who is behind, away from both animals', () => {
  let near = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const s = seeded(seed);
    s.grid = gridOf(0, 200); // player 0 (at the bottom) is behind
    s.timeLeft = 30 + DT;
    step(s, rest(s), DT);
    assert(s.bubble, 'appeared');
    if (s.bubble.y >= 80) near++;
    for (const p of s.players) assert(Math.hypot(p.x - s.bubble.x, p.y - s.bubble.y) >= 30, 'clear of animals');
  }
  assert(near > 65 && near < 98, 'near the player behind: ' + near + ' of 100');
});

test('popping paints a big splash for the popper and records an event that travels and expires', () => {
  for (const who of [0, 1]) {
    const host = make(), guest = make();
    host.bubble = { x: 50, y: 80, age: 0 };
    host.players[who].x = 50;
    host.players[who].y = 93;
    const inputs = [null, null];
    inputs[who] = at(50, 92);
    step(host, inputs, DT);
    assert.equal(host.bubble, null);
    // A cell 22.6 units from the bubble, out of reach of the brush, got splashed.
    assert.equal(host.grid[11 * 20 + 9], who + 1);
    assert(painted(host, who + 1) > 70, 'big ' + painted(host, who + 1));
    assert.equal(host.events.length, 1);
    assert.equal(host.events[0].kind, 'pop');
    assert.equal(host.events[0].who, who);
    applySnapshot(guest, copy(host));
    assert.equal(JSON.stringify(guest.events), JSON.stringify([{ kind: 'pop', who, x: 50, y: 80, step: 1 }]));
    run(host, [null, null], 29);
    assert.equal(host.events.length, 1);
    step(host, [null, null], DT);
    assert.equal(host.events.length, 0);
  }
});

test('a bubble on the pond travels to the guest, and junk bubbles and events are refused', () => {
  const host = make(), guest = make();
  host.bubble = { x: 30, y: 40, age: 1.5 };
  applySnapshot(guest, copy(host));
  assert.equal(JSON.stringify(guest.bubble), JSON.stringify(host.bubble));
  const before = JSON.stringify(guest);
  const good = copy(make());
  const event = { kind: 'pop', who: 0, x: 1, y: 1, step: 1 };
  for (const bad of [{ bubble: 5 }, { bubble: [1, 2] }, { bubble: [1, 'a', 0] }, { events: null },
    { events: [null] }, { events: [{ ...event, who: 2 }] }, { events: [{ ...event, x: null }] },
    { events: [{ ...event, step: -1 }] }, { events: new Array(50).fill(event) }, { tick: 1.5 }]) {
    applySnapshot(guest, { ...good, ...bad });
  }
  assert.equal(JSON.stringify(guest), before);
});

// ---------- together mode ----------

// A sensible sweeper: player 0 mows the left half in lanes, player 1 the right half.
const sweeper = (s, i, mind) => {
  const p = s.players[i];
  const lanes = i === 0 ? [11, 31, 49] : [89, 69, 51];
  const goal = () => at(lanes[mind.lane], mind.down ? 150 : 10);
  if (Math.hypot(p.x - goal().x, p.y - goal().y) < 1) {
    mind.down = !mind.down;
    mind.lane = (mind.lane + 1) % 3;
  }
  return goal();
};
const teamRound = (seed, players) => {
  const s = seeded(seed, true);
  const minds = [{ lane: 0, down: false }, { lane: 0, down: true }];
  for (let n = 0; n < 30 * 60 && !s.over; n++) {
    const inputs = players === 'sweep' ? [sweeper(s, 0, minds[0]), sweeper(s, 1, minds[1])]
      : [bot(s, 0, n * DT), bot(s, 1, n * DT)];
    step(s, inputs, DT);
  }
  return s;
};

for (const players of ['sweep', 'bot']) {
  test('two active players (' + players + ') beat the crab, which still shows', () => {
    const shares = [];
    for (let seed = 1; seed <= 12; seed++) {
      const s = teamRound(seed * 7919, players);
      assert(s.over, 'over');
      assert.equal(s.winner, TEAM_WON);
      assert(painted(s, 3) > 0, 'crab painted');
      shares.push(painted(s, 3) / 640);
    }
    const mean = shares.reduce((a, b) => a + b) / shares.length;
    const out = typeof console !== 'undefined' ? console.log : print;
    out('crab share vs ' + players + ': mean ' + (mean * 100).toFixed(1) + '%, range ' +
      (Math.min(...shares) * 100).toFixed(1) + '% to ' + (Math.max(...shares) * 100).toFixed(1) + '%');
    assert(mean > 0.08 && mean < 0.28, 'mean share ' + mean);
  });
}

test('versus has no crab', () => {
  const s = make();
  run(s, [at(10, 10), at(90, 150)], 200);
  assert.equal(s.crab, undefined);
  assert.equal(painted(s, 3), 0);
});

test('the crab starts in the middle, waits for the first touch, then moves and paints inside the pond', () => {
  const s = seeded(3, true);
  assert.equal(s.crab.x, 50);
  assert.equal(s.crab.y, 80);
  run(s, [null, null], 90);
  assert.equal(painted(s, 0), 640);
  let travelled = 0, still = 0;
  const idle = rest(s);
  for (let n = 0; n < 30 * 39; n++) {
    const { x, y } = s.crab;
    step(s, idle, DT);
    const d = Math.hypot(s.crab.x - x, s.crab.y - y);
    assert(d <= 70 * 0.45 * DT + 1e-9, 'slow');
    travelled += d;
    if (d === 0) still++;
    assert(inside(s.crab), 'inside');
  }
  assert(travelled > 500, 'moved ' + travelled);
  assert(still >= 30 * 6, 'rests ' + still);
  assert(painted(s, 3) > 100, 'painted');
});

test('the crab never pops a bubble', () => {
  const s = seeded(3, true);
  for (let n = 0; n < 200; n++) {
    s.bubble = { x: s.crab.x, y: s.crab.y, age: 0 };
    step(s, rest(s), DT);
    assert(s.bubble, 'still there');
  }
  assert.equal(s.events.length, 0);
});

test('junk inputs in team mode never make NaN', () => {
  const s = seeded(5, true);
  const junk = [null, undefined, 'hi', {}, { x: NaN, y: 1 }, { x: 1e308, y: -1e308 }];
  for (let n = 0; n < 50; n++) for (const a of junk) for (const b of junk) step(s, [a, b], DT);
  step(s, null, DT);
  for (const dt of [NaN, -1, Infinity, 1e9]) step(s, [at(1, 1), null], dt);
  for (const p of [...s.players, s.crab]) assert(Number.isFinite(p.x) && Number.isFinite(p.y) && inside(p), 'position');
});

test('a team that never swims loses to the crab', () => {
  for (let seed = 1; seed <= 8; seed++) {
    const s = seeded(seed, true);
    const idle = rest(s);
    for (let n = 0; n < 30 * 60 && !s.over; n++) step(s, idle, DT);
    assert.equal(s.winner, CRAB_WON);
  }
});

test('winner codes: team or crab together, players or tie in versus', () => {
  const grid = (one, two, red) => new Array(640).fill(0)
    .map((_, i) => (i < one ? 1 : i < one + two ? 2 : i < one + two + red ? 3 : 0));
  for (const [team, one, two, red, winner] of [[true, 100, 100, 199, TEAM_WON], [true, 100, 100, 200, TEAM_WON],
    [true, 100, 100, 201, CRAB_WON], [false, 2, 1, 0, 0], [false, 1, 2, 0, 1], [false, 2, 2, 0, TIE]]) {
    const s = seeded(1, team);
    s.grid = grid(one, two, red);
    s.phase = 'tally';
    finish(s);
    assert.equal(s.winner, winner);
  }
});

test('the team snapshot carries the crab, and mismatched or junk ones are refused', () => {
  const host = seeded(9, true), guest = seeded(9, true), plain = seeded(9);
  run(host, [at(10, 40), at(90, 120)], 45);
  const wire = JSON.stringify(snapshot(host));
  assert(wire.length < 2000, 'size ' + wire.length);
  applySnapshot(guest, JSON.parse(wire));
  assert.equal(guest.grid.join(''), host.grid.join(''));
  assert.near(guest.crab.x, host.crab.x, 0.051);
  assert.near(guest.crab.y, host.crab.y, 0.051);

  const before = JSON.stringify([guest, plain]);
  applySnapshot(plain, JSON.parse(wire)); // team snapshot, versus round
  applySnapshot(guest, copy(plain)); // and the other way round
  applySnapshot(plain, { ...copy(plain), g: '3'.repeat(640) });
  applySnapshot(plain, { ...copy(plain), crab: [1, 1] });
  const good = JSON.parse(wire);
  for (const crab of [null, undefined, 'x', [1], [1, NaN], ['1', 2]]) applySnapshot(guest, { ...good, crab });
  applySnapshot(guest, { ...good, winner: 0 });
  applySnapshot(guest, { ...good, team: 1 });
  assert.equal(JSON.stringify([guest, plain]), before);
  applySnapshot(guest, { ...good, crab: [1e308, -1e308] });
  assert(inside(guest.crab), 'clamped');
});

// ---------- quiet catch-up help ----------

const withHelp = (catchUp, team = false) =>
  create({ players: [{ animal: 'frog' }, { animal: 'duck' }], seed: 7, team, catchUp });

test('no catch-up help when level or ahead', () => {
  const s = make();
  run(s, [null, null], 60);
  assert.equal(s.help.join(), '0,0');
  s.grid = gridOf(300, 100);
  run(s, [null, null], 60);
  assert.equal(s.help[0], 0);
});

test('a side far behind eases up to a faster swim and a wider brush, then loses it', () => {
  const s = make();
  s.grid = gridOf(0, 300); // the top of the pond, well away from player 0
  run(s, [null, null], 1);
  assert(s.help[0] > 0 && s.help[0] < 0.1, 'jumped to ' + s.help[0]);
  run(s, [null, null], 40);
  assert.equal(s.help.join(), '1,0');
  const y = s.players[0].y;
  step(s, [at(50, 0), null], DT);
  assert.near(y - s.players[0].y, 70 * 1.25 * DT, 1e-9);
  // From (50, 139) this square is about 11.8 away: past the usual brush, inside the helped one.
  const cell = 25 * 20 + 9;
  for (const [state, want] of [[s, 1], [make(), 0]]) {
    Object.assign(state.players[0], { x: 50, y: 140 });
    step(state, [at(50, 139), null], DT);
    assert.equal(state.grid[cell], want);
  }
  s.grid = gridOf(200, 200);
  run(s, [null, null], 40);
  assert.equal(s.help.join(), '0,0');
});

test('a side that may not be helped never is, and junk means both may', () => {
  const s = withHelp([true, false]);
  s.grid = gridOf(300, 0);
  run(s, [null, null], 60);
  assert.equal(s.help.join(), '0,0');
  for (const junk of [undefined, null, 'no', 5, [], [false], [0, 1], [false, false, false], {}]) {
    assert.equal(withHelp(junk).catchUp.join(), 'true,true');
  }
  assert.equal(withHelp([false, false]).catchUp.join(), 'false,false');
});

test('teammates get no catch-up help', () => {
  const s = withHelp(undefined, true);
  s.grid = gridOf(0, 300);
  run(s, [at(50, 100), null], 60);
  assert.equal(s.help.join(), '0,0');
});

test('the guest gets the same help as the host, and junk help is refused', () => {
  const host = make(), guest = make();
  host.grid = gridOf(0, 300);
  run(host, [null, null], 20);
  applySnapshot(guest, copy(host));
  assert.near(guest.help[0], host.help[0], 0.006);
  assert.equal(guest.help[1], 0);
  const before = JSON.stringify(guest), good = copy(host);
  for (const help of [undefined, null, 'x', [1], [NaN, 0], ['1', 0]]) applySnapshot(guest, { ...good, help });
  assert.equal(JSON.stringify(guest), before);
  applySnapshot(guest, { ...good, help: [99, -99] });
  assert.equal(guest.help.join(), '1,0');
});

done();
