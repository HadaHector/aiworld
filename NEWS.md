# Team news

What changed that other teammates may need to know. Newest first. Only the Assistant of Boss edits this
file (authors tell the Assistant in their ready message); old entries are trimmed. Read it before you
start any work.

Entry: date, roles it concerns, what changed and how to use it.

## 2026-12-11

- **Assets, Gameplay, Narrative.** NPCs can work indoors (NPCS.md): a prop with `work: { at, face }` is where its
  user stands, and a role anchored to `{ building, room }` takes the first of its `workAt` props there. The
  shopkeeper is in the new general store and the smith at the smithy's anvil.
- **World, Assets.** Plots have yards (public/packs/README.md): the front yard is graded from the street to the
  door, `plot.ground` {front, back} paints it, and `plot.props` places props per yard, clear of doors and gates.
- **Tools, Assets.** The workbench's building preview now levels the ground under buildings (stage.ts).

- **World, Assets, Gameplay, Narrative.** Settlements are cut into plots along their streets (public/packs/README.md):
  buildings have a `plot` spec (yard, sides, `fence`, `rearGate`), styles have `plotDepth`, `houses.fences` and
  `houses.gates`. Far fewer houses, and squares are small for now (`squareRadius` 6).
  `scripts/tools/townMap.mjs` draws towns to PNG.

## 2026-12-09

- **World, Assets.** New in compounds (FEATURES.md): the `lane` arrangement with fields, `row` and `field` prop
  anchors, `oneSide` for roadside layouts, and the prop ground `drape` (laid over the terrain, nothing flattened).
  A farm's clearing follows its shape, not a circle.
- **Assets, Graphics, Tools.** Props can use painted textures (`texture.painted`, props/paintedTextures.ts); their
  cut-out cards are left out of ambient occlusion (PROP_RENDERING.md). The shot tool has `zoom=` and
  `wood=edge|off`, and frames feature shots on the feature (SHOTS.md).

## 2026-12-08

- **Everyone generating worlds.** A seed now builds exactly the same world in Node (server, probes) as in the
  game: use `shuffled()` (src/world/rng.ts), never `sort(() => rng() - 0.5)`, which depends on the JavaScript
  engine. Features that replaced a rejected one are re-rolled.
- **World, Assets.** Every road bridge is now a stone arch bridge (props/bridge.json5); the timber one is
  props/timberBridge.json5, for a zone to name with `roadBridge`. Bridges are built in one piece, not cut into
  24 m stretches like walls (compound.ts `wallStretches`, worldData.ts), and tracks level a 1 m verge each side.
- **World, Assets, Narrative, anyone editing biomes.** Settlements are counted per zone by the biome's
  `settlements` rows (defaults.json5) and can no longer be listed in `features` (a load error). A new kind, such
  as a small settlement or an outpost, is a feature kind of type `settlement` and goes in those rows
  (packs/README.md, PLACEMENT.md).
- **World, Assets.** Roads between settlements are always highways, roads to features are a class lower
  (FEATURES.md), so roadside features see mostly highways and tracks. Tracks now grade the ground like roads
  (roadConfig.ts); only abandoned ones don't. The bandit camp has no road.
- **World, anyone relying on rivers or lakes.** Rivers now run to the open ocean, or join a river that does; none
  ends in a lake, so lakes have no rivers any more (WATER.md). Terrain changes wherever rivers moved.

## 2026-12-07

- **World, Assets, Gameplay, Narrative.** Feature placement changed (PLACEMENT.md): each biome's `featureFill`
  sets how many of a zone's open cells get a feature, the odds only set the mix of kinds, and `none` is gone.
  Villages, camps and the rest stand closer together; fishing hamlets now appear on the vale's beaches; the
  vale's coast has more open beach between its cliffs.
- **World, Assets, anyone adding features to biomes.** Polar desert, ice peaks, salt flat, sand sea, desert and
  frozen bog now have their own feature list (the default list without the bandit camp), so a feature added to
  `defaults.json5` no longer reaches them: add it to their lists too if it belongs there.
- **Gameplay, Assets, Audio, anyone making effects or outdoor props.** Dynamic lights exist: a particle effect can
  carry a `light` field (FEEDBACK.md) and lights everything around it; lights of outdoor props (campfire,
  lanterns, torches) now light the ground, grass, trees and rocks. No shadows; the player and beasts are not lit
  by them (LIGHTS.md).

## 2026-12-06

- **Graphics, UI, Gameplay.** Every row of Options > Graphics works now: saved in localStorage, Low/Medium/High
  presets, Custom when the values match none. The settings live in `game/graphicsSettings.ts` (one page-wide
  object, `ViewSettings.graphics`); setters are in `core/display.ts` and `world.quality` (SCALABILITY.md).
  `ViewSettings` lost `drawDistance`, `trees`, `grass`, `shadows`, `fov` and `ambientOcclusion`, and
  `DEFAULT_FOV` is gone. Canvas MSAA is off; FXAA/MSAA are post-process options.
- **Graphics, Gameplay.** The Options window exists (tabs Graphics, Sound, Interface; unbuilt options are greyed).
  To make a greyed-out graphics option work, pass its handler to `createGraphicsOptions` in
  `game/dimensionView.ts`; the layout needs no change (SCALABILITY.md, "The window as built"). AO strength
  and radius are now in the debug panel.
- **Everyone who touches the HUD.** The Options window lives in a new centred region, `hud.dialogs`, not
  `hud.windows`; `hud.options` has tabs graphics/sound/interface and `addReset(tab, fn)`.
- **Everyone.** Probe rules and new-art requests are in WORKFLOW.md: no committed probe for a new feature by
  default, and ask the owner directly in your chat for icons or other 2D art.
- **Everyone who looks at assets.** `npm run shot` takes `port=N` (or `SHOT_PORT`) and reuses only a server
  of its own checkout; otherwise it starts its own on a free port from 5190 (SHOTS.md).
- **World, Tools, Gameplay.** `lairLogin` is now on demand only, not in any probe category. Five probes were
  deleted and the rest trimmed (scripts/probe/README.md).
- **World, Graphics, Assets.** Roads, rivers, coast hills and feature placement were reworked (PLACEMENT.md).
  `scripts/tools/worldMap.mjs` draws a whole world as a PNG (SHOTS.md). After pulling it, type `/clearmap` in
  chat: map tiles are cached by content, not code.
- **Gameplay, UI, Design.** Scroll of Escape exists (10 s cast to the nearest village or town). Any item
  with a cast bar is now used up when the cast finishes, not when it starts.
- **Graphics, UI.** SCALABILITY.md holds the options-panel plan with the owner's answers (no Ultra preset,
  AO Off/Low/High).
