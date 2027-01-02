# pond-party: working rules for Claude Code

Shared rules for all coding projects are in `../CLAUDE.md`, and they apply here. This file adds this project's rules. The full decision history is in `docs/decisions.md`; when a decision changes, update that file and note why.

## Workflow

- **Never commit directly to `main`.** The first commit was the only exception. All work goes on a branch and reaches `main` through a pull request that the owner merges.

## Locked decisions

- **Code:** plain HTML, CSS, and JavaScript ES modules. No framework, no build step, no dependencies.
- **Repo:** public. Nothing in it, or in commits and pull requests, describes a family member. Write "the player".
- **Hosting:** GitHub Pages from `main`.
- **Data:** only the chosen animal, a game name a parent may type for this device, the computer player's level, the daily play limit with today's play time, and the code of the room this device is in (forgotten after three hours or on leaving), in `localStorage`.
- **Network:** one allowed outside connection, the room relay in `src/config.js`. No analytics, fonts, CDNs or other requests.
- **Testing:** `tests/*.test.js` use `tests/harness.js`. Run all with `sh tools/test.sh` (uses Node if present, else macOS `jsc`).
- **No sound.**
- **Version:** raise `VERSION` in `src/config.js` by one in every pull request that changes the app, and keep `APP_FILES` there complete (the tests check it). The update button in the parents section depends on both.

## Design rules

Kids' app rules in `../CLAUDE.md` apply. In addition:

- One exception to the shared rules, by the owner's choice: Splash Paint has a timer (see `docs/decisions.md`). No other game has one.
- The daily limit gives a gentle warning and no countdown: a small sun sinks in the top right corner of the game during the last two minutes. Games keep that corner (and the top left, for the exit button) clear.

- No words are needed to play. Any text (the game names, the scores) is a bonus for the grown-up.
- Players are told apart by pattern and shape as well as color (spots and stripes).
- A round ends on a tally: both sides and their scores side by side, with only the winner crowned. It stays a cheerful screen, with no sad animal and no penalty.

## Repo layout

See `docs/architecture.md`.

## Preview locally

`python3 -m http.server 8000`, then open http://localhost:8000. Open a second tab to be the second player.
