# How Pond Party is put together

## Files

```
index.html            the page: one <canvas id="game"> and one <div id="ui">
styles.css            menu styles
manifest.webmanifest  lets the game install to a home screen
assets/               icons
src/config.js         settings (relay address, animal and game lists)
src/main.js           joins everything: screens, session, the game loop
src/animals.js        draws the six animals on a canvas
src/ui/screens.js     the menu screens (start, join, lobby), built from DOM buttons
src/net/codes.js      four-letter room codes
src/net/relay.js      WebSocket connection to the relay
src/net/session.js    the room: lobby, start, input, snapshots (see the comment at its top)
src/games/common.js   helpers shared by the games
src/games/paint.js    Splash Paint
src/games/berry.js    Berry Gobble
src/games/hockey.js   Lily Pad Hockey
tests/                one *.test.js per module, using tests/harness.js
tools/test.sh         runs the tests
```

## Who runs the game

The device that made the room (the host, player 0) runs the rules 30 times a second and sends the other device (the guest, player 1) a snapshot after every step or two. The guest sends only its finger position. In "play alone" the host device also plays player 1 with a simple computer player.

## The game module contract

Every game in `src/games/` exports exactly these. `main.js` treats all games the same way.

```js
export const id = 'paint';            // matches GAMES in src/config.js
export const snapEvery = 2;           // host sends a snapshot every N steps (1 for hockey)

// A new round. opts = { players: [{ animal, easy }, { animal, easy }], seed }
// Returns the whole game state as a plain object. Must include:
//   state.over   (boolean)  true once the round is finished
//   state.winner (0 | 1 | -1) set when over; -1 is a tie
//   state.players[i].animal, .easy
export function create(opts) {}

// HOST ONLY. Advance the rules by dt seconds (dt is 1/30).
// inputs = [input0, input1]; each is { x, y, down } in this game's own units, or null if that
// player has not touched the screen yet. Must be safe with junk values (NaN, huge numbers,
// missing fields): clamp and ignore, never throw. Changes state in place. Does nothing once over.
export function step(state, inputs, dt) {}

// HOST: a small JSON-safe picture of the state for the guest (keep it under about 2 KB).
export function snapshot(state) {}
// GUEST: bring my copy of the state up to date. Must be safe with junk from the network.
// May keep the previous positions so draw() can glide between them.
export function applySnapshot(state, snap) {}

// Turn a finger position in canvas pixels into this game's units for player `me` (0 or 1).
// w, h are the canvas size in CSS pixels. Returns { x, y, down: true }.
export function toInput(px, py, w, h, me) {}

// Draw one frame. ctx is a 2D canvas context already scaled so 1 unit = 1 CSS pixel.
// me is which player this device is. time is seconds since the round began (for wobbles).
// localInput is this device's latest input (or null); hockey uses it to draw my own paddle
// with no delay. Draw the whole canvas, including the background.
export function draw(ctx, w, h, state, me, time, localInput) {}

// The computer player's input for player `me`, in the same shape step() takes. Gentle, not perfect.
export function bot(state, me, time) {}

// Draw this game's picture for its card in the game picker, inside a size x size square at 0,0.
export function drawCard(ctx, size) {}
```

Rules for game modules:

- No DOM access, no network, no `Date.now()` or `Math.random()` inside `create`, `step`, `snapshot`, `applySnapshot` or `bot`. Use `makeRandom(seed)` from `common.js`. That keeps the rules testable.
- Players are told apart by pattern as well as color: player 0 is orange with spots, player 1 is purple with stripes (`PLAYER_COLORS` in `common.js`).
- `players[i].easy` is left over from an old "go easy" switch. Games accept it and ignore it; see "Quiet catch-up help" below.
- No text is needed to play. Progress is shown with pictures. Splash Paint has a timer, drawn as a draining bar, because the owner asked for one after playing.
- Portrait phone first. The canvas can be any size from 320x560 up to a tablet in either direction; fit the field with `fitField` and fill the rest with pond water.

## Animals

```js
import { drawAnimal } from '../animals.js';
// Draws one animal centered at (x, y) inside a circle of radius r, seen from above/front, cartoon style.
// opts: { player: 0 | 1 | null   pattern and accent color for that player (null = plain)
//         round: 0..1            how much rounder than normal (berry grab)
//         crown: boolean         draw a small crown above it
//         bob: number            seconds, drives a gentle wobble or dance
//         flip: boolean          face left instead of right }
drawAnimal(ctx, animalId, x, y, r, opts);
```

## Screens

`src/ui/screens.js` exports `createScreens(root, handlers)` and returns an object with:

```js
showHome()                      // two big picture buttons: make a room, join a room; a smaller play-alone button
showHosting(code)               // the four letters of the code, large, and a waiting animation
showJoin(state)                 // a 20-letter pad (no system keyboard), four slots filling in; state = { wrong: boolean, busy: boolean }
showLobby(lobby, me, canPick)   // both animals, the six-animal chooser, the three game cards (dim if !canPick)
showPlaying()                   // hides the menus, leaves a small exit button in a corner
showNotice(kind)                // 'lost' | 'hostleft' | 'unreachable': a picture notice with one OK button
```

handlers: `onHost()`, `onJoin()` (open the pad), `onCode(code)`, `onSolo()`, `onAnimal(id)`, `onGame(id)`, `onMode('versus' | 'team')`, `onEasy(boolean)`, `getEasy()` (the saved switch, for the home screen), `onUpdate(say)` (look for a newer version; `say(text)` shows a line in the parents section), `onBack()` (leave the room / go home).

The "go easy" switch was removed when quiet catch-up help arrived.

## Together mode (team against the crab)

The lobby has a mode, `'versus'` or `'team'` (`lobby.mode`). Either player can change it. In team mode the two players are on the same side against a slow, clumsy computer crab. Only the games in `TEAM_GAMES` (`src/config.js`) can be played in team mode: paint and berry.

- `create(opts)` gets `opts.team` (boolean). In team mode the state has `state.team = true` and a third swimmer, `state.crab`, which the rules move inside `step()` on the host (deterministic: state and step count only). The crab is slow and clumsy on purpose: two players who keep moving should win nearly every time, yet it must visibly do something so there is a little tension.
- The team's score is both players' scores added together, against the crab's.
- `state.winner` in team mode is `TEAM_WON` (2) or `CRAB_WON` (3) from `common.js`. An equal score counts as `TEAM_WON`.
- Each player keeps their own color and pattern. The crab is red (`CRAB_COLOR`) with a zigzag pattern.
- `snapshot()` and `applySnapshot()` carry the crab. `bot()` still plays player 1 in "play alone", as a teammate.
- `drawAnimal(ctx, 'crab', x, y, r, { bob, crown })` draws the crab. It is not in the animal chooser.

## Lucky surprises

Every game has an occasional lucky surprise, placed with the round's seeded random source so both devices agree and tests can repeat it. They are there so that luck, not only skill, decides some rounds.

- Berry Gobble: a golden berry worth three.
- Splash Paint: a rainbow bubble; the player who swims into it paints a big splash.
- Lily Pad Hockey: now and then the lily pad grows giant for a few seconds, so it is easy to hit.

In team mode the crab never collects a surprise.

## Cheering without sound

There is no sound, so good moments are shown: the animal chomps and grins when it eats, paint splashes, a goal sends up stars. Hockey keeps these to a minimum on purpose (see `docs/decisions.md`). These effects are drawing only. They are driven by events the rules record in the state (for example `state.events`, a short list of recent things with the step they happened on) so that the guest sees them too; they never change the rules.

## End screen tally

Each game exports `finalScores(state)`, returning `{ players: [a, b], crab: number | null }`. `main.js` calls it on both devices when the round ends (the guest already holds the final snapshot) and draws the tally.

## Parents section and updating

Tapping the gear on the home screen or in the lobby asks a times-table question on a number pad. A right answer opens the parents section: the update button, the version, and the go-easy switch. `updateApp` in `main.js` fetches `src/config.js` without the cache, reads `VERSION`, and if it is higher than the running one fetches every file in `APP_FILES` with `cache: 'reload'` and reloads the page.

## Daily play limit

Rules are in `src/limit.js` (pure, tested in `tests/limit.test.js`). `main.js` keeps the record in `localStorage` under `pond-party-limit`, adds time each frame while the game is in use (`countTime`: rounds, the tally, and menus within a minute of the last touch), and checks the limit whenever the player would return to the menus: `goHome()` shows `screens.showDone()` instead of the home screen, and after a round the device leaves its room. The parents section reads and changes the limit through the handlers `getLimit()`, `onLimit(minutes)`, `onMoreTime()` and `onParentsClosed()`.

## Computer player levels

`bot(state, me, time, level)` takes an optional fourth argument, `'easy'`, `'medium'` or `'hard'` (`BOT_LEVELS` in `src/config.js`; anything else means medium). Each game keeps its own small `BOT_SKILL` table. `main.js` saves the chosen level in the profile and passes it on; `showLobby(lobby, me, canPick, bot)` shows the three-star chooser when `bot` is a level (playing alone) and hides it when it is null. `tests/bots.test.js` checks that a harder level beats an easier one in every game.

## Taps

`main.js` adds three fields to every input it makes: `tap` (a count of touches this round, going up by one on each new touch), and `tx`, `ty` (where that latest touch landed, in the game's units). A game that needs single taps compares `tap` with the last one it handled for that player. Games that follow a finger ignore them.

## Quiet catch-up help

In versus rounds of Splash Paint, Berry Gobble and Lily Pad Hockey the side that is behind gets a little help that fades as the score evens out. `catchUp(mine, theirs, full)` in `common.js` gives the amount (0 to 1); `CATCH_UP_SPEED` and `CATCH_UP_SIZE` are the most it changes speed and brush or paddle size. `create(opts)` takes `opts.catchUp`, two booleans saying which sides may be helped (default both). `main.js` passes `[true, false]` when playing alone, so the computer player is never helped and the chosen level stays what it is. Nobody is helped in together mode. A helped animal shows a small ring of sparkles so the help can be seen. This replaces the old "go easy" switch: the `easy` field still travels in the lobby messages but the games no longer use it.

## Memory Match

`src/games/match.js`: a calm, turn-taking game. Twelve lily pads lie face down, hiding six pairs of pond pictures. On their turn a player taps two pads. A pair stays face up in that player's color and pattern, scores one, and the same player goes again. Otherwise both flip back after a moment and the turn passes. The round ends when every pair is found. It is versus only (not in `TEAM_GAMES`) and has no lucky surprise or catch-up help, because the game is mostly luck already.

## The sunset warning

`drawSunset()` in `main.js` draws over the game and the tally when `secondsLeft(limit)` is 120 or less: a small round picture in the top right corner where a sun sinks into the water as the time runs out. It shows no numbers and does not flash. With the limit off nothing is drawn. Each device draws its own, from its own limit.

## The game picker

The lobby screen has three parts: the row of characters (both players and the crab), the game cards, and the corner buttons. The player's own animal is a button that opens the animal choices in a small panel. The crab is a button that switches `mode` between `'versus'` and `'team'`. In team mode only `TEAM_GAMES` cards are drawn. The computer player's level is set in the parents section (`getBotLevel`, `onBotLevel`).

## Staying in the room

A room ends for a player only when that player uses the back button on the picker, when the other player does (the host sends `over`, the guest sends `bye`), or when the daily limit runs out. Everything else is treated as a dropped link: the guest keeps trying to join the same code and the host keeps trying to open it again (`rejoin` and `rehost` in `session.js`, about 90 seconds). `main.js` saves `{ role, code, at }` under `pond-party-room` and `resumeRoom()` goes back to that room on start if it is under three hours old. During a round the exit button returns both devices to the picker: the host calls `toLobby()`, a guest sends `back`.
