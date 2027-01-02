import { test, assert, done } from './harness.js';
import { createSession } from '../src/net/session.js';

// A pretend relay living in memory: one host, one guest, messages delivered at once.
function fakeNet() {
  const room = { host: null, guests: {} };
  return {
    async openHost() {
      const h = { onJoin() {}, onLeave(fn) { h._leave = fn; }, onMessage(fn) { h._msg = fn; }, onClose() {},
        send(id, m) { const g = room.guests[id]; if (g && g._msg) g._msg(JSON.parse(JSON.stringify(m))); }, close() {} };
      room.host = h; return h;
    },
    async openGuest() {
      if (!room.host) throw Object.assign(new Error('notfound'), { code: 'notfound' });
      const id = 'g1';
      const g = { onMessage(fn) { g._msg = fn; }, onClose() {}, send(m) { room.host._msg(id, JSON.parse(JSON.stringify(m))); }, close() {} };
      room.guests[id] = g; return g;
    },
  };
}

const tick = () => new Promise((r) => r());

async function run() {
  const net = fakeNet();
  const host = createSession({ relayUrl: 'x', net, profile: { animal: 'turtle' } });
  const guest = createSession({ relayUrl: 'x', net, profile: { animal: 'fish', easy: true } });
  const got = { hostStart: null, guestStart: null, input: null, snap: null, end: null, pick: null };
  host.on('pick', (g) => { got.pick = g; host.startGame(g, 7); });
  host.on('start', (m) => { got.hostStart = m; });
  host.on('input', (i) => { got.input = i; });
  guest.on('start', (m) => { got.guestStart = m; });
  guest.on('snap', (x) => { got.snap = x; });
  guest.on('end', (w) => { got.end = w; });

  const code = await host.host();
  await guest.join(code);
  await tick();

  test('guest is in the lobby with its animal', () => {
    assert.equal(host.lobby.players[1].animal, 'fish');
    assert.equal(host.lobby.players[1].here, true);
    assert.equal(guest.lobby.players[0].animal, 'turtle');
    assert.equal(guest.me, 1);
  });
  guest.setProfile({ animal: 'otter' });
  test('guest can change animal', () => { assert.equal(host.lobby.players[1].animal, 'otter'); assert.equal(guest.lobby.players[1].animal, 'otter'); });

  guest.pickGame('berry');
  test('a guest pick starts the round on both devices', () => {
    assert.equal(got.pick, 'berry');
    assert.equal(got.hostStart.game, 'berry');
    assert.equal(got.guestStart.game, 'berry');
    assert.equal(got.guestStart.seed, 7);
    assert.equal(got.guestStart.players[1].easy, true);
  });
  guest.sendInput({ x: 1, y: 2, down: true });
  host.sendSnap({ a: 1 });
  host.endRound(1);
  test('input, snapshot and end travel', () => { assert.equal(got.input.x, 1); assert.equal(got.snap.a, 1); assert.equal(got.end, 1); });
  host.toLobby();
  test('back to lobby clears playing', () => { assert.equal(host.playing, false); assert.equal(guest.playing, false); });

  // Together mode: either player can switch it, hockey is refused, and the round starts as a team round.
  got.hostStart = null; got.guestStart = null; got.pick = null;
  guest.setMode('team');
  test('a guest can switch to team mode', () => { assert.equal(host.lobby.mode, 'team'); assert.equal(guest.lobby.mode, 'team'); });
  guest.pickGame('hockey'); host.pickGame('hockey');
  test('hockey cannot be picked in team mode', () => { assert.equal(got.pick, null); assert.equal(host.playing, false); });
  host.pickGame('paint');
  test('a team round starts with the team flag on both devices', () => {
    assert.equal(got.hostStart.team, true);
    assert.equal(got.guestStart.team, true);
  });
  host.endRound(2);
  test('the team-won result travels', () => { assert.equal(got.end, 2); });
  host.toLobby();
  host.setMode('nonsense');
  test('an unknown mode is ignored', () => { assert.equal(host.lobby.mode, 'team'); });
  host.setMode('versus');
  test('back to versus', () => { assert.equal(guest.lobby.mode, 'versus'); });

  const solo = createSession({ relayUrl: 'x', net, profile: { animal: 'frog' } });
  let soloStart = null;
  solo.on('pick', (g) => solo.startGame(g, 1));
  solo.on('start', (m) => { soloStart = m; });
  solo.solo(); solo.pickGame('paint');
  test('solo starts with a computer player', () => { assert.equal(soloStart.game, 'paint'); assert(solo.lobby.players[1].bot); });

  // The guest's exit button during a round: both go back to the picker and stay in the room.
  host.pickGame('berry');
  const wasPlaying = host.playing && guest.playing;
  guest.askLobby();
  test('a guest can ask to go back to the picker without leaving the room', () => {
    assert(wasPlaying);
    assert.equal(host.playing, false); assert.equal(guest.playing, false);
    assert.equal(host.lobby.players[1].here, true);
  });

  // Opening a saved room again uses the same code.
  const again = createSession({ relayUrl: 'x', net: fakeNet(), profile: { animal: 'frog' } });
  const sameCode = await again.host(code);
  test('a host can open the same room code again', () => { assert.equal(sameCode, code); assert.equal(again.code, code); });

  // The host choosing to leave tells the guest the room is over.
  let closedWhy = null;
  guest.on('closed', (why) => { closedWhy = why; });
  host.leave();
  test('the host leaving by choice closes the room for the guest', () => { assert.equal(closedWhy, 'hostleft'); });
  done();
}
run();
