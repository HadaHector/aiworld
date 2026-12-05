// Dried-up tributaries (WATER.md, *Dry side valleys*): narrow valleys climbing from a river's banks into
// the land, with no water in them - so they may be far steeper and far shorter than a river. Each is a
// line walked uphill from the river with a bed that only rises; the ground is cut down to it and never
// raised. Only for worlds whose rivers run at their own level (riverLevels.ts).
import { createNoise2D } from "simplex-noise";
import { deriveSeed, mulberry32 } from "../../rng";
import { lerp, smoothstep } from "../../mathUtils";
import type { RiverProfile } from "./riverLevels";
import {
  DRY_VALLEY_SALT,
  DRY_VALLEY_SPACING,
  DRY_VALLEY_LENGTH,
  DRY_VALLEY_MIN_LENGTH,
  DRY_VALLEY_STEP,
  DRY_VALLEY_MAX_FALL,
  DRY_VALLEY_DEPTH,
  DRY_VALLEY_MAX_CUT,
  DRY_VALLEY_BED_HALF_WIDTH,
  DRY_VALLEY_SIDE_SLOPE,
  DRY_VALLEY_REACH,
  DRY_VALLEY_APART,
} from "./riverConfig";

/** What a valley's walk reads of the ground it crosses: its height, and whether it may go there. */
export interface DryGround {
  height: number;
  /** Dry land clear of lakes and the coast. */
  open: boolean;
}

export interface DryValley {
  x: number[];
  z: number[];
  /** The bed's height at each point: never falling away from the river. */
  bed: number[];
}

export interface DryValleys {
  valleys: DryValley[];
  /** The ground at (x, z), `ground` as it lay, with the valleys cut into it. */
  carve(x: number, z: number, ground: number): number;
}

/** The side of a cell of the index, metres: at least a valley's reach and a step. */
const INDEX_CELL = 64;

export function createDryValleys(seed: number, rivers: readonly RiverProfile[], sample: (x: number, z: number) => DryGround): DryValleys {
  const rng = mulberry32(deriveSeed(seed, DRY_VALLEY_SALT));
  const wander = createNoise2D(mulberry32(deriveSeed(seed, DRY_VALLEY_SALT + 1)));
  const valleys: DryValley[] = [];
  // Each segment (valley, its first point) in every cell its reach touches.
  const index = new Map<string, [number, number][]>();

  const nearRiver = (x: number, z: number, margin: number): boolean =>
    rivers.some((r) => {
      for (let i = 0; i < r.x.length; i++) if (Math.hypot(r.x[i] - x, r.z[i] - z) < r.reach[i] + margin) return true;
      return false;
    });
  const nearValley = (x: number, z: number): boolean =>
    valleys.some((v) => v.x.some((vx, i) => Math.hypot(vx - x, v.z[i] - z) < DRY_VALLEY_APART));

  rivers.forEach((river) => {
    const count = river.x.length;
    const step = river.length / (count - 1);
    // Along each bank on its own, so the two sides do not pair up.
    for (const side of [-1, 1]) {
      for (let s = rng() * DRY_VALLEY_SPACING; s < river.length; s += DRY_VALLEY_SPACING * (0.5 + rng())) {
        const i = Math.max(1, Math.min(count - 2, Math.round(s / step)));
        const tl = Math.hypot(river.x[i + 1] - river.x[i - 1], river.z[i + 1] - river.z[i - 1]) || 1;
        // Up the river (toward the source), and out from this bank: it joins at a slant, as streams do.
        const upX = (river.x[i + 1] - river.x[i - 1]) / tl, upZ = (river.z[i + 1] - river.z[i - 1]) / tl;
        const outX = -upZ * side, outZ = upX * side;
        let hx = outX + upX * 0.7, hz = outZ + upZ * 0.7;
        const hl = Math.hypot(hx, hz);
        hx /= hl;
        hz /= hl;
        // The way it set out: it never turns further than a right angle or so from this, or it curls back.
        const startX = hx, startZ = hz;
        const length = lerp(DRY_VALLEY_LENGTH[0], DRY_VALLEY_LENGTH[1], rng());
        const lane = rng() * 100;
        let x = river.x[i] + outX * river.halfWidth[i], z = river.z[i] + outZ * river.halfWidth[i];
        // As high as a firm bank (bridges.ts): lower, and a bridge nearby reaches on over the dry mouth.
        let bed = river.level[i] + 1.6;
        const valley: DryValley = { x: [x], z: [z], bed: [bed] };
        // The stretch across its own river's banks, where it may not be turned away by it.
        const clear = (river.reach[i] - river.halfWidth[i] + 15) * 1.7 + DRY_VALLEY_STEP;
        for (let travelled = DRY_VALLEY_STEP; travelled <= length; travelled += DRY_VALLEY_STEP) {
          // On, bent a little uphill and by its own wandering.
          const gx = sample(x + 16, z).height - sample(x - 16, z).height;
          const gz = sample(x, z + 16).height - sample(x, z - 16).height;
          const g = Math.hypot(gx, gz);
          const turn = wander(travelled / 90, lane) * 0.55;
          let dx = hx * Math.cos(turn) - hz * Math.sin(turn), dz = hx * Math.sin(turn) + hz * Math.cos(turn);
          if (g > 1 && travelled > clear) {
            dx += (gx / g) * 0.35;
            dz += (gz / g) * 0.35;
          }
          const dl = Math.hypot(dx, dz) || 1;
          if ((dx * startX + dz * startZ) / dl > 0.35) {
            hx = dx / dl;
            hz = dz / dl;
          }
          x += hx * DRY_VALLEY_STEP;
          z += hz * DRY_VALLEY_STEP;
          const here = sample(x, z);
          if ((travelled > clear && (!here.open || nearRiver(x, z, 15))) || nearValley(x, z)) break;
          // Under the ground by its depth, shallowing to its head - as far as a bed that only rises,
          // and no faster than it may, allows.
          const depth = DRY_VALLEY_DEPTH * (1 - smoothstep(0.4, 1, travelled / length));
          bed = Math.max(bed, Math.min(here.height - depth, bed + DRY_VALLEY_MAX_FALL * DRY_VALLEY_STEP));
          // Into a hill too steep for it: it ends against the slope rather than slot through it.
          if (here.height - bed > DRY_VALLEY_MAX_CUT && travelled > clear) break;
          valley.x.push(x);
          valley.z.push(z);
          valley.bed.push(bed);
        }
        if ((valley.x.length - 1) * DRY_VALLEY_STEP >= DRY_VALLEY_MIN_LENGTH) valleys.push(valley);
      }
    }
  });

  valleys.forEach((v, n) => {
    for (let i = 0; i + 1 < v.x.length; i++) {
      const x0 = Math.floor((Math.min(v.x[i], v.x[i + 1]) - DRY_VALLEY_REACH) / INDEX_CELL);
      const x1 = Math.floor((Math.max(v.x[i], v.x[i + 1]) + DRY_VALLEY_REACH) / INDEX_CELL);
      const z0 = Math.floor((Math.min(v.z[i], v.z[i + 1]) - DRY_VALLEY_REACH) / INDEX_CELL);
      const z1 = Math.floor((Math.max(v.z[i], v.z[i + 1]) + DRY_VALLEY_REACH) / INDEX_CELL);
      for (let cx = x0; cx <= x1; cx++) {
        for (let cz = z0; cz <= z1; cz++) {
          const key = `${cx},${cz}`;
          let list = index.get(key);
          if (!list) index.set(key, (list = []));
          list.push([n, i]);
        }
      }
    }
  });

  function carve(x: number, z: number, ground: number): number {
    const list = index.get(`${Math.floor(x / INDEX_CELL)},${Math.floor(z / INDEX_CELL)}`);
    if (!list) return ground;
    let carved = ground;
    // A valley at a time (its segments follow one another in the list): the nearest of its segments
    // says how far off it is, and the bed is theirs weighted by nearness. Each cutting on its own, the
    // lower one's round end notched a steep bed at every joint; the nearest's alone would step on the
    // inside of a bend.
    let from = 0;
    while (from < list.length) {
      const n = list[from][0];
      const v = valleys[n];
      let near = Infinity, sum = 0, weights = 0;
      for (; from < list.length && list[from][0] === n; from++) {
        const i = list[from][1];
        const ax = v.x[i], az = v.z[i], vx = v.x[i + 1] - ax, vz = v.z[i + 1] - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
        const d = Math.hypot(x - ax - vx * t, z - az - vz * t);
        near = Math.min(near, d);
        // (To nothing at the reach, so a segment coming into or leaving the list steps nothing.)
        if (d >= DRY_VALLEY_REACH) continue;
        const weight = (1 - d / DRY_VALLEY_REACH) ** 2 / (d ** 4 + 1);
        sum += lerp(v.bed[i], v.bed[i + 1], t) * weight;
        weights += weight;
      }
      if (near >= DRY_VALLEY_REACH) continue;
      const profile = sum / weights + DRY_VALLEY_SIDE_SLOPE * Math.max(0, near - DRY_VALLEY_BED_HALF_WIDTH);
      if (profile >= ground) continue;
      carved = Math.min(carved, ground - (ground - profile) * (1 - smoothstep(DRY_VALLEY_REACH * 0.6, DRY_VALLEY_REACH, near)));
    }
    return carved;
  }

  return { valleys, carve };
}
