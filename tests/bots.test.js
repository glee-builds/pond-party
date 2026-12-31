// The computer player's three levels: a harder level should beat an easier one.
import { test, assert, done } from './harness.js';
import * as berry from '../src/games/berry.js';
import * as paint from '../src/games/paint.js';
import * as hockey from '../src/games/hockey.js';

const DT = 1 / 30;
const players = () => [{ animal: 'frog', easy: false }, { animal: 'duck', easy: false }];

// Plays bot against bot and returns the two totals over several seeds.
function versus(game, level0, level1, seconds) {
  const total = [0, 0];
  for (let seed = 1; seed <= 6; seed++) {
    const s = game.create({ players: players(), seed });
    for (let i = 0; i < seconds * 30 && !s.over; i++) {
      const t = i * DT;
      game.step(s, [game.bot(s, 0, t, level0), game.bot(s, 1, t, level1)], DT);
    }
    const f = game.finalScores(s).players;
    total[0] += f[0]; total[1] += f[1];
  }
  return total;
}

for (const [name, game, seconds] of [['berry', berry, 180], ['paint', paint, 60], ['hockey', hockey, 150]]) {
  test(`${name}: hard beats easy, whichever side it plays`, () => {
    const a = versus(game, 'hard', 'easy', seconds);
    assert(a[0] > a[1], `hard on the left: ${a}`);
    const b = versus(game, 'easy', 'hard', seconds);
    assert(b[1] > b[0], `hard on the right: ${b}`);
  });
  test(`${name}: medium sits between easy and hard`, () => {
    const m = versus(game, 'medium', 'easy', seconds);
    assert(m[0] > m[1], `medium against easy: ${m}`);
    const h = versus(game, 'hard', 'medium', seconds);
    assert(h[0] > h[1], `hard against medium: ${h}`);
  });
  test(`${name}: an unknown level plays like medium and never gives a bad input`, () => {
    const s = game.create({ players: players(), seed: 4 });
    for (const level of [undefined, 'nonsense', 'easy', 'medium', 'hard']) {
      const input = game.bot(s, 1, 1, level);
      assert(Number.isFinite(input.x) && Number.isFinite(input.y), `level ${level}`);
    }
    const a = game.bot(s, 1, 1, undefined), b = game.bot(s, 1, 1, 'medium');
    assert.equal(a.x, b.x); assert.equal(a.y, b.y);
  });
}

done();
