# Features

Ideas for what a cell (about 1 km across) can hold besides its land. Each zone draws its features from
its biomes' `features` lists (PLACEMENT.md); today that is a settlement or a quarry. This is a
brainstorm, not yet a plan: a pool to pick from, weighed so the cheap, striking ones go first.

## Limits

- **Technology up to the first muskets**, around 1550. Water and wind mills, blast furnaces,
  printing, bastion forts and powder mills are in. Steam, rails and rifling are out.
- **Mostly made by people.** Magic is a flavour on top of that: towers, circles, shrines, odd
  stones. It is not a second world.
- **Every feature has a state.** The same kind can be brand new, worked, worn, abandoned, ruined or
  overgrown (see Cross-cutting). A ruin is usually a state of a feature, not a kind of its own.
  Only the truly ancient kinds below are ruins by nature.

## How to read the tables

| Column | Meaning |
|---|---|
| Size | **S** one building or so, under 30 m · **M** a compound, 30-80 m · **L** 80-200 m · **XL** most of the cell |
| Sits on | What ground it looks for in its cell, as the quarry looks for a hillside |
| Best in | The biomes it fits best (families in brackets mean the whole family) |
| Needs | The engine pieces it waits on, numbered as in [Engine pieces](#engine-pieces). "-" means it can be built now from content alone |
| Fun | How much it changes a walk through the world, 1-5 |
| Cost | Work to build, 1-5 |

## Residential

| Feature | Size | Sits on | Best in | Needs | Fun | Cost |
|---|---|---|---|---|---|---|
| Hermit's hut / woodsman's cabin | S | a clearing, a ledge | (Woodland), cloud forest, windswept fell | 1 | 2 | 1 |
| Homestead / croft: house, barn, yard, a field or two (first pass built, one field: `features/homestead.json5`, a `lane` compound - see *Homestead* below) | M | gentle ground | meadow, autumn wood, frost steppe, heather moor | 1, 5 | 3 | 2 |
| Manor with walled gardens and an avenue | L | a gentle rise | meadow, bluebell wood, maquis | 1, 4, 5 | 4 | 4 |
| Hunting lodge | S-M | wood edge | snowy taiga, autumn wood, bluebell wood | 1, 3 | 2 | 2 |
| Nomad camp: yurts or tents, corrals, a fire | M | flat open ground | frost steppe, savanna, sand sea, polar desert | 1, 3, 7 | 4 | 3 |
| Stilt village: huts on posts, boardwalks | L | the water's edge | cypress bayou, reed marsh, palm grove | 6, new style | 5 | 4 |
| Cliff dwellings: rooms built into a rock face | M | a cliff, a butte's flank | red bush, rocky desert, desert range | 4 (cut), new style | 5 | 4 |
| Tree platforms: huts in the crowns, rope bridges | M | tall trees | rainforest, cloud forest | new: trees as anchors | 5 | 5 |

## Primary: farming, herding, gathering, extraction

| Feature | Size | Sits on | Best in | Needs | Fun | Cost |
|---|---|---|---|---|---|---|
| Field farm: strips of crops, hedges or drystone walls (built, task #23) | L | flat, gentle | meadow, frost steppe, autumn wood | 5 | 3 | 3 |
| Terraced fields: rice, tea, vines | L | a valley side | cloud forest, maquis, green alps | 4 (terrace), 5 | 5 | 4 |
| Vineyard with a press house | M-L | a sunny slope | maquis, sage hills | 1, 5 | 3 | 3 |
| Olive grove / orchard in rows, with a press | M-L | gentle | maquis, meadow, autumn wood | 1, 5 | 3 | 2 |
| Date garden at an oasis | M | water in the desert | sand sea, rocky desert | 6 | 4 | 2 |
| Sheepfold and shepherd's bothy, drystone walls | M | open slope | heather moor, windswept fell, alpine meadow | 1, 5 | 3 | 2 |
| Alpine summer pasture (shieling): huts, a cheese hut, a stone byre | M | a high shelf | alpine meadow, green alps | 1 | 3 | 2 |
| Ranch / cattle corrals and a water trough | M | open flat | savanna, red bush, sage hills | 1, 3 | 3 | 2 |
| Apiary: skeps or hives on a bench | S | a flowery slope | meadow, heather moor, maquis | 3 | 2 | 1 |
| Logging camp: stumps, log piles, bunkhouse | M | dense wood | snowy taiga, autumn wood, bluebell wood | 1, 3, clearing as stumps | 4 | 2 |
| Abandoned logging camp: the same camp given up - roofs sagging, the yard greening, the felling grown back with birch and rowan, logs rotting where they lay, no fire or lamp | M | dense wood | snowy taiga, autumn wood, bluebell wood | the camp's own kind, own buildings and props (not a general condition) | 5 | 3 |
| Charcoal burners: smoking earth mounds, wood stacks (built with the lime kiln as one site: `features/charcoalBurners.json5` - see *Charcoal and lime burners* below) | S-M | in the wood | bluebell wood, autumn wood | 3, 4 (mounds), 9 (smoke) | 4 | done |
| Quarry (exists) | M | a hillside | maquis, heather moor, windswept fell | - | 3 | done |
| Mine: an adit in the hill, spoil heaps, a winch house, ore carts | M | a hillside | (Mountains), windswept fell, desert range | 4 (adit: the quarry cut plus a hole) | 4 | 3 |
| Open-pit / placer gold workings, sluices along a stream | M | a stream | desert range, red bush, alpine meadow | 4, 6 | 3 | 3 |
| Salt works: evaporation pans, salt heaps, a store | L | dead flat | salt flat, palm grove (sea salt) | 4 (pans), 5 | 4 | 2 |
| Peat cuttings: cut banks, drying stacks | M | bog | heather moor, frozen bog | 4 (cut banks), 3 | 3 | 2 |
| Ice house and ice-cutting on the pools | S | frozen pools | frozen bog, snowy taiga | 6 | 2 | 2 |
| Fishing hamlet: jetty, drying racks, upturned boats (first pass built: `features/fishingHamlet.json5`, a `ring` compound - fisher's huts, net lofts, boats, net and fish racks, pot stacks; jetty and mooring posts built as props. Sited on the open sea's coast (`site.nearSea`), in the lists of every biome that has one (odds 3; in the default list, for biomes naming none, odds 0.3; no path down to the water; sited only on a low coast: its yard levelled to 3 m over the sea (`site.level`) on ground within 10 m of that, the jetty decks 1.2 m over the water - 3 in 10 vale seeds, 6 hamlets over 4 default ones); jetties, mooring posts and boats built on the `shore`/`beach` anchors; `afloat` still waits. The seed of a seashore settlement style) | M | shore, river | palm grove, reed marsh, frost steppe coast | 1, 3, 6 | 4 | 3 |
| Fish weirs and eel traps across a channel | S | channels | reed marsh, cypress bayou | 6 | 2 | 1 |
| Reed cutters: bundles, a drying floor | S | reeds | reed marsh | 3 | 2 | 1 |
| Trapper's camp: hides on frames, a cache on posts | S | wood edge | snowy taiga, frost steppe, frozen bog | 3 | 3 | 1 |
| Clay pit and brick kiln | M | river bank | meadow, reed marsh, savanna | 4, 9 | 2 | 2 |

## Secondary: making things

| Feature | Size | Sits on | Best in | Needs | Fun | Cost |
|---|---|---|---|---|---|---|
| Watermill with a mill pond and race | S-M | a river | meadow, bluebell wood, autumn wood, green alps | 6, 9 (wheel) | 4 | 3 |
| Windmill (post or tower mill) | S | a rise, open ground | meadow, frost steppe, heather moor, sage hills | 7 (round), 9 (sails) | 4 | 3 |
| Sawmill with a water-driven saw, plank stacks | M | a river in the wood | snowy taiga, autumn wood | 6, 3 | 3 | 3 |
| Bloomery / smelter and forge by a mine | M | near a mine | desert range, windswept fell, green alps | 1, 9 | 3 | 3 |
| Lime kiln: stone kilns built into a bank (first pass built freestanding, a ramp up its back, in the charcoal burners' site - see *Charcoal and lime burners* below; not yet into a bank, nor a site of its own) | S | a bank | maquis (limestone), heather moor | 4, 9 | 2 | 2 |
| Pottery with kilns and a drying yard | S-M | clay, a river | maquis, red bush, savanna | 1, 3, 9 | 2 | 2 |
| Tannery with dye and soaking pits | M | downstream of a town | reed marsh, meadow | 1, 6 | 2 | 2 |
| Dye works: colourful vats and cloth drying on frames | M | a river | maquis, rainforest | 1, 3, 6 | 4 | 2 |
| Glassworks: a cone furnace by the sand | S-M | sand, wood nearby | sand sea edge, palm grove | 7, 9 | 3 | 3 |
| Shipyard: a hull on the slip, timber stacks | M | a shore | palm grove, cypress bayou | 6, 3 | 5 | 4 |
| Rope walk: one very long, low shed | M | long flat ground | meadow, reed marsh | 1 | 2 | 1 |
| Powder mill: small, scattered sheds with blast banks | M | an out-of-the-way valley | green alps, sage hills | 1, 4 (banks) | 3 | 2 |
| Brewery / winery / distillery | S-M | water | meadow, maquis, heather moor | 1 | 2 | 2 |

## Service: trade, travel, faith, rule

| Feature | Size | Sits on | Best in | Needs | Fun | Cost |
|---|---|---|---|---|---|---|
| Coaching inn / waystation with stables (first pass built: `features/coachingInn.json5`, a `roadside` compound; what is left in designers/coaching-inn.md) | M | on a road | any with roads | 1 | 3 | 1 |
| Caravanserai: a walled courtyard inn with a well | M | on a desert road | sand sea, rocky desert, salt flat, red bush | 1, new style | 5 | 3 |
| Trading post / fur factory, palisaded | M | a river in the wild | snowy taiga, frost steppe | 1, 6 | 3 | 2 |
| Crossroads market: stalls, carts, a market cross | M | a road junction | meadow, maquis, savanna | 3 | 3 | 2 |
| Toll house and bridge / ferry | S | a road on a river | any with rivers | 6 | 3 | 2 |
| Mountain hospice / refuge at a pass | M | a saddle | green alps, alpine meadow, ice peaks | 1 | 4 | 2 |
| Monastery / abbey with cloister, garden, fishponds | L | a quiet valley or a crag top | green alps, cloud forest, bluebell wood, heather moor | 1, 5 | 5 | 4 |
| Hermitage: cells cut in a cliff, a ladder | S | a cliff | rocky desert, red bush, cloud forest | 4 | 4 | 2 |
| Wayside shrine / cross / cairn | S | a road, a summit | any | - | 2 | 1 |
| Pilgrim church on a summit | S | a peak | windswept fell, green alps | - | 3 | 1 |
| Graveyard / necropolis: tombs, mausolea - **first pass: the churchyard** (`features/cemetery.json5`: chapel, crypt, graves in rows by age, drystone wall, lychgate); other faiths as kinds of their own (designers/cemetery-faiths.md) | M | a gentle slope | autumn wood, maquis, sage hills | 3 | 3 | 2 |
| Bathhouse at a hot spring, steaming pools | M | a valley | green alps, ice peaks, polar desert | 6, 9 (steam) | 4 | 3 |
| Lighthouse | S | a headland | palm grove, frost steppe coast | 7 | 4 | 2 |
| Border post / customs house | S | a road at a biome's edge | any | 1 | 2 | 1 |

## Military

| Feature | Size | Sits on | Best in | Needs | Fun | Cost |
|---|---|---|---|---|---|---|
| Watchtower | S | a hilltop, a ridge | any with relief | 7 (or square) | 3 | 1 |
| Beacon chain: fire baskets on hilltops in sight of each other | S, many | hilltops | heather moor, windswept fell, frost steppe | 8 | 4 | 2 |
| Palisade fort / frontier stockade | M | a rise in the wood | snowy taiga, bluebell wood, savanna | 1, 4 (ditch) | 4 | 2 |
| Motte and bailey | M | flat ground, a river | meadow, autumn wood | 4 (mound, ditch), 1 | 4 | 2 |
| Stone castle: curtain wall, towers, keep | L | a crag, a hill | (Highlands), maquis, green alps | 1, 4, 7, new: wall generator | 5 | 5 |
| Bastion fort (star fort): low angled walls, a moat | L | flat or gentle | meadow, frost steppe, palm grove coast | 4 (earthworks), new: wall generator | 5 | 4 |
| Iron Age hillfort: ring banks and ditches, a gate | L | a round hilltop | heather moor, windswept fell, sage hills | 4 (rings) | 4 | 2 |
| Desert ksar / kasbah: mud-brick walls, towers | L | a rise over the flat | rocky desert, sand sea, red bush | new style | 5 | 4 |
| Army camp: rows of tents, picket lines, an earthwork | L | flat | frost steppe, savanna, meadow | 1, 3, 4 | 4 | 3 |
| Siege lines round a castle or town | XL | round another feature | any | 4, two features in one cell | 5 | 5 |
| Old battlefield: earthworks, wrecked carts, a grave mound | L | open ground | meadow, frost steppe, heather moor | 3, 4 | 3 | 2 |
| Pass gatehouse / wall across a valley | M | a valley's narrowest point | green alps, desert range | 4, wall generator | 5 | 3 |
| Coastal battery / sea fort | M | a headland | palm grove | 6, 7 | 3 | 3 |
| Bandit hideout: a camp in a ravine, lookouts (first pass built: `features/banditCamp.json5`, a `ring` compound of tents - see *Bandit camp and tents* below; in most biomes; not yet in a ravine) | M | hidden ground | bluebell wood, maquis, red bush | 3 | 4 | 2 |

## Magical

| Feature | Size | Sits on | Best in | Needs | Fun | Cost |
|---|---|---|---|---|---|---|
| Wizard's tower, alone, crooked, too tall | S | a crag, an island | any; best somewhere strange: ice peaks, salt flat, cypress bayou | 7 | 5 | 2 |
| Stone circle / henge | S-M | a high, open, round top | heather moor, windswept fell, meadow, frost steppe | 7 (ring layout) | 4 | 1 |
| Druid grove: a ring of huge old trees round a stone | M | a wood | bluebell wood, autumn wood | new tree kind (ancient) | 4 | 2 |
| Witch's hut: on legs, among dead trees, hung with charms | S | the wettest ground | cypress bayou, frozen bog, reed marsh | 3 | 5 | 2 |
| Alchemist's workshop: retorts, a furnace, odd smoke | S | anywhere quiet | maquis, autumn wood | 1, 9 (coloured smoke) | 3 | 2 |
| Mage academy: a college of towers and courtyards | XL | a plateau | green alps, cloud forest | 1, 7, wall generator | 5 | 5 |
| Observatory: domes, a tower, sight lines cut in the hill | M | a high, dry summit | desert range, polar desert, alpine meadow | 7 | 4 | 3 |
| Crystal mine: glowing crystals in the cuts and spoil | M | a hillside | ice peaks, cloud forest, polar desert | 4, 9 (glow), new rock kind | 5 | 3 |
| Ley nexus: stones hanging in the air over a scar | M | anywhere | salt flat, heather moor | 9 (float, glow) | 5 | 3 |
| Waygate: a lone carved arch, lit | S | a hilltop, a crossroads | any | 9 | 4 | 1 |
| Blighted ground: grey, dead trees, a broken altar at its heart | L | anywhere | autumn wood, bluebell wood, savanna | ground and tint rules by distance | 4 | 2 |
| Spirit spring: a pool, offerings, ribbons in the trees | S | a spring, a stream head | cloud forest, bluebell wood, alpine meadow | 6, 3 | 3 | 1 |
| Frozen palace: a castle sealed in ice | L | a glacier | ice peaks | castle, ice materials | 5 | 5 |

## Ancient by nature

These are ruins in every roll. Their age is the point.

| Feature | Size | Sits on | Best in | Needs | Fun | Cost |
|---|---|---|---|---|---|---|
| Barrow / tumulus field, a dolmen | S-M | a ridge | heather moor, windswept fell, frost steppe | 4 (mounds) | 3 | 1 |
| Ruined city of columns and terraces | L | a hillside | maquis, sage hills | 2, 4 | 5 | 4 |
| Aqueduct: arches striding across a valley | L, linear | a valley | maquis, sage hills, rocky desert | 8 | 5 | 4 |
| Jungle step-temple swallowed by roots and vines | L | a rise in the forest | rainforest, cloud forest | 2, 4 (steps) | 5 | 3 |
| Sunken village: roofs and posts out of the water | M | water | cypress bayou, reed marsh | 2, 6 | 4 | 2 |
| Buried city: tower tops and arches out of the dunes | L | dunes | sand sea | 2 | 5 | 2 |
| Fallen colossus: a giant statue in pieces, half buried | M | open ground | rocky desert, salt flat, savanna, polar desert | new: sculpted mesh | 5 | 3 |
| Stranded ship on a dead sea's bed | S | the flat | salt flat, polar desert | ship model | 5 | 3 |
| Rock-cut tombs / facade temple in a cliff | M | a cliff | red bush, rocky desert, desert range | 4 | 5 | 3 |
| Old road: paving, milestones, a broken bridge | L, linear | crosses the cell | maquis, meadow | 8 | 3 | 3 |

## Biomes and what suits them

For each biome, the features that would make it read as itself. These are its likely `features`
odds, heaviest first.

| Biome | Signature | Also | Ruins that fit |
|---|---|---|---|
| Flower meadow | field farm, watermill, windmill, homestead | manor, apiary, coaching inn, motte | old battlefield, stone circle |
| Golden savanna | ranch, nomad camp, palisade fort | crossroads market, clay pit, army camp | fallen colossus, blighted ground |
| Frost steppe | nomad camp, windmill, trapper's camp | army camp, bastion fort, trading post | barrows, stone circle, battlefield |
| Bluebell wood | charcoal burners, druid grove, hunting lodge | watermill, monastery, bandit hideout | overgrown manor, blighted ground |
| Autumn wood | logging camp, sawmill, hunting lodge | graveyard, alchemist, motte | blighted ground, overgrown chapel |
| Snowy taiga | logging camp, trapper's camp, stockade | trading post, ice house | abandoned fort |
| Rainforest | jungle step-temple, tree platforms | dye works, spirit spring | overgrown temple (signature) |
| Palm grove | fishing hamlet, shipyard, salt works | lighthouse, coastal battery, glassworks | wreck on the beach |
| Cloud forest | terraced fields, monastery on a crag | hermitage, crystal mine, mage academy | step-temple in the mist |
| Reed marsh | stilt village, fish weirs, reed cutters | tannery, rope walk | sunken village |
| Cypress bayou | stilt village, witch's hut | shipyard, fish weirs | sunken village |
| Frozen bog | peat cuttings, ice house, witch's hut | trapper's camp | sunken causeway, bog bodies' barrow |
| Maquis | vineyard, olive press, lime kiln, stone village (exists) | castle on a crag, quarry (exists), pottery | columned ruins, aqueduct, old road |
| Red bush | cliff dwellings, ranch, ksar | pottery, bandit hideout, placer gold | rock-cut tombs |
| Sage hills | sheepfold, windmill, vineyard | hillfort, powder mill, graveyard | aqueduct, columned ruins |
| Salt flat | salt works, caravanserai | ley nexus, wizard's tower | stranded ship, fallen colossus |
| Polar desert | observatory, nomad camp | crystal mine, bathhouse at a hot spring | stranded ship, fallen colossus |
| Sand sea | caravanserai, date garden, ksar | nomad camp, glassworks | buried city (signature) |
| Rocky desert | cliff dwellings, ksar, caravanserai | hermitage, observatory | rock-cut tombs, fallen colossus, aqueduct |
| Heather moor | sheepfold, peat cuttings, beacon chain | castle, monastery, lime kiln | stone circle, barrows, hillfort |
| Alpine meadow | shieling, mountain hospice | apiary, placer gold, spirit spring | - |
| Windswept fell | sheepfold, beacon chain, mine | pilgrim church, hermit's hut | hillfort, barrows, stone circle |
| Green alps | shieling, mountain hospice, pass gatehouse, mine | monastery, sawmill, mage academy, powder mill | abandoned mine |
| Ice peaks | mountain hospice, crystal mine | wizard's tower, bathhouse at a hot spring | frozen palace |
| Desert range | mine and smelter, observatory | placer gold, pass gatehouse | rock-cut tombs, abandoned mine |

## Cross-cutting

Any feature should be able to roll these, the way any biome rolls snow and relief.

| Parameter | What it does |
|---|---|
| **Condition** | new · worked · worn · abandoned · ruined · overgrown. Drives roof gaps, fallen walls, moss and dirt tints, rubble props, missing doors, and how far the foliage comes back into the clearing. Feeds the house generator as a decay amount. |
| **Style** | Whose it is: today's timber, stone and market-town styles, plus new ones the biomes want: **adobe** (deserts, red bush), **log** (taiga, steppe), **stilt and thatch** (wetlands, palm grove), **hide and felt** (nomads). The same feature kind in another biome's style is free variety. |
| **Size tier** | Like settlements' hamlet / village / town: a lone watchtower or a fortified line, a croft or an estate. |
| **Clearing** | Exists for features. Ruins get a smaller one, or one that is growing back. |

## Engine pieces

What the features above keep asking for, roughly by how much each unlocks.

1. **Compound layout.** A few buildings round a yard, a fence or wall about it, a gate toward the
   road, with no streets. Most residential, farming, industry, service and military kinds are
   this. The house generator and settlement placement already do most of the work.
2. **Condition / decay.** One number per feature, fed to the building generator and the props.
   Every kind gets a ruin twice over, for a single piece of work.
3. **Props.** Small authored meshes scattered by rules: barrels, crates, carts, log and plank
   stacks, hay ricks, fences, tents, hides on frames, boats, rubble. Needed almost everywhere.
4. **Terrain stamps beyond the quarry's cut**: a level pad; a mound (motte, barrow, charcoal
   heap); ring ditches and banks (hillforts, forts); terraces down a slope; a pit (clay, open
   mine); an adit (the quarry face with a hole); a pan or pond held level (salt works, mill pond).
5. **Fields.** Crop materials (wheat, barley, vines in rows, rice paddies, tea), field shapes split
   off the clearing, and boundaries between them: hedges, drystone walls, ditches.
6. **Waterside placement.** Find a river bank, a shore or a pool edge in the cell and face the
   feature to it. Mills, jetties, stilts, weirs and bridges all need it.
7. **Round and tall shapes.** Towers, windmills, yurts, lighthouses, and ring layouts (stone
   circles). Houses today are built from rectangular masses.
8. **Linear features.** Walls, aqueducts, beacon chains and old roads, which cross cells. This is
   the heaviest piece, and should come last. Its small form is in: line props (a rail fence, a
   drystone wall) laid along a run of ground, round a compound as its `boundary`.
9. **Effects.** Smoke (kilns, charcoal, chimneys), steam (hot springs), turning wheels and sails,
   glow and floating stones for magic. Chimney smoke first: a thin plume from the chimneys of
   buildings people live in (none from a shed or an empty house - its absence is a clue too), bent
   by the weather's wind and pressed down in rain, kept thin and short so every camp and village
   does not become a landmark from every hill.

## A possible first slice

The kinds that need the fewest new pieces, but that make the world feel lived-in quickly:

1. **Watchtower, wayside shrine, stone circle, waygate, barrows.** Single objects or rings on a
   hilltop, so they are mostly placement. They also prove "find a summit" placement.
2. **Compound layout** (piece 1), then the **homestead, logging camp, sheepfold, coaching inn and
   shieling**. Five biome families get something at once.
3. **Condition** (piece 2), which turns every kind above into an abandoned or ruined variant too.
4. **Mine** (the quarry's cut plus an adit), then **props** (piece 3).
5. After that, pick by biome: whichever family still feels emptiest gets its signature feature
   (caravanserai, stilt village, cliff dwellings, step-temple).

## What "done" means

A feature kind is finished when it clears all of these, the way each zone was finished before the
next one was started:

1. **Placement**: it finds ground that suits it in its cell. If nothing suits, the cell is left
   empty rather than given a bad fit. It keeps clear of roads, settlements and water.
2. **Ground**: the ground is shaped under it (levelled, cut or built up), painted with its own
   material, and cleared of plants round it. It gets a track to the road where one makes sense.
3. **Buildings and objects**: each is made by a generator from JSON5, in the biome's style, with a
   far level of detail and collision.
4. **Props**: enough small things that it looks used. No bare buildings on bare ground.
5. **Variety**: sizes and choices rolled per site, so two never look alike. Condition, once that
   exists.
6. **Biomes**: it is listed with odds in every biome it suits, and checked by walking through each
   of them.
7. **Workbench**: it can be previewed on its own, with every rolled option.
8. **Probe**: a Node check that placement and the ground shaping hold across many seeds.
9. **Map and teleport**: it shows on the debug map and can be teleported to.
10. **Load time**: measured, so startup stays fast.

## First: the logging camp

A camp working a stand of timber. Its parts:

- a bunkhouse and a saw shed round a trodden yard;
- logs stacked by length, a chopping block;
- a cut-over clearing of stumps all round, a few felled trunks still lying in it;
- its roads (one to the village, maybe one on to a sawmill), and a skid trail out into the felling.

It goes in the snowy taiga, the autumn wood and the bluebell wood. It is the first compound, so most
of the work is the general pieces, built properly once and then reused:

- features as places in the road network;
- the compound layout, with several entrances;
- props;
- the stumps;
- a ground stamp;
- a feature preview in the workbench.

### 1. Roads between places

Features are nearly as important to the roads as settlements. They are not hung off a road that
was laid between two villages.

**Today.** The network is planned over settlements only (roads/roadNetwork.ts):

1. A Delaunay triangulation gives the candidate pairs, dropping any longer than 5 km.
2. Shortest first, a spanning forest is taken, plus the shortest quarter of the leftovers for
   loops.
3. Each link is built shortest first: gates on both rims, an A* route (cheaper where a road
   already runs, so trunks are shared), then shaping and a graded height profile.
4. Access and rescue passes follow.
5. Last, each feature gets a dead-end spur to the nearest road.

**Places.** The plan is made over **places** instead: every settlement, and every feature whose
kind wants a road. Each place has:

| Field | Settlement | Feature (from its kind's `road` block) |
|---|---|---|
| position, radius | as now | its site and footprint |
| `importance` | by tier: town > village > hamlet | e.g. coaching inn about a village, logging camp about a hamlet, quarry below that |
| `links` (fewest, most) | at least 1, no limit | inn [2, 4] (never a dead end), camp [1, 2], quarry [1, 1] |
| gates | chosen while building, as now | the same: on its rim, facing the place each road goes to |
| `wants` | - | kinds it links to by preference: a mine to a smelter, a camp to a sawmill or a town, a summer pasture to the village under it |

**The plan, changed:**

1. **Candidates:** Delaunay over all places.
2. **Skeleton:** the spanning forest, shortest first, with each length divided by its ends'
   importance. Important places join first and most directly, and small ones hang off them.
3. **Link counts:** a place short of its fewest links takes its best remaining candidates. A place
   at its most takes no more.
4. **Loops:** still added, but preferring important pairs, so they form between towns and inns,
   not between two quarries.
5. **Wants:** a feature's wanted kinds cost less, so roads go somewhere that means something.
6. **Laid once, classed by traffic:** a route lays road only where there is none yet. Where it runs
   along an existing road, it adds its weight (its lesser place's importance) to that stretch's
   traffic. Stretches are split at every junction (roads/roadGraph.ts). A stretch's traffic sets
   its class (highway, road, track), which sets its width and surface. So where the routes between
   important places run together, the road they share is a highway. With twice the nodes, the
   countryside must not become a mesh of identical roads.
   **Since task #19 (the owner, 2026-12-08):** a stretch that carries a road between two settlements is a
   highway, whatever its traffic; one that serves only features is a class below what its traffic would make it
   (highway a road, road a track) - `SETTLEMENT_ROAD_CLASS` and `featureRoadClassFor` in roads/places.ts. Small
   worlds 1234-1236: highways 0-1.6 km -> 3-15 km (every settlement road), feature roads mostly tracks now.

**Spurs stop being a special case.** A quarry is a place allowed one link, and a low place's link
may also end on the nearest road (a T-junction), as spurs do now.

**The rest of building is unchanged:** gates, A*, shared trunks, shaping, profiles, and the access
and rescue passes.

**The world's order** follows the settlements' own:

1. Settlements and compounds are sited, as a position and a radius.
2. Quarries cut their ground.
3. The network is planned and built over all places, choosing each one's gates.
4. Settlements grow their streets from their gates. Compounds lay out round theirs.
5. One late pad stage levels both.

So a compound's entrances are where its roads actually arrived, not a guess.

**Watch:**

- **Load time.** More nodes mean more routing. Measure it, and maybe give low links a smaller
  search budget.
- **Road density.** The controls are the link counts, the classes and the loop share, tuned on the
  debug map.
- **Build order.** Today it is shortest first, so long roads bundle onto short ones. With classes,
  trunks first with tracks joining them may be better. Try both.

### 2. The `compound` feature type

A new `type: "compound"` in `featureTypes.ts`, beside `quarry` and `settlement`, with its own block.
A compound is:

- a yard;
- buildings round it, by an arrangement rule;
- props placed by anchors;
- one or more entrances;
- optionally a boundary (a fence, palisade or wall), broken at the entrances;
- a clearing.

Nothing in it is specific to logging: the homestead, the sheepfold and the coaching inn are later
`features/*.json5` files of the same type.

**Arrangements**, named in the kind's file:

| Arrangement | How | For |
|---|---|---|
| `ring` | round the yard's rim, facing in, the entrances kept free | logging camp, sheepfold, summer pasture |
| `rows` | a long yard: a building at its head and one at its foot, a path between, graves (or anything) in rows either side | churchyard, cemeteries of other faiths |
| `courtyard` | closing the yard on three or four sides, corners touching | farmstead, caravanserai, inn, monastery |
| `row` | in a line along the lane, facing it | trapper's camp, waystation |
| `scatter` | loosely spaced, turned freely | nomad camp, army camp |

`ring` is built for the logging camp, `rows` for the churchyard (and `roadside`, not in this table, for the coaching inn and the charcoal burners; `oneSide: true` keeps its buildings to one side of the road, the other left for `row` props; and `lane`, not in it either, for the homestead - see *Homestead*). Each of the others is built with the first compound that
needs it, so there is something to test it against.

**Entrances**, each with a kind:

| Kind | What it joins | Example |
|---|---|---|
| `road` | a link in the places network; it opens at the gate the link arrived at | the camp's road to the village |
| `trail` | not a road: a narrow, ungraded path to `clearing`, `water`, `uphill` or `away`, ending there | the camp's skid trail into the felling |

A kind's `links` decide how many `road` entrances it gets. A coaching inn with [2, 4] links is a
through-stop by construction, not a special mode.

**Lanes:** between each pair of entrances, a lane crosses the yard. Props keep off it, and
buildings may face it (`doorTo: "lane"`) rather than the yard's middle (`doorTo: "yard"`).

**Boundary:** a line prop (a rail fence, a drystone wall) round the yard, through the buildings'
sides where the lanes' gates stand, each building part of it; broken by its openings - a gate or a
gap across each lane and trail, and openings `anywhere`: a wicket, a gap, a breach (the wall fallen,
walked over). It runs round any closed outline - a circle round a `ring`, a rectangle round
`rows`. The logging camp has a rail fence, the churchyard a drystone wall.

```json5
// features/loggingCamp.json5 (sketch)
{
  name: "Logging camp",
  type: "compound",
  compound: {
    site: { grade: [0, 0.12], cover: [0.5, 1], nearWater: 120 },  // gentle, in thick wood, near a river if it can be
    yard: { radius: [14, 22] },  // or { shape: "polygon", points: [4, 6], radius: [8, 12] }: see Yard shape
    arrangement: "ring",
    entrances: [
      { kind: "trail", to: "clearing", length: [40, 90], chance: 0.8 },  // the skid trail; road entrances come from `road.links`
    ],
    buildings: [
      { building: "bunkhouse", count: [1, 2], doorTo: "yard" },
      { building: "sawShed", count: [1, 1], required: true },
      { building: "toolShed", count: [0, 1] },
    ],
    props: [
      { prop: "logStack", count: [3, 6], at: "yardEdge" },
      { prop: "choppingBlock", count: [1, 2], at: "byBuilding", side: "door" },
      { prop: "felledLog", count: [4, 10], at: "trail" },      // along the skid trail
    ],
    boundary: null,
    clearing: { radius: [55, 90], stumps: true },  // the cut-over ground: trees become stumps
  },
  road: { importance: 1, links: [1, 2], wants: ["sawmill", "settlement"], class: "track" },
  ground: { material: "sawdustEarth", weight: { /* featureGap graph, like the quarry's */ } },
}
```

#### Siting (`compound.ts`, `evaluateCompound`)

Before the roads, as a position and a radius only. It works like `evaluateQuarry`, among the cell's
24 candidates:

- **Must have:** dry land, away from area borders, and a grade within `site.grade` over the
  compound's radius.
- **Scores:**
  - the ground is level across it;
  - tree cover is thick round it;
  - a river is near, when `nearWater` is set.
- **The sea** (`site.nearSea: [min, max]`): the open sea's edge within that many metres of the yard's
  edge, found by marching 16 ways (`findSea`) and kept only where sea lies on beyond it (not a pocket);
  the way down to it must not be a cliff (edge height, fall from the yard). Candidates for such a kind
  are made along the coast, not scattered over the cell. The compound then knows its sea direction
  (`CompoundSite.sea`): buildings keep off its seafront (a round yard: 80 degrees either side of the way to the water; a polygon: the edges facing it), its roads' gates keep 75
  degrees off it (`chooseGate` `avoid`), a trail `to: "sea"` goes straight down, the `shore` anchor puts
  props (a jetty) on the water's edge and `beach` on the strip between yard and water.
- **Tree cover** is read with `createTreeCover`, the same density the scatter uses. A camp in a
  thin wood scores low, and in open ground it is not placed at all.
- **Radius:** reserved from the yard's largest roll plus the ring of buildings, so the roads keep
  out of it.

#### Yard shape: round or polygon

A `ring` compound's yard is a round, unless its kind says `yard: { shape: "polygon", points: [4, 6],
weights: [4, 8] }` (yardShape.ts) - a perfect circle is not how a fold or a camp is laid out.

- **Corners.** 4-6 of them (rolled) on the yard's circle, in order round it. The arcs between them
  are in proportion to as many weights rolled between 4 and 8, from a random start angle. The
  biggest arc is at most twice the smallest, so the shape is always convex with its middle inside,
  and no arc can pass 150 degrees (the reader refuses weights that could).
- **Size.** Scaled so its area is a round's of the same radius. The circle round it that the roads
  keep out of (and siting judges) grows to the furthest corner and the buildings on the edges.
- **Buildings.** Each against an edge of the rim (the yard moved out by SETBACK, its corners mitred),
  its front square to the edge, facing in. Where along the rim is metres round it, not an angle; a
  building must also clear the others as footprints, for two on neighbouring edges can meet at the
  corner between them, and clear the lanes.
- **Entrances.** A road's gate (on the circle) is a ray in to the yard's middle: its lane ends where
  the ray meets the yard's edge; a trail starts there and goes out the same way.
- **Boundary.** Round the yard moved out by SETBACK + 3 (a gate's set-back), its corners mitred;
  its gates stand square to the wall where a lane crosses it.
- **Ground.** The yard's pad is a polygon (the yard moved out under the buildings' fronts, joined
  out to their corners: the convex hull), and `featureGap` is the distance to the yard's polygon,
  so the `ground` paint and the clearing follow the shape.
- **Props.** `yard` anchors keep inside the polygon; `yardEdge` ones go round it, facing in square
  to the edge it is on; a `gate` stands across its lane, square to the wall.

Probe: `scripts/probe/yardShape.mjs [kind] [seeds]` lays a polygon-yard kind out over many
seeds, variants and two grounds (flat, sloped) and checks the shape (convex, balanced), the buildings
(5 m from the yard, clear of each other and the lanes, on their pads, none dropped), the yard level,
the props and the wall. The sheepfold is the first kind.

#### Layout

After the roads, once per site, deterministic from its seed. It is planned only (no meshes), as
the settlement layout is:

1. **Entrances first.** Its `road` entrances are the gates its links arrived at. Its trails are
   aimed at their destinations. Their gaps on the rim are reserved, and the lanes between them
   drawn.
2. **The yard** is a level pad at the ground's mean height (at a gate's road height, where a road
   comes in), with a cut-and-fill margin back to the natural ground.
3. **Buildings,** by the arrangement, largest first. Each is measured with `measureBuilding`, then
   set where it:
   - keeps clear of the entrances, the lanes and the buildings already placed;
   - needs the least cut and fill under its own pad;
   - turns its door as `doorTo` asks.

   One that fits nowhere is left out. If a `required` one fits nowhere, the site fails.
4. **Props,** by anchor:
   - `yard`: inside, off the lanes;
   - `yardEdge`: round the rim, between the buildings;
   - `byBuilding`: against a building's door, wall or back;
   - `entrance`: either side of a gate;
   - `trail`: along a trail;
   - `row`: a roadside compound's: in a row along its road, on the side its buildings leave free (with
     `oneSide: true` the buildings all take one side), fronting the road, set back as the buildings are - from
     the middle out, each beside the last (the charcoal burners' kilns);
   - `field`: a `lane` compound's: in its field, among the crop, 2 m in from the fence, facing its front (the
     scarecrow);
   - `shore`, `beach`: on the water's edge / the strip behind it, for a compound with `nearSea`;
   - `clearing`: scattered in the cut-over ring, turned at random, sat on the slope.

   Each prop declares its footprint, so nothing overlaps.

#### Ground

The yard's pad and each building's pad join the late pad stage that settlements already use
(padField), so both are levelled the same way after the roads. Trails are drawn as narrow, nearly
ungraded road lines painted as trodden earth.

The feature field still reports, from the site:

- `featureGap` (0 inside the yard), so the `ground` material layer paints it;
- `featureClear`, from the clearing radius.

#### Reachable from two sides

A compound does not have to be reachable from every side (the owner's ruling, 2026-11-25): a camp under
a bank or a mine in a slope may have a wall of ground on one or two sides, and a steep pad edge (where a
prop's firm pad stands above the yard, say) is not a fault by itself. Of its 4 approach directions
(north, east, south, west) at least 2 must be clear. The `featureReach` probe (features category) walks
each direction on its own: a flood over a 1 m grid out from the yard, kept within 67.5 degrees of the
direction (beyond the levelled ground), to the rim of a disc 15 m past the pad's widest blend in that
direction's quarter. Each step rises no more than the motor's walk limit allows over a metre
(`DEFAULT_MOTOR.maxSlope`, 52 degrees: 1.28 m; its 0.75 m step-up is less), and water over 1 m deep, the
buildings and the boundary's standing runs block it (its gates, gaps and breaches are open). Over the 4
riverLevels worlds and 3 vale worlds (39 compounds, 2026-11-25) none has fewer than 3 clear; only
boundaries close a direction there, never the ground. Seed 4242's logging camp at (761, 1049), whose pad
steps 3.4 m by a prop's pad, is clear from north, east and west.

The riverLevels probe's "no cliff across a river" check still passes over ground within 4 m of a pad:
a step there is the feature's, and this check is what judges it.

#### Drawing and collision

**Done:** `settlementRenderer.ts` became `buildings/buildingRenderer.ts`, a general renderer for
groups of placed buildings - a settlement's houses, a compound's buildings - owning shadows,
collision in and out by distance (per group), `floorAt` and cellar cuts. Each building is its own
mesh, near and far, shown and given its far detail by its own distance; nothing is merged. Props
will feed it too.

No second copy of that code.

### 3. Props

A new asset folder, `props/`, like `buildings/`. Each names a generator (`type`) with its settings
under its name, and produces the same `BuildingModel`, so it shares:

- the building materials and mesh;
- far detail (a prop's far model is simplified or left out past a distance of its own);
- `ColliderBuilder` collision. Small props have none.

The generators the camp needs, each low-poly and rolled per variant:

| Prop | Generator | What it is |
|---|---|---|
| Log stack | `logStack` | Logs in a pyramid or a crib, between two stakes; ends showing a pale cut face with rings |
| Felled log | `log` | One trunk lying, its branches lopped, a root plate or a sawn end |
| Chopping block | `block` | A round of trunk, an axe in it, split wood heaped by it |
| Sawhorse, barrel, crate, cart | `boxes`-like | The general small stuff, reused by every later compound |

Materials needed:

- **Building materials:** `cutWood` (the rings) and `sawnPlanks`.
- **Ground material:** `sawdustEarth` (trodden earth with chips and sawdust).

**Done so far:** the folder, its reader and its workbench preview, and six generators - `logStack`,
`felledLog`, `choppingBlock`, `sawbuck`, `crate`, `barrel` - built from one set of shared shapes
(`src/world/props/propShapes.ts`): boxes, beams between two points, round logs (smooth, tapering,
bark wrapped round them, end grain on their cut ends, a slant cut), turned shapes (a barrel's
bulge), each laid in a local frame and putting its own hull in the way. A generator declares its
settings (ranges, counts, chances, numbers, with defaults) and its parts, and the content reader
reads any generator's file from that, so a new prop is one file of code and nothing else. Materials:
`bark` new, `endGrain` serving as `cutWood`, `deckBoards` as sawn boards. The saw pit and the
brush pile were dropped.

**Groups and anchors, done:** a group (`propGroups/`) is a list of members - a prop at a place in
the group, or `on` an earlier member's top, turned, with a chance - each built and drawn as its own
prop. A compound's `props` set props and groups down by anchor (`yard`, `yardEdge`, `byBuilding`,
`trail`), each by its footprint - the rectangle its members fill - clear of everything, off the ways
across the yard from its entrances to its middle, and spread apart; a group's members stand level with each other, and the ground
under each prop is levelled to it by a firm pad of its own (one a lane or trail beside it does not
undo). The logging camp has log decks, logs dragged in and its saw spot in its yard, log stacks round it, a wood corner by its
cookhouse, store piles by its buildings and felled logs along its skid trail; the compounds probe
checks them all (seeds 1338, 77, 4242, 9001: no faults).

### 4. Stumps where trees were cut

Today a feature's `featureClear` just removes trees. Inside a compound's `clearing.stumps`, the
scatter should keep each tree it would have grown there, but as a **stump**.

- **The model:** a short model made by the tree generator from the same trunk and roots: the trunk
  cut a little above the ground, with a pale top in the cut-wood material. Its kind and bark stay
  the tree's own, so a spruce stump looks like a spruce.
- **Placement:** cleared trees are only stumped inside the clearing ring, not on the yard.
- **Collision:** each stump's collision is its trunk and roots, cut to its height.

So the clearing reads as worked timber, not a plain lawn, and the stumps fall where real trees stood.

**Done:** a feature's `stumps` (the camp's 0.85) is the share of the trees its clearing takes past a
compound's own circle that stand as stumps; the old giants there are spared, standing whole. Every
generated kind has a stump per variant (foliage/treeModels.ts): its trunk and root star sawn off
0.9 m up at its middling size, the star squeezed under the cut so the top is round, capped with a
face the bark shader draws as end grain (pith, heartwood, sapwood, rings, a bark rim); its
colliders the foot's own pieces, cut there. Before, every tree's roots were limbs stuck into the
trunk; now its foot spreads into them as a star (treeGenerator.ts's RootStar). The camp's clearing
widened to [50, 80] to reach past its circle, which had grown to some 40 m past the yard. Probe
(stumps.local.mjs): no stump inside a circle, no old tree felled.

### 5. The camp's buildings

Log buildings, big enough inside (at the 2x scale) for a few people to a room. A log style the
taiga's settlements can use later too.

| Building | Size (tiles) | What it is | Inside |
|---|---|---|---|
| Bunkhouse | 7-9 x 3 | long log hall, porch along the front, a lean-to along the back | three rooms at most: a mess hall, the bunk loft over it, a store in the lean-to; 2 exits |
| Cookhouse | 4-5 x 3 | log, a big stone chimney, porch | kitchen and mess hall; 1-2 exits |
| Saw shed | 4-6 x 3 | roof on heavy posts, open on two or three sides, one end closed | the open floor; the closed end a tool room |
| Ox stable | 3-6 x 3 | log or plank, wide double doors; its length rolled in stalls, a bay each, so it holds two oxen or six | stalls, feed store |
| Tool shed | 2 x 2 | a small log store | shut |

A camp rolls a bunkhouse and a saw shed (required), and a cookhouse, a stable or a tool shed by
chance.

**A new plan generator, `cabin`:**

- a long main block, with **lean-tos**: lower, single-sloped, along all or part of the back or a
  side (the `house` plan's wings are narrower blocks with gables of their own);
- **open sides**: a storey's walls left out on chosen sides, the roof carried on posts at every
  bay - the saw shed, and later a market hall, a cart shed;
- a **porch** on a chosen wall.

**New building parts:**

- **`logs` framing**: crossed, saddle-notched log ends standing out at every corner, a heavy sill
  log. The faces stay flat, in a new log wall material (horizontal logs and chinking, the courses
  in its bump), so only the corners are real logs and the triangle count stays low.
- **`leanTo` roof**: one slope against a taller wall - lean-tos and porches.
- **`porch`**: a lean-to roof on posts along a wall, a plank deck, a step or two; walkable under.
- **Braced door**: the framed door with a Z-brace of boards on its panel.

**New content:** materials (log wall, cut log end - rings, for log stacks and stumps later too -
rough boards) and room types with log insides (bunk room, mess room, foreman's room, tool room,
stalls).

**Order:**

1. The log wall material and the `logs` framing: **done.** The corners are square hewn beams, one
   course tall on the walls' course lines, their faces in the wall's plane and paint so the wall
   runs on into them; cut ends in end grain (a 2.8 m trunk's rings, each end off its heart by up
   to `endOffset`). Heights are counted in whole 0.6 m courses.
2. The `cabin` plan, lean-tos and the `leanTo` roof: **done.** A cabin's main block is two storeys
   (the hall and a low loft), always gabled; a lean-to is a one-storey wing against it, its pitch
   held under the wall it leans on.
3. The porch: **done.** A deck (deck boards), a step, posts and a beam, a lean-to roof open at its
   ends; walkable. A wall takes a porch or a lean-to.
4. Open sides: **done.** An `open` mass has no walls, posts along its outer edges about every
   `postEvery` bays, a boarded floor; a walled mass's wall inside its roof goes up to it. Not yet:
   a shed open on only some sides.
5. The interiors - the bunkhouse's first, to try the generator on a loft and a lean-to - then the
   cookhouse, the stable and the rest, swapped into the logging camp. Done so far: the saw shed
   (5-8 x 4 bays, a 30 degree roof) and the tool shed, without interiors; and the bunkhouse's
   interior: a mess hall filling the cabin's ground storey behind the front door, with a stair up
   through its ceiling to the bunk loft over it, open up to the roof (room types can now ask for
   that, `underRoof`), and a store in a lean-to - or at the cabin's end - with the second door out.
   A room can be held inside one block of the plan (`oneBlock`), so it never reaches from the cabin
   into a lean-to. The cookhouse: a one-storey cabin (4-5 x 3) open up to its roof, a mess hall
   behind the front door and a kitchen beside it, a big stone chimney on the kitchen's end (a room
   type's `hearth` draws the chimney to its wall), a porch most of the time, and half the time a
   back door into the kitchen. Open doorways are frames only - no leaves swung back in the way.
   Not yet: the hearth itself, inside (BACKLOG.md). The ox stable: a one-storey cabin 4-7 bays
   long, a barn door, a feed store a bay wide at one end and a stall to each other bay - three to
   six oxen - along its back wall: partitions, posts and a manger each, the aisle in front (a room
   type's `stalls`; a request's `through` keeps a room running front to back). The saw shed's tool
   room: the whole walled end, its one door opening onto the shed's floor (a door goes first in a
   wall onto an open part of the house).
   **Done:** all of them, and swapped into the logging camp - a bunkhouse and a saw shed always, a
   cookhouse, an ox stable and a tool shed by chance, round a yard of 18-24 m. The buildings being
   two or three times the stand-ins' size, the camp's circle grew (to 55-65 m), and its site was
   loosened to keep as many camps: a grade up to 0.2, and unevenness counted against its radius
   (10% of it) rather than a fixed 3 m. Its buildings stand 5 m back from the yard, and its
   circle reaches 14 m past their furthest corners, so a road arriving at a gate never grades
   their ground. The yard's level ground reaches out under the buildings' fronts - a wide one's
   corners too - so each is come up to on the level, with no dip before its door.

Each is checked in the workbench before the next.

### 6. Workbench

The `features` folder gets a preview: the compound built on a patch of ground from the biome
picked (the biomes' "On the ground" path), with:

- the site rolled from a seed (Reroll);
- the yard, the pads and the ground material;
- the trees and stumps;
- the Colliders checkbox.

Props get the same model and colliders views as buildings.

**Done:** a compound's file previews it on the ground of the biome it is found in (its sky, its
base material, its trees): sited in the middle of a patch, one or two roads coming in from the
patch's edge to gates at rolled angles - standing in for the road network - and laid out by the
world's own code, its yard and pads levelled into the patch, its buildings and props where the
layout put them, its ground painted as the world paints it, and the wood thinning in to its
clearing. The ground is the world's own: the patch is built by `buildChunkGeometry` over a terrain
sampler that gives the feature's `featureGap`, the roads' `roadGap` (lanes, trail and the roads in) and
the spill under its props and buildings, and blended by the world's `createMaterialBlender` - the
biome's base ground (or the one chosen), the road layer, the kind's own `ground` weight graph and the
spills - so a change to its `weight` or its `pads.spill` shows. The biome's own patches of other
ground (its material layers) and its tree-cover rules are left out. Variants reroll it; Detail, Colliders and the Ground shape work as for buildings
(src/workbench/featurePreview.ts), and `Pads` outlines its pads. A settlement or a quarry has no
preview yet. Since: a compound's `pads` set how wide its banks are; overlapping pads blend smoothly
(each pulls the ground by its nearness, not the nearest alone - that made a crack where wide banks
met); and a prop with `ground: "slope"` (the felled log) lies on the ground tilted to it, with no
pad.

### 7. Probe, map, biomes and timing

- **`scripts/probe/features.mjs`**, run across many seeds. It checks:
  - every camp's yard is level;
  - its buildings and props lie on the pads and do not overlap;
  - nothing stands on a lane, a road, a trail or out on water;
  - no tree grows inside the yard;
  - stumps lie only in the clearing;
  - every place has at least its fewest links, and none has more than its most;
  - every road entrance opens where its road arrives.

  It also reports the placement rate per biome, and the network's links by class.
- **Debug map:** the camp shows as a feature square with its name, and teleporting goes to its yard.
- **Biome odds:** snowy taiga, autumn wood and bluebell wood get a `features` list with the camp
  added beside settlements and "none". The odds are tuned by walking the world.
- **Timing:** measured in the startup probe. Layouts are measured in plan, models built only for
  what is drawn.

### Order of work

1. **Places network: done.**
   - Settlements and quarries go in as places (roads/places.ts), the quarries' spurs replaced by
     their single link; a spur is now only the fallback for a feature none of whose links built.
   - Importance, link counts and wants from the kinds' `road` blocks.
   - Roads are laid once (roads/roadGraph.ts): a route is split on the lattice into shared steps
     (traffic only) and new runs, each shaped on its own between junctions that stay put (anchored
     where the road through the node was laid); crossings split both roads. Classes by traffic.
   - Running beside a road costs extra in the search, so routes take the road or keep clear.
   - No road runs through a settlement it does not stop at: such pairs are not planned, and a route
     found running through one is built by way of it (or around it, if that fails).
   - Measured on seed 1338 against the old network: road laid 276 to 226 km, road on top of road
     31 to 0.2 km, road running beside road 1.56 to 0.02 km, routes through other settlements 7 to
     0, unreached settlements unchanged.
2. **Compound siting and layout: done** (features/compound.ts, features/loggingCamp.json5).
   - Siting before the roads rolls the yard, the buildings (measured) and the trails, so the circle
     the roads keep out of is sure to hold them: a rim too short for the buildings and the
     entrances grows the yard, then drops the least of the optional buildings.
   - A compound is a place with gates on its rim; its own roads keep out of all of its circle.
     One that ends up with no road at all (its ground boxed in by slopes) is dropped, its cell
     left empty; the fallback track gives rim-gated places a gate facing the nearest road.
   - Layout after the roads: the yard levelled at the ground's mean, a lane in from each gate,
     the buildings round the rim (required first, then largest, least cut and fill), then each
     trail out through what is left - as far from the gates as it can be, clear of roads by
     25 m, stopping short of one.
   - The yard and buildings join settlements' pads; lanes and trails join the road field.
   - Odds in the three woods; stand-in buildings (shingleCottage, workshop) until step 6, not drawn
     until step 3.
   - Probe (compounds.local.mjs): yards level, buildings on their pads and clear of each other,
     the lanes, trails and roads, every compound reached by a road - seeds 1338, 77, 4242, 9001
     (38 camps), no faults.
3. **The camp's buildings** (section 5): log walls, the `cabin` plan, lean-tos, porches, open
   sides, and the five buildings - brought forward, so the renderer split draws them. **Done.**
4. **The renderer split.** Compounds draw real buildings with collision. **Done:** one renderer for
   settlements and compounds, each building its own mesh.
5. **Props:** the asset folder, the generators, anchors, collision. **Done** (the saw pit and the
   brush pile dropped).
6. **Stumps.** **Done.**
7. **Workbench preview.** **Done** for compounds.
8. **Finishing:** materials and the yard's paint, biome odds, a walk through each wood, timings.
   **Yard done:** the camp's `ground` paints trodden earth (`track`) over its yard and out to its
   buildings' fronts, fraying out by 10 m past the yard; where wood is worked - round a sawbuck, a
   chopping block, the saw shed - their `spill` lays `sawdustEarth` over it (drifts of sawdust,
   chips and splinters, made with the texture graph's new `scatter` noise, which lays oriented
   shapes on the ground rather than worley's plane-filling blobs). A compound's pads no longer
   paint the road surface (Pad.unpainted), which had cobbled its yard with its biome's road.

Each step is checked and shown before the next one.

### Not in this step

Saved for their own steps, so this one stays whole (condition has since been done, small: see
*The abandoned camp*, below):

- condition (an abandoned camp);
- chimney smoke and other effects;
- people and animals;
- a river log-flume;
- the saw shed's open side is empty: it wants its work under it - a log on trestles or a saw pit,
  logs waiting and boards sawn, and sawdust spilt over its floor and out in front.

## The abandoned camp (built, SLICE.md W3)

`core/features/abandonedCamp.json5`, a compound like the logging camp, in the autumn wood's list at odds
0.3 (the vale's cell plan, W14, will place it by hand). The first of *condition* (piece 2), scoped small:
**a condition is a set of files a feature names, plus one engine option**, not a number fed into every
generator. What was built:

- **Roof rot** (`pitchedRoof.ts`): a pitched roof part may carry `rot: [low, high]` (README, *Buildings*):
  the sag deepens up to threefold, and from rot 0.4 one place sinks (a smooth Gaussian dip whose spot is
  drawn from the roof's own seed, none at the eaves; interior ceilings keep under it). `rottedShingleRoof`,
  `rottedShedRoof` are the parts. **Missing shingles are texture, not geometry** (the first try, cells of
  covering and boards cut out, read as blocky, "like Minecraft"): `rottedShingles` is a building material
  with the courses warped off the ruler, shingles missing in patches (sunk to black), grey boards and moss.
- **Four worn buildings**: `bunkhouseAbandoned`, `sawShedAbandoned`, `cookhouseAbandoned`,
  `toolShedAbandoned` - the logging camp's, with the rotted roofs, no lit windows, no sawdust spill, and
  the `rottedShingles` roof material and greyer log tints.
- **Props**: `brokenRailFence` (40% of its rails missing), `coldFire` (grey ash, charred sticks, no light,
  flame or sound), `rottedLogStack`, `rottedFelledLog`, and groups `rottedLogDeck`, `fallenRoof` (crossed
  beams by a wall).
- **The feature**: the bunkhouse and the saw shed required, the cookhouse and the tool shed by chance; the
  boundary a broken rail fence with a gap (not a gate) on the road and several breaches; the clearing
  small (14 m, back by 40) with old stumps through it (0.9); the yard ground laid only to 0.45, so grass
  shows through; one link at most to a settlement, of little importance.
- **Quest tags**: `abandoned`, `ruin`, `mystery`, `remote`, `wood`; objects *Rusted Axe Head*, *Foreman's
  Tally Book*, *Rotted Boot*, *Scattered Tent Peg* (tags `lost`, `evidence`, `material`); people `hermit`,
  `forester`; text "the abandoned camp at {name}". The chain of four quests (E4 b) is not written.
- **Check**: `npm run probe -- scripts/probe/abandonedCamp.mjs` (wiring, 30 layouts over seeds and variants with both
  required buildings, rotted roofs repeatable and on the rotted material). Seen with `npm run shot --
  buildings/bunkhouseAbandoned` and `buildings/sawShedAbandoned`; the vale places one in some seeds.

**Placed, cold, and its road (the second pass).**
- **On the map**: odds 0.5 in the autumn wood, 0.4 in the bluebell wood and snowy taiga (the other
  biomes that roll a logging camp). In the vale over 8 seeds it placed 9 camps (6 seeds with one, never
  more than 3); the probe prints it (`scripts/probe/abandonedCamp.mjs [seeds]`).
- **Polygon yard**: `yard: { shape: "polygon", points: [4, 6], radius: [18, 24] }`.
- **Nothing active**: a house's `cold: true` (HouseSpec) gives no chimney smoke whatever hearth is behind
  it; the abandoned buildings use cold rooms (`messHallCold`, `campKitchenCold`, `bunkLoftCold`: a
  `coldFireplace` - ash and black sticks, no light, flame or sound - no stove, sconce, hanging lantern or
  table lantern) and have no lit windows; the yard has the `coldFire`. The probe checks every building's
  model (no effects, no non-daylight lights) and every prop of the camp.
- **The abandoned road**: a place's `road: { condition: "abandoned" }`; every stretch whose routes all
  lead to such a place gets the `abandoned` road class (`roadConfig.ts`: width 0.4, hardly sunk, a wide
  unpaved middle - grass through it; never picked by traffic). Its ground is painted by the
  `abandonedRoad` universal layer with the `overgrownTrack` material (dark damp earth, moss, fallen
  leaves; it does not clear grass), read from a new terrain input `roadAbandoned` (0-1, faded in over
  the road's first 25 m like its profile); the road layer gives way to it. A stretch shared with a
  living road keeps that road's class; the debug map draws it in a mossy colour; roadside features do
  not treat it as a road.

**Not done (the camp's open list).** Walls do not collapse: only roofs rot (GEOMETRY.md section 11 says a
ruin's walls, where indoors meets outdoors, are a conversation with the owner; a fallen wall bay would be
the next piece). The interiors are still furnished (cold furniture). Doors are shut as in the lived-in
camp (doors are static). Bracken and young birch and rowan over the felling are not planted (the clearing
only shrinks); a "regrowth" ground feature is the next step. The feature has not been walked in the
game, only laid out and drawn in the workbench.
## Druid grove, as built (SLICE.md W5, 2026-11-21)

`features/druidGrove.json5`, a `ring` compound with no buildings, fence or road. Concept and what was taken from it: CONCEPTS.md,
*The druid grove*. In the autumn wood's list at odds 0.3 (the slice's cell plan, W14, will place it by hand). Siting: grade 0-0.2,
tree cover 0.45-0.95. Yard radius 16-19 m (an open clearing of about 900 m2), clearing 2 m past the yard's edge, returning by
14 m, no stumps; ground `leafLitter` across the yard fraying out into the wood's floor. Quest tags `sacred wild remote`, a
hermit as its person (the first hermit in the wood: he lives in the clearing), four objects (mistletoe, moon fern, a carved
acorn, a spiral rubbing).

- **The heart**: prop group `groveHeart`, set down first so it takes the yard's middle: the `menhir` (a standing stone 5.4-6.4 m,
  a spiral ridge carved on its face, moss and bracket fungus) and an `offeringSlab` in front of it (a flat stone on two stub
  stones, table height: a place to leave a reward). Three to five `ringStone`s (the same generator, 1.3-2.3 m, mostly uncarved)
  stand about the yard. Generators in `props/generators/stones.ts`; materials `standingStone` and `moss` (props only).
- **The tree**: `trees/ancientOak.json5`, a branching tree on the oak's pattern: a tall, clear, twisted trunk (17 m, 2.8 m radius,
  flaring to 6 m), limbs from half-way up, crooked (`crook` 0.34), leaves in airy clumps; scale 1.0-1.3, about 40 m across the
  crown. In no biome's tree graph: only a feature sets it down.
- **Planted trees (new piece, `foliage/featureTrees.ts`)**: the scatter cannot place N trees on a circle, and a compound sets props
  by anchors only. A prop made by the `treeMarker` generator (here `props/ancientOak.json5`) stands for the tree kind **with its
  own id**, and its settings say what to plant: `ring` (a count, rolled: 5-6), `reach` (metres from the yard's rim to each
  trunk, 10-14) and `wander` (how far each strays from its even place); `ring` 0 plants one tree where the prop stands. The
  compound places the marker once like any prop (a disc of dark earth 0.6 m wide, its footprint); `plantedTrees(layouts, kinds)`
  turns every placed marker into a `PlantedTree`, and `createTreeScatter(seed, content, planted)` wraps the scatter: it adds the
  tree to the chunk its trunk stands in (area and shade from the chunk's probe, so the biome's autumn tints apply), and keeps the
  scatter's own trees off its foot. **Every caller of `createTreeScatter` that feeds drawing or collision passes `planted`**:
  `world.ts` (the chunk manager's context and the map maker), `terrain/chunkBuild.worker.ts`, `sim/dimension.ts` (the collision
  streamer and trunk field), and the workbench's feature preview (which plants and clears itself). A caller that does not pass it
  draws no oaks - the trees the server collides with are then not the ones drawn, so a new caller must.
- **Checks**: `npm run probe -- scripts/probe/vale.mjs`, which holds the grove checks once in `grove.mjs` (7-10 groves in 4-8 vale seeds; 5-6 oaks evenly round at 26-31 m; the
  stone at the middle; the scatter returns the ring and nothing of its own at their feet or in the clearing; the same every
  time). Looked at in the workbench (`npm run shot -- features/druidGrove`, `props/menhir`, `trees/ancientOak`) and in the game
  with the odds raised for one run (ring, clearing, stones and the hermit all there, the oaks autumn-coloured).
- **Not done / to look at**: the floor is plain leaf litter on grass - no ferns, mushrooms or ivy as in the concept; the ring
  stones bunch on one side of the yard (the compound spreads props by distance from those already down); no road in (a spur from
  the cell plan, W14, and a marker on the map are left); the giant, the grove's reward and its quest plot (E4 c) belong to their
  own tasks. A proper `trees:` block in the compound spec (not a marker prop) would be cleaner but means editing `compound.ts`
  and `featureTypes.ts`, which the abandoned-camp session owns.

## Why a cell is empty, as built (2026-11-24)

Placement keeps a plain record per land cell (`features/placementWhy.ts`, `CellPlacement`, in
`world.cellPlacements`, by cell index): what the cell rolled (kind id, or `none`), whether it was placed,
how many candidate points were tried, a note (`no road through the cell`, `placed, then dropped: no road
could reach it`, ...) and one `CheckRecord` per site condition: candidates that reached it, candidates it
stopped, and the measured value of the candidate that came nearest to passing it next to the range
required. Each placement tests its conditions in a fixed order and stops at the first failure, so a
check's `failed` counts the candidates stopped *there* (a condition later in the order is only measured on
those that passed the ones before it); the ring conditions (`ringLand`, `ringHeight`, `ringLake`) count
points on the circle, not candidates. It costs no terrain sampling of its own - `evaluateCompound`,
`evaluateQuarry`, the settlements' `evaluate`, the cave mouths' `judge` and the roadside search take a
`Trace` (default `NO_TRACE`) and report each condition through `trace.test(name, value, lo, hi)`.

- Debug map (Shift+M, Zone view): each cell's tag shows `#n`, what it holds (or `empty`), `rolled: <kind>`
  and, for a cell that rolled a kind and did not place it, its main reason (the condition that stopped the
  most candidates, e.g. `cover 0.31 < 0.5`, or the note). The tooltip has every condition, `stopped n of m`.
  A cave mouth, which is not in the features list, now shows as its cell's content.
- `npm run probe -- scripts/tools/cellwhy.mjs config=vale|default seeds=60`: totals per kind over many
  seeds - rolled, placed, seeds with one, which conditions stopped the candidates and the nearest
  candidate's median value - and how many cells end empty by a roll of none and by a failure.

### Looser placement for the autumn wood (2026-11-24, from those numbers)

A cell whose rolled compound or quarry finds no ground now tries the cell's other kinds of this pass (compounds,
quarries; not settlements, caves or roadside ones), drawn by their odds on their own random stream, and keeps the first
that suits (its record's note says which). Also: spacing between features 500 -> 300 m and from a settlement's edge 250
-> 150 m; grade up to 0.3 for the logging camp, abandoned camp, hunting lodge and druid grove, 0.2 for the cemetery
(settlement gap 250 m), 0.18 for the inn (250 m); settlement footprint relief 6 -> 9; cave mouth foot grade 0.3 -> 0.15
and reach 220 -> 400 m; autumnWood odds: `none` 0.8 -> 0.3, `coachingInn` 0.5 -> 0.15. Vale, 60 seeds: empty cells 52% -> 22%
(`none` 17% -> 7%); cave mouth in 50 of 60 seeds (was 36), abandoned camp in 51 (was 41). Left alone: settlement spacing (900 m)
- 700 m shortened the letter quests' walks enough to fail the quests probe's pay check.

## Mine (as built)

A compound with an `adit` (a dungeon style): sited on a hillside, its yard before a cut in the slope, a road, a tool shed, carts, spoil and a windlass; the adit opens the lair. See DUNGEONS.md, *The mine in the world*.

The owner's notes on a mine seen in the game (2026-11-25), as built:

- **Yard and mouth on one level.** The yard is levelled to the adit's floor (the mouth's `y`), not to the
  ground's mean, and its level ground reaches on out along the track to the mouth, 3 m either side of it
  (`RAIL_APRON`): the yard, the track and the mouth are one terrace, banked down to the slope round it.
  Siting is as before (the yard's middle the yard's radius plus 24 m from the mouth, its ground within 9 m
  of the floor), so as many mines place; where the ground stood lower, the terrace is fill, like a spoil tip.
- **One track, carts on it.** The track (`CompoundLayout.rails`) runs from the yard's middle to a metre short
  of the mouth, laid out with the yard: no building stands across its way out of the rim, and the carts
  (`at: "rails"`) are parked on it, along it, 5 m back from the portal at least. A cart has no stub of
  track of its own any more (`oreCart` and `mineCart` say `track: 0`; the mine lair's carts already stood
  on its tunnels' track).
- **Nothing else on the track.** Every other prop keeps 1.8 m from its middle (`RAIL_PROP_CLEARANCE`).
- The adit's timber portal (`timberSet`) is the feature's: terrainSampler stands it 1.5 m into the slip from
  the mouth's foot, at the floor's level. The workbench's mine preview has a stand-in adit at that distance
  (on its level patch, no hill), so its track, carts and portal show there.

## Props only on level enough ground (2026-11-25, the owner's note)

"Props are placed on slopes, like crate and barrel, only place them if the floor is horizontal enough." A
compound's props (its kind's `props` list: crates, barrels, carts, log piles, chopping blocks and the
like, in the yard, round its buildings, by its trails and roads) stand only where the ground under the
footprint and half a metre round it rises no more than **0.15** over its run (`PROP_MAX_SLOPE`, the
plane through the four corners' heights - `footprintSlope` in compound.ts).

- **Placing:** each spot tried is judged on the ground as the compound's own yard and buildings' pads
  will leave it (`groundAhead`: the world's pads do not exist yet when it is laid out); a spot too
  steep is passed over for the next, and a prop with none left is dropped, as one that finds no room is.
- **Then, on the ground as it lies** once the roads are graded and every yard and building levelled
  (before the props' own pads), `dropSteepProps` takes out any still too steep - a whole group with it
  and what stands on it. Mostly logs by trails, which lanes and trails graded after the layout tilted.
- Over the 4 riverLevels and 8 vale worlds this skips about 180 props more than before (of about 2400):
  crates and barrels by buildings on banks, logs by trails, chopping blocks; no centrepiece (cold fire,
  windlass, saw spot, log deck) is lost.
- Not covered: a cemetery's graves (their own limit, `GRAVE_MAX_SLOPE` 0.35 - headstones on a
  hillside churchyard), a boundary's gates (across their lanes) and a mine's portal (at its adit's floor).
- The featureReach probe checks every one of the props in the list on the finished ground.

### Gentle ground round a mine (2026-11-27, the owner's note)

"The slope the feature has is too steep, should be around 0.2-0.4." The yard is levelled to the adit's
floor, so on a hillside it was filled or cut by up to ~10 m (one by 27 m, on a spur over a valley), and its
banks back to the ground were capped at 12 m wide: 95% of the ground round a mine was at 1.1-1.9 rise over
run, 14-39% of it over 0.4.

- **Banks:** `pads: { slope: 0.25, blend: [2, 40] }`: as wide as 0.25 needs, up to 40 m.
- **The hill stays:** a mine's pads level nothing past its slip's foot (`CompoundLayout.padStop`, padField's
  `Pad.stop`), so the wide banks never shave the hill the adit goes into.
- **Siting:** a mine's yard is only sited where, 30 m out past its circle in front of the slip's foot, the
  ground lies within 0.3 x 30 m of the adit's floor (`aditBanksGentle`, trace test `bankRise`, featureSites.ts).
  Half the mines go (2 in the 8 vale test worlds against 4): the others had nowhere to bank back gently.
- After (walkable ground in front of the slip's foot, out to 50 m from the pad, roads aside): 95% of it at
  0.32-0.34, 0.7-2.9% over 0.4; the steepest single points 0.86-1.28 (crags the banks reach).

### Mines the other way round (2026-11-27, the owner's sketch)

The owner's idea: "find a large enough slope, cut a dip in it with the flattening, that creates an
opportunity for the mine entrance". A mine no longer looks for a natural cliff and builds a yard out in
front of it (deep fills, few sites, the 0.3 bank rule all but ruling mines out):

- **Siting (`aditInto`, featureSites.ts):** a candidate is a yard on a slope of 0.2-0.6, levelled to the
  ground at its middle: cut at its back, filled at its front. Its adit's foot is 14 m (`ADIT_GAP`) past
  the yard's uphill edge at that floor, where the cut leaves a face at least 4 m high (`ADIT_CUT`); the hill
  there must stand as a cave mouth's does over its slip (CAVE_MOUTH: back wall 10-30 m over the floor, rock
  over and beside the way in), all judged from the yard's floor. Best on a slope near 0.35. The 0.3 bank
  rule and the natural-cliff search are gone.
- **The face:** the yard's level ground widens to the whole slip's foot at the mouth (`RAIL_APRON`, 11 m
  either side), and nothing levels past the foot (`padStop`), its props' pads included: those had been
  flattening the hill over the slip. The face now stands 7-17 m over the floor 6 m in.
- **Its road** comes in at one of two gates at the yard's sides, along the slope, where the yard is at the
  ground's own level (roads/places.ts, `fixedGates`): never over the hill, never up a trench in the fill.
- **Not a fallback:** a cell whose roll did not suit never takes a mine instead (it would fit nearly
  anywhere now and stand in for everything).
- Mines in the 8 vale test worlds: 5 (4 before the 0.3 rule, 2 with it); lairSave's seed 6 has 5.

## Stand-ins and made ground (2026-12-03, task #6)

The owner: cave and mine entrances can be made by altering the terrain, the world changing is the point, and the number
of settlements was fine as it was. The order the world is filled in:

1. Every land cell rolls one kind from its biome's `features`.
2. Settlements, all at once (best ground first, 900 m apart).
3. Cave mouths: on a natural hillside, else in a raised mound.
4. Off-road compounds and quarries, cell by cell in cell order. A mine with no slope gets a mound. A cell whose kind
   found no ground, a settlement's included, tries its biome's other camps and quarries.
5. Roads, keeping off the mouths' ground. A compound no road reaches is dropped.
6. Roadside compounds (the coaching inn, the charcoal burners), in cells still empty.

- **Inns are not rolled.** A roll that lands on a roadside kind leaves the cell empty (so other cells' rolls are as
  they were). After the roads the kind takes `site.share` of the land cells (inn: 0.05), among empty cells whose biome
  lists it and that have a suitable road. A biome's odds for it now only say it is allowed there.
- **Mounds** (`dungeons/mouthMound.ts`): 32 m high, about 270 m long and wide - what a lair needs to lay out under it. In front of the face and over the way in it replaces the land; beside and behind it only raises it, so a taller hill stays.
  The site is the one that moves least earth; each is raised and checked on the real ground (back wall, rock over the
  way in, walkable approach), and taken down if it fails (a river's valley cuts a hill beside it).
- The placement records (`cellPlacements`) count a stand-in as the cell placed; the note says what happened.

## Bandit camp and tents (2026-12-07, task #16)

The owner's calls: three tent shapes (a small ridge tent, a big wall tent, a round bell tent); the walk-in ones
an open floor with solid canvas (no room system); a lookout, the fire, loot and racks; no palisade, no hidden
ground yet.

- **The `tent` building generator** (`buildings/tent.ts`, `TentSpec` in buildingTypes.ts, read in resolveContent's
  `readBuilding`): a building file with `generator: "tent"` and a `tent` block - `style` (`ridge`, `wall`, `bell`),
  `length`, `width`, `wall` (wall height), `height` (ridge or apex), `door` (the doorway's width), `open`, `sag`
  (how far the canvas sags between poles and seams), `furnish` (props laid in: `{ prop, at: back|side|centre,
  count, chance }`) and `parts` (`canvas`, `inside`, `poles`, `rope`: material and tints).
  - Canvas sags between poles, ridge and seams; guy ropes and pegs round it (low tents: pegs only).
  - An open tent draws its canvas both sides (the inside 0.04 in, never fighting). Its walls collide up to their
    tops, gable hulls above them, with a gap at the door. A shut tent is one hull.
  - Furniture goes on the bare ground as in a house (`appendFurniture`), placed round the walls clear of the poles
    and the doorway; each piece collides.
- **Tents:** `ridgeTent` (shut, about 4 x 3 m, a man's height - the band's), `wallTent` (open, about 8.5 x 6.5 m,
  walls 2.4 m, the captain's: chest, beds, table, stools, crates, sacks, a barrel), `bellTent` (open, round, 8 m,
  a centre pole: chest, beds, sacks, a crate).
- **Props** (`props/generators/camp.ts`): `lookout` (four leaning posts braced across, a plank platform with a rail
  open at the ladder, sometimes a hide roof on king posts), `spit` (the campfire with forked stakes, a spit and a
  joint of meat), `weaponRack` (crossed legs, spears and axes leaning); the group `lootPile` (a chest, crates, a
  barrel, sacks).
- **The feature** (`features/banditCamp.json5`): a polygon yard of 15-19 m, ground with cover round it; the wall
  tent always, 3-5 ridge tents, a bell tent half the time; the spit in the yard, the lookout and 1-2 weapon racks at
  its edge, loot by the captain's tent. No road (the owner, 2026-12-08; it had one narrow overgrown track): it stands on
  its own, like the druid grove, and is never dropped for want of one. Its occupants are the creature camp `banditCamp` (a different folder: the ids do not clash).
  In most biomes (the owner's call): the default list (odds 0.3, so every biome naming none) and the woods' and
  hills' own lists (0.2-0.4; the high fells and alps lowest). Its site wants some cover (0.15-0.95: a wood, scrub, a
  few trees). Not on bare ground: polar desert, ice peaks, salt flat, sand sea, desert and frozen bog now have
  their own list, the default one without it.
- Checked: 40 layout seeds, nothing dropped. Over 3 default-config worlds, 24 placed in 14 biomes (about 4 in 10
  rolls find a spot). The default world has 38, each with its band, and the vale 1 (occupants probe).
- Not yet: hidden ground (a ravine or a hollow), a palisade, tents in an army camp or a fair (the generator would serve).

## Charcoal and lime burners (2026-12-08, task #21)

The owner's calls: one site with both, not two features; the charcoal kiln a prop with smoke, not a terrain stamp; plain
wooden cottages for the burners (after a first pass of turf huts); the charcoal kilns stone beehives (after a first pass of turf clamps); the lime kiln freestanding with a ramp, not built into a hillside.

- **The burner's cottage** (`buildings/burnersCottage.json5`, the owner's call 2026-12-08, in place of a first
  pass of turf huts): the fisher's hut's plain plank cabin - bare weathered weatherboard, a shingle roof, a stone
  chimney, a window or two, now and then a lean-to - one room inside (`rooms/burnersRoom.json5`): a hearth, a
  table, stools, a bed or two, a chest, sacks.
- **Props** (`props/generators/burners.ts`):
  - `charcoalKiln`: a beehive kiln of flat field stone (the owner's photo, 2026-12-08, in place of a first turf
    clamp): about 7 m across and 7 m tall, near upright at its foot and rounding over to a small dressed flue;
    an arched door through its 0.6 m wall (dressed voussoirs); square vent holes round its foot, a few higher.
    `active` (prop `charcoalKiln`): a fire glowing in the door (`door` mount, a light), smoke `smoke.clamp`
    (thick, white-grey, slow) from the flue and two vents. `charcoalKilnEmpty`: cold, its door dark. One hull.
  - `limeKiln`: a squat battered stone tower, about 7 m square and 5 m tall, quoins at its corners; at its front the
    draw-eye, an arched recess (dressed voussoirs) with the fire in it (its `eye` mount: flame and embers, and a
    dull red light); its top a rubble ring round the pot, charged to the brim with limestone, smoking (`top`:
    `smoke.kiln`, a broad pale plume). Up its back a ramp of earth between stone walls with a coping, rise over run
    0.5-0.55 (29 degrees: the player walks 52), walked up onto the kiln's top. The tower and the ramp each a hull.
    The ramp makes it about 17 m long.
  - `charcoalHeap`, `limeHeap`, `limestonePile`: the ore pile's generator with other stone - black lumps, white
    burnt lime, pale quarried blocks.
- **The feature** (`features/charcoalBurners.json5`, the owner's call 2026-12-08: a stretch of road, not a yard):
  a `roadside` compound with `oneSide: true` - one cottage (the owner's call), a tool shed by chance, on one side of
  the road, fronting it; on the other side 3-6 kilns in a row (`at: "row"`, at least 2 m apart: `ROW_GAP`),
  fronting the road: 2-4 burning charcoal kilns, often an empty one, the lime kiln (its eye to the road, its ramp
  back into the wood). It takes 42-46 m of road each way, for a row up to some 60 m long.
  Charcoal and lime heaps and limestone piles about the kilns, cordwood and log stacks along the edges, sacks and
  wood piles by the cottage, sometimes a campfire. Like the inn it is not rolled: it takes 0.04 of the wooded land
  cells (cover 0.35-1, gentle, 200 m from settlements) whose biome lists it and that a road passes - bluebell and
  autumn wood, snowy taiga, maquis.
- Checked: model shots of each piece (lit, overdraw: no overlaps); 16 roadside layouts from the layout probe (the
  cottage and the kilns on opposite sides in all of them; 4-6 kilns in each, at least 2.4 m apart; nothing
  dropped). Not yet looked at in a world (no world runs that day), so how many a world gets is
  unseen.
- Not yet: the kiln into a bank as FEATURES.md first meant (and a lime kiln site of its own in the maquis and the
  moor), the burners themselves as people, a cold or abandoned site.

## Homestead (2026-12-09, task #22)

The owner's sketch and calls: not a yard but a lane of its own, the buildings along one side of it, the field on
the other, in the bend; its roads come in at the lane's ends and bend - those that are needed, not all; one crop
to a field, a variant per farm (cabbages and sunflowers as meshes in rows, grain as grass); a scarecrow; the
field's fence a wooden rail fence or a drystone wall, at random; its gate turned to the buildings. Then, on the
first look (2026-12-09): the field two to three times bigger each way; a fifth as many plants even so, as if
most were cut or stolen, the rows further apart; the sunflowers' heads (both sides) and leaves and the
cabbages' leaves painted as the foliage is, not plain materials; no earth ridges under the rows, no bank round
the grain; the farm's lanes dirt, not the zone's stone road; more buildings for the bigger farm.

- **The `lane` arrangement** (compound.ts, `planLane` / `layoutLane`): planned before the roads - the crop rolled
  and measured, its fence 0.8 m round it, and the lane (half a road wide) along the field's front, straight, or
  (0.65) bent round its side too; its free ends run 8 m past the field, more (up to 30) if the buildings' widths
  need the room, else the optional buildings are dropped. After the roads it is turned (72 ways, and mirrored)
  so its ends and bend come nearest the gates its roads arrived at, no road's lane across the field; each gate
  gets a lane to its nearest node. The buildings stand along the lane's outer side, fronts to it, 3 m back,
  6 m clear of its ends and bend, each where the ground needs least cut and fill and near its leg's middle, a
  path to each door. The field's gate is on a side facing the lane, 3 m from its corners, where it is nearest a
  building's door; a path runs square out from it to the lane (layoutBoundary opens the gate where that path
  crosses the fence). Its `yard`/`yardEdge` props go in strips along the lane on the buildings' side; its
  clearing reaches over all it covers (its plan's yardRadius is that round).
- **Its lanes are painted with its pads' spill** (`track`), over whatever the zone's road surface is
  (CompoundLayout.laneSpill, spill.ts: a patch to each stretch of each lane, 0.3 of its half width in full). The
  roads coming in to it are the zone's own roads (cobbles in the autumn wood).
- **The field** (`compound.field`: `crops`, each with a weight, and a `boundary` as any compound's): the crop is
  one prop, the whole field, 46-64 m across and 32-46 m deep - `ground: "level"`, walked through, its soil
  painted by its spill and nothing else (a placed prop's `bare`: no pad spill under it).
  - Most of a crop is cut (crops.ts's `standing`): 1-3 ragged patches left standing inside the field, each 2-3
    rows across and 3-6 plants along, its rows' ends a plant off each other, never on the edge rows (the
    owner: a whole intact row along the edge looked strange), 15% of a patch gone; and 3% of the plants
    elsewhere left behind. So a field holds 20-50 plants, a patch or few and a scatter. Sunflowers more scattered (the
    owner): patches 2-4 plants along, 8% of the rest left.
  - `cabbageField` (props/generators/crops.ts): rows 3.1-3.6 m apart, a plant every 2.2-2.6 m: a round head
    (lathe, `cabbageHead`) in a rosette of seven broad outer leaves spreading low and three cupped round the
    head, each a painted card (`cabbageLeaf`). 2.5-6.7k vertices near (19.4k before).
  - `sunflowerField`: rows 3-3.5 m apart, a plant every 2.2-2.6 m, 2.8-3.4 m tall: a stem, four or five
    painted leaf cards (`sunflowerLeaf`) drooping off it, a head of two cards back to back on a short neck -
    its face (`sunflowerHead`) and its back (`sunflowerBack`) - every head facing one rolled way within 30
    degrees of the field's front, toward the lane. About 2k vertices near (15.4k before).
  - `grainField`: the crop is its spill's material, `grainField` - a gold stubbly ground growing `wheat`
    (grass/wheat.json5: dense, 1.25 m, upright, eared) and a few poppies; the prop draws nothing, only gives
    the field its size (ModelBuilder.reach: bounds without geometry). The workbench's feature preview grows
    only its ground's own grass, so it shows the gold ground without the wheat; a world grows it.
  - `tilledSoil` (the cabbages' and sunflowers' spill): dark crumbly earth, damp in soft patches, weeds
    coming up in it.
  - `scarecrow` (anchor `field`): an old coat on a cross of poles, straw (`straw`) at its cuffs and hem, a
    sacking head with two dark eyes, a battered hat mostly.
- **Painted textures** (props/paintedTextures.ts): a props-only material's `texture: { painted: <name> }` in
  place of a pipeline - its colour and cut-out drawn stroke by stroke with the foliage's own painter
  (treeTextures.ts's Painter), its height its lightness. `sunflowerLeaf` and `cabbageLeaf` are 2x2 atlases of
  leaves (stalk at a cell's foot; crops.ts's `card` lays one on a bent strip); `sunflowerHead` is a face of two
  rings of petals round a disc of florets set by the golden angle; `sunflowerBack` the same petals paler, a
  ring of green bracts and the ribbed green disc. All cut out (drawn from both sides) and letting some
  daylight through. Their code is in the texture cache's hash (vite.config.ts).
- **The feature** (`features/homestead.json5`): open gentle ground (grade up to 0.09, cover up to 0.4); a
  farmhouse always, one or two barns (0.85), a stone barn (0.45), a granary (0.55), a stable (0.4), one or two
  tool sheds (0.6), a farmhand's cottage (0.3) - 3-6 buildings; cabbages, sunflowers or grain (weights 1, 1,
  1.2); the fence a rail fence or a drystone wall with a field gate; a well, a trough, a dung heap, firewood and
  sacks and fodder by the buildings; 1-3 roads to settlements. Biomes: meadow 1, frost steppe 0.6 (each its
  first feature list), autumn wood 0.5, heather moor 0.5.
- Checked: model shots of each crop (`zoom=`, SHOTS.md) and the painted textures as PNGs; the homestead in the
  workbench (feature shots framed on the feature, not the wood round it - workbench/shot.ts; `wood=off` for
  open ground: the autumn wood the preview grows it in has giant trees that hang over a farm this size); 24
  layouts from the layout probe: a farmhouse, a field and its gate in every one, 4.9 buildings on average, the
  scarecrow in 20, no building dropped that was required. Not yet looked at in a world.
- Not yet: a second field (or a kitchen garden by the house), more crops (ploughed, stubble, hay), animals.

## Field farm (2026-12-09, task #23)

The owner's calls: strips along a lane - long narrow fields side by side, each its own crop, divided by hedges
or walls, the homestead's lane and field reused; a field barn or two by the lane, no farmhouse; hedges as a
low dense band of painted leaf cards, as the bushes are, a tree standing in it now and then.

- **Strips** (`compound.field.strips`, [1, 1] by default - a homestead's one field): `planLane` rolls how many,
  and each strip's crop again - not the one beside it where another can be - and measures it; the strips stand
  side by side along the lane, sharing their fences, their short ends (fronts) in line along it. LanePlan holds
  them (`crops`) and the box round all their fences (`field`), which the lane is planned and turned round as
  the one field was. Each strip has its own gate in its front, where it is nearest a building's door, a path
  square out to the lane. The boundary goes round them all, its back stepped where a strip is shallower; a run
  of the same wall (or hedge) between each two, from the front to the shallower one's back (free at both ends).
- **Trees in the hedges** (`compound.field.trees`: a tree-marker `prop`, the wall props it stands `along`, a
  `spacing`, a `chance` and the `most` a farm has, 2 by default): every spacing (0.7-1.3 of it) along those
  runs, at that chance, none nearer another than the spacing (the hedge is in many runs, broken at its gates:
  walked each on its own, they had trees 14 m apart, up to 5 a farm - the owner, in a world), only in the
  boundary's own runs round the outside, never one between two strips (the owner: its big trunk and crown
  over both), its trunk 2.5 m out from the hedge, off the field; not over a lane or path, a marker - one tree planted where it stands (foliage/featureTrees.ts). The field farm's is
  `props/broadleaf.json5`, the broadleaf kind: the meadow oak at twice the scale dwarfed the strips.
- **`hedge`** (props/generators/hedges.ts, a line prop as the walls are): a rounded mound of leaves 1.7-2.1 m
  tall and 1.2-1.5 m thick along its run, its foot sunk 0.3 m, its height and girth wavering along it, its free
  ends rounded off lower and capped; its body painted `hedgeLeaves` - a tiling mass of small glossy hawthorn
  leaves over dark gaps, lighter on top, a few red haws (each leaf painted again a texture's width off across
  the edge, so it repeats without a seam). 4-5 sprigs a metre stick out of its sides and top: cut-out cards
  of `hedgeSprig`, a 2x2 atlas of forked twigs crowded with leaves at their tips, now and then a haw. Broken, it
  is a straggling remnant a third as tall. It is solid (the walls' hulls, bay by bay). Its far model keeps
  fewer stations and sprigs.
- **Strip crops**: `cabbageStrip`, `sunflowerStrip`, `grainStrip` - the homestead's generators, 16-22 m across
  and 44-60 m deep; `ploughedStrip` (bare `tilledSoil`) and `fallowStrip` (`meadowLong`), only a size and a spill,
  as grain is.
- **The feature** (`features/fieldFarm.json5`): open, nearly level ground (grade up to 0.07, cover up to 0.35);
  a barn always, a second (0.4), a stone barn (0.3), a tool shed (0.35); 3-6 strips, grain weighted 1.6,
  cabbages and sunflowers 1, ploughed 0.7, fallow 0.6; hedged two times in three, else a drystone wall, a field
  gate to each strip; a broadleaf in the hedges now and then (spacing 45, 0.25, at most 2: 0-2 a farm, about one in
  two farms none); a scarecrow or two, fodder and sacks by the
  barns; 1-2 roads to a settlement. Biomes: meadow 0.8, frost steppe 0.5, autumn wood 0.3.
- **`haystack`** (props/generators/hay.ts; the owner, 2026-12-09): hay built round a pole into a domed rick,
  1.5-1.9 m in radius at its bulging shoulder, 3.2-4 m tall, its sides lumpy and its top leaning a little, the
  pole out of its top; `straw` its body, its stalks running down it. 130-160 wisps hang off its sides - cut-out
  cards of `hayWisp`, a painted 2x2 atlas of loose fans of thin gold stalks, some bent over - fewer up the
  dome, and fallen hay lies out round its foot. Solid. 1-3 out in the grain and fallow strips only (0.75; the
  owner), 1-2 by the barns (0.5): about 2.2 a farm.
- **Fields lie over the ground as it is** (the owner, 2026-12-09: fields are seldom flat): every crop prop is
  `ground: "drape"` - a new PropDef.ground: no pad levels the ground under it; its middle stands on the ground
  and the ground under the rest is read on a 2 m grid over its footprint (PlacedProp.drape, compound.ts
  `drapeOver`, in settleProps and again in settleOnGround), and its model's points are raised or lowered by it
  as the model is built (propGenerator.ts `drapeModel`; its normals kept, so the plants stand upright). A
  draped prop's model is its own, shared with none (worldData.ts: no propKey). So a strip of 46-64 m keeps
  2.5-6 m of rise across it on the workbench's hills. The farms may stand on steeper ground for it: grade up
  to 0.13 (field farm, 0.07 before) and 0.14 (homestead, 0.09).
- **Its clearing the shape of the farm** (the owner, in a world: not a regular round): once laid out, a lane
  compound's site gets `covered` - the convex hull round its fences, its lane's nodes and its buildings (their
  reach round each) - and compoundGap measures its clearing (and the workbench's wood) from that, not from
  the round its plan was sized in. The clearing's widths (`clearing: [15, 30]`) are as before, out from the
  hull. Homestead and field farm both.
- **Props in the field** (`at: "field"`) stand inside one strip, clear of its fences (never across a hedge
  between two), the strip picked by its size; an entry's `crops` (prop ids) keeps it to the strips growing
  those.
- **Workbench**: `wood=off` keeps the feature's own planted trees (a grove's, a hedge's) - FeaturePreview.planted.
- Checked: the hedge's textures as PNGs, its model shots; 24 layouts from the layout probe (3-6 strips, a gate
  to every strip - 111 gates in 24 farms, 1-3 buildings, none required dropped, hedges in 15, walls in 9);
  feature shots of a hedged farm and a walled one. Not yet looked at in a world.
- Not yet: a hawthorn tree kind for the hedges; hedges round a homestead's field; haystacks at a homestead.

## Smithy interior (2026-12-11, task #25)

The task: the blacksmith's building with one room inside, with an anvil, a forge and the rest. The smithy
building was there already (a settlement's, buildings/smithy.json5); it gets its interior and the fittings.

- **The building**: 5-6 tiles by 4 (2.6-3 m tiles: 13-18 m by 10-12 inside - the owner: twice the floor, to
  walk in without bumping into everything; room to swing a hammer round the anvil with the camera behind),
  its side wing (0.4) kept, not part of the room (a part of it not reached is fine - the owner), one storey,
  its chimney the new `forgeChimney` (buildingParts/forgeChimney.json5; the owner: a bigger one) - a breast
  3.6 m wide and 1.6 deep, shoulders at 3.8 m, a 2.1 by 1.5 m stack rising 2.6-3.4 m over the line from
  the ridge, a thick cap and no pots - the only one now (the second house chimney taken off, so the forge
  always stands against this one), its walls 4.6-5 m (the forge's
  hood under its roof), its barn door and stone chimney as before; inside, one room, `forgeRoom`, at the
  entrance, 16-28 tiles.
- **The forge room** (rooms/forgeRoom.json5): flagstones, sooted rubble walls, open up to the roof, a hearth
  (its chimney wall). Furnished, in order: the forge at the hearth; the anvil in the middle; the quench tub;
  one or two smith's racks on the walls; the coal bin in a corner; a bench (table) on a wall; a grindstone
  (0.6); a barrel or two in the corners; a lantern now and then.
- **The fittings** (props/generators/smithy.ts, twice life size as the furniture is):
  - `forge`: a stone hearth 2.8-3.2 m across and 1.35-1.5 m high, a rim round its sooted bed and a mound of
    `glowCoals` (new: black lumps, ash on their tops, glowing orange to yellow in the cracks - `glow: 1`, a
    worley crack network); a stone hood from 1.15 m over the rim narrowing up to its throat against the wall,
    sooted inside, then a flue straight up to 4.4-5 m; a leather bellows (boards and a pleated leather
    wedge drawn in to an iron nozzle in the hearth's side) on a low stand at one side, its lever up;
    tongs and a poker on the rim. Lit (0.85): a low fire and embers over the coals, an orange light.
  - `anvil`: a bark-sided stump 0.9-1.05 m, and on it the anvil - spread foot, drawn-in waist, a flat face
    1.2-1.45 m long, a horn tapering out of one end; a hammer on it (0.6).
  - `quenchTub`: half a barrel of planks, two iron hoops, dark water near the rim.
  - `smithRack`: a board on the wall, 4-6 tongs, hammers and files hung from pegs, heads down.
  - `coalBin`: a plank box, its front side low, heaped with coal lumps; a shovel in it (0.6).
- **Workbench**: the building preview stands each building on level ground of its own (stage.ts
  `levelledUnder`: its footprint and 0.5 m round levelled to the ground under its middle, blending back
  over 5 m) - before, the hills poked up through a low floor (the owner).
- Checked: shots of each fitting; the smithy cut at the ground storey on two seeds - the forge at the
  chimney wall, the anvil in the middle with room round it, the rest along the walls, the wing left out of
  the room. Not yet seen in a world.

## General store (2026-12-11, task #26)

The task: a general store building with one room inside - a counter, shelves full on the walls, open
crates of produce, bottles.

- **The building** (buildings/generalStore.json5): a broad timber-framed, plastered house of one storey,
  5-6 tiles by 4 (spacious, as the owner wanted the smithy), walls 4.6-5 m, wide shop windows on its front,
  a shingle roof, sometimes a back wing (not part of the shop); produce crates and barrels out in its front
  yard, crates and sacks behind. One in every farming and stone village (and town) on a main street near
  the square, one in a market town besides its shop houses; the shopkeeper's place (npcRoles/shopkeeper:
  the store first, then a shop house, then the square).
- **The shop** (rooms/shopRoom.json5): floorboards, limewashed walls, a plank ceiling on beams. Furnished,
  in order: the counter; wall shelves, about one per 6 tiles; produce crates, about one per 6 tiles; a crate
  or two of bottles in corners; sacks and barrels in the corners; a crate; hanging lanterns.
- **The fittings** (props/generators/shop.ts, twice life size):
  - `shopCounter`: one piece so the keeper always has room - stocked shelves on the wall, a strip of boards
    1.5-1.8 m deep to stand on, then the counter (top at 1.9-2.1 m, panelled front), short of one end to let
    the keeper in; a brass balance (0.8), a ledger, a jar or two and a bottle on it.
  - `wallShelves`: 2.4-3.6 m across, 3.6-4.2 m tall, 4-5 shelves stocked about half full (the owner: sparse
    enough that three in a room stay cheap) - bottles (a row at the front: tall wine, squat flask, spirit;
    green, brown, clear, blue), lidded jars in glazes, stacked boxes, piled bolts of cloth, cheese wheels.
    Each item its own colour: its part's tint times a colour picked from the generator's own list.
  - `produceCrate`: an open crate of slatted boards, heaped above its rim - apples, potatoes, onions, turnips
    or cabbages (new `fruitSkin` material, mottled and flecked; cabbages `cabbageHead`).
  - `bottles`: a low crate of bottles in rows with dividers, a few gone (0.6), or a few loose; now and then
    a wicker-bound jug (new `bottleGlass` material: pale, shining, tinted per bottle).
- **Fix**: `drawModelNow` (props/modelMeshes.ts) joined a lit building's parts with `push(...array)`, which
  overflows the call stack on a big model - the store's furnished interior did. A loop now.
- Checked: shots of each fitting; the store cut at its ground storey. A shop of 30 tiles: ~22k triangles of
  furniture. Not yet seen in a world.
