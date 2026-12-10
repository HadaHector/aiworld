# Content packs

Everything the world is generated from that is content rather than code lives here: biomes,
ground materials and their textures, grass, trees, bushes, name voices and border hills. Each folder in
`public/packs/` is one pack. The game loads every pack at startup, so adding a zone is a matter of
dropping files in and reloading the page - no code change, no rebuild. In dev, saving a pack file
reloads the page by itself.

Files are [JSON5](https://json5.org): JSON plus comments, trailing commas and unquoted keys.

To check a generated model without a browser - after changing a weapon, beast, prop or dungeon part -
run `npm run shot -- <folder>/<id>` (for example `npm run shot -- weapons/sword`): a labelled PNG of it
from fixed views in `shots/`, debug looks (`mode=backface,id,uv,overdraw,silhouette`), animation
filmstrips (`t=0:1/12`) and a text report of mesh faults. See [SHOTS.md](../../SHOTS.md).

To look at one asset on its own, open the **workbench** (`/workbench.html` on the dev server): pick
a material, tree, bush or grass, edit its JSON and preview it - on a patch of ground under the
game's own sun and sky, or as its baked textures. A ground or building material opens as a **Form**
(a toggle by the file name; **Text** is the file): dropdowns for choices, sliders for numbers, colour pickers
for colours, and the texture graph's noises, steps and outputs as lists to add to, reorder and remove from,
each edit re-previewing at once. The form writes the text back as plain JSON5, so a form edit drops the file's
comments in the text; it is not saved to disk - **Copy** takes the text to paste into the file. A biome is shown as maps of one area of it, alone
on open land (no rivers, roads or neighbours) - one of several areas' rolls, a few hundred metres to
two kilometres across: its height and water, its materials (as drawn or a colour each, or one at a
time) with each one's share of the ground, any one of its ground layers' raw weight, and where its
trees, bushes and stones are placed, with counts per hectare. Edits there are not saved; copy them
into the file to keep them. Every other file's JSON is still checked when previewed.

## Layout

```
packs/<pack>/
  pack.json5              { name, description?, priority? }
  defaults.json5          fallbacks for anything a biome leaves out
  biomes/<id>.json5       a kind of zone
  materials/<id>.json5    a ground surface: texture, and the grass that grows on it
  layers/<id>.json5       a material rule applied in every biome (rock on steep slopes, the road)
  grass/<id>.json5        a kind of grass tuft
  trees/<id>.json5        a kind of tree
  bushes/<id>.json5       a kind of bush (trees, bushes and rocks share one set of ids)
  rocks/<id>.json5        a kind of boulder
  dimensions/<id>.json5   a whole world: its size, its biomes, its links to others (DIMENSIONS.md), and
                          `starts`: where new characters begin - a fixed point or a rule a generated
                          settlement is chosen by (NPCS.md, *The starting site*)
  voices/<id>.json5       the sounds a zone's names are built from
  borderHills/<id>.json5  the shape of the hills raised along a zone border
  settlements/<id>.json5  a settlement style: how big places grow, their houses and colours
  weathers/<id>.json5     a kind of weather: its clouds, light, wind, rain and snow
  features/<id>.json5     a kind of cell feature - a quarry - and how it changes the ground
  buildings/<id>.json5    a building, built by one of the building generators
  buildingParts/<id>.json5  a piece buildings are built with: a door, a window, a chimney
  buildingMaterials/<id>.json5  what buildings are made of: plaster, timber, stone, glass, tiles
  rooms/<id>.json5        a kind of room inside a building, and its style: floor, walls, ceiling
  props/<id>.json5        a thing set about a place: a log stack, a chopping block, a barrel
  propGroups/<id>.json5   props set down together: a pile of crates and barrels
  patches/<any>.json5     additions to another pack's lists
  stats/<id>.json5        gameplay: a stat - primary, or derived by a formula (ENTITIES.md)
  modifiers/<id>.json5    gameplay: a kind of modifier - where it applies and what it does
  resources/<id>.json5    gameplay: health, mana, rage... - a maximum from a stat, regen and decay
  entities/<id>.json5     gameplay: an entity template - the player, a dummy, bases for creatures
  skills/<id>.json5       gameplay: a skill - its casting, states, actions, areas, groups (ABILITIES.md)
  rules/combat.json5      gameplay: the GCD, the queue window, the rolls, threat (ABILITIES.md)
  items/<id>.json5        gameplay: an item type - a sword, a shirt, bread, a key (ITEMS.md)
  itemTemplates/<id>.json5  gameplay: item types made from parts - metal x form x rarity
  rarities/<id>.json5     gameplay: a rarity tier - its rank, colour and stat budget
  equipSlots/<id>.json5   gameplay: an equipment slot, and whether it shows on the body
  currencies/<id>.json5   gameplay: money - one main currency, any number of minor ones
  lootTables/<id>.json5   gameplay: weighted, nested, conditional loot
  rules/items.json5       gameplay: wear, repair costs, reach, how long dropped items lie (ITEMS.md)
  creatures/<id>.json5    gameplay: a creature species - one kind per variant, traits from the seed (CREATURES.md)
  creatureTraits/<id>.json5  gameplay: a trait a world's kinds may roll - modifiers, spells, tactics, a name
  camps/<id>.json5        gameplay: a camp - one group of members around a centre
  rules/creatures.json5   gameplay: rosters, spawn points, the brain's numbers, zone levels (CREATURES.md)
  disciplines/<id>.json5  gameplay: a discipline - its curve, cap, XP sources and unlocks (PROGRESSION.md)
  disciplineTemplates/<id>.json5  gameplay: disciplines made from parts, curves rolled per seed
  origins/<id>.json5      gameplay: an origin - a people, a class, whatever slot it fills
  originTemplates/<id>.json5  gameplay: origins (classes) a world invents from parts
  talentTrees/<id>.json5  gameplay: a talent tree - tiers of nodes bought with points
  talentPools/<id>.json5  gameplay: talent nodes generated trees draw from
  rules/progression.json5 gameplay: the slots, the base template, "the" level, trainers, respec cost
  sounds/<id>.json5       feedback: a sound - synth layers or samples, falloff, variation (FEEDBACK.md)
  particles/<id>.json5    feedback: a particle effect - its emitters, one-shot or looping
  particleTextures/<id>.json5  feedback: a generated sprite texture - a dot, spark, smoke, rune...
  cues/<id>.json5         feedback: what plays together - sounds, effects, flash, flinch, shake, pause
  rules/feedback.json5    feedback: which cue each event plays, weapons, armours, surfaces, the mix
  sfx/<file>.wav          feedback: sample files sounds name (not read as json5)
  icons/<id>.json5        interface: an icon set - an atlas picture and each icon's cell; items and skills name icons (ICONS.md)
  rules/frontend.json5    front end: the title, the world behind the main menu and its camera, the
                          character stage, the menu's music, autosave and name rules (FRONTEND.md)
  dungeonStyles/<id>.json5  dungeons: a style - its sizes, branching, cover, its parts by tag (DUNGEONS.md)
  dungeonParts/<id>.json5   dungeons: a piece of a layout - sockets, colliders (boxes, stairs, spirals),
                          walk lines measured 6 m wide and high at load, spots for what fills it
  rules/dungeons.json5    dungeons: the least way through, which sockets join, how hard the generator tries
```

A definition's **id is its file name**: `materials/peat.json5` defines the material `peat`, and
anything refers to it as `"peat"`. Packs load in `priority` order (lowest first, then by folder
name), and a later pack's file **replaces** an earlier one with the same folder and name - that is
how one pack overrides another's biome or material.

Everything is checked at load. A mistake - a typo'd field, a missing material, a reference to a
step that does not exist - stops loading and the loading screen lists every problem with its file
and field.

Lists are kept in id order, and generation depends on that order (which biome an area rolls,
which species a tree becomes), so **adding or removing a biome, tree or grass kind reshuffles the
whole world**. Changing values inside a definition only changes what that definition touches.

## Colours

Either `"#rrggbb"` (what a colour picker gives you) or `[r, g, b]` with 0-1 channels.

## Graphs

Heights, tree densities, material weights and textures are all **graphs**: a few noises, then
steps that each compute one named value from earlier ones.

```json5
{
  noises: [{ name: "detail", type: "fbm", octaves: 4, frequency: 0.002, amplitude: 12, persistence: 0.4, lacunarity: 2 }],
  steps: [
    { output: "raw", op: "sample", noise: "detail" },
    { output: "result", op: "offset", input: "raw", amount: 7.5 },
  ],
}
```

Without `outputs`, the result is the last step. A graph with several results names them:
`outputs: { diffuse: "someStep", roughness: "otherStep" }`.

**Noises**: `fbm`, `ridged`, `billow` (each with `octaves`, `frequency`, `amplitude`,
`persistence`, `lacunarity`) and `worley` (`frequency`, `amplitude`, `mode`: `"f1"` the distance to the nearest point - round
stones, cells; `"edge"` the distance to a cell border - cracks; `"cell"` a random 0-1 value of the
nearest point's own, the same across its cell).
A worley noise is a ruled diagram unless shaped, all in cells: `warp` (0.2) bends each side, `sizeJitter` (0-0.5) makes neighbours differ in size, `round` (0.12) rounds the corners where edges meet - see `core/materials/cobblestone.json5`.
A `ridged` noise's crests are knife edges; `crest` (0-1: 0.2 softens them, 0.5 rounds them well over, even on the coarse far-away ground) rounds them at the same height.
In a texture, give `tileCycles` (cycles per texture tile) instead of `frequency`. Any noise can take
`stretch: [x, y]` to elongate its features - `[1, 5]` makes them five times taller than wide (bark
fissures, grain, streaks); a stretched texture still tiles.

Each graph's noises are its own, seeded by the graph and the noise's name. Give a noise
`shared: "someName"` and it is the same noise in every graph that shares that name - two material
rules can fray along one edge (see the biomes' forest floor and leafy grass).

`bricks` is courses of cells - bricks, ashlar, boards, roof tiles - for textures only:
`{ name: "stones", type: "bricks", tileCycles: [5, 8], stagger: 0.5, amplitude: 1, mode: "edge" }`
is 5 cells across and 8 courses up a tile, each course slid half a cell along from the one below
(`stagger` times the number of courses must be whole, so the tile meets itself). Its `mode` - or a
`sample` step's - reads it as `"edge"`, the distance to the nearest joint in courses (0 on a joint,
0.5 mid-cell), `"cell"`, a random 0-1 value of each cell's own, or `"u"` and `"v"`, where in its cell
a point is, 0-1 along and up it. See `core/buildingMaterials/roofTiles.json5`.

`scatter` lays shapes down on bare ground - Substance Designer's tile sampler - for chips, splinters,
straw, leaves, needles, gravel: `{ name: "chips", type: "scatter", tileCycles: 90, amplitude: 1,
shape: "chip", count: 2, density: 0.4, size: [0.35, 0.8], aspect: [0.25, 0.55], height: [0.5, 1] }`
is a grid of cells (`tileCycles` per tile), `count` shapes to a cell each kept by `density`, each at a
random point of its cell, turned between `rotation` degrees ([0, 360] by default), `size` cells long
and `aspect` of that wide, standing `height` tall - every one rolled on its own (a range, or one number
for all). `shape` is `"ellipse"` (a dome), `"splinter"` (a needle, pointed at both ends, ridged along
its middle) or `"chip"` (a flat flake, its edges bevelled). Where they overlap the taller shows. Its
`mode` - or a `sample` step's - reads it as `"height"` (0 on bare ground), `"cell"` (the showing
shape's own random 0-1 value, for its colour) or `"coverage"` (1 on any shape, 0 off them); sampled
a few pixels over, the coverage is the shapes' shadow on the ground. See
`core/materials/sawdustEarth.json5`.

`wave` is parallel bands rather than noise: `{ name: "ripple", type: "wave", frequency: [0, 0.05],
amplitude: 1, shape: "saw" }`. `frequency` is cycles per unit along x and along y, so `[0, f]` gives
horizontal stripes and `[f, f]` diagonal ones; in a texture it is `tileCycles: [x, y]`, which must be
whole numbers so the bands meet at the tile's edge. `shape` is `"sine"` (the default), `"triangle"`
(sharp crests, straight flanks) or `"saw"` (a slow climb and a sudden drop - a sand ripple's lee
side). It runs -1..1 times `amplitude`. Straight, it is a ruler; sampled with an `offset` warp it
becomes wood grain, sand ripples or marble.

A `"triangle"` can lean and round its corners: `rise` is the share of each band spent climbing (0.5
by default, symmetric; 0.8 climbs slowly and drops steeply), and `crest` and `trough` round off its
top and bottom over that share of a band (0, sharp, by default; at most the shorter flank). Out in
the world, `frequency` can instead be one number with a `direction` in degrees (from +x towards +z)
for the bands to run across - both can be rolled, so each area lies its own way. A dune field is
one of these (see `core/biomes/sandSea.json5`): `rise: 0.8` and a height about a tenth of the
spacing give a dune's ~8-degree windward slope and ~30-degree slip face.

**Steps** (`input`, `a`, `b` and a `mix`'s `t` name earlier steps):

| op | fields | |
|---|---|---|
| `sample` | `noise`, `offset?`, `mode?` | the named noise; with `offset: [stepX, stepY]`, sampled at this point moved by those two steps' values (domain warping - bends straight features into wandering ones). `mode` reads a worley noise as another mode, from the same points - outline stones with `"f1"` and give each its own shade with `"cell"` |
| `constant` | `value` | a number |
| `input` | `name` | a value of the ground at this point (below) |
| `color` | `value` | a colour |
| `colorRamp` | `input`, `stops: [{ at, color }]` | a number through a gradient |
| `scale` / `offset` / `power` | `input`, `factor` / `amount` / `exponent` | |
| `abs`, `invert` (1 - x), `luminance` | `input` | |
| `sin` | `input`, `cycles` | sin(2π · input · cycles), -1..1: any signal into repeating bands. On a noise the bands follow its contours (agate, marble); on `height`, strata |
| `clamp` | `input`, `min`, `max` | |
| `remap` | `input`, `inMin`, `inMax`, `outMin`, `outMax` | linear, not clamped |
| `mask` | `input`, `at`, `off` | 1 at `at`, 0 at `off`, clamped - `at` may be either side |
| `terrace` | `input`, `step`, `riser` | steps `step` apart, each a level tread then a rise over its last `riser` share (0-1, eased): on a height, ledges and short drops |
| `add`, `subtract`, `multiply`, `max`, `min` | `a`, `b` | |
| `smoothMax`, `smoothMin` | `a`, `b`, `k` | `max`/`min` with the corner rounded over `k`: on a height, `smoothMax` with a level is a flat valley floor the slopes ease onto, `smoothMin` a plateau |
| `lerp` | `a`, `b`, `t` (a number) | |
| `mix` | `a`, `b`, `t` (a step) | |

Mixing a colour and a number works channel by channel.

**Inputs** a material layer can read: `height`, `slope` (the ground normal's up component: 1 is
flat, 0 vertical), `slopeFacing` (positive facing north), `reliefCurvature` (positive in hollows
and valleys, negative on ridges), `landmass`, `lakeFactor`, `riverGap` and `roadGap` (distance to
the nearest river / road centreline - a river's waterline is ~22 out at its source, ~62 at its
mouth), and `treeCover` (0-1, how wooded the ground is: the trees' own density graphs and rules,
as smooth as they are, so a forest floor can follow a wood and leave its clearings to meadow). A
tree density graph reads `height`, `slope` (here 0 is
flat, 1 vertical), `riverGap`, `roadGap`, `lakeFactor` and `areaBorderGap`.

### Generators

Anywhere a value is expected, `{ generator: "<name>", ...params }` produces it instead:

| generator | makes | params |
|---|---|---|
| `detailHeight` | a height graph: one fbm noise plus an offset | `amplitude`, `frequency`, `offset`, `octaves?` (4), `persistence?` (0.4) |
| `standDensity` | a tree or bush density for one species | `kind` (or `tree`), `frequency` (stand size), `openAt`, `fullAt` (noise values for none / full), `peak` |
| `rockDensity` | a boulder density: a thin scatter as `standDensity`, plus more where stone collects, in clusters | the same, and optional `footOfSlope` (flattish ground with 16 m of ground rising above it within 30 m), `riverShore` and `lakeShore` (the waterline, ground -0.1 to 0.3, half in the water) - each its density at its fullest |
| `twoSpecies` | a tree density split between two species | `lower`, `upper`, `noises`, `cover` (steps ending in `cover`), `share` (steps ending in `share`) |
| `twoTone` | a material texture: one mottle between two colours | `base`, `variation`, `roughness`, `bumpStrength` |
| `grassland` | a grassy ground texture: clumps, curling blade strokes, ragged bare patches | `dark`, `light`, `soil`, `soilAmount` (0-1), `roughness`, `bumpStrength`, and optionally fallen `leaves` (0-1) in `leafColors: [dark, light]` |
| `snowCover` | a ground layer of snow: ragged patches over a share of the ground, lying longest in hollows and on north faces, plus an optional snow line; none under the water or at its very edge | `id`, `amount` (0-1 of the ground), and optionally `frequency` (patch size, 0.008), `material` ("snow"), `drifts` (pull into hollows, 0.6), `north` (pull onto north faces, 1.5), `line: [start, full]` (heights), `strength` (2), `chance` |

Generators are code (`src/world/content/generators.ts`); anything they make can also be written
out in full.

## Biomes

```json5
{
  name: "Plains",
  voice: "verdant",           // a voices/ id
  spawnWeight: 2,             // relative chance an area rolls this biome
  lakeChance: 0.05,           // chance a cell becomes a lake (optional, 0)
  borderType: "mountain",     // "mountain" raises border hills (optional, "mountain")
  settlement: ["farmVillage", "marketTown"], // settlements/ styles, or one (optional: none, nobody settles here)
  height: { ... },            // graph: the ground's height
  relief: { ... },            // graph (optional): rock relief added on top - see below
  trees: { ... },             // graph (optional): one output per tree kind, each a 0-1 density
  bushes: { ... },            // graph (optional): the same per bush kind, on a denser lattice of its own
  rocks: { ... },             // graph (optional): the same per rock kind, on the trees' own lattice
  treeTints: [                // optional: recolour this biome's trees, bushes and boulders, rule by rule
    { kinds: ["boulder"], stone: { hue: 10, spread: { value: 0.15 } } },
    { kinds: ["pine"], leaves: { hue: 20 } },   // a tree takes the first rule for its kind...
    {                                           // ...or the first naming no kinds
      leaves: { hue: -40, saturation: 1.2, spread: { hue: 25, saturation: 0.2, value: 0.1 } },
      bark: { value: 0.8 },
    },
  ],
  treeRules: {                // optional, each range falls back to defaults.json5
    shore: [1.5, 6],          // ground height where trees fade in above the water
    line: [70, 95],           // ground height where they fade out: the treeline
    slope: [0.3, 0.72],       // steepness (0 flat, 1 vertical) where they fade out
  },
  ground: {
    base: "grass",            // material wherever no layer outweighs it
    road: "track",            // what roads through this biome are made of
    adjust: { hue, saturation, value, tint },   // optional: recolours all of this biome's ground (see Materials)
    tints: [                  // optional: recolour one family of materials only, after adjust
      { family: "grassland", hue: -30, saturation: 1.2 },   // the meadows turn; roads and rock do not
    ],
    grass: [                  // optional: grass grown on one family of materials, on top of their own -
      { family: "grassland", kind: "clover", density: 0.8, color: [0.36, 0.56, 0.24], chance: 0.35 },
    ],                        // with a chance on each, every area its own flowers (see core/biomes/meadow.json5)
    layers: [                 // material rules for this biome only, on top of layers/
      { id: "plains-dry", material: "grassDry", weight: { ... } },  // id is optional; it seeds the graph's noise
    ],
  },
  sky: { horizon, zenith, cloud, fogStart? },   // horizon is also the fog colour
  light: {
    sunPeak: 65, moonPeak: 45,                   // degrees above the horizon at noon / midnight
    // optional, else defaults.json5: ambientDay, ambientDayIntensity, sunHorizon, sunZenith, sunIntensity
    // optional, else derived from the day: ambientNight, ambientNightIntensity, moonColor, moonIntensity
  },
}
```

Layer weights are shares: they are summed with the universal layers and scaled to fit, and the
base material fills whatever is left. A weight above 1 wins more of a point than the others.

A `treeTints` part (`leaves`, `bark`, or a boulder's `stone`) is a colour adjustment like a material's `adjust` (see
Materials), applied to the finished colour - it can turn a green crown red or blue. Its `spread`
lets each tree stray from it: up to `hue` degrees either way, and `saturation` and `value` as a
fraction either way, so a wood is many shades of its colour rather than one. Each area draws its
trees in 8 shades of each rule.

A rule's `snow` (0-1) lays snow on what it covers: on a boulder's top, and further down its sides the
more there is; on a tree's upper faces - a conifer's tiers, a crown's top - and along its limbs. E.g. `{ kinds: ["boulder"], snow: { range: [0.2, 0.6] } }`.

A `relief` (see `core/biomes/maquis.json5`) is rock added to the height, as real ground - the
character stands on it and the trees grow on it. It is a graph with two inputs: `height`, the ground
as the biome's `height` and the world's bedrock made it, and `steepness`, the sine of that ground's
slope, so the rock can come only where the ground is already steep: `terrace` the height into ledges
and subtract the height to get what the steps add, add a ridged rock-formation noise for crags, and
multiply the lot by a mask on `steepness`. It costs two more evaluations of the height per point, in
a biome that has one.

The biome's `height` graph itself can read `bedrock`: the world's bedrock under it, which the
height is added to. Subtract it from a level and the result is that level in the world, not over
the bedrock's swells of several metres - `smoothMax` the hills against it for a dead-level floor
(see `core/biomes/saltFlat.json5`).

### Rolls: every area its own

Each area of the world rolls its biome afresh, so no two forests are quite the same forest. Every
area's noises are seeded by the area itself - its hills, stands and ground patterns are its own
without asking - and a biome can leave any value to the dice:

```json5
height: { generator: "detailHeight", amplitude: { range: [32, 50] }, frequency: 0.0014, offset: 27 },
bushes: { chance: 0.8, generator: "standDensity", kind: "hazel", ... },   // 1 in 5 forests has no hazel
ground: {
  base: { oneOf: ["grass", "grassDry"] },
  adjust: { hue: { range: [-8, 8] }, saturation: { range: [0.85, 1.15] } },
},
sky: { horizon: { between: ["#a4baac", "#b4c0a0"] }, ... },
settlement: { oneOf: ["farmVillage", null] },                // null: this area is not settled
```

- `{ range: [min, max] }` - a number between the two; `integer: true` for a whole one.
- `{ between: [colour, colour] }` - a colour on the way from one to the other.
- `{ oneOf: [...] }` - one of the options, each as likely; `null` leaves the field out.
- `chance: p` on any object - kept with probability p, otherwise taken out of its list or its field.

They work anywhere in a biome file, generator parameters and weight graphs included, and nest (an
option can hold ranges). Only `name` and `spawnWeight` cannot roll: they pick the biome for an area
before the area rolls it. When the packs load, each biome is also read at its extremes - every
range at both ends, every option, every chance kept and dropped - so a roll that would break it is
reported then, not in some far-off area. On its own (the workbench, the biome list) a biome is its
middle roll: ranges at their middle, the first option, everything with a chance kept.

Rolls on their own are independent, so two values that ought to agree - snow on the ground and
snow on the trees - can land far apart. A biome's `params` are rolled first, once per area, and
anything in the file can follow one:

```json5
params: { snow: { range: [0, 1] } },
...
{ generator: "snowCover", id: "snow", amount: { param: "snow", to: [0.7, 1] } },
treeTints: [{ snow: { param: "snow", to: [0.3, 0.85] }, ... }],
```

- `{ param: name, to: [a, b] }` - the param mapped from 0-1 onto a to b (two numbers or two
  colours); without `to`, the param itself.

A param is any number, rolled like anything else (a range, a oneOf); `params` itself is not part of
the biome.

A biome's `ground.adjust` gives each area its own variant of every material it draws - one more
entry in the material table, never another texture.

## Materials

```json5
{
  name: "Peat",
  texture: { bumpStrength: 1, pipeline: { ..., outputs: { diffuse: "...", roughness: "...", height: "..." } } },
  grass: [{ kind: "meadow", density: 2, color: [0.4, 0.5, 0.3] }],   // tufts per m2 at full weight
  clearsGrass: 0,             // > 0 removes grass under it (roads use 2)
  detail: { scale: 7.3, strength: 0.55 },   // optional, else defaults.json5's materialDetail
  uvScale: 1,                // laid this many times smaller: 2 puts the 50 m tile on 25 m - author
                             // everything twice the size (and bumpStrength twice) for twice the texels
  floats: false,             // true: floats on the water (duckweed) - see below
}
```

A material with `floats: true` (see `core/materials/duckweed.json5`) floats on the water rather than
lying on the ground. A biome lays it with an ordinary layer, but under the water it is left out of the
bed's blend and drawn instead on a sheet at the water's surface: its weight is how much of the water
it covers (a mat shows where that, raised or lowered by the texture's own `height`, is over half, so
it breaks up raggedly through its own thin spots), and above the water it is nothing. Run its layer a
little past the waterline - the bank hides it there - so a mat reaches the shore, and lay something
that looks like it on the bank (`core/materials/strandedDuckweed.json5` borrows its texture) so the
cut edge lands on more of the same. Keep other layers off the water where it lies: weights share
out, and one crowding it under half leaves the water bare. Ice is one too (see
`core/materials/pondIce.json5`, and `core/biomes/frozenBog.json5` freezing a share of its pools): a
texture whose height is near full everywhere covers a pool to its edge. Mind the shore - a triangle
blends only three materials, so a floating layer running far up the bank, among snow, frost and the
rest, leaves faceted edges where they crowd one another out.

`diffuse` is required; `roughness` (0 shiny - 1 matte) and `height` (0-1, drives the bump map) are
optional. A texture is one 50 m tile, baked at load - every texture costs about 11 MB of GPU
memory, and only textures something uses are baked.

A material can instead draw another material's texture, recoloured - a paler meadow, a redder sand -
for no bake and no memory of its own:

```json5
{
  name: "Faded Grass",
  textureFrom: "grass",                 // the material whose texture this one draws (one with its own)
  adjust: { hue: -10, saturation: 0.5, value: 1.4, tint: [1, 0.96, 0.9] },
  grass: [ ... ],                       // its own grass, detail and clearsGrass as usual
}
```

`adjust` works on any material, with its own texture or a borrowed one, and every key is optional:
`hue` turns the colours around the grey axis (degrees, -180 to 180), `saturation` scales how far
they stand from grey (0 grey, 1 unchanged), `value` scales brightness, and `tint` multiplies each
channel. Applied in that order, in the terrain shader; the workbench's texture view shows the
result. Only colour changes - the relief, roughness and height blend are the texture's own.

`family: "grassland"` puts a material in a family, for a biome's `ground.tints`: a tint recolours
every material of its family in an area at once - the meadow, the weeds and the dry grass shift
together - and leaves everything else alone. The grass a recoloured material grows is recoloured
with it (its flowers keep their own colours).

On the ground each texture is drawn three times over: as baked; again `detail.scale` times smaller,
its light and dark and its bumps deepening the baked ones by `detail.strength` (so a 1 m feature
turns up again as 14 cm grain up close - `strength: 0` turns it off); and hugely enlarged and
blurred, for slow patches of lighter and darker ground that do not repeat with the tile. Where
materials meet, `height` decides the edge: the one standing higher wins its high points first -
pebbles come through the sand, leaves lie on the grass, snow fills the rock's hollows - so give a
material with pieces on it (stones, leaves, clumps) a height that rises over them.

Stones, leaves and cobbles are best made from a worley noise: domes around its points (`f1`, masked
and raised to a power under 1 for a rounded top), sized and coloured each its own by the same
noise read as `cell` - see `core/materials/pebbles.json5`. Faceted, angular stones come from the
`edge` mode, which peaks at each point and falls to nothing at the cell's border - see
`core/materials/gravel.json5`.

## Universal layers

`layers/<id>.json5` is `{ material, weight }`, checked in every biome. Exactly one layer has
`roadSurface: true`: it paints each biome's own `ground.road`, and its `material` is the fallback.

## Grass, trees and bushes

See `core/grass/*.json5` and `core/trees/*.json5`. Grass: tuft `width`/`height` in metres,
`sway`, `fadeStart`/`fadeEnd` (camera distance where tufts shrink away - capped in practice by the
first level-of-detail ring), an optional `cluster: { scale, coverage }` for patches, and `blades`
describing the baked blade texture. A flowering kind gives `blades.flowerHeads: { count, radius,
colors: [...] }`, and each tuft's petals take one of its colours. `shape` is how a head is drawn -
`flower` (round petals, the default), `daisy` (rays round an eye), `cup` (a tulip in profile),
`bell` (hanging bells), `raceme` (a spire of florets, lupin), `umbel` (a flat dome of tiny florets,
yarrow), `globe` (a ball, clover or thistle), `spike` (a cattail) or `plume` (a reed's feathery panicle,
nodding one way - see `core/grass/reed.json5`); `petals` is its count of petals,
bells, florets or rays, and `eye: [r, g, b]` colours a flower's centre. At most 32 grass kinds in total.

Trees come in two models. `model: "branching"` (see `core/trees/broadleaf.json5`) is generated:
a trunk with a flared base and roots diving into the ground, main branches carrying twigs, and leaf
clumps - crossed cards cut out of a generated texture - at the branch and twig tips, along the outer
branches and on top. Its sections:

- `trunk`: `height`, `radius`/`topRadius`, `lean`, `wobble`, `flare`/`flareHeight`, `sides`, `rings`,
  and optionally `bulge` - the trunk swells to 1 + `bulge` times its girth around `bulgeAt` of the
  way up (default 0.35), a baobab's bottle
- `roots`: `count`, `length`, `radius` (of the trunk's), `drop` (how deep the ends dive), `sides`, `rings`,
  and optionally `buttress: { height, thickness }` - a jungle giant's plank roots instead of round
  ones: wedges on edge, thick at the foot, leaving the trunk `height` metres up and sweeping down to
  dive into the ground at their ends (see `core/trees/kapok.json5`) - or `stilt: [low, high]`, a
  mangrove's props: each root leaves the trunk somewhere between those heights and dives or arches
  down into the ground, and the trunk narrows towards the ground above them (see
  `core/trees/mangrove.json5`)
- `branches`: `count`, `from` (fraction of the trunk's height), `length`, `radius`, `angle` (degrees
  from vertical), `arc` (how much they curve back up; below 0, over and outwards), `sides`, `rings`,
  `twigs` likewise, and optionally `broken` - the share of branches and twigs snapped off short - and
  `crook` - how crooked a limb grows: it kinks off its line at every ring by up to this share of its
  length, the kinks adding up (0 straight, 0.2 gnarled, 0.36 a cloud-forest giant's). Also optional:
  `to` (default 1) - the branches leave the trunk between `from` and `to` of its height; `taper`
  (default 0.78) - the share of its girth a branch loses by its tip; and `bend` (default 2) - its rise
  goes as along^`bend`, so a high one runs out straight and turns up at an elbow, a cactus's arm
- `leaves`: `size` of a card, `cards` per clump, clumps `alongBranch` and on `top`, `spread`, and
  optionally `squash` (a clump's height for its width: below 1, flattened) and `level` (0-1, how far
  every clump is pulled up to the crown's top layer - with a low `squash`, an acacia's umbrella)
- `bark`: `tile` (metres of trunk per texture repeat) and `texture`, a texture graph exactly like a
  material's - u runs around a limb, v along it
- `ribs: { count, depth }` (optional) makes it a cactus (see `core/trees/cactus.json5`): the trunk and
  branches pleated into `count` rounded ribs with sharp grooves between, `depth` of their radius deep,
  and their ends rounded off into domes rather than tapering to points - the bark is then its skin
- `foliage`: the `broadleaf` clump texture - `dark`/`light`, `leaves` per clump, `leafLength`/`leafWidth`
  - or `featherSpray` (see `core/trees/baldCypress.json5`), the same keys painting `leaves` feathery
  sprays per clump instead: a thin twig `leafLength` of the clump long, lined both sides with short flat
  needles `leafWidth` of it long, shortening to its tip. Either may add `moss` (below)
- `variants`: how many different trees are generated from all this; each placed tree is one of them

`vines: { count, length, radius, loops }` hangs lianas from the limbs (see
`core/trees/cloudGiant.json5`): woody strands dropping `length` metres from along a branch's outer
half, stopping short of the ground, or - a `loops` share of them - slung between two limbs, sagging.
They are drawn with the bark, and left off a distant tree. With `leaves: { width, tile? }` a strand is
a willow's whip instead (see `core/trees/willow.json5`): arching up and out off its limb - square to
it near the trunk, running on outwards towards the limb's end - then falling, a ribbon `width` metres
wide with the leaf atlas repeated down it every `tile` metres (default `width`), twisting as it
falls. Its atlas is `willowWhip`: a stem and `leaves` narrow leaves to each width of whip. A leafy
tree needs neither `leaves` nor a `crown`; a distant one keeps every other whip. `arch` scales how
far a whip arches up and out before it falls (default 1; 0.1 all but hangs straight down) and
`taper` narrows it along its length (default 0; 1 to a point), the atlas cropped towards its middle
rather than squeezed.

A tree with leaf clumps can hang moss from its limbs that way too (see `core/trees/baldCypress.json5`):
leafy vines with little `arch`, and `moss` on its clump `foliage` - `{ dark, light, threads, curls?,
sway? }`, fine wavy threads down a strand, `curls` short curls off each per tile, each wandering up to
`sway` of the strand's width. The clumps then keep to half the atlas and the moss takes the other
half. `moss: { oneOf: [a, b] }` paints two kinds, and every tree picks one for all its strands.

Leave out both `leaves` and `foliage` for a bare tree - all wood, no leaves (see
`core/trees/deadTree.json5`).

A `crown` puts a fern's fronds on top of the trunk - a tree fern's, and later a palm's (see
`core/trees/treeFern.json5`): the same settings as a bush's `fronds` (below), its fronds growing out
of the trunk's tapering tip. With a crown, `leaves` may be left out and `foliage` is a bush atlas
(`builder: "fern"`, `"palmFrond"` - leaflets all near one length, for many thin ones, see
`core/trees/palm.json5` - or one of the broad-leaf builders). A frond bends in the wind from its root.

A tree kind with `wetFeet: true` (a mangrove) stands with its feet in the water: its zone's shore
rule does not hold it back from the waterline.

Trees in distant chunks are drawn with fewer sides and no twigs - the same tree, and the same leaves.

`model: "conifer"` (see `core/trees/pine.json5`) is generated too, differently: a tall tapering
trunk and a crown of stacked open cones - no base to a cone - each a ring of branches from the
trunk out to a drooping rim, every branch a square card showing one of four generated fir-branch
sprays drawn along its diagonal, mirrored at random, its sides arching down. Its sections:

- `trunk`: `height`, `radius`/`topRadius`, `lean`, `bend` (how far the foot sweeps out before the
  trunk straightens up, metres), `wobble` (a slow sway), `flare`/`flareHeight`, `sides`, `rings`
- `roots`: as a branching tree's, shallower
- `tiers`: `count`, `from` (the lowest rim, as a fraction of the trunk's height), `radius` and
  `height` as `[lowest, topmost]` (graded between; a height below 0 sweeps a tier's branches up
  from the trunk rather than letting them fall - an Italian cypress's), `droop` (how far each branch bends over - its height falls as
  along^(1 + droop), so 0 is straight and 0.6 leaves the middle a third of the way down), `panels` (branches round a cone, each a
  square card along its diagonal), `breadth` (a branch's width for its length, 1 = the spray's own
  proportions), `arch` (how far its sides fold down from the stem), `tilt` (how far a tier tips),
  `variety` (how much each branch differs: its length by up to this fraction either way, its bend
  by twice that, its drop and width by less)
- `bark`: as a branching tree's
- `foliage`: the `firSpray` atlas - `dark`/`light` needles (old growth to fresh tips), `twig`
  colour, `twigs` down each side, `needleLength`/`needleWidth`/`needleGap` as fractions of a spray

`model: "primitive"` (the default; see `core/trees/palm.json5`) is a `trunk` cylinder and a `crown`
built by one of `sphereCrown`, `tieredCones` or `frondCrown`.

Both take `tint: [dark, light]` - each tree's foliage is multiplied by a random mix of the two - and
an optional `scale: [min, max]` (else `treeScale` from defaults.json5) each tree is sized by at random.

A kind with `growsOld: true` has old trees among its young: defaults.json5's `oldTrees: { share,
size }` makes that share of the tree lattice old, `size` times as big (on top of `scale`). Two trees
stand at least 20 m times the average of their sizes apart, so an old tree clears the young ones
from under its crown. Whether a spot holds an old tree is decided before its species is, so a kind
that does not grow old leaves a small clearing there around a young tree.

Whatever a biome's tree graph asks for, nothing grows in a lake or a road cut.

Bushes (`bushes/<id>.json5`, see `core/bushes/hazel.json5`) have no wood at all: `cards` large cards
crossed through the middle each show a whole bush from the side - stems rising from one root and
forking, leaves over their upper part - and `clumps` smaller crossed cards of `clumpSize` sit over
its top for volume. `width` and `height` are ranges in metres, and `variants`, `tint` and `scale`
work as for trees. `foliage` is the generated `leafyBush` atlas: `dark`/`light` leaves, `stem`
colour, `stems` (a range) rising from the ground, `leaves` per side view, `leafLength`/`leafWidth`,
and `bare`, the bottom fraction where only the stems show. `flowers: { colors, clusters, size }`
puts it in flower (see `core/bushes/oleander.json5`): `clusters` bunches of five-petalled flowers
`size` across over its outer, upper leaves; with two colours, every bush flowers in one of them,
alternate variants the other.

A bush with `fronds` (see `core/bushes/fern.json5`) is built of fronds instead of cards: `count` of
them round one root, each a strip of `segments` quads `length` long and `width` wide, setting off
`angle` degrees from vertical and curling `curl` degrees further over by its tip, its midrib `fold`
of its width above its edges. Its `foliage` is the `fern` atlas - four single fronds, `leaves`
pairs of leaflets `leafLength`/`leafWidth` in size - and `width`/`height` are only its bounds.

A frond can stand on a bare stalk: `stalk: { length, width }` (metres, before the frond's own
`length`) - a banana's or an elephant ear's leaf on its stem (see `core/bushes/banana.json5`,
`core/bushes/elephantEar.json5`). Such a leaf wants a broad-leaf atlas, one leaf per cell with its
stalk painted in: `paddleLeaf` (a long paddle, torn in `leaves` slits from its edges) or `heartLeaf`
(a heart, `leaves` veins fanning from the stalk), `leafWidth` the blade's half-width as a share of
the cell. A frond's underside is shaded as seen through the leaf, half as bright as its top, and its
top catches a gloss.

Any bush can grow in beds: `bed: { plants, spread }` places `plants` (a range) of it together, the
others up to `spread` metres (times its scale) round the first, each its own size and turn and
standing on its own ground - the bush lattice alone keeps bushes some 3 m apart. A bush casts its
shadow only near the camera.

Boulders (`rocks/<id>.json5`, see `core/rocks/boulder.json5`) are generated lumps of stone: a
sphere of `radius` metres swollen and dented by `lumps` (a fraction of the radius), narrowed towards
its top by `taper` (0-1, optional: near 1 a spire - see `core/rocks/termiteMound.json5`), squashed to
`squash` of its width and stretched to `stretch` times it (ranges, each variant somewhere in them),
with `facets` (a range) flat faces sheared off it up to `facetDepth` deep, tipped up to `tilt`
degrees and sunk `sink` of its height into the ground (a range - each variant somewhere in it - so
some sit on the ground and some are half buried). `stone` is its texture, laid on from three
sides: `{ tile, material }` borrows a material's texture and colour (the very bake the ground uses),
`{ tile, texture }` is a graph of its own, and either can take an `adjust`. `variants`, `tint`,
`scale` and `growsOld` work as for trees - an old boulder is the size of a house.

A biome places boulders with its `rocks` graph, one output per rock kind (usually a `rockDensity`),
on a 9 m lattice of their own - dense enough to pile up - keeping clear of tree trunks, with bushes
keeping clear of them. Besides the usual inputs a rock graph can read `uphill`: how far the ground
within 30 m rises above the point, high at the foot of a slope. Boulders keep out of road cuts and
deep water (below -1.2; the water is at 0), but not the `treeRules` - they lie above the treeline,
on the shore and on steep ground as readily as anywhere, each tipped to lie along the slope under it
(up to about 40 degrees). They are not a wood, so they leave the ground under them as it is, and
are placed out to about 800 m. A `treeTints` rule's `stone` recolours them: without a rule naming them, they take the
first rule naming no kinds, whose `stone` is usually unset and leaves them as they are.

Bushes scatter on a 6 m lattice of their own, so they never take a tree's place. They keep clear of
the trees' trunks and gather in their shade: a bush density is met in full under a crown and only in
part out in the open, both sized by each tree's own scale. The biome's `treeRules` apply to them
too, though they come closer to roads. They are only placed within about 400 m of the camera.

## Settlement styles

See `core/settlements/farmVillage.json5`, `marketTown.json5` and `stoneVillage.json5`. A style
gives the tiers it builds (`hamlet`, `village`, `town` - any of them; a market town is never a
hamlet) their radius, street pattern and how full their plots are; and its houses - the buildings
(see Buildings below) its plots are built with, how far back from the street they stand and the
gaps between them. A biome names one style or a list of them: each place takes one of those that
build the tier its ground earned, each as likely - or, where none does, the nearest tier one builds.

Each of its buildings is picked for a plot as often as its weight over the sum of all those that
may stand there:

```json5
{ building: "barn", weight: 2, ring: [0.5, 1] },          // only out past half the radius
{ building: "shopHouse", weight: 3, streets: ["main"] },  // only along main streets
{ building: "inn", weight: 0, min: 1, max: 1, tiers: ["village"], ring: [0, 0.5] },
```

`ring` is how far out from the centre the plot is, as a fraction of the radius; `streets` limits it
to `main` or `side` streets and `tiers` to those tiers (all, if not given). The first `min` of a
building are built before anything else, at the first plots where they may stand - so a village
always has its inn by the square - and no more than `max` are. A building that does not fit a plot
is tried a few steps further along before another is picked; one still owed that gives up at a spot
lets an ordinary pick stand there, so a building too big for the stretch it is owed on does not
leave it empty. Each house is its own variant of its building, and takes the ground its model says
it needs. Which tier a place becomes, and the rules for gates, streets and levelling plots, are the
same for every style.

The land is cut into plots that share their borders, the way it would be drawn on paper: along each
side of each street a row, back to a line parallel to the street - `houses.plotDepth` (a range,
metres past the street's edge, rolled per side of each street) - and each row cut along the street
into one plot per house. Where two rows meet at a corner wider than 135 degrees the line between
them halves it; at a sharper one the stronger row (a main street's, else the street laid first)
runs straight on to the other street and the other row starts behind it. Main streets' rows carry
on through the central junction to the next main street round, so its corners are plots too. A
stretch of a row left without a house, shorter than 20 m, goes to the plot beside it; a side street
nothing was built along is dropped and the land cut again without it, and side streets keep a row's
depth from every other street. The town's edge is an uneven octagon about `radius` out. The square
(`squareRadius`) is for now no more than the street junction. Each building's own ground on its plot
is its `plot` (see Buildings), and so are its fences: `houses.fences` and `houses.gates` say which
fence stands where two meet and what gates are set in them. `npm run probe -- scripts/tools/townMap.mjs [config] [seed]` draws a
world's settlements - streets, plots, houses, entrances - to an SVG and PNG, no game needed (its
header lists the options).

## Cell features

Settlements come first, counted per zone by the biome's `settlements` rows (default in `defaults.json5`):
`[{ chance: 1, kinds: { settlement: 1 } }, { chance: 0.7, kinds: { settlement: 1, smallSettlement: 3 } }]` -
each row one more settlement with its `chance`, of a kind drawn from `kinds` by weight (feature kinds of
type `settlement`). How many is decided first; then every cell of the zone is scored and the best ground
taken, 900 m apart at least. A zone always gets its best ground, even where none passes the rules (level,
dry, away from the border): the least amiss then. A settlement's cell holds nothing else.

Every other land cell has room for one major feature, from its biome's `features` list -
`[{ feature: "quarry", odds: 0.7 }, { feature: "mine", odds: 0.5 }]`, each as likely as its odds
over the sum of them all - never a settlement. Cave mouths are rolled per cell; the rest are placed by zone
(PLACEMENT.md): a zone gets `featureFill` (`[low, high]`, 0-1, drawn once per zone; the default is in
`defaults.json5`) times its open cells - those settlements and caves left - and the odds decide only
which kinds fill that number, each at the ground that suits it best. A zone whose ground suits fewer
ends up with fewer.

A kind's `type` picks the code that places it and shapes its ground. `settlement`
(`core/features/settlement.json5`) takes nothing else: settlements choose level, dry, inland ground
and are laid out in the biome's own `settlement` style; a zone whose biome names no style gets none.
Everything else keeps clear of them, and they are what the road network connects. For a `quarry`
see `core/features/quarry.json5`. Its own block (`quarry: {...}`) sizes it, each range rolled per
feature. `clearing` is how far past its edge trees, bushes and stones are cleared (they also go from
any ground it cut or filled). `stumps` (0-1, none by default) is the share of the trees it clears
left standing as their stumps - each its kind's own, sawn off about knee high - past a compound's
own circle; an old tree there is spared, left standing whole. `road` gives it a track to the nearest road - `width` against a road's
1, `maxLength` the furthest it looks for one - and the roads themselves keep off its ground.
`ground` paints it: a material laid over everything else, with a weight graph that can read
`featureGap` (distance past the feature's edge, 0 inside it) and `featureDepth` (how far the ground
was cut or built up there), besides the usual inputs. A biome's own layers can read those too.

## Buildings

A building is an asset of its own, as a tree is: one file, and any number of variants from a seed.
Features place them. How one is built is up to its generator, named by `type` - a house, a tent and
a round tower have little in common - and the generator's settings sit in a block under its name.
There are two:

- `boxes`, the placeholder: a main box with a door patch and smaller boxes against its sides and
  back (see `core/buildings/placeholderHouse.json5`).
- `house`, a traditional house (see `core/buildings/cottage.json5`, `townHouse.json5` for one of
  several storeys, and `chapel.json5` for a tower). Its plan is tiles - each one bay of wall - in a
  main block (`width` along the front, `depth` back from it) and whatever its plan generator lays
  out round it (see House plans below). From the plan come a plinth, walls, a door in a middle bay of
  the front and windows in other bays, the walls' framing (`framing`, a framing part - none if left
  out), and the roofs (`roof`, a roof part, over the main block and all that stand as tall). The main
  block stands `storeys` storeys tall (a range, ground floor
  included; 1 if left out) - the ground one `wallHeight` floor to ceiling, those over it
  `upperHeight` (as the ground one if left out) - over `cellars` cellars (0 if left out) dug
  `cellarHeight` deep each under the ground floor: nothing of a cellar shows yet but its deeper
  foundation, though wall extras can be put in one (in the plinth), and the building's levels are
  kept for interiors. A `jetty: { out, walls }` stands each storey over the ground one `out` further
  out than the one under it on those `walls` (`front`, `back`, `side`), the roof growing to match.
  Its storeys need not all have the same footprint (see House plans). Wherever a storey covers more
  than the one under it - an arcade, a jetty - its underside is closed with a ceiling, and an open
  ground storey is paved.
  Its door and windows are building parts (below). `doors` is a list of `{ part, weight }`, one picked per house.
  Everything else on the walls is `wallExtras`, a list of `{ part, priority, chance, maxCount, walls,
  storeys }`
  placed highest `priority` first (in list order where level): each tries every free spot - as many
  bays as the part spans - on the `walls` it may go on (`front`, `back`, `side`; all if left out) and
  the `storeys` (`cellar`, `ground`, `upper`; ground and upper if left out), in
  a random order, taking each with its `chance`, up to `maxCount` (no limit if left out). The bays a
  part takes - on every storey it rises through, as a chimney does - are not free to the extras after
  it, and a part may turn a spot down (a chimney by an
  inner corner, where another wing stands beside it). A door (a `framed` part with `sill: 0`) over the
  ground storey only goes where it opens onto a terrace - a balcony's door. Everything on the walls
  keeps clear of the framing's posts and its top beam.

A building that stands in settlements has a `plot` - its ground there, past its footprint (none if
left out: it stands on no plot of its own):

```json5
plot: { yard: 20, sides: [4, 8], at: { depth: ["back", "middle"] } },  // a farmhouse
```

`yard` is the least ground it needs behind it to its row's back line, metres - or, standing back or
in the middle, behind and in front together; a row too shallow for it is not built on with it.
`sides` is the ground at each side, to the plot's side borders (rolled per plot; narrower down to
its least where the street is cramped, wider where its house has to keep clear of a street at the
plot's end - a corner plot's). `at` says where on its plot it stands, each picked from its list per
house: `along` the street `left`, `centre` or `right` (as seen from the street), and `depth`
`front` (at the street, the yard behind), `middle` or `back` (the yard in front). Both default to
`["centre"]` and `["front"]`.

`fence` is what it fences its plot with: a list of `{ wall, chance }`, each `wall` a line prop (a
wall, a fence), one rolled per plot in order (the chances add up to at most 1; what is left, no
fence). `rearGate` (0-1, none if left out) is the chance its fence also has a gate at the back,
where the plot backs onto open ground - the country past the town's edge, or a plot left open:

```json5
plot: { yard: 20, sides: [4, 8], fence: [{ wall: "drystoneWall", chance: 0.4 }, { wall: "railFence", chance: 0.45 }], rearGate: 0.8 },
```

Each border is built once. One between two fenced plots takes the fence that comes first in their
style's `houses.fences` (`["drystoneWall", "railFence"]`: the wall wins); one only one of them
fences, that one's; along a street or open ground, the plot's own. A fence stops short of any house
it passes. Its gates are the style's `houses.gates` - `front` in front of the house's door where the
plot opens onto its street (and a corner plot's onto its other street), `rear` at the back; one not
given leaves a plain gap.

`ground: { front, back }` paints its yards (materials; either left out, the zone's own ground
there): the front yard is the plot between its street and the house's front wall, the back yard
the rest of it. Each covers its part of the plot, fading out a metre past its edge and into the
other across the front wall. The front yard is also graded: a ramp from the street's height at the
plot up to the house's floor. The back yard keeps the ground as it lies. Neither a house nor its
yard is painted as the street any more - its yards' ground is what lies round it.

`props` is what stands about its yards - a list of `{ prop | group, count, chance, yard, at }`:
`count` of it (rolled; 1 if left out), each made with `chance` (1), in the `front` yard or the
`back`, `at` its kind of spot - `house` (its back to a wall of the house facing that yard, not in
front of the door), `edge` (its back to the plot's edge, its fence) or `open` (anywhere in it,
turned any way; the default). Each keeps in its yard, off the plot's edge, the house and the
others, off the way from the door out to the street and round the plot's gates, and in the back
yard off ground too steep for it. No level ground is made under them - each stands on the ground
as it lies. One that finds no spot in a few tries is left out.

```json5
props: [
  { prop: "bench", chance: 0.4, yard: "front", at: "house" },
  { prop: "firewoodStack", chance: 0.8, yard: "back", at: "house" },
  { prop: "well", chance: 0.25, yard: "back", at: "open" },
],
```

### House plans

A house's `plan` lays out its tiles round the main block: which blocks it stands on, how many
storeys each stands through (its masses), and what tops each - a roof, and how its ends meet its
neighbours', or a terrace. Like a building it names its generator by `type`, its settings under the
generator's name; the house builds whatever it is handed - walls, framing, parts, roofs and terraces
all follow from the masses. There are two:

- `house` - the main block, maybe a wing out of the back (a T or an L, `backWing` its chance) and
  one out of a side (`sideWing`), each `wingLength` tiles long and `wingWidth` wide (always narrower
  than the main block; a block too small for the least width gets no wing). A wing may stand lower
  (`wingStoreys`, a range, no taller than the house; as tall if left out), topped with one of
  `lowTops` - a roof, stopping against the taller block's wall, or a terrace (the house's own roof
  if left out). With `setback: { chance, terraces }` the top storey stands back a tile from the
  front, a terrace before it; with `arcade: { chance, support }` the ground storey's front row is
  left open, the storeys over it standing on supports along its edge (both need two storeys or more
  - three for both - and a main block two tiles deep). Everything may be left out: `house: {}` is
  the main block alone.

  ```json5
  plan: { type: "house", house: { backWing: 0.5, sideWing: 0.35, wingLength: [1, 2], wingWidth: [2, 3] } },
  ```

- `tower` - the main block, its ridge running back from the front (a chapel's nave, a hall), and a
  square tower `width` tiles a side (held to the main block's width, centred on it) against one of
  its `ends` (`front`, `back`; one picked per house), standing `storeys` more storeys than the main
  block under its own `roof` - a hipped roof on a square tower is a pyramid. The main block's roof
  stops against the tower where the tower is as wide as it, and is gabled behind it where it is
  narrower. With the tower at the front the door is in its foot. Only the tower has storeys over
  the main block's, so extras for `upper` storeys go up the tower (a belfry's openings).

  ```json5
  plan: { type: "tower", tower: { width: [1, 2], ends: ["front", "back"], storeys: [2, 3], roof: "towerRoof" } },
  ```

### Interiors

Most houses cannot be gone into: their doors are shut and nothing is behind their walls. A house
with an `interior` can - see `core/buildings/inn.json5`, and INTERIORS.md at the repo root for the
plan. Like its plan, it names a generator by `type`, its settings under the generator's name. There
is one so far, `rooms`: a list of rooms, each with what it needs, laid out inside the house in
priority order, joined up from the front door - and nothing more, whatever space is left over
sealed off behind plain walls (and, with `fakeDoors` - a chance per room - the odd door that leads
nowhere).

```json5
interior: {
  type: "rooms",
  rooms: {
    exits: [1, 2],         // doors out: the front one, and maybe more on the ground walls of rooms
    fakeDoors: 0.4,
    rooms: [
      { room: "taproom", priority: 10, levels: [2, 2], tiles: [8, 12], at: "entrance", stair: true },
      { room: "kitchen", priority: 8, tiles: [3, 4], next: "taproom" },
      { room: "guestRoom", priority: 6, count: [2, 4], level: "upper", tiles: [2, 4] },
      { room: "cellar", priority: 4, chance: 0.8, level: "cellar", tiles: [3, 8], under: "taproom" },
    ],
  },
},
```

A room is a box of tiles one or more storeys tall (`levels`, 1 if left out), open through all of
them, starting on a `level` of its kind (`cellar`, `ground` - the default - or `upper`), `tiles` in
floor area, each side at least `minSide` tiles (1) and at most `maxSide` (no limit); `count` of them (1), each with `chance` (1). Placed highest `priority` first, each where
its needs hold, nearest the floor area rolled from `tiles`, as square as it can be, its sides along
the house's own walls where they can be, low, and beside or over a room already placed; one that
does not fit is left out. Its needs: `at: "entrance"` behind the front door (`near: "entrance"`
there if it can be); `next`, `under`, `over` a room type placed before it - beside it, below it,
over it; `windows` an outer wall; `oneBlock: true` to stay inside one block of the plan - the main
block, a wing, a lean-to - growing included; `through: true` to run through its block from the
front wall to the back (a bay of a stable). `stair`: the stairs up go in it - only a room that asks for them holds a stair, but for a cellar,
which holds its own way up.
Once all are placed, the rooms grow into the space left over - a row of tiles at a time, each in
turn, the one furthest under its most first - until none can: each up to its largest `tiles` times
`grow`, the interior's (1.5 if left out) or the room's own, its sides within `maxSide` - and
never drawn out longer than three times its width.

Rooms are joined up from the room behind the front door: by a door where two rooms' floors meet; by
a stair against a wall of a tall room up to a gallery round its upper storey, a door off the gallery
into a room beside it - an inn's guest rooms round its taproom; or by a stair through a floor, into
a room over it or up out of a cellar under it, the floor round it railed. A stair is two tiles long,
one where it rises less than a tile (a cellar's). A room that cannot be reached is left out. Doors
between rooms are always open - a shut door is a fake one, with nothing behind it. The front door
opens into the room behind it, and `exits` adds more doors out of ground-floor rooms - the back
first - each a real hole through the wall; a house whose front door finds no room behind it gets
one anyway. Doors over the ground storey are only ever ones onto terraces.

A room type (`rooms/`) is its style, the same through the room: what its `floor`, `walls`,
`ceiling` and `timber` (doors, frames, stairs, railings, shutters) are made of, each
`{ material, tints }` naming a building material; `beams` under the ceiling (none if left out);
its `stair` `solid` steps or `open` treads; its `windows` from inside - `glass`, the default: the
window part built again on the wall's inner face, the outside window turned about - or `shutters`
shut over them. Windows never let light or sight through. `underRoof: true` opens it up to the
roof where nothing of the house is over it - a loft, a lean-to's room: its ceiling the roof's
underside, its walls going up to it, its `beams` tying across at the top of its walls. `hearth: true`: it wants the chimney - a house's
chimneys try the walls behind such a room before any others. `stalls: { depth, height }`: a row of
stalls along its back wall, `depth` tiles deep (the rest of the room their aisle), one to a bay,
split by board partitions `height` high with a post at each one's open end, a trough of a manger in
each; no door opens into them.

Interiors are built only near (not in a building's far detail level). In the world the ground is
taken out over a cellar near the camera, so it can be seen into and walked in; the player walks on
the floors, stairs and galleries of a house they go into, and the camera closes in while they are
indoors. In the workbench, `Cut` cuts a building open over a level's floor - its plan - or through
its middle.

Every generator gives the same
result: geometry with its floor at height 0, the footprint centred, the front facing +z, and the
door on the front edge.

A house says what each part is made of - `parts: { walls, timber, stone, roof, plinth, door, glass }`,
each `{ material, tints }` - naming a building material and the tints, one picked per house, its
colour is multiplied by (1 is the material as it is). Timber is the posts, the frames, and the boards
under the roof and along its edges; stone is dressed stone trim - quoins, cornices, stone surrounds.

A building material (`buildingMaterials/`) is a texture graph like a ground material's, with `size` -
the metres one repeat covers, a number or `[across, up]` - and `shine`, 0 (matte) to 1 (glass: a
sharp glint of the sun, and the sky mirrored at a glancing angle). Every face of a building is
textured in metres, its texture's up running up the face - up a wall, up a roof's slope, so roof
tiles lie in rows along the eaves - and along a beam, so a post's grain runs up it and a lintel's
along it.

A building part (`buildingParts/`) is a piece a building generator leaves to a generator of its
own, so one house can wear timber frames or stone arches: the house works out where it goes and how
much room it has, the part builds itself there. Like a building it names its generator by `type`,
its settings under the generator's name. It takes no materials of its own - each of its pieces is
painted as one of the building's `parts`, so a house's windows, posts and door share one timber.
Most fill a slot on a wall; a framing part is handed every wall of the house at once - each wall's
length, where along it the wall or the roof over it changes, any gable over it, and where along its
foot a door or a chimney stands - and every corner, outer or inner; a roof part every block of the
house, and how its ends meet the others; a terrace the top of a mass the storeys over it leave bare,
and which of its sides are open; a support where it stands. There are seven so far:

- `framed`, an opening in a timber frame, closed - a panel (glass, or a door's boards) standing on
  the wall, never a hole: `width`, `height` and `sill` (its foot above the floor, 0 for a door) of the
  panel; `frame`, the jambs' and head's width, and `headReach`, how far the head reaches past them;
  `bars: [up, across]`, glazing bars or a double door's stile; `sillReach` for a sill under it (none
  if left out); and `parts: { frame, panel }`, which of the building's parts each is painted as. It
  spans `span` bays of wall - a barn door two (see `core/buildingParts/barnDoor.json5`) - and
  shrinks to keep clear of corner posts and the eaves. A panel painted as the `door` part is a
  door's leaf - two leaves where it is over 2.2 m wide, their handles meeting in the middle - and its
  material is laid once over each leaf, whatever its size: a door material is drawn for a leaf twice
  as tall as it is wide, `size: [1, 2]` (see `core/buildingMaterials/doorBoards.json5`).
- `chimney`, built against the outside of a wall on a foundation of its own (see
  `core/buildingParts/stoneChimney.json5`): a breast `width` along the wall and `depth` out from it
  up to its `shoulder` (above the floor), sloping in to a stack `stackWidth` by `stackDepth` that
  rises through the eaves to `rise` (a range, rolled per chimney) above a line falling from the nearest
  ridge at `angle` degrees below level - the old rule for a chimney to draw: over the ridge right
  by it, lower out at the eaves. Its `foundation`
  reaches past the breast and stands a little above the floor, out past the house's plinth; a `cap`
  band tops the stack, with `pots` on it. `parts: { body, cap, pots }` paints them.
- `timberFrame`, a framing (see `core/buildingParts/timberFrame.json5`): a square post `corner` wide
  (a range, rolled per house) on every corner, a `sill` beam along the foot of every wall - broken
  where a door or a chimney stands - and a `plate` beam along its top, a `post` between them
  wherever the wall or the roof over it changes, and a king post up each gable to its ridge.
  `parts: { timber }` paints it.
- `stoneFrame`, a framing in dressed stone (see `core/buildingParts/stoneFrame.json5`, and
  `core/buildings/stoneCottage.json5` for a house wearing it): `quoins` up every outer corner -
  courses about `course` tall, a `long` and a `short` stone along the two walls, turn and turn about,
  standing `out` - a `cornice` along the top of every wall, a `band` (string course) along its foot
  (none if null), and a `pilaster` wherever the wall or the roof over it changes. `parts: { stone }`
  paints it.
- `pitched`, a roof (see `core/buildingParts/clayRoof.json5`): one of its `shapes` (`gable`, `hip`)
  at the free ends, picked per house, at a `pitch` (degrees) - every block at one pitch and eave
  height, so where two roofs meet their slopes cut each other along clean valleys. Slabs `thickness`
  thick reaching `overhang` past the walls every way: boards, and a `covering` on them -
  `covering.thickness` of the whole - that reaches `covering.overhang` past them at the eaves. Up a
  gable's verges a `bargeboard` stands `height` above the covering, `thickness` thick (none if null:
  the covering reaches past the boards there too), and `ridgeTiles` - one cap `width`
  across and `height` high, its `profile` `round` (clay ridge tiles, the default) or `peaked` (two
  boards meeting along the top, see `core/buildingParts/shingleRoof.json5`) - along the ridges and
  hips (none if null). It sags like an old roof: `sag.ridge` is how far its ridges sink in the middle, `sag.slope`
  how far its rafters bow (ranges, rolled per house) - nothing at the eaves and at the house's
  outermost ends, so a ridge dips and a hip bows inward; its slabs bend in cells `step` across.
  `parts: { covering, underside, ridge, gable }` paints the covering, the underside and edges, the
  ridge tiles and the gables' wall. `rot: [low, high]` (0-1, rolled per house; none: sound) makes the
  roof a rotted one: the sag deepened (up to threefold) and, from 0.4 up, one place fallen in (a smooth
  dip, nothing at the eaves). Missing shingles are not geometry: the building's roof material does them
  (`core/buildingMaterials/rottedShingles.json5`: warped courses, gaps sunk to black, moss in patches).
  A sound roof draws nothing extra from the rng. See `core/buildingParts/rottedShingleRoof.json5`; a
  building names it as its `roof` (`core/buildings/bunkhouseAbandoned.json5`). A house's `cold: true` gives its chimneys no
  smoke. A place's `road: { condition: "abandoned" }` makes the roads leading only to it overgrown tracks
  (FEATURES.md, *The abandoned camp*).
- `terrace`, a floor on top of a storey (see `core/buildingParts/timberBalcony.json5` and
  `stoneTerrace.json5`): an `edge` band round it, `height` deep standing `out` from the walls under it,
  and along its open sides a `parapet` `height` high and `thickness` thick - a solid `wall`, or a
  `railing` of posts `post` apart between a top and a foot rail. `parts: { floor, edge, parapet }`.
- `support`, a post or pillar under a storey that overhangs open ground (see
  `core/buildingParts/timberPost.json5` and `stonePillar.json5`): a square shaft `width` wide, on a
  wider `base` and under a `capital` (each `{ height, reach }`, none if left out).
  `parts: { shaft, ends }`.

In the workbench a building stands on a patch of ground, one variant or a row of eight, with its
footprint, its door and - for a generator with a plan - its tiles marked. A building part stands on
a stretch of wall, painted, sized and framed like the first house that uses it - a framing part on
that whole house.

## Props

A prop (`props/`) is a thing set about a place - a log stack, a chopping block, a sawbuck, a crate,
a barrel. Like a building, it names its generator by `type` and gives its settings under that
name; `parts` says what each piece the generator paints is made of - `{ material, tints }`, a
building material (or none, for a plain colour - iron) and tints, one picked per prop; and
`collide: false` keeps a small one out of the way (they are in it by default); `ground` says how it
meets the ground - `level` (the default), on ground levelled for it, `slope`, lying on the ground
as it is, tilted to it (a felled log), or `plumb`, standing upright on the ground as it lies, sunk
into it, nothing levelled (a headstone, a lychgate - too many or too open for ground of their own); `spill: { material, reach }` paints the ground round it with
a ground material, over everything else there, fading out `reach` metres past its footprint - sawdust
round a sawbuck (a building takes a `spill` too: a saw shed's). Each setting is a
range rolled per prop (`[lo, hi]`), a count (whole numbers), a chance, a number, or a choice - one
name or a list, one picked per prop - as the generator declares it; any left out takes the
generator's default.

`emblems` is the world's own faiths' marks, set proud on a stone or a board, readable at 20 m - no
real faith's: `ringDot` (a ring and a dot: the lamp that shows the dead the way), `gable` (the roof
the dead are kept under), `flame` (three triangles stacked), `threeDots` (the stones carried up to
a grave), `barRing` (a lid weighed down), `waves` (the water that carries the dead away). A faith's
kind names its own.

| `type` | What | Settings | Parts |
|---|---|---|---|
| `logStack` | logs in a pyramid, between stakes | `length`, `radius`, `bottom` (logs in its bottom row), `rows`, `stakes` (chance) | `bark`, `end` |
| `felledLog` | one trunk lying, lopped, stubs of its branches | `length`, `radius` (at the butt), `taper` (the top's share of it), `stubs` | `bark`, `end` |
| `choppingBlock` | a round on end, an axe in it, split billets round it | `radius`, `height`, `billets`, `axe` (chance) | `bark`, `end`, `wood`, `handle`, `iron` |
| `sawbuck` | two crossed-leg trestles and a rail | `length`, `height`, `spread` | `wood` |
| `crate` | boards, battens down its corners and round its top and foot | `width`, `depth`, `height` | `boards`, `battens` |
| `barrel` | staves bulging at the middle, iron hoops, a boarded head | `height`, `radius`, `bulge` | `staves`, `hoops`, `head` |
| `headstone` | an upright slab, its top round, gabled or square, an emblem proud on its face, leaning | `width`, `height`, `thickness`, `round`, `gabled`, `emblem` (chances), `emblems`, `lean` (degrees) | `stone` |
| `gravePost` | a wooden post, an emblem board high on it, now and then a little roof over it | `height`, `board`, `roof` (chance), `emblems`, `lean` | `wood`, `roof`, `emblem` |
| `tomb` | a stone chest under an overhanging lid (a table tomb), or with `height` 0 the lid alone, flat (a ledger slab) | `length`, `width`, `height`, `lid`, `overhang`, `askew` (chance) | `stone`, `lid` |
| `timberFrame` | a mine's timber set: two posts, a cap, boards over it reaching along the way, knee braces (a mine cuts each to its way) | `width`, `height`, `thickness`, `reach` | `timber`, `brace` |
| `wallShoring` | boards stood against a wall, wales across, raking props (back on z 0); without them, lagging between a tunnel's sets | `width`, `height`, `props` (chance) | `timber`, `brace` |
| `railTrack` | sleepers and two iron rails along z; a line prop: a way's whole track along its floor, a buffer stop at a free end | `length` | `timber`, `iron` |
| `turnplate` | an iron-framed square of planks flush with the rails, where tracks meet | `size` | `timber`, `iron` |
| `mineCart` | a cart of boards on four wheels on a stub of track, empty or heaped with ore | `length`, `load` (chance), `track` (chance: its own stub) | `timber`, `iron`, `rock`, `ore` |
| `minerTools` | a pick and shovel leaning on a wall, or a pick stuck in a rock | `stuck` (chance), `length` | `handle`, `iron`, `rock` |
| `orePile` | a heap of broken rock with bright ore in it | `radius`, `lumps` | `rock`, `ore` |
| `oreVein` | a vein in a worked face: a wandering quartz band studded with ore, veinlets off it, pieces at its foot (back on z 0) | `width`, `height`, `veinlets` | `quartz`, `ore`, `rock` |
| `windlass` | a shaft's collar and dark hole, two posts, a crank drum, a bucket on its rope | `height` | `timber`, `iron`, `rope`, `hole` |
| `lychgate` | a churchyard's roofed gateway: four posts, a steep roof, benches under it | `opening`, `depth`, `height`, `pitch`, `bench` (chance) | `posts`, `roof`, `bench` |

A prop's model is a building's kind of model, so it is drawn with the buildings' materials, has a
far model of its own (coarser, its small pieces left out) and its own collision. Its log ends show
end grain (`endGrain`) centred on each log's own heart; logs wrap `bark` round them along their
length; boards run up a barrel as staves. In the workbench, `props/` shows each prop's variants,
near and far, and what it puts in the way. A compound's `features/` file shows the whole place: sited on a
patch of its biome's ground, roads brought in to its gates, laid out, levelled, its buildings and
props standing, its wood round it - each variant a new roll. Its ground is painted as the world
paints it - the biome's base, the road under its lanes, the kind's `ground` and the spills - so
editing a `weight` graph shows at once.

A **group** (`propGroups/`) is props set down together - a store pile, a saw spot: `members`, each
a `prop` standing `at: [x, z]` metres in the group (its front toward +z) or `on` an earlier member
(by its place in the list, 0 the first) - on that one's top, `at` then an offset from its middle -
turned by `turn` (degrees, a number or a range rolled), made with `chance` (and a member on one
left out is left out too). Each member is its own prop; a group's members on the ground stand
level with each other, on ground levelled for them.

A compound's `pads: { slope, blend: [min, max] }` says how the level ground under its yard, its
buildings and its props blends back to the ground round it: its banks no steeper than `slope` (rise
over run - lower, a wider, gentler bank), at least `min` and at most `max` metres wide (the
settlements' own, 0.6 and [1.5, 10], if left out). Where two pads' banks overlap, the ground runs
smoothly from one level to the other. In the workbench, a feature's `Pads` outlines each pad at its
level - yellow, cyan for a prop's - and, faintly, how far its bank can reach.

A compound sets props and groups down by `props` in its block: each `{ prop | group, count, chance,
at }`, `at` its anchor - `yard` (anywhere in the yard, turned freely, off the ways across it from
its entrances to its middle), `yardEdge` (round the yard's rim, in the gaps between the buildings),
`byBuilding` (beside a building - of `building`, if it has one - or behind it, facing as it does)
`trail` (beside its trails, out past the buildings, lying along them), `shore` (on the water's edge of
the open sea the compound looks to, its origin where the land ends and +z out over the water: a jetty,
mooring posts; nothing is levelled under or past it) or `beach` (on the ground between the yard and the
water). A long `shore` prop (a jetty) with `count` more than 1 spreads its piers evenly along the yard's frontage. `shore` and `beach` need `site.nearSea: [min, max]` - the yard's edge that many metres from the
open sea's edge (not a pocket of it; a cell without such a coast never gets the kind). Such a compound
keeps its buildings off the seaward side, its roads come in from the landward side, and a trail
`to: "sea"` runs straight down to the water. Each goes where it fits,
clear of the buildings and the ground before their doors, the lanes, the roads and the props down
already - as far from those as it can be, so they spread - and one that fits nowhere is left out.
What it takes up is its footprint: the rectangle its members fill, turned as it is set down.
The ground under each is levelled to it.

A polygon yard may also be stretched: `elongate: [1.8, 2.3]` rolls how many times longer than wide it is (area kept; `points: [4, 4]` with equal `weights` gives a rectangle). A compound with `site.nearSea` is turned so its long side lies along the shore. `site.level: n` levels the yard to n metres over the sea (the ground at its middle may stand up to 10 m from that), and a jetty's deck stands 1.2 m over the water whatever the bank is.

A `ring` compound's yard is a round by default. `yard: { shape: "polygon", points: [4, 6], weights: [4, 8],
radius }` makes it a polygon instead, rolled per site: `points` corners (a whole number in the range) on a
circle round its middle, the arcs between them in proportion to as many weights rolled in `weights` (both
optional, those values the defaults - so the shape is balanced, never a sliver: no arc may roll past 150
degrees of the circle, which the reader checks), from a random start angle, and scaled so its area is that
of a round of `radius`. Each building stands against an edge of the rim (the yard moved out by 5 m), its
front parallel to the edge; the wall, the pads, the ground paint (`featureGap`) and the props at `yard`
and `yardEdge` follow the polygon. The sheepfold is the first (`core/features/sheepfold.json5`); the
others stay round.

A `rows` compound (a churchyard) lays its yard out long: `yard: { radius, width }` - `radius` half
its length - a building at its `head` and one at its `foot` (a building's `place`; `side` ones
stand outside its far long side), a path down its middle between their doors, its road's lane in
across one long side; and `graves: { spacing: [along, across], fill, markers }` in rows either side
of the middle path - each slot filled with `fill` chance by a marker (`{ prop | group, from, to,
weight }`): one of those whose [`from`, `to`] holds where the slot is down the yard (0 its head, 1
its foot), by weight - so the oldest graves lie by the chapel. A group's front is the grave's foot.
Its boundary runs round the yard, through its head and foot buildings.

A compound may have a `boundary` - a wall or a fence round it: `{ wall, openings }`, `wall` a line
prop (below) - or a list of them, one rolled for each compound, `wall: ["drystoneWall", "railFence"]` - and `openings` where it is broken, each `{ at, gate | gap | breach, count, chance }`:
`at` is `road` (across each lane, where a road comes in), `trail` (where each trail leaves) or
`anywhere` (`count` of it, rolled, each where the whole of it is wall, spread out); in it stands a
`gate` (a prop - its width the gap's), nothing (`gap: [min, max]` metres) or the wall fallen
(`breach: [min, max]` - its rubble, its rails down, walked over). A road or a trail with no opening
of its own kind gets a plain gap: a way in is never walled up. The boundary runs round a circle
through the buildings' sides, where the lanes' gates stand - each building standing in it as part
of it - and follows the ground; props keep off it. In the logging camp: a rail fence, a field gate
across each lane, a wide gap for the skid trail, now and then a wicket, a bay or two fallen.

A **line prop** is laid along a run of ground rather than set down whole - a wall, a fence. Its
generator has a `line` as well as its `build` (which builds a short straight run, for the
workbench); its settings, parts and paints are a prop's like any other:

| Generator | What | Settings | Parts |
|---|---|---|---|
| `railFence` | posts every few metres, plumb; split rails along one face, following the slope | `height`, `spacing`, `rails`, `missing` | `posts`, `rails` |
| `drystoneWall` | battered (wider at its foot), coped with stones on edge, through-stones showing; its courses follow the ground | `height`, `base`, `top`, `cope`, `throughStones` | `face`, `cope` |

A run ends free (a pier, an end post) at a gate, a gap or a building, steps down into a breach, and
is drawn in stretches of up to 24 m, each in the way bay by bay or segment by segment.

A new generator is code (`src/world/props/generators/`): a table of its settings, its parts, and
how it builds from the shared shapes (`propShapes.ts`: boxes, beams, round logs, turned shapes, in
local frames) - nothing else needs to know about it.

## Gameplay: stats, modifiers, resources, entities

Read once per server by their own resolver (`src/sim/rules/gameRules.ts`), not per dimension;
[ENTITIES.md](../../ENTITIES.md) has every field. In short:

```json5
// stats/maxHealth.json5 - a derived stat: its base is a formula tree of other stats
{ name: "Max health", formula: { add: [20, { mul: ["stamina", 10] }] }, min: 1, round: "floor", visible: "all" }
// modifiers/percent.json5 - kinds apply by `order`; `apply` gets the stat so far (`value`) and the kind's `total`
{ order: 200, gather: "sum", apply: { mul: ["value", { add: [1, { div: ["total", 100] }] }] } }
// resources/health.json5 - required: every entity with resources has health
{ max: "maxHealth", regen: { outOfCombat: { mul: ["maxHealth", 0.02] }, inCombat: 0 }, interval: 2 }
// entities/trainingDummy.json5 - one parent; objects merge, lists replace
{ extends: "creature", stats: { stamina: 500 }, modifiers: [{ stat: "maxHealth", kind: "percent", value: 100 }] }
```

Formulas are JSON trees (`add`, `sub`, `mul`, `div`, `min`, `max`, `clamp`, `floor`, `pow` with a
whole power, `if`, comparisons...), compiled at load; unknown names and circles between stats are
errors. Players are made from `entities/player.json5`. A dimension places entities with its
`entities` list. A template's `look` names a body - `race`, `outfit`, `sex`, from `races/` and
`outfits/` (CHARACTERS.md) - or, without a race, a capsule of `color`; `height` and `radius` size
the capsule, which is what a click hits either way. A race's `look.hairStyles` lists its painted hair
styles - `{ id, name, hairline, nape, temples, shaved, thickness }`, each how the plain short cut's
edges move - which a character's seed picks from and character creation offers (FRONTEND.md).

## Gameplay: skills and combat rules

Also read by the game rules' resolver (`src/sim/rules/skillRules.ts`); [ABILITIES.md](../../ABILITIES.md)
has every field. A skill is a small state machine: each state has a length, ticks, transitions on
events, and actions that run on entering, on each tick, on leaving, or are held while it lasts.
Every number is an expression of the caster's, target's and host's stats (`caster.intellect`),
the spell's `level`, the magic's `stacks` and `var.<name>`s.

```json5
// skills/fireball.json5 - a cast, a travel time, a hit, and a burn applied to the target
{
  type: "spell", tags: ["school.fire"], target: "enemy", range: 35, los: true, facing: true,
  cost: { mana: 30 },
  states: {
    cast: { length: { mul: [2.5, "caster.fireCastTime"] }, bar: "cast", breakOnMove: true, interruptible: true, next: "travel" },
    travel: { commit: true, length: { travel: 24 }, next: "impact" },
    impact: { enter: [{ do: "damage", group: "target", amount: 40 }, { do: "cast", skill: "burn", group: "target", vars: { perTick: 8 } }] },
  },
}
// skills/burn.json5 - a gameplay element other skills apply; `stacking` says how applications meet
{ display: "debuff", vars: { perTick: 5 }, stacking: { per: "caster", max: 3, value: "stronger" },
  states: { burning: { length: 8, period: 2, tick: [{ do: "damage", amount: { mul: ["var.perTick", "stacks"] }, roll: "noCrit" }] } } }
```

Actions (`do`): `damage`, `heal`, `resource`, `modifier`, `flag` and `absorb` (held), `cast`,
`stacks`, `remove`, `interrupt`, `move`, `summon`, `threat`, `animation`, `effect`, `goto`, `set`,
`if`, `chance`, `end`. Control flags (`stunned`, `rooted`, `silenced`, `pacified`, `disarmed`,
`immune`, `stealthed`, `dead`, and `immune.<flag>`) are the engine's; tags are free. A state left
without a `length` lasts 0 s, unless it waits for an event, holds something or ticks. A template
gives `spells: [{ skill, level }]`, a `hostility` (`hostile`, `neutral`, `friendly`), `threat: true`
for a threat table, and `mortal: false` for one that never dies.

## Gameplay: items

Read by their own resolver (`src/sim/rules/itemRules.ts`) once per server, with the world seed:
templates' rarer types draw their extra stats from it. [ITEMS.md](../../ITEMS.md) has every field.

```json5
// items/leatherBoots.json5 - a stat is a flat modifier, rolled per item within its range
{ name: "Leather Boots", kind: "armour", rarity: "common", slot: "feet", gear: ["boots"], stats: { armor: [8, 12] }, durability: 35, value: 25 }
// items/bread.json5 - stacks, and using it casts a skill
{ name: "Bread", kind: "food", stack: 20, use: { skill: "eatBread", consume: true }, value: 2 }
// itemTemplates/sword.json5 - one type per choice of every axis and rarity: "Iron Longsword"...
{ kind: "weapon", slot: "mainHand", gear: ["sword"], name: "{material} {form}",
  axes: { material: [{ id: "bronze", name: "Bronze", budget: 1 }, { id: "iron", name: "Iron", level: 8, budget: 1.5 }],
          form: [{ id: "long", name: "Longsword", stats: { strength: [1, 2] } }, { id: "great", name: "Greatsword", fills: ["offHand"] }] },
  rarities: ["common", "uncommon", "rare"], extra: { stamina: [1, 3], spirit: [1, 2] }, unscaled: ["weaponSpeed"] }
// lootTables/trainingDummy.json5 - picks by weight, nested tables, templates, money, conditions
{ rolls: [1, 2], pick: [{ weight: 30, item: "bread", count: [1, 3] }, { weight: 35, table: "starterGear" }, { weight: 10 }],
  always: [{ money: [20, 80] }, { item: "rustyKey", when: { lt: ["looter.level", 5] } }] }
```

A generated type's id is its template's, its parts' and its rarity's, joined by dots
(`sword.iron.long.rare`). A template's `items` field gives its entities belongings (`bag`, `bank`,
`start`), loot (`loot` - rolled at 0 health, or when first opened with `container: true`) or a
strongbox (`banker: true`). `entities/groundItem.json5` is what a dropped item lies as; a `look`
with `shape: "box"` draws a box. A currency's `denominations` say how its one integer is shown.

## Gameplay: creatures

Read by their own resolver (`src/sim/rules/creatureRules.ts`) once per server, with the world seed,
which picks each kind's traits; every kind joins the entity templates, so it comes before the item
rules. [CREATURES.md](../../CREATURES.md) has every field.

```json5
// creatures/wolf.json5 - a species on an entity template; a kind per variant: "wolf.timber", "wolf.frost"
{ entity: "beast", name: "{variant} Wolf", hostility: "hostile",
  stats: { stamina: 3, strength: 8, weaponMin: 2, weaponMax: 4 }, perLevel: { stamina: 1.5, weaponMax: 1.6 },
  spells: [{ skill: "bite" }], tactics: [{ skill: "bite", every: [5, 8] }],
  group: { size: [2, 4], spread: 6 }, habitat: { meadow: 2, bluebellWood: 3 }, respawn: [240, 360], loot: "wolf",
  variants: [{ id: "timber", name: "Timber", habitat: ["meadow", "bluebellWood"] }, { id: "frost", name: "Frost", habitat: ["snowyTaiga"], spells: [{ skill: "frostBite" }] }],
  traits: { pick: [0, 1], pool: ["rabid", "thickHide"] } }
// creatureTraits/rabid.json5 - what a kind that rolls it gains
{ name: "Rabid", spells: [{ skill: "rabidBite" }], tactics: [{ skill: "rabidBite", every: [8, 12] }] }
// camps/banditCamp.json5 - members name kinds (or a species: the variant whose habitat fits the zone)
{ habitat: { meadow: 1 }, radius: 12, members: [{ kind: "bandit.thug", count: [2, 3] }, { kind: "bandit.thug", levelOffset: 2, name: "Bandit Captain", at: "centre" }] }
```

A zone's roster is rolled from the kinds whose habitat lists its biome; a species with `roster:
false` (bandits) only comes in camps. `neutral` kinds fight only when attacked; `flee: { at, time }`
makes one run at low health; `keepRange` keeps a caster at a distance. `rules/creatures.json5`'s
`never` turns species, kinds or traits off.

A creature's `look.beast` names a body plan in `beasts/` - `"wolf"`, or `"wolf.frost"` for one of the
plan's `variants` (its palette; a variant the plan lacks tints the coat toward `look.color`) - and the
client draws that beast instead of the capsule ([BEASTS.md](../../BEASTS.md) has every field):

```json5
// beasts/wolf.json5 - a trunk of segments from snout to tail, limb sets on them, parts, cards, paint, gaits, clips
{ name: "Wolf", size: [0.9, 1.1], root: "chest",
  trunk: [{ id: "head", role: "head", length: 0.36, slope: -12, up: [[0, 0.035], [1, 0.1]], down: [[0, 0.03], [1, 0.085]], side: [[0, 0.03], [1, 0.095]] }, ...],
  limbs: [{ id: "fore", on: "chest", at: 0.3, out: 0.1, drop: 0.08, segments: [{ length: 0.27, angle: -14, width: [[0, 0.085], [1, 0.045]] }, ...] }],
  parts: [{ id: "ear", bone: "head", at: 0.82, around: 38, length: 0.13, radius: 0.045, flat: 0.35, direction: [0.35, 1, -0.15], mirror: true }],
  cards: [{ id: "ruff", bone: "neck", count: 70, length: [0.1, 0.17], mask: "strands", colour: "ruff", chance: 0.7, traits: { rabid: 1.3 } }],
  paint: { palette: { coat: ["#8a7a68"], belly: ["#d9cdb8"] }, layers: [{ kind: "belly", colour: "belly" }], eyes: { segment: "head", at: 0.58, around: 52, size: 0.028, style: "detailed" } },
  gaits: [{ id: "trot", pattern: "trot", speed: 2.8, stride: 1.55, duty: 0.5, lift: 0.1 }],
  clips: { bite: { length: 0.6, layer: "upper", keys: [{ t: 0.55, turns: { neck: [22, 0, 0] }, offset: [0, 0, 0.14] }] } },
  actions: { swing: "bite" }, variants: { frost: { palette: { coat: ["#d8dde2"] } } } }
```

Limb sets take any `count` of pairs (or `single`), so six legs, eight or twenty are data; a gait's
`pattern` (`walk`, `trot`, `pace`, `bound`, `gallop`, `tripod`, `tetrapod`, `wave`, `metachronal`)
sets which feet move together. Eyes `style: "detailed"` are eyeballs of their own (white, iris, pupil,
shine, a socket round them) for the mammals; `"painted"` dots suit insects. `dies: "back"` turns an
insect right over when it dies, legs curled up; `"side"` (the default) rolls it onto its side. The
workbench's beasts folder, or `beasts.html`, is where to judge them.

## Gameplay: progression

Read by their own resolver (`src/sim/rules/progressionRules.ts`) once per server, with the world
seed, which the templates read; every allowed combination of origins becomes a player template
(`player.dwarf.mage`), so it comes before the item rules. A discipline's level is a stat, so any
formula - an item's `requires`, a skill - can read it. [PROGRESSION.md](../../PROGRESSION.md) has
every field.

```json5
// disciplines/defence.json5 - rises by being hit, five levels a character level, armour each level
{ name: "Defence", stat: "defenceSkill", cap: { mul: ["level", 5] }, next: { add: [20, { mul: ["own", 8] }] },
  xp: [{ on: "hitTaken", amount: { min: [{ div: ["amount", 4] }, 5] } }],
  unlocks: [{ from: 1, modifiers: [{ stat: "armor", kind: "flat", value: { mul: ["own", 4] } }] }] }
// origins/warrior.json5 - a class: its template fields, its discipline, what its levels teach, and a
// `description` that character creation shows (FRONTEND.md)
{ slot: "class", name: "Warrior", description: "A fighter of steel and fury...", resources: ["rage"], stats: { strength: 3 }, spells: [{ skill: "heroicStrike" }],
  disciplines: { class: 1 }, unlocks: { class: [{ at: 2, skill: "thunderClap" }, { at: 3, skill: "kick", how: "trainer", cost: 50 }] },
  trees: ["warriorArms"] }
// talentTrees/milestones.json5 - a choice row: one pick per tier, at a level
{ points: "choice", discipline: "adventure", tiers: [{ pick: 1, level: 3 }], nodes: { vigour: { tier: 0, modifiers: [{ stat: "stamina", kind: "percent", value: 10 }] } } }
```

XP sources (`on`): `kill`, `defeat`, `hitDealt`, `hitTaken`, `healDealt`, `cast`, `skill` (a skill's
`xp` action), and `gather`, `craft`, `quest` for the systems to come. Ability unlocks are learned
`auto`, from a `trainer`, from an `item` (a book whose skill has a `learn` action), as a `talent`,
or by `quest`. `rules/progression.json5`'s `never` turns disciplines, origins or templates off.

## Feedback: sounds, particles and cues

Read on the client alone (`src/feedback/rules.ts`), checked against the skills and looks; a
headless server loads them unread. Feedback ids may have dots, and an id with placeholders falls
back from most specific to least: `hit.{weapon}.{armor}` tries `hit.blade.metal`, `hit.blade`,
then `hit`. [FEEDBACK.md](../../FEEDBACK.md) has every field.

```json5
// sounds/swing.json5 - generated layers (tone, noise, modal, fm, pluck, crackle) or samples; standIn
// layers drop out once a sample layer has loaded; `chance` puts a layer in only that share of takes
{ near: 3, far: 35, maxVoices: 6, pitch: [-2, 2], volume: [0.75, 0.9], takes: 6,
  layers: [{ synth: { noise: "white", filter: { type: "bandpass", hz: [900, 2600], q: 1.8 }, env: { attack: 0.03, decay: 0.09 }, crush: { bits: 8, rate: 2 } }, standIn: true }] }
// particles/hit.metal.json5 - emitters of sprites (a particleTextures id) or meshes (shard, chip, ember, cube, leaf, ring)
{ emitters: [{ sprite: "spark", blend: "add", burst: 14, life: [0.15, 0.35], shape: { sphere: 0.08 }, speed: [4, 9], gravity: 8, stretch: 0.06,
  size: [[0, 0.16], [1, 0.06]], colour: [[0, "#fff6d0"], [0.4, "#ffc050"], [1, "#ff602000"]] }] }
// particleTextures/rune.json5 - dot, spark, star, smoke, flame, ring, rune, slash, web, tangle
{ kind: "rune", size: 64, variants: 6, strokes: [3, 5], ring: true, width: 0.07, glow: 0.25 }
// cues/meleeHit.json5 - parts at the event's source or target, on a bone; shake and pause in the player's own fights only
{ parts: [{ sound: "hit.{weapon}.{armor}" }, { particles: "hit.{armor}" }, { flash: [1, 1, 1], time: 0.1 }, { flinch: 0.6, scale: "amount" },
  { shake: 0.25, when: { crit: true } }, { pause: 0.04, when: { crit: true } }] }
```

A **skill names cues by phase**: `cues: { cast, channel, release, projectile, impact, tick, applied,
aura, faded, swing }` - a cast loops at the hands until it ends, a projectile flies to its target, an
aura loops on its host. What a skill does not name, `rules/feedback.json5`'s `events` plays: per
event kind, the first rule whose `tags`, `type`, `name`, `rarity`, `role`, `crit` and `periodic` hold.
Client events (`lootable`, `lootOpen`, `itemTake`, `moneyTake`, `itemDrop`, `itemPickUp`, `equip`,
`use`, `target`, `footstep`, `xpGained`, `disciplineUp`, `learned`, `talentPicked`) go through the
same table. An entity's `look.feedback` gives `weapon`, `armor` and `family` for the placeholders;
worn items give the weapon (`weapons`, by template or gear piece) and the armour (`armors`, by gear
material); `surfaces` turns ground materials into what footsteps sound like.

## Gameplay: NPCs and quests

See NPCS.md and QUESTS.md. Folders, read into the game rules:

```
  factions/<id>.json5       who sides with whom: relations by tier, `reputation`, `per: "zone"` to make one per zone
  npcRoles/<id>.json5       a job in a settlement: title, template, outfit, the buildings that bring it, where
                            it stands, its services (trainer, vendor, banker, repair, innkeeper), its barks
  npcRelations/<id>.json5   a tie between two people: in a household or across, ages, family, looks shared
  barks/<id>.json5          what a role's people say: lines by `when` and `moods`, `{call:brother}` for relatives
  vendorStocks/<id>.json5   what a vendor sells (in the item rules)
  questParts/<id>.json5     one objective: kind, sizes, item, log line, motive sentences
  questSegments/<id>.json5  one quest of a chain that fits with others by tags: roles (opener, middle, closer),
                            `requires`/`provides` tags, `uses` names, `theme`; its own text
  questPlots/<id>.json5     a recipe: quests written out, or `segments` in a fixed order (the intro's chain)
  questVoices/<id>.json5    a bank of lines for how people talk: { slot: "hook", lines } by mood, trade, age
  text/<any>.json5          translations: { language, strings: { English: translation } }
  rules/npcs.json5, rules/factions.json5, rules/quests.json5
```

A feature (`features/*.json5`) says what it can be in a quest with a `quest` block - `tags`,
`objects`, `people`, `text` - so a new feature brings its quest data with it. A dimension's `starts`
name the intro's plots (`intro`).

## Example

`examples/packs/moor/` is a complete zone in JSON alone - a biome, two materials, a flowering grass
kind, a tree, a name voice and a patch. Copy it into `public/packs/` to add it to the world.

## Patches

To add to another pack's lists without replacing the whole definition:

```json5
{
  target: "materials/grass",
  append: { grass: [{ kind: "heather", density: 0.5, color: "#8a5a8a" }] },
}
```

A dotted key reaches into nested objects: `append: { "ground.layers": [ ... ] }` on a biome.
