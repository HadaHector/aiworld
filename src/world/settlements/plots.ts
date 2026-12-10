import type { CellPoint } from "../cells/cellGrid";
import { ROAD_HALF_WIDTH } from "../roads/roadConfig";

/**
 * A settlement's land cut into plots that share their borders (see settlementLayout.ts), the way it
 * would be drawn on paper: along each side of each street a row of plots, back to a line parallel
 * to the street (the row's depth), cut along its length into plots one after another. Where two rows
 * meet at a corner, at a wide angle the line between them halves the angle; at a sharp one the
 * stronger street's row (a main street's, else the street laid first) runs on to the other street
 * and the other row starts behind it. Neighbours along a street share the line between them, rows
 * backing onto each other share the back line, and nothing reaches across another street. Worked on
 * a grid of PLOT_CELL cells, its borders traced as lines afterwards, so a border is one line
 * whoever stands either side of it.
 */

/** The grid the land is cut on, metres. */
export const PLOT_CELL = 1;
/** A plot starts this far past a street's painted edge (roadLayer paints a line to about 5.5 of its
 *  8 units of level ground): right at the street, no strip of nobody's ground between. */
const PLOT_FRONT_SHARE = 5.5 / ROAD_HALF_WIDTH;
const PLOT_FRONT_GAP = 0.3;
/** How far from a line's middle the plots along it start. */
export function plotFront(widthScale: number): number {
  return ROAD_HALF_WIDTH * PLOT_FRONT_SHARE * widthScale + PLOT_FRONT_GAP;
}
/** Two rows meeting at a corner wider than this split it down the middle; at a sharper one the
 *  stronger row runs on to the other street. Degrees. */
const CORNER_SPLIT_ANGLE = 135;
/** How often along the way from a cell to its street another street's surface is looked for. */
const ACROSS_STEP = 2;
/** Lines are measured against simplified to within this, metres. */
const SEGMENT_TOLERANCE = 0.25;
/** Borders are simplified to within this, metres. */
const BORDER_TOLERANCE = 2;
/** A border's corner between two sides both shorter than this, turning more than this (degrees), is a
 *  step of the grid it was cut on, not a corner of the land: taken out (see smoothBorder). */
const BORDER_SPIKE_LENGTH = 5.5;
const BORDER_SPIKE_TURN = 75;
/** Times the plots' cells are passed over taking the plot most of their neighbours are on. */
const MAJORITY_PASSES = 2;

/** A line plots front onto, or keep off: a street (main or side) or a country road. */
export interface PlotLine {
  points: CellPoint[];
  widthScale: number;
  kind: "main" | "side" | "road";
  /** How deep its rows of plots reach past their front: its right side's, then its left's (looking
   *  along the line). A road's are none. */
  depth: [number, number];
  /** Whether it ends at the town's central junction (a main street): its rows carry on past its
   *  end, as if it went straight on, as far as the next main street round the junction - a row
   *  runs on to the street it meets there rather than stopping square to its own end. */
  junction?: boolean;
}

/** A street's side: its line's index times two, plus one for its left (looking along the line). */
export type SideKey = number;

/** A plot as cut: on a street side, from `s0` to `s1` along the street, `depth` back from its front. */
export interface LotPlan {
  key: SideKey;
  s0: number;
  s1: number;
  depth: number;
}

export interface Plot {
  /** The house on it (an index into the layout's houses), or null for a plot left as open ground. */
  house: number | null;
  /** The street it fronts (an index into the layout's streets). */
  street: number;
  /** Its outline, round the plot, simplified. */
  outline: CellPoint[];
  /** Square metres. */
  area: number;
  /** Where it opens onto a street: first onto its own, in front of its house's door; a corner plot
   *  also onto the other street it fronts. */
  entrances: { x: number; z: number; street: number }[];
}

/** What lies across a border from a plot: another plot (its index), or one of these. */
export const OPEN_GROUND = -1;
export const OUTSIDE = -2;
/** A street, as a border's side: STREET_SIDE - its index. */
export const STREET_SIDE = -10;

/** One stretch of border, between two of: plots, a street, open ground, outside - once, whoever it
 *  belongs to, so a fence along it is built once. */
export interface PlotEdge {
  points: CellPoint[];
  sides: [number, number];
}

export interface Territory {
  /** The street side a point's ground belongs to, where along the street and how far back, and the
   *  plot cut on it (or -1). */
  lotAt(x: number, z: number): { key: SideKey; s: number; depth: number; lot: number } | null;
  /** Whether a plot `plan` would hold every one of `points` - their ground is its row's, within its
   *  depth, and no plot cut already has it - and if so how far along the street they reach: off a
   *  bend the back of a house leans past its frontage, and its plot widens to take it in. */
  holds(plan: LotPlan, points: CellPoint[]): { s0: number; s1: number } | null;
  /** Cuts a plot (returns its index among the plots cut). */
  cut(plan: LotPlan): number;
  /** Every plot's ground, its outline and borders - once every plot is cut. `house` and `street`
   *  per plot come from the caller. */
  finish(houses: (number | null)[], doors: (CellPoint | null)[]): { plots: Plot[]; edges: PlotEdge[] };
}

/** A line cut to its segments near the town, each with how far along the whole line it starts. */
interface Segments {
  ax: Float64Array;
  az: Float64Array;
  dx: Float64Array;
  dz: Float64Array;
  lengthSq: Float64Array;
  arc: Float64Array;
  /** Whether a segment is the line's last (past its end is past the line's free end). */
  last: Uint8Array;
}

/** A line's segments that come within `reach` of (cx, cz) - the rest can be nearest to no cell. */
function segmentsNear(full: CellPoint[], cx: number, cz: number, reach: number): Segments {
  const keep: number[] = [];
  // Straight stretches as one segment each: a street is points every few metres, and every cell is
  // measured against every segment. Lengths along it barely change (well under a cell).
  const points = simplify(full, SEGMENT_TOLERANCE);
  const arcs = arcLengths(points);
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lengthSq = dx * dx + dz * dz;
    const u = lengthSq > 0 ? Math.min(1, Math.max(0, ((cx - a.x) * dx + (cz - a.z) * dz) / lengthSq)) : 0;
    if (Math.hypot(a.x + u * dx - cx, a.z + u * dz - cz) <= reach) keep.push(i);
  }
  const out: Segments = {
    ax: new Float64Array(keep.length),
    az: new Float64Array(keep.length),
    dx: new Float64Array(keep.length),
    dz: new Float64Array(keep.length),
    lengthSq: new Float64Array(keep.length),
    arc: new Float64Array(keep.length),
    last: new Uint8Array(keep.length),
  };
  keep.forEach((i, k) => {
    out.ax[k] = points[i].x;
    out.az[k] = points[i].z;
    out.dx[k] = points[i + 1].x - points[i].x;
    out.dz[k] = points[i + 1].z - points[i].z;
    out.lengthSq[k] = out.dx[k] ** 2 + out.dz[k] ** 2;
    out.arc[k] = arcs[i];
    out.last[k] = i === points.length - 2 ? 1 : 0;
  });
  return out;
}

interface Projection {
  /** Past the line's far end (not its start). */
  beyond: boolean;
  d: number;
  s: number;
  left: boolean;
  pastEnd: boolean;
  fx: number;
  fz: number;
}

/** A line's nearest point to (x, z), written into `out`: distance, how far along the line, which
 *  side, whether it is past either end (no ground fronts on that), and the point itself. */
function project(seg: Segments, x: number, z: number, out: Projection): void {
  out.d = Infinity;
  for (let i = 0; i < seg.ax.length; i++) {
    const ax = seg.ax[i];
    const az = seg.az[i];
    const dx = seg.dx[i];
    const dz = seg.dz[i];
    const lengthSq = seg.lengthSq[i];
    const raw = lengthSq > 0 ? ((x - ax) * dx + (z - az) * dz) / lengthSq : 0;
    const u = raw < 0 ? 0 : raw > 1 ? 1 : raw;
    const ex = ax + u * dx - x;
    const ez = az + u * dz - z;
    const d = Math.sqrt(ex * ex + ez * ez);
    if (d < out.d) {
      out.d = d;
      out.s = seg.arc[i] + u * Math.sqrt(lengthSq);
      out.left = dx * (z - az) - dz * (x - ax) > 0;
      out.pastEnd = (seg.last[i] === 1 && raw > 1) || (seg.arc[i] === 0 && raw < 0);
      out.fx = ax + u * dx;
      out.fz = az + u * dz;
      out.beyond = seg.last[i] === 1 && raw > 1;
    }
  }
}

function arcLengths(points: CellPoint[]): number[] {
  const arcs = [0];
  for (let i = 1; i < points.length; i++) arcs.push(arcs[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
  return arcs;
}

/** Whether (x, z) is inside a polygon (even-odd). */
export function insidePolygon(polygon: CellPoint[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

/** Douglas-Peucker, keeping both ends. */
/** A border's corners between two short sides at a sharp turn - a step of a staircase, a tooth of a
 *  comb, where the land split went cell by cell - are taken out (BORDER_SPIKE_*), and it is
 *  simplified again: a fence along it runs straight, not zigzagging. Its ends stay where they are. */
function smoothBorder(raw: CellPoint[]): CellPoint[] {
  let points = simplify(raw, BORDER_TOLERANCE);
  for (let pass = 0; pass < 8; pass++) {
    const kept: CellPoint[] = [points[0]];
    let changed = false;
    for (let i = 1; i < points.length - 1; i++) {
      const a = kept[kept.length - 1];
      const b = points[i];
      const c = points[i + 1];
      const ab = Math.hypot(b.x - a.x, b.z - a.z);
      const bc = Math.hypot(c.x - b.x, c.z - b.z);
      const turn = Math.acos(Math.max(-1, Math.min(1, ((b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z)) / Math.max(1e-9, ab * bc))));
      if (ab < BORDER_SPIKE_LENGTH && bc < BORDER_SPIKE_LENGTH && turn > (BORDER_SPIKE_TURN * Math.PI) / 180) {
        changed = true;
        continue;
      }
      kept.push(b);
    }
    kept.push(points[points.length - 1]);
    points = simplify(kept, BORDER_TOLERANCE);
    if (!changed) break;
  }
  return points;
}

function simplify(points: CellPoint[], tolerance: number): CellPoint[] {
  if (points.length <= 2) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop()!;
    const a = points[first];
    const b = points[last];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const length = Math.hypot(dx, dz);
    let worst = -1;
    let at = -1;
    for (let i = first + 1; i < last; i++) {
      const p = points[i];
      const d = length > 0 ? Math.abs(dx * (p.z - a.z) - dz * (p.x - a.x)) / length : Math.hypot(p.x - a.x, p.z - a.z);
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (worst > tolerance) {
      keep[at] = 1;
      stack.push([first, at], [at, last]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/**
 * The town's ground, each grid cell given to a street side's row (see the top of this file): inside
 * the town's outline, off the square, dry (`dry`), off every street's and road's surface. Ground in
 * no row is open ground. `lines` are its streets, then the country roads near it (which take no plots).
 */
export function measureTerritory(
  centre: { x: number; z: number; radius: number },
  outline: CellPoint[],
  square: { x: number; z: number; radius: number },
  lines: PlotLine[],
  dry: (x: number, z: number) => boolean,
): Territory {
  // The grid covers the outline, wherever its corners reach.
  const reach = Math.max(...outline.map((p) => Math.hypot(p.x - centre.x, p.z - centre.z)));
  const n = Math.ceil((reach * 2) / PLOT_CELL) + 1;
  const x0 = centre.x - reach;
  const z0 = centre.z - reach;
  const front = lines.map((line) => plotFront(line.widthScale));
  const deepest = Math.max(0, ...lines.flatMap((line) => line.depth));
  // Only what lies near enough the town to matter.
  const segments = lines.map((line, l) =>
    segmentsNear(line.points, centre.x, centre.z, reach + (line.kind === "road" ? ROAD_HALF_WIDTH * line.widthScale : front[l] + deepest)),
  );
  const projections: Projection[] = lines.map(() => ({ d: Infinity, s: 0, left: false, pastEnd: false, fx: 0, fz: 0, beyond: false }));
  // The main streets round the central junction, by the angle each leaves it at: a cell past a
  // street's end there is in its row if the street is one of the two either side of the cell.
  const JUNCTION_LOOK = 12;
  /** How far back from the junction along a main street its rows are kept to the wedges beside it. */
  const JUNCTION_NEAR = 30;
  const junctionAngles = lines.flatMap((line, l) => {
    if (!line.junction || line.points.length < 2) return [];
    const end = line.points[line.points.length - 1];
    const arcs = arcLengths(line.points);
    const total = arcs[arcs.length - 1];
    let i = line.points.length - 2;
    while (i > 0 && total - arcs[i] < JUNCTION_LOOK) i--;
    return [{ line: l, angle: Math.atan2(line.points[i].z - end.z, line.points[i].x - end.x), end, total }];
  });
  const junctionOf = new Map(junctionAngles.map((j) => [j.line, j]));
  /** The two junction streets either side of a direction from the junction. */
  const besideAt = (x: number, z: number): [number, number] | null => {
    if (junctionAngles.length < 2) return null;
    const end = junctionAngles[0].end;
    const a = Math.atan2(z - end.z, x - end.x);
    let ccw = -1;
    let cw = -1;
    let ccwGap = Infinity;
    let cwGap = Infinity;
    for (const j of junctionAngles) {
      const gap = (((j.angle - a) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      if (gap < ccwGap) [ccwGap, ccw] = [gap, j.line];
      if (Math.PI * 2 - gap < cwGap) [cwGap, cw] = [Math.PI * 2 - gap, j.line];
    }
    return [ccw, cw];
  };
  // Per cell: the street side whose row it is in, where along the street and how far back.
  const primary = new Int32Array(n * n).fill(-1);
  const primaryS = new Float32Array(n * n);
  const primaryDepth = new Float32Array(n * n);
  /** What a cell is when no row has it: OUTSIDE (beyond the outline, water, the square, a road), a
   *  street's surface (STREET_SIDE - its index), or OPEN_GROUND. */
  const none = new Int32Array(n * n).fill(OUTSIDE);
  const keyOf = (line: number, left: boolean): SideKey => line * 2 + (left ? 1 : 0);
  const cellAt = (x: number, z: number): number => {
    const i = Math.round((x - x0) / PLOT_CELL);
    const j = Math.round((z - z0) / PLOT_CELL);
    return i < 0 || j < 0 || i >= n || j >= n ? -1 : j * n + i;
  };

  // First the streets' and roads' surfaces, each stamped onto the grid along its segments; then
  // what is ground at all.
  const halfWidth = lines.map((line, l) => (line.kind === "road" ? ROAD_HALF_WIDTH * line.widthScale * 0.85 : front[l]));
  const surface = new Int32Array(n * n).fill(-1);
  /** Where two streets' surfaces overlap - a junction: no street there cuts a cell off from its own. */
  const crossing = new Uint8Array(n * n);
  for (let l = 0; l < lines.length; l++) {
    const half = halfWidth[l];
    const seg = segments[l];
    const mark = new Uint8Array(n * n);
    for (let g = 0; g < seg.ax.length; g++) {
      const ax = seg.ax[g];
      const az = seg.az[g];
      const bx = ax + seg.dx[g];
      const bz = az + seg.dz[g];
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - half - x0) / PLOT_CELL));
      const i1 = Math.min(n - 1, Math.ceil((Math.max(ax, bx) + half - x0) / PLOT_CELL));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - half - z0) / PLOT_CELL));
      const j1 = Math.min(n - 1, Math.ceil((Math.max(az, bz) + half - z0) / PLOT_CELL));
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const k = j * n + i;
          if (mark[k]) continue;
          const x = x0 + i * PLOT_CELL;
          const z = z0 + j * PLOT_CELL;
          const lengthSq = seg.lengthSq[g];
          const raw = lengthSq > 0 ? ((x - ax) * seg.dx[g] + (z - az) * seg.dz[g]) / lengthSq : 0;
          const u = raw < 0 ? 0 : raw > 1 ? 1 : raw;
          if (Math.hypot(ax + u * seg.dx[g] - x, az + u * seg.dz[g] - z) >= half) continue;
          mark[k] = 1;
          if (surface[k] < 0) surface[k] = l;
          else crossing[k] = 1;
        }
      }
    }
  }
  const ground = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const x = x0 + i * PLOT_CELL;
      const z = z0 + j * PLOT_CELL;
      if (!insidePolygon(outline, x, z)) continue;
      if ((x - square.x) ** 2 + (z - square.z) ** 2 < (square.radius + 0.5) ** 2) continue;
      if (surface[k] >= 0) {
        if (lines[surface[k]].kind !== "road") none[k] = STREET_SIDE - surface[k];
        continue;
      }
      if (!dry(x, z)) continue;
      ground[k] = 1;
    }
  }
  /** Whether another street or road lies between (x, z) and the point on line `l` it fronts. */
  const across = (x: number, z: number, fx: number, fz: number, l: number, stopShort = 0): boolean => {
    const length = Math.hypot(fx - x, fz - z);
    // Every ACROSS_STEP: no street's surface is narrower than that.
    const steps = Math.floor(Math.max(0, length - stopShort) / ACROSS_STEP);
    for (let t = 1; t < steps; t++) {
      const k = cellAt(x + ((fx - x) * t * ACROSS_STEP) / length, z + ((fz - z) * t * ACROSS_STEP) / length);
      if (k >= 0 && surface[k] >= 0 && surface[k] !== l && !crossing[k]) return true;
    }
    return false;
  };
  /** Which of two rows is the stronger at a sharp corner: a main street's, else the street laid first. */
  const stronger = (a: number, b: number): boolean => {
    const rank = (l: number): number => (lines[l].kind === "main" ? 0 : 1);
    return rank(a) !== rank(b) ? rank(a) < rank(b) : a < b;
  };
  const splitCos = Math.cos(((180 - CORNER_SPLIT_ANGLE) * Math.PI) / 180);
  const rows: number[] = [];

  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      if (!ground[k]) continue;
      const x = x0 + i * PLOT_CELL;
      const z = z0 + j * PLOT_CELL;
      // The rows it lies in: within a street side's depth, alongside the street, nothing between.
      rows.length = 0;
      // Every line measured first: how near any comes, its surface's edge, says whether one can lie
      // between the cell and another (a line between is nearer than the far one's centre).
      for (let l = 0; l < lines.length; l++) project(segments[l], x, z, projections[l]);
      let nearestEdge = Infinity;
      let nearestEdgeLine = -1;
      let secondEdge = Infinity;
      for (let l = 0; l < lines.length; l++) {
        const edge = projections[l].d - halfWidth[l];
        if (edge < nearestEdge) {
          secondEdge = nearestEdge;
          nearestEdge = edge;
          nearestEdgeLine = l;
        } else if (edge < secondEdge) secondEdge = edge;
      }
      let beside: [number, number] | null | undefined;
      const besideHere = (): [number, number] | null => (beside === undefined ? (beside = besideAt(x, z)) : beside);
      for (let l = 0; l < lines.length; l++) {
        if (lines[l].kind === "road") continue;
        const p = projections[l];
        const othersEdge = l === nearestEdgeLine ? secondEdge : nearestEdge;
        let carriedOn = false;
        if (p.pastEnd) {
          // Past a main street's end at the junction, in the wedge beside it: measured to the
          // street carried straight on.
          const wedge = p.beyond && lines[l].junction ? besideHere() : null;
          if (!wedge || (wedge[0] !== l && wedge[1] !== l)) continue;
          // Carried on the way it comes in over its last JUNCTION_LOOK metres - its very last
          // stretch may be a metre long and point anywhere.
          const j = junctionOf.get(l)!;
          const ux = -Math.cos(j.angle);
          const uz = -Math.sin(j.angle);
          const along = (x - j.end.x) * ux + (z - j.end.z) * uz;
          if (along < 0) continue;
          const cross = ux * (z - j.end.z) - uz * (x - j.end.x);
          p.d = Math.abs(cross);
          p.s = j.total + along;
          p.left = cross > 0;
          p.fx = j.end.x + ux * along;
          p.fz = j.end.z + uz * along;
          carriedOn = true;
        }
        const depth = p.d - front[l];
        if (depth < 0 || depth > lines[l].depth[p.left ? 1 : 0]) continue;
        // Near the junction a main street's row is only in the two wedges beside it - not reaching
        // round another street through where they all meet.
        if (!carriedOn && lines[l].junction) {
          const j = junctionOf.get(l)!;
          if (j.total - p.s < JUNCTION_NEAR) {
            const wedge = besideHere();
            if (wedge && wedge[0] !== l && wedge[1] !== l) continue;
          }
        }
        // Nothing between it and its street - for one past a street's end, between it and the
        // junction, short of where the streets meet there.
        if (carriedOn) {
          const j = junctionOf.get(l)!;
          if (across(x, z, j.end.x, j.end.z, l, front[l] * 2)) continue;
        } else if (othersEdge < p.d && across(x, z, p.fx, p.fz, l)) continue;
        rows.push(l);
      }
      if (rows.length === 0) {
        none[k] = OPEN_GROUND;
        continue;
      }
      // The nearest; then any row meeting it at a sharp corner that is the stronger takes it.
      let pick = rows[0];
      for (const l of rows) if (projections[l].d - front[l] < projections[pick].d - front[pick]) pick = l;
      for (const l of rows) {
        if (l === pick) continue;
        const a = projections[pick];
        const b = projections[l];
        // The corner between two streets, seen from the cell: their directions to it, apart by
        // 180 degrees less the corner's angle.
        const cos = ((x - a.fx) * (x - b.fx) + (z - a.fz) * (z - b.fz)) / Math.max(1e-6, a.d * b.d);
        if (cos < splitCos && stronger(l, pick)) pick = l;
      }
      const p = projections[pick];
      primary[k] = keyOf(pick, p.left);
      primaryS[k] = p.s;
      primaryDepth[k] = p.d - front[pick];
    }
  }

  // The plots cut so far, per street side, in order along it (each side is cut start to end).
  const plans: LotPlan[] = [];
  const bySide = new Map<SideKey, number[]>();
  const lotOn = (key: SideKey, s: number, depth: number): number => {
    const list = bySide.get(key);
    if (!list || depth < 0) return -1;
    for (const index of list) {
      const plan = plans[index];
      if (s >= plan.s0 && s < plan.s1 && depth <= plan.depth) return index;
    }
    return -1;
  };
  /** A cell's row and plot, as the plots cut so far say. */
  const cellLot = (k: number): { key: SideKey; s: number; depth: number; lot: number } | null => {
    if (primary[k] < 0) return null;
    return { key: primary[k], s: primaryS[k], depth: primaryDepth[k], lot: lotOn(primary[k], primaryS[k], primaryDepth[k]) };
  };

  return {
    lotAt(x, z) {
      const k = cellAt(x, z);
      return k < 0 ? null : cellLot(k);
    },
    holds(plan, points) {
      let s0 = plan.s0;
      let s1 = plan.s1;
      for (const p of points) {
        const k = cellAt(p.x, p.z);
        if (k < 0) return null;
        const here = cellLot(k);
        if (!here || here.lot >= 0) return null;
        if (here.key !== plan.key || here.depth > plan.depth) return null;
        s0 = Math.min(s0, here.s);
        s1 = Math.max(s1, here.s + PLOT_CELL);
      }
      return { s0, s1 };
    },
    cut(plan) {
      plans.push(plan);
      const list = bySide.get(plan.key);
      if (list) list.push(plans.length - 1);
      else bySide.set(plan.key, [plans.length - 1]);
      return plans.length - 1;
    },
    finish(houses, doors) {
      // Every cell's label: a plot, or what it is with none.
      const label = new Int32Array(n * n);
      const area = new Float64Array(plans.length);
      for (let k = 0; k < n * n; k++) {
        const here = cellLot(k);
        label[k] = here ? (here.lot >= 0 ? here.lot : OPEN_GROUND) : none[k];
      }
      // Where two plots' cells interleave (two rows near enough a tie, column by column), each cell
      // goes to the plot most of the cells round it are on - a comb becomes a line. Plots only:
      // what is open ground or a street stays so.
      for (let pass = 0; pass < MAJORITY_PASSES; pass++) {
        const before = label.slice();
        for (let j = 1; j < n - 1; j++) {
          for (let i = 1; i < n - 1; i++) {
            const k = j * n + i;
            const own = before[k];
            if (own < 0) continue;
            let ownCount = 0;
            let other = -1;
            let otherCount = 0;
            for (let dj = -1; dj <= 1; dj++) {
              for (let di = -1; di <= 1; di++) {
                const l = before[k + dj * n + di];
                if (l === own) ownCount++;
                else if (l >= 0) {
                  if (l === other) otherCount++;
                  else if (otherCount === 0) {
                    other = l;
                    otherCount = 1;
                  }
                }
              }
            }
            if (otherCount >= 5 && otherCount > ownCount) label[k] = other;
          }
        }
      }
      // One piece per plot: behind a bend or past a street's end some of a plot's stretch may lie
      // apart from the rest. Its biggest piece is the plot; each other piece goes to the plot it
      // borders most, or is open ground.
      const piece = new Int32Array(n * n).fill(-1);
      const pieces: { plot: number; cells: number[] }[] = [];
      const stack: number[] = [];
      for (let k = 0; k < n * n; k++) {
        if (label[k] < 0 || piece[k] >= 0) continue;
        const id = pieces.length;
        const cells: number[] = [];
        piece[k] = id;
        stack.push(k);
        while (stack.length) {
          const c = stack.pop()!;
          cells.push(c);
          const ci = c % n;
          for (const d of [ci > 0 ? c - 1 : -1, ci < n - 1 ? c + 1 : -1, c - n, c + n]) {
            if (d < 0 || d >= n * n || piece[d] >= 0 || label[d] !== label[k]) continue;
            piece[d] = id;
            stack.push(d);
          }
        }
        pieces.push({ plot: label[k], cells });
      }
      const biggest = new Map<number, number>();
      pieces.forEach((p, id) => {
        const best = biggest.get(p.plot);
        if (best === undefined || pieces[best].cells.length < p.cells.length) biggest.set(p.plot, id);
      });
      pieces.forEach((p, id) => {
        if (biggest.get(p.plot) === id) return;
        const touching = new Map<number, number>();
        for (const c of p.cells) {
          const ci = c % n;
          for (const d of [ci > 0 ? c - 1 : -1, ci < n - 1 ? c + 1 : -1, c - n, c + n]) {
            if (d < 0 || d >= n * n) continue;
            const other = label[d];
            if (other >= 0 && other !== p.plot) touching.set(other, (touching.get(other) ?? 0) + 1);
          }
        }
        let to = OPEN_GROUND;
        let most = 0;
        for (const [other, count] of touching) if (count > most) [to, most] = [other, count];
        for (const c of p.cells) label[c] = to;
      });
      for (let k = 0; k < n * n; k++) if (label[k] >= 0) area[label[k]] += PLOT_CELL * PLOT_CELL;
      // The borders: each unit edge between two cells of different labels, at least one a plot,
      // chained per pair of labels into lines.
      const pairs = new Map<string, { a: number; b: number; segments: [number, number, number, number][] }>();
      const addSegment = (a: number, b: number, x1: number, z1: number, x2: number, z2: number): void => {
        if (a === b || (a < 0 && b < 0)) return;
        const [lo, hi] = a < b ? [a, b] : [b, a];
        const key = `${lo},${hi}`;
        let pair = pairs.get(key);
        if (!pair) pairs.set(key, (pair = { a: lo, b: hi, segments: [] }));
        pair.segments.push([x1, z1, x2, z2]);
      };
      const labelAt = (i: number, j: number): number => (i < 0 || j < 0 || i >= n || j >= n ? OUTSIDE : label[j * n + i]);
      // Grid corners in half-cell units: corner (i, j) lies at x0 + (i - 0.5) * PLOT_CELL.
      for (let j = -1; j < n; j++) {
        for (let i = -1; i < n; i++) {
          const here = labelAt(i, j);
          addSegment(here, labelAt(i + 1, j), i + 1, j, i + 1, j + 1);
          addSegment(here, labelAt(i, j + 1), i, j + 1, i + 1, j + 1);
        }
      }
      const toWorld = (ci: number, cj: number): CellPoint => ({ x: x0 + (ci - 0.5) * PLOT_CELL, z: z0 + (cj - 0.5) * PLOT_CELL });
      const edges: PlotEdge[] = [];
      for (const pair of pairs.values()) {
        // Chain the unit segments: from each loose end first, then round any loops.
        const at = new Map<number, number[]>();
        const cornerKey = (ci: number, cj: number): number => (ci + 4) * 100003 + (cj + 4);
        pair.segments.forEach((seg, index) => {
          for (const key of [cornerKey(seg[0], seg[1]), cornerKey(seg[2], seg[3])]) {
            const list = at.get(key);
            if (list) list.push(index);
            else at.set(key, [index]);
          }
        });
        const used = new Uint8Array(pair.segments.length);
        const walk = (startSeg: number, fromFirst: boolean): CellPoint[] => {
          const out: [number, number][] = [];
          let seg = startSeg;
          let [ci, cj] = fromFirst ? [pair.segments[seg][0], pair.segments[seg][1]] : [pair.segments[seg][2], pair.segments[seg][3]];
          out.push([ci, cj]);
          while (seg >= 0) {
            used[seg] = 1;
            const s = pair.segments[seg];
            [ci, cj] = s[0] === ci && s[1] === cj ? [s[2], s[3]] : [s[0], s[1]];
            out.push([ci, cj]);
            seg = (at.get(cornerKey(ci, cj)) ?? []).find((other) => !used[other]) ?? -1;
          }
          return out.map(([a, b]) => toWorld(a, b));
        };
        const ends = [...at.entries()].filter(([, list]) => list.length === 1).map(([, list]) => list[0]);
        for (const seg of ends) {
          if (used[seg]) continue;
          const s = pair.segments[seg];
          const loose = (at.get(cornerKey(s[0], s[1])) ?? []).length === 1;
          edges.push({ points: smoothBorder(walk(seg, loose)), sides: [pair.a, pair.b] });
        }
        for (let seg = 0; seg < pair.segments.length; seg++) {
          if (!used[seg]) edges.push({ points: smoothBorder(walk(seg, true)), sides: [pair.a, pair.b] });
        }
      }

      const plots: Plot[] = plans.map((plan, index) => {
        // The outline: the plot's borders joined end to end.
        const mine = edges.filter((edge) => edge.sides[0] === index || edge.sides[1] === index).map((edge) => [...edge.points]);
        const outline: CellPoint[] = mine.length ? [...mine.shift()!] : [];
        while (mine.length) {
          const end = outline[outline.length - 1];
          let best = 0;
          let bestDistance = Infinity;
          let reverse = false;
          mine.forEach((chain, c) => {
            const d0 = Math.hypot(chain[0].x - end.x, chain[0].z - end.z);
            const d1 = Math.hypot(chain[chain.length - 1].x - end.x, chain[chain.length - 1].z - end.z);
            if (d0 < bestDistance) [best, bestDistance, reverse] = [c, d0, false];
            if (d1 < bestDistance) [best, bestDistance, reverse] = [c, d1, true];
          });
          const chain = mine.splice(best, 1)[0];
          if (reverse) chain.reverse();
          outline.push(...chain.slice(bestDistance < 1e-6 ? 1 : 0));
        }
        // Entrances: onto its own street in front of its door (or the middle of its frontage), and a
        // corner plot's onto the other street it fronts.
        const street = plan.key >> 1;
        const door = doors[index];
        const entrances: Plot["entrances"] = [];
        const fronts = new Map<number, CellPoint[]>();
        for (const edge of edges) {
          const other = edge.sides[0] === index ? edge.sides[1] : edge.sides[1] === index ? edge.sides[0] : null;
          if (other === null || other > STREET_SIDE) continue;
          const onto = STREET_SIDE - other;
          const list = fronts.get(onto) ?? [];
          list.push(...edge.points);
          fronts.set(onto, list);
        }
        const nearestTo = (points: CellPoint[], target: CellPoint | null): CellPoint => {
          if (!target) return points[Math.floor(points.length / 2)];
          let best = points[0];
          for (const p of points) if (Math.hypot(p.x - target.x, p.z - target.z) < Math.hypot(best.x - target.x, best.z - target.z)) best = p;
          return best;
        };
        const own = fronts.get(street);
        if (own?.length) entrances.push({ ...nearestTo(own, door), street });
        for (const [onto, points] of fronts) if (onto !== street && points.length >= 4) entrances.push({ ...nearestTo(points, null), street: onto });
        return { house: houses[index] ?? null, street, outline, area: area[index], entrances };
      });
      return { plots, edges };
    },
  };
}
