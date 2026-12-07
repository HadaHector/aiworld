/**
 * Dynamic lights (LIGHTS.md, *Outdoors*): the few lights nearest the camera, lighting the ground,
 * grass, trees and rocks - and, for the lights gameplay makes (a fireball, a burning target), houses,
 * props and caves too. No shadows. Picked once a frame on the CPU; the shaders read them through
 * LIT_SHADING_GLSL (litShading.ts, `dynamicLight`).
 *
 * Two kinds of source:
 * - **Placed**: the lights of outdoor props - a campfire, a lantern on a post, a wall torch on its
 *   stand. Houses already have their own lights baked (and the lights of the props by them are
 *   theirs to bake), so placed lights do not light houses or props: only what is not baked.
 * - **Gameplay**: lights an effect carries (a particle effect's `light`), moving with it, which
 *   light everything.
 */

/** How many the shaders' arrays hold: the most the Dynamic lights option can ask for. */
export const MAX_DYNAMIC_LIGHTS = 12;

/** The Dynamic lights option: how many are used. */
export const DYNAMIC_LIGHT_COUNTS = { off: 0, low: 4, high: MAX_DYNAMIC_LIGHTS };

/** Lights further than this from the camera are not considered. */
const RANGE = 90;
/** A light fades out over this many metres as it falls out of the nearest few, so none pops. */
const FADE_BAND = 6;

export interface DynamicLightSource {
  x: number;
  y: number;
  z: number;
  /** Linear colour times strength. */
  r: number;
  g: number;
  b: number;
  radius: number;
  /** A gameplay light (lights houses, props and caves too), not a placed one. */
  gameplay: boolean;
  /** Placed lights flicker a little, each out of step with the others by this. */
  seed?: number;
}

export interface DynamicLights {
  /** Interleaved for the shaders: per light x, y, z, radius. MAX_DYNAMIC_LIGHTS long; changed in place. */
  readonly positions: Float32Array;
  /** Per light r, g, b, gameplay (1 or 0). */
  readonly colors: Float32Array;
  /** How many of the arrays' lights are in use this frame. */
  readonly count: number;
  setLimit: (count: number) => void;
  /** Placed lights, all of them: kept, and searched each frame round the camera. */
  setPlaced: (lights: readonly DynamicLightSource[]) => void;
  /** Where gameplay lights come from: asked each frame. */
  setGameplay: (source: (() => readonly DynamicLightSource[]) | null) => void;
  /** Picks this frame's lights round the camera. `time` in seconds, for the flicker. */
  update: (cameraX: number, cameraY: number, cameraZ: number, time: number) => void;
}

/** Grid cell for the placed lights, metres. */
const CELL = 32;

export function createDynamicLights(): DynamicLights {
  const positions = new Float32Array(MAX_DYNAMIC_LIGHTS * 4);
  const colors = new Float32Array(MAX_DYNAMIC_LIGHTS * 4);
  let count = 0;
  let limit = MAX_DYNAMIC_LIGHTS;
  const grid = new Map<string, DynamicLightSource[]>();
  let gameplay: (() => readonly DynamicLightSource[]) | null = null;
  const candidates: { light: DynamicLightSource; score: number }[] = [];

  function setPlaced(lights: readonly DynamicLightSource[]): void {
    grid.clear();
    for (const light of lights) {
      const key = `${Math.floor(light.x / CELL)},${Math.floor(light.z / CELL)}`;
      const cell = grid.get(key);
      if (cell) cell.push(light);
      else grid.set(key, [light]);
    }
  }

  function consider(light: DynamicLightSource, x: number, y: number, z: number): void {
    // How near the camera is to the light's reach: inside it is best, then by how far outside.
    const distance = Math.hypot(light.x - x, light.y - y, light.z - z);
    if (distance - light.radius > RANGE) return;
    candidates.push({ light, score: distance - light.radius });
  }

  function update(x: number, y: number, z: number, time: number): void {
    candidates.length = 0;
    if (limit > 0) {
      const reach = Math.ceil(RANGE / CELL) + 1;
      const cx = Math.floor(x / CELL);
      const cz = Math.floor(z / CELL);
      for (let i = cx - reach; i <= cx + reach; i++) {
        for (let k = cz - reach; k <= cz + reach; k++) {
          const cell = grid.get(`${i},${k}`);
          if (cell) for (const light of cell) consider(light, x, y, z);
        }
      }
      if (gameplay) for (const light of gameplay()) consider(light, x, y, z);
    }
    candidates.sort((a, b) => a.score - b.score);
    // The first left out sets where the fade ends, so a light slides out as another comes nearer.
    const cutoff = candidates.length > limit ? candidates[limit].score : Infinity;
    count = 0;
    for (let i = 0; i < Math.min(limit, candidates.length); i++) {
      const { light, score } = candidates[i];
      const fade = Math.min(1, (cutoff - score) / FADE_BAND, (RANGE - score) / FADE_BAND);
      if (fade <= 0) continue;
      const flicker = light.seed === undefined ? 1 : 0.88 + 0.07 * Math.sin(time * 7.3 + light.seed) + 0.05 * Math.sin(time * 13.1 + light.seed * 1.7);
      const strength = fade * flicker;
      positions.set([light.x, light.y, light.z, light.radius], count * 4);
      colors.set([light.r * strength, light.g * strength, light.b * strength, light.gameplay ? 1 : 0], count * 4);
      count++;
    }
  }

  return {
    positions,
    colors,
    get count() {
      return count;
    },
    setLimit(next) {
      limit = Math.max(0, Math.min(MAX_DYNAMIC_LIGHTS, next));
    },
    setPlaced,
    setGameplay(source) {
      gameplay = source;
    },
    update,
  };
}
