import { test, assert, done } from './harness.js';
import * as match from '../src/games/match.js';

const DT = 1 / 30;
const make = (seed = 7) =>
  match.create({ players: [{ animal: 'frog', easy: false }, { animal: 'duck', easy: true }], seed, team: true });
const run = (s, steps, inputs = [null, null]) => { for (let i = 0; i < steps; i++) match.step(s, inputs, DT); };
const center = (i) => ({ x: (i % 3 + 0.5) * 32, y: (Math.floor(i / 3) + 0.5) * 32 });
const taps = new WeakMap();
// One fresh touch by player `who` on pad i.
const tap = (s, who, i) => {
  const counts = taps.get(s) || [0, 0];
  taps.set(s, counts);
  const c = center(i);
  const inputs = [null, null];
  inputs[who] = { ...c, down: true, tap: ++counts[who], tx: c.x, ty: c.y };
  match.step(s, inputs, DT);
  return inputs[who];
};
// The two pads holding picture `pic`.
const pads = (s, pic) => s.pics.flatMap((p, i) => (p === pic ? [i] : []));
const take = (s, who, pic) => { for (const i of pads(s, pic)) tap(s, who, i); };
// Two pads that do not match.
const miss = (s, who) => { tap(s, who, pads(s, 0)[0]); tap(s, who, pads(s, 1)[0]); };
const text = (s) => JSON.stringify(s);

test('create deals six pairs face down, the same for the same seed', () => {
  const s = make(42);
  assert.equal(s.over, false);
  assert.equal(s.winner, -1);
  assert.equal(s.turn, 0);
  assert.equal(s.players[1].animal, 'duck');
  assert.equal(s.face.join(''), '000000000000');
  for (let pic = 0; pic < 6; pic++) assert.equal(pads(s, pic).length, 2);
  assert.equal(text(s.pics), text(make(42).pics));
  const deals = new Set();
  for (let seed = 1; seed <= 20; seed++) deals.add(text(make(seed).pics));
  assert(deals.size > 18, 'only ' + deals.size + ' different deals');
});

test('a matching pair scores and keeps the turn', () => {
  const s = make();
  take(s, 0, 3);
  for (const i of pads(s, 3)) assert.equal(s.face[i], 2);
  assert.equal(s.players[0].score, 1);
  assert.equal(s.turn, 0);
  run(s, 90);
  for (const i of pads(s, 3)) assert.equal(s.face[i], 2, 'stays up');
  take(s, 0, 4);
  assert.equal(s.players[0].score, 2);
});

test('a miss stays showing for about 1.4 seconds, then flips back and passes the turn', () => {
  const s = make();
  miss(s, 0);
  assert.equal(s.face.filter((f) => f === 1).length, 2);
  assert.equal(s.turn, 0);
  run(s, 40);
  assert.equal(s.face.filter((f) => f === 1).length, 2, 'too soon');
  run(s, 3);
  assert.equal(s.face.join(''), '000000000000');
  assert.equal(s.turn, 1);
  take(s, 1, 2);
  assert.equal(s.players[1].score, 1);
  assert.equal(s.face[pads(s, 2)[0]], 3);
});

test('taps out of turn, on face-up pads and during the pause are ignored', () => {
  const s = make();
  tap(s, 1, 0);
  assert.equal(s.face[0], 0, 'out of turn');
  tap(s, 0, pads(s, 0)[0]);
  tap(s, 0, pads(s, 0)[0]);
  assert.equal(s.face.filter((f) => f === 1).length, 1, 'same pad twice');
  assert.equal(s.wait, 0);
  tap(s, 0, pads(s, 1)[0]);
  const third = pads(s, 2)[0];
  tap(s, 0, third);
  tap(s, 1, third);
  assert.equal(s.face[third], 0, 'during the pause');
  run(s, 60);
  assert.equal(s.face[third], 0, 'an ignored tap does not fire later');
  take(s, 1, 5);
  tap(s, 1, pads(s, 5)[0]);
  assert.equal(s.face.filter((f) => f === 1).length, 0, 'found pads cannot be flipped');
});

test('the same tap number is handled only once', () => {
  const s = make();
  const input = tap(s, 0, pads(s, 0)[0]);
  // The finger is still down and drags to another pad: same number, so nothing happens.
  const other = center(pads(s, 1)[0]);
  run(s, 10, [{ ...input, tx: other.x, ty: other.y }, null]);
  assert.equal(s.face.filter((f) => f === 1).length, 1);
  miss(s, 0);
  run(s, 60, [{ ...input, tap: 2 }, null]);
  assert.equal(s.turn, 1);
  assert.equal(s.face.join(''), '000000000000');
});

test('a tap count of 0 is not a touch, and a near miss of a pad still counts', () => {
  const s = make();
  run(s, 5, [{ x: 16, y: 16, down: true, tap: 0, tx: 16, ty: 16 }, null]);
  assert.equal(s.face[0], 0);
  run(s, 1, [{ tap: 1, tx: 16 + 15, ty: 16 }, null]);
  assert.equal(s.face[0], 1);
  run(s, 1, [{ tap: 2, tx: 300, ty: 300 }, null]);
  assert.equal(s.face.filter((f) => f === 1).length, 1, 'far from every pad');
});

test('junk inputs never throw or change the board', () => {
  const s = make();
  const junk = [null, undefined, 'hello', 5, {}, [], { tap: NaN }, { tap: 'a' }, { tap: 1e308, tx: 16, ty: 16 },
    { tap: 1.5, tx: 16, ty: 16 }, { tap: -3, tx: 16, ty: 16 }, { tap: 4 }, { tap: 5, tx: NaN, ty: 16 },
    { tap: 6, tx: 1e308, ty: -1e308 }, { tap: 7, tx: '16', ty: '16' }, { x: Infinity, y: NaN }];
  for (const j of junk) {
    match.step(s, [j, j], DT);
    match.step(s, j, DT);
    match.step(s, null, DT);
  }
  for (const dt of [NaN, -5, 1e9, undefined]) match.step(s, [null, null], dt);
  assert.equal(s.face.join(''), '000000000000');
  for (const [px, py, w, h] of [[NaN, 1e12, 390, 700], [1, 1, 0, 0], [undefined, null, NaN, NaN]]) {
    const at = match.toInput(px, py, w, h, 0);
    assert(Number.isFinite(at.x) && Number.isFinite(at.y));
  }
});

test('toInput puts the pads where they are drawn, and they are big enough to tap', () => {
  // On a 320 x 560 canvas the board is scaled to fit the width or the height below the top strip.
  const scale = Math.min((320 - 12) / 96, (560 - 112 - 12) / 128);
  const ox = (320 - 96 * scale) / 2, oy = (560 - 112 - 128 * scale) / 2 + 112;
  for (let i = 0; i < 12; i++) {
    const c = center(i), at = match.toInput(ox + c.x * scale, oy + c.y * scale, 320, 560, 1);
    assert.near(at.x, c.x); assert.near(at.y, c.y);
  }
  assert(29 * scale >= 48, 'pad only ' + 29 * scale + ' px');
  // A touch in the top corner, where the exit button is, lands on no pad.
  const s = make(), at = match.toInput(10, 10, 320, 560, 0);
  run(s, 1, [{ ...at, tap: 1, tx: at.x, ty: at.y }, null]);
  assert.equal(s.face.join(''), '000000000000');
});

const finish = (owners) => {
  const s = make();
  let turn = 0;
  owners.forEach((who, pic) => {
    if (who !== turn) {
      const left = owners.map((_, p) => p).filter((p) => p >= pic);
      tap(s, turn, pads(s, left[0])[0]); tap(s, turn, pads(s, left[1])[0]);
      run(s, 60);
      turn = who;
    }
    take(s, who, pic);
  });
  return s;
};

test('the round ends a moment after the last pair, with the right winner', () => {
  const s = finish([0, 0, 0, 0, 1, 1]);
  assert.equal(s.over, false, 'the last pair is shown first');
  run(s, 43);
  assert.equal(s.over, false);
  run(s, 3);
  assert.equal(s.over, true);
  assert.equal(s.winner, 0);
  assert.equal(text(match.finalScores(s)), text({ players: [4, 2], crab: null }));
  const before = text(s);
  tap(s, 0, 0);
  assert.equal(text(s), before, 'nothing happens once over');

  const other = finish([0, 1, 1, 1, 1, 1]);
  run(other, 60);
  assert.equal(other.winner, 1);
});

test('three pairs each is a tie', () => {
  const s = finish([0, 0, 0, 1, 1, 1]);
  run(s, 60);
  assert.equal(s.over, true);
  assert.equal(s.winner, -1);
  assert.equal(text(match.finalScores(s).players), '[3,3]');
});

test('a snapshot gives the guest what is on show and hides the rest', () => {
  const host = make(), guest = make();
  take(host, 0, 2);
  miss(host, 0);
  const snap = text(match.snapshot(host));
  assert(snap.length < 2000, 'size ' + snap.length);
  const data = JSON.parse(snap);
  data.p.forEach((pic, i) => assert.equal(pic, host.face[i] ? host.pics[i] : -1));
  assert.equal(data.p.filter((pic) => pic >= 0).length, 4);
  match.applySnapshot(guest, data);
  assert.equal(text(match.snapshot(guest)), snap);
  for (const key of ['face', 'turn', 'players', 'events', 'step', 'over', 'winner']) {
    assert.equal(text(guest[key]), text(host[key]), key);
  }
  guest.face.forEach((f, i) => { if (!f) assert.equal(guest.pics[i], -1); });
  assert.equal(guest.events.map((e) => e.kind).join(), 'flip,flip,match,flip,flip,miss');

  const end = finish([0, 0, 0, 1, 1, 1]);
  run(end, 60);
  match.applySnapshot(guest, JSON.parse(text(match.snapshot(end))));
  assert.equal(guest.over, true);
  assert.equal(text(match.finalScores(guest)), text(match.finalScores(end)));
});

test('events expire after about a second', () => {
  const s = make();
  take(s, 0, 0);
  assert.equal(s.events.length, 3);
  run(s, 30);
  assert.equal(s.events.length, 0);
});

test('applySnapshot ignores junk', () => {
  const host = make(), s = make();
  take(host, 0, 2);
  const good = match.snapshot(host);
  const before = text(s);
  const up = pads(host, 2);
  const swap = (k, v) => good.p.map((p, i) => (i === k ? v : p));
  const hidden = good.p.indexOf(-1);
  const bad = [null, undefined, 3, 'x', [], {},
    { ...good, n: -1 }, { ...good, n: NaN }, { ...good, f: 'abc' }, { ...good, f: '4'.repeat(12) }, { ...good, f: 5 },
    { ...good, p: 'no' }, { ...good, p: [] }, { ...good, p: swap(up[0], 9) }, { ...good, p: swap(up[0], -1) },
    { ...good, p: swap(hidden, 1) }, { ...good, p: swap(up[0], 3) }, { ...good, t: 2 }, { ...good, s: [0, 1] },
    { ...good, s: null }, { ...good, q: -1 }, { ...good, q: 1e9 }, { ...good, v: 'no' }, { ...good, v: [null] },
    { ...good, v: [[9, 0, 0, 0, 0]] }, { ...good, v: [[0, 0, 99, 0, 0]] }, { ...good, v: [[0, 0, 0, 0, 1e9]] },
    { ...good, o: 'yes' }, { ...good, w: 5 }];
  bad.forEach((j, k) => { match.applySnapshot(s, j); assert.equal(text(s), before, 'junk ' + k); });
});

// Plays bot against bot and returns the finished state and how long it took.
const play = (seed, level0, level1) => {
  const s = make(seed);
  let i = 0;
  for (; i < 30 * 600 && !s.over; i++) {
    const inputs = [match.bot(s, 0, i * DT, level0), match.bot(s, 1, i * DT, level1)];
    match.step(s, inputs, DT);
  }
  return { s, seconds: i * DT };
};

test('the bot waits, taps only on its turn, and never on a face-up pad', () => {
  const s = make();
  let last = 0, lastAt = 0;
  for (let i = 0; i < 30 * 600 && !s.over; i++) {
    const t = i * DT;
    const a = match.bot(s, 0, t, 'hard'), b = match.bot(s, 1, t, 'easy');
    for (const input of [a, b]) {
      assert(Number.isFinite(input.x) && Number.isFinite(input.tx) && Number.isFinite(input.ty) && Number.isInteger(input.tap));
    }
    const total = a.tap + b.tap;
    if (total > last) {
      const who = s.turn, input = who ? b : a;
      assert(input.tap > s.lastTap[who], 'tapped out of turn');
      const pad = Math.floor(input.ty / 32) * 3 + Math.floor(input.tx / 32);
      assert.equal(s.face[pad], 0, 'tapped a face-up pad');
      assert.equal(s.wait, 0, 'tapped during a pause');
      assert(t - lastAt >= 1.19, 'too quick: ' + (t - lastAt));
      last = total;
      lastAt = t;
    }
    match.step(s, [a, b], DT);
  }
  assert.equal(s.over, true);
});

test('bot against bot finishes in a sensible time at every level', () => {
  for (const level of ['easy', 'medium', 'hard', undefined]) {
    for (let seed = 1; seed <= 20; seed++) {
      const { s, seconds } = play(seed, level, level);
      assert.equal(s.over, true, level + ' seed ' + seed);
      assert(seconds < 240, level + ' seed ' + seed + ' took ' + seconds);
      const [a, b] = match.finalScores(s).players;
      assert.equal(a + b, 6);
    }
  }
});

test('an unknown level plays like medium, and the same round plays out the same way', () => {
  assert.equal(text(play(5, 'nonsense', undefined).s.face), text(play(5, 'medium', 'medium').s.face));
  assert.equal(play(9, 'hard', 'easy').seconds, play(9, 'hard', 'easy').seconds);
});

test('a hard bot beats an easy bot, whichever side it plays', () => {
  for (const side of [0, 1]) {
    const total = [0, 0];
    for (let seed = 1; seed <= 20; seed++) {
      const { s } = side ? play(seed, 'easy', 'hard') : play(seed, 'hard', 'easy');
      const f = match.finalScores(s).players;
      total[0] += f[0]; total[1] += f[1];
    }
    assert(total[side] > total[1 - side], 'hard on side ' + side + ': ' + total);
  }
});

// A stand-in canvas: every method does nothing, but bad numbers are reported.
const fakeCanvas = () => new Proxy({}, {
  get: (t, key) => key in t ? t[key] : (...args) => {
    if (args.some((a) => typeof a === 'number' && !Number.isFinite(a))) throw new Error(String(key) + ' got a bad number');
  },
});

test('draw and drawCard run without bad numbers, on the host and the guest', () => {
  const host = make(), guest = make();
  const show = (time) => {
    match.applySnapshot(guest, JSON.parse(text(match.snapshot(host))));
    for (const [w, h] of [[320, 560], [1024, 768]]) {
      match.draw(fakeCanvas(), w, h, host, 0, time, null);
      match.draw(fakeCanvas(), w, h, guest, 1, time, null);
    }
  };
  show(0);
  // Every picture is drawn, face up and found by each player.
  for (let pic = 0; pic < 6; pic++) {
    take(host, 0, pic);
    show(1 + pic);
    show(1.1 + pic);
  }
  run(host, 60);
  show(9);
  const missed = make();
  miss(missed, 0);
  match.draw(fakeCanvas(), 390, 700, missed, 0, 1, null);
  run(missed, 60);
  match.draw(fakeCanvas(), 390, 700, missed, 0, 2, null);
  match.draw(fakeCanvas(), 390, 700, missed, 0, 2.1, null);
  match.drawCard(fakeCanvas(), 120);
});

done();
