# Placement by zone (design, for review)

Status: 2026-12-06. Built: step 1 (*Steps*), roads in two stages, and steps 2-4 in a first, lean form (*As built (steps 2-4)*). It replaces "each cell rolls a kind, then looks for
ground" with "each zone reads its ground, then puts kinds where they fit". Decided by the owner: roads in two
stages, main roads before the features (*Roads*).

## Why

- A cell picks a kind before anyone has looked at its ground, so rolls fail and need stand-ins.
- Variety is left to chance: neighbours can roll the same kind, a zone can miss one altogether.
- Cells are numbered as the land grew, so cells near the start win conflicts over room.

## Order

1. Zones, rivers, lakes (as now).
2. Settlements (as now: their number is fine).
3. Main roads, between the settlements.
4. Cell profiles.
5. Features, zone by zone.
6. Tracks, from each feature that wants one to the main roads.
7. Layouts, pads, names.

Zones are small enough to work one at a time: the default world has about 23 zones and 225 land cells, a median of
9 cells a zone (from 1 to 33). The vale is one zone of 13-14 cells (3 default and 8 vale seeds).

## Cell profiles

A 1 km cell is not one kind of ground, so a profile is a short list of **spots**, not one number per cell. Sample
points over the cell (a fixed set from the seed) and keep, for each sort of ground, its best few:

| Spot | Measured |
|---|---|
| Flat | grade and unevenness over a given radius, dry |
| Slope | grade, the rise behind (for a mine or a cave) |
| Waterside | distance to a river or lake, its bank's grade |
| Wooded / open | tree cover round it |

Each spot also carries: distance to the nearest settlement, to the zone's border, to the nearest main road, and
**ease of access** (can a walk at road grade leave it toward that road).

A kind's `site` block says which sort of spot it wants and its limits, as today. Fit is a score from 0 to 1.

## Choosing, per zone

**How much.** The zone's biome gives, per kind, a density (per 10 cells) and optionally a minimum and maximum. The
odd fraction is decided by chance. Quest or progression needs are minimums. Across kinds and settlements they fill about
80% of the cells: **the rest stay empty on purpose.**

**One at a time, in turns.** Order the kinds by how few spots suit them (pickiest first: mine, cave, quarry, then
the camps, then what fits anywhere). Each turn a kind places one, until every kind has its count or no spot suits it.

**Not always the best.** Draw among the spots that suit, weighted by fit squared. A spot with a low fit can still
win, so the same kind does not always sit on the same sort of ground.

**Keeping apart.** As now: one major feature per cell, 300 m between features, 150 m from a settlement's edge. Two
of one kind also prefer to be far apart (their weight falls when one of them is near).

**Made ground.** Only a minimum may raise a mound: if a zone must have a cave and no slope suits. A density above
the minimum is simply not met.

## Roads

Today: places (settlements and features that want roads) are linked by a plan (neighbours, cheapest by length over
importance), then routed one at a time on a 52.5 m grid, later ones reusing earlier ones. Features' circles block
routes. A feature no planned road reaches gets a spur; one with none at all is dropped.

Decided: two stages.

**Main roads (before the features).** The same planning and routing, over the settlements only, on the land alone:
no feature is there to bend round yet. Bridges are planned with them.

**Tracks (after the features).** Each feature that wants a road gets one to the nearest point of the network, as
today's spurs do; later tracks may join earlier ones. A track keeps its junction and the feature's gate clear of
rivers, and keeps off other features' circles. A kind that wants two roads (a lodge, a logging camp) may get a
second, to another point of the network.

**What a feature knows.** The distance to a real road is part of a spot's fit, with limits per kind: a lodge far
from one, a camp within a short track. A feature must keep off the main roads already laid, except a roadside one.

**Roadside kinds** (the inn) are chosen with everything else; their spot is a straight stretch of main road. No
last pass.

**What changes.** Features are no longer ends that carry a road on, so some routes will differ, and quest walking
distances with them. Two main roads that only met by way of a camp will
no longer do so.

### As built (step 1)

- `createRoadPlanner` (`roads/roadNetwork.ts`) lays the main roads; its `connect` adds the tracks after the features.
- Features, cave mouths and mounds read `roads/roadDistance.ts` (settlements count as road, for a world of one):
  a feature keeps its circle and 25 m off a main road, and within 0.8 of its kind's `road.maxLength`; a natural cave
  mouth stays 130 m off.
- **Tracks** (the owner's suggestion): a feature plans a route to each of its 4 nearest settlements in reach, along
  existing roads where it can, and takes the shortest. At the settlement it may use a gate already there or open one on its own side. A kind that takes two roads gets the second too if it is no
  more than 15% longer; a kind that takes one never does. Where no settlement can be routed to, the nearest road.
- **New bridges are costlier for tracks** (`ROAD_NEW_BRIDGE_WEIGHT` 30 against the main roads' 14), both in the
  search and in comparing routes; a bridge already there costs no extra.
- **Roads are known where they are drawn:** the lattice nodes and steps a later route may follow are taken from the
  laid line (`record` in `roadNetwork.ts`), not from the path it was planned on.
- **Tracks look wider for roads to follow:** their search counts the distance still to go at half
  (`ROAD_TRACK_HEURISTIC_WEIGHT`), so neighbouring camps tend to share a track instead of running side by side.
- A switchback is drawn only where the road climbs through the corner (down one leg, up the other); any other
  sharp turn is a plain bend.
- **Abandoned tracks don't grade the ground** (2026-12-05; tracks too until 2026-12-08, when the owner had them graded
  like roads, now that features' roads are mostly tracks): paint and a little wear, the land at its own height, but
  for the approach to a bridge (`RoadClass.ungraded`).
- **A track's level verge** (2026-12-08, the owner): a track levels 1 m more ground either side of its own
  (`RoadClass.levelPadding`, roadField.ts), the painted track no wider.
- A rim gate by a river is turned away from it.
- Inns are still the pass after all roads, until the zone-by-zone choosing.

### As built (steps 2-4, 2026-12-06)

A first form, not the whole design: there is **no separate cell profile**; what a kind finds in a cell is the profile.

- **Zones** are the areas (`primaryAreaId` of each cell). Each has one random stream (`ZONE_SALT`).
- **How much:** only the zone's total is fixed: its open cells (settlement and cave cells are full) times its biome's
  `featureFill` (a share, `[low, high]`, drawn once per zone; default `[0.4, 0.6]` in `defaults.json5`), the odd part by
  chance (2026-12-07, the owner: a set number per biome, not worked out from the odds; `none` is gone). No count per kind:
  the biomes' `odds` only weigh which kinds fill it. Roadside kinds still go after the roads.
- **What fits:** a kind's spots are looked up when it is first drawn: `tryKind` in every open cell whose biome lists it
  (same 24 candidates), giving its best site and a fit (the compound's or quarry's score).
- **Turns, until the total is reached:** the kind furthest behind its share goes next (placed so far, plus a chance part,
  over its weight), so no kind is added again while the others have far fewer, and a kind of small odds waits. It draws
  among its spots that still suit (cell open, 300 m from what is placed), weighted by fit squared, a third as much if
  one of its kind is within 900 m. A kind with no spot left drops out; the others fill its place.
- **Tracks in priority order, with replacement (2026-12-06).** Placement is provisional: `placeFeatures` returns the
  features and a `replace` function. `connect` lays the tracks sorted by road class width (widest first), then by
  distance to the nearest settlement (nearest first). A feature's track is planned first; if none exists, or its new
  stretch to where it first joins a road is over 1.5 times the straight way there plus 60 m (it winds), the feature is
  turned down and `replace` gives another from its zone: the next spot of its kind, failing that another kind's, at most
  3 times; the new one waits its turn in the queue. With none to put there, a winding track is laid anyway, and a feature
  with no track at all is dropped as before. Turned-down features are in `RoadNetwork.turnedDown` and are removed.
- **Yards turn to the road.** A polygon yard (not a sea-facing one) is turned, when its first track is laid, so the flat
  side nearest the gate faces it. A ring yard has nothing to turn, and a gate is found on the ring whatever the polygon is.
- **A compound whose every gate is within the river margin** (corridor 75 m plus 20 m) takes one outside the corridor.
  Its gate may also face the nearest road, not only the settlement; the shorter track is taken.
- **A world always has a settlement** (2026-12-06; replaced by task #18 below): if the roll gave none, or none could be sited, cells whose biome lists
  one are tried in a drawn order until one is. Without one nothing has a road and every feature that wants one is dropped
  (the vale: 3 of 7 seeds, 1234-1240). Not per zone: a zone without one still has none.
- **A fixed yard height** (`site.level`, 2026-12-06): the fishing hamlet's yard is levelled to 3 m over the sea, on ground within 10 m
  of that (the shore edge no higher than 8 m); a jetty's deck is 1.2 m over the water, not at the ground's height, which floated it
  over a steep bank. Hamlets are fewer on cliff coasts (tolerance 5 m: vale seeds 1234-1243: 1, default 4 seeds: 3; at 10 m: 3 and 6).
  A levelled yard may stand on any dry ground (0.5 m up), not only 3 m up as other compounds: a low beach is filled to its level.
- **Biomes that name no features** use `defaults.json5`'s list, which now holds the hamlet (odds 0.3: it is the only kind there
  placed by zone, so its odds alone set the zone's count; at 3 an isles world had 10-19). The isles' beach biomes (palm grove,
  desert, savanna, red bush) had no hamlet at all: their passing coast spots were all outside maquis, the one isles biome listing it.
  Now 0-14 per isles world (seeds 1234-1240) - still many, a count to tune.
- **The vale's coast is bluffs** (its `shoreHills`): over the whole coast on a 20 m grid only 0-5 spots per seed (1234-1238) pass the
  hamlet's checks, ~85% stopped by `levelGap` - the ground 25-45 m back from the water is 14-17 m up even on the lowest tenth of the
  shore. The search is not what misses them; the shore gives none.
- **A kind that looks to the sea** scans 12 ways out from each candidate for the nearest water (not one random way), 400 m,
  so coast cells give candidates: vale seeds 1234-1240 went from 1 hamlet to 6.
- **Mines** with no slope in the zone raise a mound in an open cell for the count they miss.
- **Gone:** the per-cell roll as a placement, and the stand-ins. Settlement and cave cells still come from `rollCellFeatures`.
- **Effect (default world, 4 seeds):** terrain and places about 13 s to 18 s (every kind is looked at in every cell of
  its zone); quarries 201 to 180, fishing hamlets 6 to 11, lodges 35 to 24, mines 3 to 8.
- **Not built:** a debug view of the profiles, `site` blocks scored by sort of ground, ease of access, densities
  and minimums in the biome files. The vale gets what its odds give, not a fixed set.

## What is kept, what goes

- Kept from the branch: mounds (`dungeons/mouthMound.ts`), cave mouths sited before roads, inns by their roads.
- Goes: the per-cell roll, stand-ins, the separate inn pass, `site.share` (replaced by density).
- Unchanged: settlement siting, layouts, pads, how each kind is drawn.

## Risks

- **Every world changes.** Wanted, but saved characters stand in a different world.
- **The vale** is a hand-shaped slice: it should state its counts as minimums.
- **Generation time.** Today about 1.3 s for the vale and 6 s for the default world's terrain and places. Profiles
  sample every cell; I would build step 3 alone first and measure it.
- **Server and chunk workers** each rebuild the world, so profiles and choices must stay deterministic: one random
  stream per zone, so a change in one zone does not ripple into the others (spacing across a border still can).

## Steps

1. **Built.** Roads in two stages, with today's placement: main roads over settlements, then features (kept off them), then
   tracks. Compare routes and quest distances.
2. **Built (lean).** Cell profiles: each kind's best site and fit per cell. No debug view.
3. **Built (lean).** Choosing by zone, with the biomes' odds as densities.
4. **Built.** The roll as placement and the stand-ins are gone; counts above.

## Decided (owner, 2026-12-03)

- **Fullness:** about 20% of land cells empty. Settlement cells count as filled; features fill the rest, and the
  biomes' densities are set to add up to that.
- **Mounds** stay: good to have.
- **Quests and tests do not constrain the design.** A good world makes good, varied quests. No guaranteed features
  for quests, and letter pay and walking distances are not a reason to hold back a change.
- **Cells 300 m, 28 a zone** (2026-12-07, the owner: features too far apart): `CELL_SPACING` 500 -> 300, `CELLS_PER_AREA`
  10 -> 28 (zones stay ~2.5 km^2), the vale 14 -> 30 cells; `MIN_FEATURE_SPACING` 300 -> 150. Everything sized by
  `CELL_SPACING` follows: candidate reach (120 m), the coast's wobble, and rivers, whose length is in cells (the vale's
  are now 1.2-1.8 km).
- **Candidates over the cell's own ground** (2026-12-07, the owner's theory): a cell's candidates were a disc of 0.4 of
  the cell spacing round its site, but a cell on the coast runs out to the shore, often a kilometre past it - vale 1234's
  only good hamlet spots (10 on its whole coast) were 0.5-1.5 km from their cells' sites, never tried. Now `cellRegions`
  gives each cell the land points of a 50 m grid nearest its site, and compounds, mines and quarries draw their
  candidates over those; a sea-facing kind only over the region's coast points. Vale seeds 1234-1240: 2 hamlets (were 0).
  Most vale seeds still have none: their coast has almost no ground low enough (`levelGap`; seed 1235: 1 spot on the
  whole coast, 1240: none) - the shore hills cover 60% of it and the open shore behind is mostly over `BEACH_LAND`.
- **A smaller hamlet, judged over an oval** (2026-12-07, the owner): the vale's beaches are 30-40 m deep before the
  ground climbs, too narrow for a hamlet whose circle reached 60 m inland. Yard radius 12-15 -> 9-12 m, stretched
  2.5-3.2x along the shore, 2-3 huts and one net loft; a sea-facing compound's ground is judged over an oval -
  its `radius` along the shore, its `across` (yard, huts and margin) inland; a levelled yard may have grade 0.3 and
  unevenness 0.2 of its radius. Beach spots passing every check (vale 1235/1236/1238): 0-2 -> 16-31 per seed;
  hamlets in seeds 1234-1240: 2 -> 5. Most of the rest are placed and then dropped by the roads: no track found
  ("none") or only a winding one - for all kinds, not only hamlets (seed 1236: 22 features turned down, all "none").
- **Fewer shore hills in the vale** (2026-12-07, the owner): `shoreHills.coverage` 0.6 -> 0.42, so massifs wall about
  40% of the coast and the beaches between open up. Hamlets in seeds 1234-1238 and 1240: 11 (was 5 over 1234-1240).
  Most hamlets still missing are placed and then dropped by the roads (no good road reached them).
- **A replacement keeps off the roads laid before it** (2026-12-07): a feature put in place of one the roads turned
  down was drawn from its zone's spots without looking at the roads already laid, so one could stand across a road
  (vale seed 16838: a druid grove with a road 9 m from its middle, its standing stone gone). `replace` now gets a
  `clear` test from the planner: the spot must be its footprint + 5 m from every road laid so far.
- **Settlements counted first, then the best ground** (task #18, the owner, 2026-12-08): settlements are no longer a
  cell's roll among the features. Each biome has `settlements` rows - `{ chance, kinds: { kind: weight } }`, each
  row one more settlement with its chance, of a kind drawn by weight - rolled per zone before anything is placed
  (default: 1, 0.7, 0.3, all `settlement`). Then every land cell's 12 candidates are scored, and the settlements are
  claimed in rounds (every zone's first, then every zone's second...), each the best candidate left in its zone
  900 m from every one claimed. A spot that misses a rule (border gap, relief, usable ground) is no longer thrown
  away: it ranks below every spot that passes, least amiss first, measured in full only for a zone that runs out
  of good ones - so every zone with a settlement style has its settlements, on its best ground. The "a world
  always has a settlement" fallback is gone (every zone has one now). A settled cell's own roll gives way.
  Default worlds 1234-1236: master 30-47 settlements, 3-7 zones without one; now 34-49, none without. Vale: 1 ->
  1-3. Siting costs 0.8-1.2 s a default world (was about 0.25 s): every cell is scanned, not only the rolled ones.
  A small settlement or a military outpost (the owner's example) is a new `settlement`-type kind to define.
