import { smoothstep } from "../mathUtils";
import { ROAD_HALF_WIDTH } from "../roads/roadConfig";
import type { BuildingDef } from "../buildings/buildingTypes";
import type { PropDef, Spill } from "../props/propTypes";
import type { CompoundLayout } from "./compound";
import type { FeatureKindDef } from "./featureTypes";
import type { CellPoint } from "../cells/cellGrid";
import type { SettlementLayout } from "../settlements/settlementLayout";
import { polygonGapAny } from "../settlements/yards";

/**
 * The ground a placed prop or building spills over (PropDef.spill, BuildingDef.spill) - sawdust
 * round a sawbuck, chips round a chopping block - painted with its material over everything else
 * there, the feature's own ground and the road included, fading out `reach` metres past its
 * footprint. And a compound's pads' own (its kind's pads.spill) under and round each of its
 * buildings and props - trodden earth - under any of their own.
 */
export interface SpillField {
  /** How far (0-1) a spill covers the ground here and which of `spillMaterials` it is - the
   *  strongest of those reaching it - or null where none does. The result is reused. */
  at(x: number, z: number): { weight: number; material: number } | null;
}

/** Every material a prop or building spills, in a fixed order - props first, then buildings - so
 *  the terrain and the material blend number them alike. */
export function spillMaterials(content: { props: readonly PropDef[]; buildings: readonly BuildingDef[]; featureKinds: readonly FeatureKindDef[] }): string[] {
  const ids: string[] = [];
  const spills = [...content.props, ...content.buildings].map((def) => def.spill);
  for (const kind of content.featureKinds) spills.push(kind.compound?.pads.spill ?? null);
  for (const spill of spills) if (spill && !ids.includes(spill.material)) ids.push(spill.material);
  // And the yards' grounds (a building's plot.ground) after.
  for (const building of content.buildings) {
    for (const material of [building.plot?.ground.front, building.plot?.ground.back]) if (material && !ids.includes(material)) ids.push(material);
  }
  return ids;
}

/** A spill's footprint: a rectangle (x, z its centre, its width along (ux, uz), half extents). */
interface Patch {
  x: number;
  z: number;
  ux: number;
  uz: number;
  hw: number;
  hd: number;
  reach: number;
  material: number;
}

const BUCKET_SIZE = 32;
/** How much of a lane's half width (ROAD_HALF_WIDTH times its widthScale) its painted spill covers
 *  in full - its reach fading it out past that. */
const LANE_PAINT_SHARE = 0.3;
/** How far a spill's edge wanders in and out, as a share of its reach - so it is no drawn line. */
const FRAY = 0.35;

function bucketKey(gx: number, gz: number): number {
  return (gx + 32768) * 65536 + (gz + 32768);
}

/** A smooth value noise, -1..1, about `scale` metres across - for a spill's ragged edge. */
function fray(x: number, z: number, scale: number): number {
  const fx = x / scale;
  const fz = z / scale;
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const tx = fx - ix;
  const tz = fz - iz;
  const hash = (a: number, b: number): number => {
    let h = Math.imul(a, 0x27d4eb2d) ^ Math.imul(b, 0x165667b1);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    return ((h ^ (h >>> 13)) >>> 0) / 0x100000000;
  };
  const sx = tx * tx * (3 - 2 * tx);
  const sz = tz * tz * (3 - 2 * tz);
  const top = hash(ix, iz) + (hash(ix + 1, iz) - hash(ix, iz)) * sx;
  const bottom = hash(ix, iz + 1) + (hash(ix + 1, iz + 1) - hash(ix, iz + 1)) * sx;
  return (top + (bottom - top) * sz) * 2 - 1;
}

/** A plot's yards' ground (its building's plot.ground): its outline, its house's front wall - the line
 *  between its front yard and its back - and the material of each (-1: none). */
interface YardPatch {
  outline: CellPoint[];
  x: number;
  z: number;
  radius: number;
  frontX: number;
  frontZ: number;
  /** Where along (frontX, frontZ) from (x, z) the house's front wall stands. */
  wall: number;
  houseX: number;
  houseZ: number;
  front: number;
  back: number;
}

/** A yard's ground fades out this far past its plot's edge, and from front to back over this much
 *  either side of its house's front wall. */
const YARD_REACH = 1.2;
const YARD_SPLIT = 1;

export function createSpillField(layouts: readonly CompoundLayout[], materials: readonly string[], settlements: readonly SettlementLayout[] = []): SpillField {
  const patches: Patch[] = [];
  const add = (spill: Spill | null, x: number, z: number, frontX: number, frontZ: number, halfWidth: number, halfDepth: number): void => {
    if (!spill) return;
    patches.push({ x, z, ux: frontZ, uz: -frontX, hw: halfWidth, hd: halfDepth, reach: spill.reach, material: materials.indexOf(spill.material) });
  };
  for (const layout of layouts) {
    for (const prop of layout.props) add(prop.prop.spill, prop.x, prop.z, prop.frontX, prop.frontZ, prop.halfWidth, prop.halfDepth);
    for (const house of layout.buildings) add(house.building.spill, house.x, house.z, house.frontX, house.frontZ, house.width / 2, house.depth / 2);
  }
  // The pads' own after - so where both reach in full, a prop's own (sawdust) is what shows.
  for (const layout of layouts) {
    for (const prop of layout.props) if (!prop.on && !prop.bare) add(layout.padSpill, prop.x, prop.z, prop.frontX, prop.frontZ, prop.halfWidth, prop.halfDepth);
    for (const house of layout.buildings) add(layout.padSpill, house.x, house.z, house.frontX, house.frontZ, house.width / 2, house.depth / 2);
    // Its lanes, where it paints them (CompoundLayout.laneSpill): a patch to each stretch, as wide as
    // a road paints its middle.
    const lane = layout.laneSpill;
    if (!lane) continue;
    for (const line of layout.lanes) {
      const half = ROAD_HALF_WIDTH * LANE_PAINT_SHARE * (line.widthScale ?? 1);
      for (let i = 0; i + 1 < line.points.length; i++) {
        const a = line.points[i];
        const b = line.points[i + 1];
        const length = Math.hypot(b.x - a.x, b.z - a.z);
        if (length < 1e-6) continue;
        patches.push({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, ux: (b.x - a.x) / length, uz: (b.z - a.z) / length, hw: length / 2, hd: half, reach: lane.reach, material: materials.indexOf(lane.material) });
      }
    }
  }

  // A settlement's yard props' own (a cabbage strip's tilled soil).
  for (const layout of settlements) for (const prop of layout.yardProps) add(prop.prop.spill, prop.x, prop.z, prop.frontX, prop.frontZ, prop.halfWidth, prop.halfDepth);
  const yards: YardPatch[] = [];
  for (const layout of settlements) {
    for (const plot of layout.plots) {
      if (plot.house === null || plot.outline.length < 3) continue;
      const house = layout.houses[plot.house];
      const ground = house.building.plot?.ground;
      if (!ground || (!ground.front && !ground.back)) continue;
      const cx = plot.outline.reduce((sum, q) => sum + q.x, 0) / plot.outline.length;
      const cz = plot.outline.reduce((sum, q) => sum + q.z, 0) / plot.outline.length;
      yards.push({
        outline: plot.outline,
        x: cx,
        z: cz,
        radius: Math.max(...plot.outline.map((q) => Math.hypot(q.x - cx, q.z - cz))),
        frontX: house.frontX,
        frontZ: house.frontZ,
        wall: house.depth / 2,
        houseX: house.x,
        houseZ: house.z,
        front: ground.front ? materials.indexOf(ground.front) : -1,
        back: ground.back ? materials.indexOf(ground.back) : -1,
      });
    }
  }
  const yardBuckets = new Map<number, YardPatch[]>();
  for (const yard of yards) {
    const extent = yard.radius + YARD_REACH * (1 + FRAY);
    for (let gx = Math.floor((yard.x - extent) / BUCKET_SIZE); gx <= Math.floor((yard.x + extent) / BUCKET_SIZE); gx++) {
      for (let gz = Math.floor((yard.z - extent) / BUCKET_SIZE); gz <= Math.floor((yard.z + extent) / BUCKET_SIZE); gz++) {
        const key = bucketKey(gx, gz);
        const bucket = yardBuckets.get(key);
        if (bucket) bucket.push(yard);
        else yardBuckets.set(key, [yard]);
      }
    }
  }

  const buckets = new Map<number, Patch[]>();
  for (const patch of patches) {
    const extent = Math.hypot(patch.hw, patch.hd) + patch.reach * (1 + FRAY);
    for (let gx = Math.floor((patch.x - extent) / BUCKET_SIZE); gx <= Math.floor((patch.x + extent) / BUCKET_SIZE); gx++) {
      for (let gz = Math.floor((patch.z - extent) / BUCKET_SIZE); gz <= Math.floor((patch.z + extent) / BUCKET_SIZE); gz++) {
        const key = bucketKey(gx, gz);
        const bucket = buckets.get(key);
        if (bucket) bucket.push(patch);
        else buckets.set(key, [patch]);
      }
    }
  }

  const found = { weight: 0, material: 0 };
  return {
    at(x, z) {
      const key = bucketKey(Math.floor(x / BUCKET_SIZE), Math.floor(z / BUCKET_SIZE));
      const bucket = buckets.get(key);
      const yardBucket = yardBuckets.get(key);
      if (!bucket && !yardBucket) return null;
      let best = 0;
      let material = -1;
      // A plot's yards: its own all over, fading out past its edge; its front yard's in front of its
      // house's front wall, its back yard's behind - fading one into the other across it.
      for (const yard of yardBucket ?? []) {
        if (Math.hypot(x - yard.x, z - yard.z) > yard.radius + YARD_REACH * (1 + FRAY)) continue;
        const gap = polygonGapAny(yard.outline, x, z) + fray(x, z, YARD_REACH * 2) * YARD_REACH * FRAY;
        // (A shade under full, so a prop's own spill there shows over it.)
        const cover = (1 - smoothstep(0, YARD_REACH, gap)) * 0.98;
        if (cover <= 0) continue;
        const forward = (x - yard.houseX) * yard.frontX + (z - yard.houseZ) * yard.frontZ - yard.wall;
        const inFront = smoothstep(-YARD_SPLIT, YARD_SPLIT, forward);
        for (const [m, share] of [[yard.front, inFront], [yard.back, 1 - inFront]] as const) {
          const weight = cover * share;
          if (m >= 0 && weight > best) {
            best = weight;
            material = m;
          }
        }
      }
      for (const patch of bucket ?? []) {
        const dx = x - patch.x;
        const dz = z - patch.z;
        const along = Math.abs(dx * patch.ux + dz * patch.uz) - patch.hw;
        const across = Math.abs(-dx * patch.uz + dz * patch.ux) - patch.hd;
        const gap = Math.hypot(Math.max(0, along), Math.max(0, across)) + fray(x, z, patch.reach) * patch.reach * FRAY;
        const weight = 1 - smoothstep(0, patch.reach, gap);
        if (weight > best) {
          best = weight;
          material = patch.material;
        }
      }
      if (best <= 0 || material < 0) return null;
      found.weight = best;
      found.material = material;
      return found;
    },
  };
}
