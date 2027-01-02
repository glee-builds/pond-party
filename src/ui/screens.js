// The menu screens. Every show* call replaces what is inside `root`.
// The contract is in docs/architecture.md, "Screens".
import { ANIMALS, TEAM_GAMES, VERSION, BOT_LEVELS } from '../config.js';
import { CODE_ALPHABET } from '../net/codes.js';
import { drawAnimal } from '../animals.js';
import * as paint from '../games/paint.js';
import * as berry from '../games/berry.js';
import * as hockey from '../games/hockey.js';
import * as match from '../games/match.js';

const GAME_CARDS = [
  { id: 'paint', label: 'Splash Paint', draw: paint.drawCard },
  { id: 'berry', label: 'Berry Gobble', draw: berry.drawCard },
  { id: 'hockey', label: 'Lily Pad Hockey', draw: hockey.drawCard },
  { id: 'match', label: 'Memory Match', draw: match.drawCard },
];

const ICON_URL = new URL('../../assets/icon.svg', import.meta.url).href;
const SVG_NS = 'http://www.w3.org/2000/svg';

// ---- small DOM helpers ----

// el('div', { class: 'x', 'aria-label': 'y' }, child, 'text')
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children.filter(Boolean));
  return node;
}

function button(className, label, ...children) {
  return el('button', { type: 'button', class: className, 'aria-label': label }, ...children);
}

// svg('0 0 100 100', ['path', { d: '...' }], ...) - line drawings in the text color.
function svg(viewBox, ...shapes) {
  const node = document.createElementNS(SVG_NS, 'svg');
  node.setAttribute('viewBox', viewBox);
  node.setAttribute('aria-hidden', 'true');
  node.setAttribute('class', 'pic');
  for (const [tag, attrs] of shapes) {
    const shape = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) shape.setAttribute(k, v);
    node.append(shape);
  }
  return node;
}
const line = (d, extra = {}) => ['path', { d, ...extra }];
const circle = (cx, cy, r, extra = {}) => ['circle', { cx, cy, r, ...extra }];

const PICTURES = {
  // a house standing on a lily pad, with a plus
  makeRoom: () => svg('0 0 100 100',
    ['ellipse', { cx: 50, cy: 84, rx: 45, ry: 12, class: 'fill-leaf' }],
    line('M14 46 L42 20 L70 46 V80 H14 Z', { class: 'fill-white' }),
    line('M34 80 V60 H50 V80'),
    circle(76, 26, 19, { class: 'fill-sun' }),
    line('M76 16 V36 M66 26 H86')),
  // an open door with an arrow going in
  joinRoom: () => svg('0 0 100 100',
    ['ellipse', { cx: 62, cy: 86, rx: 34, ry: 9, class: 'fill-leaf' }],
    line('M44 84 V14 H82 V84', { class: 'fill-white' }),
    line('M82 14 L62 24 V92 L82 84', { class: 'fill-sun' }),
    circle(67, 58, 2.5),
    line('M6 52 H42 M30 39 L44 52 L30 65')),
  back: () => svg('0 0 48 48', line('M29 10 L13 24 L29 38 M14 24 H40')),
  erase: () => svg('0 0 48 48',
    line('M16 10 H43 V38 H16 L4 24 Z'), line('M22 18 L34 30 M34 18 L22 30')),
  close: () => svg('0 0 48 48', line('M12 12 L36 36 M36 12 L12 36')),
  check: () => svg('0 0 48 48', line('M9 26 L20 36 L39 13')),
  home: () => svg('0 0 48 48', line('M7 24 L24 9 L41 24 M12 21 V39 H36 V21 M20 39 V28 H28 V39')),
  gear: () => svg('0 0 48 48',
    circle(24, 24, 7),
    circle(24, 24, 14),
    line('M24 3 V10 M24 38 V45 M3 24 H10 M38 24 H45 M9 9 L14 14 M34 34 L39 39 M39 9 L34 14 M14 34 L9 39')),
  // two halves of a chain link with a gap between them
  lost: () => svg('0 0 100 100',
    line('M40 40 L28 40 A14 14 0 0 0 28 68 L40 68'),
    line('M60 32 L72 32 A14 14 0 0 1 72 60 L60 60'),
    line('M46 26 L42 12 M54 24 L58 10 M46 76 L42 90 M54 74 L60 86')),
  unreachable: () => svg('0 0 100 100',
    line('M26 72 A18 18 0 0 1 26 36 A24 24 0 0 1 72 32 A20 20 0 0 1 74 72 Z', { class: 'fill-white' }),
    line('M14 88 L86 14')),
  // a lily pad with a slice cut out, for a player who has not arrived
  emptyPad: () => svg('0 0 100 100',
    line('M50 50 L68 15 A39 39 0 1 1 46 11 Z', { class: 'fill-leaf' })),
  plus: () => svg('0 0 48 48', line('M24 10 V38 M10 24 H38')),
  arrowDown: () => svg('0 0 48 32', line('M6 4 H42 L24 28 Z', { class: 'fill-sun' })),
};

const MODE_LABELS = {
  versus: 'Play against each other',
  team: 'Play together against the crab',
};

// A spiky star, for "against".
function starBurst(ctx, x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const reach = i % 2 ? r * 0.5 : r;
    const a = (i * Math.PI) / 8;
    ctx.lineTo(x + reach * Math.cos(a), y + reach * Math.sin(a));
  }
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(1.5, r * 0.18);
  ctx.strokeStyle = '#123a52';
  ctx.stroke();
  ctx.fillStyle = '#ffd84d';
  ctx.fill();
}

// The two players' animals facing each other with a star between them.
function drawVersus(ctx, w, h, players) {
  const r = Math.min(h * 0.48, w * 0.21);
  drawAnimal(ctx, players[0].animal, w / 2 - r * 1.45, h / 2, r, { player: 0 });
  drawAnimal(ctx, players[1].animal, w / 2 + r * 1.45, h / 2, r, { player: 1, flip: true });
  starBurst(ctx, w / 2, h / 2, r * 0.55);
}

// The two animals together on the left, a star, then the crab.
function drawTeam(ctx, w, h, players) {
  const r = Math.min(h * 0.4, w * 0.15);
  drawAnimal(ctx, players[0].animal, w / 2 - r * 2.25, h / 2, r, { player: 0 });
  drawAnimal(ctx, players[1].animal, w / 2 - r * 0.6, h / 2, r, { player: 1 });
  starBurst(ctx, w / 2 + r * 0.8, h / 2, r * 0.5);
  drawAnimal(ctx, 'crab', w / 2 + r * 2.2, h / 2, r * 1.1);
}

// Three rings that spread out, one after another.
const ripples = () => el('span', { class: 'ripples', 'aria-hidden': 'true' },
  el('i'), el('i'), el('i'));

export function createScreens(root, handlers) {
  let current = '';        // which screen is showing
  let cleanups = [];       // things to stop when the screen changes
  let frame = 0;           // the running requestAnimationFrame, or 0
  let picks = [];          // letters tapped on the join pad
  let join = null;         // the join screen's update functions
  let lobbyView = null;    // the lobby screen's update function
  let lastLobby = null;    // remembered so "the other player left" can show their animal
  let lastMe = 0;

  const still = window.matchMedia('(prefers-reduced-motion: reduce)');

  root.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---- screen changes and drawing ----

  function setScreen(name, ...nodes) {
    cleanups.forEach((fn) => fn());
    cleanups = [];
    cancelAnimationFrame(frame);
    frame = 0;
    join = null;
    lobbyView = null;
    current = name;
    root.className = name === 'playing' ? 'ui-playing' : 'ui-menu';
    root.replaceChildren(...nodes);
  }

  const screen = (name, ...children) => el('main', { class: `screen ${name}` }, ...children);

  function paintAll(time) {
    // every canvas made by picture() knows how to repaint itself
    for (const canvas of root.querySelectorAll('canvas')) canvas.paint?.(time);
  }

  // Draw now (so there is no blank flash), then keep drawing while the screen lasts.
  function startPainting() {
    cancelAnimationFrame(frame);
    const tick = (ms) => {
      paintAll(ms / 1000);
      frame = requestAnimationFrame(tick);
    };
    paintAll(performance.now() / 1000);
    frame = requestAnimationFrame(tick);
  }

  // A canvas that stays sharp: its pixels follow its CSS size and the screen density.
  // draw(ctx, width, height, time) works in CSS pixels. With once = true it only redraws on resize.
  function picture(className, draw, once = false) {
    const canvas = el('canvas', { class: className, 'aria-hidden': 'true' });
    let drawn = '';
    canvas.paint = (time) => {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      const dpr = window.devicePixelRatio || 1;
      const size = `${w}x${h}x${dpr}`;
      if (once && size === drawn) return;
      if (size !== drawn) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        drawn = size;
      }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      draw(ctx, w, h, still.matches ? 0 : time);
    };
    return canvas;
  }

  const animalPicture = (id, opts = {}, className = 'animal') =>
    picture(className, (ctx, w, h, time) => {
      drawAnimal(ctx, id, w / 2, h / 2, Math.min(w, h) * 0.44, { ...opts, bob: time });
    });

  function tap(className, label, onTap, ...children) {
    const b = button(className, label, ...children);
    b.addEventListener('click', onTap);
    return b;
  }

  const backButton = () => tap('round back', 'Back', () => handlers.onBack(), PICTURES.back());

  // A button that only works when held for `ms`. A ring fills while it is held.
  function holdButton(className, label, ms, onDone, pic) {
    const ring = svg('0 0 40 40', circle(20, 20, 18, { pathLength: 100 }));
    ring.setAttribute('class', 'ring');
    const b = button(`hold ${className}`, `${label} (hold)`, pic, ring);
    b.style.setProperty('--hold', `${ms}ms`);
    let timer = 0;
    const stop = () => {
      clearTimeout(timer);
      timer = 0;
      b.classList.remove('holding');
    };
    const start = () => {
      if (timer) return;
      b.classList.add('holding');
      timer = setTimeout(() => { stop(); onDone(); }, ms);
    };
    b.addEventListener('pointerdown', start);
    for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'blur']) b.addEventListener(type, stop);
    // Holding Space or Enter works too.
    const isKey = (e) => e.key === ' ' || e.key === 'Enter';
    b.addEventListener('keydown', (e) => { if (isKey(e)) { e.preventDefault(); if (!e.repeat) start(); } });
    b.addEventListener('keyup', (e) => { if (isKey(e)) { e.preventDefault(); stop(); } });
    // Screen readers send a click with no press before it (detail 0), so let that through.
    b.addEventListener('click', (e) => { if (e.detail === 0) onDone(); });
    cleanups.push(stop);
    return b;
  }

  // ---- for parents ----

  // The parents section: a panel behind the gear. Tapping the gear asks a short math question
  // on a number pad, so a young player cannot open it. (An earlier version needed a two-second
  // hold, which did not work reliably on a phone.) It holds the update button, the daily limit
  // (the old "go easy" switch is gone: quiet catch-up help replaced it).
  // Used on the home screen and in the lobby. Returns { gear, panel }.
  function parentsSection() {

    // The update button asks main.js to look for a newer version. `say` shows what happened.
    const status = el('p', { class: 'update-status', role: 'status' }, `Version ${VERSION}`);
    const say = (text) => { status.textContent = text; };
    const update = tap('update', 'Update the game', async () => {
      if (update.disabled || typeof handlers.onUpdate !== 'function') return;
      update.disabled = true;
      say('Looking for a newer version…');
      try { await handlers.onUpdate(say); } finally { update.disabled = false; }
    }, el('span', { class: 'update-pic', 'aria-hidden': 'true' }, '⟳'), el('span', {}, 'Update the game'));

    // The daily play limit: a row of choices, how much has been played today, and a button
    // to allow more time today. The numbers come from main.js each time the section opens.
    const hasLimit = typeof handlers.getLimit === 'function';
    const choices = el('div', { class: 'limit-choices', role: 'radiogroup', 'aria-label': 'Daily play limit in minutes' });
    const played = el('p', { class: 'hint played' });
    const more = tap('more-time', 'More time today', () => { handlers.onMoreTime(); showLimit(); });
    function showLimit() {
      if (!hasLimit) return;
      const now = handlers.getLimit();
      choices.replaceChildren(...now.choices.map((m) => {
        const b = tap('limit-choice', m ? `${m} minutes a day` : 'No limit', () => { handlers.onLimit(m); showLimit(); },
          m ? String(m) : 'Off');
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(m === now.minutes));
        return b;
      }));
      played.textContent = `Played today: ${now.used} min${now.over ? '. All done for today.' : ''}`;
      more.textContent = `+${now.extra} minutes today`;
      more.hidden = !now.minutes;
    }
    const limitBox = el('div', { class: 'limit' },
      el('h3', {}, 'Daily play limit (minutes)'), choices, played, more);
    limitBox.hidden = !hasLimit;

    const close = () => {
      panel.hidden = true;
      if (typeof handlers.onParentsClosed === 'function') handlers.onParentsClosed();
    };
    // The question a grown-up answers first. A wrong answer brings a new question.
    let answer = 0, typed = '';
    const question = el('p', { class: 'gate-q' });
    const typedBox = el('p', { class: 'gate-typed', role: 'status', 'aria-label': 'Your answer' });
    const showTyped = () => { typedBox.textContent = typed || '\u00a0'; };
    function ask() {
      // Quick for a grown-up who has done some higher math, and not something a young player
      // can work out or guess: a square root plus a power, a small equation to solve, or a
      // percentage. Every answer has two digits.
      const pick = (low, high) => low + Math.floor(Math.random() * (high - low + 1));
      const kind = pick(0, 2);
      let text;
      if (kind === 0) {
        const root = pick(11, 15), power = pick(3, 6);            // √169 + 2⁵
        answer = root + 2 ** power;
        text = `√${root * root} + 2${'⁰¹²³⁴⁵⁶'[power]} = ?`;
      } else if (kind === 1) {
        const x = pick(11, 19), a = pick(3, 6), b = pick(4, 15);   // 4x − 7 = 53
        answer = x;
        text = `${a}x − ${b} = ${a * x - b},  x = ?`;
      } else {
        const [percent, step] = [[25, 4], [20, 5], [75, 4], [40, 5]][pick(0, 3)];
        const whole = step * pick(10, 24);                         // 25% of 64
        answer = (whole * percent) / 100;
        if (answer < 10 || answer > 99) { answer = 15; text = '25% of 60 = ?'; } else text = `${percent}% of ${whole} = ?`;
      }
      typed = '';
      question.textContent = text;
      showTyped();
    }
    function press(digit) {
      typed += digit;
      showTyped();
      if (typed.length < String(answer).length) return;
      if (Number(typed) === answer) { gate.hidden = true; inside.hidden = false; return; }
      gate.classList.add('wrong');
      setTimeout(() => { gate.classList.remove('wrong'); ask(); }, 500);
    }
    const pad = el('div', { class: 'gate-pad' },
      ...['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => tap('gate-key', d, () => press(d), d)),
      tap('gate-key', 'Erase', () => { typed = typed.slice(0, -1); showTyped(); }, '⌫'),
      tap('gate-key', '0', () => press('0'), '0'),
      tap('gate-key', 'Close', () => close(), '✕'));
    const gate = el('div', { class: 'panel gate' },
      el('h2', {}, 'For parents'), question, typedBox, pad);

    // How good the computer player is when someone plays alone: one, two or three stars.
    const LEVEL_NAMES = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
    const levelButtons = BOT_LEVELS.map((level, i) => {
      const b = tap('level', `Computer player: ${LEVEL_NAMES[level]}`, () => {
        if (typeof handlers.onBotLevel === 'function') handlers.onBotLevel(level);
        showLevel();
      }, el('span', { class: 'stars', 'aria-hidden': 'true' }, '★'.repeat(i + 1)),
        el('small', { 'aria-hidden': 'true' }, LEVEL_NAMES[level]));
      b.setAttribute('role', 'radio');
      b.dataset.level = level;
      return b;
    });
    function showLevel() {
      const now = typeof handlers.getBotLevel === 'function' ? handlers.getBotLevel() : 'medium';
      for (const b of levelButtons) {
        b.classList.toggle('on', b.dataset.level === now);
        b.setAttribute('aria-checked', String(b.dataset.level === now));
      }
    }
    // The game's name on this device. It is saved on the device only, so a family can put
    // any name here without it appearing anywhere else. This is the one place a keyboard is
    // used, and only a grown-up reaches it.
    const nameInput = el('input', { class: 'name-input', type: 'text', maxlength: '24', 'aria-label': 'Game name on this device',
      autocomplete: 'off', autocapitalize: 'words', spellcheck: 'false', placeholder: 'Pond Party' });
    nameInput.addEventListener('input', () => { if (typeof handlers.onTitle === 'function') handlers.onTitle(nameInput.value); });
    const showName = () => { nameInput.value = typeof handlers.getTitle === 'function' ? (handlers.getTitle() || '') : ''; };
    const nameBox = el('div', { class: 'limit' },
      el('h3', {}, 'Game name on this device'), nameInput,
      el('p', { class: 'hint' }, 'Shown on the first screen. Saved on this device only.'));

    const levelBox = el('div', { class: 'limit' },
      el('h3', {}, 'Computer player, when playing alone'),
      el('div', { class: 'levels', role: 'radiogroup', 'aria-label': 'Computer player level' }, ...levelButtons));

    const inside = el('div', { class: 'panel' },
        el('h2', {}, 'For parents'),
        update, status,
        el('p', { class: 'hint' }, 'Update both devices so they can play together.'),
        limitBox,
        levelBox,
        nameBox,
        tap('round close', 'Close', close, PICTURES.close()));
    const panel = el('div', { class: 'overlay', role: 'dialog', 'aria-label': 'For parents' }, gate, inside);
    panel.hidden = true;
    const gear = tap('round gear', 'For parents', () => {
      say(`Version ${VERSION}`); showLimit(); showLevel(); showName(); ask();
      gate.hidden = false; inside.hidden = true; panel.hidden = false;
    }, PICTURES.gear());
    return { gear, panel };
  }

  // ---- all done for today ----

  // Shown in place of the menus when the daily play limit is used up. Nothing here starts a
  // game. The gear opens the parents section, where a parent can add time.
  function showDone() {
    const parents = parentsSection();
    const animal = typeof handlers.getAnimal === 'function' ? handlers.getAnimal() : 'frog';
    setScreen('done', screen('done',
      el('nav', {}, el('span', {}), parents.gear),
      el('div', { class: 'done-pic', role: 'img', 'aria-label': 'The animals are asleep' },
        el('span', { class: 'moon', 'aria-hidden': 'true' }, '🌙'),
        animalPicture(ANIMALS.includes(animal) ? animal : 'frog'),
        el('span', { class: 'zzz', 'aria-hidden': 'true' }, 'z z z')),
      el('h1', {}, 'All done for today!'),
      el('p', { class: 'done-note' }, 'See you tomorrow.')), parents.panel);
    startPainting();
  }

  // ---- home ----

  // The name shown on the first screen. A parent can change it on this device.
  const gameTitle = () => (typeof handlers.getTitle === 'function' && handlers.getTitle()) || 'Pond Party';

  function showHome() {
    picks = [];
    const solo = el('span', { class: 'solo-pic' }, animalPicture('frog'));
    const parents = parentsSection();
    setScreen('home', screen('home',
      el('nav', {}, el('span', {}), parents.gear),
      el('header', {},
        el('img', { src: ICON_URL, alt: '', class: 'logo', draggable: 'false' }),
        el('h1', {}, gameTitle())),
      el('div', { class: 'home-main' },
        tap('pad big', 'Make a room', () => handlers.onHost(), PICTURES.makeRoom(), el('small', {}, 'Make a room')),
        tap('pad big', 'Join a room', () => handlers.onJoin(), PICTURES.joinRoom(), el('small', {}, 'Join a room'))),
      tap('pad solo', 'Play alone', () => handlers.onSolo(), solo, el('small', {}, 'Play alone'))), parents.panel);
    startPainting();
  }

  // ---- hosting ----

  function showHosting(code) {
    const cards = [...code].map((letter) =>
      el('div', { class: 'code-card', role: 'img', 'aria-label': letter }, letter));
    setScreen('hosting', screen('hosting',
      el('nav', {}, backButton()),
      el('div', { class: 'code-row' }, ...cards),
      el('div', { class: 'waiting' }, ripples()),
      el('p', { class: 'caption' }, 'Type these four letters on the other device')));
  }

  // ---- join ----

  function buildJoin() {
    const slots = [0, 1, 2, 3].map(() => el('div', { class: 'slot', role: 'img' }));
    const slotRow = el('div', { class: 'slots' }, ...slots);
    let busy = false;

    const fill = () => {
      slots.forEach((slot, i) => {
        const letter = picks[i] ?? '';
        slot.textContent = letter;
        slot.classList.toggle('filled', letter !== '');
        slot.setAttribute('aria-label', letter || 'empty');
      });
    };

    // Our own letter pad, so the system keyboard never opens.
    const keys = [...CODE_ALPHABET].map((letter) => tap('key', letter, () => {
      if (busy || picks.length >= 4) return;
      picks.push(letter);
      slotRow.classList.remove('wrong');
      fill();
      if (picks.length === 4) {
        setBusy(true);
        handlers.onCode(picks.join(''));
      }
    }, letter));

    const erase = tap('round erase', 'Erase last letter', () => {
      if (busy) return;
      picks.pop();
      fill();
    }, PICTURES.erase());

    function setBusy(on) {
      busy = on;
      slotRow.classList.toggle('busy', on);
      for (const b of [...keys, erase]) b.disabled = on;
    }

    setScreen('join', screen('join',
      backButton(), erase, slotRow,
      el('div', { class: 'key-area' }, el('div', { class: 'keys' }, ...keys))));

    join = {
      update({ wrong, busy: isBusy }) {
        if (wrong) picks = [];
        fill();
        setBusy(!wrong && !!isBusy);
        slotRow.classList.remove('wrong');
        if (wrong) {
          void slotRow.offsetWidth; // restarts the shake if it just ran
          slotRow.classList.add('wrong');
        }
      },
    };
  }

  function showJoin(state = {}) {
    if (current !== 'join') {
      picks = [];
      buildJoin();
    }
    join.update(state);
  }

  // ---- lobby ----

  function buildLobby() {
    const players = el('div', { class: 'players' });
    const animals = el('div', { class: 'animals' });
    const games = el('div', { class: 'games' });
    let lobby = null, me = 0, shown = '';

    // the parents section, behind the gear
    const { gear, panel } = parentsSection();

    // The animal choices live in a small panel that opens when the player taps their own animal.
    const animalPanel = el('div', { class: 'overlay animal-overlay', role: 'dialog', 'aria-label': 'Choose your animal' },
      el('div', { class: 'panel animal-panel' }, animals));
    animalPanel.hidden = true;
    animalPanel.addEventListener('click', (e) => { if (e.target === animalPanel) animalPanel.hidden = true; });

    setScreen('lobby', screen('lobby',
      el('nav', {}, backButton(), gear), players, games), animalPanel, panel);

    function fillPlayer(p, i) {
      const mine = i === me;
      const name = `${mine ? 'You' : 'Friend'}: ${p.here ? p.animal : 'not here yet'}`;
      const body = p.here
        ? animalPicture(p.animal, { player: i, flip: i === 1 })
        : el('div', { class: 'empty' }, ripples(), PICTURES.emptyPad());
      const spot = el('div', { class: 'spot' },
        body, mine ? el('div', { class: 'marker' }, PICTURES.arrowDown()) : null);
      if (!mine) {
        return el('div', { class: 'player', role: 'img', 'aria-label': name },
          el('div', { class: 'stage' }, spot));
      }
      // My own animal is a button: tapping it opens the animal choices.
      const b = tap('player me', 'Change my animal', () => { animalPanel.hidden = false; },
        el('div', { class: 'stage' }, spot));
      return b;
    }

    // The crab waits at the end of the row. Tapping it asks it to join in (together mode);
    // tapping again sends it off (playing against each other).
    function fillCrab(team) {
      const b = tap(`player crab-spot${team ? ' on' : ''}`, team ? MODE_LABELS.versus : MODE_LABELS.team, () => {
        if (typeof handlers.onMode === 'function') handlers.onMode(team ? 'versus' : 'team');
      }, el('div', { class: 'stage' }, el('div', { class: 'spot' },
        animalPicture('crab'),
        el('span', { class: 'crab-mark', 'aria-hidden': 'true' }, team ? PICTURES.check() : PICTURES.plus()))));
      b.setAttribute('aria-pressed', String(team));
      return b;
    }

    function fill(canPick) {
      const team = lobby.mode === 'team';     // anything else means versus
      players.replaceChildren(...lobby.players.map(fillPlayer), fillCrab(team));

      const chosen = lobby.players[me].animal;
      animals.replaceChildren(...ANIMALS.map((id) => {
        const on = id === chosen;
        const b = tap(`choice${on ? ' on' : ''}`, id, () => { animalPanel.hidden = true; handlers.onAnimal(id); },
          animalPicture(id), on ? el('span', { class: 'tick' }, PICTURES.check()) : null);
        b.setAttribute('aria-pressed', String(on));
        return b;
      }));

      games.classList.toggle('closed', !canPick);
      // With the crab in, only the games it can play are shown, each with a small crab on it.
      const cards = GAME_CARDS.filter((g) => !team || TEAM_GAMES.includes(g.id)).map((g) => {
        const badge = team ? picture('badge with-crab', (ctx, w, h) => {
          drawAnimal(ctx, 'crab', w / 2, h / 2, Math.min(w, h) * 0.48);
        }, true) : null;
        const card = tap('card', g.label, () => handlers.onGame(g.id),
          picture('art', (ctx, w, h) => { g.draw(ctx, Math.min(w, h)); }, true),
          el('span', { class: 'name', 'aria-hidden': 'true' }, g.label), badge);
        card.disabled = !canPick;
        return card;
      });
      const wait = canPick ? null : el('div', { class: 'friend-wait', role: 'img', 'aria-label': 'Waiting for a friend' },
        ripples(), el('span', { class: 'wave-hand', 'aria-hidden': 'true' }, '👋'));
      games.replaceChildren(...cards, ...(wait ? [wait] : []));
    }

    lobbyView = {
      update(nextLobby, nextMe, canPick) {
        // Nothing changed? Leave the buttons alone so a tap in progress is not lost.
        const key = JSON.stringify([nextLobby, nextMe, canPick]);
        if (key === shown) return;
        shown = key;
        lobby = nextLobby;
        me = nextMe;
        fill(canPick);
        startPainting();
      },
    };
  }

  function showLobby(lobby, me, canPick) {
    lastLobby = lobby;
    lastMe = me;
    // The gear and panel stay put between updates, so an open panel survives.
    if (current !== 'lobby') buildLobby();
    lobbyView.update(lobby, me, canPick);
  }

  // ---- playing ----

  function showPlaying() {
    if (current === 'playing') return;
    setScreen('playing');
    root.append(holdButton('exit', 'Home', 1000, () => handlers.onBack(), PICTURES.home()));
  }

  // ---- notices ----

  const NOTICES = {
    lost: 'Connection lost',
    hostleft: 'The other player left',
    unreachable: 'Can’t reach the game room. Check the internet.',
  };

  function showNotice(kind) {
    const type = NOTICES[kind] ? kind : 'lost';
    let art;
    if (type === 'hostleft') {
      const other = lastLobby?.players?.[1 - lastMe]?.animal ?? 'duck';
      art = el('div', { class: 'notice-art goodbye' },
        animalPicture(other, { player: 1 - lastMe }),
        el('span', { class: 'hand', 'aria-hidden': 'true' }, '👋'));
    } else {
      art = el('div', { class: 'notice-art' }, PICTURES[type]());
    }
    setScreen('notice', screen('notice',
      el('div', { class: 'notice-card', role: 'alert' },
        art,
        el('p', { class: 'caption' }, NOTICES[type]),
        tap('pad ok', 'OK', () => handlers.onBack(), PICTURES.check()))));
    startPainting();
  }

  // Is the parents section open right now? (The daily limit waits for it to close.)
  const parentsOpen = () => !!root.querySelector('.overlay[aria-label="For parents"]:not([hidden])');

  return { showDone, showHome, showHosting, showJoin, showLobby, showPlaying, showNotice, parentsOpen };
}
