import type { CellPoint } from "../cells/cellGrid";
import type { WallRun } from "../features/compound";
import { arrangeProp, setDown, type PlacedProp } from "../props/propGroups";
import type { PropDef } from "../props/propTypes";
import { OPEN_GROUND, OUTSIDE, STREET_SIDE, type Plot, type PlotEdge } from "./plots";
import type { HouseStyle } from "./settlementConfig";
import type { House } from "./settlementLayout";

/**
 * The fences round a settlement's plots (plots.ts): each plot fenced or not as its building's
 * `plot.fence` rolls - a drystone wall, a rail fence - and each border built once. A border two
 * fenced plots share takes the fence first in the style's `fences` (a wall before a fence); one
 * only one of them fences, that one's. Along a street, open ground or the town's edge, its own.
 *
 * Gates in them (the style's `gates`): where a plot opens onto its street, in front of its house's
 * door - and a corner plot onto its other street - and, as its building's `plot.rearGate` rolls,
 * one at its back where it backs onto open ground (or the country past the town's edge, or a plot
 * left open). A fence keeps clear of every house: where a border runs by one (a house built up to
 * its plot's side), the fence stops either side of it.
 */

/** A fence stops this far short of a house's walls. */
const HOUSE_CLEARANCE = 0.6;
/** A piece of fence shorter than this is left out. */
const MIN_RUN = 1.5;
/** A gate keeps at least this far from either end of its border. */
const GATE_END_GAP = 0.3;
/** Borders are looked along this finely for houses in the way, and a rear gate's spot this finely. */
const STEP = 0.25;
const REAR_STEP = 1;
const WALL_VARIANT_SPACE = 1 << 20;

export interface PlotFences {
  fences: WallRun[];
  /** The gates in them, their fronts facing out of their plots - their heights filled in once the
   *  ground is final. */
  gates: PlacedProp[];
}

/** A border as a line along it: its points, how far along each lies, and the point and direction at
 *  any distance along. */
interface Along {
  points: CellPoint[];
  arcs: number[];
  total: number;
}

function alongOf(points: CellPoint[]): Along {
  const arcs = [0];
  for (let i = 1; i < points.length; i++) arcs.push(arcs[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
  return { points, arcs, total: arcs[arcs.length - 1] };
}

function pointAt(line: Along, s: number): { x: number; z: number; tx: number; tz: number } {
  let i = 1;
  while (i < line.arcs.length - 1 && line.arcs[i] < s) i++;
  const a = line.points[i - 1];
  const b = line.points[i];
  const l = Math.max(1e-6, line.arcs[i] - line.arcs[i - 1]);
  const t = Math.max(0, Math.min(1, (s - line.arcs[i - 1]) / l));
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, tx: (b.x - a.x) / l, tz: (b.z - a.z) / l };
}

/** How far along a line the point on it nearest (x, z) lies, and how far off that is. */
function project(line: Along, x: number, z: number): { s: number; distance: number } {
  let best = { s: 0, distance: Infinity };
  for (let i = 1; i < line.points.length; i++) {
    const a = line.points[i - 1];
    const b = line.points[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l2 = dx * dx + dz * dz;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
    const distance = Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
    if (distance < best.distance) best = { s: line.arcs[i - 1] + t * Math.sqrt(l2), distance };
  }
  return best;
}

/** Whether (x, z) is within `margin` of a house's footprint. */
function byHouse(house: House, x: number, z: number, margin: number): boolean {
  const dx = x - house.x;
  const dz = z - house.z;
  const along = dx * house.frontX + dz * house.frontZ;
  const across = dx * house.frontZ - dz * house.frontX;
  return Math.abs(along) <= house.depth / 2 + margin && Math.abs(across) <= house.width / 2 + margin;
}

export function planPlotFences(plots: Plot[], edges: PlotEdge[], houses: House[], style: HouseStyle, seed: number, rng: () => number): PlotFences {
  // Each plot's fence, and whether it has a gate at the back - rolled in plot order.
  const fenceOf: (PropDef | null)[] = [];
  const rearGate: boolean[] = [];
  for (const plot of plots) {
    const spec = plot.house === null ? null : houses[plot.house].building.plot;
    let roll = rng();
    const pick = spec?.fence.find((f) => (roll -= f.chance) < 0) ?? null;
    fenceOf.push(pick?.wall ?? null);
    rearGate.push(rng() < (spec?.rearGate ?? 0));
  }
  const rank = (wall: PropDef): number => {
    const i = style.fences.indexOf(wall);
    return i < 0 ? style.fences.length : i;
  };
  /** Whether a border's far side is open ground for a rear gate to open onto. */
  const open = (side: number): boolean => side === OPEN_GROUND || side === OUTSIDE || (side >= 0 && plots[side].house === null);

  const lines = edges.map((edge) => alongOf(edge.points));
  /** Each border's fence, or null. */
  const walls = edges.map((edge): PropDef | null => {
    let best: PropDef | null = null;
    for (const side of edge.sides) {
      const wall = side >= 0 ? fenceOf[side] : null;
      if (wall && (!best || rank(wall) < rank(best))) best = wall;
    }
    return best;
  });
  /** The gates set in each border: where along it, and how far either side their posts reach. */
  const gaps: { s: number; half: number }[][] = edges.map(() => []);
  const gates: PlacedProp[] = [];
  /** A gate (of `prop`) in border `e` at `s`, its front away from `house` - if it fits there. */
  const setGate = (prop: PropDef | null, e: number, s: number, house: House): void => {
    const line = lines[e];
    const arranged = prop ? arrangeProp(prop, seed, rng) : null;
    const half = arranged ? arranged.box.hw : 0.7;
    if (line.total < 2 * (half + GATE_END_GAP)) return;
    const at = Math.max(half + GATE_END_GAP, Math.min(line.total - half - GATE_END_GAP, s));
    gaps[e].push({ s: at, half });
    if (!arranged) return;
    const p = pointAt(line, at);
    // Out of the plot: the border's normal turned away from its house.
    let nx = p.tz;
    let nz = -p.tx;
    if (nx * (p.x - house.x) + nz * (p.z - house.z) < 0) {
      nx = -nx;
      nz = -nz;
    }
    gates.push(...setDown(arranged, p.x, p.z, nx, nz, -1 - gates.length));
  };
  /** The border of plot `p` onto `other` nearest (x, z), and how far along it. */
  const nearestBorder = (p: number, accept: (other: number) => boolean, x: number, z: number): { e: number; s: number } | null => {
    let best: { e: number; s: number; distance: number } | null = null;
    edges.forEach((edge, e) => {
      const k = edge.sides.indexOf(p);
      if (k < 0 || !walls[e] || !accept(edge.sides[1 - k])) return;
      const { s, distance } = project(lines[e], x, z);
      if (!best || distance < best.distance) best = { e, s, distance };
    });
    return best;
  };

  plots.forEach((plot, p) => {
    if (plot.house === null || !fenceOf[p]) return;
    const house = houses[plot.house];
    // In front of its door, onto its street; a corner plot's onto its other street too.
    const door = house.doors?.[0] ?? { x: house.x + house.frontX * (house.depth / 2), z: house.z + house.frontZ * (house.depth / 2) };
    const front = nearestBorder(p, (other) => other === STREET_SIDE - plot.street, door.x, door.z);
    if (front) setGate(style.gates.front, front.e, front.s, house);
    for (const entrance of plot.entrances) {
      if (entrance.street === plot.street) continue;
      const side = nearestBorder(p, (other) => other === STREET_SIDE - entrance.street, entrance.x, entrance.z);
      if (side) setGate(style.gates.front, side.e, side.s, house);
    }
    // At its back, onto open ground: as far behind its house as its borders go there.
    if (!rearGate[p]) return;
    let best: { e: number; s: number; score: number } | null = null;
    edges.forEach((edge, e) => {
      const k = edge.sides.indexOf(p);
      if (k < 0 || !walls[e] || !open(edge.sides[1 - k])) return;
      const line = lines[e];
      for (let s = 1.5; s <= line.total - 1.5; s += REAR_STEP) {
        const q = pointAt(line, s);
        if (houses.some((h) => byHouse(h, q.x, q.z, HOUSE_CLEARANCE + 1))) continue;
        const behind = -((q.x - house.x) * house.frontX + (q.z - house.z) * house.frontZ);
        const aside = Math.abs((q.x - house.x) * house.frontZ - (q.z - house.z) * house.frontX);
        const score = behind - aside * 0.3;
        if (behind > house.depth / 2 && (!best || score > best.score)) best = { e, s, score };
      }
    });
    if (best) setGate(style.gates.rear, (best as { e: number }).e, (best as { s: number }).s, house);
  });

  // Each fenced border as its runs: along it, broken where a gate stands and where it passes a house.
  const fences: WallRun[] = [];
  edges.forEach((_edge, e) => {
    const wall = walls[e];
    if (!wall) return;
    const line = lines[e];
    const near = houses.filter((h) => {
      const reach = Math.hypot(h.width, h.depth) / 2 + HOUSE_CLEARANCE;
      return line.points.some((q, i) => i > 0 && segmentNear(line.points[i - 1], q, h.x, h.z, reach));
    });
    const blocked = (s: number): boolean => {
      if (gaps[e].some((g) => Math.abs(s - g.s) < g.half)) return true;
      if (near.length === 0) return false;
      const q = pointAt(line, s);
      return near.some((h) => byHouse(h, q.x, q.z, HOUSE_CLEARANCE));
    };
    const variant = Math.floor(rng() * WALL_VARIANT_SPACE);
    const steps = Math.max(1, Math.ceil(line.total / STEP));
    let from: number | null = null;
    const close = (to: number): void => {
      if (from === null) return;
      if (to - from >= MIN_RUN) {
        const points: CellPoint[] = [pointAt(line, from)];
        line.arcs.forEach((a, i) => {
          if (a > from! + 0.05 && a < to - 0.05) points.push(line.points[i]);
        });
        points.push(pointAt(line, to));
        fences.push({ prop: wall, variant: variant + fences.length, points: points.map(({ x, z }) => ({ x, z })), heights: [], ends: ["free", "free"], breach: false });
      }
      from = null;
    };
    let lastFree = 0;
    for (let i = 0; i <= steps; i++) {
      const s = (i / steps) * line.total;
      if (blocked(s)) close(lastFree);
      else {
        if (from === null) from = s;
        lastFree = s;
      }
    }
    close(lastFree);
  });
  return { fences, gates };
}

function segmentNear(a: CellPoint, b: CellPoint, x: number, z: number, reach: number): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
  return Math.hypot(a.x + dx * t - x, a.z + dz * t - z) <= reach;
}
