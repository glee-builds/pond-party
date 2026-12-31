// The menu screens. Every show* call replaces what is inside `root`.
// The contract is in docs/architecture.md, "Screens".
import { ANIMALS } from '../config.js';
import { CODE_PICTURES, codeToPictures, indexesToCode } from '../net/codes.js';
import { drawAnimal } from '../animals.js';
import * as paint from '../games/paint.js';
import * as berry from '../games/berry.js';
import * as hockey from '../games/hockey.js';

const GAME_CARDS = [
  { id: 'paint', label: 'Paint the pond', draw: paint.drawCard },
  { id: 'berry', label: 'Berry grab', draw: berry.drawCard },
  { id: 'hockey', label: 'Lily pad hockey', draw: hockey.drawCard },
];

// Spoken names for the code pictures, in the same order as CODE_PICTURES.
const PICTURE_NAMES = ['frog', 'duck', 'turtle', 'fish', 'snail', 'bee', 'butterfly', 'ladybug',
  'flower', 'strawberry', 'mushroom', 'star', 'rainbow', 'moon', 'sun', 'apple', 'carrot',
  'anchor', 'balloon', 'watermelon'];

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
  arrowDown: () => svg('0 0 48 32', line('M6 4 H42 L24 28 Z', { class: 'fill-sun' })),
};

// Three rings that spread out, one after another.
const ripples = () => el('span', { class: 'ripples', 'aria-hidden': 'true' },
  el('i'), el('i'), el('i'));

export function createScreens(root, handlers) {
  let current = '';        // which screen is showing
  let cleanups = [];       // things to stop when the screen changes
  let frame = 0;           // the running requestAnimationFrame, or 0
  let picks = [];          // picture positions tapped on the join pad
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

  // ---- home ----

  function showHome() {
    picks = [];
    const solo = el('span', { class: 'solo-pic' }, animalPicture('frog'));
    setScreen('home', screen('home',
      el('header', {},
        el('img', { src: ICON_URL, alt: '', class: 'logo', draggable: 'false' }),
        el('h1', {}, 'Pond Party')),
      el('div', { class: 'home-main' },
        tap('pad big', 'Make a room', () => handlers.onHost(), PICTURES.makeRoom(), el('small', {}, 'Make a room')),
        tap('pad big', 'Join a room', () => handlers.onJoin(), PICTURES.joinRoom(), el('small', {}, 'Join a room'))),
      tap('pad solo', 'Play alone', () => handlers.onSolo(), solo, el('small', {}, 'Play alone'))));
    startPainting();
  }

  // ---- hosting ----

  function showHosting(code) {
    const pictures = codeToPictures(code);
    const cards = pictures.map((p) => el('div', {
      class: 'code-card', role: 'img', 'aria-label': PICTURE_NAMES[CODE_PICTURES.indexOf(p)],
    }, p));
    setScreen('hosting', screen('hosting',
      el('nav', {}, backButton()),
      el('div', { class: 'code-row' }, ...cards),
      el('div', { class: 'waiting' }, ripples()),
      el('p', { class: 'caption' }, 'Tap these four on the other device')));
  }

  // ---- join ----

  function buildJoin() {
    const slots = [0, 1, 2, 3].map(() => el('div', { class: 'slot', role: 'img' }));
    const slotRow = el('div', { class: 'slots' }, ...slots);
    let busy = false;

    const fill = () => {
      slots.forEach((slot, i) => {
        const p = picks[i];
        slot.textContent = p === undefined ? '' : CODE_PICTURES[p];
        slot.classList.toggle('filled', p !== undefined);
        slot.setAttribute('aria-label', p === undefined ? 'empty' : PICTURE_NAMES[p]);
      });
    };

    const keys = CODE_PICTURES.map((p, i) => tap('key', PICTURE_NAMES[i], () => {
      if (busy || picks.length >= 4) return;
      picks.push(i);
      slotRow.classList.remove('wrong');
      fill();
      if (picks.length === 4) {
        setBusy(true);
        handlers.onCode(indexesToCode(picks));
      }
    }, p));

    const erase = tap('round erase', 'Erase last picture', () => {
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

    // the grown-up panel, behind the gear
    const knob = el('span', { class: 'knob' }, PICTURES.check());
    const easy = tap('switch', 'Go easy on this device', () => {
      const on = easy.getAttribute('aria-checked') !== 'true';
      easy.setAttribute('aria-checked', String(on));
      handlers.onEasy(on);
    }, el('span', { class: 'turtle', 'aria-hidden': 'true' }, '🐢'),
      el('span', {}, 'Go easy on this device'),
      el('span', { class: 'track', 'aria-hidden': 'true' }, knob));
    easy.setAttribute('role', 'switch');
    const panel = el('div', { class: 'overlay', role: 'dialog', 'aria-label': 'Grown-up settings' },
      el('div', { class: 'panel' }, easy,
        tap('round close', 'Close', () => { panel.hidden = true; }, PICTURES.close())));
    panel.hidden = true;

    const gear = holdButton('round gear', 'Grown-up settings', 2000, () => { panel.hidden = false; }, PICTURES.gear());

    setScreen('lobby', screen('lobby',
      el('nav', {}, backButton(), gear), players, animals, games), panel);

    function fillPlayer(p, i) {
      const mine = i === me;
      const name = `${mine ? 'You' : 'Friend'}: ${p.here ? p.animal : 'not here yet'}`;
      const body = p.here
        ? animalPicture(p.animal, { player: i, flip: i === 1 })
        : el('div', { class: 'empty' }, ripples(), PICTURES.emptyPad());
      return el('div', { class: `player${mine ? ' me' : ''}`, role: 'img', 'aria-label': name },
        el('div', { class: 'stage' }, el('div', { class: 'spot' },
          body, mine ? el('div', { class: 'marker' }, PICTURES.arrowDown()) : null)));
    }

    function fill(canPick) {
      players.replaceChildren(...lobby.players.map(fillPlayer));

      const chosen = lobby.players[me].animal;
      animals.replaceChildren(...ANIMALS.map((id) => {
        const on = id === chosen;
        const b = tap(`choice${on ? ' on' : ''}`, id, () => handlers.onAnimal(id),
          animalPicture(id), on ? el('span', { class: 'tick' }, PICTURES.check()) : null);
        b.setAttribute('aria-pressed', String(on));
        return b;
      }));

      games.classList.toggle('closed', !canPick);
      const cards = GAME_CARDS.map((g) => {
        const card = tap('card', g.label, () => handlers.onGame(g.id), picture('art', (ctx, w, h) => {
          g.draw(ctx, Math.min(w, h));
        }, true));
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
        easy.setAttribute('aria-checked', String(!!lobby.players[me].easy));
        fill(canPick);
        startPainting();
      },
    };
  }

  function showLobby(lobby, me, canPick) {
    lastLobby = lobby;
    lastMe = me;
    // The gear and panel stay put between updates, so a hold or an open panel survives.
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

  return { showHome, showHosting, showJoin, showLobby, showPlaying, showNotice };
}
