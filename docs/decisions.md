# Decisions log

Every project decision, when it was made, and why. When a decision changes, don't delete the old row: mark it as replaced and add a new row explaining what changed and why.

| Date | Area | Decision | Reason |
|---|---|---|---|
| 2026-12-30 | Code | Plain HTML, CSS, JavaScript ES modules. No framework, no build step | Every file stays readable for a beginner |
| 2026-12-30 | Workflow | After the first commit, never commit directly to `main`; every change goes through a branch and a pull request | Gives the owner a review step before anything reaches `main` |
| 2026-12-30 | Game | One app with three short two-player games: paint the pond, berry grab, lily pad hockey | The owner chose these three and asked for one game with a picker |
| 2026-12-30 | Rooms | (Replaced 2026-12-31) Two devices join with a four-picture code. Each picture stands for one letter of a four-letter room code | A player who cannot read can join |
| 2026-12-30 | Network | Reuse the Safari Sprint relay (`wss://safari-sprint-relay.glee-builds.workers.dev`). It is the one outside connection this app makes | The relay only passes messages and already accepts pages on glee-builds.github.io, so nothing new needs deploying |
| 2026-12-30 | Pacing | (Partly replaced 2026-12-31 for painting) No countdown timers. A round ends when its job is done (pond painted, berries eaten, five goals) | Kids' app rules in `../CLAUDE.md` |
| 2026-12-30 | Sound | None | Owner's preference |
| 2026-12-30 | Testing | Game rules are pure modules tested with a tiny harness in `tests/harness.js` that runs under Node or macOS `jsc` | The owner's Mac has no Node.js; `jsc` is built in |
| 2026-12-31 | Hockey | Each screen shows the whole table (own goal at the bottom), replacing the half-table view | The owner found the half view hard to follow in play |
| 2026-12-31 | Rooms | The room code is shown and typed as four letters on a large on-screen letter pad, replacing the pictures | The owner asked for a letter code after playing |
| 2026-12-31 | Pacing | Paint the pond lasts 40 seconds, shown as a draining bar, then counts up each player's painted squares | The owner asked for a timer and a count-up after playing. This overrides the shared no-timers rule for this one game |
| 2026-12-31 | Round end | The winner is drawn large in the middle with a crown and golden rays; the other animal dances smaller beside it | The owner could not tell who had won from a small crown alone |
| 2026-12-31 | Luck | Each game has an occasional lucky surprise: a golden berry worth three, a rainbow bubble that paints a big splash, a giant lily pad. The bubble and the giant pad lean toward whoever is behind | Luck lets a newer player win real rounds against a stronger one |
| 2026-12-31 | Cheering | With no sound, good moments are drawn: chomps, splashes, ripple trails, star bursts | Small moments matter more than the final score |
| 2026-12-31 | Together mode | The lobby has a switch between playing against each other and playing together against a slow, clumsy computer crab. Paint and berries only; hockey stays versus | Winning together suits days when head-to-head play is not fun |
| 2026-12-31 | Hockey | Hockey's effects are cut back: no ripple trail, wall ripples, hit splashes or center celebration. What remains is a small squash on a hit, a few stars and a popping score dot on a goal, and the giant lily pad with a flower | The owner found the table too busy after playing |
| 2026-12-31 | Round end | The end screen is a tally: the two sides stand side by side with their scores underneath. Only the winning side is crowned, bigger, with rays and a gold score. Replaces the earlier screen where both animals danced | The owner still could not tell who had won; it looked like both had |
| 2026-12-31 | Names | The games are named Splash Paint, Berry Gobble and Lily Pad Hockey (earlier: Paint the pond, Berry grab, Lily pad hockey). Each name is shown on its card in the picker | The owner chose the names, so the games can be asked for by name |
| 2026-12-31 | Parents | A parents section sits behind the gear (held for two seconds) on the home screen and in the lobby. It has an update button, the version number and the go-easy switch | The owner asked for it; phones kept showing an old copy after a new version was published |
| 2026-12-31 | Updates | The update button asks the game's own website for its version and, if newer, fetches every file fresh and restarts. `VERSION` in `src/config.js` goes up by one in every change to the app | No service worker or build step is needed, and nothing but the game's own site is contacted |
| 2026-12-31 | Daily limit | Each device has a daily play limit, 20 minutes unless a parent changes it (off, 10, 15, 20, 30 or 45) in the parents section. Only time inside rounds counts. When it runs out the round in progress finishes, then an "all done for today" screen replaces the menus until the next day. A parent can add 10 minutes for today | The owner asked for a daily limit that holds unless a parent unlocks it. It is per device because the game has no accounts |
| 2026-12-31 | Parents | The gear is now a plain tap followed by a times-table question on a number pad, replacing the two-second hold | The same hold did not work on a phone in the owner's other game, and here it guards the update button and the daily limit |
| 2026-12-31 | Computer player | Playing alone, the picker has a level for the computer player: one, two or three stars (easy, medium, hard). Medium is how it played before. The choice is saved on the device. The crab in together mode is not affected | The owner asked to choose how hard the computer player is |
