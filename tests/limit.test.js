import { test, assert, done } from './harness.js';
import * as L from '../src/limit.js';

test('dayKey uses the local date', () => {
  assert.equal(L.dayKey(new Date(2027, 0, 5, 23, 59)), '2027-01-05');
  assert.equal(L.dayKey(new Date(2027, 10, 15, 0, 1)), '2027-11-15');
});

test('nothing saved gives the default limit and a fresh day', () => {
  const l = L.cleanLimit(null, '2027-01-05');
  assert.equal(l.minutes, L.DEFAULT_MINUTES);
  assert.equal(l.used, 0);
  assert.equal(L.isOver(l), false);
});

test('the same day keeps its count, a new day starts again but keeps the chosen limit', () => {
  const saved = { minutes: 15, chosen: true, day: '2027-01-05', used: 800, extra: 60 };
  const same = L.cleanLimit(saved, '2027-01-05');
  assert.equal(same.used, 800); assert.equal(same.extra, 60);
  const next = L.cleanLimit(saved, '2027-01-06');
  assert.equal(next.used, 0); assert.equal(next.extra, 0); assert.equal(next.minutes, 15);
});

test('junk in storage is cleaned', () => {
  const l = L.cleanLimit({ minutes: 999, chosen: true, day: '2027-01-05', used: 'lots', extra: -5 }, '2027-01-05');
  assert.equal(l.minutes, L.DEFAULT_MINUTES); assert.equal(l.used, 0); assert.equal(l.extra, 0);
  assert.equal(L.cleanLimit('nonsense', 'x').used, 0);
});

test('play counts up to the limit, and one step never counts more than a second', () => {
  const l = L.cleanLimit({ minutes: 10, chosen: true }, 'd');
  L.addPlay(l, 500); L.addPlay(l, NaN); L.addPlay(l, -3);
  assert.equal(l.used, 1);
  for (let i = 0; i < 598; i++) L.addPlay(l, 1);
  assert.equal(L.isOver(l), false);
  assert.equal(L.secondsLeft(l), 1);
  L.addPlay(l, 1);
  assert.equal(L.isOver(l), true);
  assert.equal(L.minutesUsed(l), 10);
});

test('no limit is never over', () => {
  const l = L.cleanLimit({ minutes: 0, chosen: true }, 'd');
  for (let i = 0; i < 5000; i++) L.addPlay(l, 1);
  assert.equal(L.isOver(l), false);
  assert.equal(L.secondsLeft(l), Infinity);
  L.addExtra(l);
  assert.equal(l.extra, 0);
});

test('more time gives the whole extra from now, even if the limit ran out a while ago', () => {
  const l = L.cleanLimit({ minutes: 10, chosen: true }, 'd');
  l.used = 10 * 60 + 45; // the last round ran 45 seconds past the limit
  assert.equal(L.isOver(l), true);
  L.addExtra(l);
  assert.equal(L.secondsLeft(l), L.EXTRA_MINUTES * 60);
  assert.equal(L.isOver(l), false);
});

test('only offered choices can be set', () => {
  const l = L.cleanLimit(null, 'd');
  L.setMinutes(l, 30); assert.equal(l.minutes, 30);
  L.setMinutes(l, 7); assert.equal(l.minutes, 30);
  L.setMinutes(l, 0); assert.equal(l.minutes, 0);
});

test('a limit nobody picked follows the default; a picked one is kept', () => {
  const old = L.cleanLimit({ minutes: 20, day: 'd', used: 5, extra: 0 }, 'd');   // saved before `chosen` existed
  assert.equal(old.minutes, L.DEFAULT_MINUTES); assert.equal(old.used, 5);
  assert.equal(L.DEFAULT_MINUTES, 15);
  L.setMinutes(old, 30);
  const kept = L.cleanLimit(JSON.parse(JSON.stringify(old)), 'e');
  assert.equal(kept.minutes, 30); assert.equal(kept.chosen, true);
  const off = L.cleanLimit({ minutes: 0, chosen: true, day: 'd' }, 'd');
  assert.equal(off.minutes, 0);
});

done();
