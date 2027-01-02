// One play session: who is in the room, which game is on, and the messages between the two devices.
// The host device runs the game; the guest sends its finger position and shows what the host sends back.
//
// Messages (plain JSON, kind in `t`):
//   guest -> host   hello {tag, v, animal, easy}   profile {animal, easy}   mode {mode}   pick {game}   input {i}
//                   back (please end this round and go to the game picker)   bye (I am leaving the room)
//   host -> guest   welcome {lobby}   nope {}   lobby {lobby}   start {game, seed, players, team}
//                   snap {s}   end {winner}   toLobby {}   over {} (the host chose to close the room)
// `lobby` is { mode, players: [{ animal, easy, here }, { animal, easy, here }] }. Player 0 is the host.
// `mode` is 'versus' (against each other) or 'team' (together against the crab; only TEAM_GAMES).
//
// Events (session.on(name, fn)):
//   'lobby' (lobby)            the lobby changed (someone joined, left or changed animal)
//   'pick'  (gameId)           HOST/SOLO only: a player asked for this game. main.js then calls startGame.
//   'start' ({game, seed, players, team})   a round begins, on both devices
//   'input' (input)            HOST only: the guest's latest input
//   'snap'  (snapshot)         GUEST only: the host's latest snapshot
//   'end'   (winner)           the round is over: 0, 1, -1 for a tie, or in team mode 2 (team won) or 3 (crab won)
//   'toLobby' ()               back to the game picker
//   'closed' (reason)          the session ended: 'hostleft' | 'lost' | 'left'
import { GAME_TAG, PROTOCOL, ANIMALS, GAMES, MODES, TEAM_GAMES } from '../config.js';
import { makeRoomCode, validCode } from './codes.js';
import { openHost, openGuest } from './relay.js';

// The room outlives a dropped connection: a phone that locks or switches apps loses its link
// for a moment. Each side keeps trying the same room for about a minute and a half before
// giving up. Only a player choosing to leave ends the room for that player.
const REJOIN_TRIES = 36;
const REJOIN_GAP_MS = 2500;

const cleanAnimal = (a, fallback) => (ANIMALS.includes(a) ? a : fallback);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const cleanMode = (m) => (MODES.includes(m) ? m : 'versus');
const WINNERS = [0, 1, 2, 3];

// `net` lets tests swap the relay: { openHost, openGuest }.
export function createSession({ relayUrl, profile = {}, net = { openHost, openGuest } }) {
  const handlers = {};
  const emit = (name, arg) => (handlers[name] || []).forEach((fn) => fn(arg));

  const me = { animal: cleanAnimal(profile.animal, 'frog'), easy: profile.easy === true };
  const s = {
    role: null,        // 'solo' | 'host' | 'guest'
    code: null,
    me: 0,             // my player number: 0 for host and solo, 1 for guest
    playing: false,
    lobby: { mode: 'versus', players: [{ ...me, here: true }, { animal: 'duck', easy: false, here: false }] },
  };
  let link = null;     // the relay connection
  let guestId = null;  // host: the relay's id for our one guest
  let closed = false;

  const lobbyCopy = () => ({ mode: s.lobby.mode, players: s.lobby.players.map((p) => ({ ...p })) });
  // In team mode only some games can be played.
  const allowed = (game) => GAMES.includes(game) && (s.lobby.mode !== 'team' || TEAM_GAMES.includes(game));
  const tellLobby = () => {
    if (s.role === 'host' && guestId) link.send(guestId, { t: 'lobby', lobby: lobbyCopy() });
    emit('lobby', lobbyCopy());
  };
  const finish = (reason) => {
    if (closed) return;
    closed = true; s.playing = false;
    if (link) { try { link.close(); } catch {} link = null; }
    emit('closed', reason);
  };

  // ---- solo ----
  function solo() {
    s.role = 'solo'; s.me = 0; closed = false;
    const others = ANIMALS.filter((a) => a !== me.animal);
    s.lobby.players[1] = { animal: others[0], easy: true, here: true, bot: true };
    emit('lobby', lobbyCopy());
  }

  // ---- host ----
  // `again` is a room code to open again (after the app was closed and reopened); without it
  // a new code is made.
  async function host(again) {
    closed = false;
    let lastErr, conn = null;
    const reuse = validCode(again);
    for (let tries = 0; tries < 5 && !conn; tries++) {
      const code = reuse ? again : makeRoomCode();
      try { conn = await net.openHost(relayUrl, code); s.code = code; } catch (err) {
        lastErr = err;
        if (err.code !== 'taken') throw err;
        // Our own old link to this room may take a moment to go away.
        if (reuse) await new Promise((r) => setTimeout(r, REJOIN_GAP_MS));
      }
    }
    if (!conn) throw lastErr;
    s.role = 'host'; s.me = 0;
    wireHost(conn);
    emit('lobby', lobbyCopy());
    return s.code;
  }

  function guestGone() {
    guestId = null;
    s.lobby.players[1].here = false;
    if (s.playing) { s.playing = false; emit('toLobby'); }
    tellLobby();
  }

  function wireHost(conn) {
    link = conn;
    link.onJoin(() => {}); // we wait for the guest's hello before counting it
    link.onLeave((id) => { if (id === guestId) guestGone(); });
    link.onMessage((id, m) => {
      if (!isObj(m)) return;
      if (m.t === 'hello') {
        if (m.tag !== GAME_TAG || m.v !== PROTOCOL || (guestId && guestId !== id)) { link.send(id, { t: 'nope' }); return; }
        guestId = id;
        s.lobby.players[1] = { animal: cleanAnimal(m.animal, 'duck'), easy: m.easy === true, here: true };
        if (s.playing) { s.playing = false; emit('toLobby'); }
        link.send(id, { t: 'welcome', lobby: lobbyCopy() });
        emit('lobby', lobbyCopy());
        return;
      }
      if (id !== guestId) return;
      if (m.t === 'profile') {
        const p = s.lobby.players[1];
        p.animal = cleanAnimal(m.animal, p.animal); p.easy = m.easy === true;
        tellLobby();
      } else if (m.t === 'mode') {
        if (!s.playing) { s.lobby.mode = cleanMode(m.mode); tellLobby(); }
      } else if (m.t === 'pick') {
        if (!s.playing && allowed(m.game)) emit('pick', m.game);
      } else if (m.t === 'input') {
        if (s.playing) emit('input', m.i);
      } else if (m.t === 'back') {
        // The guest's exit button during a round: back to the game picker, still in the room.
        if (s.playing) { s.playing = false; link.send(id, { t: 'toLobby' }); emit('toLobby'); }
      } else if (m.t === 'bye') {
        guestGone();
      }
    });
    link.onClose(() => { link = null; rehost(); });
  }

  // The host's link dropped without the host choosing to leave: open the same room again.
  async function rehost() {
    guestGone();
    for (let i = 0; i < REJOIN_TRIES && !closed; i++) {
      await new Promise((r) => setTimeout(r, REJOIN_GAP_MS));
      if (closed) return;
      try { wireHost(await net.openHost(relayUrl, s.code)); emit('lobby', lobbyCopy()); return; } catch (err) { /* try again */ }
    }
    finish('lost');
  }

  // ---- guest ----
  function wireGuest(conn) {
    link = conn;
    conn.onMessage((m) => {
      if (m.t === 'welcome' || m.t === 'lobby') {
        if (isObj(m.lobby) && Array.isArray(m.lobby.players) && m.lobby.players.length === 2) {
          s.lobby = { mode: cleanMode(m.lobby.mode), players: m.lobby.players.map((p, i) => ({ animal: cleanAnimal(p && p.animal, i ? 'duck' : 'frog'), easy: !!(p && p.easy), here: !!(p && p.here) })) };
          emit('lobby', lobbyCopy());
        }
      } else if (m.t === 'nope') {
        finish('lost');
      } else if (m.t === 'over') {
        finish('hostleft');   // the host chose to close the room
      } else if (m.t === 'start') {
        if (GAMES.includes(m.game) && Array.isArray(m.players)) { s.playing = true; emit('start', { game: m.game, seed: m.seed >>> 0, players: m.players, team: m.team === true }); }
      } else if (m.t === 'snap') {
        if (s.playing) emit('snap', m.s);
      } else if (m.t === 'end') {
        emit('end', WINNERS.includes(m.winner) ? m.winner : -1);
      } else if (m.t === 'toLobby') {
        s.playing = false; emit('toLobby');
      }
    });
    // Any close that was not announced with 'over' is treated as a dropped link, even when
    // the relay says the host went away: the host's device may be opening the room again.
    conn.onClose(() => { link = null; rejoin(); });
    conn.send({ t: 'hello', tag: GAME_TAG, v: PROTOCOL, animal: me.animal, easy: me.easy });
  }

  // A dropped guest keeps trying the same room. "Not found" can just mean the host's device
  // is still on its way back, so only a full room stops the tries early.
  async function rejoin() {
    if (s.playing) { s.playing = false; emit('toLobby'); }
    for (let i = 0; i < REJOIN_TRIES && !closed; i++) {
      await new Promise((r) => setTimeout(r, REJOIN_GAP_MS));
      if (closed) return;
      try { wireGuest(await net.openGuest(relayUrl, s.code)); return; } catch (err) {
        if (err.code === 'full') break;
      }
    }
    finish('lost');
  }

  async function join(code) {
    if (!validCode(code)) throw Object.assign(new Error('notfound'), { code: 'notfound' });
    closed = false;
    const conn = await net.openGuest(relayUrl, code);
    s.role = 'guest'; s.me = 1; s.code = code;
    wireGuest(conn);
  }

  return {
    get role() { return s.role; },
    get code() { return s.code; },
    get me() { return s.me; },
    get playing() { return s.playing; },
    get lobby() { return lobbyCopy(); },
    on(name, fn) { (handlers[name] = handlers[name] || []).push(fn); },
    solo, host, join,

    // Change my animal or my "go easy" switch.
    setProfile(patch) {
      if (patch.animal !== undefined) me.animal = cleanAnimal(patch.animal, me.animal);
      if (patch.easy !== undefined) me.easy = patch.easy === true;
      if (s.role === 'guest') { if (link) link.send({ t: 'profile', ...me }); return; }
      Object.assign(s.lobby.players[0], me);
      tellLobby();
    },

    // Either player can switch between playing against each other and playing together.
    setMode(mode) {
      if (s.playing || !MODES.includes(mode)) return;
      if (s.role === 'guest') { if (link) link.send({ t: 'mode', mode }); return; }
      s.lobby.mode = mode;
      tellLobby();
    },

    // Either player taps a game card. The host decides; a guest asks.
    pickGame(game) {
      if (!allowed(game) || s.playing) return;
      if (s.role === 'guest') { if (link) link.send({ t: 'pick', game }); return; }
      if (s.role === 'host' && !guestId) return; // nobody to play with yet
      emit('pick', game);
    },

    // HOST/SOLO: begin a round on both devices.
    startGame(game, seed) {
      if (s.role === 'guest' || s.playing) return;
      if (!allowed(game)) return;
      const players = s.lobby.players.map((p) => ({ animal: p.animal, easy: p.easy }));
      const team = s.lobby.mode === 'team';
      s.playing = true;
      if (s.role === 'host' && guestId) link.send(guestId, { t: 'start', game, seed, players, team });
      emit('start', { game, seed, players, team });
    },
    sendSnap(snapshot) { if (s.role === 'host' && guestId && s.playing) link.send(guestId, { t: 'snap', s: snapshot }); },
    endRound(winner) {
      if (s.role === 'guest') return;
      if (s.role === 'host' && guestId) link.send(guestId, { t: 'end', winner });
      emit('end', winner);
    },
    toLobby() {
      if (s.role === 'guest') return;
      s.playing = false;
      if (s.role === 'host' && guestId) link.send(guestId, { t: 'toLobby' });
      emit('toLobby');
    },

    // GUEST: my finger position, in the game's own units.
    sendInput(input) { if (s.role === 'guest' && link && s.playing) link.send({ t: 'input', i: input }); },

    // GUEST, during a round: ask the host to end it and go back to the game picker.
    askLobby() { if (s.role === 'guest' && link && s.playing) link.send({ t: 'back' }); },

    leave() {
      if (s.role === 'guest' && link) link.send({ t: 'bye' });
      if (s.role === 'host' && link && guestId) link.send(guestId, { t: 'over' });
      finish('left');
    },
  };
}
