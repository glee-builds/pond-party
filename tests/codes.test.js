import { test, assert, done } from './harness.js';
import { CODE_ALPHABET, makeRoomCode, validCode } from '../src/net/codes.js';

test('the alphabet is 20 different consonants, in order', () => {
  assert.equal(CODE_ALPHABET.length, 20);
  assert.equal(new Set(CODE_ALPHABET).size, 20);
  assert.equal([...CODE_ALPHABET].sort().join(''), CODE_ALPHABET);
  assert(![...'AEIOU'].some((vowel) => CODE_ALPHABET.includes(vowel)));
});
test('made codes are valid', () => { for (let i = 0; i < 50; i++) assert(validCode(makeRoomCode())); });
test('codes can use the first and last letters', () => {
  assert.equal(makeRoomCode(() => 0), 'BBBB');
  assert.equal(makeRoomCode(() => 0.9999), 'ZZZZ');
});
test('good codes are accepted', () => { assert(validCode('BCDF')); assert(validCode('WXYZ')); });
test('bad codes are refused', () => {
  for (const bad of ['ABCD', 'BCD', 'BCDFG', 'bcdf', 'BCD1', '', null, undefined, 1234, ['B', 'C', 'D', 'F']]) {
    assert(!validCode(bad), `should refuse ${JSON.stringify(bad)}`);
  }
});
done();
