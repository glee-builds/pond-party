# Decisions log

Every project decision, when it was made, and why. When a decision changes, don't delete the old row: mark it as replaced and add a new row explaining what changed and why.

| Date | Area | Decision | Reason |
|---|---|---|---|
| 2026-12-30 | Code | Plain HTML, CSS, JavaScript ES modules. No framework, no build step | Every file stays readable for a beginner |
| 2026-12-30 | Workflow | After the first commit, never commit directly to `main`; every change goes through a branch and a pull request | Gives the owner a review step before anything reaches `main` |
| 2026-12-30 | Game | One app with three short two-player games: paint the pond, berry grab, lily pad hockey | The owner chose these three and asked for one game with a picker |
| 2026-12-30 | Rooms | Two devices join with a four-picture code. Each picture stands for one letter of a four-letter room code | A player who cannot read can join |
| 2026-12-30 | Network | Reuse the Safari Sprint relay (`wss://safari-sprint-relay.glee-builds.workers.dev`). It is the one outside connection this app makes | The relay only passes messages and already accepts pages on glee-builds.github.io, so nothing new needs deploying |
| 2026-12-30 | Pacing | No countdown timers. A round ends when its job is done (pond painted, berries eaten, five goals) | Kids' app rules in `../CLAUDE.md` |
| 2026-12-30 | Sound | None | Owner's preference |
| 2026-12-30 | Testing | Game rules are pure modules tested with a tiny harness in `tests/harness.js` that runs under Node or macOS `jsc` | The owner's Mac has no Node.js; `jsc` is built in |
