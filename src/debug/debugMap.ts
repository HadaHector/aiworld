import { Color3 } from "@babylonjs/core";
import type { TerrainSample, TerrainSampler } from "../world/terrain/terrainSampler";
import { SEA_LEVEL, type AreaBounds } from "../world/cells/areaField";
import { GROWTH_RADIUS_SAFETY_FACTOR } from "../world/cells/config";
import type { MaterialLibrary } from "../world/materials/materialLibrary";
import type { SettlementSite } from "../world/settlements/settlementSites";
import type { FeatureSite } from "../world/features/featureSites";
import { describeCheck, mainReason, type CellPlacement } from "../world/features/placementWhy";
import type { DimensionLink } from "../world/content/dimensions";
import type { RoadClassId } from "../world/roads/roadConfig";
import type { RoadNetwork } from "../world/roads/roadNetwork";
import { addLand, landOf, levelColour, levelLabel, regionTiles, speciesColour, spawnRegion, summarise, type LandShare, type SpawnMark, type SpawnRegion } from "./spawnLayer";

/** Where the creature layer's points come from: a tile's points, and the player's level to tint them by. */
export interface SpawnSource {
  points(tile: SpawnRegion): { marks: SpawnMark[]; playerLevel: number | null };
}

// The creature layer: a dot per spawn point, coloured by species, a square for a camp, bigger for a
// group; its level written beside it once the view is this close.
const SPAWN_LABEL_MAX_HALF_SIZE = 1600;
// A view too large to make every point in (spawnLayer.ts) shows the square round the player; that
// square moves in these steps, so walking does not make the points again every frame.
const SPAWN_REGION_STEP = 500;
// The layer's points are made in small steps, this many milliseconds of them a frame, and drawn as
// they come at most this often. A step is one 40 m tile's points (spawnLayer.ts SPAWN_TILE): a point
// or so, and the collision chunks its room checks build (about 6-10 ms a chunk headless, more on the
// page). A step is not cut short, so a frame runs over the budget by at most one step; the panel shows
// the steps' mean and worst as measured on the page.
const SPAWN_FRAME_BUDGET_MS = 12;
const SPAWN_REDRAW_MS = 300;

/** The creature layer of one region, filling in: its tiles nearest the player first, how many are
 *  done, the marks and land so far, and the drawn element (null when it must be built again). */
interface CreatureLayer {
  key: string;
  region: SpawnRegion;
  clipped: boolean;
  tiles: SpawnRegion[];
  done: number;
  /** Each step's milliseconds, for the panel: how many, their sum, the longest. */
  steps: { n: number; ms: number; worst: number; started: number };
  marks: Map<string, SpawnMark>;
  land: LandShare;
  playerLevel: number | null;
  element: HTMLElement | null;
  /** The view the element was placed for. */
  elementView: string;
  drawnAt: number;
}

const SAMPLE_RESOLUTION = 400; // internal sample grid, kept modest since this is a debug tool
const DISPLAY_SIZE_CSS = "min(85vw, 80vh)"; // large, centered, capped to fit the viewport
const OCEAN_COLOR = new Color3(0.09, 0.32, 0.45);
const LAKE_COLOR = new Color3(0.45, 0.68, 0.88); // lighter blue: inland water below sea level, distinct from open ocean
const MARKER_COLOR = "rgb(255, 60, 60)";
const MARKER_RADIUS_PX = 4;
const HEADING_LENGTH_PX = 14;
const WORLD_VIEW_MARGIN = 1.5; // margin beyond the land's true (non-safety-inflated) radius
const ZONE_VIEW_MARGIN = 1.25; // margin beyond the zone's own footprint, so its borders stay visible
const CELL_REACH = 500; // how far past its site a cell can reach (CELL_SPACING), for picking the sites near a view
const ZONE_MIN_HALF_SIZE = 600; // a one-cell zone would otherwise zoom in past anything useful

// Zone view dims everything outside the zone the player is standing in. Without it the view is
// just "World, but closer" - the whole point is to see where THIS zone begins and ends, and a
// zone boundary is a blend rather than a line, so there is no outline to draw. Dimming the
// surroundings instead shows the real, jittered shape the blend produces.
const ZONE_OUTSIDE_DIM = 0.4;

// Settlement markers. Positioned as DOM elements over the canvas rather than drawn into it: the
// canvas is a SAMPLE_RESOLUTION-square image stretched to ~85vw, so anything drawn into it is
// magnified two or three times, and 9px text came out unreadably blurry. Text and a dot cost
// nothing to position in CSS and render at the screen's own resolution.
const SETTLEMENT_DOT_PX = 7;
const FEATURE_SQUARE_PX = 6;
// Links to other dimensions (see DIMENSIONS.md): a ringed diamond, clickable to travel by it.
const LINK_MARKER_PX = 12;
// Names are only legible where the map is zoomed in far enough for the dots to be spread out; in
// World view of a full-size world every label would overlap.
const SETTLEMENT_LABEL_MIN_HALF_SIZE = 12000;

// Roads are drawn as SVG in the same layer, under the settlement markers. Vector rather than
// canvas for the same reason the labels are DOM: the canvas is a small image stretched to fill the
// screen, and a one-pixel line drawn into it comes out two or three pixels wide and soft.
const ROAD_CASING_COLOR = "rgba(0, 0, 0, 0.55)";
/** Each class of road (roadConfig's ROAD_CLASSES) drawn as heavy as it is grand: its colour, its
 *  width and its casing's, in screen pixels. Drawn least first, so a highway lies over the tracks
 *  that join it. */
const ROAD_STYLES: [RoadClassId, string, number, number][] = [
  ["abandoned", "rgb(150, 160, 120)", 0.7, 1.6],
  ["track", "rgb(205, 190, 160)", 0.9, 2],
  ["road", "rgb(228, 196, 140)", 1.4, 3],
  ["highway", "rgb(245, 214, 120)", 2.4, 4.4],
];

// Emboss/relief shading: each land pixel is compared against its upper-left neighbor (one pixel
// away, so the offset self-scales with zoom - a big offset in World view, a fine one in Zone
// view), and darkened/lightened by the height difference, like a classic emboss filter or a
// cartographic shaded-relief layer laid over land-cover color. Water stays flat so land relief
// reads clearly against it.
const EMBOSS_STRENGTH = 0.05; // world-height-units -> shade magnitude
const EMBOSS_INTENSITY = 0.6; // shade -> brightness multiplier range (0.4x .. 1.6x at full shade)

// Material detail (rock/snow/valley variety, same as materialLibrary.resolveMaterialIndex uses in
// 3D), computed from the same one-pixel neighbours as emboss.
const SLOPE_SAMPLE_STEP_PX = 1; // matches emboss's own "one pixel, self-scales with zoom" approach
const CURVATURE_RADIUS_WORLD = 10; // matches materialContext.ts's RELIEF_CURVATURE_RADIUS_STEPS*step

interface Viewport {
  centerX: number;
  centerZ: number;
  halfSize: number;
}

type ViewMode = "world" | "zone";

export interface DebugMap {
  toggle: () => void;
  updateMarker: (worldX: number, worldZ: number, headingRadians: number) => void;
  /** Marks spawn points (CREATURES.md): a dot each, coloured, with a tooltip; null clears them. */
  setSpawnPoints: (points: { x: number; z: number; color: string; title: string }[] | null) => void;
  /** The creature layer's source (spawnLayer.ts): the spawn points in a region, and the player's
   *  level to tint their levels by. Null hides the layer's toggle (no local server to ask). */
  setSpawnSource: (source: SpawnSource | null) => void;
  /** Quests on the map (QUESTS.md, *Map markers*): "!" and "?" over NPCs, and soft circles where
   *  tracked objectives are. */
  setQuestMarks: (marks: { x: number; z: number; radius: number; mark: string; colour: string; title: string }[]) => void;
  /** Takes it off the page, for the next dimension's (see DIMENSIONS.md). */
  dispose: () => void;
}

/**
 * A large, full-screen-ish top-down debug map. Two views: "World" (the whole land, revealing
 * individual area shapes) and "Zone" (zoomed to the area the player is standing in, with everything outside it
 * dimmed). Each view's base image is rendered once (lazily, on first need) and cached, since a
 * full sample pass is relatively expensive; a small live marker with a heading indicator is
 * cheaply redrawn on top every frame while visible. Click anywhere on the map to teleport there.
 */
export function createDebugMap(
  sampleTerrain: TerrainSampler,
  worldExtent: number,
  materialLibrary: MaterialLibrary,
  areaBounds: Map<number, AreaBounds>,
  areaNames: Map<number, string>,
  settlements: SettlementSite[],
  features: FeatureSite[],
  /** The land cells' sites (a cell is everything nearest its site): the Zone view draws them. */
  cellSites: readonly { x: number; z: number }[],
  /** What each of those cells rolled and why it did or did not place it (features/placementWhy.ts). */
  cellPlacements: readonly CellPlacement[],
  roads: RoadNetwork,
  /** Where this dimension's links stand - drawn always, and clicking one travels by it. */
  links: readonly DimensionLink[],
  /** Where new characters start (NPCS.md, *The starting site*) - drawn always; clicking one goes there. */
  starts: readonly { id: string; name: string; x: number; z: number }[],
  onTeleport: (worldX: number, worldZ: number) => void,
  onTravel: (dimension: string) => void,
): DebugMap {
  const overlay = document.createElement("div");
  overlay.style.cssText = `
    position: fixed; inset: 0; z-index: 1000; display: none;
    background: rgba(0,0,0,0.85);
    align-items: center; justify-content: center; flex-direction: column; gap: 8px;
    font-family: sans-serif; color: #eee;
  `;

  const label = document.createElement("div");
  const BASE_LABEL = "Map (M or Esc to close, click to teleport)";
  label.textContent = BASE_LABEL;
  label.style.cssText = "font-size: 14px;";
  overlay.appendChild(label);

  const tabs = document.createElement("div");
  tabs.style.cssText = "display: flex; gap: 6px;";
  overlay.appendChild(tabs);

  function createTabButton(text: string): HTMLButtonElement {
    const button = document.createElement("button");
    button.textContent = text;
    button.style.cssText = `
      font-family: sans-serif; font-size: 12px; padding: 4px 12px; border-radius: 3px;
      border: 1px solid rgba(255,255,255,0.4); background: rgba(255,255,255,0.1); color: #eee;
      cursor: pointer;
    `;
    tabs.appendChild(button);
    return button;
  }

  const worldTabButton = createTabButton("World");
  const zoneTabButton = createTabButton("Zone");

  // In its own row: this is an overlay on whichever view is showing, not a fourth view.
  const overlays = document.createElement("div");
  overlays.style.cssText = "display: flex; gap: 6px;";
  overlay.appendChild(overlays);
  function createOverlayToggle(text: string): HTMLButtonElement {
    const button = document.createElement("button");
    button.textContent = text;
    button.style.cssText = `
      font-family: sans-serif; font-size: 12px; padding: 4px 12px; border-radius: 3px;
      border: 1px solid rgba(255,255,255,0.4); background: rgba(255,255,255,0.1); color: #eee;
      cursor: pointer;
    `;
    overlays.appendChild(button);
    return button;
  }

  const settlementToggle = createOverlayToggle(`Settlements (${settlements.length})`);
  const roadToggle = createOverlayToggle(`Roads (${roads.links.length})`);
  const creatureToggle = createOverlayToggle("Creatures");
  creatureToggle.style.display = "none";

  const displayCanvas = document.createElement("canvas");
  displayCanvas.width = SAMPLE_RESOLUTION;
  displayCanvas.height = SAMPLE_RESOLUTION;
  displayCanvas.style.cssText = `
    display: block; width: 100%; height: 100%;
    border: 2px solid rgba(255,255,255,0.6); border-radius: 4px; cursor: crosshair;
    box-sizing: border-box;
  `;
  // The canvas and the settlement markers share one positioning context, so a marker can be placed
  // as a percentage of the map and follow it at whatever size DISPLAY_SIZE_CSS resolves to.
  const mapFrame = document.createElement("div");
  mapFrame.style.cssText = `position: relative; width: ${DISPLAY_SIZE_CSS}; height: ${DISPLAY_SIZE_CSS};`;
  mapFrame.appendChild(displayCanvas);

  const markerLayer = document.createElement("div");
  // Inset by the canvas border, so a marker sits over the map image rather than over the frame.
  // Transparent to the mouse, so click-to-teleport still reaches the canvas underneath.
  markerLayer.style.cssText = "position: absolute; inset: 2px; pointer-events: none; overflow: hidden;";
  mapFrame.appendChild(markerLayer);

  overlay.appendChild(mapFrame);
  // Under the map while the creature layer is on: its legend and how dense the creatures stand.
  const creaturePanel = document.createElement("div");
  creaturePanel.style.cssText = `display: none; width: ${DISPLAY_SIZE_CSS}; font-size: 12px; line-height: 1.4; color: #ddd;`;
  overlay.appendChild(creaturePanel);
  document.body.appendChild(overlay);

  const displayCtx = displayCanvas.getContext("2d");
  if (!displayCtx) {
    throw new Error("2D canvas context unavailable");
  }

  const baseCanvasCache = new Map<string, HTMLCanvasElement>();
  const viewportCache = new Map<string, Viewport>();

  let visible = false;
  let viewMode: ViewMode = "world";
  // Which zone the Zone view is framed on. Held rather than recomputed per redraw so that walking
  // across a border does not re-frame and re-render the map underneath the player mid-look; it is
  // refreshed when the view is opened or switched to.
  let zoneAreaId = -1;
  let showSettlements = true;
  let showRoads = true;
  let spawnPoints: { x: number; z: number; color: string; title: string }[] = [];
  let questMarks: { x: number; z: number; radius: number; mark: string; colour: string; title: string }[] = [];
  let spawnSource: SpawnSource | null = null;
  let showCreatures = false;
  // The layer worked out for one region, kept until the region changes or the map is opened again
  // (when the dead may have come back).
  let creatures: CreatureLayer | null = null;
  // A frame is asked for while tiles are left; one at a time.
  let pumping = false;
  let markerX = 0;
  let markerZ = 0;
  let heading = 0;

  // The land's true radius is the world's half-extent without the growth's safety margin.
  const worldViewport: Viewport = { centerX: 0, centerZ: 0, halfSize: (worldExtent / 2 / GROWTH_RADIUS_SAFETY_FACTOR) * WORLD_VIEW_MARGIN };

  /** One extra terrain sample, only when the Zone view is opened or switched to. */
  function areaIdAtMarker(): number {
    return sampleTerrain(markerX, markerZ).primaryAreaId;
  }


  function zoneViewport(areaId: number): Viewport | null {
    const bounds = areaBounds.get(areaId);
    if (!bounds) return null;
    const halfSize = Math.max(
      ZONE_MIN_HALF_SIZE,
      (Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) / 2) * ZONE_VIEW_MARGIN,
    );
    return { centerX: (bounds.minX + bounds.maxX) / 2, centerZ: (bounds.minZ + bounds.maxZ) / 2, halfSize };
  }

  function activeViewport(): Viewport {
    if (viewMode === "zone") {
      const key = `zone:${zoneAreaId}`;
      const cached = viewportCache.get(key);
      if (cached) return cached;
      const viewport = zoneViewport(zoneAreaId);
      // No zone here (standing at sea) - fall through to the world framing rather than showing
      // nothing.
      if (!viewport) return worldViewport;
      viewportCache.set(key, viewport);
      return viewport;
    }
    return worldViewport;
  }


  function activeViewKey(): string {
    return viewMode === "zone" && areaBounds.has(zoneAreaId) ? `zone:${zoneAreaId}` : "world";
  }

  /** Clamped grid lookup - reuses the one sampleTerrain pass below for every neighbor query
   *  (emboss, slope, curvature) instead of paying for fresh sampleTerrain calls per neighbor. */
  function gridHeightAt(samples: TerrainSample[], px: number, py: number): number {
    const cx = Math.min(SAMPLE_RESOLUTION - 1, Math.max(0, px));
    const cy = Math.min(SAMPLE_RESOLUTION - 1, Math.max(0, py));
    return samples[cy * SAMPLE_RESOLUTION + cx].height;
  }

  function renderBaseMap(viewport: Viewport, detailEnabled: boolean, focusAreaId: number): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = SAMPLE_RESOLUTION;
    canvas.height = SAMPLE_RESOLUTION;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas context unavailable");

    const imageData = ctx.createImageData(SAMPLE_RESOLUTION, SAMPLE_RESOLUTION);
    const worldStepPerPixel = (viewport.halfSize * 2) / SAMPLE_RESOLUTION;
    const curvatureRadiusPx = Math.max(1, Math.round(CURVATURE_RADIUS_WORLD / worldStepPerPixel));

    // Pass 1: sample every pixel's terrain once into a flat grid - everything below (emboss,
    // slope, slope-facing, curvature) derives from THIS grid via neighbor lookups, not fresh
    // sampleTerrain calls, so the total sample count stays exactly what it was before any of this
    // detail existed (SAMPLE_RESOLUTION^2), regardless of how many neighbors a signal needs.
    const samples: TerrainSample[] = new Array(SAMPLE_RESOLUTION * SAMPLE_RESOLUTION);
    for (let py = 0; py < SAMPLE_RESOLUTION; py++) {
      for (let px = 0; px < SAMPLE_RESOLUTION; px++) {
        const worldX = viewport.centerX + (px / SAMPLE_RESOLUTION) * viewport.halfSize * 2 - viewport.halfSize;
        const worldZ = viewport.centerZ + viewport.halfSize - (py / SAMPLE_RESOLUTION) * viewport.halfSize * 2;
        samples[py * SAMPLE_RESOLUTION + px] = sampleTerrain(worldX, worldZ);
      }
    }

    // Pass 2: color each pixel from the grid.
    for (let py = 0; py < SAMPLE_RESOLUTION; py++) {
      for (let px = 0; px < SAMPLE_RESOLUTION; px++) {
        const sample = samples[py * SAMPLE_RESOLUTION + px];
        let color: Color3;

        if (!sample.isLand) {
          color = OCEAN_COLOR;
        } else if (sample.height < Math.max(SEA_LEVEL, sample.waterSurface)) {
          color = LAKE_COLOR;
        } else if (detailEnabled) {
          const worldX = viewport.centerX + (px / SAMPLE_RESOLUTION) * viewport.halfSize * 2 - viewport.halfSize;
          const worldZ = viewport.centerZ + viewport.halfSize - (py / SAMPLE_RESOLUTION) * viewport.halfSize * 2;

          // Analytic heightmap normal from a one-pixel-step gradient (mirrors the mesh's own
          // per-vertex ComputeNormals closely enough for a preview at this resolution).
          const west = gridHeightAt(samples, px - SLOPE_SAMPLE_STEP_PX, py);
          const east = gridHeightAt(samples, px + SLOPE_SAMPLE_STEP_PX, py);
          const north = gridHeightAt(samples, px, py - SLOPE_SAMPLE_STEP_PX);
          const south = gridHeightAt(samples, px, py + SLOPE_SAMPLE_STEP_PX);
          const dHdx = (east - west) / (2 * worldStepPerPixel * SLOPE_SAMPLE_STEP_PX);
          // A row up is a step north (+z), so the rise towards +z is north minus south.
          const dHdz = (north - south) / (2 * worldStepPerPixel * SLOPE_SAMPLE_STEP_PX);
          const invLen = 1 / Math.sqrt(dHdx * dHdx + dHdz * dHdz + 1);

          const farNorth = gridHeightAt(samples, px, py - curvatureRadiusPx);
          const farSouth = gridHeightAt(samples, px, py + curvatureRadiusPx);
          const farEast = gridHeightAt(samples, px + curvatureRadiusPx, py);
          const farWest = gridHeightAt(samples, px - curvatureRadiusPx, py);
          const reliefCurvature = (farNorth + farSouth + farEast + farWest) / 4 - sample.height;

          const context: Record<string, number> = {
            height: sample.height,
            aboveWater: sample.height - sample.waterLine,
            slope: invLen,
            slopeFacing: dHdz * invLen,
            landmass: sample.landmass,
            lakeFactor: sample.lakeFactor,
            riverGap: sample.riverGap,
            roadGap: sample.roadGap,
            roadMiddle: sample.roadMiddle,
            roadAbandoned: sample.roadAbandoned,
            featureKind: sample.featureKind,
            featureGap: sample.featureGap,
            featureDepth: sample.featureDepth,
            reliefCurvature,
          };
          const materialIndex = materialLibrary.resolveMaterialIndex(worldX, worldZ, context, sample.primaryBiome);
          color = materialLibrary.getMaterialColor(materialIndex);
        } else {
          color = materialLibrary.getBiomeBaseColor(sample.primaryBiome);
        }

        let factor = 1;
        // Outside the focused zone - dimmed so the zone's own shape reads. Applied before emboss
        // so relief still shows through in the surroundings rather than flattening them.
        if (focusAreaId !== -1 && sample.primaryAreaId !== focusAreaId) factor *= ZONE_OUTSIDE_DIM;
        if (detailEnabled) {
          const neighborHeight = gridHeightAt(samples, px - 1, py - 1);
          const diff = sample.height - neighborHeight;
          const shade = Math.max(-1, Math.min(1, diff * EMBOSS_STRENGTH));
          factor *= 1 + shade * EMBOSS_INTENSITY;
        }

        const i = (py * SAMPLE_RESOLUTION + px) * 4;
        imageData.data[i] = Math.max(0, Math.min(255, Math.round(color.r * 255 * factor)));
        imageData.data[i + 1] = Math.max(0, Math.min(255, Math.round(color.g * 255 * factor)));
        imageData.data[i + 2] = Math.max(0, Math.min(255, Math.round(color.b * 255 * factor)));
        imageData.data[i + 3] = 255;
      }
    }

    if (focusAreaId !== -1) drawCellBorders(imageData, viewport);
    ctx.putImageData(imageData, 0, 0);
    return canvas;
  }

  /** The cell sites near a view (a margin of one cell spacing, since a cell reaches past its site). */
  function sitesNear(viewport: Viewport): { x: number; z: number; index: number }[] {
    const reach = viewport.halfSize + CELL_REACH;
    const near: { x: number; z: number; index: number }[] = [];
    cellSites.forEach((site, index) => {
      if (Math.abs(site.x - viewport.centerX) <= reach && Math.abs(site.z - viewport.centerZ) <= reach) near.push({ x: site.x, z: site.z, index });
    });
    return near;
  }

  /** Each pixel's nearest cell site, then a light line where a neighbour's differs: the cells as the
   *  world has them (everything nearest its site). Drawn into the image, so it is cached with it. */
  function drawCellBorders(imageData: ImageData, viewport: Viewport): void {
    const near = sitesNear(viewport);
    if (near.length === 0) return;
    const owner = new Int32Array(SAMPLE_RESOLUTION * SAMPLE_RESOLUTION);
    for (let py = 0; py < SAMPLE_RESOLUTION; py++) {
      const worldZ = viewport.centerZ + viewport.halfSize - (py / SAMPLE_RESOLUTION) * viewport.halfSize * 2;
      for (let px = 0; px < SAMPLE_RESOLUTION; px++) {
        const worldX = viewport.centerX + (px / SAMPLE_RESOLUTION) * viewport.halfSize * 2 - viewport.halfSize;
        let best = -1;
        let bestDistance = Infinity;
        for (const site of near) {
          const d = (site.x - worldX) * (site.x - worldX) + (site.z - worldZ) * (site.z - worldZ);
          if (d < bestDistance) {
            bestDistance = d;
            best = site.index;
          }
        }
        owner[py * SAMPLE_RESOLUTION + px] = best;
      }
    }
    for (let py = 0; py < SAMPLE_RESOLUTION - 1; py++) {
      for (let px = 0; px < SAMPLE_RESOLUTION - 1; px++) {
        const here = owner[py * SAMPLE_RESOLUTION + px];
        if (here === owner[py * SAMPLE_RESOLUTION + px + 1] && here === owner[(py + 1) * SAMPLE_RESOLUTION + px]) continue;
        const i = (py * SAMPLE_RESOLUTION + px) * 4;
        for (let c = 0; c < 3; c++) imageData.data[i + c] = Math.round(imageData.data[i + c] * 0.35 + 255 * 0.65);
      }
    }
  }

  /** What each cell holds: the features whose nearest site is it, by the site's index. Built once. */
  let featuresByCell: Map<number, string[]> | null = null;
  function cellContents(): Map<number, string[]> {
    if (featuresByCell) return featuresByCell;
    featuresByCell = new Map();
    for (const feature of features) {
      // Shown where it stands: the cell it is in (the nearest site), which need not be the cell it was placed
      // for - a hamlet walks to the coast, a mine into its slope.
      let best = -1;
      let bestDistance = Infinity;
      cellSites.forEach((site, index) => {
        const d = (site.x - feature.x) * (site.x - feature.x) + (site.z - feature.z) * (site.z - feature.z);
        if (d < bestDistance) {
          bestDistance = d;
          best = index;
        }
      });
      if (best < 0) continue;
      const list = featuresByCell.get(best) ?? [];
      list.push(feature.name && feature.name !== feature.kind.name ? `${feature.kind.name}: ${feature.name}` : feature.kind.name);
      featuresByCell.set(best, list);
    }
    return featuresByCell;
  }

  function getBaseCanvas(): HTMLCanvasElement {
    const key = activeViewKey();
    const cached = baseCanvasCache.get(key);
    if (cached) return cached;
    const canvas = renderBaseMap(activeViewport(), true, viewMode === "zone" ? zoneAreaId : -1);
    baseCanvasCache.set(key, canvas);
    return canvas;
  }

  function worldToPixel(worldX: number, worldZ: number): { x: number; y: number } {
    const viewport = activeViewport();
    return {
      x: ((worldX - viewport.centerX + viewport.halfSize) / (viewport.halfSize * 2)) * SAMPLE_RESOLUTION,
      y: ((viewport.centerZ + viewport.halfSize - worldZ) / (viewport.halfSize * 2)) * SAMPLE_RESOLUTION,
    };
  }

  function pixelToWorld(fracX: number, fracZ: number): { x: number; z: number } {
    const viewport = activeViewport();
    return {
      x: viewport.centerX + fracX * viewport.halfSize * 2 - viewport.halfSize,
      z: viewport.centerZ + viewport.halfSize - fracZ * viewport.halfSize * 2,
    };
  }

  function updateTabStyles(): void {
    const highlight = (button: HTMLButtonElement, active: boolean): void => {
      button.style.background = active ? "rgba(255,255,255,0.35)" : "rgba(255,255,255,0.1)";
    };
    highlight(worldTabButton, viewMode === "world");
    highlight(zoneTabButton, viewMode === "zone");
    settlementToggle.style.background = showSettlements ? "rgba(255,255,255,0.35)" : "rgba(255,255,255,0.1)";
    roadToggle.style.background = showRoads ? "rgba(255,255,255,0.35)" : "rgba(255,255,255,0.1)";
    creatureToggle.style.background = showCreatures ? "rgba(255,255,255,0.35)" : "rgba(255,255,255,0.1)";
  }

  /** The creature layer for the view showing, started for its region the first time; its tiles are
   *  made a few each frame (`pumpCreatures`). */
  function creatureLayer(): CreatureLayer | null {
    if (!showCreatures || !spawnSource) return null;
    const v = activeViewport();
    const step = (n: number) => Math.round(n / SPAWN_REGION_STEP) * SPAWN_REGION_STEP;
    const { region, clipped } = spawnRegion({ x: v.centerX, z: v.centerZ, half: v.halfSize }, { x: step(markerX), z: step(markerZ) });
    const key = `${region.x.toFixed(0)},${region.z.toFixed(0)},${region.half.toFixed(0)}`;
    if (creatures?.key === key) return creatures;
    creatures = {
      key, region, clipped, tiles: regionTiles(region, { x: markerX, z: markerZ }), done: 0,
      steps: { n: 0, ms: 0, worst: 0, started: performance.now() },
      marks: new Map(), land: new Map(), playerLevel: null, element: null, elementView: "", drawnAt: -1,
    };
    // On the next frame, not here: this runs inside drawOverlays, which the pump calls again.
    schedulePump(creatures);
    return creatures;
  }

  /** Makes the layer's next tiles, until the frame's budget is spent, then draws what it has (at
   *  most every SPAWN_REDRAW_MS while tiles are still coming) and asks for another frame if any are left. */
  function pumpCreatures(): void {
    const layer = creatures;
    if (!layer || !spawnSource || !visible || !showCreatures) return;
    const start = performance.now();
    const landAt = (x: number, z: number) => {
      const s = sampleTerrain(x, z);
      return { land: s.isLand && s.height > SEA_LEVEL && s.lakeFactor <= 0.05, zone: s.primaryAreaId };
    };
    while (layer.done < layer.tiles.length && performance.now() - start < SPAWN_FRAME_BUDGET_MS) {
      const s0 = performance.now();
      const tile = layer.tiles[layer.done++];
      const { marks, playerLevel } = spawnSource.points(tile);
      for (const m of marks) layer.marks.set(m.key, m);
      addLand(layer.land, landOf(tile, landAt));
      layer.playerLevel = playerLevel;
      const ms = performance.now() - s0;
      layer.steps.n++;
      layer.steps.ms += ms;
      layer.steps.worst = Math.max(layer.steps.worst, ms);
    }
    const finished = layer.done >= layer.tiles.length;
    if (finished || performance.now() - layer.drawnAt > SPAWN_REDRAW_MS) {
      layer.element = null;
      layer.drawnAt = performance.now();
      drawCreaturePanel(layer);
      drawOverlays();
    }
    if (!finished) schedulePump(layer);
  }

  function schedulePump(layer: CreatureLayer): void {
    if (pumping) return;
    pumping = true;
    requestAnimationFrame(() => {
      pumping = false;
      if (creatures === layer) pumpCreatures();
    });
  }

  function drawCreaturePanel(layer: CreatureLayer): void {
    const s = summarise([...layer.marks.values()], layer.land);
    const { clipped, region } = layer;
    const f = (n: number) => (n >= 10 ? n.toFixed(0) : n.toFixed(1));
    const where = clipped ? `the ${(region.half * 2) / 1000} km square round you (outlined; zoom to a zone for its own)` : "the view";
    const st = layer.steps;
    const timing = `${st.n} steps, ${f(st.ms / Math.max(1, st.n))} ms mean, ${f(st.worst)} ms worst, ${f((performance.now() - st.started) / 1000)} s`;
    const progress = layer.done < layer.tiles.length
      ? ` <span style="color:#f0c979">(working them out: ${Math.round((100 * layer.done) / layer.tiles.length)}%, nearest you first; ${timing})</span>`
      : ` <span style="color:#888">(made in ${timing})</span>`;
    const swatches = s.species
      .map((x) => `<span style="white-space:nowrap;margin-right:10px"><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${x.colour};border:1px solid #000;vertical-align:-1px"></span> ${x.species} ${x.creatures}</span>`)
      .join("");
    const zones = s.zones
      .map((z) => `${areaNames.get(z.zone) ?? `zone ${z.zone}`}: ${f(z.creaturesPerKm2)}/km² (${z.creatures} in ${f(z.landKm2)} km²)`)
      .join(" · ");
    creaturePanel.innerHTML =
      `<b>Creatures</b> in ${where}${progress}: ${s.points} spawn points, ${s.creatures} creatures on ${f(s.landKm2)} km² of land - ` +
      `<b>${f(s.pointsPerKm2)} points, ${f(s.creaturesPerKm2)} creatures per km²</b>. ` +
      `Dot = a point (square = a camp, larger = a group; faded = all dead), its level beside it when zoomed in, tinted against yours.<br>` +
      `${swatches}<br><span style="color:#aaa">By zone, thinnest first: ${zones || "none"}</span>`;
  }

  /** The layer's marks as one element, built when its points change and put back as it is on every
   *  other redraw (the map redraws every frame while open; rebuilding a thousand marks each time costs). */
  function creatureElement(layer: CreatureLayer): HTMLElement {
    // Its marks sit where the view puts them: a view of another size (a zone and the world, both
    // round the player) needs them placed again.
    const view = activeViewKey();
    if (layer.element && layer.elementView === view) return layer.element;
    layer.elementView = view;
    const holder = document.createElement("div");
    holder.style.cssText = "position: absolute; inset: 0;";
    const pct = (px: number) => `${(px / SAMPLE_RESOLUTION) * 100}%`;
    if (layer.clipped) {
      const a = worldToPixel(layer.region.x - layer.region.half, layer.region.z + layer.region.half);
      const b = worldToPixel(layer.region.x + layer.region.half, layer.region.z - layer.region.half);
      const box = document.createElement("div");
      box.style.cssText = `position: absolute; left: ${pct(a.x)}; top: ${pct(a.y)}; width: ${pct(b.x - a.x)}; height: ${pct(b.y - a.y)};
        border: 1px dashed rgba(255,255,255,0.6); box-sizing: border-box;`;
      holder.appendChild(box);
    }
    const labelled = activeViewport().halfSize <= SPAWN_LABEL_MAX_HALF_SIZE;
    for (const m of layer.marks.values()) {
      const { x, y } = worldToPixel(m.x, m.z);
      if (x < 0 || y < 0 || x > SAMPLE_RESOLUTION || y > SAMPLE_RESOLUTION) continue;
      const size = m.camp ? 9 : m.count > 1 ? 8 : 6;
      const dot = document.createElement("div");
      dot.title = m.title;
      dot.style.cssText = `
        position: absolute; left: ${pct(x)}; top: ${pct(y)};
        width: ${size}px; height: ${size}px; margin: ${-size / 2}px 0 0 ${-size / 2}px; border-radius: ${m.camp ? "1px" : "50%"};
        background: ${speciesColour(m.species)}; border: 1px solid ${m.camp ? "rgb(255,255,255)" : "rgba(0,0,0,0.85)"}; box-sizing: border-box;
        opacity: ${m.dead ? 0.35 : 1}; pointer-events: auto;
      `;
      holder.appendChild(dot);
      if (!labelled) continue;
      const text = document.createElement("div");
      text.textContent = levelLabel(m) + (m.count > 1 ? `×${m.count}` : "");
      text.style.cssText = `
        position: absolute; left: ${pct(x)}; top: ${pct(y)}; transform: translate(${size / 2 + 2}px, -50%);
        font: 600 10px/1 sans-serif; white-space: nowrap; color: ${levelColour(m.levels[1], layer.playerLevel)};
        text-shadow: 0 0 2px #000, 0 0 2px #000, 1px 1px 1px #000; opacity: ${m.dead ? 0.5 : 1};
      `;
      holder.appendChild(text);
    }
    layer.element = holder;
    return holder;
  }

  function drawCreatures(): void {
    // Overlays are drawn while hidden too (a quest mark changing); the points wait for the map.
    const layer = visible ? creatureLayer() : null;
    creaturePanel.style.display = layer ? "block" : "none";
    if (layer) markerLayer.appendChild(creatureElement(layer));
  }

  /** Every road in frame as one SVG path, cased in dark so a pale line stays legible over sand and
   *  over snow alike. One path for the lot: 266 links is a few thousand points, and a path element
   *  each would be that many more nodes for the browser to lay out on every redraw. */
  const drawRoads = (): SVGSVGElement | null => {
    if (!showRoads) return null;
    const viewport = activeViewport();
    const paths = new Map<RoadClassId, string>(ROAD_STYLES.map(([id]) => [id, ""]));

    for (const link of roads.stretches) {
      // Cheap reject on the link's own extent, so a zoomed-in view does not walk the whole world's
      // points to draw the handful that are visible.
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const point of link.points) {
        if (point.x < minX) minX = point.x;
        if (point.x > maxX) maxX = point.x;
        if (point.z < minZ) minZ = point.z;
        if (point.z > maxZ) maxZ = point.z;
      }
      if (
        maxX < viewport.centerX - viewport.halfSize ||
        minX > viewport.centerX + viewport.halfSize ||
        maxZ < viewport.centerZ - viewport.halfSize ||
        minZ > viewport.centerZ + viewport.halfSize
      ) {
        continue;
      }

      let d = paths.get(link.roadClass) ?? "";
      link.points.forEach((point, index) => {
        const { x, y } = worldToPixel(point.x, point.z);
        d += `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
      });
      paths.set(link.roadClass, d);
    }
    if ([...paths.values()].every((d) => d === "")) return null;

    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", `0 0 ${SAMPLE_RESOLUTION} ${SAMPLE_RESOLUTION}`);
    svg.setAttribute("preserveAspectRatio", "none");
    svg.style.cssText = "position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible;";

    // Every casing under every fill, so a junction reads as one road rather than two cased lines.
    const strokes: [string, string, number][] = [
      ...ROAD_STYLES.map(([id, , , casing]): [string, string, number] => [paths.get(id)!, ROAD_CASING_COLOR, casing]),
      ...ROAD_STYLES.map(([id, color, width]): [string, string, number] => [paths.get(id)!, color, width]),
    ];
    for (const [d, color, width] of strokes) {
      if (d === "") continue;
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", d);
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", color);
      path.setAttribute("stroke-width", String(width));
      path.setAttribute("stroke-linecap", "round");
      path.setAttribute("stroke-linejoin", "round");
      // Widths stay in screen pixels however far the viewBox is stretched, which is also what
      // keeps a road the same weight in every view.
      path.setAttribute("vector-effect", "non-scaling-stroke");
      svg.appendChild(path);
    }
    return svg;
  };

  /** The whole overlay layer: roads underneath, then a dot for every settlement in frame, with
   *  names once the view is close enough to read them. Rebuilt wholesale on each redraw - a few
   *  hundred elements is nothing, and diffing against the previous view would be more code than it
   *  saves. */
  const drawOverlays = (): void => {
    markerLayer.replaceChildren();
    const roadLayer = drawRoads();
    if (roadLayer) markerLayer.appendChild(roadLayer);
    if (viewMode === "zone" && cellSites.length > 0) {
      const contents = cellContents();
      for (const site of sitesNear(activeViewport())) {
        const { x, y } = worldToPixel(site.x, site.z);
        if (x < 0 || y < 0 || x > SAMPLE_RESOLUTION || y > SAMPLE_RESOLUTION) continue;
        const found = contents.get(site.index);
        const why = cellPlacements[site.index];
        const rolled = why ? why.rolled : "?";
        // A cave mouth is not a feature of the list: the cell that rolled one and sited it holds it. (Only a
        // cave: any other kind's roll is not what the cell holds - its zone drew that.)
        const held = found ?? (why?.placed && rolled === "caveMouth" ? [rolled] : undefined);
        const reason = why && !held && rolled !== "none" ? mainReason(why) : null;
        const shortReason = reason ? `${rolled}: ${describeCheck(reason)}` : why?.note ? `${rolled}: ${why.note}` : "";
        // (Only a settlement or a cave is rolled for its cell; every other kind is drawn by its zone, so its roll means nothing.)
        const rollCounts = rolled === "settlement" || rolled === "caveMouth";
        const lines = [`<b>#${site.index}</b> ${held ? held.join("<br>") : "<i>empty</i>"}`];
        if (rollCounts) lines.push(`rolled: ${rolled}`);
        // (A cell whose feature stands in another cell's ground shows empty: its note is the placement's, not news.)
        if (!held && why?.note && !why.placed) lines.push(why.note);
        else if (!held && shortReason && rolled !== "none" && rollCounts) lines.push(shortReason.slice(rolled.length + 2));
        const detail = why ? why.checks.map((c) => `  ${describeCheck(c)}  (stopped ${c.failed} of ${c.reached})`).join("\n") : "";
        const tag = document.createElement("div");
        tag.title =
          `Cell #${site.index}: ${held ? held.join(", ") : "no feature"}\nrolled: ${rolled}` +
          (why && rolled !== "none" ? `\n${why.placed ? "placed" : "not placed"}, ${why.candidates} candidates tried${why.note ? `; ${why.note}` : ""}\n${detail}` : "");
        tag.innerHTML = lines.join("<br>");
        tag.style.cssText = `
          position: absolute; left: ${(x / SAMPLE_RESOLUTION) * 100}%; top: ${(y / SAMPLE_RESOLUTION) * 100}%;
          transform: translate(-50%, -50%); text-align: center; font-family: sans-serif; font-size: 11px; line-height: 1.15;
          color: rgb(255, 255, 255); text-shadow: 0 0 3px #000, 0 0 3px #000, 1px 1px 2px #000; white-space: nowrap;
          opacity: ${held ? 1 : 0.7};
        `;
        markerLayer.appendChild(tag);
      }
    }
    drawCreatures();
    for (const point of spawnPoints) {
      const { x, y } = worldToPixel(point.x, point.z);
      if (x < 0 || y < 0 || x > SAMPLE_RESOLUTION || y > SAMPLE_RESOLUTION) continue;
      const dot = document.createElement("div");
      dot.title = point.title;
      dot.style.cssText = `
        position: absolute; left: ${(x / SAMPLE_RESOLUTION) * 100}%; top: ${(y / SAMPLE_RESOLUTION) * 100}%;
        width: 7px; height: 7px; margin: -3.5px 0 0 -3.5px; border-radius: 50%;
        background: ${point.color}; border: 1px solid rgba(0,0,0,0.8); box-sizing: border-box; pointer-events: auto;
      `;
      markerLayer.appendChild(dot);
    }
    for (const q of questMarks) {
      const { x, y } = worldToPixel(q.x, q.z);
      if (x < 0 || y < 0 || x > SAMPLE_RESOLUTION || y > SAMPLE_RESOLUTION) continue;
      const mark = document.createElement("div");
      mark.title = q.title;
      if (q.radius > 0) {
        // An objective's area: a soft circle, at least a few pixels across.
        const edge = worldToPixel(q.x + q.radius, q.z).x - x;
        const size = Math.max(10, (edge / SAMPLE_RESOLUTION) * 100 * 2);
        mark.style.cssText = `position: absolute; left: ${(x / SAMPLE_RESOLUTION) * 100}%; top: ${(y / SAMPLE_RESOLUTION) * 100}%;
          width: ${size}${edge > 5 ? "%" : "px"}; aspect-ratio: 1; transform: translate(-50%, -50%); border-radius: 50%;
          background: rgba(242, 214, 75, 0.18); border: 1px solid rgba(242, 214, 75, 0.7); pointer-events: auto;`;
      } else {
        mark.textContent = q.mark;
        mark.style.cssText = `position: absolute; left: ${(x / SAMPLE_RESOLUTION) * 100}%; top: ${(y / SAMPLE_RESOLUTION) * 100}%;
          transform: translate(-50%, -60%); font: 700 18px/1 serif; color: ${q.colour}; text-shadow: 0 0 2px #000, 0 0 2px #000; pointer-events: auto;`;
      }
      markerLayer.appendChild(mark);
    }
    for (const link of links) {
      const { x, y } = worldToPixel(link.at.x, link.at.z);
      if (x < 0 || y < 0 || x > SAMPLE_RESOLUTION || y > SAMPLE_RESOLUTION) continue;
      const marker = document.createElement("div");
      marker.title = `${link.id}: to ${link.to} (click to travel)`;
      marker.style.cssText = `
        position: absolute; left: ${(x / SAMPLE_RESOLUTION) * 100}%; top: ${(y / SAMPLE_RESOLUTION) * 100}%;
        width: ${LINK_MARKER_PX}px; height: ${LINK_MARKER_PX}px; margin: ${-LINK_MARKER_PX / 2}px 0 0 ${-LINK_MARKER_PX / 2}px;
        transform: rotate(45deg); background: rgb(190, 120, 255); border: 2px solid rgb(255, 255, 255);
        box-sizing: border-box; pointer-events: auto; cursor: pointer;
      `;
      marker.addEventListener("click", (e) => {
        e.stopPropagation();
        setVisible(false);
        onTravel(link.to);
      });
      markerLayer.appendChild(marker);
    }
    for (const start of starts) {
      const { x, y } = worldToPixel(start.x, start.z);
      if (x < 0 || y < 0 || x > SAMPLE_RESOLUTION || y > SAMPLE_RESOLUTION) continue;
      const marker = document.createElement("div");
      marker.title = `Start "${start.id}": ${start.name} (click to go there)`;
      marker.textContent = "★";
      marker.style.cssText = `
        position: absolute; left: ${(x / SAMPLE_RESOLUTION) * 100}%; top: ${(y / SAMPLE_RESOLUTION) * 100}%;
        transform: translate(-50%, -55%); font-size: 18px; line-height: 1; color: rgb(255, 210, 90);
        text-shadow: 0 0 2px #000, 0 0 2px #000; pointer-events: auto; cursor: pointer;
      `;
      marker.addEventListener("click", (e) => {
        e.stopPropagation();
        setVisible(false);
        onTeleport(start.x, start.z);
      });
      markerLayer.appendChild(marker);
    }
    if (!showSettlements) return;

    const viewport = activeViewport();
    const labelled = viewport.halfSize <= SETTLEMENT_LABEL_MIN_HALF_SIZE;

    // Features as small grey squares, under the settlements' dots, named by kind when close.
    for (const feature of features) {
      // Settlements have their own dots.
      if (feature.settlement) continue;
      const { x, y } = worldToPixel(feature.x, feature.z);
      if (x < 0 || y < 0 || x > SAMPLE_RESOLUTION || y > SAMPLE_RESOLUTION) continue;
      const left = `${(x / SAMPLE_RESOLUTION) * 100}%`;
      const top = `${(y / SAMPLE_RESOLUTION) * 100}%`;
      const square = document.createElement("div");
      square.title = `${feature.name ?? feature.kind.name} (${feature.kind.name} #${feature.id})`;
      square.style.cssText = `
        position: absolute; left: ${left}; top: ${top};
        width: ${FEATURE_SQUARE_PX}px; height: ${FEATURE_SQUARE_PX}px; margin: ${-FEATURE_SQUARE_PX / 2}px 0 0 ${-FEATURE_SQUARE_PX / 2}px;
        background: rgb(200, 200, 205); border: 1px solid rgba(0,0,0,0.75); box-sizing: border-box;
      `;
      markerLayer.appendChild(square);
      // The Zone view's cell tags already name what each cell holds.
      if (!labelled || (viewMode === "zone" && cellSites.length > 0)) continue;
      const name = document.createElement("div");
      name.textContent = feature.name ?? feature.kind.name;
      name.style.cssText = `
        position: absolute; left: ${left}; top: ${top};
        transform: translate(-50%, 0); margin-top: ${FEATURE_SQUARE_PX}px;
        font-family: sans-serif; font-size: 10px; line-height: 1; white-space: nowrap;
        color: rgb(225, 225, 230);
        text-shadow: 0 0 3px #000, 0 0 3px #000, 1px 1px 2px #000;
      `;
      markerLayer.appendChild(name);
    }

    for (const site of settlements) {
      const { x, y } = worldToPixel(site.x, site.z);
      if (x < 0 || y < 0 || x > SAMPLE_RESOLUTION || y > SAMPLE_RESOLUTION) continue;
      const left = `${(x / SAMPLE_RESOLUTION) * 100}%`;
      const top = `${(y / SAMPLE_RESOLUTION) * 100}%`;

      const dot = document.createElement("div");
      dot.style.cssText = `
        position: absolute; left: ${left}; top: ${top};
        width: ${SETTLEMENT_DOT_PX}px; height: ${SETTLEMENT_DOT_PX}px; margin: ${-SETTLEMENT_DOT_PX / 2}px 0 0 ${-SETTLEMENT_DOT_PX / 2}px;
        border-radius: 50%; background: rgb(250, 230, 150); border: 1px solid rgba(0,0,0,0.75);
        box-sizing: border-box;
      `;
      markerLayer.appendChild(dot);

      if (!labelled) continue;
      const name = document.createElement("div");
      name.textContent = site.name;
      // Outlined rather than boxed: a settlement sits on land of every possible colour, and a
      // filled label plate would hide the terrain the placement is meant to be judged against.
      name.style.cssText = `
        position: absolute; left: ${left}; top: ${top};
        transform: translate(-50%, -100%); margin-top: ${-SETTLEMENT_DOT_PX}px;
        font-family: sans-serif; font-size: 11px; line-height: 1; white-space: nowrap;
        color: rgb(252, 240, 190);
        text-shadow: 0 0 3px #000, 0 0 3px #000, 1px 1px 2px #000;
      `;
      markerLayer.appendChild(name);
    }
  };

  const redraw = (): void => {
    // Named here rather than in the tab row: the Zone view is the only one framed on something with
    // a name, and it is the one where "which of the 66 is this" is the actual question.
    const zoneName = viewMode === "zone" ? areaNames.get(zoneAreaId) : undefined;
    label.textContent = zoneName ? `${BASE_LABEL}  -  ${zoneName}` : BASE_LABEL;

    displayCtx.drawImage(getBaseCanvas(), 0, 0);
    drawOverlays();

    const { x: markerPxX, y: markerPxZ } = worldToPixel(markerX, markerZ);

    const dirX = -Math.cos(heading);
    const dirZ = Math.sin(heading); // the screen's y runs against +z
    displayCtx.strokeStyle = MARKER_COLOR;
    displayCtx.lineWidth = 2;
    displayCtx.beginPath();
    displayCtx.moveTo(markerPxX, markerPxZ);
    displayCtx.lineTo(markerPxX + dirX * HEADING_LENGTH_PX, markerPxZ + dirZ * HEADING_LENGTH_PX);
    displayCtx.stroke();

    displayCtx.fillStyle = MARKER_COLOR;
    displayCtx.beginPath();
    displayCtx.arc(markerPxX, markerPxZ, MARKER_RADIUS_PX, 0, Math.PI * 2);
    displayCtx.fill();
  };

  function setVisible(next: boolean): void {
    visible = next;
    overlay.style.display = visible ? "flex" : "none";
    if (visible) {
      creatures = null;
      if (viewMode === "zone") zoneAreaId = areaIdAtMarker();
      updateTabStyles();
      redraw();
    }
  }

  function setViewMode(mode: ViewMode): void {
    viewMode = mode;
    if (mode === "zone") zoneAreaId = areaIdAtMarker();
    updateTabStyles();
    if (visible) redraw();
  }

  worldTabButton.addEventListener("click", () => setViewMode("world"));
  zoneTabButton.addEventListener("click", () => setViewMode("zone"));
  settlementToggle.addEventListener("click", () => {
    showSettlements = !showSettlements;
    updateTabStyles();
    if (visible) redraw();
  });
  roadToggle.addEventListener("click", () => {
    showRoads = !showRoads;
    updateTabStyles();
    if (visible) redraw();
  });
  creatureToggle.addEventListener("click", () => {
    showCreatures = !showCreatures;
    creatures = null;
    updateTabStyles();
    if (visible) redraw();
  });

  const toggle = (): void => setVisible(!visible);

  const updateMarker = (worldX: number, worldZ: number, headingRadians: number): void => {
    markerX = worldX;
    markerZ = worldZ;
    heading = headingRadians;
    if (visible) redraw();
  };

  const onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape" && visible) setVisible(false);
  };
  window.addEventListener("keydown", onKey);

  displayCanvas.addEventListener("click", (e) => {
    const rect = displayCanvas.getBoundingClientRect();
    const fracX = (e.clientX - rect.left) / rect.width;
    const fracZ = (e.clientY - rect.top) / rect.height;
    const { x, z } = pixelToWorld(fracX, fracZ);
    onTeleport(x, z);
    setVisible(false);
  });

  return {
    toggle,
    updateMarker,
    setQuestMarks(marks) {
      questMarks = marks;
      drawOverlays();
    },
    setSpawnPoints(points) {
      spawnPoints = points ?? [];
      drawOverlays();
    },
    setSpawnSource(source) {
      spawnSource = source;
      creatures = null;
      creatureToggle.style.display = source ? "" : "none";
      if (!source) showCreatures = false;
      updateTabStyles();
      if (visible) redraw();
    },
    dispose() {
      window.removeEventListener("keydown", onKey);
      overlay.remove();
    },
  };
}
