// Room codes. The relay wants four letters from CODE_ALPHABET. Players see four pictures:
// each picture stands for one letter, so nobody has to read or type.
export const CODE_ALPHABET = 'BCDFGHJKMNPQRSTVWXYZ';

// One picture per letter, in the same order as CODE_ALPHABET. All easy to tell apart by shape.
export const CODE_PICTURES = ['🐸', '🦆', '🐢', '🐟', '🐌', '🐝', '🦋', '🐞', '🌸', '🍓',
  '🍄', '⭐', '🌈', '🌙', '☀️', '🍎', '🥕', '⚓', '🎈', '🍉'];

export function makeRoomCode(rand = Math.random) {
  let code = '';
  for (let i = 0; i < 4; i++) code += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
  return code;
}

export const validCode = (code) => typeof code === 'string' && code.length === 4
  && [...code].every((ch) => CODE_ALPHABET.includes(ch));

// 'BCDF' -> ['🐸', '🦆', '🐢', '🐟']
export const codeToPictures = (code) => [...code].map((ch) => CODE_PICTURES[CODE_ALPHABET.indexOf(ch)]);

// Picture positions (0..19) -> code letters.
export const indexesToCode = (indexes) => indexes.map((i) => CODE_ALPHABET[i]).join('');
