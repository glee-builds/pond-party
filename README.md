# Pond Party

Three little games for two players on two devices. One device makes a room and shows four letters. The other taps the same four letters to join. Then pick a game:

- **Paint the pond.** Swim around and color the water.
- **Berry grab.** Eat the berries as they plop in.
- **Lily pad hockey.** Slide the lily pad into the other goal. Each screen shows the whole table, so the players can sit anywhere.

Each game has an occasional lucky surprise: a golden berry worth three, a rainbow bubble that paints a big splash, or a giant lily pad.

A switch in the lobby chooses between playing against each other and playing together against a clumsy computer crab (painting and berries).

No sound, no reading needed, no accounts, no ads.

## Run it on your computer

```
python3 -m http.server 8000
```

Then open http://localhost:8000 in two browser tabs.

## Tests

```
sh tools/test.sh
```

How the code is arranged: `docs/architecture.md`.
