import type { ArcRotateCamera, Engine, Scene } from "@babylonjs/core";
import { createScene } from "../core/engine";
import { createWorldData } from "../world/worldData";
import { createChunkBuildPool, createWorld, MAX_DRAW_DISTANCE, MIN_DRAW_DISTANCE, nextPaint, type World } from "../world/world";
import type { WorldContent } from "../world/content/worldContent";
import type { DimensionWorld } from "../sim/dimension";
import { createCharacter, type Character } from "../player/characterController";
import { createPlayerBody, type PlayerLook } from "./playerBody";
import type { BodyGear } from "./characterBody";
import type { PackSource } from "../world/content/resolveContent";
import { createCameraCollision, createThirdPersonCamera } from "../player/thirdPersonCamera";
import { createSpectatorCamera, type SpectatorCamera } from "../player/spectatorCamera";
import { chooseStarts, type ChosenStart } from "../world/settlements/starts";
import { startPoint } from "../sim/spawn";
import { createDebugMap, type DebugMap } from "../debug/debugMap";
import { createMapTileCache, type MapTileCache } from "../map/tileCache";
import { hashString } from "../world/content/dimensions";
import { createSettingsPanel, type SettingsPanel } from "../debug/settingsPanel";
import { createGraphicsOptions } from "../ui/graphicsOptions";
import { createPlaceLabels, type PlaceLabels } from "../ui/placeLabels";
import { createTextureBrowser, type TextureBrowser } from "../debug/textureBrowser";
import type { ViewSnapshot } from "../debug/positionPanel";
import { createLastView, type LastView } from "../debug/lastView";
import { createStatsPanel } from "../debug/statsPanel";
import { dock } from "../ui/hud";
import { createCollisionPanel, type CollisionPanel } from "../debug/collisionPanel";
import { createMemoryPanel } from "../debug/memoryPanel";
import type { PlayerLights } from "../world/lighting/playerLights";
import { AO_RADIUS_RANGE, AO_STRENGTH_RANGE, createAmbientOcclusion } from "../world/lighting/ambientOcclusion";
import { FLAME_DISTANCE } from "../world/props/propEffects";
import { applyPreset, PRESETS, presetOf, saveGraphicsSettings, SHARE, type GraphicsSettings } from "./graphicsSettings";
import { createAntialiasing, setFrameLimit, setRenderScale } from "../core/display";
import { setTextureFiltering, setTextureQuality } from "../world/materials/textureQuality";
import { setDynamicLights } from "../world/lighting/playerLights";
import { setParticleDensity } from "../particles/system";
import { setCreatureAnimation } from "./beastBody";
import { fpsCounter } from "../ui/fpsCounter";
import type { GraphicsHandler, GraphicsHandlers, GraphicsOptionId } from "../ui/graphicsOptions";

/** What the settings panels set that outlasts a dimension: the next one starts with them. */
export interface ViewSettings {
  /** The player's graphics options, kept in localStorage (game/graphicsSettings.ts). */
  graphics: GraphicsSettings;
  wireframe: boolean;
  /** How ambient occlusion looks - ours, not the player's: set in the debug panel. */
  aoLook: { strength: number; radius: number };
  /** The hour, so travelling does not jump the clock. */
  timeOfDay: number;
}

export interface DimensionViewOptions {
  engine: Engine;
  canvas: HTMLCanvasElement;
  content: WorldContent;
  seed: number;
  /** Where the player arrives: a point, or with `start` that start of the dimension, worked out
   *  from the generated world as the server does (NPCS.md, *The starting site*). */
  arrival: { x: number; z: number; start?: string };
  settings: ViewSettings;
  onProgress: (phase: string, completed: number, total: number) => void;
  /** Puts the player on the ground at a point - through the server. */
  teleport: (x: number, z: number) => void;
  /** Asks the server to go to another dimension (the settings panel's choice). */
  travel: (dimension: string) => void;
  /** The packs, and who the player is: their body is built from them (game/playerBody.ts). */
  packs: PackSource[];
  look: PlayerLook;
  /** False for a view with nobody in it - the world behind the main menu (FRONTEND.md): no body is
   *  built and the capsule is not drawn. */
  body?: boolean;
  /** Where its panels go (ui/hud.ts): the graphics settings in the options window (with what its
   *  Reset button calls), the debug switches and stats in the debug panel. */
  hud: { graphics: HTMLElement; debugSettings: HTMLElement; debugStats: HTMLElement; addGraphicsReset?: (reset: () => void) => () => void };
}

/**
 * One dimension as the page draws it (see DIMENSIONS.md): its own Babylon scene, its world built
 * from its content and seed, the player's capsule and cameras in it, and the debug panels that show
 * it. Travelling disposes the view and builds the next one; what lasts the whole page - the engine,
 * the server, music, the HUD's labels - is main.ts's.
 */
export interface DimensionView {
  readonly scene: Scene;
  readonly world: World;
  /** What the server takes rather than generating it again (see sim/dimension.ts). */
  readonly shared: DimensionWorld;
  readonly character: Character;
  readonly camera: ArcRotateCamera;
  readonly spectator: SpectatorCamera;
  readonly playerLights: PlayerLights;
  readonly cameraCollision: { update: (deltaSeconds: number) => void };
  readonly debugMap: DebugMap;
  /** The map's tiles for this dimension (MAP.md), for the minimap and the world map. */
  readonly mapTiles: MapTileCache;
  /** Where new characters start here, as the server places them (NPCS.md, *The starting site*). */
  readonly starts: readonly ChosenStart[];
  /** The content it was built from, and its seed. */
  readonly content: WorldContent;
  readonly seed: number;
  readonly placeLabels: PlaceLabels;
  readonly textureBrowser: TextureBrowser;
  readonly collisionPanel: CollisionPanel;
  readonly lastView: LastView;
  setSpectating: (on: boolean) => void;
  /** Puts the player's body in what it wears (ITEMS.md, *Equipment*): built again when it changes. */
  dress: (gear: BodyGear[]) => void;
  /** Moves the player - and, while flying, the spectator camera with it, as high over the new
   *  ground as it was over the old. */
  teleport: (x: number, z: number) => void;
  /** Teleports, and turns the camera as a view snapshot says. */
  gotoView: (view: Partial<ViewSnapshot> & { x: number; z: number }) => void;
  dispose: () => void;
}

// "14:06" rather than a raw "14.1" - the slider steps in hundredths of an hour (step 0.1 below is
// six minutes), which reads as noise unless it is put back into clock form.
function formatClockHours(hours: number): string {
  const wrapped = ((hours % 24) + 24) % 24;
  const h = Math.floor(wrapped);
  const m = Math.floor((wrapped - h) * 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Builds a dimension's scene and world, behind the loading screen `onProgress` writes to. */
export async function createDimensionView(options: DimensionViewOptions): Promise<DimensionView> {
  const { engine, canvas, content, seed, settings, onProgress } = options;
  const scene = createScene(engine);

  // Started first: each terrain worker spends a few seconds building its own copy of the world,
  // which overlaps with this thread building its own below.
  const chunkBuildPool = createChunkBuildPool(seed, content);
  onProgress(`${content.dimension.name}: shaping the land, zones, rivers, roads and settlements`, 0, 0);
  // A paint for that line first - or a moment's wait, in a background tab, which never paints.
  await nextPaint();
  const worldData = createWorldData(seed, content);
  const starts = chooseStarts(worldData, content.dimension);
  const arrival = options.arrival.start ? startPoint(starts, options.arrival.start) : options.arrival;
  // World creation is async because material textures are baked across a worker pool (see
  // textureBakePool.ts), which is the bulk of startup time unless the texture cache already has them.
  // Read as the textures are made: a change of the option shows from the next world on.
  setTextureQuality(settings.graphics.textureQuality);
  const world = await createWorld(scene, worldData, ({ phase, completed, total }) => onProgress(phase, completed, total), chunkBuildPool, arrival);

  onProgress("Placing the player", 0, 0);
  const character = createCharacter(scene, { x: arrival.x, y: world.heightAt(arrival.x, arrival.z), z: arrival.z });
  const playerLights = world.lightMover(character.mesh);
  // The player's body: built while the rest goes on, the capsule standing in until it is ready -
  // in its outfit, then again in what it wears once the server says (`dress`).
  let disposed = false;
  let building = false;
  let built = "";
  let wanted: { gear: BodyGear[] | undefined; signature: string } = { gear: undefined, signature: "outfit" };
  if (options.body === false) character.mesh.isVisible = false;
  function buildBody(): void {
    if (options.body === false || building || disposed || wanted.signature === built) return;
    building = true;
    const { gear, signature } = wanted;
    createPlayerBody(scene, options.packs, { ...options.look, gear }, seed)
      .then((body) => {
        building = false;
        if (disposed) return body.dispose();
        built = signature;
        character.attachBody(body);
        for (const mesh of body.meshes) {
          world.castShadow(mesh);
          playerLights.include(mesh);
        }
        buildBody();
      })
      .catch((error) => {
        building = false;
        built = signature;
        console.error("The player's body could not be built - the capsule stays.", error);
      });
  }
  buildBody();
  const dress = (gear: BodyGear[]): void => {
    wanted = { gear, signature: gear.map((g) => `${g.piece}${g.tint}`).join() };
    buildBody();
  };
  // The camera looks at the head (about 0.9 of the height up), not the middle of the capsule.
  const camera = createThirdPersonCamera(scene, canvas, character.mesh, character.settings.height * 0.42);
  const cameraCollision = createCameraCollision(camera, world.collision.world);
  // Camera near/far and the shadow generator's own frustum both need the real camera, which does
  // not exist until here - see World.attachCamera.
  world.attachCamera(camera);
  // A camera to fly about in, with no body - the settings panel's "Spectator" switches to it and back.
  const spectator = createSpectatorCamera(scene, canvas);
  function setSpectating(on: boolean): void {
    if (on === spectator.active) return;
    if (on) spectator.enter(camera);
    else spectator.leave(camera);
    world.attachCamera(on ? spectator.camera : camera);
  }
  function teleport(x: number, z: number): void {
    if (spectator.active) {
      const from = spectator.camera.position;
      const above = from.y - world.heightAt(from.x, from.z);
      spectator.moveTo(x, world.heightAt(x, z) + Math.max(2, above), z);
    }
    options.teleport(x, z);
  }
  function gotoView({ x, z, alpha, beta, radius }: Partial<ViewSnapshot> & { x: number; z: number }): void {
    teleport(x, z);
    if (alpha !== undefined) camera.alpha = alpha;
    if (beta !== undefined) camera.beta = beta;
    if (radius !== undefined) camera.radius = radius;
  }

  world.setWireframe(settings.wireframe);
  world.setTimeOfDay(settings.timeOfDay);
  const setFov = (degrees: number): void => {
    camera.fov = spectator.camera.fov = (degrees * Math.PI) / 180;
  };
  const graphics = settings.graphics;
  const ambientOcclusion = createAmbientOcclusion(scene, [camera, spectator.camera], {
    enabled: graphics.ambientOcclusion !== "off",
    quality: graphics.ambientOcclusion === "low" ? "low" : "high",
    ...settings.aoLook,
  });
  const antialiasing = createAntialiasing([camera, spectator.camera]);
  ambientOcclusion.onChange(antialiasing.refresh);
  const fps = fpsCounter(engine);
  // What each graphics option does (SCALABILITY.md); all of them applied now, as the player left them.
  const applyOption: { [K in Exclude<keyof GraphicsSettings, "preset">]: (value: GraphicsSettings[K]) => void } = {
    resolution: (percent) => setRenderScale(engine, percent),
    antialiasing: (mode) => antialiasing.setMode(mode),
    frameLimit: (limit) => setFrameLimit(engine, limit === "unlimited" ? 0 : Number(limit)),
    fov: setFov,
    showFps: (on) => fps.setVisible(on),
    drawDistance: (metres) => world.setDrawDistance(metres),
    terrainDetail: (level) => world.quality.setTerrainDetail(level),
    trees: (level) => world.quality.setTrees(level),
    grass: (level) => world.quality.setGrass(level),
    objectDetail: (level) => world.quality.setObjectDetail(level),
    // Read when a world's textures are made (above).
    textureQuality: () => {},
    textureFiltering: (level) => setTextureFiltering(level === "trilinear" ? 1 : Number(level)),
    shadows: (level) => {
      world.setShadowsEnabled(level !== "off");
      if (level !== "off") world.quality.setShadowQuality(level);
    },
    ambientOcclusion: (level) => {
      if (level !== "off") ambientOcclusion.setQuality(level);
      ambientOcclusion.setEnabled(level !== "off");
    },
    dynamicLights: setDynamicLights,
    particles: (level) => setParticleDensity(SHARE[level]),
    weatherDensity: (level) => world.quality.setWeatherDensity(SHARE[level]),
    flameDistance: (metres) => (world.flameSettings.distance = metres),
    creatureAnimation: setCreatureAnimation,
  };
  const optionIds = Object.keys(applyOption) as (keyof typeof applyOption)[];
  const applyGraphics = (id: keyof typeof applyOption): void => (applyOption[id] as (value: unknown) => void)(graphics[id]);
  for (const id of optionIds) applyGraphics(id);

  // Keyed by the seed and everything the packs say, so a change to either never shows an old tile.
  const mapTiles = createMapTileCache(`${seed}-${hashString(JSON.stringify(content)).toString(36)}`, content.dimension.id, world.buildMapTile);
  const debugMap = createDebugMap(world.sampleTerrain, world.worldExtent, world.materialLibrary, world.areaBounds, world.areaNames, world.settlements, world.features, world.landCellSites, world.cellPlacements, world.roads, content.dimension.links, starts, (x, z) => teleport(x, z), options.travel);
  // The player's graphics options, in the options window's Graphics tab (ui/graphicsOptions.ts). A
  // change is applied, saved, and the preset bar shows which preset the options now make (or Custom).
  const handlers: GraphicsHandlers = {};
  const showPreset = (): void => {
    graphics.preset = presetOf(graphics);
    graphicsPanel.controls.preset.show(graphics.preset);
  };
  for (const id of optionIds) {
    const handler: GraphicsHandler = {
      value: graphics[id],
      onChange: (value) => {
        (graphics as unknown as Record<string, unknown>)[id] = value;
        applyGraphics(id);
        showPreset();
        saveGraphicsSettings();
      },
    };
    handlers[id as GraphicsOptionId] = handler;
  }
  Object.assign(handlers.drawDistance!, { min: MIN_DRAW_DISTANCE, max: MAX_DRAW_DISTANCE });
  Object.assign(handlers.flameDistance!, { min: FLAME_DISTANCE.min, max: FLAME_DISTANCE.max });
  // High would bake every texture at 2048 px: past what the page's memory holds (SCALABILITY.md).
  handlers.textureQuality!.available = ["low", "medium"];
  handlers.preset = {
    value: graphics.preset,
    onChange: (value) => {
      if (value !== "custom") {
        applyPreset(graphics, value as "low" | "medium" | "high");
        for (const id of Object.keys(PRESETS.high) as (keyof typeof PRESETS.high)[]) {
          applyGraphics(id);
          graphicsPanel.controls[id].show(graphics[id]);
        }
      }
      showPreset();
      saveGraphicsSettings();
    },
<<<<<<< HEAD
  };
  const graphicsPanel = createGraphicsOptions(handlers);
=======
    trees: { value: level(settings.trees), available: ["high"], onChange: (v) => world.trees.setVisible((settings.trees = v !== "off")) },
    grass: { value: level(settings.grass), available: ["off", "high"], onChange: (v) => world.grass.setVisible((settings.grass = v !== "off")) },
    shadows: { value: level(settings.shadows), available: ["off", "high"], onChange: (v) => world.setShadowsEnabled((settings.shadows = v !== "off")) },
    ambientOcclusion: {
      value: level(settings.ambientOcclusion.enabled),
      available: ["off", "high"],
      onChange: (v) => ambientOcclusion.setEnabled((settings.ambientOcclusion.enabled = v !== "off")),
    },
    flameDistance: { value: world.flameSettings.distance, min: FLAME_DISTANCE.min, max: FLAME_DISTANCE.max, onChange: (value) => (world.flameSettings.distance = value as number) },
    fov: { value: settings.fov, onChange: (value) => setFov((settings.fov = value as number)) },
  });
>>>>>>> claude/ui-options-menu
  const stopGraphicsReset = options.hud.addGraphicsReset?.(graphicsPanel.reset);
  dock(graphicsPanel.element, options.hud.graphics);
  // How ambient occlusion looks is ours, not the player's (SCALABILITY.md): its sliders are in the debug panel.
  // ...and the developer's switches, in the debug panel.
  const settingsPanel: SettingsPanel = createSettingsPanel({
    toggles: [
      { label: "Wireframe", initial: settings.wireframe, onChange: (on) => world.setWireframe((settings.wireframe = on)) },
      {
        label: "Spectator",
        initial: false,
        onChange: (on) => {
          setSpectating(on);
          // Off the checkbox, or Space - up, while flying - would tick it again.
          (document.activeElement as HTMLElement | null)?.blur();
          canvas.focus();
        },
      },
    ],
    sliders: [
      {
        label: "AO strength",
        ...AO_STRENGTH_RANGE,
        initial: settings.aoLook.strength,
        onChange: (value) => ambientOcclusion.setStrength((settings.aoLook.strength = value)),
      },
      {
        label: "AO radius",
        ...AO_RADIUS_RANGE,
        initial: settings.aoLook.radius,
        format: (value) => `${value} m`,
        onChange: (value) => ambientOcclusion.setRadius((settings.aoLook.radius = value)),
      },
      {
        label: "Time",
        min: 0,
        max: 24,
        step: 0.1,
        initial: world.getTimeOfDay(),
        format: formatClockHours,
        onChange: (hours) => world.setTimeOfDay(hours),
      },
    ],
    selects: [
      {
        // Each zone's own weather, or one held everywhere to look at - blending in over a few seconds.
        label: "Weather",
        options: [{ value: "", label: "Natural" }, ...world.weather.weathers.map((w) => ({ value: w.id, label: w.name }))],
        initial: "",
        onChange: (id) => world.weather.force(id === "" ? null : id),
      },
      {
        // Debug travel (see DIMENSIONS.md): the server moves the player, and this view is rebuilt.
        label: "Dimension",
        options: content.dimensions.map((d) => ({ value: d.id, label: d.name })),
        initial: content.dimension.id,
        onChange: (id) => {
          (document.activeElement as HTMLElement | null)?.blur();
          options.travel(id);
        },
      },
    ],
  });

  dock(settingsPanel.element, options.hud.debugSettings);

  const placeLabels = createPlaceLabels(scene, world.labels);
  const textureBrowser = createTextureBrowser(world.materialLibrary);
  const statsPanel = createStatsPanel(scene, engine);
  dock(statsPanel.element, options.hud.debugStats);
  const collisionPanel = createCollisionPanel(scene, world.collision, statsPanel);
  createMemoryPanel(engine, scene, statsPanel);
  // Each config's and dimension's own: a spot in one world is open sea in another.
  const lastView = createLastView(content.config, content.dimension.start ? null : content.dimension.id);

  return {
    scene,
    world,
    shared: { world: worldData, treeHulls: world.trees.hulls, buildingModels: world.buildingModels },
    character,
    camera,
    spectator,
    playerLights,
    cameraCollision,
    debugMap,
    mapTiles,
    starts,
    content,
    seed,
    placeLabels,
    textureBrowser,
    collisionPanel,
    lastView,
    setSpectating,
    dress,
    teleport,
    gotoView,
    dispose() {
      disposed = true;
      // Out of the scene first - workers, chunks still coming - then the scene, which takes every
      // mesh, material, texture, camera and observer in it.
      world.dispose();
      character.dispose();
      spectator.dispose();
      debugMap.dispose();
      mapTiles.dispose();
      settingsPanel.dispose();
      graphicsPanel.element.remove();
      stopGraphicsReset?.();
      antialiasing.dispose();
      ambientOcclusion.dispose();
      placeLabels.dispose();
      textureBrowser.dispose();
      statsPanel.dispose();
      scene.dispose();
    },
  };
}
