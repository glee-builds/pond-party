import { test, assert, done } from './harness.js';
import { CODE_ALPHABET, CODE_PICTURES, makeRoomCode, validCode, codeToPictures, indexesToCode } from '../src/net/codes.js';

test('one picture per letter, all different', () => {
  assert.equal(CODE_PICTURES.length, CODE_ALPHABET.length);
  assert.equal(new Set(CODE_PICTURES).size, CODE_PICTURES.length);
});
test('made codes are valid', () => { for (let i = 0; i < 50; i++) assert(validCode(makeRoomCode())); });
test('bad codes are refused', () => { assert(!validCode('ABCD')); assert(!validCode('BCD')); assert(!validCode(null)); });
test('pictures and indexes round trip', () => {
  assert.equal(codeToPictures('BCDF').join(''), CODE_PICTURES.slice(0, 4).join(''));
  assert.equal(indexesToCode([0, 1, 2, 19]), 'BCDZ');
});
done();
