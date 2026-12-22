# Last Block

A top-down zombie base builder that keeps earning while you are away. By day your survivors work and you place buildings, walls and turrets on a grid. By night a horde tests the layout. When you hit a wall, evacuate, keep your perks and one survivor, and rebuild faster.

It runs in the browser on phones and PCs. No engine, backend, runtime dependencies or external assets: the art is drawn in code and the sound is synthesised.

## Run it

Needs Node 22.12 or later.

```
npm install
npm run dev        # development server, prints a local address
npm run build      # type-check, then build into dist/
npm run preview    # serve the built version
npm test           # unit tests and the balance bot (about 5 seconds)
npm run balance    # the bot only; refreshes the table below
```

To play on your phone while developing, run `npm run dev -- --host` and open the network address it prints.

## Put it online

`npm run build` leaves a complete static site in `dist/`. Upload that folder to any static host. All paths are relative, so it also works in a subfolder, such as a GitHub Pages project site. There is nothing to configure on the server.

This repository deploys itself: every push to `main` runs the tests, builds and publishes to GitHub Pages (`.github/workflows/pages.yml`). It needs Settings, Pages, Source set to "GitHub Actions" once.

Saves live in the browser's `localStorage`, so they belong to one address on one device. Menu, then "Copy save as text", moves a game elsewhere.

## Controls

| | Phone | PC |
|---|---|---|
| Build | tap a card, tap a tile | click, or keys 1 to 0 |
| Walls and spikes | drag to paint | drag to paint |
| Look around | drag, pinch | drag, scroll, arrow keys, + and - |
| Building options | tap it | click it |
| Start night, or aim the airstrike | button | N |
| Repair everything | button | R |
| Pause | button | Space |
| Cancel | Done | Esc or right click |

## Change the balance

Every number is in [`src/config.ts`](src/config.ts): costs, output, zombies, horde growth, rewards, perks and offline rules. Edit it, then run `npm run balance`. The test fails if the pacing leaves its targets, and names the one that slipped.

The numbers that move the pacing most:

| Number | Effect |
|---|---|
| `HORDE.growth` | How fast zombies get tougher. The main control for when the first loss comes. |
| `BUILDINGS.scrapyard.output` | Speed of the whole economy |
| `REWARD.scrapBase`, `scrapGrowth` | What a held night pays |
| `DAY.length`, `DAY.skipBonus` | Length of a day, and how attractive skipping it is |
| `LOSS.mercy`, `lossShare` | How quickly a lost night becomes winnable |
| `PATH.solidBase`, `hpPerTile` | How far zombies walk to avoid chewing through a wall |
| `PRESTIGE.divisor`, `perLegacy` | Size and strength of the evacuation payout |

If you change the shape of the save in `src/state.ts`, raise the version in `src/save.ts` and add a migration beside the existing one.

## Balance results

A headless bot plays ten seeds in real game rules. It builds a walled ring with one gap, keeps people fed and employed, and buys what pays back best. It then evacuates and plays a second run.

| Target | Goal | Bot median |
|---|---|---|
| Night 1 cleared | under 3 min | 2.2 min |
| Night 5 cleared | about 12 min | 10.9 min |
| First loss | nights 10 to 14 | night 14 |
| Night 15 cleared | 45 to 70 min | 48.5 min |
| Second run to night 15 | at least 35% faster | 43% faster |
| Longest wait for something to buy, first 20 min | about 60 s | 63 s in the worst seed |

Times are minutes of game time at 1x speed.

<!-- balance -->
| Seed | Night 1 (min) | Night 5 | Night 10 | First loss (night) | Losses | Night 15 | Run 2, night 15 | Faster | Longest wait (s) |
|---|---|---|---|---|---|---|---|---|---|
| 1000 | 2.0 | 11.0 | 22.8 | 14 | 2 | 43.7 | 29.8 | 32% | 33 |
| 1077 | 2.1 | 11.5 | 26.7 | 10 | 7 | 58.6 | 33.2 | 43% | 36 |
| 1154 | 2.2 | 11.3 | 24.9 | 14 | 7 | 57.8 | 29.8 | 48% | 40 |
| 1231 | 1.9 | 10.3 | 26.0 | 10 | 13 | 76.0 | 33.1 | 57% | 34 |
| 1308 | 2.2 | 10.6 | 22.9 | 15 | 3 | 45.1 | 28.7 | 36% | 35 |
| 1385 | 2.2 | 10.7 | 22.6 | 15 | 3 | 49.0 | 28.1 | 43% | 39 |
| 1462 | 2.2 | 10.2 | 21.9 | 14 | 2 | 45.8 | 26.3 | 43% | 63 |
| 1539 | 2.2 | 11.2 | 22.7 | 14 | 3 | 48.0 | 35.5 | 26% | 30 |
| 1616 | 2.2 | 10.3 | 24.7 | 10 | 4 | 47.8 | 34.1 | 29% | 61 |
| 1693 | 2.2 | 12.1 | 24.4 | 14 | 5 | 55.6 | 26.3 | 53% | 62 |
| **Median** | 2.2 | 10.9 | 23.7 | 14 | 3.5 | 48.5 | 29.8 | 43% | 63 max |

Payout for night 15: 8 Legacy
<!-- /balance -->

Two other sets of ten seeds also met every target, with medians for night 15 of 48.6 and 53.2 minutes. The spread is wide: unlucky seeds take about 80 minutes. The bot never redesigns its base after a loss, so a person who does should recover sooner.

## Performance

Measured with 150 zombies (one of them a boss) and 65 buildings at night, in headless Chromium **without a graphics card**:

| | Frame rate | Drawing code per frame | One simulation step |
|---|---|---|---|
| 1440 x 900 | 60 fps | 1.4 ms | 0.1 ms |
| 390 x 844, processor slowed 4x | 43 fps, after lowering its resolution | 5.4 ms | 0.3 to 0.8 ms |

The map lowers its own resolution when frames take too long, and undoes the step if that did not help. Without it, the slowed phone setup ran at 14 fps. **It has not been tried on a physical phone.** Real phones have a graphics chip, which this setup lacked, so expect better, but check on yours.

## How it is put together

```
src/config.ts   every tunable number
src/state.ts    types, new game, derived numbers
src/sim/        the game rules: pure, seeded, 20 fixed steps a second, no browser code
src/render/     canvas drawing, camera, effects
src/ui/         panels, input, sound, tutorial
src/save.ts     versioned save, backup, export and import
tests/          unit tests, the bot and its pacing test
```

The simulation reports what happened through a small event list. Drawing and sound read that and never change the game. All zombies share one flow field, recomputed when buildings change.

## Decisions

### Numbers changed from the design to reach the pacing

- **Hordes** toughen by 16% a night, not 12%. Zombies walk slower and arrive over a shorter time, so a long route is worth building.
- **Walls** have 300 HP and **spikes** do 10 damage a second. In a test over 12 seeds, a spiked maze with 6 guns beats an open base with 9.
- **Scrapyards** make 0.6 scrap/s per worker, and nights pay 45 x 1.15^night.
- **Legacy** is floor((best night / 3.7)^1.5) and each point ever earned adds 5% production. Night 15 pays 8.

### Rules added or settled where the design was silent

- **The HQ shoots.** It has a small gun, and can be upgraded for more HP, storage and beds.
- **Starting the night early** pays 35% of what the rest of the day would have made.
- **People without a job scavenge** a little scrap, so nobody is stuck at zero.
- **After losing a night** every scrapyard and farm reopens for free, you get salvage for the zombies you stopped, and the retried horde has 10% less HP per straight loss, down to half. Without the free reopening, a base that lost its best scrapyard could stay stuck on one night for good.
- **Upgrades compound:** each level multiplies output, HP or damage by 1.35.
- **Repairs** cost up to 15% of what was spent on a building.
- **Long nights:** after 150 seconds the horde hits steadily harder, so repairs cannot stall a night forever.
- **Four bosses** rotate: one summons, one charges, one stuns turrets, one heals.
- **Achievements** add 1% production each.
- **Offline time** counts from 10 seconds, and the card appears after a minute. Food eaten while away never takes you below what you had.
- **Walls and spikes** stay selected while you paint. Other buildings are placed one at a time.
- **While a card is open** the game stands still.
