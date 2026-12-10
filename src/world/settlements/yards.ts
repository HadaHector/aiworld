import type { CellPoint } from "../cells/cellGrid";
import { insidePolygon, type Plot } from "./plots";
import type { House, Street } from "./settlementLayout";

/**
 * A plot's yards (see plots.ts): its front yard - between its street and its house's front wall,
 * the whole plot's width - and its back yard, the rest of it. The front yard is graded from the
 * street up to the house, a ramp from the street's height at the plot to the house's floor (see
 * padField.ts); the back yard keeps its ground as it lies. Each is painted with its building's
 * `plot.ground` (see spill.ts). Props for each will come by the same split.
 */
export interface FrontYard {
  /** The plot (an index into the layout's plots) and its house (into its houses). */
  plot: number;
  house: number;
  /** Its outline: the plot's, cut off at the house's front wall. */
  outline: CellPoint[];
  /** The ramp it is graded to: its height `y0` at (x, z) - at the street - rising to `y1` - the
   *  house's floor - `length` metres on along (ux, uz), toward the house. */
  ramp: { x: number; z: number; ux: number; uz: number; length: number; y0: number; y1: number };
}

/** A polygon cut to the side of a line where a·(p - origin) >= 0 (Sutherland-Hodgman, one edge). */
function clipHalfPlane(points: CellPoint[], ox: number, oz: number, ax: number, az: number): CellPoint[] {
  const side = (p: CellPoint): number => (p.x - ox) * ax + (p.z - oz) * az;
  const out: CellPoint[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const sa = side(a);
    const sb = side(b);
    if (sa >= 0) out.push(a);
    if (sa >= 0 !== sb >= 0) {
      const t = sa / (sa - sb);
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
  }
  return out;
}

/** The height of a street's surface at the point on it nearest (x, z). */
function streetHeight(street: Street, x: number, z: number): { y: number; x: number; z: number } {
  let best = { distance: Infinity, y: street.heights[0], x: street.points[0].x, z: street.points[0].z };
  for (let i = 1; i < street.points.length; i++) {
    const a = street.points[i - 1];
    const b = street.points[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l2 = dx * dx + dz * dz;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const distance = Math.hypot(px - x, pz - z);
    if (distance < best.distance) best = { distance, y: street.heights[i - 1] + (street.heights[i] - street.heights[i - 1]) * t, x: px, z: pz };
  }
  return best;
}

export function frontYards(plots: Plot[], houses: House[], streets: Street[]): FrontYard[] {
  const yards: FrontYard[] = [];
  plots.forEach((plot, p) => {
    if (plot.house === null || plot.outline.length < 3) return;
    const house = houses[plot.house];
    const frontX = house.x + house.frontX * (house.depth / 2);
    const frontZ = house.z + house.frontZ * (house.depth / 2);
    const outline = clipHalfPlane(plot.outline, frontX, frontZ, house.frontX, house.frontZ);
    if (outline.length < 3) return;
    // As far out in front of its house as the yard reaches - its street side.
    const length = Math.max(...outline.map((q) => (q.x - frontX) * house.frontX + (q.z - frontZ) * house.frontZ));
    if (length < 0.5) return;
    const street = streetHeight(streets[plot.street], frontX, frontZ);
    yards.push({
      plot: p,
      house: plot.house,
      outline,
      ramp: { x: frontX + house.frontX * length, z: frontZ + house.frontZ * length, ux: -house.frontX, uz: -house.frontZ, length, y0: street.y, y1: house.y },
    });
  });
  return yards;
}

/** Distance from (x, z) past a polygon's edge - 0 inside it, any polygon (not only a convex one). */
export function polygonGapAny(points: CellPoint[], x: number, z: number): number {
  if (insidePolygon(points, x, z)) return 0;
  let best = Infinity;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const l2 = ex * ex + ez * ez;
    const u = l2 > 0 ? Math.min(1, Math.max(0, ((x - a.x) * ex + (z - a.z) * ez) / l2)) : 0;
    best = Math.min(best, Math.hypot(x - a.x - u * ex, z - a.z - u * ez));
  }
  return best;
}
