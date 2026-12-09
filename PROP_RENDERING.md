# Prop rendering

The plan for drawing props apart from buildings: their own shaders and materials, and each prop
culled and faded by its size. **Agreed. Steps 1-4 built (see each one's status); step 5 is a plan, parked until needed. The open questions left are at the end.**

## 1. Why

Props are `BuildingModel`s drawn by the building shader (`buildings/buildingMesh.ts`). That shader
holds every building material in the pack at once, as one layer of two 1024 px texture arrays
(colour+roughness, normal+height - about 10 MB of GPU memory a material, mips included) and as one
slot of five uniform arrays. `MAX_BUILDING_MATERIALS = 32`; the pack has 31. The arrays are what let
a building of many materials be one mesh and one draw call - right for houses. But a prop that needs
a texture of its own (a hide, an antler, dried herbs) costs a full 1024 px layer for the whole pack,
loaded whether or not anything uses it, and it counts against the buildings' cap. The hunting lodge
(`lodge-concepts`, 6 new materials, 37 in all) cannot load.

## 2. What exists

- **Outdoor props are one mesh each, near and far.** A compound's props, its walls, road fences,
  fingerposts and bridges go to the building renderer as "houses" (`worldData.ts`), each built twice
  (`generateProp(..., far)`), each its own near and far mesh. The renderer switches every one on and
  off every frame by the world's draw distance (`setDrawDistance`, the player's setting) and swaps
  near for far at `FAR_DETAIL_DISTANCE = 220` m (`buildingRenderer.ts`). Nothing is merged, so a
  prop is already about one draw call, and a cut by its own distance needs no new mesh layout.
- **Furniture is part of its house.** `houseGenerator.ts` lays each piece into the house's own model
  (`b.append`) and its colliders into the house's. The house's lights are baked against that one
  model (`lighting/lightBake.ts`: the faces it lights and the faces it is shadowed by), into one
  lightmap per house. The same for a dungeon part's fixtures (candles, urns, the altar, chandeliers:
  `dungeons/kitMesh.ts`).
- **Lighting.** The lightmap is optional per mesh (`lightmapOn`); everything else - sun or moon,
  cascaded shadows, the ambient, fog - is the shared lighting (`materials/litShading`). An outdoor
  prop has no lightmap and needs none.
- **Effects** (PROP_EFFECTS.md) follow a near mesh being drawn (`effectGroups`, `shown`).

## 3. The plan

### Step 1 - each prop culled and faded by its size

- A prop's **cull distance** from its size: `clamp(k * reach, min, max) * quality`, `reach` its
  measured half-diagonal (and height), `quality` from the draw-distance setting. A candle goes at a
  few tens of metres, a cart or gallows far later. No prop is drawn past the world's draw distance.
- A **dithered fade** over the last few metres before it: the shader drops a screen-space pattern of
  pixels, thicker with distance (a per-mesh uniform: where the fade starts and ends). No blending,
  no sorting, so it stays an opaque draw. The mesh is switched off once past it - the fade is the
  look, switching off is the saving.
- **Shadows** stop with the mesh (it is switched off), so a faded prop does not leave its shadow.
- **Far models for small props**: a prop whose cull distance is short of `FAR_DETAIL_DISTANCE` needs
  no far model - not built, saving its mesh.
- **Exempt**: what a player has a reason to find - a quest pickup, a place's sign (`label`), what can
  be used - keeps a floor on its distance.
- This works in today's building shader; it does not wait for step 2.

**Status: built.** A compound's props (not its walls, not a place's sign, not road fences, fingerposts
or bridges) are `Placed.bySize`; the building renderer gives each a cull distance of
`clamp(80 * size * drawDistance / 800, 24, drawDistance)` m, `size` the larger of its reach and its
height, and a fade over the last quarter (at least 4 m) - the shader's `fadeRange` uniform, set per
mesh (`setMeshFade`), a 4x4 ordered dither. The draw-distance setting rescales them live. A prop's
far mesh is made only when first wanted. In the small world at the default draw distance the props'
cull distances run 68-436 m, median 92 m; at one compound 16 props were drawn where 31 were before.
Known limit: the ambient occlusion's geometry pass ignores the dither, so a prop fading out may
leave a faint darkening on the ground until it is switched off.
Cut-out parts (`cutout` materials: a sunflower's head, hedge sprigs, hay) are left out of that pass
altogether (`CutoutMaterial`, `excludeFromAmbientOcclusion`): thin cards back to back read as a deep
crease and went black.

### Step 2 - the outdoor prop shader and its own materials

- A **prop shader**: the building shader's lighting (shared `litShading`: sun, shadows, ambient,
  fog, the shine and bump), without the lightmap, with the fade of step 1. Written so the same
  source builds both variants (`#define LIGHTMAP` for step 3).
- **Its own material set, a texture each** (decided: not an array). Each prop material is its own
  colour and normal texture, baked only once a prop that uses it is built, at a size of its own
  (a material file may ask for 256, 512 or 1024 px - a herb bundle needs far less than a cart's
  boards). No cap at all.
- **A prop's parts by material**: its model split into one sub-mesh per material it uses (all its
  timber parts one sub-mesh), each drawn with that material - a prop of three materials is three
  draw calls. Plain-colour parts (no material) go together in one. Step 1's culling is what keeps
  the count down; measure it (open question 5).
- Instances of the same prop and variant may later share one mesh and be drawn instanced - not
  needed to begin with.

**Status: built.** `props/propMesh.ts`: the props' shader (the building
shader's lighting, one material's uniforms instead of the arrays, the fade, `#ifdef LIGHTMAP` ready
for step 3, and Babylon's instance matrices under `#ifdef INSTANCES`), one `ShaderMaterial` per
building material a prop uses (made when first used) plus a plain colour's, and a `MultiMaterial`
per set of them. A prop's mesh is its model in its own space, faces sorted into a sub-mesh per
material, placed by a frozen, decomposed world matrix (`placedAxes`) - so the same `propKey` (prop
and variant) is an instance of one mesh (below). `Placed.propKey`
marks what is drawn so: a compound's props and fingerposts by key, wall, fence and bridge stretches
with `null` (their own). A prop with lights keeps the building shader (its lightmap) until step 3.
For now each material reads its texture from a layer of the buildings' arrays - nothing baked twice;
textures of their own come with step 4. In the small world: 524 prop meshes, 15 prop materials,
1.6 sub-meshes (draws) a prop on average - at one compound 23 props drawn in 48 draws.
Not yet: the workbench and the shots still draw props with the building shader.

**Instanced.** A prop has a few variants (`variants` in its file, default 6 -
`DEFAULT_PROP_VARIANTS`; it was one out of 2^20, so no two props were alike): each placed one is
one of them, rolled as before. Every prop of a key is an `InstancedMesh` of one hidden source mesh
(`prop:<id>:<variant>[:bySize][:far]`), so all of a key that are shown are one draw per material.
The fade is set on the source (`setMeshFade` follows an instance to it) - one size, one fade for
all. Walls, fences and bridges (their own shape each) stay meshes of their own. In the small world:
371 props from 77 meshes; at a graveyard 294 props shown in 49 draws, where one mesh each would be
376. The instances are in the shadow casters' list and Babylon's shadow pass draws them the way the
main pass does, but their shadows were not seen by eye (overcast). Fewer variants changes how big
the props measure, so where they are set down moves (a new layout, the same rules).

### Step 3 - furniture and fixtures as meshes of their own, lightmapped

- Furniture (and a dungeon part's fixtures) built into a **mesh of its own** beside its house's,
  drawn by the prop shader's lightmapped variant.
- **Baked together, drawn apart**: the house's bake still takes the house and its furniture as one
  (so a table still shades the floor and the hearth still lights the chairs), and gives back one
  lightmap and each vertex's place on it; the furniture's vertices go to the furniture mesh. Both
  meshes bind the same lightmap.
- Colliders stay where they are (the house's, from the same pieces).
- Its cost: one more draw call a furnished house near the camera.

**Status: built.** `ModelBuilder.appendFurniture` lays a piece apart, as the model's `furniture`
(its lights and effects still the model's): a house's furniture (`houseGenerator.ts`) and a dungeon
part's fixtures (`kitMesh.ts`). `props/modelMeshes.ts` splits any model for drawing (`splitModel`):
its main part to the building shader, its furniture and any face of a props-only material to the
props' shader - all of a prop with lights to the props' (one mesh of its own, not an instance). The
parts are baked as one (`bakeRequestOf`, each vertex its material's bake layer, so a props-only
flame still lets its light through) and the result laid back on each (`layLightmap`: the first mesh
takes the lightmap, the rest share its texture - `shareLightmap`). The props' shader has its lit
kind (`#define LIGHTMAP`, `lightmapOn` till baked). Used by the world's renderer, the dungeons
(`dungeonMeshes.ts`) and the workbench and its shots (`drawModelNow`, baked there and then).
Checked: the chapel's furniture at night is lit by its candles through the shared lightmap (taking
its lightmap off darkens the view), the inn's furniture draws, and the shots of an inn, a candle and
a crypt hall come out as a building mesh and a `:props` mesh. A crypt in the game (the dungeon
renderer's path) checked by the user.

### Step 4 - the building array for buildings

- Materials only props use leave `buildingMaterials/` for the prop set; the building array keeps
  what walls, roofs, floors and dungeons are made of. The lodge's six land here.

**Status: built.** A building material says `propsOnly: true` (and may say `textureSize`, 64-1024)
when only props are made of it. It is baked with the rest (same workers, same cache) but is not a
layer of the buildings' array: it gets a texture of its own, shrunk to its size
(`createBuildingMaterial`, `ownTextures`), which the props' materials bind. The cap counts only the
array. Marked so in core: charredWood, dung, graveEarth, litWax (256 px), drystone - each used by
props alone, in the packs and in the code. The array went from 31 layers to 26. A building or room
made of a props-only material would draw it plain. For the lodge: mark its six (smoothStone, hide,
antler, driedLavender, driedSage, driedYarrow - all only on its props) `propsOnly: true`, and it fits.

### Step 5 - more than one array of building materials

The array is still one, capped at 32 and loaded whole. Over time a world may want more building
materials than fit (a desert's sandstone, a northern town's turf, a dwarf hold's carved stone) - each
building drawing from an array of the materials it needs.

**It is redirection, not a move of data.** A building's mesh does not store its textures, only each
vertex's layer number, worked out when the mesh is made (`appendModel` with `layerOf`). Nothing in the
packs names a layer. So several arrays mean: several building materials (the same shader, each with
its own pair of arrays and its own uniforms), and each mesh made with the `layerOf` of the one it is
drawn with. Every house, wall stretch and dungeon part is already a mesh of its own, so nothing
merged has to be split. What changes is code, not content:

- **5a - bake only what the world uses.** Today each dimension's world bakes every building material
  in the pack, used there or not. Build the models first, gather the materials their main parts use
  (and the dungeon styles' of that dimension), bake only those. The cap becomes per world, not per
  pack: small, and the most likely to be enough for a long time. Saves memory too.
- **5b - several arrays in one world, chosen per building.** Group the materials into arrays of up
  to 32 (by hand - a `palette` named on buildings, dungeon styles or zones - or packed automatically
  from what each building uses); each mesh picks the array that holds all its materials. Costs: a
  material in two arrays is baked into both (about 10 MB each time); a shader switch between arrays
  (meshes can be sorted by material); the props' materials bind the first array that holds theirs;
  the light bake's `castsByLayer` is per array.
- **5c - arrays loaded and unloaded with the zones** the player is near. Only then does memory stop
  growing with the number of materials. The most work: arrays made and freed while playing, meshes
  made against an array that must be loaded first.

Recommended order: 5a when the array next gets near 32 (it is at 26), 5b if one world needs more than
32, 5c only if memory demands it.

Two more ways, should it come to that: **several arrays bound to the one building shader** (WebGL2
binds at least 16 textures at once; the shader picks an array per material by a branch, since GLSL
ES 3.00 cannot index samplers by a variable) - a simpler 5b; and **virtual texturing** (a small
lookup texture pointing into a cache of texture pages, streamed as needed) - the nearest thing to
bindless textures, which neither WebGL2 nor WebGPU has. The 32 itself is the uniform arrays' and the
memory's limit, not the GPU's: an array may hold 256 layers or more.

**Decided: parked.** The one array stays as it is (26 of 32 used); step 5 is for when it is needed.

### Step 6 - one texture layout for building and prop materials, ready for cut-outs

Every building and prop material is baked in the **surface** layout (textureGen.ts's
`TextureLayout`), the ground's materials, bark and gear staying in the **ground** one:

| texture | red | green | blue | alpha |
|---|---|---|---|---|
| colour (surface) | colour | colour | colour | mask (1 solid, 0 a hole; a recipe's `mask` output, 1 if none) |
| normal (surface) | normal x | normal y | roughness | height |
| colour (ground) | colour | colour | colour | roughness |
| normal (ground) | normal x | normal y | normal z | height (the terrain's height blend) |

The building and props' shaders rebuild the normal's z (`sqrt(1 - x² - y²)`, `SURFACE_GLSL`) and read
roughness from blue. Height stays in alpha, unused for now (kept for a relief effect later). Both
textures have four meaningful channels, so when textures are compressed (none are yet - every texture
is baked and uploaded as raw RGBA) each becomes one four-channel BC7 texture (1 byte a pixel, a
quarter of today), with no change of layout. A surface bake's layout is in its texture-cache key.

**Status: built.** Shots of the inn and the candles before and after: the same brightness (0.28,
0.81), differences only along the roof tiles' edge bevels (z rebuilt rather than stored). The
workbench's texture view reads both layouts and shows a building material's mask. Changing the baker
changes its code hash, so every texture is baked again once, on each browser's next load.

**Cut-outs: built.** A material says `cutout: true` (which makes it `propsOnly`) and its recipe a
`mask` output (0 a hole). Its props' material is the cut-out kind (`#define CUTOUT`): discarded by
the mask, the threshold eased with the mip level as the leaves' is, both sides drawn (lit as the side
seen). Its sun shadow is cut by the same mask: the material hands Babylon's shadow pass its own colour
texture (`getAlphaTestTexture`, as the trees' leaf material does), whose `uScale`/`vScale` carry the
repeat. Cut-out faces let a house's baked light through, as flames do. The building shader has no
`discard`: only materials that ask for it pay for it.

The props-only materials' own textures are plain 2D textures (`OWN_TEXTURE` in the props' shader),
not one-layer arrays; a material a prop shares with the buildings still reads its layer of the array.

Checked with a throwaway mask on the hide (`hideFrame`, put back after): holes drawn from both sides
in shots, and in the workbench the scene brighter with the shadow cut (88.3) than solid (87.7). No
material is a cut-out yet: a hide's ragged rim, a banner's fringe, a bunch of herbs are each a
material of their own to design.

Compressing the textures is planned in TEXTURES.md.

## 4. Open questions

1. ~~Prop textures: a texture each or a prop array of their own?~~ **Decided: a texture each**, a
   prop's parts as one sub-mesh per material.
2. ~~The lodge before step 3: wait, or a stopgap now?~~ **Decided: the lodge waits.** No stopgap
   in the building shader; `lodge-concepts` stays parked until step 4 frees the building array.
3. The fade's numbers: `k`, the floor and ceiling, how long the fade - first values in step 1's
   status; to be tuned by eye in the game.
4. ~~Where prop materials live~~ **Built as a flag**: `propsOnly` in `buildingMaterials/` (no files
   moved). A folder of their own is still possible if the flag is easy to forget.
5. Measure first: how many props are drawn at once in a village and a compound now, so step 1's
   saving and the per-material draws are numbers, not guesses.
6. ~~How many variants a prop has~~ **Decided: a few** - `variants`, default 6. Each placed copy
   still differs by its turn and tilt; a per-instance tint (an instance colour) could come later.

## 5. What else it touches

- The workbench's stage (`workbench/stage.ts`) and its prop and material views, and the shots
  (SHOTS.md: `keepBuildingCpuCopies`) - they draw props through the building material today.
- The light bake (`castsByLayer`: which layers cast) - step 3 gives it the prop set's too.
- Dungeons (DUNGEONS.md) - step 3 for their fixtures; their walls stay on the building shader.
- Quest pickups as props, and anything else that finds a prop by its mesh.
