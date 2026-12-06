/**
 * The player's graphics options (SCALABILITY.md): what each is set to, the Low / Medium / High presets,
 * and keeping them in localStorage so a reload starts where the player left them. One object for the
 * page: every dimension's view reads and changes the same one (game/dimensionView.ts wires it to the
 * Options window and to the world's setters).
 */

export type Level = "low" | "medium" | "high";
export type PresetId = Level | "custom";

export interface GraphicsSettings {
  preset: PresetId;
  /** Percent of the screen's real pixels the world is drawn at. */
  resolution: number;
  antialiasing: "off" | "fxaa" | "msaa";
  frameLimit: "30" | "60" | "unlimited";
  /** The camera's vertical field of view, degrees. */
  fov: number;
  showFps: boolean;
  /** Metres. */
  drawDistance: number;
  terrainDetail: Level;
  trees: "off" | "low" | "high";
  grass: "off" | Level;
  objectDetail: Level;
  /** Read when a world is built (the next load); High is not offered (see SCALABILITY.md). */
  textureQuality: Level;
  textureFiltering: "trilinear" | "4" | "8" | "16";
  shadows: "off" | Level;
  ambientOcclusion: "off" | "low" | "high";
  dynamicLights: "off" | "low" | "high";
  particles: Level;
  weatherDensity: Level;
  /** Metres. */
  flameDistance: number;
  creatureAnimation: "low" | "high";
}

/** The options a preset sets; the rest (field of view, frame limit, FPS counter, flame distance) are
 *  the player's own and no preset touches them. */
type PresetValues = Omit<GraphicsSettings, "preset" | "fov" | "frameLimit" | "showFps" | "flameDistance">;

/** First guesses, not measurements (SCALABILITY.md, *Presets*). High is the game as it was before
 *  there were options. */
export const PRESETS: Record<Level, PresetValues> = {
  low: {
    resolution: 70,
    antialiasing: "off",
    drawDistance: 400,
    terrainDetail: "low",
    trees: "low",
    grass: "low",
    objectDetail: "low",
    textureQuality: "low",
    textureFiltering: "trilinear",
    shadows: "low",
    ambientOcclusion: "off",
    dynamicLights: "low",
    particles: "low",
    weatherDensity: "low",
    creatureAnimation: "low",
  },
  medium: {
    resolution: 85,
    antialiasing: "fxaa",
    drawDistance: 600,
    terrainDetail: "medium",
    trees: "low",
    grass: "medium",
    objectDetail: "medium",
    textureQuality: "medium",
    textureFiltering: "4",
    shadows: "medium",
    ambientOcclusion: "low",
    dynamicLights: "low",
    particles: "medium",
    weatherDensity: "medium",
    creatureAnimation: "high",
  },
  high: {
    resolution: 100,
    antialiasing: "fxaa",
    drawDistance: 800,
    terrainDetail: "medium",
    trees: "high",
    grass: "high",
    objectDetail: "high",
    textureQuality: "medium",
    textureFiltering: "8",
    shadows: "high",
    ambientOcclusion: "high",
    dynamicLights: "high",
    particles: "high",
    weatherDensity: "high",
    creatureAnimation: "high",
  },
};

export const DEFAULT_GRAPHICS: GraphicsSettings = { preset: "high", ...PRESETS.high, fov: 90, frameLimit: "unlimited", showFps: false, flameDistance: 45 };

const KEY = "aiworld.graphics";

/** Which preset the values are, or custom when they are none of them. */
export function presetOf(settings: GraphicsSettings): PresetId {
  for (const level of ["low", "medium", "high"] as const) {
    const values = PRESETS[level];
    if ((Object.keys(values) as (keyof PresetValues)[]).every((key) => settings[key] === values[key])) return level;
  }
  return "custom";
}

/** Sets every option a preset covers. */
export function applyPreset(settings: GraphicsSettings, level: Level): void {
  Object.assign(settings, PRESETS[level]);
  settings.preset = level;
}

let current: GraphicsSettings | null = null;

/** The page's graphics settings: the saved ones, any option missing or of the wrong kind at its default. */
export function graphicsSettings(): GraphicsSettings {
  if (current) return current;
  const loaded: GraphicsSettings = { ...DEFAULT_GRAPHICS };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Record<string, unknown> | null;
    if (saved && typeof saved === "object") {
      for (const key of Object.keys(DEFAULT_GRAPHICS) as (keyof GraphicsSettings)[]) {
        if (typeof saved[key] === typeof DEFAULT_GRAPHICS[key]) (loaded as unknown as Record<string, unknown>)[key] = saved[key];
      }
    }
  } catch {
    // A broken save is the defaults.
  }
  // High texture quality is not offered (it would bake at 2048 px, past the page's memory).
  if (loaded.textureQuality === "high") loaded.textureQuality = "medium";
  loaded.preset = presetOf(loaded);
  current = loaded;
  return loaded;
}

export function saveGraphicsSettings(): void {
  if (!current) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Storage full or off: the options still hold for this page.
  }
}

/** The share of things drawn by an Off / Low / Medium / High level, for the options that thin out. */
export const SHARE: Record<"off" | Level, number> = { off: 0, low: 0.4, medium: 0.7, high: 1 };
