// How far a point is from the main roads, for placing what comes after them (PLACEMENT.md, *Roads*):
// the lines walked into points every SPACING metres, bucketed, and searched outward ring by ring.
import type { CellPoint } from "../cells/cellGrid";

const SPACING = 15;
const BUCKET = 256;
/** Past this many rings (about 3.5 km) there is no road to speak of. */
const RINGS = 14;

/** The distance from (x, z) to the nearest of the lines, to within SPACING / 2; Infinity with none
 *  in reach. */
export type RoadDistance = (x: number, z: number) => number;

export function createRoadDistance(lines: readonly (readonly CellPoint[])[]): RoadDistance {
  const buckets = new Map<string, CellPoint[]>();
  const add = (x: number, z: number): void => {
    const key = `${Math.floor(x / BUCKET)},${Math.floor(z / BUCKET)}`;
    const list = buckets.get(key);
    if (list) list.push({ x, z });
    else buckets.set(key, [{ x, z }]);
  };
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i];
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / SPACING));
      for (let s = 0; s <= steps; s++) add(a.x + ((b.x - a.x) * s) / steps, a.z + ((b.z - a.z) * s) / steps);
    }
  }
  return (x, z) => {
    const gx = Math.floor(x / BUCKET), gz = Math.floor(z / BUCKET);
    let best = Infinity;
    // A ring's points are at least (ring - 1) buckets off: none further out can beat one nearer than that.
    for (let ring = 0; ring <= RINGS && (ring - 1) * BUCKET < best; ring++) {
      for (let i = -ring; i <= ring; i++) {
        for (let j = -ring; j <= ring; j++) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
          for (const p of buckets.get(`${gx + i},${gz + j}`) ?? []) best = Math.min(best, Math.hypot(p.x - x, p.z - z));
        }
      }
    }
    return best;
  };
}
