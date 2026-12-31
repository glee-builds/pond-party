// Room codes: four letters from CODE_ALPHABET. One device shows them and the player types them
// on the other. The letters are consonants only, so a code never spells a word.
export const CODE_ALPHABET = 'BCDFGHJKMNPQRSTVWXYZ';

export function makeRoomCode(rand = Math.random) {
  let code = '';
  for (let i = 0; i < 4; i++) code += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
  return code;
}

export const validCode = (code) => typeof code === 'string' && code.length === 4
  && [...code].every((ch) => CODE_ALPHABET.includes(ch));
