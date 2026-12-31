// Joins the pieces: menu screens, the room session, and the game loop that draws on the canvas.
import { RELAY_URL, STEP_HZ, ANIMALS, VERSION, APP_FILES, BOT_LEVELS } from './config.js';
import { createSession } from './net/session.js';
import { dayKey, cleanLimit, isOver, addPlay, setMinutes, addExtra, minutesUsed, LIMIT_CHOICES, EXTRA_MINUTES } from './limit.js';
import { createScreens } from './ui/screens.js';
import { drawAnimal } from './animals.js';
import { POND, TEAM_WON, CRAB_WON } from './games/common.js';
import * as paint from './games/paint.js';
import * as berry from './games/berry.js';
import * as hockey from './games/hockey.js';

const GAME_MODULES = { paint, berry, hockey };
const STEP = 1 / STEP_HZ;
const DANCE_SECONDS = 8;   // how long the end-of-round dance lasts before the picker returns
const SAVE_KEY = 'pond-party-profile';

// ---- saved choices (animal and "go easy"), kept on this device only ----
function loadProfile() {
  try {
    const p = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}');
    return { animal: ANIMALS.includes(p.animal) ? p.animal : 'frog', easy: p.easy === true, bot: p.bot };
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

// The update button in the parents section. Phones keep a copy of the game's files and can go
// on using an old copy for a while after a new version is published. This asks the website
// which version it has; if it is newer, it fetches every file fresh and restarts the game.
// `say` shows a line of text in the parents section. Only the game's own website is contacted.
async function updateApp(say) {
  const base = new URL('.', document.baseURI);
  const fresh = (file, cache) => fetch(new URL(file, base), { cache });
  try {
    const res = await fresh('src/config.js', 'no-store');
    if (!res.ok) throw new Error('not found');
    const found = /export const VERSION = (\d+);/.exec(await res.text());
    const newest = found ? Number(found[1]) : NaN;
    if (!Number.isFinite(newest)) throw new Error('no version');
    if (newest <= VERSION) { say(`You have the newest version (${VERSION}).`); return; }
    say(`Getting version ${newest}…`);
    // 'reload' replaces the phone's saved copy of each file with the one from the website.
    const got = await Promise.all(APP_FILES.map((file) => fresh(file, 'reload')));
    if (got.some((r) => !r.ok)) throw new Error('missing file');
    location.reload();
  } catch (e) {
    say('Could not check. Is this device online?');
  }
}

// ---- the daily time limit (rules in limit.js) ----
// Kept on this device only. Time counts while a round is being played. When the limit is
// reached the round in progress is finished, then the "all done for today" screen replaces
// the menus until tomorrow, or until a parent adds time in the parents section.
const LIMIT_KEY = 'pond-party-limit';
function readLimit() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(LIMIT_KEY)); } catch { /* nothing saved, or private mode */ }
  return cleanLimit(saved, dayKey(new Date()));
}
let limit = readLimit();
let limitSaved = 0; // seconds of play since the count was last saved
function saveLimit() { limitSaved = 0; try { localStorage.setItem(LIMIT_KEY, JSON.stringify(limit)); } catch { /* fine */ } }
// A new day starts a new count.
function newDayCheck() { if (limit.day !== dayKey(new Date())) { limit = cleanLimit(limit, dayKey(new Date())); saveLimit(); } }
const playIsOver = () => { newDayCheck(); return isOver(limit); };

const botLevel = () => (BOT_LEVELS.includes(profile.bot) ? profile.bot : 'medium');

const screens = createScreens(document.getElementById('ui'), {
  onHost: startHosting,
  onJoin() { phase = 'join'; screens.showJoin({}); },
  onCode: joinRoom,
  onSolo() { newSession(); session.solo(); },
  onAnimal(id) { profile.animal = id; saveProfile(); if (session) session.setProfile({ animal: id }); },
  getEasy() { return profile.easy === true; },
  getAnimal() { return profile.animal; },
  // What the parents section shows about the daily limit.
  getLimit() {
    newDayCheck();
    return { minutes: limit.minutes, used: minutesUsed(limit), over: isOver(limit), choices: LIMIT_CHOICES, extra: EXTRA_MINUTES };
  },
  onLimit(minutes) { newDayCheck(); setMinutes(limit, minutes); saveLimit(); },
  onMoreTime() { newDayCheck(); addExtra(limit); saveLimit(); },
  // Changes to the limit take effect when the parents section is closed, so the screen
  // underneath is not swapped away while a parent is still using it.
  onParentsClosed() { if ((phase === 'home' && playIsOver()) || (phase === 'done' && !playIsOver())) goHome(); },
  onUpdate: updateApp,
  onEasy(on) { profile.easy = on === true; saveProfile(); if (session) session.setProfile({ easy: profile.easy }); },
  // How good the computer player is in "play alone". Saved on this device.
  onBotLevel(level) { if (BOT_LEVELS.includes(level)) { profile.bot = level; saveProfile(); renderLobby(); } },
  onGame(id) { if (session) session.pickGame(id); },
  onMode(mode) { if (session) session.setMode(mode); },
  onBack: goBack,
});

function goHome() {
  game = null; state = null; dance = null;
  if (playIsOver()) { phase = 'done'; screens.showDone(); return; }
  phase = 'home';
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
  // Playing alone, the picker also shows the computer player's level.
  screens.showLobby(lobby, session.me, true, session.role === 'solo' ? botLevel() : null);
}

function newSession() {
  const s = createSession({ relayUrl: RELAY_URL, profile });
  session = s;
  const mine = (fn) => (arg) => { if (session === s) fn(arg); }; // ignore events from a session we already left

  s.on('lobby', mine(() => { if (phase !== 'play' && phase !== 'dance') renderLobby(); }));
  s.on('pick', mine((id) => s.startGame(id, Math.floor(Math.random() * 0xffffffff))));
  s.on('start', mine((m) => {
    game = GAME_MODULES[m.game];
    state = game.create({ players: m.players, seed: m.seed, team: m.team === true });
    roundTime = 0; stepDebt = 0; stepCount = 0; localInput = null; remoteInput = null; endSent = false; dance = null;
    phase = 'play';
    screens.showPlaying();
    keepAwake();
  }));
  s.on('input', mine((i) => { remoteInput = i; }));
  s.on('snap', mine((snap) => { if (phase === 'play' && state) game.applySnapshot(state, snap); }));
  s.on('end', mine((winner) => {
    if (phase !== 'play') return;
    // Both devices hold the final state (the host sends a last snapshot before 'end'), so
    // each works out the tally shown on the end screen for itself.
    let scores = null;
    try { scores = game.finalScores ? game.finalScores(state) : null; } catch (e) { scores = null; }
    dance = { winner, t: 0, players: state.players.map((p) => p.animal), scores };
    phase = 'dance';
  }));
  s.on('toLobby', mine(() => {
    game = null; state = null; dance = null;
    saveLimit();
    // Out of time for today: leave the room after the round and show the "all done" screen.
    if (playIsOver()) { session = null; s.leave(); goHome(); return; }
    renderLobby();
  }));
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

// A slowly turning burst of golden rays behind a winner.
function drawRays(x, y, r, t) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(t * 0.6);
  ctx.fillStyle = 'rgba(255, 216, 77, 0.55)';
  const n = 12;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, half = Math.PI / n * 0.55;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a - half) * r, Math.sin(a - half) * r);
    ctx.lineTo(Math.cos(a + half) * r, Math.sin(a + half) * r);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(255, 240, 170, 0.7)';
  ctx.beginPath(); ctx.arc(0, 0, r * 0.55, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// A score on the end screen: big digits with a dark outline so they read on any background.
function drawNumber(n, x, y, size, gold) {
  ctx.font = `800 ${Math.round(size)}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.16;
  ctx.strokeStyle = '#12384a';
  ctx.strokeText(String(n), x, y);
  ctx.fillStyle = gold ? '#ffd84d' : '#ffffff';
  ctx.fillText(String(n), x, y);
}

// The end of a round: a tally. Two sides stand side by side, each with its score underneath.
// Only the winning side gets a crown, golden rays and a hop, and it is drawn bigger with a gold
// score, so it is plain who won. The other side stands still, smaller. In a tie the scores are
// equal and both sides are crowned. Versus: player 0 on the left, player 1 on the right.
// Together mode: both players on the left, the crab on the right.
function drawDance(time) {
  drawWater(time);
  const base = Math.min(W, H);
  const t = dance.t;
  const grow = Math.min(1, t / 0.5); // the winner pops up to full size in half a second
  // party dots drifting up
  const colors = ['#ffd84d', '#ff7fa3', '#ffffff', '#8fdb5c'];
  for (let i = 0; i < 24; i++) {
    const x = ((i * 97) % 100) / 100 * W;
    const y = H - (((t * (40 + (i % 5) * 14)) + i * 53) % (H + 40));
    ctx.fillStyle = colors[i % colors.length];
    ctx.beginPath(); ctx.arc(x + Math.sin(t * 2 + i) * 10, y, 5 + (i % 3) * 2, 0, Math.PI * 2); ctx.fill();
  }

  const team = dance.winner === TEAM_WON || dance.winner === CRAB_WON;
  const sc = dance.scores;
  // Which sides won: [left, right].
  const won = team
    ? [dance.winner === TEAM_WON, dance.winner === CRAB_WON]
    : [dance.winner !== 1, dance.winner !== 0];
  let numbers = null;
  if (sc && Array.isArray(sc.players)) {
    numbers = team ? [sc.players[0] + sc.players[1], sc.crab] : [sc.players[0], sc.players[1]];
    if (!numbers.every((n) => Number.isFinite(n))) numbers = null;
  }
  const cy = H * 0.42;

  [0, 1].forEach((side) => {
    const x = W * (side === 0 ? 0.27 : 0.73);
    const big = won[side];
    const r = base * (big ? 0.19 * (0.4 + 0.6 * grow) : 0.12);
    const hop = big ? Math.abs(Math.sin(t * 5 + side)) * r * 0.3 : 0;
    const bob = big ? t * 3 + side : 0;
    if (big) drawRays(x, cy, r * 1.7, t + side);
    if (team && side === 0) {
      // The two teammates, close together.
      const r2 = r * 0.72;
      [0, 1].forEach((p) => {
        drawAnimal(ctx, dance.players[p], x + (p === 0 ? -r2 * 0.75 : r2 * 0.75), cy - hop + (p === 0 ? 0 : r2 * 0.25), r2,
          { player: p, crown: big, bob: bob + p, flip: p === 1 });
      });
    } else if (team) {
      drawAnimal(ctx, 'crab', x, cy - hop, r, { crown: big, bob });
    } else {
      drawAnimal(ctx, dance.players[side], x, cy - hop, r, { player: side, crown: big, bob, flip: side === 1 });
    }
    if (numbers) drawNumber(numbers[side], x, cy + base * 0.36, base * (big ? 0.2 : 0.13), big);
  });
}

let lastFrame = performance.now();
function frame(now) {
  const dt = Math.min(0.25, (now - lastFrame) / 1000); // a long pause (tab hidden) is skipped, not replayed
  lastFrame = now;
  const time = now / 1000;
  // Lets styles and tests see which part of the game is showing.
  if (document.body.dataset.phase !== phase) document.body.dataset.phase = phase;

  if (phase === 'play' && game && state && session) {
    roundTime += dt;
    if (session.role !== 'guest') {
      stepDebt += dt;
      while (stepDebt >= STEP) {
        stepDebt -= STEP;
        const inputs = [localInput, session.role === 'solo' ? game.bot(state, 1, roundTime, botLevel()) : remoteInput];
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
    // Count this play time toward the daily limit, saving every few seconds.
    if (phase === 'play') { addPlay(limit, dt); limitSaved += dt; if (limitSaved > 5) saveLimit(); }
  }
  if (phase === 'dance' && dance) {
    dance.t += dt;
    drawDance(time);
    if (dance.t > DANCE_SECONDS && session && session.role !== 'guest') session.toLobby();
  } else if (phase !== 'play') {
    drawWater(time);
    // If the game is left open overnight, the "all done" screen clears itself in the morning.
    if (phase === 'done' && Math.floor(time) % 20 === 0 && Math.floor(time - dt) !== Math.floor(time) && !playIsOver()) goHome();
  }
  requestAnimationFrame(frame);
}

goHome();
requestAnimationFrame(frame);
