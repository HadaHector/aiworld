import type { CellPoint } from "../cells/cellGrid";
import { arrangeGroup, arrangeProp, setDown, type Arranged, type PlacedProp } from "../props/propGroups";
import type { TerrainSampler } from "../terrain/terrainSampler";
import { insidePolygon, type Plot } from "./plots";
import type { House } from "./settlementLayout";
import type { FrontYard } from "./yards";

/**
 * What stands about a settlement's yards: each plot's building's `plot.props`, each in its `front`
 * yard (between street and house) or its `back` (the rest of the plot - see yards.ts), at its kind of
 * spot there - `house`, its back to a wall of the house facing that yard (not before any of its doors);
 * `edge`, its back to the plot's edge (its fence); `open`, anywhere in it, turned any way.
 *
 * Each keeps inside its yard, off its plot's edge, off the house, off the others, off the way from
 * the door to the street and from the plot's gates, and - in the back yard, which is not graded -
 * off ground too steep for it. No level ground is made under them: each stands on the ground as it
 * lies (settlePlacedProps). One that finds no spot in a few tries is left out.
 */

/** A prop keeps this far in from its plot's edge (where a fence may stand), and from its house's
 *  walls - one `house` stands this far out from the wall at its back. */
const EDGE_MARGIN = 0.6;
const HOUSE_MARGIN = 0.25;
/** Kept clear: either side of the way from the door straight out to the street, round a gate past
 *  its posts, and either side of the door along the front wall. */
const PATH_CLEARANCE = 1.3;
const GATE_CLEARANCE = 1.5;
/** Before each door, this far out from it and this far either side of its middle. */
const DOOR_REACH = 2.5;
const DOOR_HALF = 1.3;
/** And off back-yard ground steeper than this across its footprint (rise over run). */
const MAX_SLOPE = 0.3;
const TRIES = 30;

export function placeYardProps(plots: Plot[], houses: House[], yards: FrontYard[], gates: PlacedProp[], seed: number, rng: () => number, sampleTerrain: TerrainSampler): PlacedProp[] {
  const placed: PlacedProp[] = [];
  let group = 0;
  plots.forEach((plot, p) => {
    if (plot.house === null || plot.outline.length < 3) return;
    const house = houses[plot.house];
    const specs = house.building.plot?.props ?? [];
    if (specs.length === 0) return;
    const yard = yards.find((y) => y.plot === p) ?? null;
    const fx = house.frontX;
    const fz = house.frontZ;
    // Along the front wall (as the house's width runs).
    const ax = -fz;
    const az = fx;
    const forward = (x: number, z: number): number => (x - house.x) * fx + (z - house.z) * fz - house.depth / 2;
    const aside = (x: number, z: number): number => (x - house.x) * ax + (z - house.z) * az;
    // Its doors (the front one first), and the way from the front door straight out to the street.
    const doors = house.doors ?? [{ x: house.x + fx * (house.depth / 2), z: house.z + fz * (house.depth / 2), nx: fx, nz: fz }];
    const door = doors[0];
    /** How far out from each door the house's footprint ends. */
    const toEdge = doors.map((d) => {
      const df = (d.x - house.x) * fx + (d.z - house.z) * fz;
      const da = (d.x - house.x) * ax + (d.z - house.z) * az;
      const nf = d.nx * fx + d.nz * fz;
      const na = d.nx * ax + d.nz * az;
      let t = Infinity;
      if (Math.abs(nf) > 0.1) t = Math.min(t, (Math.sign(nf) * house.depth / 2 - df) / nf);
      if (Math.abs(na) > 0.1) t = Math.min(t, (Math.sign(na) * house.width / 2 - da) / na);
      return Math.max(0, Math.min(10, t));
    });
    const street = yard ? { x: door.x + fx * yard.ramp.length, z: door.z + fz * yard.ramp.length } : door;
    const near = gates.filter((g) => Math.hypot(g.x - house.x, g.z - house.z) < 80 && edgeDistance(plot.outline, g.x, g.z) < 1.5);
    const mine: PlacedProp[] = [];

    /** Whether a point of a prop's footprint may stand there, in this yard. */
    const free = (x: number, z: number, front: boolean): boolean => {
      if (!insidePolygon(plot.outline, x, z) || edgeDistance(plot.outline, x, z) < EDGE_MARGIN) return false;
      const f = forward(x, z);
      // In its own yard: in front of the house's front wall, or behind it (beside the house too).
      if (front ? f < HOUSE_MARGIN * 0.5 : f > 0) return false;
      // Off the house itself.
      if (f > -house.depth - HOUSE_MARGIN * 0.5 && f < HOUSE_MARGIN * 0.5 && Math.abs(aside(x, z)) < house.width / 2 + HOUSE_MARGIN * 0.5) return false;
      if (front && segmentDistance(door, street, x, z) < PATH_CLEARANCE) return false;
      // Nothing before a door, front or back - out past the house's footprint (a door may stand
      // back under an arcade or a porch).
      for (const [k, d] of doors.entries()) {
        const out = (x - d.x) * d.nx + (z - d.z) * d.nz;
        const across = Math.abs((x - d.x) * d.nz - (z - d.z) * d.nx);
        if (out > -0.3 && out < toEdge[k] + DOOR_REACH && across < DOOR_HALF) return false;
      }
      for (const g of near) if (Math.hypot(g.x - x, g.z - z) < g.halfWidth + GATE_CLEARANCE) return false;
      return true;
    };

    /** Whether `arranged`, set down at (x, z) facing (ux, uz), fits there. */
    const fits = (arranged: Arranged, x: number, z: number, ux: number, uz: number, front: boolean): boolean => {
      const { cx, cz, hw, hd } = arranged.box;
      const corners: CellPoint[] = [];
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) {
        const mx = cx + sx * hw;
        const mz = cz + sz * hd;
        corners.push({ x: x + uz * mx + ux * mz, z: z - ux * mx + uz * mz });
      }
      if (!corners.every((q) => free(q.x, q.z, front))) return false;
      const middle = corners[4];
      for (const other of mine) if (Math.hypot(other.x - middle.x, other.z - middle.z) < (other.reach + arranged.reach) * 0.85) return false;
      if (!front) {
        const heights = corners.map((q) => sampleTerrain(q.x, q.z).height);
        const across = Math.max(0.5, 2 * Math.max(hw, hd));
        if ((Math.max(...heights) - Math.min(...heights)) / across > MAX_SLOPE) return false;
      }
      return true;
    };

    for (const spec of specs) {
      const count = spec.count[0] + Math.floor(rng() * (spec.count[1] - spec.count[0] + 1));
      const front = spec.yard === "front";
      if (front && !yard) continue;
      for (let n = 0; n < count; n++) {
        if (rng() >= spec.chance) continue;
        const arranged = spec.placed.kind === "prop" ? arrangeProp(spec.placed.prop, seed, rng, true) : arrangeGroup(spec.placed.group, seed, rng);
        if (arranged.members.length === 0) continue;
        for (let t = 0; t < TRIES; t++) {
          const spot = spotFor(spec.at, front, arranged);
          if (!spot || !fits(arranged, spot.x, spot.z, spot.ux, spot.uz, front)) continue;
          const members = setDown(arranged, spot.x, spot.z, spot.ux, spot.uz, group++);
          // Its reach about where its box's middle stands, for keeping the next ones off it.
          const { cx, cz } = arranged.box;
          const middle = { x: spot.x + spot.uz * cx + spot.ux * cz, z: spot.z - spot.ux * cx + spot.uz * cz };
          mine.push({ ...members[0], x: middle.x, z: middle.z, reach: arranged.reach });
          placed.push(...members);
          break;
        }
      }
    }

    /** A spot of kind `at` in this yard to try: where, and which way it faces. */
    function spotFor(at: string, front: boolean, arranged: Arranged): { x: number; z: number; ux: number; uz: number } | null {
      const { cz, hd } = arranged.box;
      if (at === "house") {
        // A wall facing this yard - the front one for the front yard, the back or a side for the back -
        // and a place along it; its back to the wall.
        const walls = front ? ["front"] : ["back", "left", "right"];
        const wall = walls[Math.floor(rng() * walls.length)];
        const out = HOUSE_MARGIN + hd - cz;
        if (wall === "front" || wall === "back") {
          const sign = wall === "front" ? 1 : -1;
          const along = (rng() - 0.5) * house.width;
          const x = house.x + fx * sign * (house.depth / 2 + out) + ax * along;
          const z = house.z + fz * sign * (house.depth / 2 + out) + az * along;
          return { x, z, ux: fx * sign, uz: fz * sign };
        }
        const sign = wall === "left" ? -1 : 1;
        const along = (rng() - 0.5) * house.depth;
        const x = house.x + ax * sign * (house.width / 2 + out) + fx * along;
        const z = house.z + az * sign * (house.width / 2 + out) + fz * along;
        return { x, z, ux: ax * sign, uz: az * sign };
      }
      if (at === "edge") {
        // A point round the plot's edge, and in from it; its back to it.
        const outline = plot.outline;
        const lengths = outline.map((q, i) => Math.hypot(outline[(i + 1) % outline.length].x - q.x, outline[(i + 1) % outline.length].z - q.z));
        let s = rng() * lengths.reduce((a, b) => a + b, 0);
        let i = 0;
        while (i < lengths.length - 1 && s > lengths[i]) s -= lengths[i++];
        const a = outline[i];
        const b = outline[(i + 1) % outline.length];
        const l = Math.max(1e-6, lengths[i]);
        const tx = (b.x - a.x) / l;
        const tz = (b.z - a.z) / l;
        let nx = -tz;
        let nz = tx;
        const px = a.x + tx * s;
        const pz = a.z + tz * s;
        if (!insidePolygon(outline, px + nx, pz + nz)) {
          nx = -nx;
          nz = -nz;
        }
        const inward = EDGE_MARGIN + 0.15 + hd - cz;
        return { x: px + nx * inward, z: pz + nz * inward, ux: nx, uz: nz };
      }
      // Anywhere in the yard: a point in the plot's box, turned any way.
      const xs = plot.outline.map((q) => q.x);
      const zs = plot.outline.map((q) => q.z);
      const x = Math.min(...xs) + rng() * (Math.max(...xs) - Math.min(...xs));
      const z = Math.min(...zs) + rng() * (Math.max(...zs) - Math.min(...zs));
      const turn = rng() * Math.PI * 2;
      return { x, z, ux: Math.cos(turn), uz: Math.sin(turn) };
    }
  });
  return placed;
}

/** Distance from (x, z) to the nearest edge of a polygon. */
function edgeDistance(points: CellPoint[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < points.length; i++) best = Math.min(best, segmentDistance(points[i], points[(i + 1) % points.length], x, z));
  return best;
}

function segmentDistance(a: CellPoint, b: CellPoint, x: number, z: number): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
  return Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
}
