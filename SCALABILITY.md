# Scalability and the graphics options

The player's Graphics options: what each one scales, the presets, and where the code is. Planned in
task Graphics #4 with the owner's answers, built in Graphics #15. Preset values are first guesses,
not measurements: each needs a profile before it is fixed.

## What the frame and the memory cost

What the docs measured, the reason for the options:

| What | Cost | Source |
|---|---|---|
| Shadows at draw distance 1200 | 44.8 ms/frame with, 6.8 ms without (all chunks cast) | BACKLOG.md |
| Shadows at draw distance 400 | 6.5 ms with, 1.5 ms without | BACKLOG.md |
| A full particle pool | about 3.4 ms/frame in the game | FEEDBACK.md |
| A beast | about 0.25 ms/frame | BEASTS.md |
| A 1024 px texture | about 5.6 MB; building array about 280 MB of GPU memory | TEXTURES.md |
| Page heap, full world | up to 4.8 GB, over Chrome's 4.4 GB limit | DIMENSIONS.md |

The shadow numbers predate the per-cascade culling (`sunLighting.ts`, `cullCastersPerCascade`), so
they are an upper bound.

## How it works

- **The settings** are one object for the page, `game/graphicsSettings.ts`: the saved values
  (localStorage `aiworld.graphics`, any missing or broken value at its default), the presets, and
  `presetOf` (which preset the values make, or Custom).
- **The window** is UI's (`ui/graphicsOptions.ts`, `ui/optionControls.ts`, `ui/optionsWindow.ts`):
  a row per option, a preset bar, a Reset for the tab.
- **The wiring** is in `game/dimensionView.ts`: `applyOption` says what each option does; every
  option is applied as each dimension's view is built, and again on every change, which is then
  saved. Picking a preset sets its options and shows them; moving any option shows the preset the
  values now make (usually Custom).
- **The setters** are with what they change: `core/display.ts` (resolution, frame limit,
  antialiasing), `world.quality` (`world.ts`), `materials/textureQuality.ts`, `ambientOcclusion.ts`,
  `playerLights.ts`, `particles/system.ts`, `game/beastBody.ts`, `ui/fpsCounter.ts`.

Each option says in the window when it takes effect: at once; at once with a short hitch while
things near are rebuilt ("hitch"); or when a world is next loaded ("on reload": a reload, or a travel
to another dimension).

## The options

### Preset

`Low / Medium / High / Custom`. The game starts on High. There is no Ultra (the owner's call): a
player who wants more raises the options by hand, and several go above High.

### Display

| Option | Values | What it does |
|---|---|---|
| Render resolution | 50-100% | Percent of the screen's **real** pixels, device pixel ratio counted (`setHardwareScalingLevel`); kept on resize. The HUD is HTML and stays sharp |
| Antialiasing | Off / FXAA / MSAA | All at once. FXAA: a post-process at the end of each camera's chain. MSAA: the first post-process's target multisampled (ambient occlusion's, or a plain copy when there is none). The canvas itself has none any more: with AO on, its MSAA never applied |
| Frame rate limit | 30 / 60 / Unlimited | Skips animation frames before the engine sees them (`customAnimationFrameRequester`), so the game's clocks see one longer frame. Not in the presets |
| Field of view | 70-100° | Not in the presets |
| Show FPS | On / Off | A small counter, top right (`ui/fpsCounter.ts`, a plain first look for UI to restyle). Not in the presets |

### World

| Option | Values | What it does |
|---|---|---|
| Draw distance | 100-2000 m | Chunk load radius, building reach, fog |
| Terrain detail | Low / Medium / High | The terrain's level boundaries (200 and 400 m) ×0.6 / ×1 / ×1.5. Grass grows only in the finest level, so Low also brings the grass in to 120 m. Hitch |
| Trees | Low / High (no Off: the owner's call) | Low: bushes only in the finest level (to 200 m, not 400) and boulders to the next (400 m) - from what is loaded, no rebuild |
| Grass | Off / Low / Medium / High | Reach (every kind's fade ×0.5 / ×0.75 / ×1) and the share of tufts drawn (the same). The thinned tufts are shrunk away in the vertex shader |
| Object detail | Low / Medium / High | ×0.6 / ×0.8 / ×1 on how far props are drawn by their size and where houses switch to their far model |
| Texture quality | Low / Medium | On reload. Low halves every ground, building, cave, bark and stone texture as it goes to the GPU: a quarter of their memory. Bakes stay at 1024, so the bake cache is unchanged. Leaf atlases stay full size (their cut-out depends on it). High (2048) is not offered: it would bake past the page's memory |
| Texture filtering | Trilinear / 4× / 8× / 16× | Anisotropy of the ground, building, cave, bark, stone and leaf textures, all at once |

### Lighting

| Option | Values | What it does |
|---|---|---|
| Shadows | Off / Low / Medium / High | Map size, cascades and reach, `SHADOW_QUALITIES` in `sunLighting.ts`: Low 1024 px, 2, 250 m; Medium 2048, 2, 400 m; High 2048, 3, 800 m. The map is made again (hitch); the shaders' cascade arrays are sized for 4 and use `cascadeCount` of them (`litShading.ts`) |
| Ambient occlusion | Off / Low / High | High 16 samples and the wide blur, Low 8 and the cheap one. **How it looks is ours, not the player's** (the owner's call): strength and radius are in the debug panel. Leaves and props' cut-out cards are left out of it, per material (`excludeFromAmbientOcclusion`): a crown's stacked cards made it darken whole crowns and bushes (Graphics #5), a sunflower head's face and back a black blob over the flower |
| Dynamic lights | Off / Low / High | How many of the player's lights (0 / 1 / 3) and the lights on the bodies round them (0 / 1 / 4) are on (changing it recompiles the player's materials once: hitch), and how many dynamic lights light the world (0 / 4 / 12: campfires and torches on the ground and trees, fireballs on everything; LIGHTS.md, *Outdoors*) |

### Effects

| Option | Values | What it does |
|---|---|---|
| Particles | Low / Medium / High | The share of particles emitted, 0.4 / 0.7 / 1, for every effect |
| Weather density | Low / Medium / High | The share of rain, snow, splashes and falling leaves drawn, 0.4 / 0.7 / 1 |
| Flame distance | 10-80 m | How far prop flames flicker. Not in the presets |
| Creature animation | Low / High | Beasts animate every frame to 20 m and every other frame to 60 m at Low; 45 and 110 m at High |

### Not in the panel

- **Gameplay distances** (server interest radius, enemy range, nameplate distance) change what the
  player can see and do, so no quality option touches them.
- **Debug options** stay in the debug panel: wireframe, spectator, AO look, time, weather, dimension.
- **Worker counts** are set from the machine (`hardwareConcurrency`).

### The window as built (UI)

The Options window (O) stands in the middle of the screen: tabs Graphics, Sound and Interface down
the left, the rows on the right, and a foot with a line of help for the row under the pointer and a
Reset button for the open tab (two clicks). Changes apply at once.

- `ui/optionsWindow.ts`: the window and its tabs (`hud.options`); `addReset(tab, fn)` adds to a
  tab's Reset.
- `ui/optionControls.ts`: the rows - slider, segmented choice, switch, the preset bar. A row says its
  default, when it takes effect (an "on reload" tag for restart) and its help.
- `ui/graphicsOptions.ts`: every row of this plan, in the groups above, with the High preset as the
  defaults. `createGraphicsOptions(handlers)` takes a handler per option id (`value`, `onChange`, and
  for a choice the `available` values); **a row with no handler shows greyed out with a "not yet"
  tag**, and a choice value not in `available` is struck out. To light up an option, pass its handler
  in `game/dimensionView.ts`; the layout needs no change. `controls[id].show(value)` sets what a row
  shows without calling back, for the preset switching to Custom or values read from a save.
- Every row has a handler now (Graphics #15): see `game/dimensionView.ts`. AO strength and radius are in the debug panel.

## Presets (first guesses)

| | Low | Medium | High |
|---|---|---|---|
| Render resolution | 70% | 85% | 100% |
| Antialiasing | Off | FXAA | FXAA |
| Draw distance | 400 | 600 | 800 |
| Terrain detail | Low | Medium | Medium |
| Trees | Low | Low | High |
| Grass | Low | Medium | High |
| Object detail | Low | Medium | High |
| Texture quality | Low | Medium | Medium |
| Texture filtering | Trilinear | 4× | 8× |
| Shadows | Low | Medium | High |
| Ambient occlusion | Off | Low | High |
| Dynamic lights | Low | Low | High |
| Particles | Low | Medium | High |
| Weather density | Low | Medium | High |
| Creature animation | Low | High | High |

High is the game as it was before the options, with two differences: FXAA instead of the canvas's
MSAA (which AO had switched off anyway), and the render resolution counting a high-density screen's
real pixels - on such a screen High now draws up to four times the pixels it did, sharp where it was
stretched. Above High by hand: draw distance to 2000, Terrain detail High, 16× filtering, MSAA.

## Open

- **Shadow casters past the shadow's reach.** Every loaded chunk is still a caster (BACKLOG.md); the
  per-cascade culling skips them per cascade, but the loop still visits them. Worth measuring at
  Low's 250 m reach.
- **The camera's far plane** is left at Babylon's 10000 while the world ends at the draw distance.
- **Picking a preset** from the machine (GPU name, `navigator.deviceMemory`, `devicePixelRatio`):
  not for now (the owner's call).
- **The minimum machine** is not decided yet. Low's values wait for it before they are tuned.

## Decided

- No Ultra preset; the options go higher by hand.
- AO: Off / Low / High for the player; its look (strength, radius) is ours and goes to debug.
- No automatic preset for now.
- Field of view 70-100°; trees cannot be turned off.
- The minimum machine is not decided yet. Low's values wait for it before they are tuned.
