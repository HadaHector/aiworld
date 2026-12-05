// A rocky mound raised for a cave mouth or a mine's adit where no natural hillside suits (FEATURES.md,
// *Stand-ins and made ground*): the ground is brought to a hill of one shape - a steep face at the slip,
// the rock over the way in and the cave's first rooms that CAVE_MOUTH asks for - level at the mouth's
// floor in front of it, and blended back into the land round it. A pure edit of the natural height, so a
// site can be judged before it is raised.
import { smoothstep } from "../mathUtils";
import { createWorldOctaveSampler } from "../terrain/noise";
import { ridgedNoise2D } from "../terrain/pipeline/noiseGenerators";

/** Where a mound stands: its slip's foot, its floor, uphill, and how far in front it levels. */
export interface Mound {
  x: number;
  y: number;
  z: number;
  ux: number;
  uz: number;
  /** Level ground in front of the foot, metres (a mine's yard stands on it). */
  apron: number;
}

/** Puts a mound into the terrain; returns what takes it out again (the last raised only). */
export type RaiseMound = (mound: Mound) => () => void;

/** The hill's height over the floor at each distance in from the foot. (Its size is what a lair needs to
 *  lay out under it: at 25 m high and 36 m to a side, none did.) */
const PROFILE: [number, number][] = [[0, 0], [20, 18], [44, 28], [70, 32], [180, 32], [270, 0]];
/** Across: full to here, down to the floor's level by the second. */
const FLANK: [number, number] = [70, 135];
/** The core is the first of those wide in front of the foot, and widens to the second this far in: all
 *  at once, the ground stepped along the line through the foot. */
const WIDEN = 90;
/** The face's foot falls back this much (per metre squared) past the slip's sides, rounding it. */
const ROUND = 0.012;
const ROUND_FROM = 16;
/** Past the core (the apron, the hill and its flanks) the mound blends into the land over this. */
const BLEND = 45;
/** Higher land is cut down only in front of the foot and over the way in (to this far to each side of
 *  it and this far in), giving way to the land as it lay over the third. Elsewhere a mound only raises. */
const CUT_SIDE = 30;
const CUT_IN = 24;
const CUT_FADE = 40;
/** Rough rock: the ridge hills' own noise (borderHills/jagged-ridge.json5), this tall in metres, taken
 *  about its middle so the mound keeps its height on the whole. */
const ROUGH = 16;
const ROUGH_MIDDLE = 0.9;

/** How far along and across a mound reaches from its foot. */
export const MOUND_LENGTH = PROFILE[PROFILE.length - 1][0];
export const MOUND_HALF_WIDTH = FLANK[1];

const rough = ridgedNoise2D(createWorldOctaveSampler(0x6d0f), { octaves: 3, baseFrequency: 0.008, baseAmplitude: 1, persistence: 0.35, lacunarity: 2 }, 0.5);

function profile(d: number): number {
  if (d <= 0) return 0;
  for (let i = 1; i < PROFILE.length; i++) {
    const [d1, h1] = PROFILE[i];
    if (d > d1) continue;
    const [d0, h0] = PROFILE[i - 1];
    return h0 + ((h1 - h0) * (d - d0)) / (d1 - d0);
  }
  return 0;
}

/** The ground at (x, z), `natural` as it lay, with one mound raised. */
export function moundHeight(m: Mound, x: number, z: number, natural: number): number {
  const dx = x - m.x, dz = z - m.z;
  const d = dx * m.ux + dz * m.uz;
  const a = Math.abs(-dx * m.uz + dz * m.ux);
  const outD = Math.max(0, -m.apron - d, d - MOUND_LENGTH);
  const core = FLANK[0] + (FLANK[1] - FLANK[0]) * smoothstep(0, WIDEN, d);
  const outA = Math.max(0, a - core);
  const out = Math.hypot(outD, outA);
  if (out >= BLEND) return natural;
  const back = d - ROUND * Math.max(0, a - ROUND_FROM) ** 2;
  const hill = profile(back) * (1 - smoothstep(FLANK[0], FLANK[1], a));
  // Rough only off the mouth: its slip and the way to it stay as shaped.
  const bumps = (rough(x, z) - ROUGH_MIDDLE) * ROUGH * smoothstep(14, 30, Math.hypot(Math.max(0, d - 22), a)) * smoothstep(2, 10, hill);
  const made = m.y + hill + bumps;
  const shaped = natural + (made - natural) * (1 - smoothstep(0, BLEND, out));
  const fromCut = Math.min(Math.max(0, d), Math.hypot(Math.max(0, a - CUT_SIDE), Math.max(0, d - CUT_IN)));
  return shaped + Math.max(0, natural - shaped) * smoothstep(0, CUT_FADE, fromCut);
}
