// Joins the pieces: menu screens, the room session, and the game loop that draws on the canvas.
import { RELAY_URL, STEP_HZ, ANIMALS } from './config.js';
import { createSession } from './net/session.js';
import { createScreens } from './ui/screens.js';
import { drawAnimal } from './animals.js';
import { POND } from './games/common.js';
import * as paint from './games/paint.js';
import * as berry from './games/berry.js';
import * as hockey from './games/hockey.js';

const GAME_MODULES = { paint, berry, hockey };
const STEP = 1 / STEP_HZ;
const DANCE_SECONDS = 4.5;   // how long the end-of-round dance lasts before the picker returns
const SAVE_KEY = 'pond-party-profile';

// ---- saved choices (animal and "go easy"), kept on this device only ----
function loadProfile() {
  try {
    const p = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}');
    return { animal: ANIMALS.includes(p.animal) ? p.animal : 'frog', easy: p.easy === true };
  } catch { return { animal: 'frog', easy: false }; }
}
function saveProfile() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(profile)); } catch { /* private mode: fine */ } }
const profile = loadProfile();

// ---- canvas ----
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let W = 0, H = 0;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', resize);
resize();

// ---- what is happening right now ----
let session = null;
let phase = 'home';        // 'home' | 'hosting' | 'join' | 'lobby' | 'play' | 'dance' | 'notice'
let game = null;           // the game module being played
let state = null;          // that game's state
let roundTime = 0;         // seconds since the round began
let stepDebt = 0;          // host: time waiting to be stepped
let stepCount = 0;
let localInput = null;     // my finger, in the game's units
let remoteInput = null;    // host: the guest's finger
let lastSent = 0;          // guest: when I last sent my input
let endSent = false;
let dance = null;          // { winner, t, players }

const screens = createScreens(document.getElementById('ui'), {
  onHost: startHosting,
  onJoin() { phase = 'join'; screens.showJoin({}); },
  onCode: joinRoom,
  onSolo() { newSession(); session.solo(); },
  onAnimal(id) { profile.animal = id; saveProfile(); if (session) session.setProfile({ animal: id }); },
  onEasy(on) { profile.easy = on === true; saveProfile(); if (session) session.setProfile({ easy: profile.easy }); },
  onGame(id) { if (session) session.pickGame(id); },
  onBack: goBack,
});

function goHome() {
  phase = 'home'; game = null; state = null; dance = null;
  screens.showHome();
}

function goBack() {
  // The host's exit button during a round goes back to the game picker, not out of the room.
  if ((phase === 'play' || phase === 'dance') && session && session.role !== 'guest') { session.toLobby(); return; }
  const old = session; session = null;
  if (old) old.leave();
  goHome();
}

function renderLobby() {
  if (!session) return;
  const lobby = session.lobby;
  if (session.role === 'host' && !lobby.players[1].here) { phase = 'hosting'; screens.showHosting(session.code); return; }
  phase = 'lobby';
  screens.showLobby(lobby, session.me, true);
}

function newSession() {
  const s = createSession({ relayUrl: RELAY_URL, profile });
  session = s;
  const mine = (fn) => (arg) => { if (session === s) fn(arg); }; // ignore events from a session we already left

  s.on('lobby', mine(() => { if (phase !== 'play' && phase !== 'dance') renderLobby(); }));
  s.on('pick', mine((id) => s.startGame(id, Math.floor(Math.random() * 0xffffffff))));
  s.on('start', mine((m) => {
    game = GAME_MODULES[m.game];
    state = game.create({ players: m.players, seed: m.seed });
    roundTime = 0; stepDebt = 0; stepCount = 0; localInput = null; remoteInput = null; endSent = false; dance = null;
    phase = 'play';
    screens.showPlaying();
    keepAwake();
  }));
  s.on('input', mine((i) => { remoteInput = i; }));
  s.on('snap', mine((snap) => { if (phase === 'play' && state) game.applySnapshot(state, snap); }));
  s.on('end', mine((winner) => {
    if (phase !== 'play') return;
    dance = { winner, t: 0, players: state.players.map((p) => p.animal) };
    phase = 'dance';
  }));
  s.on('toLobby', mine(() => { game = null; state = null; dance = null; renderLobby(); }));
  s.on('closed', mine((reason) => {
    session = null; game = null; state = null; dance = null;
    if (reason === 'left') return;
    phase = 'notice';
    screens.showNotice(reason === 'hostleft' ? 'hostleft' : 'lost');
  }));
  return s;
}

async function startHosting() {
  const s = newSession();
  phase = 'hosting';
  try {
    await s.host();
    if (session === s) renderLobby();
  } catch {
    if (session !== s) return;
    session = null; phase = 'notice';
    screens.showNotice('unreachable');
  }
}

async function joinRoom(code) {
  const s = newSession();
  screens.showJoin({ busy: true });
  try {
    await s.join(code); // the lobby screen appears when the host's welcome arrives
  } catch (err) {
    if (session !== s) return;
    session = null;
    if (err && (err.code === 'notfound' || err.code === 'full')) { phase = 'join'; screens.showJoin({ wrong: true }); }
    else { phase = 'notice'; screens.showNotice('unreachable'); }
  }
}

// ---- finger input ----
function pointer(e) {
  if (phase !== 'play' || !game || !session) return;
  e.preventDefault();
  const r = canvas.getBoundingClientRect();
  localInput = game.toInput(e.clientX - r.left, e.clientY - r.top, W, H, session.me);
}
canvas.addEventListener('pointerdown', pointer);
canvas.addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse' || e.buttons) pointer(e); });
// Stop the page from scrolling, zooming or selecting while playing.
for (const name of ['touchstart', 'touchmove', 'gesturestart', 'contextmenu']) {
  document.addEventListener(name, (e) => { if (phase === 'play' || phase === 'dance') e.preventDefault(); }, { passive: false });
}

// Ask the device not to dim the screen mid-round. Not every browser allows it; that is fine.
let wakeLock = null;
async function keepAwake() {
  try { if (navigator.wakeLock && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch { /* not allowed */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && phase === 'play') keepAwake(); });

// ---- the loop ----
function drawWater(time) {
  ctx.fillStyle = POND.water;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = POND.light;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 3;
  for (let i = 0; i < 3; i++) {
    const grow = ((time * 0.12 + i / 3) % 1);
    ctx.beginPath();
    ctx.ellipse(W / 2, H * 0.55, W * (0.2 + grow * 0.6), H * (0.08 + grow * 0.25), 0, 0, Math.PI * 2);
    ctx.globalAlpha = 0.35 * (1 - grow);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

// Both animals dance; the winner (or both, in a tie) wears a crown. Nobody gets a losing screen.
function drawDance(time) {
  drawWater(time);
  const r = Math.min(W, H) * 0.16;
  const cy = H * 0.5;
  // party dots drifting up
  const colors = ['#ffd84d', '#ff7fa3', '#ffffff', '#8fdb5c'];
  for (let i = 0; i < 24; i++) {
    const x = ((i * 97) % 100) / 100 * W;
    const y = H - (((dance.t * (40 + (i % 5) * 14)) + i * 53) % (H + 40));
    ctx.fillStyle = colors[i % colors.length];
    ctx.beginPath(); ctx.arc(x + Math.sin(dance.t * 2 + i) * 10, y, 5 + (i % 3) * 2, 0, Math.PI * 2); ctx.fill();
  }
  const me = session ? session.me : 0;
  // My own animal is on the left so each player finds theirs in the same place.
  [me, 1 - me].forEach((p, slot) => {
    const x = W * (slot === 0 ? 0.3 : 0.7);
    const hop = Math.abs(Math.sin(dance.t * 5 + slot * 1.3)) * r * 0.35;
    drawAnimal(ctx, dance.players[p], x, cy - hop, r, {
      player: p, crown: dance.winner === p || dance.winner === -1, bob: dance.t * 3 + slot, flip: slot === 1,
    });
  });
}

let lastFrame = performance.now();
function frame(now) {
  const dt = Math.min(0.25, (now - lastFrame) / 1000); // a long pause (tab hidden) is skipped, not replayed
  lastFrame = now;
  const time = now / 1000;

  if (phase === 'play' && game && state && session) {
    roundTime += dt;
    if (session.role !== 'guest') {
      stepDebt += dt;
      while (stepDebt >= STEP) {
        stepDebt -= STEP;
        const inputs = [localInput, session.role === 'solo' ? game.bot(state, 1, roundTime) : remoteInput];
        game.step(state, inputs, STEP);
        stepCount++;
        if (stepCount % (game.snapEvery || 2) === 0 || state.over) session.sendSnap(game.snapshot(state));
        if (state.over) break;
      }
      if (state.over && !endSent) { endSent = true; session.endRound(state.winner); }
    } else if (localInput && now - lastSent > 30) {
      lastSent = now;
      session.sendInput(localInput);
    }
    if (phase === 'play') game.draw(ctx, W, H, state, session.me, roundTime, localInput);
  }
  if (phase === 'dance' && dance) {
    dance.t += dt;
    drawDance(time);
    if (dance.t > DANCE_SECONDS && session && session.role !== 'guest') session.toLobby();
  } else if (phase !== 'play') {
    drawWater(time);
  }
  requestAnimationFrame(frame);
}

goHome();
requestAnimationFrame(frame);
