import { optionGroup, presetBar, type OptionControl, type OptionSpec, type OptionValue } from "./optionControls";

/**
 * The Graphics tab of the options window: the layout SCALABILITY.md plans - a preset, then Display,
 * World, Lighting and Effects. Every planned option has its row here; what sets it is handed in by
 * id (`GraphicsHandlers`), and a row nobody handles shows greyed out with a "not yet" tag. To light
 * one up, pass its handler - nothing here needs to change. Defaults are the High preset (today's game).
 */

export type GraphicsOptionId =
  | "preset"
  | "resolution"
  | "antialiasing"
  | "frameLimit"
  | "fov"
  | "showFps"
  | "drawDistance"
  | "terrainDetail"
  | "trees"
  | "grass"
  | "objectDetail"
  | "textureQuality"
  | "textureFiltering"
  | "shadows"
  | "ambientOcclusion"
  | "dynamicLights"
  | "particles"
  | "weatherDensity"
  | "flameDistance"
  | "creatureAnimation";

export interface GraphicsHandler<T extends OptionValue = OptionValue> {
  /** What it is set to now. */
  value: T;
  onChange: (value: T) => void;
  /** For a choice: the values that work so far, when not all of them do. */
  available?: string[];
  /** For a slider whose range comes from the code (draw distance). */
  min?: number;
  max?: number;
}

export type GraphicsHandlers = Partial<Record<GraphicsOptionId, GraphicsHandler>>;

export interface GraphicsOptions {
  readonly element: HTMLElement;
  /** The controls by id, to show a value set from elsewhere (a preset, a save) without a call back. */
  readonly controls: Record<GraphicsOptionId, OptionControl>;
  /** Every handled option back to its default. */
  reset: () => void;
}

const LOW_MED_HIGH = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
];
const off = { value: "off", label: "Off" };

type Spec = OptionSpec & { id: GraphicsOptionId };

/** The rows, by group. `value` is the default until a handler gives the real one. */
function layout(): { preset: Spec; groups: [string, Spec[]][] } {
  const slider = (id: GraphicsOptionId, label: string, help: string, min: number, max: number, step: number, def: number, format: (v: number) => string, effect: OptionSpec["effect"] = "live"): Spec => ({ id, kind: "slider", label, help, min, max, step, value: def, default: def, format, effect });
  const choice = (id: GraphicsOptionId, label: string, help: string, choices: { value: string; label: string }[], def: string, effect: OptionSpec["effect"] = "live"): Spec => ({ id, kind: "choice", label, help, choices, value: def, default: def, effect });
  return {
    preset: choice("preset", "Quality preset", "Sets every option below at once. Moving any of them makes it Custom.", [...LOW_MED_HIGH, { value: "custom", label: "Custom" }], "high"),
    groups: [
      [
        "Display",
        [
          slider("resolution", "Render resolution", "How many pixels the world is drawn at; the interface stays sharp. The biggest saving on a slow graphics card.", 50, 100, 5, 100, (v) => `${v}%`),
          choice("antialiasing", "Antialiasing", "Smooths jagged edges. FXAA is cheap; MSAA is sharper and costs more.", [off, { value: "fxaa", label: "FXAA" }, { value: "msaa", label: "MSAA" }], "fxaa"),
          choice("frameLimit", "Frame rate limit", "Caps the frame rate, to keep a laptop cool and its battery longer.", [{ value: "30", label: "30" }, { value: "60", label: "60" }, { value: "unlimited", label: "Unlimited" }], "unlimited"),
          slider("fov", "Field of view", "How wide the camera sees.", 30, 110, 1, 90, (v) => `${v}°`),
          { id: "showFps", kind: "toggle", label: "Show FPS", help: "A small frame counter in the corner of the screen.", value: false, default: false },
        ],
      ],
      [
        "World",
        [
          slider("drawDistance", "Draw distance", "How far the land, trees and buildings are drawn before the haze.", 100, 2000, 10, 800, (v) => `${v} m`, "rebuild"),
          choice("terrainDetail", "Terrain detail", "How far the ground keeps its finest shape.", LOW_MED_HIGH, "medium", "rebuild"),
          choice("trees", "Trees", "Trees and bushes, and how far they keep their full model.", [off, { value: "low", label: "Low" }, { value: "high", label: "High" }], "high", "rebuild"),
          choice("grass", "Grass", "How far grass reaches and how thick it grows.", [off, ...LOW_MED_HIGH], "high", "rebuild"),
          choice("objectDetail", "Object detail", "How far buildings and props keep their detail before they fade.", LOW_MED_HIGH, "high"),
          choice("textureQuality", "Texture quality", "How sharp surfaces are up close. The main use of graphics memory.", LOW_MED_HIGH, "medium", "restart"),
          choice("textureFiltering", "Texture filtering", "How sharp the ground stays at a slant, far ahead of you.", [{ value: "trilinear", label: "Trilinear" }, { value: "4", label: "4×" }, { value: "8", label: "8×" }, { value: "16", label: "16×" }], "8"),
        ],
      ],
      [
        "Lighting",
        [
          choice("shadows", "Shadows", "How sharp shadows are and how far they reach.", [off, ...LOW_MED_HIGH], "high", "rebuild"),
          choice("ambientOcclusion", "Ambient occlusion", "Soft shade in creases and where things meet the ground. Low is cheaper and a little noisier.", [off, { value: "low", label: "Low" }, { value: "high", label: "High" }], "high"),
          choice("dynamicLights", "Dynamic lights", "How many moving lights - torches, spells - light the world at once.", [off, { value: "low", label: "Low" }, { value: "high", label: "High" }], "high", "rebuild"),
        ],
      ],
      [
        "Effects",
        [
          choice("particles", "Particles", "How many sparks, smoke and spell effects are shown, other players' included.", LOW_MED_HIGH, "high"),
          choice("weatherDensity", "Weather density", "How thick rain, snow and falling leaves are.", LOW_MED_HIGH, "high", "rebuild"),
          slider("flameDistance", "Flame distance", "How far away torches and fires on props still flicker.", 10, 80, 5, 45, (v) => `${v} m`),
          choice("creatureAnimation", "Creature animation", "How far creatures move smoothly; further off they animate at half rate.", [{ value: "low", label: "Low" }, { value: "high", label: "High" }], "high"),
        ],
      ],
    ],
  };
}

/** Builds the Graphics tab's content with whatever handlers exist so far. */
export function createGraphicsOptions(handlers: GraphicsHandlers): GraphicsOptions {
  const element = document.createElement("div");
  element.style.cssText = "display: flex; flex-direction: column;";
  const controls = {} as Record<GraphicsOptionId, OptionControl>;
  const withHandler = (spec: Spec): OptionSpec => {
    const handler = handlers[spec.id];
    if (!handler) return spec;
    const merged = { ...spec, value: handler.value, onChange: handler.onChange } as OptionSpec;
    if (merged.kind === "choice" && handler.available) merged.available = handler.available;
    if (merged.kind === "slider") {
      if (handler.min !== undefined) merged.min = handler.min;
      if (handler.max !== undefined) merged.max = handler.max;
    }
    return merged;
  };
  const { preset, groups } = layout();
  controls.preset = presetBar(withHandler(preset) as Omit<Extract<OptionSpec, { kind: "choice" }>, "kind">);
  element.appendChild(controls.preset.element);
  for (const [title, specs] of groups) {
    const built = optionGroup(element, title, specs.map(withHandler));
    specs.forEach((spec, i) => (controls[spec.id] = built[i]));
  }
  return {
    element,
    controls,
    reset() {
      for (const c of Object.values(controls)) c.reset();
    },
  };
}
