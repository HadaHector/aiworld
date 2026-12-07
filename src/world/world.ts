import { treeTintRules } from "./foliage/treeTints";
import { Color3, type Camera, type Mesh, type Scene } from "@babylonjs/core";
import { createChunkManager, type ChunkLodLevel } from "./terrain/chunkManager";
import { createWorldCollision, type WorldCollision } from "./worldCollision";
import { createChunkBuildPool, type ChunkBuildPool } from "./terrain/chunkBuildPool";

export { createChunkBuildPool };
import type { TerrainSampler } from "./terrain/terrainSampler";
import type { WaterSample } from "./water";
import { createOceanPlane } from "./terrain/ocean";
import { createInlandWater } from "./terrain/riverWater";
import { createMaterialLibrary, type MaterialLibrary } from "./materials/materialLibrary";
import { plantedTrees } from "./foliage/featureTrees";
import { createBushScatter, createRockScatter, createTreeCover, createTreeScatter } from "./foliage/treeScatter";
import { createTreeField, type TreeField } from "./foliage/treeField";
import { createGrassField, type GrassField } from "./foliage/grassField";
import { createBuildingRenderer } from "./buildings/buildingRenderer";
import { FLAME_DISTANCE, type EffectGroup } from "./props/propEffects";
import { bakeBuildingTextures, createBuildingMaterial, type BuildingMaterial } from "./buildings/buildingMesh";
import type { ModelLight } from "./buildings/buildingTypes";
import type { SettlementLayout } from "./settlements/settlementLayout";
import type { CompoundLayout } from "./features/compound";
import type { CaveMouthSite } from "./dungeons/caveMouths";
import type { CellPlacement } from "./features/placementWhy";
import { createSunLighting, DEFAULT_DAY_NIGHT_CYCLE_MINUTES, SHADOW_QUALITIES } from "./lighting/sunLighting";
import { DYNAMIC_LIGHT_COUNTS, type DynamicLightSource } from "./lighting/dynamicLights";
import { AROUND_REACH, createPlayerLights, type PlayerLights } from "./lighting/playerLights";
import { createSkyDome } from "./sky/skyDome";
import { createWeatherSystem, type WeatherSystem } from "./weather/weatherSystem";
import { NO_WEATHER, type WeatherBlend } from "./weather/weatherTypes";
import { setWindStrength } from "./foliage/wind";
import { createPrecipitation } from "./weather/precipitation";
import type { AreaBounds, AreaWeight } from "./cells/areaField";
import type { SettlementSite } from "./settlements/settlementSites";
import type { FeatureSite } from "./features/featureSites";
import { WORLD_SEED, type PlaceLabel, type WorldData } from "./worldData";
import type { ModelledGroup } from "./buildings/buildingCollision";

import type { RoadNetwork } from "./roads/roadNetwork";
import { createMapTileMaker } from "../map/maker";

/** Coarse progress for the loading screen. `total` is 0 for phases with no countable steps. */
export interface WorldLoadProgress {
  phase: string;
  completed: number;
  total: number;
}

export interface World {
  heightAt: (worldX: number, worldZ: number) => number;
  /** What one stands on at a point with one's feet at `feet`: a floor inside a building where there
   *  is one under them - see buildings/buildingRenderer.ts - otherwise the ground. */
  groundAt: (worldX: number, worldZ: number, feet: number) => number;
  sampleTerrain: TerrainSampler;
  /** `immediate` builds whatever is queued on this thread now instead of handing it to the chunk
   *  build workers - see ChunkManager.update. */
  updateChunks: (playerX: number, playerZ: number, immediate?: boolean) => void;
  setDrawDistance: (loadRadius: number) => void;
  worldExtent: number;
  areaBounds: Map<number, AreaBounds>;
  areaNames: Map<number, string>;
  settlements: SettlementSite[];
  /** Each cell's major feature other than a settlement (a quarry) - see features/featureSites.ts. */
  features: FeatureSite[];
  /** The land cells' sites (a cell is everything nearest its site) - for the debug map's Zone view. */
  landCellSites: { x: number; z: number }[];
  /** What the world's things say to a player standing by them - each wayside sign its place's name
   *  (see ui/placeLabels.ts). */
  labels: PlaceLabel[];
  roads: RoadNetwork;
  /** Streets, squares and houses per settlement - see settlements/settlementLayout.ts. */
  settlementLayouts: SettlementLayout[];
  /** The compounds' yards and buildings (a churchyard's mausoleum among them) - features/compound.ts. */
  compoundLayouts: CompoundLayout[];
  /** Where caves open on steep hillsides - dungeons/caveMouths.ts. */
  caveMouths: CaveMouthSite[];
  /** What each land cell rolled and why it did or did not place it - features/placementWhy.ts. */
  cellPlacements: CellPlacement[];
  /** The building whose footprint (x, y, z) stands in, with a key unique to that one building. */
  buildingAt: (x: number, y: number, z: number) => { id: string; key: number } | undefined;
  /** The water surface and depth at a point (WATER.md). */
  waterAt: (x: number, z: number, y?: number) => WaterSample;
  materialLibrary: MaterialLibrary;
  trees: TreeField;
  grass: GrassField;
  /** Camera near/far and the shadow generator's own frustum both depend on the real camera, which
   *  main.ts creates after the world exists - call this once it does. */
  /** What the player collides with: the ground and trees around it (see worldCollision.ts). */
  collision: WorldCollision;
  /** Every building group with its near models made (see buildings/buildingCollision.ts). */
  buildingModels: readonly ModelledGroup[];
  attachCamera: (camera: Camera) => void;
  setShadowsEnabled: (enabled: boolean) => void;
  /** Where the lights gameplay makes come from (a fireball's, a burning target's): asked each frame,
   *  in the world's space (lighting/dynamicLights.ts). Null for none. */
  setEffectLights: (source: (() => readonly DynamicLightSource[]) | null) => void;
  /** The player's graphics options that act on the world (SCALABILITY.md; game/dimensionView.ts). */
  quality: WorldQuality;
  /** Draws the terrain as wireframe, to see mesh density and where each level of detail starts. */
  setWireframe: (enabled: boolean) => void;
  /** Re-blends the sky, fog colour and fog-start distance for wherever the player is now - see
   *  sky/skyDome.ts. Cheap (a handful of Color3/float lerps over however many areas are in range),
   *  so this is meant to be called every frame from the same sampleTerrain result main.ts already
   *  takes for the zone label, not gated behind any dirty check of its own. */
  updateAtmosphere: (areaWeights: AreaWeight[]) => void;
  /** A map tile's pixels (MAP.md) - drawn in a chunk worker, or a slice a frame here without one. */
  buildMapTile: (tx: number, tz: number) => Promise<Uint8ClampedArray>;
  /** Advances the day-night cycle and re-blends lighting for wherever the player is now - see
   *  lighting/sunLighting.ts's updateDayNight. Meant to be called every frame alongside
   *  updateAtmosphere, with the same areaWeights and the frame's own delta time. */
  updateDayNight: (deltaSeconds: number, areaWeights: AreaWeight[]) => void;
  /** Advances every in-range zone's weather and hands the blend to the light and the wind - see
   *  weather/weatherSystem.ts. Every frame, before updateDayNight and updateAtmosphere, which use it. */
  updateWeather: (deltaSeconds: number, areaWeights: AreaWeight[], playerX?: number, playerZ?: number, playerY?: number) => void;
  /** The zones' weather: what one area's is now (for the HUD), and picking one by hand to look at. */
  weather: WeatherSystem;
  /** The weather where the player stands now, as the last `updateWeather` blended it - for the ambience (src/audio/ambience.ts). */
  weatherBlend: () => WeatherBlend;
  /** How far underground the light is, 0 (out) to 1 (in), as it fades - for the ambience. */
  undergroundShare: () => number;
  /** Jumps the clock to a given hour (0-24, wrapping) - what the settings-panel time-of-day slider
   *  drives, so previewing the far side of a slow cycle doesn't mean actually waiting for it. */
  setTimeOfDay: (hours: number) => void;
  getTimeOfDay: () => number;
  /** Lights a mesh that moves about - the player - by the houses' own lights near it (see
   *  lighting/playerLights.ts); its update is called each frame. */
  lightMover: (mesh: Mesh) => PlayerLights;
  /** Has a mesh cast the sun's shadow - the player's body (game/playerBody.ts). */
  castShadow: (mesh: Mesh) => void;
  /** The shader houses are drawn with, over the building materials - what a dungeon's parts are
   *  drawn with too (DUNGEONS.md, *Building it*). */
  buildingMaterial: BuildingMaterial;
  /**
   * Underground (DUNGEONS.md, *Light*): the sun, moon and sky fade out - at once, with `now` - and
   * only `ambient` is left, the rain and snow stop, the fog closes in dark; null brings the day back.
   */
  setUnderground: (ambient: [number, number, number] | null, now?: boolean) => void;
  /** More lights that light the player as the houses' do - a dungeon's torches (world space); none, null. */
  setExtraLights: (lights: readonly ModelLight[] | null) => void;
  /** Every house's flames, for the prop effects (PROP_EFFECTS.md). */
  effectGroups: readonly EffectGroup[];
  /** The player's setting for how far from the camera flames run (metres); the prop effects read it. */
  flameSettings: { distance: number };
  /** Stops what lives outside the scene - the chunk build and light bake workers, chunks still
   *  coming. The meshes, materials and textures go with `scene.dispose()`, after this. */
  dispose: () => void;
}

// The seed lives with the world's data, which the simulation makes too; here for older importers.
export { WORLD_SEED };

const CHUNK_SIZE = 64;
// Grid spacing doubles as distance doubles, which keeps a triangle about the same size on screen.
// The last level runs out to the draw distance.
const CHUNK_LOD_LEVELS: ChunkLodLevel[] = [
  { subdivisions: 24, maxDistance: 200 },
  { subdivisions: 12, maxDistance: 400 },
  { subdivisions: 6, maxDistance: Infinity },
];
const UNLOAD_HYSTERESIS = CHUNK_SIZE; // unload radius = load radius + this, a 1-chunk buffer band

/** The terrain detail option scales the level boundaries above: Medium is them. */
const TERRAIN_DETAIL = { low: 0.6, medium: 1, high: 1.5 };
/** The object detail option: how far props are drawn by their size, and houses in full. */
const OBJECT_DETAIL = { low: 0.6, medium: 0.8, high: 1 };
/** The grass option, Low to High: its reach and the share of tufts drawn. */
const GRASS_DETAIL = { low: { reach: 0.5, density: 0.5 }, medium: { reach: 0.75, density: 0.75 }, high: { reach: 1, density: 1 } };

type Level = "low" | "medium" | "high";

/** The graphics options that act on the world, each set at once (some rebuild what is near). */
export interface WorldQuality {
  setShadowQuality: (level: Level) => void;
  setTerrainDetail: (level: Level) => void;
  /** Trees, bushes and boulders: Off hides them, Low draws bushes and boulders less far. */
  setTrees: (level: "off" | "low" | "high") => void;
  setGrass: (level: "off" | Level) => void;
  setObjectDetail: (level: Level) => void;
  /** The share of rain, snow and falling leaves drawn, 0-1. */
  setWeatherDensity: (share: number) => void;
  /** How many dynamic lights light the world at once (lighting/dynamicLights.ts). */
  setDynamicLights: (level: "off" | "low" | "high") => void;
}

export const DEFAULT_DRAW_DISTANCE = 800;
/** Where the fog starts and ends underground, metres. */
const UNDERGROUND_FOG = [15, 160];
export const MIN_DRAW_DISTANCE = 100;
export const MAX_DRAW_DISTANCE = 2000;

// Re-exported so main.ts's settings panel can label the time-of-day slider without reaching past
// World's own public surface into lighting/sunLighting.ts directly.
export { DEFAULT_DAY_NIGHT_CYCLE_MINUTES };

// Fog's far edge is sized off the draw distance rather than a fixed world-unit band, so it always
// meets the far edge of loaded chunks at the same fraction of the way there, whatever the slider
// is set to - a fixed band either fogs out ground well short of the load radius (small setting) or
// never reaches full fog before chunks stop loading at all (large setting). Where fog STARTS is a
// per-biome fraction of this same draw distance instead - see BiomeAtmosphere.fogStartFraction.
const FOG_END_FRACTION = 0.95;

/**
 * Orchestrates world content: the cell-based land/area system, and terrain streamed in as
 * chunks around the player. World size is derived from generated content (see
 * cells/worldLayout.ts), not manually set. sampleTerrain is exposed for future
 * props/structures/gameplay systems to query biome/land at a point.
 */
/**
 * Resolves after the browser has had a chance to paint - two frames, one to flush the style/layout
 * change and one to be sure it reached the screen.
 *
 * The timeout is not belt-and-braces: requestAnimationFrame does not fire at all in a background
 * tab, so without it, loading the page in one would hang world creation indefinitely rather than
 * merely skipping a repaint. Whichever fires first wins; missing a paint is fine, hanging is not.
 *
 * Use this rather than writing the same promise inline: in a background tab the frame callbacks stay
 * queued until the tab is shown, and an inline arrow keeps its whole enclosing function's scope alive
 * that long - a torn-down dimension's world among it (see DIMENSIONS.md).
 */
export function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      resolve();
    };
    requestAnimationFrame(() => requestAnimationFrame(finish));
    setTimeout(finish, 60);
  });
}

export async function createWorld(
  scene: Scene,
  /** The world to draw, generated from the seed and the packs (see worldData.ts). */
  data: WorldData,
  onProgress?: (progress: WorldLoadProgress) => void,
  /** The chunk build workers, if they were started before `data` was made - each spends a few
   *  seconds building its own copy of the world (see chunkBuild.worker.ts), which is best overlapped
   *  with this thread making `data`. Started here otherwise. */
  startedPool?: ChunkBuildPool | null,
  /** Where the terrain is built first: where the player arrives. */
  start: { x: number; z: number } = { x: 0, z: 0 },
): Promise<World> {
  const { content, seed } = data;
  const sunLighting = createSunLighting(scene);

  let buildPool = startedPool === undefined ? createChunkBuildPool(seed, content) : startedPool;

  /** Says what comes next, and lets it be painted before the (synchronous) work starts. */
  const phase = async (text: string): Promise<void> => {
    onProgress?.({ phase: text, completed: 0, total: 0 });
    await nextPaint();
  };

  const { sampleTerrain, worldExtent, areaBounds, areaNames, settlements, features, roads, settlementLayouts, compoundLayouts, areaBiomes, heightAt } = data;
  // The trees features plant (the druid grove's ring): drawn and collided like the scatter's own.
  const planted = plantedTrees(compoundLayouts, content.treeKinds);

  const materialLibrary = await createMaterialLibrary(scene, seed, content, areaBiomes, sunLighting, (done, total) => {
    onProgress?.({ phase: "Baking material textures", completed: done, total });
  });

  // Bushes and boulders are drawn by the same field as the trees - thin instances all.
  await phase(`Growing ${content.treeKinds.length} kinds of tree, ${content.bushKinds.length} of bush and ${content.rockKinds.length} of boulder`);
  const trees = await createTreeField(
    scene,
    sunLighting.shadowGenerator,
    [...content.treeKinds, ...content.rockKinds, ...content.bushKinds],
    seed,
    materialLibrary.litShading,
    undefined,
    areaBiomes.map((biome, areaId) => treeTintRules(seed, areaId, biome)),
  );
  await phase(`Sowing ${content.grassKinds.length} kinds of grass`);
  const grass = createGrassField(scene, seed, materialLibrary.litShading, content.grassKinds);
  await phase(`Baking ${content.buildingMaterials.length} building materials`);
  const buildingTextures = await bakeBuildingTextures(seed, content.buildingMaterials);
  const buildingMaterial = createBuildingMaterial(scene, materialLibrary.litShading, buildingTextures);
  // Only the colours taken out: a closure naming `buildingTextures` would keep its 1024² bakes (200 MB
  // in the full world) alive as long as anything made in this function is.
  const buildingColors = buildingTextures.averageColors;
  // In the bake's order (the array's materials, then those only props are made of).
  const mapColors = { buildings: Object.fromEntries(buildingTextures.materials.map((m, i) => [m.id, buildingColors[i]])), trees: trees.mapColors };
  await phase(`Building the buildings of ${settlementLayouts.length} settlements and ${compoundLayouts.length} compounds`);
  const buildings = createBuildingRenderer(
    scene,
    data.buildingGroups,
    buildingMaterial,
    sunLighting.shadowGenerator,
    DEFAULT_DRAW_DISTANCE,
    materialLibrary.setTerrainCuts,
  );
  // The outdoor props' lights light the ground, grass and trees round them.
  const dynamicLights = materialLibrary.litShading.dynamicLights;
  dynamicLights.setPlaced(
    buildings.outdoorLights.map((light) => {
      const [x, y, z] = light.position;
      return { x, y, z, r: light.color[0] * light.intensity, g: light.color[1] * light.intensity, b: light.color[2] * light.intensity, radius: light.radius, gameplay: false, seed: (x * 12.9898 + z * 78.233) % 6.283 };
    }),
  );
  await phase("Raising the sky");
  const sky = createSkyDome(scene);

  // Sent now that the textures are baked; queued behind each worker's own world building if it is
  // still busy with that, and ahead of any chunk it is asked to build.
  buildPool?.setGroundColors(materialLibrary.averageColors);
  buildPool?.setMapColors(mapColors);

  if (buildPool) {
    await phase("Waiting for the terrain workers to build their own copy of the world");
    try {
      await buildPool.ready;
    } catch (error) {
      console.error("Chunk build workers failed to start; building terrain on the main thread.", error);
      buildPool.dispose();
      buildPool = null;
    }
  }

  const collision = createWorldCollision(trees, CHUNK_SIZE, buildings.cellarCuts);
  const chunkManager = createChunkManager({
    scene,
    buildContext: {
      sampleTerrain,
      materialBlender: materialLibrary.blender,
      scatterTrees: createTreeScatter(seed, content, planted),
      scatterBushes: createBushScatter(seed, content, sampleTerrain),
      scatterRocks: createRockScatter(seed, content, sampleTerrain),
      treeCover: createTreeCover(seed, content),
      grassKinds: content.grassKinds,
      seed: seed,
      groundColors: materialLibrary.averageColors,
    },
    buildPool,
    materialLibrary,
    trees,
    grass,
    collision,
    shadowGenerator: sunLighting.shadowGenerator,
    chunkSize: CHUNK_SIZE,
    lodLevels: CHUNK_LOD_LEVELS,
    loadRadius: DEFAULT_DRAW_DISTANCE,
    unloadRadius: DEFAULT_DRAW_DISTANCE + UNLOAD_HYSTERESIS,
  });
  /** Without workers, tiles are made here, about 4 ms of one at a time between frames. */
  let makeTileHere: ReturnType<typeof createMapTileMaker> | null = null;
  function buildMapTile(tx: number, tz: number): Promise<Uint8ClampedArray> {
    if (buildPool) return buildPool.buildMapTile(tx, tz);
    makeTileHere ??= createMapTileMaker(
      { seed, content, sampleTerrain, materialBlender: materialLibrary.blender, treeCover: createTreeCover(seed, content), scatterTrees: createTreeScatter(seed, content, planted), scatterBushes: createBushScatter(seed, content, sampleTerrain), scatterRocks: createRockScatter(seed, content, sampleTerrain), buildingGroups: () => data.buildingGroups },
      { ...mapColors, ground: materialLibrary.averageColors },
    );
    const steps = makeTileHere(tx, tz);
    return new Promise((resolve, reject) => {
      const pump = (): void => {
        try {
          const until = performance.now() + 4;
          for (;;) {
            const next = steps.next();
            if (next.done) return resolve(next.value);
            if (performance.now() > until) break;
          }
          setTimeout(pump, 0);
        } catch (error) {
          reject(error);
        }
      };
      pump();
    });
  }

  // loadInitial blocks for a few hundred ms, so give the browser a frame to actually paint the
  // "building terrain" message before it starts - otherwise the loading screen sits on the
  // previous phase for the whole thing.
  await phase("Building the terrain around the start: ground, trees, grass and collision");
  chunkManager.loadInitial(start.x, start.z);
  await phase("Flooding the ocean");

  // Only needs to reach past the farthest fog - it follows the camera (see ocean.ts).
  const ocean = createOceanPlane(scene, sunLighting, sky, [materialLibrary.terrainMaterial, materialLibrary.floatingMaterial], { size: MAX_DRAW_DISTANCE * 2.5 });
  // The water above the sea: rivers at their own level, ponds and pools (riverWater.ts).
  const inlandWater = createInlandWater(scene, sunLighting, sky, data.riverProfiles, () => data.waters.flats, heightAt);
  ocean.setHoles(inlandWater.oceanHoles);

  // Tracked so updateAtmosphere can turn a biome's fogStartFraction into an actual distance without
  // main.ts having to know or pass the draw distance itself every frame.
  let drawDistance = DEFAULT_DRAW_DISTANCE;

  const groundAt = (worldX: number, worldZ: number, feet: number) => buildings.floorAt(worldX, worldZ, feet) ?? heightAt(worldX, worldZ);
  const updateChunks = (playerX: number, playerZ: number, immediate?: boolean) => {
    chunkManager.update(playerX, playerZ, immediate);
    buildings.updateCollision([{ x: playerX, z: playerZ }], collision.setExtra, collision.clearExtra);
  };
  const setDrawDistance = (loadRadius: number) => {
    drawDistance = loadRadius;
    chunkManager.setRadii(loadRadius, loadRadius + UNLOAD_HYSTERESIS);
    buildings.setDrawDistance(loadRadius);
    scene.fogEnd = loadRadius * FOG_END_FRACTION;
  };
  // Sets the initial fog-end directly rather than through setDrawDistance, which would otherwise
  // re-run chunkManager's own enqueue/unload pass a second time against the start it already
  // loaded via loadInitial above. fogStart is set by the first updateAtmosphere call instead of
  // here - it depends on the player's own zone, which does not exist until main.ts's first frame.
  scene.fogEnd = DEFAULT_DRAW_DISTANCE * FOG_END_FRACTION;
  const setShadowsEnabled = (enabled: boolean) => {
    sunLighting.setShadowsEnabled(enabled);
    materialLibrary.setShadowsEnabled(enabled);
  };
  // Reads sunLighting's own clock rather than taking timeHours as a parameter, so main.ts doesn't
  // have to thread it through - callers just need to call updateDayNight first each frame (main.ts
  // does) so this reads the frame's current time rather than the previous frame's.
  const weather = createWeatherSystem(seed, content.weathers);
  let weatherNow: WeatherBlend = NO_WEATHER;
  // Where leaves may fall: under trees (the tree cover at the ground, as the chunks read it).
  const leafCover = createTreeCover(seed, content);
  const precipitation = createPrecipitation(scene, heightAt, (x, z) => {
    const sample = sampleTerrain(x, z);
    return leafCover(x, z, { height: sample.height, surfaceHeight: sample.height, slope: 0, sample });
  });
  // The light the rain and snow are seen by: the sky's fill and some of the sun's - so they are
  // bright by day, grey under a dark sky and dim at night.
  const fallLight = new Color3();
  // How far under a roof the player is, 0 to 1: the fall fades out over about a second going into a
  // house and back in coming out, so the doorway is not a hard edge. Cellars and caves have their own
  // fade (`underground`).
  let sheltered = 0;
  const updateWeather = (deltaSeconds: number, areaWeights: AreaWeight[], playerX = 0, playerZ = 0, playerY?: number) => {
    const roofed = playerY !== undefined && data.buildingAt(playerX, playerY, playerZ) !== undefined;
    sheltered = Math.min(1, Math.max(0, sheltered + (roofed ? 1 : -1) * deltaSeconds));
    precipitation.setCentre(playerX, playerZ);
    weatherNow = weather.update(deltaSeconds, areaWeights);
    sunLighting.setWeather(weatherNow.sun, weatherNow.ambient);
    setWindStrength(weatherNow.wind);
    sunLighting.ambientColor.scaleToRef(sunLighting.ambientIntensity * 1.3, fallLight);
    fallLight.r = Math.min(1.1, fallLight.r + sunLighting.color.r * sunLighting.intensity * 0.5);
    fallLight.g = Math.min(1.1, fallLight.g + sunLighting.color.g * sunLighting.intensity * 0.5);
    fallLight.b = Math.min(1.1, fallLight.b + sunLighting.color.b * sunLighting.intensity * 0.5);
    const open = (1 - sunLighting.underground) * (1 - sheltered);
    // Leaves: the zones' own fall, blended by weight, thinned out by rain and snow (they stick) and
    // stirred up by wind - a gale is a drift, a still day a few.
    let leafy = 0;
    let leafWeight = 0;
    for (const w of areaWeights) {
      leafy += w.biome.fallingLeaves * w.weight;
      leafWeight += w.weight;
    }
    leafy = leafWeight > 0 ? leafy / leafWeight : 0;
    const leafAmount = leafy * open * Math.max(0, 1 - weatherNow.rain * 1.5 - weatherNow.snow * 2) * Math.min(1, 0.55 + weatherNow.wind * 0.45);
    precipitation.update(weatherNow.rain * open, weatherNow.snow * open, fallLight, leafAmount);
    ocean.setRain(weatherNow.rain);
    inlandWater.setRain(weatherNow.rain);
  };
  const updateAtmosphere = (areaWeights: AreaWeight[]) => {
    sky.update(areaWeights, drawDistance, sunLighting.getTimeHours(), sunLighting.direction, weatherNow);
    // Underground the far end of a hall fades into the dark, not into the sky's haze.
    const under = sunLighting.underground;
    if (under > 0) {
      scene.fogColor.scaleInPlace(1 - under);
      scene.fogStart += (UNDERGROUND_FOG[0] - scene.fogStart) * under;
      scene.fogEnd += (UNDERGROUND_FOG[1] - scene.fogEnd) * under;
    }
  };
  let extraLights: readonly ModelLight[] = [];
  const lightsNear = (x: number, y: number, z: number): ModelLight[] => {
    const found = buildings.lightsNear(x, y, z);
    for (const light of extraLights) {
      const [lx, ly, lz] = light.position;
      if (Math.hypot(lx - x, ly - y, lz - z) < light.radius + AROUND_REACH) found.push(light);
    }
    return found;
  };

  return {
    buildingAt: data.buildingAt,
    waterAt: data.waterAt,
    heightAt,
    groundAt,
    sampleTerrain,
    updateChunks,
    setDrawDistance,
    worldExtent,
    areaBounds,
    areaNames,
    settlements,
    features,
    landCellSites: data.landCellSites,
    labels: data.labels,
    roads,
    compoundLayouts,
    caveMouths: data.caveMouths,
    cellPlacements: data.cellPlacements,
    settlementLayouts,
    materialLibrary,
    trees,
    grass,
    collision,
    buildingModels: buildings.models,
    buildMapTile,
    attachCamera: sunLighting.attachCamera,
    setShadowsEnabled,
    quality: {
      setShadowQuality: (level) => sunLighting.setShadowQuality(SHADOW_QUALITIES[level]),
      setTerrainDetail: (level) => chunkManager.setLodDistances(CHUNK_LOD_LEVELS.map((l) => l.maxDistance * TERRAIN_DETAIL[level])),
      setTrees: (level) => {
        trees.setVisible(level !== "off");
        if (level !== "off") chunkManager.setFoliageDetail(level);
      },
      setGrass: (level) => {
        grass.setVisible(level !== "off");
        if (level !== "off") grass.setDetail(GRASS_DETAIL[level].reach, GRASS_DETAIL[level].density);
      },
      setObjectDetail: (level) => buildings.setDetail(OBJECT_DETAIL[level]),
      setWeatherDensity: precipitation.setDensity,
      setDynamicLights: (level) => dynamicLights.setLimit(DYNAMIC_LIGHT_COUNTS[level]),
    },
    setEffectLights: dynamicLights.setGameplay,
    setWireframe: materialLibrary.setWireframe,
    updateAtmosphere,
    updateDayNight: sunLighting.updateDayNight,
    updateWeather,
    weather,
    weatherBlend: () => weatherNow,
    undergroundShare: () => sunLighting.underground,
    setTimeOfDay: sunLighting.setTimeHours,
    getTimeOfDay: sunLighting.getTimeHours,
    lightMover: (mesh) => createPlayerLights(scene, mesh, lightsNear, collision.world, sunLighting),
    castShadow: (mesh) => sunLighting.shadowGenerator.addShadowCaster(mesh, false),
    buildingMaterial,
    setUnderground: sunLighting.setUnderground,
    setExtraLights: (lights) => {
      extraLights = lights ?? [];
    },
    effectGroups: buildings.effectGroups,
    flameSettings: { distance: FLAME_DISTANCE.default },
    dispose() {
      chunkManager.dispose();
      buildPool?.dispose();
      buildings.dispose();
      inlandWater.dispose();
    },
  };
}
