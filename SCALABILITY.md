# Scalability and the graphics options

What the game could scale to run on weaker or stronger machines, and what the player's Graphics
options should show (task Graphics #4), with the owner's answers worked in; of it only the window is built so far
(*The window as built*, below).
Preset values are first guesses, not measurements: each needs a profile before it is fixed.

## Where it starts from

- The Options window had a Graphics section (`game/dimensionView.ts`, built with
  `debug/settingsPanel.ts`): draw distance (100-2000 m, default 800), trees, grass, shadows and ambient
  occlusion on or off, flame distance, field of view, AO strength and AO radius.
- These settings are **not saved**: a reload starts again from the defaults in `game/session.ts`. Only
  the sound volumes are saved (`ui/musicControl.ts`).
- There are no presets, no resolution control and no antialiasing control.
- Most costs are constants: shadow map size and cascade count (`lighting/sunLighting.ts`), terrain LOD
  distances (`world.ts`), building cut distances (`buildings/buildingRenderer.ts`), texture size
  (`materials/textureGen.ts`), weather particle counts (`weather/precipitation.ts`).

What the docs measured, so we know where the frame and the memory go:

| What | Cost | Source |
|---|---|---|
| Shadows at draw distance 1200 | 44.8 ms/frame with, 6.8 ms without (all chunks cast) | BACKLOG.md |
| Shadows at draw distance 400 | 6.5 ms with, 1.5 ms without | BACKLOG.md |
| A full particle pool | about 3.4 ms/frame in the game | FEEDBACK.md |
| A beast | about 0.25 ms/frame | BEASTS.md |
| A 1024 px texture | about 5.6 MB; building array about 280 MB of GPU memory | TEXTURES.md |
| Page heap, full world | up to 4.8 GB, over Chrome's 4.4 GB limit | DIMENSIONS.md |

The shadow numbers predate the per-cascade culling, so they are an upper bound. Shadows and draw
distance are still the first suspects.

## What the panel should show

A preset at the top, then four groups. Moving any option switches the preset to **Custom**. The game
starts on High until the player picks something else; there is no detection of the machine for now.

Each option says when it takes effect:

- **live**: at once, with no hitch.
- **rebuild**: at once, but things nearby are rebuilt, so there is a short hitch.
- **restart**: on the next load of the world; the panel says so next to the option.

### Preset

`Low / Medium / High / Custom`

There is no Ultra (the owner's call): a player who wants more can raise the options by hand, so
the options' own ranges should reach above High.

### Display

| Option | Values | Takes effect | What it does |
|---|---|---|---|
| Render resolution | 50-100% of the screen | live | `engine.setHardwareScalingLevel`. The biggest single lever on a slow GPU, since grass, AO and the sky are paid per pixel. See *Resolution and sharp screens* below |
| Antialiasing | Off / FXAA / MSAA | FXAA live, MSAA restart | MSAA is fixed when the WebGL context is made (`core/engine.ts`). FXAA is a cheap post-process |
| Frame rate limit | 30 / 60 / Unlimited | live | Skips frames in the render loop. For laptops and battery; the browser always syncs to the screen, so there is no vsync switch |
| Field of view | 70-100° | live | Already there. Not a quality setting, but it belongs here |
| Show FPS | on/off | live | A small counter for players. The stats panel is debug only |

### World

| Option | Values | Takes effect | What it does |
|---|---|---|---|
| Draw distance | 100-2000 m | rebuild | Already there: chunk load radius, building reach, fog |
| Terrain detail | Low / Medium / High | rebuild | Terrain LOD ring distances, 200 and 400 m today (`world.ts`), scaled ×0.6 / ×1 / ×1.5 |
| Trees | Low / High | rebuild | No Off (the owner's call). Low and High move where the near model gives way to the far one (200 m today, `treeField.ts`) and how far bushes reach (400 m) |
| Grass | Off / Low / Medium / High | rebuild | Off is the current switch. The rest set reach (inside the 200 m full-detail ring) and density (`GRASS_CELL_SIZE`, `grassConfig.ts`) |
| Object detail | Low / Medium / High | live | When buildings and props switch to their far model and fade out (`buildingRenderer.ts`, `CUT_DISTANCE`, `FAR_DETAIL_DISTANCE`). `cullDistance` already scales with draw distance; this adds a factor of its own |
| Texture quality | Low / Medium / High | restart | `TEXTURE_RESOLUTION` 512 / 1024 / 2048 (High above today's). The main memory lever: Low quarters the GPU memory of every baked texture. Texture bakes are cached by size, so the IndexedDB cache grows per size used |
| Texture filtering | Trilinear / 4× / 8× / 16× anisotropic | live | Only building textures are anisotropic today (8×). Ground, bark and leaves would be covered too. The ground needs it most, since it is seen at a grazing angle |

### Lighting

| Option | Values | Takes effect | What it does |
|---|---|---|---|
| Shadows | Off / Low / Medium / High | rebuild | Map size, cascade count and shadow reach together; see the preset table below. Today it is only on or off |
| Ambient occlusion | Off / Low / High | live | Off disposes the pipeline. Low: 8 samples, cheap blur, half size. High: 16 samples, expensive blur (today's). Only the cost changes, not the look |
| Dynamic lights | Off / Low / High | rebuild | How many moving lights are lit at once: the player's pool, 3 today (`playerLights.ts`). Ties in with Graphics #3 (torches, spells). Changing the count recompiles materials, so it is not live |

**How AO looks is an artistic choice, not the player's** (the owner's call): its strength and radius are
fixed by us and leave the player's panel, to the debug panel. The player only picks Off, Low or High.
Low and High must look the same apart from noise and softness.

### Effects

| Option | Values | Takes effect | What it does |
|---|---|---|---|
| Particles | Low / Medium / High | live | Particle pool size (3000 sprites, 600 meshes, `feedback.json5`) and how much of other players' effects is shown (`others.particles`, 0.5 today) |
| Weather density | Low / Medium / High | rebuild | Rain streaks (18000), snow (16000), splashes (900), leaves (2600) in `precipitation.ts`. Halving them is barely seen |
| Flame distance | 10-80 m | live | Already there (`propEffects.ts`) |
| Creature animation | Low / High | live | How far beasts animate every frame or every other frame (45 and 110 m, `beastBody.ts`) |

### Not in the panel

- **Gameplay distances** (server interest radius, enemy range, nameplate distance) change what the
  player can see and do, not only what it costs, so no quality setting may touch them. A nameplate
  distance belongs in an Interface section, if anywhere.
- **Debug options** stay in the debug panel: wireframe, spectator, time of day, weather, dimension.
- **Worker counts** are set from the machine (`hardwareConcurrency`), as today.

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
- Today's options are handled: draw distance, field of view (70-100°, the owner's range), flame
  distance, High of trees (no Off: the owner's call), and Off/High of grass, shadows and ambient
  occlusion. AO strength and radius moved to the debug panel.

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
| Texture quality | Low (512) | Medium (1024) | Medium (1024) |
| Texture filtering | Trilinear | 4× | 8× |
| Shadows | Low: 1024 px, 2 cascades, 250 m | Medium: 2048, 2, 400 m | High: 2048, 3, 800 m (today) |
| Ambient occlusion | Off | Low | High (today) |
| Dynamic lights | Low (1) | Low | High (3) |
| Particles | Low | Medium | High |
| Weather density | Low | Medium | High |

High is today's game. Above it, by hand: draw distance to 2000, Terrain detail High, Texture quality
High (2048), 16× filtering, MSAA, and a shadow map of 4096 px with 4 cascades if the Shadows option
gets an advanced fold.

## Things to fix along the way

These came up in the survey. Each makes an option worth having, or is needed before it can work:

1. **Shadow casters need a distance cutoff.** Every loaded chunk casts, however far beyond the shadow's
   reach (BACKLOG.md). Without that, a shorter shadow reach at Low saves little.
2. **Shadow quality at runtime.** Map size and cascade count are constants, and the terrain shader
   computes its own cascade splits from them (`sunLighting.ts`, `litShading.ts`). Changing them means
   rebuilding the generator and passing the new values to the custom shaders, and a cascade-count
   change recompiles them.
3. **MSAA is probably lost while AO is on.** With a post-process chain the scene is drawn into a
   texture, not the multisampled screen, so the context's MSAA does nothing. To check. If so, the
   options are FXAA, or giving the first post-process's target samples.
4. **Resolution and sharp screens.** The engine is made without `adaptToDeviceRatio`, so on a screen
   with a device pixel ratio of 2 the game draws at half its resolution and is stretched. That is cheap,
   but blurry. The render resolution option should count from the real pixels
   (`setHardwareScalingLevel(1 / (devicePixelRatio × scale))`), and the presets cap it on such
   screens. A 4K screen at 100% is four times the pixels.
5. **The camera's far plane** is left at Babylon's 10000 while the world ends at the draw distance.
   Setting it from the draw distance tightens depth precision and culling a little.
6. **Saving.** The options go to localStorage, keyed apart from the game's saves, and are read before
   the world is built, so a "restart" option never builds things twice.

## Picking a preset

Not for now (the owner's call): the game starts on High and the player picks. Later it could read the
GPU's name, `navigator.deviceMemory` and `devicePixelRatio` to suggest a preset on the first start.

## Suggested order

1. Save the options, and add presets over the options that exist today. Small, and needed by
   everything after it.
2. Render resolution and FXAA: the largest win for the least work.
3. Shadow quality (with fixes 1 and 2).
4. Texture quality and filtering (memory).
5. The rest: terrain detail, object detail, grass and trees levels, AO levels, particles, weather.

The panel's look and layout belong to UI and its logic to Gameplay (WORKFLOW.md). Graphics provides
the setters behind each option and the preset values.

## Decided

- No Ultra preset; the options go higher by hand.
- AO: Off / Low / High for the player; its look (strength, radius) is ours and goes to debug.
- No automatic preset for now.
- Field of view 70-100°; trees cannot be turned off.
- The minimum machine is not decided yet. Low's values wait for it before they are tuned.
