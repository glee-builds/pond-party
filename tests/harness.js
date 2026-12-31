// A tiny test helper that runs under Node or macOS's built-in `jsc`, so no install is needed.
// Usage: import { test, assert, done } from './harness.js'; ...tests...; done();
const out = (s) => (typeof console !== 'undefined' ? console.log(s) : print(s));
let passed = 0;
const failures = [];

export function test(name, fn) {
  try { fn(); passed++; } catch (err) { failures.push(name + ': ' + (err && err.message)); }
}

export function assert(cond, msg = 'assertion failed') { if (!cond) throw new Error(msg); }
assert.equal = (a, b, msg) => { if (a !== b) throw new Error((msg || 'not equal') + ': got ' + JSON.stringify(a) + ', wanted ' + JSON.stringify(b)); };
assert.near = (a, b, eps = 1e-6, msg) => { if (Math.abs(a - b) > eps) throw new Error((msg || 'not near') + ': got ' + a + ', wanted ' + b); };

export function done() {
  failures.forEach((f) => out('FAIL ' + f));
  out(passed + ' passed, ' + failures.length + ' failed');
  if (failures.length) throw new Error('tests failed');
}
