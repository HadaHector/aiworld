# Probes

A throwaway script that imports real project source directly (no browser, no build step) to
check pure logic - noise formulas, spacing invariants, split math, whatever doesn't need a
rendered frame. Used throughout this project's history to measure before changing a constant and
to verify an invariant (tiling, density, distribution) instead of asserting it.

## Usage

Write a script anywhere convenient - `scripts/probe/scratch.mjs` is a fine default, and is
gitignored so it never needs cleaning up - importing project source the normal, extensionless way:

```js
import { createTreeScatter } from "../../src/world/foliage/treeScatter.ts";
```

Then run it:

```bash
npm run probe -- scripts/probe/scratch.mjs
```

`hook.mjs`/`tsResolve.mjs` are what make the extensionless import above resolve to the real `.ts`
file - Node's own resolver has no notion of it. Everything else here (bake pools, Babylon,
anything DOM/WebGL) is out of reach, same as any Node script; probes are for logic that runs the
same with or without a renderer.

## World content

Anything that generates world needs the content packs (`public/packs`). `loadContent.mjs` reads
and resolves them exactly as the game does:

```js
import { loadContent } from "./loadContent.mjs";
import { createTerrainSampler } from "../../src/world/terrain/terrainSampler.ts";

const world = createTerrainSampler(1337, loadContent());
```

## Running them: by category

The probes are grouped by field (WORKFLOW.md, *Checks*). A worker runs its own; the Assistant
runs the merged branches' fields after a merge, or all of them.

```bash
npm run probes -- --list               # the categories and their probes
npm run probes -- dungeons rules       # those categories (a probe in both runs once)
npm run probes -- all                  # every probe in a category, 3 at a time
npm run probes -- water quests         # single probes by name work too
npm run probes -- all --full           # full mode: the whole sweeps (many minutes)
npm run probes -- dungeons --worklists # also the worklists (probes that fail until their work is built)
npm run probes -- all --jobs=1         # one at a time (about 7.5 minutes; times are each probe alone)
```

The table of categories is at the top of `run.mjs`. A probe file in no category stops the run, so a new
probe gets one. The run takes a machine-wide lock (`aiworld-probe-quick.lock` in the system temp folder), so
two runs never share the CPU. It sets `PROBE_JOBS`, so a probe with a wall-clock check (navigation's search
times) can allow for the shared CPU.

| category | probes |
|---|---|
| features | abandonedCamp, yardShape, featureReach, vale |
| placement | vale, starts, abandonedCamp |
| dungeons | dungeons, navigation, occupants; worklists caves, caveMouths |
| terrain-water | water, riverLevels, mapTiles, vale |
| gameplay | abilities, entities, collision, creatures, occupants, beast, chat, feedback, ambience |
| rules | skillBank, itemLadder, items, progression, quests, npcs, saves, starts |
| art | body, beast, icons, feedback |

Probes that sweep seeds or layouts have a quick default; `--full` (or `PROBE_FULL=1`) gives the whole sweep, e.g.
`npm run probe -- scripts/probe/dungeons.mjs --full`. `mode.mjs` holds the switch (`pick(quick, full)`).

## The probes, timed (2026-12-03)

Seconds, each alone (`--jobs=1`). All 28 in `all` take about 6 minutes one at a time.

| probe | s | proves |
|---|---|---|
| quests | 124 | quest save and restore, quest items, every generated quest well formed, the intro played (1 seed; `INTRO_SEEDS=2,7,8,15` for all four stories) |
| dungeons | 41 | 20 crypt layouts quick (1000 full): every rule, walked on the motor |
| occupants | 27 | feature occupants: dry, reachable, unique, the same every time |
| npcs | 23 | factions load, casts across settlements, standing saved, services refused rightly |
| navigation | 20 | ways in crypts and houses and round things exist and can be walked |
| creatures | 12 | creature rules load, spawn points across the world, the spawner's server state |
| vale | 11 | the start is stable, the land walkable, the groves |
| saves | 10 | saves, stores, a restart finds the character |
| featureReach | 10 | every compound can be walked to |
| water | 10 | waterAt agrees with the ground; no road under water |
| starts | 8 | start sites across seeds, saved characters |
| mapTiles | 8 | map tiles the same twice, marker kinds load |
| collision | 8 | collision maths against slow answers |
| riverLevels | 7 | rivers fall to the sea, fords, bridges |
| abandonedCamp | 7 | its required buildings over seeds, placed in the vale |
| progression | 7 | rules load, saves, what the server refuses and tells |
| entities | 6 | rule refusals, what clients are told |
| chat | 5 | developer commands refused when off, range, rate limit |
| beast | 4 | every beast plan builds and its gaits bake |
| yardShape | 4 | polygon yards: no overlaps, nothing dropped, level |
| items | 4 | wear refusals, belongings, what clients are told |
| feedback | 3 | packs load, ground materials map, broken content refused |
| body | 2 | every race and outfit builds |
| abilities | 2 | skills load, broken ones refused, cast refusals |
| icons | 1 | icon names core uses exist in the pack |
| itemLadder | 1 | every rung of every laddered type, with an icon |
| ambience | 1 | recording files exist, bad data refused |
| skillBank | 1 | every skill is in the bank, class templates load and fit |
| *lairLogin* (on demand) | 358 | the same log-out and log-in in a headless browser: run it when saving or entering a world changes |
| *lairSave* (on demand) | 78 | a character saved in a cave or crypt comes back in it; a lair that is gone (this part fails on the vale since 2026-12-04, not traced) |
| *caves* (worklist) | - | lairs walked to every spot (2 quick); fails until cave navigation (NAVIGATION.md step 6) |
| *caveMouths* (worklist) | 66 | the vale's cave mouths' lairs lay out whole |

The on-demand ones are run by name (`npm run probes -- lairSave`), never by category or `all`.

Not probes: `hook.mjs`, `tsResolve.mjs`, `loadContent.mjs` (the loaders), `mode.mjs`, `run.mjs` (the runner).

## Tools (scripts/tools)

Scripts that print or write, checking nothing; run them with the probe hook (`npm run probe -- scripts/tools/<x>.mjs`).

- `cellwhy.mjs`: why cells are empty, per kind and condition (FEATURES.md, *Why a cell is empty*).
- `music.mjs`: a composed song as tracker text.
- `worldHash.mjs`: a hash of the world's layout and some chunks, to show a refactor changes nothing.
- `duel.mjs` (`npm run duel`): the duel and fit tool, a class against a dummy or a creature against the balance curves (DUEL.md).

## The pruning of 2026-11-25

The quick set went (448 s one at a time), and probes are run by category instead. `roadWater` went into `water`,
`grove` into `vale`, `beastGaits` into `beast` (each pair built the same worlds or plans). `cellwhy` and `music`
moved to `scripts/tools`. `aboveWaterRewire` (a one-off rewrite of the packs, applied) was deleted, and so were
the 140 git-ignored scratch probes of the main checkout, which were mostly one-off printouts or old copies of
committed probes (a zip of them was kept outside the repo); `worldHash` became a tool. The scratch probes that
could one day become checks: compounds (every compound's layout holds), furnish, faceWinding, openEdges, zfight.
Scratch probes are for the moment: delete yours when the work is done, and make a probe of anything worth keeping.
