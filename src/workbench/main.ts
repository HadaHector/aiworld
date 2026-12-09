import { generateLayout } from "../world/dungeons/layout";
import { asDungeonGround, testGround, testSite } from "../world/dungeons/testGrounds";
import { ModelBuilder } from "../world/buildings/buildingGeometry";
import { resolveDungeons } from "../world/dungeons/dungeonDefs";
import { buildPartModel } from "../world/dungeons/kitMesh";
import { addSpotLabels, SPOT_KINDS, type SpotLabel } from "./spotLabels";
import { caveDrawn, caveOffset } from "./cavePreview";
import { Engine } from "@babylonjs/core";
import { configNameFromUrl, fetchPackSources, fetchWorldConfig } from "../world/content/loadContent";
import { DEFAULT_CONFIG, type WorldConfig } from "../world/content/worldConfig";
import { resolveContent, type PackSource } from "../world/content/resolveContent";
import { ALL_DIMENSIONS } from "../world/content/dimensions";
import { ContentError, formatIssue } from "../world/content/contentReader";
import type { WorldContent } from "../world/content/worldContent";
import type { MaterialDef, GrassSpec } from "../world/materials/materialTypes";
import type { TreeKindDef } from "../world/foliage/foliageConfig";
import type { BiomeDefinition } from "../world/biomes/biomeTypes";
import { TEXTURE_RESOLUTION, type TextureLayout } from "../world/materials/textureGen";
import { applyColorMatrix, materialMatrix, type ColorMatrix } from "../world/materials/colorAdjust";
import { bakedAtlas, bakedBark, bakedGround } from "./bakeCache";
import { pieceImage, skinImage, type AtlasParts } from "./pieceTextureView";
import { FOLIAGE_TEXTURE_SIZE } from "../world/foliage/treeTextures";
import { GRASS_TEXTURE_SIZE, bakeGrassTextures } from "../world/foliage/grassTextures";
import { WORLD_SEED } from "../world/world";
import { createStage, heightFunction, type CameraView, type GroundShape, type Stage } from "./stage";
import { createTextureView, type TextureImage } from "./textureView";
import { createTextureCacheLabel } from "../debug/textureCacheLabel";
import { sampleBiomeArea, type BiomeArea } from "./biomeArea";
import { heightView, layerView, materialsView, plantsView, type Rgb } from "./biomeViews";
import { generateBuilding } from "../world/buildings/buildingGenerator";
import { generateProp } from "../world/props/propGenerator";
import { runPropEffects } from "./propFx";
import { arrangeGroup } from "../world/props/propGroups";
import { deriveSeed, mulberry32 } from "../world/rng";
import { buildFeaturePreview } from "./featurePreview";
import { cutModel } from "./cutModel";
import type { BuildingModel } from "../world/buildings/buildingTypes";
import { buildPartSample, houseUsing } from "../world/buildings/partSample";
import { isWholeHousePart } from "../world/buildings/buildingParts";
import { bakeBuildingTextures } from "../world/buildings/buildingMesh";
import { resolveRaces, type RaceDef } from "../character/raceDef";
import { bakeGearMaterial, resolveGearMaterials, type GearMaterialDef } from "../character/gearMaterial";
import { resolveGear, resolveOutfits, type GearDef } from "../character/gearDef";
import { resolveWeapons, WEAPON_TIERS } from "../character/weaponDef";
import { resolveAnimations, type AnimationClip } from "../character/animationDef";
import { ANIMATIONS, POSES, figureFor, paintedBody, type FigureOptions } from "./figurePreview";
import { BEAST_PLAYS, beastAtlasImage, beastFacts, beastFigure, beastSummary, makeBeastFor, readBeastPlans, together, type BeastPreviewOptions } from "./beastPreview";
import type { BeastDef } from "../character/beast/beastDef";
import JSON5 from "json5";
import { createMaterialForm } from "./materialForm";
import { installShot, isSubject, setShotNames, shotMode } from "./shot";
import { DEBUG_MODES, setDebugMode } from "./debugMaterial";

// ---------------------------------------------------------------------------------------------
// Assets: every file of every pack, by "pack/folder/id".

interface Asset {
  /** "core/materials/grass" - what the URL names. */
  key: string;
  pack: string;
  /** Inside the pack: "materials/grass.json5". */
  path: string;
  /** "materials", or "" for a pack's own files (pack.json5, defaults.json5). */
  folder: string;
  id: string;
}

/** The folders with a preview, and what each asset kind can be looked at as. */
type PreviewFolder = "materials" | "trees" | "bushes" | "rocks" | "grass" | "biomes" | "buildings" | "buildingParts" | "buildingMaterials" | "props" | "propGroups" | "features" | "races" | "gearMaterials" | "gear" | "outfits" | "beasts" | "weapons" | "dungeonParts" | "dungeonStyles";
const PREVIEW_FOLDERS: PreviewFolder[] = ["materials", "trees", "bushes", "rocks", "grass", "biomes", "buildings", "buildingParts", "buildingMaterials", "props", "propGroups", "features", "races", "gearMaterials", "gear", "outfits", "beasts", "weapons", "dungeonParts", "dungeonStyles"];
/** The folders whose preview is a character: a race's body, or gear worn by one. */
const isCharacterFolder = (folder: string): boolean => folder === "races" || folder === "gear" || folder === "outfits" || folder === "weapons";
/** How many variants of a building the Variant menu steps through - a building has no fixed count,
 *  every seed is one. */
const BUILDING_VARIANTS = 8;
/** Everything else is listed after these, its JSON still checked by Preview. */
const FOLDER_ORDER = ["materials", "trees", "bushes", "rocks", "grass", "biomes", "buildings", "buildingParts", "buildingMaterials", "props", "propGroups", "features", "races", "outfits", "gear", "beasts", "weapons", "gearMaterials", "dungeonParts", "dungeonStyles", "layers", "borderHills", "settlements", "voices", "patches", ""];

/** The asset list's tabs, each a group of folders. A folder in none (a new one) goes under the last tab. */
const ASSET_TABS: { id: string; label: string; folders: string[] }[] = [
  { id: "terrain", label: "Terrain", folders: ["materials", "layers", "biomes", "borderHills", "rocks", "weathers", "dimensions"] },
  { id: "vegetation", label: "Vegetation", folders: ["trees", "bushes", "grass"] },
  { id: "features", label: "Features", folders: ["features", "camps", "settlements", "voices", "buildings", "buildingParts", "buildingMaterials", "rooms", "props", "propGroups", "dungeonParts", "dungeonStyles"] },
  { id: "characters", label: "Characters", folders: ["races", "outfits", "gear", "weapons", "gearMaterials", "beasts", "animations", "creatures", "creatureTraits", "entities", "factions", "npcRoles", "npcRelations", "barks", "commands"] },
  { id: "effects", label: "Effects & UI", folders: ["sounds", "cues", "particles", "particleTextures", "mapMarkers", "icons"] },
  { id: "rules", label: "Game rules", folders: [] },
];
const tabOf = (folder: string): string => ASSET_TABS.find((tab) => tab.folders.includes(folder))?.id ?? "rules";

interface ViewDef {
  id: string;
  label: string;
  mode: "3d" | "2d";
}

function isPreviewFolder(folder: string): folder is PreviewFolder {
  return (PREVIEW_FOLDERS as string[]).includes(folder);
}

function listAssets(sources: PackSource[]): Asset[] {
  const assets: Asset[] = [];
  for (const pack of sources) {
    for (const file of pack.files) {
      const parts = file.path.split("/");
      const folder = parts.length === 2 ? parts[0] : "";
      const id = parts[parts.length - 1].replace(/\.json5$/, "");
      assets.push({ key: `${pack.id}/${folder ? `${folder}/` : ""}${id}`, pack: pack.id, path: file.path, folder, id });
    }
  }
  const rank = (folder: string): number => {
    const index = FOLDER_ORDER.indexOf(folder);
    return index < 0 ? FOLDER_ORDER.length : index;
  };
  return assets.sort((a, b) => rank(a.folder) - rank(b.folder) || a.folder.localeCompare(b.folder) || a.id.localeCompare(b.id) || a.pack.localeCompare(b.pack));
}

// ---------------------------------------------------------------------------------------------
// Options: what the preview bar offers, all of it kept in the URL.

const TIME_PRESETS: [string, number][] = [
  ["Dawn", 6.6],
  ["Morning", 9],
  ["Noon", 12],
  ["Afternoon", 15.5],
  ["Evening", 17.3],
  ["Night", 0],
  // No sun, moon or sky: only a dungeon style's own dim light everywhere, and its torches.
  ["Underground", -1],
];

type Options = Record<string, string>;

const DEFAULT_OPTIONS: Options = {
  time: "Noon",
  // A dungeon style's size, as the workbench generates one.
  dsize: "lair",
  sky: "",
  shape: "hills",
  grass: "on",
  // A feature's wood: "on", "edge" (only round its clearing) or "off" (open ground) - for shots.
  wood: "on",
  ground: "",
  variant: "0",
  lod: "near",
  wire: "off",
  // A look for checking a model (debugMaterial.ts, SHOTS.md): backface, id, uv, ...
  mode: "lit",
  channel: "color",
  tiles: "2",
  // A biome's maps: which area's roll, how much of it and how finely, and per view what to show.
  roll: "0",
  extent: "1024",
  res: "257",
  colors: "natural",
  only: "",
  layer: "",
  plants: "all",
  water: "on",
  marks: "off",
  cut: "none",
  colliders: "off",
  pads: "off",
  // A race's body (see CHARACTERS.md): its pose, how finely it is cut, its bones and lattice.
  pose: "stand",
  detail: "1",
  bones: "off",
  lattice: "on",
  texture: "painted",
  smallclothes: "on",
  // The Atlas view: the skin or the gear pieces' own textures, and the UV layout over them.
  show: "body",
  uvs: "off",
  outfit: "",
  race: "",
  // The Weapons views: the tint the item gives a weapon's metal (or wood).
  tint: "#d6dae0",
  height: "",
  build: "",
  frame: "",
  sex: "",
  animation: "idle",
  // A beast's views (BEASTS.md): its variant, what it plays, how many seeds, its atlas.
  beastVariant: "",
  beastPlay: "gait",
  herd: "1",
  beastAtlas: "256",
  beastShow: "atlas",
  speed: "1.2",
  path: "place",
};

/** A building cut open as the Cut menu says: over a level's floor - its plan - or through its middle. */
function cutOpen(model: BuildingModel): BuildingModel {
  const cut = options.cut;
  if (cut === "none") return model;
  if (cut === "front") return cutModel(model, { axis: "z", at: 0.01 });
  if (cut === "side") return cutModel(model, { axis: "x", at: 0.01 });
  const levels = model.levels ?? [];
  const ground = levels.findIndex((level) => level.kind !== "cellar");
  const level = levels[ground + Number(cut)];
  if (!level) return model;
  return cutModel(model, { axis: "y", at: level.floor + Math.min(2.4, (level.top - level.floor) * 0.6) });
}

// ---------------------------------------------------------------------------------------------
// Drafts: an edit survives a reload, but only while the file it was made against is unchanged.

const DRAFT_PREFIX = "aiworld.workbench.draft:";

function loadDraft(key: string, diskText: string): string | null {
  try {
    const raw = localStorage.getItem(DRAFT_PREFIX + key);
    if (!raw) return null;
    const draft = JSON.parse(raw) as { base: string; text: string };
    if (draft.base === diskText) return draft.text;
    // The file changed on disk since - the draft was made against something that is gone.
    localStorage.removeItem(DRAFT_PREFIX + key);
  } catch {
    // No storage: drafts just do not survive a reload.
  }
  return null;
}

function saveDraft(key: string, diskText: string, text: string): void {
  try {
    if (text === diskText) localStorage.removeItem(DRAFT_PREFIX + key);
    else localStorage.setItem(DRAFT_PREFIX + key, JSON.stringify({ base: diskText, text }));
  } catch {
    // As above.
  }
}

function hasDraft(key: string): boolean {
  try {
    return localStorage.getItem(DRAFT_PREFIX + key) !== null;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------------------------

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`workbench.html has no #${id}`);
  return found as T;
}

const assetFilter = element<HTMLInputElement>("assetFilter");
const assetList = element<HTMLElement>("assetList");
const assetTabs = element<HTMLElement>("assetTabs");
const fileName = element<HTMLElement>("fileName");
const editedBadge = element<HTMLElement>("editedBadge");
const revertButton = element<HTMLButtonElement>("revertButton");
const editor = element<HTMLTextAreaElement>("editor");
const formRoot = element<HTMLElement>("form");
const formToggle = element<HTMLElement>("formToggle");
const formButton = element<HTMLButtonElement>("formButton");
const textButton = element<HTMLButtonElement>("textButton");
const copyButton = element<HTMLButtonElement>("copyButton");
const issuesBox = element<HTMLElement>("issues");
const seedInput = element<HTMLInputElement>("seed");
const randomSeed = element<HTMLButtonElement>("randomSeed");
const previewButton = element<HTMLButtonElement>("previewButton");
const cacheLabel = createTextureCacheLabel();
cacheLabel.classList.add("hint");
previewButton.before(cacheLabel);
const viewTabs = element<HTMLElement>("viewTabs");
const viewOptions = element<HTMLElement>("viewOptions");
const stageCanvas = element<HTMLCanvasElement>("stageCanvas");
const textureCanvas = element<HTMLCanvasElement>("textureCanvas");
const stageStatus = element<HTMLElement>("stageStatus");
const stageHelp = element<HTMLElement>("stageHelp");
const pixelReadout = element<HTMLElement>("pixelReadout");
const mapLegend = element<HTMLElement>("mapLegend");

const engine = new Engine(stageCanvas, true, { preserveDrawingBuffer: true, stencil: true });
const textureView = createTextureView(textureCanvas, pixelReadout);
new ResizeObserver(() => engine.resize()).observe(stageCanvas);

let sources: PackSource[] = [];
let assets: Asset[] = [];
let current: Asset | null = null;
let diskText = "";
let viewId = "";
let options: Options = { ...DEFAULT_OPTIONS };
let seed = WORLD_SEED;
/** The last content that resolved - what the option menus are filled from. */
let lastContent: WorldContent | null = null;

let stage: Stage | null = null;
/** Labels over the spots of the dungeon part being shown (its spawns, boss, chest, quest), or none. */
let spotLabels: SpotLabel[] = [];
/** What the stage on screen shows - the camera is kept while this stays the same. */
let stageSubject = "";
/** What the texture on screen shows - the zoom is kept while this stays the same. */
let textureSubject = "";
/** Bumped by every preview, so one overtaken by a newer one throws its result away. */
let previewToken = 0;
/** The last feature previewed, for the console. */
let lastFeature: ReturnType<typeof buildFeaturePreview> = null;

engine.runRenderLoop(() => {
  if (stage && stageCanvas.style.display !== "none") stage.scene.render();
});

/** A console handle on the live preview, as `__aiworld` is on the world (see ../main.ts). */
(window as unknown as { __workbench: unknown }).__workbench = {
  engine,
  get stage() {
    return stage;
  },
  get content() {
    return lastContent;
  },
  /** The feature on screen as laid out (its layout, buildings, props, walls), or null. */
  get feature() {
    return lastFeature;
  },
  preview: () => runPreview(),
  // `?shot` (SHOTS.md): views and filmstrips of the stage, time held still - `npm run shot`.
  ...(shotMode ? installShot({ engine, canvas: stageCanvas, stage: () => stage, status: () => stageStatus.textContent ?? "", folder: () => current?.folder ?? "", mode: () => options.mode }) : {}),
};

// ---------------------------------------------------------------------------------------------
// URL

/** The world config the page was opened with (`?config=`, see CONFIG.md): which packs, and what of them. */
let worldConfig: WorldConfig = DEFAULT_CONFIG;

function readUrl(): string | null {
  const params = new URLSearchParams(location.search);
  const parsedSeed = Number(params.get("seed"));
  if (params.has("seed") && Number.isFinite(parsedSeed)) seed = Math.trunc(parsedSeed);
  viewId = params.get("view") ?? "";
  for (const key of Object.keys(DEFAULT_OPTIONS)) {
    const value = params.get(key);
    if (value !== null) options[key] = value;
  }
  urlCamera = parseCamera(params.get("cam"));
  if (urlCamera) cameraParam = params.get("cam") ?? "";
  return params.get("asset");
}

function writeUrl(): void {
  const params = new URLSearchParams();
  if (worldConfig.name !== DEFAULT_CONFIG.name) params.set("config", worldConfig.name);
  if (current) params.set("asset", current.key);
  params.set("seed", String(seed));
  if (viewId) params.set("view", viewId);
  for (const [key, value] of Object.entries(options)) {
    if (value !== DEFAULT_OPTIONS[key]) params.set(key, value);
  }
  if (cameraParam) params.set("cam", cameraParam);
  // A dungeon part's vault as asked for (see the part's preview), kept over a reload.
  const vault = new URLSearchParams(location.search).get("vault");
  if (vault) params.set("vault", vault);
  const dstyle = new URLSearchParams(location.search).get("dstyle");
  if (dstyle) params.set("dstyle", dstyle);
  history.replaceState(null, "", `${location.pathname}?${params.toString()}`);
}

// The 3D camera, in the URL as `cam=alpha,beta,radius,targetX,targetY,targetZ`: a reload - or a
// link - comes back to the same angle, not just the same asset. It belongs to one asset's one view,
// so switching either drops it and the new view frames itself.

/** A camera from the URL, waiting for the first 3D preview to use it. */
let urlCamera: CameraView | undefined;
/** The camera as the URL holds it - kept up to date as the camera moves. */
let cameraParam = "";

function parseCamera(text: string | null): CameraView | undefined {
  const values = (text ?? "").split(",").map(Number);
  if (values.length !== 6 || !values.every(Number.isFinite)) return undefined;
  const [alpha, beta, radius, x, y, z] = values;
  return { alpha, beta, radius, target: [x, y, z] };
}

function formatCamera(view: CameraView): string {
  return [view.alpha, view.beta, view.radius, ...view.target].map((v, i) => v.toFixed(i < 2 ? 3 : 2)).join(",");
}

function forgetCamera(): void {
  urlCamera = undefined;
  cameraParam = "";
}

// ---------------------------------------------------------------------------------------------
// The asset list and the editor

/** The asset list's open categories, by folder - kept across reloads. All closed to begin with. */
const EXPANDED_KEY = "aiworld.workbench.expanded";
const expanded = new Set<string>();
try {
  for (const folder of JSON.parse(localStorage.getItem(EXPANDED_KEY) ?? "[]") as string[]) expanded.add(folder);
} catch {
  // No storage: every category starts closed.
}

/** The asset list's tab - kept across reloads. */
const TAB_KEY = "aiworld.workbench.tab";
let assetTab = "terrain";
try {
  const saved = localStorage.getItem(TAB_KEY);
  if (saved && ASSET_TABS.some((tab) => tab.id === saved)) assetTab = saved;
} catch {
  // No storage: the first tab.
}

function selectTab(id: string): void {
  assetTab = id;
  try {
    localStorage.setItem(TAB_KEY, id);
  } catch {
    // As above.
  }
  renderAssetList();
}

/** The tabs over the list, each with how many assets it holds (that match, while filtering). */
function renderAssetTabs(shown: Asset[], filtering: boolean): void {
  assetTabs.replaceChildren();
  for (const tab of ASSET_TABS) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "assetTab";
    button.setAttribute("role", "tab");
    // While filtering, the list shows matches from every tab: none is picked out.
    const selected = !filtering && tab.id === assetTab;
    button.setAttribute("aria-selected", String(selected));
    const count = shown.filter((asset) => tabOf(asset.folder) === tab.id).length;
    button.textContent = tab.label;
    const small = document.createElement("small");
    small.textContent = ` ${count}`;
    button.append(small);
    if (current && tabOf(current.folder) === tab.id && !selected) button.classList.add("hasCurrent");
    button.addEventListener("click", () => {
      if (filtering) assetFilter.value = "";
      selectTab(tab.id);
    });
    assetTabs.append(button);
  }
}

function toggleGroup(folder: string): void {
  if (expanded.has(folder)) expanded.delete(folder);
  else expanded.add(folder);
  try {
    localStorage.setItem(EXPANDED_KEY, JSON.stringify([...expanded]));
  } catch {
    // As above.
  }
  renderAssetList();
}

function renderAssetList(): void {
  const filter = assetFilter.value.trim().toLowerCase();
  const matching = assets.filter((asset) => !filter || asset.key.toLowerCase().includes(filter));
  renderAssetTabs(matching, filter !== "");
  // While filtering, matches from every tab, so a search finds things wherever they are.
  const shown = filter ? matching : matching.filter((asset) => tabOf(asset.folder) === assetTab);
  assetList.replaceChildren();
  let group = "\u0000";
  for (const asset of shown) {
    if (asset.folder !== group) {
      group = asset.folder;
      const folder = group;
      const header = document.createElement("button");
      header.type = "button";
      header.className = "assetGroup";
      // While filtering, every category with a match is open, so a search finds things.
      const open = filter !== "" || expanded.has(folder);
      header.setAttribute("aria-expanded", String(open));
      const count = shown.filter((a) => a.folder === folder).length;
      header.textContent = `${open ? "▾" : "▸"} ${folder || "pack"} (${count})`;
      if (folder && !isPreviewFolder(folder)) {
        const note = document.createElement("small");
        note.textContent = " - JSON only";
        header.append(note);
      }
      if (!open && current?.folder === folder) {
        const note = document.createElement("small");
        note.textContent = ` - ${current.id}`;
        note.className = "currentNote";
        header.append(note);
      }
      header.addEventListener("click", () => toggleGroup(folder));
      assetList.append(header);
    }
    if (filter === "" && !expanded.has(asset.folder)) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "asset";
    if (!isPreviewFolder(asset.folder)) button.classList.add("noPreview");
    if (asset === current) button.classList.add("selected");
    const name = document.createElement("span");
    name.textContent = asset.id;
    button.append(name);
    if (hasDraft(asset.key)) {
      const dot = document.createElement("span");
      dot.className = "dot";
      dot.textContent = "●";
      dot.title = "Edited, not saved";
      button.append(dot);
    }
    if (sources.length > 1) {
      const pack = document.createElement("span");
      pack.className = "pack";
      pack.textContent = asset.pack;
      button.append(pack);
    }
    button.addEventListener("click", () => selectAsset(asset, true));
    assetList.append(button);
  }
}

/** A file's text as a textarea holds it: a textarea turns every CRLF into LF, so the disk's text
 *  does too, or an untouched file would read as edited. */
function fileTextOf(asset: Asset): string {
  const text = sources.find((pack) => pack.id === asset.pack)?.files.find((file) => file.path === asset.path)?.text ?? "";
  return text.replace(/\r\n/g, "\n");
}

function selectAsset(asset: Asset, preview: boolean): void {
  // A different asset starts on its first view; the first one selected keeps the URL's.
  if (current && current !== asset) {
    viewId = "";
    forgetCamera();
  }
  current = asset;
  diskText = fileTextOf(asset);
  editor.value = loadDraft(asset.key, diskText) ?? diskText;
  fileName.textContent = `${asset.pack}/${asset.path}`;
  updateEditedBadge();
  renderAssetList();
  renderPreviewBar();
  syncForm();
  writeUrl();
  if (preview) void runPreview();
}

function updateEditedBadge(): void {
  editedBadge.classList.toggle("shown", editor.value !== diskText);
}

let draftTimer: number | undefined;
editor.addEventListener("input", () => {
  updateEditedBadge();
  window.clearTimeout(draftTimer);
  draftTimer = window.setTimeout(() => {
    if (!current) return;
    const hadDraft = hasDraft(current.key);
    saveDraft(current.key, diskText, editor.value);
    if (hadDraft !== hasDraft(current.key)) renderAssetList();
  }, 300);
});


// ---------------------------------------------------------------------------------------------
// The form: a material's file edited with sliders, dropdowns and colour pickers

/** Folders whose files the form knows (a texture graph and its settings). */
const FORM_FOLDERS = new Set(["materials", "buildingMaterials"]);
let formOn = (() => {
  try { return localStorage.getItem("workbench.form") !== "off"; } catch { return true; }
})();
let formTimer: number | undefined;

const materialForm = createMaterialForm(formRoot, () => {
  // An edit in the form: write the text back, then show it - after a short pause, so a slider
  // being dragged does not queue a bake per pixel (an overtaken preview is thrown away anyway).
  if (!formObject) return;
  editor.value = serialize(formObject);
  editor.dispatchEvent(new Event("input"));
  window.clearTimeout(formTimer);
  formTimer = window.setTimeout(() => void runPreview(), 150);
});
let formObject: Record<string, unknown> | null = null;

/** JSON5 with short number lists on one line (a colour, a pair), as the pack files have them. */
function serialize(value: unknown): string {
  return JSON5.stringify(value, null, 2).replace(/\[\s*(-?[\d.e+-]+(?:,\s*-?[\d.e+-]+)*),?\s*\]/g, (_, list: string) => `[${list.replace(/\s+/g, " ")}]`) + "\n";
}

function formFits(): boolean {
  return !!current && FORM_FOLDERS.has(current.folder);
}

/** Shows the form or the text, whichever is chosen and fits this asset, and fills the form from the text. */
function syncForm(): void {
  const fits = formFits();
  formToggle.hidden = !fits;
  const showForm = fits && formOn;
  formButton.classList.toggle("active", showForm);
  textButton.classList.toggle("active", !showForm);
  formRoot.hidden = !showForm;
  element<HTMLElement>("data").classList.toggle("formOn", showForm);
  editor.style.visibility = showForm ? "hidden" : "visible";
  if (!showForm) return;
  const content = lastContent;
  const context = {
    materials: (content?.materials ?? []).map((m) => m.id),
    grassKinds: (content?.grassKinds ?? []).map((g) => g.id),
    families: [...new Set((content?.materials ?? []).map((m) => m.family).filter((f): f is string => !!f))],
  };
  try {
    const parsed = JSON5.parse(editor.value);
    formObject = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
    materialForm.load(formObject, context, "The file is not an object.");
  } catch (error) {
    formObject = null;
    materialForm.load(null, context, `The text does not parse, so there is no form: ${error instanceof Error ? error.message : String(error)} Fix it in Text, or Revert.`);
  }
}

function setFormOn(on: boolean): void {
  formOn = on;
  try { localStorage.setItem("workbench.form", on ? "on" : "off"); } catch { /* not kept */ }
  syncForm();
}
formButton.addEventListener("click", () => setFormOn(true));
textButton.addEventListener("click", () => setFormOn(false));
copyButton.addEventListener("click", () => {
  void navigator.clipboard.writeText(editor.value).then(() => {
    copyButton.textContent = "Copied";
    window.setTimeout(() => (copyButton.textContent = "Copy"), 1200);
  });
});

editor.addEventListener("keydown", (event) => {
  // Two spaces for a tab, as the pack files are written, rather than leaving the textarea.
  if (event.key === "Tab" && !event.ctrlKey && !event.altKey && !event.metaKey) {
    event.preventDefault();
    const { selectionStart, selectionEnd } = editor;
    editor.setRangeText("  ", selectionStart, selectionEnd, "end");
    editor.dispatchEvent(new Event("input"));
  }
});

revertButton.addEventListener("click", () => {
  if (!current) return;
  editor.value = diskText;
  saveDraft(current.key, diskText, diskText);
  updateEditedBadge();
  renderAssetList();
  syncForm();
  void runPreview();
});

assetFilter.addEventListener("input", renderAssetList);

// ---------------------------------------------------------------------------------------------
// Seed and preview controls

seedInput.addEventListener("change", () => {
  const value = Number(seedInput.value);
  if (!Number.isFinite(value)) return;
  seed = Math.trunc(value);
  writeUrl();
});
seedInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    seedInput.dispatchEvent(new Event("change"));
    void runPreview();
  }
});
randomSeed.addEventListener("click", () => {
  seed = Math.floor(Math.random() * 1_000_000);
  seedInput.value = String(seed);
  writeUrl();
  void runPreview();
});
previewButton.addEventListener("click", () => void runPreview());
window.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    void runPreview();
  }
});

// ---------------------------------------------------------------------------------------------
// The preview bar: which view, and its options

function viewsFor(asset: Asset | null, content: WorldContent | null): ViewDef[] {
  if (!asset || !isPreviewFolder(asset.folder)) return [];
  switch (asset.folder) {
    case "materials":
      return [
        { id: "ground", label: "On the ground", mode: "3d" },
        { id: "texture", label: "Texture", mode: "2d" },
      ];
    case "grass":
      return [
        { id: "patch", label: "Patch", mode: "3d" },
        { id: "blades", label: "Blade texture", mode: "2d" },
      ];
    case "trees":
    case "bushes":
    case "rocks": {
      const def = content ? kindOf(content, asset) : undefined;
      const model = def?.shape.model;
      const views: ViewDef[] = [
        { id: "model", label: "Model", mode: "3d" },
        { id: "placed", label: "On the ground", mode: "3d" },
      ];
      if (model !== "primitive" && model !== "boulder") views.push({ id: "leaves", label: "Leaf atlas", mode: "2d" });
      if (model === "branching" || model === "conifer") views.push({ id: "bark", label: "Bark", mode: "2d" });
      if (model === "boulder") views.push({ id: "bark", label: "Stone", mode: "2d" });
      return views;
    }
    case "buildings":
    case "buildingParts":
    case "props":
    case "propGroups":
      return [
        { id: "placed", label: "On the ground", mode: "3d" },
        { id: "model", label: "Model", mode: "3d" },
      ];
    case "buildingMaterials":
      return [{ id: "texture", label: "Texture", mode: "2d" }];
    case "dungeonParts":
      return [{ id: "model", label: "Model", mode: "3d" }];
    case "dungeonStyles":
      return [{ id: "model", label: "A dungeon", mode: "3d" }];
    case "features":
      return [{ id: "placed", label: "On the ground", mode: "3d" }];
    case "races":
    case "gear":
    case "outfits":
      return [
        { id: "model", label: "Model", mode: "3d" },
        { id: "placed", label: "On the ground", mode: "3d" },
        { id: "lineup", label: "Line-up", mode: "3d" },
        { id: "gallery", label: "Gallery", mode: "3d" },
        { id: "atlas", label: "Atlas", mode: "2d" },
      ];
    case "weapons":
      return [
        { id: "tiers", label: "Tiers", mode: "3d" },
        { id: "armoury", label: "Every weapon", mode: "3d" },
      ];
    case "beasts":
      return [
        { id: "model", label: "Model", mode: "3d" },
        { id: "placed", label: "On the ground", mode: "3d" },
        { id: "lineup", label: "Every beast", mode: "3d" },
        { id: "atlas", label: "Atlas", mode: "2d" },
      ];
    case "gearMaterials":
      return [{ id: "texture", label: "Texture", mode: "2d" }];
    case "biomes":
      return [
        { id: "height", label: "Height", mode: "2d" },
        { id: "materials", label: "Materials", mode: "2d" },
        { id: "layers", label: "Layers", mode: "2d" },
        { id: "plants", label: "Plants", mode: "2d" },
      ];
  }
}

function currentView(): ViewDef | undefined {
  const views = viewsFor(current, lastContent);
  return views.find((view) => view.id === viewId) ?? views[0];
}

function select(label: string, key: string, choices: [string, string][], onChange: () => void): HTMLLabelElement {
  const wrapper = document.createElement("label");
  wrapper.append(label);
  const input = document.createElement("select");
  for (const [value, text] of choices) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    input.append(option);
  }
  if (!choices.some(([value]) => value === options[key])) options[key] = choices[0]?.[0] ?? "";
  input.value = options[key];
  input.addEventListener("change", () => {
    options[key] = input.value;
    writeUrl();
    onChange();
  });
  wrapper.append(input);
  return wrapper;
}

function checkbox(label: string, key: string, onChange: () => void): HTMLLabelElement {
  const wrapper = document.createElement("label");
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = options[key] === "on";
  input.addEventListener("change", () => {
    options[key] = input.checked ? "on" : "off";
    writeUrl();
    onChange();
  });
  wrapper.append(input, label);
  return wrapper;
}

function renderPreviewBar(): void {
  viewTabs.replaceChildren();
  viewOptions.replaceChildren();
  const views = viewsFor(current, lastContent);
  const view = currentView();
  for (const candidate of views) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = candidate.label;
    if (candidate === view) button.classList.add("active");
    button.addEventListener("click", () => {
      if (viewId === candidate.id && candidate === view) return;
      viewId = candidate.id;
      forgetCamera();
      writeUrl();
      renderPreviewBar();
      void runPreview();
    });
    viewTabs.append(button);
  }
  if (!view || !current) return;
  const rebuild = (): void => void runPreview();
  const content = lastContent;

  if (view.mode === "3d") {
    viewOptions.append(
      select("Light", "time", TIME_PRESETS.map(([name]) => [name, name]), () => stage?.setTime(timeHours())),
      ...(view.id === "model" || view.id === "lineup" || view.id === "gallery" || view.id === "tiers" || view.id === "armoury" ? [] : [select("Sky", "sky", [["", content ? `Auto (${autoSkyBiome(content, current).name})` : "Auto"], ...(content?.biomes ?? []).map((biome): [string, string] => [biome.id, biome.name])], rebuild),
      select("Ground", "shape", [
        ["flat", "Flat"],
        ["hills", "Hills"],
        ["steep", "Steep"],
      ], rebuild)]),
    );
    if (current.folder !== "materials" && content && view.id !== "model" && view.id !== "lineup" && view.id !== "tiers" && view.id !== "armoury") {
      viewOptions.append(select("On", "ground", groundChoices(content, current), rebuild));
    }
    if (view.id !== "model" && view.id !== "lineup" && view.id !== "tiers" && view.id !== "armoury") viewOptions.append(checkbox("Grass", "grass", rebuild));
    viewOptions.append(
      checkbox("Wireframe", "wire", () => {
        if (stage) stage.scene.forceWireframe = options.wire === "on";
      }),
      select("Mode", "mode", DEBUG_MODES.map((m): [string, string] => [m, m[0].toUpperCase() + m.slice(1)]), () => {
        if (stage) setDebugMode(stage.scene, options.mode, isSubject);
      }),
    );
    if (current.folder === "props" || current.folder === "features") viewOptions.append(checkbox("Colliders", "colliders", rebuild));
    if (current.folder === "dungeonStyles") viewOptions.append(select("Size", "dsize", [["lair", "Lair"], ["dungeon", "Dungeon"]], rebuild));
    if (isCharacterFolder(current.folder)) {
      viewOptions.append(
        ...characterChoices(rebuild),
        ...(view.id === "gallery"
          ? []
          : [select("Play", "animation", [...Object.entries(ANIMATIONS).map(([id, entry]): [string, string] => [id, entry.label]), ...characterLists.clips], rebuild)]),
        // A named animation held still part of the way through, to look at its pose.
        ...(view.id === "gallery" || options.animation.startsWith("clip.")
          ? [select("Frame", "frame", [["", "Playing"], ["0.1", "10%"], ["0.25", "25%"], ["0.4", "40%"], ["0.5", "50%"], ["0.6", "60%"], ["0.75", "75%"], ["0.9", "90%"]], rebuild)]
          : []),
        ...(options.animation === "still" ? [select("Pose", "pose", Object.entries(POSES).map(([id, entry]): [string, string] => [id, entry.label]), rebuild)] : []),
        ...(options.animation === "still" || options.animation === "idle" || options.animation === "die"
          ? []
          : [
              select("Speed", "speed", [["0", "Standing"], ["0.6", "0.6 m/s"], ["1.2", "1.2 m/s (walk)"], ["1.5", "1.5 m/s"], ["2.2", "2.2 m/s"], ["3", "3 m/s (run)"], ["4.5", "4.5 m/s"], ["6", "6 m/s"]], rebuild),
              select("Path", "path", [["place", "On the spot"], ["circle", "Round a circle"]], rebuild),
            ]),
        select("Sex", "sex", [["", "By seed"], ["male", "Male"], ["female", "Female"]], rebuild),
        ...SLIDER_MENUS.map(([key, label]) => select(label, key, [["", "By seed"], ["0", "Low"], ["0.5", "Middle"], ["1", "High"]], rebuild)),
        select("Texture", "texture", [["painted", "Painted (512)"], ["retro", "Retro (128)"], ["flat", "Flat colour"]], rebuild),
        checkbox("Smallclothes", "smallclothes", rebuild),
        select("Detail", "detail", [["0.5", "Low"], ["1", "As drawn"], ["2", "High"]], rebuild),
        select("Lattice", "lattice", [["on", "On"], ["off", "Off"], ["shown", "Shown"]], rebuild),
        checkbox("Bones", "bones", rebuild),
      );
    }
    if (current.folder === "beasts") viewOptions.append(...beastChoices(view, rebuild));
    // The level ground under a place's yard, buildings and props, outlined.
    if (current.folder === "features") viewOptions.append(checkbox("Pads", "pads", rebuild));
    if (current.folder === "buildings") {
      viewOptions.append(checkbox("Footprint", "marks", rebuild));
      // What the building puts in the way, drawn in its place.
      viewOptions.append(checkbox("Colliders", "colliders", rebuild));
      // Cut open, to see its interior: a plan of a level (cut a little over its floor), or a section
      // through the middle from the front or the side.
      viewOptions.append(select("Cut", "cut", [
        ["none", "None"],
        ["-1", "Cellar"],
        ["0", "Ground"],
        ["1", "Storey 2"],
        ["2", "Storey 3"],
        ["3", "Storey 4"],
        ["front", "Section"],
        ["side", "Side section"],
      ], rebuild));
    }
    if ((current.folder === "trees" || current.folder === "bushes" || current.folder === "rocks" || current.folder === "buildings" || current.folder === "props" || current.folder === "propGroups" || current.folder === "features") && content) {
      const generated = current.folder === "buildings" || current.folder === "props" || current.folder === "propGroups" || current.folder === "features";
      const def = generated ? undefined : kindOf(content, current);
      const variants = generated ? BUILDING_VARIANTS : def ? variantCount(def) : 1;
      const variantMenu = select("Variant", "variant", [...Array.from({ length: variants }, (_, i): [string, string] => [String(i), String(i + 1)]), ["all", "All"]], rebuild);
      // Stepping through one model at a time keeps the camera where it is, so each variant is seen
      // from the same side as the last.
      const step = (by: number): HTMLButtonElement => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = by < 0 ? "◀" : "▶";
        button.title = by < 0 ? "Previous variant" : "Next variant";
        button.addEventListener("click", () => {
          const at = options.variant === "all" ? (by < 0 ? 0 : -1) : Number(options.variant) || 0;
          options.variant = String((at + by + variants) % variants);
          writeUrl();
          renderPreviewBar();
          rebuild();
        });
        return button;
      };
      variantMenu.append(step(-1), step(1));
      viewOptions.append(variantMenu);
      const hasFar = generated || ((current.folder === "trees" || current.folder === "rocks") && def?.shape.model !== "primitive" && def?.shape.model !== "bush");
      // What a tree puts in the way: its trunk's and roots' collision pieces, drawn over it.
      if (current.folder === "trees" && (def?.shape.model === "branching" || def?.shape.model === "conifer")) viewOptions.append(checkbox("Colliders", "colliders", rebuild));
      if (hasFar) {
        viewOptions.append(select("Detail", "lod", [
          ["near", "Near"],
          ["far", "Far"],
        ], rebuild));
      }
    }
  } else if (isCharacterFolder(current.folder)) {
    viewOptions.append(
      ...characterChoices(rebuild),
      select("Show", "show", [["body", "Skin atlas"], ["pieces", "Gear textures"]], rebuild),
      checkbox("UV layout", "uvs", rebuild),
      select("Sex", "sex", [["", "By seed"], ["male", "Male"], ["female", "Female"]], rebuild),
      select("Texture", "texture", [["painted", "Painted (512)"], ["retro", "Retro (128)"]], rebuild),
      checkbox("Smallclothes", "smallclothes", rebuild),
      select("Detail", "detail", [["0.5", "Low"], ["1", "As drawn"], ["2", "High"]], rebuild),
    );
  } else if (current.folder === "beasts") {
    viewOptions.append(...beastChoices(view, rebuild));
} else if (current.folder === "biomes") {
    viewOptions.append(
      select("Area", "roll", Array.from({ length: 8 }, (_, i): [string, string] => [String(i), `Roll ${i + 1}`]), rebuild),
      select("Size", "extent", [["512", "512 m"], ["1024", "1 km"], ["2048", "2 km"]], rebuild),
      select("Detail", "res", [["129", "Coarse"], ["257", "Medium"], ["513", "Fine"]], rebuild),
    );
    const biome = content?.biomes.find((b) => b.id === current?.id);
    if (view.id === "materials") {
      viewOptions.append(
        select("Colours", "colors", [["natural", "As drawn"], ["categorical", "Distinct"]], rebuild),
        select("Show", "only", [["", "All"], ...(biomeArea?.area.materials ?? []).map((m): [string, string] => [m.id, m.name])], rebuild),
      );
    }
    if (view.id === "layers") viewOptions.append(select("Layer", "layer", (biome?.materialLayers ?? []).map((l): [string, string] => [l.id, `${l.id} (${l.materialId})`]), rebuild));
    if (view.id === "plants") viewOptions.append(select("Show", "plants", [["all", "All"], ["trees", "Trees"], ["bushes", "Bushes"], ["rocks", "Rocks"]], rebuild));
    if (view.id !== "height") viewOptions.append(checkbox("Water", "water", rebuild));
  } else {
    const atlas = view.id === "leaves" || view.id === "blades";
    viewOptions.append(
      select(
        "Channel",
        "channel",
        view.id === "blades"
          ? [
              ["color", "Colour"],
              ["shading", "Shading"],
              ["petals", "Petals"],
              ["alpha", "Alpha"],
            ]
          : atlas
          ? [
              ["color", "Colour"],
              ["alpha", "Alpha"],
            ]
          : [
              ["color", "Colour"],
              ["roughness", "Roughness"],
              ["height", "Height"],
              ["normal", "Normal"],
              // A building material's cut-out (its colour's alpha, as a surface - see TextureLayout).
              ...(current?.folder === "buildingMaterials" ? ([["mask", "Mask"]] as [string, string][]) : []),
            ],
        rebuild,
      ),
    );
    if (!atlas) viewOptions.append(select("Tiles", "tiles", [["1", "1×1"], ["2", "2×2"], ["3", "3×3"]], rebuild));
  }
}

function timeHours(): number {
  return (TIME_PRESETS.find(([name]) => name === options.time) ?? TIME_PRESETS[2])[1];
}

/** The materials a tree or grass can be stood on: for grass, the ones that grow it come first. */
function groundChoices(content: WorldContent, asset: Asset): [string, string][] {
  const all = content.materials.map((material): [string, string] => [material.id, material.name]);
  // A feature on the ground of the biome it is found in.
  const home = asset.folder === "features" ? content.biomes.find((biome) => biome.features.some((chance) => chance.featureId === asset.id)) : undefined;
  if (home) {
    const base = content.materials.find((m) => m.id === home.baseMaterialId);
    if (base) return [[base.id, `${base.name} (its biome's)`], ...all.filter(([id]) => id !== base.id)];
  }
  if (asset.folder !== "grass") {
    const preferred = content.materials.find((m) => m.id === content.defaultMaterialId);
    return preferred ? [[preferred.id, preferred.name], ...all.filter(([id]) => id !== preferred.id)] : all;
  }
  const growers = content.materials.filter((material) => material.grass.some((spec) => spec.kind === asset.id));
  return [...growers.map((m): [string, string] => [m.id, `${m.name} (grows it)`]), ...all.filter(([id]) => !growers.some((m) => m.id === id))];
}

/**
 * The biome whose sky and light an asset is seen under by default: one it grows in - a material a
 * biome's ground is made of, a tree or bush a biome grows, a grass a biome's own ground grows -
 * else the meadow, else the first.
 */
function autoSkyBiome(content: WorldContent, asset: Asset): BiomeDefinition {
  const usesMaterial = (biome: BiomeDefinition, id: string): boolean =>
    biome.baseMaterialId === id || biome.materialLayers.some((layer) => layer.materialId === id);
  const grows = (biome: BiomeDefinition): boolean => {
    switch (asset.folder) {
      case "materials":
        return usesMaterial(biome, asset.id);
      case "trees":
        return asset.id in (biome.outputs.foliage?.outputs ?? {});
      case "bushes":
        return asset.id in (biome.outputs.bushes?.outputs ?? {});
      case "rocks":
        return asset.id in (biome.outputs.rocks?.outputs ?? {});
      case "features":
        return biome.features.some((chance) => chance.featureId === asset.id);
      case "grass":
        return content.materials.some((material) => material.grass.some((spec) => spec.kind === asset.id) && usesMaterial(biome, material.id));
      default:
        return false;
    }
  };
  // The base material outranks a layer: a biome made of it rather than one that has patches of it.
  return (
    content.biomes.find((biome) => asset.folder === "materials" && biome.baseMaterialId === asset.id) ??
    content.biomes.find(grows) ??
    content.biomes.find((biome) => biome.id === "meadow") ??
    content.biomes[0]
  );
}

function kindOf(content: WorldContent, asset: Asset): TreeKindDef | undefined {
  const kinds = asset.folder === "bushes" ? content.bushKinds : asset.folder === "rocks" ? content.rockKinds : content.treeKinds;
  return kinds.find((kind) => kind.id === asset.id);
}

function variantCount(def: TreeKindDef): number {
  return def.shape.model === "primitive" ? 1 : def.shape.variants;
}

// ---------------------------------------------------------------------------------------------
// Preview

function showIssues(lines: string[]): void {
  issuesBox.textContent = lines.join("\n");
  issuesBox.classList.toggle("shown", lines.length > 0);
}

function setStatus(text: string): void {
  stageStatus.textContent = text;
}

/** Lets the browser paint the status before a long bake on this thread. */
function nextPaint(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 30));
}

function sourcesWithEdit(): PackSource[] {
  if (!current) return sources;
  const asset = current;
  const text = editor.value;
  return sources.map((pack) =>
    pack.id !== asset.pack ? pack : { ...pack, files: pack.files.map((file) => (file.path === asset.path ? { ...file, text } : file)) },
  );
}

function showMode(mode: "3d" | "2d" | "none"): void {
  stageCanvas.style.display = mode === "3d" ? "block" : "none";
  textureCanvas.style.display = mode === "2d" ? "block" : "none";
  stageHelp.textContent =
    mode === "3d" ? "Drag: orbit · Right-drag: pan · Wheel: zoom" : mode === "2d" ? "Wheel: zoom · Drag: pan · Double-click: fit" : "";
  if (mode !== "2d") textureView.clear();
  mapLegend.replaceChildren();
  if (mode !== "3d") dropStage();
  // A 2D view has no camera. (Not on "none": that is also how the page starts, before the camera
  // the URL came with has been used.)
  if (mode === "2d" && cameraParam) {
    forgetCamera();
    writeUrl();
  }
}

function dropStage(): void {
  stage?.dispose();
  stage = null;
  stageSubject = "";
}

async function runPreview(): Promise<void> {
  const token = ++previewToken;
  const asset = current;
  if (!asset) return;
  showIssues([]);

  let content: WorldContent;
  try {
    content = resolveContent(sourcesWithEdit(), worldConfig, ALL_DIMENSIONS);
  } catch (error) {
    showIssues(error instanceof ContentError ? error.issues.map(formatIssue) : [String(error)]);
    setStatus("");
    return;
  }
  lastContent = content;
  renderPreviewBar();

  const view = currentView();
  if (!view) {
    showMode("none");
    setStatus(asset.folder ? `No preview for ${asset.folder} yet - the JSON checks out.` : "The JSON checks out.");
    return;
  }

  try {
    if (view.mode === "3d") await preview3d(token, asset, view, content);
    else await preview2d(token, asset, view, content);
  } catch (error) {
    if (token !== previewToken) return;
    console.error(error);
    showIssues([error instanceof Error ? error.message : String(error)]);
    setStatus("");
  }
}

function groundMaterial(content: WorldContent, asset: Asset): MaterialDef {
  const choices = groundChoices(content, asset);
  const id = choices.some(([value]) => value === options.ground) ? options.ground : choices[0][0];
  return content.materials.find((material) => material.id === id)!;
}

/** A race's body as the options ask for it, and the gear materials it may be painted with - or
 *  null, with the problems shown, if the character packs do not read. */
function characterInputs(asset: Asset): { race: RaceDef; gear: Map<string, GearMaterialDef>; options: FigureOptions } | null {
  try {
    const packs = sourcesWithEdit();
    const races = resolveRaces(packs);
    const gearDefs = resolveGear(packs);
    const outfits = resolveOutfits(packs, gearDefs);
    const clips = resolveAnimations(packs);
    characterLists = { races: [...races.values()].map((r) => [r.id, r.name]), outfits: [...outfits.values()].map((o) => [o.id, o.name]), clips: clipChoices(clips) };
    // A race shows the outfit chosen; gear and an outfit are shown worn by the race chosen.
    const race = asset.folder === "races" ? races.get(asset.id)! : races.get(options.race) ?? [...races.values()][0];
    const worn = asset.folder === "gear" ? [gearDefs.get(asset.id)!] : (outfits.get(asset.folder === "outfits" ? asset.id : options.outfit)?.gear ?? []).map((id) => gearDefs.get(id)!);
    return {
      race,
      gear: resolveGearMaterials(packs),
      options: {
        gear: worn,
        detail: Number(options.detail) || 1,
        lattice: options.lattice as FigureOptions["lattice"],
        pose: (options.pose in POSES ? options.pose : "stand") as FigureOptions["pose"],
        bones: options.bones === "on",
        texture: options.texture as FigureOptions["texture"],
        smallclothes: options.smallclothes === "on",
        seed,
        sex: options.sex === "male" || options.sex === "female" ? options.sex : null,
        sliders: Object.fromEntries((["height", "build"] as const).filter((key) => options[key] !== "").map((key) => [key, Number(options[key])])),
        animation: (options.animation in ANIMATIONS || (options.animation.startsWith("clip.") && clips.has(options.animation.slice(5))) ? options.animation : "still") as FigureOptions["animation"],
        clips,
        frame: options.frame === "" ? null : Number(options.frame),
        speed: Number.isFinite(Number(options.speed)) ? Number(options.speed) : 1.2,
        path: options.path === "circle" ? "circle" : "place",
      },
    };
  } catch (error) {
    if (!(error instanceof ContentError)) throw error;
    showIssues(error.issues.map(formatIssue));
    setStatus("");
    return null;
  }
}

/** A race's look sliders, as the preview bar offers them (raceDef.ts, SLIDERS). */
const SLIDER_MENUS: [string, string][] = [
  ["height", "Height"],
  ["build", "Build"],
];

/** The groups named animations come in, in the order the Play menu and the Gallery list them. */
const GROUP_ORDER = ["weapon", "magic", "everyday"];

/** The Play menu's entries for the named animations: "Weapon: Slash", by group then name. */
function clipChoices(clips: ReadonlyMap<string, AnimationClip>): [string, string][] {
  return [...clips.values()]
    .sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) || a.name.localeCompare(b.name))
    .map((clip) => [`clip.${clip.id}`, `${clip.group[0].toUpperCase()}${clip.group.slice(1)}: ${clip.name}`]);
}

/** The tints the Weapons views offer, as item templates give them: metals, then woods. */
const WEAPON_TINTS: [string, string][] = [
  ["#c89a5a", "Bronze"],
  ["#d6dae0", "Iron"],
  ["#b9c6d8", "Steel"],
  ["#8a6a40", "Ash"],
  ["#6b4a2a", "Oak"],
];

/** A weapon tier's gear as an item of that tint wears it: the tint on its own colour's parts. */
function weaponWorn(gear: Map<string, GearDef>, id: string): GearDef | null {
  const def = gear.get(id);
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(options.tint);
  if (!def || !match) return def ?? null;
  const tint: [number, number, number] = [parseInt(match[1], 16) / 255, parseInt(match[2], 16) / 255, parseInt(match[3], 16) / 255];
  return { ...def, pieces: def.pieces.map((piece) => ({ ...piece, tint })) };
}

/** The races and outfits the packs have, as the last character preview read them - for the menus. */
let characterLists: { races: [string, string][]; outfits: [string, string][]; clips: [string, string][] } = { races: [], outfits: [], clips: [] };

/** The menus a character preview adds: the outfit a race wears, or the race gear is worn by. */
function characterChoices(rebuild: () => void): HTMLLabelElement[] {
  if (!current) return [];
  if (characterLists.races.length === 0) {
    try {
      const packs = sourcesWithEdit();
      characterLists = { races: [...resolveRaces(packs).values()].map((r) => [r.id, r.name]), outfits: [...resolveOutfits(packs, resolveGear(packs)).values()].map((o) => [o.id, o.name]), clips: clipChoices(resolveAnimations(packs)) };
    } catch {
      // The preview reports what does not read.
    }
  }
  if (current.folder === "races") return [select("Outfit", "outfit", [["", "None"], ...characterLists.outfits], rebuild)];
  if (current.folder === "weapons") {
    return [
      select("Tint", "tint", WEAPON_TINTS, rebuild),
      ...(characterLists.races.length > 0 ? [select("Race", "race", characterLists.races, rebuild)] : []),
      select("Outfit", "outfit", [["", "None"], ...characterLists.outfits], rebuild),
    ];
  }
  return characterLists.races.length > 0 ? [select("Race", "race", characterLists.races, rebuild)] : [];
}

/** The beast plans as the last beast preview read them - for the menus. */
let beastPlans: Map<string, BeastDef> | null = null;

function beastPlansNow(): Map<string, BeastDef> {
  beastPlans = readBeastPlans(sourcesWithEdit());
  return beastPlans;
}

function beastOptions(): BeastPreviewOptions {
  return {
    variant: options.beastVariant,
    seed,
    play: options.beastPlay,
    speed: Number.isFinite(Number(options.speed)) ? Number(options.speed) : 1.2,
    path: options.path === "circle" ? "circle" : "place",
    bones: options.bones === "on",
    atlas: Number(options.beastAtlas) || 256,
  };
}

/** A beast view's menus: its variant, what it plays and how fast, how many seeds, its atlas. */
function beastChoices(view: ViewDef, rebuild: () => void): HTMLLabelElement[] {
  let plans = beastPlans;
  if (!plans) {
    try {
      plans = beastPlansNow();
    } catch {
      // The preview reports what does not read.
    }
  }
  const def = current ? plans?.get(current.id) : undefined;
  const variants: [string, string][] = [["", "Its own"], ...[...(view.id === "lineup" ? new Set([...(plans?.values() ?? [])].flatMap((d) => [...d.variants.keys()])) : (def?.variants.keys() ?? []))].map((v): [string, string] => [v, v])];
  const clips = view.id === "lineup" ? new Set([...(plans?.values() ?? [])].flatMap((d) => [...d.clips.keys()])) : new Set(def?.clips.keys() ?? []);
  const atlas = select("Atlas", "beastAtlas", [["256", "256 (as in the game)"], ["512", "512"], ["128", "128 (retro)"]], rebuild);
  if (view.mode === "2d") return [select("Variant", "beastVariant", variants, rebuild), select("Show", "beastShow", [["atlas", "Body atlas"], ["cards", "Card texture"]], rebuild), atlas];
  return [
    select("Variant", "beastVariant", variants, rebuild),
    select("Play", "beastPlay", [...BEAST_PLAYS, ...[...clips].map((clip): [string, string] => [`clip.${clip}`, `Clip: ${clip}`])], rebuild),
    ...(options.beastPlay === "gait"
      ? [
          select("Speed", "speed", [["0", "Standing"], ["0.6", "0.6 m/s"], ["1.2", "1.2 m/s (walk)"], ["2.2", "2.2 m/s"], ["3", "3 m/s"], ["4.5", "4.5 m/s (trot)"], ["6", "6 m/s"], ["8", "8 m/s (gallop)"], ["11", "11 m/s"]], rebuild),
          select("Path", "path", [["place", "On the spot"], ["circle", "Round a circle"]], rebuild),
        ]
      : []),
    ...(view.id === "lineup" ? [] : [select("Seeds", "herd", [["1", "1"], ["3", "3"], ["4", "4"], ["6", "6"], ["8", "8"]], rebuild)]),
    atlas,
    checkbox("Bones", "bones", rebuild),
  ];
}

async function preview3d(token: number, asset: Asset, view: ViewDef, content: WorldContent): Promise<void> {
  const lightBiome = content.biomes.find((biome) => biome.id === options.sky) ?? autoSkyBiome(content, asset);
  const grassOn = options.grass === "on";
  let ground: MaterialDef;
  let grass: GrassSpec[] = [];
  let trees: Parameters<typeof createStage>[2]["trees"];
  let buildings: Parameters<typeof createStage>[2]["buildings"];
  let site: Parameters<typeof createStage>[2]["site"];
  let figure: Parameters<typeof createStage>[2]["figure"];
  let drawn: Parameters<typeof createStage>[2]["drawn"];
  let summary: HTMLElement | null = null;
  /** A dungeon part's style's light everywhere, for the Underground light. */
  let dungeonAmbient: [number, number, number] | undefined;

  if (asset.folder === "materials") {
    ground = content.materials.find((material) => material.id === asset.id)!;
    if (grassOn) grass = ground.grass;
  } else if (asset.folder === "grass") {
    ground = groundMaterial(content, asset);
    // The kind as the material that grows it grows it, or as a plain green meadow of it.
    const spec = ground.grass.find((entry) => entry.kind === asset.id) ?? content.materials.flatMap((m) => m.grass).find((entry) => entry.kind === asset.id);
    grass = [{ kind: asset.id, density: spec?.density ?? 1.2, color: spec?.color ?? [0.36, 0.5, 0.22] }];
    // Everything else the ground grows too, if asked for - the kind among its neighbours.
    if (grassOn) grass.push(...ground.grass.filter((entry) => entry.kind !== asset.id));
  } else if (asset.folder === "buildings") {
    ground = groundMaterial(content, asset);
    if (grassOn) grass = ground.grass;
    const def = content.buildings.find((building) => building.id === asset.id)!;
    const chosen = options.variant === "all" ? Array.from({ length: BUILDING_VARIANTS }, (_, i) => i) : [Math.min(BUILDING_VARIANTS - 1, Number(options.variant) || 0)];
    buildings = chosen.map((variant) => cutOpen(generateBuilding(def, seed, variant, options.lod === "far")));
  } else if (asset.folder === "features") {
    ground = groundMaterial(content, asset);
    if (grassOn) grass = ground.grass;
    const kind = content.featureKinds.find((k) => k.id === asset.id)!;
    const variant = options.variant === "all" ? 0 : Math.min(BUILDING_VARIANTS - 1, Number(options.variant) || 0);
    const far = options.lod === "far";
    setStatus("Laying it out");
    await nextPaint();
    const built = buildFeaturePreview(kind, content, seed, variant, far, heightFunction(options.shape as GroundShape), ground.id);
    lastFeature = built;
    if (!built) {
      showMode("none");
      setStatus(`No preview for a ${kind.type} yet - only compounds. The JSON checks out.`);
      return;
    }
    // `wood=edge`: only the wood's edge round its clearing - so a big feature's shot is not taken
    // through the trees between it and the camera; `wood=off`: none (open ground - a meadow's farm).
    const edge = (list: typeof built.trees): typeof built.trees => (options.wood === "off" ? list.filter((tree) => built.planted.includes(tree)) : options.wood === "edge" ? list.filter((tree) => Math.hypot(tree.x, tree.z) < built.woodEdge) : list);
    site = { size: built.size, heightAt: built.heightAt, placed: built.placed, ground: built.ground, trees: edge(built.trees), farTrees: edge(built.farTrees), far, pads: options.pads === "on" ? built.pads : undefined };
  } else if (isCharacterFolder(asset.folder)) {
    ground = groundMaterial(content, asset);
    if (grassOn) grass = ground.grass;
    const inputs = characterInputs(asset);
    if (!inputs) return;
    setStatus("Painting");
    await nextPaint();
    if (view.id === "gallery") {
      // Every named animation at once, on the race chosen, a row a group: weapons, magic, everyday.
      const painted = await paintedBody(inputs.race, inputs.gear, seed, inputs.options);
      if (token !== previewToken) return;
      const order = [...inputs.options.clips.values()].sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) || a.name.localeCompare(b.name));
      const columns = 6;
      const across = 1.5;
      const back = 2.3;
      const rows = Math.ceil(order.length / columns);
      const figures = order.map((clip, i) => {
        const column = i % columns;
        const row = Math.floor(i / columns);
        return figureFor(inputs.race, painted, { ...inputs.options, animation: `clip.${clip.id}`, speed: 0 }, (column - (columns - 1) / 2) * across, -row * back);
      });
      figure = (scene, shadows, height) => {
        let tallest = 0;
        for (const f of figures) tallest = Math.max(tallest, f(scene, shadows, height).height);
        return { width: across * columns, height: tallest + rows * 0.4 };
      };
      // Which is which: row by row from the front, left to right as the camera first looks.
      summary = document.createElement("div");
      const title = document.createElement("h3");
      title.textContent = "Animations, front row first, left to right";
      const table = document.createElement("table");
      for (let r = 0; r < rows; r++) {
        const row = table.insertRow();
        row.insertCell().textContent = `${r + 1}`;
        row.insertCell().textContent = order.slice(r * columns, (r + 1) * columns).map((clip) => clip.name).reverse().join(" · ");
      }
      summary.append(title, table);
    } else if (asset.folder === "weapons") {
      // A family's three tiers side by side, crude to ornate - or every family, a row each.
      const gearDefs = resolveGear(sourcesWithEdit());
      const families = view.id === "armoury" ? [...resolveWeapons(sourcesWithEdit(), []).keys()].sort() : [asset.id];
      const across = 1.1;
      const back = 1.6;
      const held = families.flatMap((family, row) => WEAPON_TIERS.map((tier, column) => ({ family, tier, row, column, weapon: weaponWorn(gearDefs, `${family}.${tier}`) })));
      const painted = await Promise.all(held.map((entry) => paintedBody(inputs.race, inputs.gear, seed, { ...inputs.options, gear: [...inputs.options.gear, ...(entry.weapon ? [entry.weapon] : [])] })));
      if (token !== previewToken) return;
      // Left to right as the camera first looks: crude, standard, ornate.
      const figures = held.map((entry, i) => figureFor(inputs.race, painted[i], inputs.options, (1 - entry.column) * across, -entry.row * back));
      setShotNames(held.map((entry) => `${entry.family} ${entry.tier}`));
      figure = (scene, shadows, height) => {
        let tallest = 0;
        for (const f of figures) tallest = Math.max(tallest, f(scene, shadows, height).height);
        return { width: across * WEAPON_TIERS.length, height: tallest + families.length * 0.3 };
      };
      summary = document.createElement("div");
      const table = document.createElement("table");
      for (const [row, family] of families.entries()) {
        const line = table.insertRow();
        line.insertCell().textContent = `${row + 1}`;
        line.insertCell().textContent = family;
        line.insertCell().textContent = WEAPON_TIERS.map((tier) => {
          const i = held.findIndex((entry) => entry.family === family && entry.tier === tier);
          return `${tier} ${painted[i].body.triangles} triangles`;
        }).join(" · ");
      }
      summary.append(table);
    } else if (view.id === "lineup") {
      // Every race side by side, shortest first, in the same outfit, pose and animation.
      const races = [...resolveRaces(sourcesWithEdit()).values()];
      const painted = await Promise.all(races.map((race) => paintedBody(race, inputs.gear, seed, inputs.options)));
      if (token !== previewToken) return;
      const order = races.map((race, i) => ({ race, painted: painted[i], tall: Math.max(...painted[i].body.positions.filter((_, k) => k % 3 === 1)) })).sort((a, b) => a.tall - b.tall);
      const gap = 1.1;
      const figures = order.map((entry, i) => figureFor(entry.race, entry.painted, inputs.options, (i - (order.length - 1) / 2) * gap));
      figure = (scene, shadows, height) => {
        let tallest = 0;
        for (const f of figures) tallest = Math.max(tallest, f(scene, shadows, height).height);
        return { width: gap * order.length, height: tallest };
      };
      // One line a race: its height and triangles.
      summary = document.createElement("div");
      const table = document.createElement("table");
      for (const entry of order) {
        const row = table.insertRow();
        row.insertCell().textContent = entry.race.name;
        row.insertCell().textContent = `${entry.tall.toFixed(2)} m`;
        row.insertCell().textContent = `${entry.painted.body.triangles} triangles`;
      }
      summary.append(table);
    } else {
      const painted = await paintedBody(inputs.race, inputs.gear, seed, inputs.options);
      if (token !== previewToken) return;
      figure = figureFor(inputs.race, painted, inputs.options);
      summary = painted.summary;
    }
  } else if (asset.folder === "beasts") {
    ground = groundMaterial(content, asset);
    if (grassOn) grass = ground.grass;
    const plans = beastPlansNow();
    const beastWith = beastOptions();
    setStatus("Making");
    await nextPaint();
    const defs = view.id === "lineup" ? [...plans.values()] : [plans.get(asset.id)!];
    const count = view.id === "lineup" ? 1 : Math.max(1, Number(options.herd) || 1);
    // Side on to the camera, nose to tail in a line: a herd's seeds, or every plan.
    const made = defs.flatMap((def) => Array.from({ length: count }, (_, i) => makeBeastFor(def, { ...beastWith, variant: def.variants.has(beastWith.variant) ? beastWith.variant : "" }, seed + i)));
    if (token !== previewToken) return;
    const lengths = made.map((m) => m.body.length * m.body.size + 0.6);
    const total = lengths.reduce((sum, l) => sum + l, 0);
    let x = -total / 2;
    const figures = made.map((m, i) => {
      x += lengths[i];
      return beastFigure(m, beastWith, x - lengths[i] / 2, 0);
    });
    figure = together(figures, total);
    setShotNames(made.map((_, i) => `${defs[Math.floor(i / count)].id} ${seed + (i % count)}`));
    summary = beastSummary(view.id === "lineup" ? made.map(beastFacts) : [beastFacts(made[0])]);
  } else if (asset.folder === "dungeonParts") {
    // One part on its own, as a dungeon draws it: its faces, its torches lit (DUNGEONS.md).
    ground = groundMaterial(content, asset);
    const dungeons = resolveDungeons(sourcesWithEdit());
    const part = dungeons.parts.get(asset.id)!;
    // `dstyle=mine` draws it in another style that uses it (the mine's cave parts, dressed as a mine).
    const styleId = new URLSearchParams(location.search).get("dstyle");
    const style = (styleId ? dungeons.styles.get(styleId) : undefined) ?? [...dungeons.styles.values()].find((st) => [st.parts, st.entrances, st.bosses, st.caps, st.doorways].some((list) => list.includes(part))) ?? [...dungeons.styles.values()][0];
    const frame = { x: 0, z: 0, yaw: 0 };
    const layout = { style: style.id, size: "", seed, attempt: 0, minimal: false, parts: [{ part, x: 0, y: 0, z: 0, yaw: 0, bounds: part.bounds, box: part.bounds, entry: -1, parent: -1, role: "room" as const }], joins: [], boss: -1, lock: -1, key: -1, failures: [], frame };
    if (style.builder === "field") {
      // A cave's part: its rock meshed on its own (its ways open past its sockets), every light spot lit.
      const facts = document.createElement("p");
      facts.textContent = `${part.id}: ${part.field?.length ?? 0} shapes, ${part.sockets.length} sockets, ${part.paths.length} walk lines (style ${style.id}, ${Math.round(style.light.lit * 100)}% of light spots lit in a cave; all of them here).`;
      drawn = caveDrawn(layout, { ...style, light: { ...style.light, lit: 1 } }, content, seed, (more) => (facts.textContent += ` ${more}.`));
      const { by } = caveOffset(layout);
      spotLabels = Object.entries(SPOT_KINDS).flatMap(([key, kind]) => (part.spots[key] ?? []).map((p, i): SpotLabel => ({ at: [p.x + by[0], p.y + by[1], p.z + by[2]], text: (part.spots[key]?.length ?? 0) > 1 ? `${kind.text} ${i + 1}` : kind.text, color: kind.color })));
      dungeonAmbient = style.light.ambient;
      summary = document.createElement("div");
      summary.append(facts);
    } else {
      // Every light spot lit, not the style's share of them: each torch is seen where it hangs. Its
      // barrel vault, if it may have one, as the seed rolls it - or `vault=barrel` / `vault=flat`.
      const vault = new URLSearchParams(location.search).get("vault");
      const barrels = vault === "barrel" ? 1 : vault === "flat" ? 0 : style.barrels;
      const built = buildPartModel(layout, 0, { ...style, barrels, light: { ...style.light, lit: 1 } }, content.props.find((prop) => prop.id === style.light.fixture), (id) => content.props.find((prop) => prop.id === id));
      // Its outside too, where it has one (an entrance's house), in the same place.
      let shown = built.model;
      if (built.exterior) {
        const merged = new ModelBuilder();
        merged.append(built.model, 0, 0, 0, 0, 1);
        merged.append(built.exterior, 0, 0, 0, 0, 1);
        shown = merged.finish({ x: 0, z: 0 });
      }
      buildings = [shown];
      // Its spots labelled: where its creatures, its boss, its chest and its quest objects stand.
      spotLabels = Object.entries(SPOT_KINDS).flatMap(([key, kind]) => (part.spots[key] ?? []).map((p, i): SpotLabel => ({ at: [p.x, p.y, p.z], text: (part.spots[key]?.length ?? 0) > 1 ? `${kind.text} ${i + 1}` : kind.text, color: kind.color })));
      dungeonAmbient = style.light.ambient;
      if (buildings[0].indices.length === 0) {
        setStatus(`${part.id} has no faces to draw: nothing of it is seen from inside`);
        return;
      }
      summary = document.createElement("div");
      const facts = document.createElement("p");
      facts.textContent = `${part.id}: ${part.shapes.length} colliders, ${part.sockets.length} sockets, ${buildings[0].indices.length / 3} triangles, ${buildings[0].lights?.length ?? 0} torches (style ${style.id}, ${Math.round(style.light.lit * 100)}% of light spots lit in a dungeon; all of them here). Light: Underground shows it as a dungeon does; walls facing away from the camera are not drawn, so it can be seen into from outside.`;
      summary.append(facts);
    }
  } else if (asset.folder === "dungeonStyles") {
    // A whole dungeon of the style, generated under a made-up hill from the seed, every part drawn
    // and lit as in the game - in one model, its light baked here at once (a few seconds).
    ground = groundMaterial(content, asset);
    const dungeons = resolveDungeons(sourcesWithEdit());
    const style = dungeons.styles.get(asset.id)!;
    const size = style.sizes[options.dsize] ? options.dsize : Object.keys(style.sizes)[0];
    const hill = testGround("hill");
    setStatus("Laying out the dungeon");
    await nextPaint();
    const layout = generateLayout(dungeons, style.id, size, seed, testSite(hill), asDungeonGround(hill));
    if (style.builder === "field") {
      // A whole cave: its rock as the game builds it, standing on the grid, seen into from outside.
      const rooms = layout.parts.filter((p) => p.role === "room" || p.role === "boss").length;
      const facts = document.createElement("p");
      facts.textContent = `${style.name}, ${size}, seed ${seed}: ${layout.parts.length} parts (${rooms} rooms)${layout.minimal ? " - the minimal layout" : ""}. Change the seed for another.`;
      drawn = caveDrawn(layout, style, content, seed, (more) => (facts.textContent += ` ${more}.`));
      dungeonAmbient = style.light.ambient;
      summary = document.createElement("div");
      summary.append(facts);
    } else {
      const fixture = content.props.find((prop) => prop.id === style.light.fixture);
      const whole = new ModelBuilder();
      // Built in the layout's frame: the entrance's door at the origin, the dungeon running in along
      // -z, standing on the grid - seen from above, its vaults' tops are not drawn, so it is a plan.
      const lowest = Math.min(...layout.parts.map((p) => p.box.min.y));
      for (let i = 0; i < layout.parts.length; i++) whole.append(buildPartModel(layout, i, style, fixture, (id) => content.props.find((prop) => prop.id === id)).model, 0, -lowest, 0, 0, 1);
      buildings = [whole.finish({ x: 0, z: 0 })];
      dungeonAmbient = style.light.ambient;
      summary = document.createElement("div");
      const facts = document.createElement("p");
      const rooms = layout.parts.filter((p) => p.role === "room" || p.role === "boss").length;
      facts.textContent = `${style.name}, ${size}, seed ${seed}: ${layout.parts.length} parts (${rooms} rooms, ${layout.parts.filter((p) => p.role === "doorway").length} doorways), ${layout.joins.filter((j) => j.loop).length} loops, ${buildings[0].indices.length / 3} triangles, ${buildings[0].lights?.length ?? 0} torches${layout.minimal ? " - the minimal layout" : ""}. It stands on the grid, the entrance at the origin; change the seed for another.`;
      summary.append(facts);
    }
  } else if (asset.folder === "props") {
    ground = groundMaterial(content, asset);
    if (grassOn) grass = ground.grass;
    const def = content.props.find((prop) => prop.id === asset.id)!;
    const chosen = options.variant === "all" ? Array.from({ length: BUILDING_VARIANTS }, (_, i) => i) : [Math.min(BUILDING_VARIANTS - 1, Number(options.variant) || 0)];
    buildings = chosen.map((variant) => generateProp(def, seed, variant, options.lod === "far"));
  } else if (asset.folder === "propGroups") {
    // A group as a compound sets it down: each variant a fresh roll of its members' chances, turns
    // and models, standing on level ground; "All" lays them out in a row.
    ground = groundMaterial(content, asset);
    if (grassOn) grass = ground.grass;
    const group = content.propGroups.find((g) => g.id === asset.id)!;
    const chosen = options.variant === "all" ? Array.from({ length: BUILDING_VARIANTS }, (_, i) => i) : [Math.min(BUILDING_VARIANTS - 1, Number(options.variant) || 0)];
    const far = options.lod === "far";
    const rolls = chosen.map((variant) => arrangeGroup(group, seed, mulberry32(deriveSeed(seed, 0x6a0d + variant))));
    const gap = 1.5;
    const span = rolls.reduce((sum, a) => sum + Math.max(2, a.reach * 2) + gap, 0);
    let cursor = -span / 2;
    const placed: NonNullable<typeof site>["placed"] = [];
    for (const arranged of rolls) {
      const width = Math.max(2, arranged.reach * 2);
      const middle = cursor + width / 2;
      cursor += width + gap;
      const heights = new Map<object, number>();
      for (const member of arranged.members) {
        const y = member.on ? (heights.get(member.on) ?? 0) + member.lift : 0;
        heights.set(member, y);
        placed.push({ x: middle + member.x, y, z: member.z, frontX: member.frontX, frontZ: member.frontZ, model: generateProp(member.prop, seed, member.variant, far) });
      }
    }
    site = { size: Math.max(8, span * 1.1), heightAt: () => 0, placed, trees: [], farTrees: [], far };
    summary = document.createElement("div");
    const facts = document.createElement("p");
    facts.textContent = `${group.name}: ${rolls.map((a) => a.members.length).join(", ")} of its ${group.members.length} members stand, one roll each (its front toward you). Change the variant or the seed to roll it again.`;
    summary.append(facts);
  } else if (asset.folder === "buildingParts") {
    ground = groundMaterial(content, asset);
    if (grassOn) grass = ground.grass;
    // On a stretch of wall, looking like the first house that uses it - or, for a part a whole house
    // is handed (a framing, a roof), on that whole house: every variant the menu asks for.
    const part = content.buildingParts.find((p) => p.id === asset.id)!;
    const house = houseUsing(part, content.buildings);
    const variants = options.variant === "all" ? Array.from({ length: BUILDING_VARIANTS }, (_, i) => i) : [Math.min(BUILDING_VARIANTS - 1, Number(options.variant) || 0)];
    buildings = isWholeHousePart(part) && house ? variants.map((variant) => generateBuilding(house, seed, variant, options.lod === "far")) : [buildPartSample(part, house?.house ?? null)];
  } else {
    ground = groundMaterial(content, asset);
    if (grassOn) grass = ground.grass;
    const def = kindOf(content, asset)!;
    const variants = variantCount(def);
    const chosen = options.variant === "all" ? Array.from({ length: variants }, (_, i) => i) : [Math.min(variants - 1, Number(options.variant) || 0)];
    trees = { kinds: [def], specimens: chosen.map((variant) => ({ kind: def.id, variant, scale: 1 })), far: options.lod === "far", colliders: options.colliders === "on" };
  }

  const subject = `${asset.key}|${view.id}`;
  const keepView: CameraView | undefined = stage && stageSubject === subject ? stage.getView() : urlCamera;
  showMode("3d");
  setStatus("Building");
  const built = await createStage(engine, stageCanvas, {
    seed,
    content,
    ground,
    grass,
    shape: options.shape as GroundShape,
    bare: view.id === "model" || view.id === "lineup" || view.id === "gallery" || view.id === "tiers" || view.id === "armoury",
    trees,
    buildings,
    buildingColliders: options.colliders === "on" && (asset.folder === "buildings" || asset.folder === "props" || asset.folder === "features"),
    site,
    figure,
    drawn,
    footprints: options.marks === "on" && asset.folder === "buildings",
    timeHours: timeHours(),
    underground: dungeonAmbient,
    effects: (stageScene, placed) => runPropEffects(sourcesWithEdit(), stageScene, placed),
    lightBiome,
    view: keepView,
    onProgress: (phase) => {
      if (token === previewToken) setStatus(phase);
    },
  });
  if (token !== previewToken) {
    built.dispose();
    return;
  }
  stage?.dispose();
  stage = built;
  if (spotLabels.length > 0) addSpotLabels(built.scene, spotLabels);
  spotLabels = [];
  built.scene.forceWireframe = options.wire === "on";
  setDebugMode(built.scene, options.mode, isSubject);
  stageSubject = subject;
  urlCamera = undefined;
  // The URL follows the camera - written once it settles, not on every frame of a drag.
  let cameraTimer: number | undefined;
  const recordCamera = (): void => {
    cameraParam = formatCamera(built.getView());
    writeUrl();
  };
  built.camera.onViewMatrixChangedObservable.add(() => {
    window.clearTimeout(cameraTimer);
    cameraTimer = window.setTimeout(() => {
      if (stage === built) recordCamera();
    }, 250);
  });
  recordCamera();
  setStatus("");
  if (summary) mapLegend.replaceChildren(summary);
}

/** The last biome area sampled, and what it was sampled from - a view or an option of a view
 *  changing draws it again without sampling it again. */
let biomeArea: { key: string; area: BiomeArea } | null = null;

async function previewBiome(token: number, asset: Asset, view: ViewDef, content: WorldContent): Promise<void> {
  const extent = Number(options.extent) || 1024;
  const res = Number(options.res) || 257;
  const roll = Number(options.roll) || 0;
  const key = [asset.key, seed, roll, extent, res, editor.value].join("|");
  if (biomeArea?.key !== key) {
    setStatus("Sampling the area");
    await nextPaint();
    const area = sampleBiomeArea(seed, content, asset.id, roll, extent, res);
    if (token !== previewToken) return;
    biomeArea = { key, area };
    // The menus listing its materials follow it.
    renderPreviewBar();
  }
  const area = biomeArea.area;
  const water = options.water === "on";
  let map;
  if (view.id === "height") map = heightView(area);
  else if (view.id === "materials") {
    let colors: Rgb[] | null = null;
    if (options.colors === "natural") {
      setStatus("Baking the materials");
      await nextPaint();
      colors = await Promise.all(
        area.materials.map(async (def) => {
          const baked = await bakedGround(def, seed);
          return applyColorMatrix(materialMatrix(def), baked.layerAverages[0]) as Rgb;
        }),
      );
      if (token !== previewToken) return;
    }
    map = materialsView(area, colors, options.only, water);
  } else if (view.id === "layers") map = layerView(area, options.layer, water);
  else {
    setStatus("Scattering the plants");
    await nextPaint();
    map = plantsView(area, options.plants, water);
  }
  if (token !== previewToken) return;
  const subject = `${asset.key}|${extent}|${res}`;
  showMode("2d");
  textureView.show(map.image, textureSubject === subject);
  textureSubject = subject;
  mapLegend.replaceChildren(map.legend);
  setStatus("");
}

async function preview2d(token: number, asset: Asset, view: ViewDef, content: WorldContent): Promise<void> {
  if (asset.folder === "biomes") return previewBiome(token, asset, view, content);
  if (asset.folder === "beasts") {
    const def = beastPlansNow().get(asset.id)!;
    const made = makeBeastFor(def, beastOptions());
    if (token !== previewToken) return;
    const show = options.beastShow === "cards" && made.painted.cards ? "cards" : "atlas";
    showMode("2d");
    textureView.show(beastAtlasImage(made, show), textureSubject === `${asset.key}|${view.id}|${show}`);
    textureSubject = `${asset.key}|${view.id}|${show}`;
    mapLegend.replaceChildren(beastSummary([beastFacts(made)]));
    setStatus("");
    return;
  }
  const subject = `${asset.key}|${view.id}`;
  setStatus("Baking");
  await nextPaint();
  let image: TextureImage;

  if (isCharacterFolder(asset.folder)) {
    const inputs = characterInputs(asset);
    if (!inputs) return;
    const painted = await paintedBody(inputs.race, inputs.gear, seed, inputs.options.texture === "flat" ? { ...inputs.options, texture: "painted" } : inputs.options);
    const layout = painted.layout!;
    const names = painted.body.regions.map((r) => r.name);
    const parts: AtlasParts = {
      body: painted.body,
      skin: { pixels: painted.pixels!, size: layout.size, uvs: layout.uvs, regionAt: (x, y) => names[layout.texels.region[y * layout.size + x]] ?? "" },
      gear: inputs.options.gear,
    };
    // The skin atlas, or the gear pieces' own textures side by side; the UV layout over either.
    const pieces = options.show === "pieces" ? pieceImage(parts, options.uvs === "on") : null;
    image = pieces ? pieces.image : skinImage(parts, options.uvs === "on");
    if (token !== previewToken) return;
    showMode("2d");
    textureView.show(image, textureSubject === `${subject}|${options.show}`);
    textureSubject = `${subject}|${options.show}`;
    setStatus("");
    const legend = [painted.summary];
    if (options.show === "pieces") {
      const note = document.createElement("div");
      note.textContent = pieces ? pieces.summary.join(" · ") : "No piece of this gear has a texture of its own.";
      legend.push(note);
    }
    mapLegend.replaceChildren(...legend);
    return;
  }

  if (view.id === "texture" || view.id === "bark") {
    let color: Uint8Array;
    let normal: Uint8Array;
    let matrix: ColorMatrix | undefined;
    if (view.id === "texture" && asset.folder === "gearMaterials") {
      const inputs = (() => {
        try {
          return resolveGearMaterials(sourcesWithEdit()).get(asset.id)!;
        } catch (error) {
          if (!(error instanceof ContentError)) throw error;
          showIssues(error.issues.map(formatIssue));
          return null;
        }
      })();
      if (!inputs) {
        setStatus("");
        return;
      }
      const baked = await bakeGearMaterial(seed, inputs);
      color = baked.color;
      normal = baked.normal;
    } else if (view.id === "texture" && asset.folder === "buildingMaterials") {
      const def = content.buildingMaterials.find((m) => m.id === asset.id)!;
      const baked = await bakeBuildingTextures(seed, [def]);
      color = baked.colorBuffer;
      normal = baked.normalBuffer;
    } else if (view.id === "texture") {
      const material = content.materials.find((m) => m.id === asset.id)!;
      const baked = await bakedGround(material, seed);
      color = baked.colorBuffer;
      normal = baked.normalBuffer;
      matrix = materialMatrix(material);
    } else {
      const def = kindOf(content, asset)!;
      const bark = (await bakedBark(def, seed))!;
      color = bark.color;
      normal = bark.normal;
      if (def.shape.model === "boulder") matrix = def.shape.stone.adjust;
    }
    image = surfaceImage(color, normal, TEXTURE_RESOLUTION, options.channel, Number(options.tiles) || 1, matrix, asset.folder === "buildingMaterials" ? "surface" : "ground");
  } else if (view.id === "leaves") {
    const atlas = bakedAtlas(kindOf(content, asset)!, seed)!;
    image = atlasImage(atlas, FOLIAGE_TEXTURE_SIZE, options.channel);
  } else {
    const layer = content.grassKinds.findIndex((kind) => kind.id === asset.id);
    const layerSize = GRASS_TEXTURE_SIZE * GRASS_TEXTURE_SIZE * 4;
    const all = bakeGrassTextures(seed, content.grassKinds);
    const kind = content.grassKinds[layer];
    const stem = content.materials.flatMap((material) => material.grass).find((spec) => spec.kind === asset.id)?.color ?? [0.36, 0.5, 0.22];
    const heads = kind.blades.flowerHeads;
    image = bladeImage(all.slice(layer * layerSize, (layer + 1) * layerSize), GRASS_TEXTURE_SIZE, options.channel, stem, heads?.colors[0] ?? [1, 1, 1], heads?.eye ?? [1, 1, 1]);
  }

  if (token !== previewToken) return;
  showMode("2d");
  textureView.show(image, textureSubject === subject);
  textureSubject = subject;
  setStatus("");
}

/** A baked texture pair as one channel - its colour through `matrix`, the material's colour
 *  adjustment, as the terrain shader draws it. Laid out as `layout` says (see TextureLayout): a
 *  ground's roughness in its colour's alpha and its normal in xyz; a surface's mask in its colour's
 *  alpha, its normal's x and y in red and green (z rebuilt) and its roughness in blue. */
function surfaceImage(color: Uint8Array, normal: Uint8Array, size: number, channel: string, tiles: number, matrix?: ColorMatrix, layout: TextureLayout = "ground"): TextureImage {
  const pixels = new Uint8Array(size * size * 4);
  const surface = layout === "surface";
  const roughnessAt = (o: number): number => (surface ? normal[o + 2] : color[o + 3]);
  const drawn = (o: number): [number, number, number] => {
    const rgb: [number, number, number] = [color[o] / 255, color[o + 1] / 255, color[o + 2] / 255];
    return matrix ? applyColorMatrix(matrix, rgb) : rgb;
  };
  for (let i = 0; i < size * size; i++) {
    const o = i * 4;
    if (channel === "color" && matrix) {
      const [r, g, b] = drawn(o);
      pixels[o] = Math.min(255, r * 255);
      pixels[o + 1] = Math.min(255, g * 255);
      pixels[o + 2] = Math.min(255, b * 255);
    } else if (channel === "roughness" || channel === "height" || channel === "mask") {
      const value = channel === "roughness" ? roughnessAt(o) : channel === "mask" ? color[o + 3] : normal[o + 3];
      pixels[o] = pixels[o + 1] = pixels[o + 2] = value;
    } else if (channel === "normal" && surface) {
      const x = normal[o] / 127.5 - 1;
      const y = normal[o + 1] / 127.5 - 1;
      pixels[o] = normal[o];
      pixels[o + 1] = normal[o + 1];
      pixels[o + 2] = (Math.sqrt(Math.max(0, 1 - x * x - y * y)) * 0.5 + 0.5) * 255;
    } else {
      const source = channel === "normal" ? normal : color;
      pixels[o] = source[o];
      pixels[o + 1] = source[o + 1];
      pixels[o + 2] = source[o + 2];
    }
    pixels[o + 3] = 255;
  }
  const at = (x: number, y: number): number => (y * size + x) * 4;
  const unit = (v: number): string => (v / 255).toFixed(2);
  return {
    width: size,
    height: size,
    pixels,
    tiles,
    describe: (x, y) => {
      const o = at(x, y);
      const [r, g, b] = drawn(o);
      return `rgb ${r.toFixed(2)} ${g.toFixed(2)} ${b.toFixed(2)}  roughness ${unit(roughnessAt(o))}  height ${unit(normal[o + 3])}${surface ? `  mask ${unit(color[o + 3])}` : ""}`;
    },
  };
}

/**
 * A grass kind's blade texture. It holds no colour of its own - R is shading, G a petal mask, A the
 * cut-out (see grassTextures.ts) - so "color" composes it as the grass shader does, with a tint a
 * material grows it in and its first petal colour. Turned upright: the root is the texture's first
 * row.
 */
function bladeImage(source: Uint8Array, size: number, channel: string, stem: [number, number, number], petal: [number, number, number], eye: [number, number, number]): TextureImage {
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const o = ((size - 1 - y) * size + x) * 4;
      const d = (y * size + x) * 4;
      const shade = source[o] / 255;
      const petalMask = source[o + 1] / 255;
      const eyeMask = source[o + 2] / 255;
      if (channel === "color") {
        const rootShade = 0.8 + 0.2 * (1 - y / (size - 1));
        for (let c = 0; c < 3; c++) {
          const body = stem[c] * rootShade * (1 - petalMask) + petal[c] * petalMask;
          pixels[d + c] = Math.round(255 * Math.min(1, (body * (1 - eyeMask) + eye[c] * eyeMask) * shade));
        }
        pixels[d + 3] = source[o + 3];
      } else {
        const value = channel === "shading" ? source[o] : channel === "petals" ? source[o + 1] : source[o + 3];
        pixels[d] = pixels[d + 1] = pixels[d + 2] = value;
        pixels[d + 3] = 255;
      }
    }
  }
  const unit = (v: number): string => (v / 255).toFixed(2);
  return {
    width: size,
    height: size,
    pixels,
    tiles: 1,
    describe: (x, y) => {
      const o = ((size - 1 - y) * size + x) * 4;
      return `shading ${unit(source[o])}  petals ${unit(source[o + 1])}  alpha ${unit(source[o + 3])}`;
    },
  };
}

/** A cut-out atlas, as it is or as its alpha. */
function atlasImage(source: Uint8Array, size: number, channel: string): TextureImage {
  const pixels = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const o = i * 4;
    if (channel === "alpha") {
      pixels[o] = pixels[o + 1] = pixels[o + 2] = source[o + 3];
      pixels[o + 3] = 255;
    } else {
      pixels[o] = source[o];
      pixels[o + 1] = source[o + 1];
      pixels[o + 2] = source[o + 2];
      pixels[o + 3] = source[o + 3];
    }
  }
  const unit = (v: number): string => (v / 255).toFixed(2);
  return {
    width: size,
    height: size,
    pixels,
    tiles: 1,
    describe: (x, y) => {
      const o = (y * size + x) * 4;
      return `rgba ${unit(source[o])} ${unit(source[o + 1])} ${unit(source[o + 2])} ${unit(source[o + 3])}`;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Start

async function start(): Promise<void> {
  const wanted = readUrl();
  seedInput.value = String(seed);
  showMode("none");
  setStatus("Loading packs");
  try {
    worldConfig = await fetchWorldConfig(configNameFromUrl());
    sources = await fetchPackSources(undefined, worldConfig);
  } catch (error) {
    showIssues(error instanceof ContentError ? error.issues.map(formatIssue) : [String(error)]);
    setStatus("The packs could not be loaded");
    return;
  }
  assets = listAssets(sources);
  // The menus need content before the first preview has resolved any.
  try {
    lastContent = resolveContent(sources, worldConfig, ALL_DIMENSIONS);
  } catch {
    lastContent = null;
  }
  const first = assets.find((asset) => asset.key === wanted) ?? assets.find((asset) => asset.folder === "materials") ?? assets[0];
  setStatus("");
  // An asset the URL names shows its own tab; otherwise the tab last used.
  if (first && first.key === wanted) assetTab = tabOf(first.folder);
  if (first) selectAsset(first, true);
}

void start();
