import type { WallRun } from "../features/compound";
import type { PlacedProp } from "../props/propGroups";
import { planPlotFences } from "./plotFences";
import { frontYards, type FrontYard } from "./yards";
import { placeYardProps } from "./plotProps";
import type { CellPoint } from "../cells/cellGrid";
import type { TerrainSample, TerrainSampler } from "../terrain/terrainSampler";
import type { RoadLine } from "../roads/roadField";
import { ROAD_HALF_WIDTH, ROAD_MAX_LAKE_FACTOR, ROAD_MIN_HEIGHT } from "../roads/roadConfig";
import { chaikin } from "../polyline";
import { deriveSeed, mulberry32 } from "../rng";
import type { SettlementSite } from "./settlementSites";
import { chooseGate, type SettlementGate } from "./gates";
import type { BuildingDef } from "../buildings/buildingTypes";
import { measureBuilding, type BuildingDoor } from "../buildings/buildingGenerator";
import type { PlotAlong, PlotDepth } from "../buildings/buildingTypes";
import { measureTerritory, plotFront, type LotPlan, type Plot, type PlotEdge, type PlotLine, type SideKey } from "./plots";

/** A house's variant of its building is drawn from this many - enough that no two in a town share
 *  one by more than chance. */
const BUILDING_VARIANT_SPACE = 1 << 20;
/** How many spots along a street a picked building is tried at before another is picked. */
const PENDING_TRIES = 4;
/** Mixed into a settlement's seed for the rolls its plots are cut with. */
const PLOT_SALT = 7919;
/** How much wider a plot is tried, each side, when its house will not stand nearer its ends. */
const CORNER_SHIFT = 5;
/** A town's outline: this many corners, each this share of its radius from its centre. */
const OUTLINE_CORNERS = 8;
const OUTLINE_REACH: [number, number] = [0.92, 1.05];
/** A gap along a street shorter than this between two plots (or before the first, or after the
 *  last) is taken into the plot beside it. */
const PLOT_GAP_MERGE = 8;
/** A stretch of a row no house was built on, shorter than this, goes to the plot beside it once the
 *  row is done (longer ones stay open ground). */
const LEFTOVER_MERGE = 20;
import {
  HOUSE_FLOOR_ABOVE_STREET,
  HOUSE_MAX_CUT_FILL,
  LAYOUT_SAMPLE_GRID,
  MAIN_STREET_WIDTH,
  SETTLEMENT_LAYOUT_SALT,
  SIDE_STREET_CLEARANCE,
  SIDE_STREET_SPACING,
  SIDE_STREET_WIDTH,
  STREET_EASY_GRADE,
  STREET_GATE_STRAIGHT,
  STREET_GRADE_WEIGHT,
  STREET_GRID,
  STREET_JOIN_BLEND,
  STREET_JOIN_MAX_GRADE,
  STREET_MAX_GRADE,
  STREET_PROFILE_MAX_GRADE,
  STREET_PROFILE_SMOOTH_REACH,
  STREET_STRAIGHT_MAX_GRADE,
  type StreetKind,
  type StyleBuilding,
} from "./settlementConfig";

/** A settlement street: a road line (graded and painted like any road, narrower) plus what it is. */
export interface Street extends RoadLine {
  kind: "main" | "side";
  widthScale: number;
  taperEnds: false;
}

/** A house plot with the house on it: one variant of a building (buildings/), its footprint width
 *  (along the street) x depth. */
export interface House {
  x: number;
  z: number;
  /** Floor level - the ground under the footprint is brought to this. */
  y: number;
  /** Unit vector from the house's centre toward its street: the front, where the door is. */
  frontX: number;
  frontZ: number;
  width: number;
  depth: number;
  building: BuildingDef;
  variant: number;
  /** Its plot (an index into its layout's plots), or none - a building in a compound. */
  plot?: number;
  /** Its ways out, in the world: where each is on its walls and which way it opens - the front door
   *  first. Not for a building in a compound. */
  doors?: { x: number; z: number; nx: number; nz: number }[];
}

export interface SettlementSquare {
  x: number;
  z: number;
  radius: number;
  y: number;
}

export interface SettlementLayout {
  siteId: number;
  /** The SettlementStyle its buildings are drawn in. */
  styleId: string;
  x: number;
  z: number;
  radius: number;
  /** Its edge, which its plots stay inside: an octagon round its centre, its corners about `radius` out. */
  outline: CellPoint[];
  gates: SettlementGate[];
  square: SettlementSquare;
  streets: Street[];
  houses: House[];
  /** The town's land as plots (see plots.ts), and their borders - each once. */
  plots: Plot[];
  plotEdges: PlotEdge[];
  /** The fences round its plots, and the gates in them (see plotFences.ts). */
  fences: WallRun[];
  fenceGates: PlacedProp[];
  /** Its plots' front yards, between street and house - graded and painted (see yards.ts). */
  frontYards: FrontYard[];
  /** What stands about its yards (see plotProps.ts) - on the ground as it lies, set on it once the
   *  ground is final. */
  yardProps: PlacedProp[];
}

// ------------------------------------------------------------------------------------------------
// Ground

interface Ground {
  sample: (x: number, z: number) => TerrainSample;
  height: (x: number, z: number) => number;
}

/** Terrain samples on a LAYOUT_SAMPLE_GRID lattice, cached: street routing, side streets and house plots
 *  all probe the same few thousand spots around one settlement over and over. Heights between
 *  lattice points are interpolated. */
function createGround(sampleTerrain: TerrainSampler): Ground {
  const cache = new Map<number, TerrainSample>();
  const at = (gx: number, gz: number): TerrainSample => {
    const key = (gx + 32768) * 65536 + (gz + 32768);
    let sample = cache.get(key);
    if (!sample) {
      sample = sampleTerrain(gx * LAYOUT_SAMPLE_GRID, gz * LAYOUT_SAMPLE_GRID);
      cache.set(key, sample);
    }
    return sample;
  };
  return {
    sample: (x, z) => at(Math.round(x / LAYOUT_SAMPLE_GRID), Math.round(z / LAYOUT_SAMPLE_GRID)),
    height(x, z) {
      const fx = x / LAYOUT_SAMPLE_GRID;
      const fz = z / LAYOUT_SAMPLE_GRID;
      const gx = Math.floor(fx);
      const gz = Math.floor(fz);
      const u = fx - gx;
      const v = fz - gz;
      const h00 = at(gx, gz).height;
      const h10 = at(gx + 1, gz).height;
      const h01 = at(gx, gz + 1).height;
      const h11 = at(gx + 1, gz + 1).height;
      return (h00 * (1 - u) + h10 * u) * (1 - v) + (h01 * (1 - u) + h11 * u) * v;
    },
  };
}

function buildable(sample: TerrainSample, riverClearance: number): boolean {
  return sample.isLand && sample.height >= ROAD_MIN_HEIGHT && sample.lakeFactor <= ROAD_MAX_LAKE_FACTOR && sample.riverGap > riverClearance;
}

// ------------------------------------------------------------------------------------------------
// Geometry helpers

function distanceToPolyline(x: number, z: number, points: CellPoint[]): number {
  let best = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lengthSq = dx * dx + dz * dz;
    const u = lengthSq > 0 ? Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / lengthSq)) : 0;
    best = Math.min(best, Math.hypot(a.x + u * dx - x, a.z + u * dz - z));
  }
  return best;
}

/** Points every `step` along a polyline, both ends kept. */
function resample(points: CellPoint[], step: number): CellPoint[] {
  const out: CellPoint[] = [points[0]];
  let carried = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    let at = step - carried;
    while (at < length) {
      out.push({ x: a.x + ((b.x - a.x) * at) / length, z: a.z + ((b.z - a.z) * at) / length });
      at += step;
    }
    carried = length - (at - step);
  }
  const last = points[points.length - 1];
  const tail = out[out.length - 1];
  if (Math.hypot(last.x - tail.x, last.z - tail.z) < step * 0.4 && out.length > 1) out[out.length - 1] = last;
  else out.push(last);
  return out;
}

function arcLengths(points: CellPoint[]): number[] {
  const arcs = [0];
  for (let i = 1; i < points.length; i++) {
    arcs.push(arcs[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
  }
  return arcs;
}

/** The point, unit tangent and height at arc length `s` along a street. */
function pointAt(street: Street, arcs: number[], s: number): { x: number; z: number; tx: number; tz: number; y: number } {
  const points = street.points;
  let i = 0;
  while (i < arcs.length - 2 && arcs[i + 1] < s) i++;
  const a = points[i];
  const b = points[i + 1];
  const span = arcs[i + 1] - arcs[i] || 1;
  const u = Math.min(1, Math.max(0, (s - arcs[i]) / span));
  const tx = (b.x - a.x) / span;
  const tz = (b.z - a.z) / span;
  return {
    x: a.x + (b.x - a.x) * u,
    z: a.z + (b.z - a.z) * u,
    tx,
    tz,
    y: street.heights[i] + (street.heights[i + 1] - street.heights[i]) * u,
  };
}

// ------------------------------------------------------------------------------------------------
// Streets

/** Minimal binary heap keyed by cost. */
class Heap {
  private keys: number[] = [];
  private costs: number[] = [];
  get size(): number {
    return this.keys.length;
  }
  push(key: number, cost: number): void {
    this.keys.push(key);
    this.costs.push(cost);
    let i = this.keys.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.costs[p] <= this.costs[i]) break;
      [this.keys[p], this.keys[i]] = [this.keys[i], this.keys[p]];
      [this.costs[p], this.costs[i]] = [this.costs[i], this.costs[p]];
      i = p;
    }
  }
  pop(): number {
    const top = this.keys[0];
    const lastKey = this.keys.pop()!;
    const lastCost = this.costs.pop()!;
    if (this.keys.length > 0) {
      this.keys[0] = lastKey;
      this.costs[0] = lastCost;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < this.keys.length && this.costs[l] < this.costs[m]) m = l;
        if (r < this.keys.length && this.costs[r] < this.costs[m]) m = r;
        if (m === i) break;
        [this.keys[m], this.keys[i]] = [this.keys[i], this.keys[m]];
        [this.costs[m], this.costs[i]] = [this.costs[i], this.costs[m]];
        i = m;
      }
    }
    return top;
  }
}

const STEPS: [number, number][] = [
  [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1],
];

/**
 * A street's route from `from` to `to` on the STREET_GRID lattice, inside the settlement: free up
 * to STREET_EASY_GRADE, steeply dearer above it, impassable over STREET_MAX_GRADE or water - so on
 * a hillside it bends along the slope instead of climbing straight up it. Ground already carrying a
 * street is cheaper, so streets heading the same way merge rather than running side by side.
 */
function routeStreet(
  from: CellPoint,
  to: CellPoint,
  site: SettlementSite,
  ground: Ground,
  streetNodes: Set<number>,
): CellPoint[] | null {
  const key = (gx: number, gz: number): number => (gx + 32768) * 65536 + (gz + 32768);
  const sx = Math.round(from.x / STREET_GRID);
  const sz = Math.round(from.z / STREET_GRID);
  const ex = Math.round(to.x / STREET_GRID);
  const ez = Math.round(to.z / STREET_GRID);
  const startKey = key(sx, sz);
  const goalKey = key(ex, ez);
  const limitSq = (site.radius + STREET_GRID * 2) ** 2;

  const best = new Map<number, number>([[startKey, 0]]);
  const cameFrom = new Map<number, number>();
  const heap = new Heap();
  heap.push(startKey, 0);
  let expansions = 0;

  while (heap.size > 0 && expansions < 20000) {
    const current = heap.pop();
    if (current === goalKey) {
      const path: CellPoint[] = [];
      let k: number | undefined = current;
      while (k !== undefined) {
        path.push({ x: (Math.floor(k / 65536) - 32768) * STREET_GRID, z: ((k % 65536) - 32768) * STREET_GRID });
        k = cameFrom.get(k);
      }
      path.reverse();
      path[0] = from;
      path[path.length - 1] = to;
      return path;
    }
    expansions++;
    const gx = Math.floor(current / 65536) - 32768;
    const gz = (current % 65536) - 32768;
    const here = ground.sample(gx * STREET_GRID, gz * STREET_GRID);
    const cost = best.get(current)!;
    for (const [dx, dz] of STEPS) {
      const nx = gx + dx;
      const nz = gz + dz;
      const nextKey = key(nx, nz);
      const px = nx * STREET_GRID;
      const pz = nz * STREET_GRID;
      if ((px - site.x) ** 2 + (pz - site.z) ** 2 > limitSq) continue;
      const next = ground.sample(px, pz);
      if (nextKey !== goalKey && !buildable(next, 6)) continue;
      const distance = dx !== 0 && dz !== 0 ? STREET_GRID * Math.SQRT2 : STREET_GRID;
      const grade = Math.abs(next.height - here.height) / distance;
      if (grade > STREET_MAX_GRADE) continue;
      const excess = Math.max(0, grade - STREET_EASY_GRADE) / STREET_EASY_GRADE;
      const reuse = streetNodes.has(current) && streetNodes.has(nextKey) ? 0.5 : 1;
      const candidate = cost + distance * (1 + STREET_GRADE_WEIGHT * excess * excess) * reuse;
      if (candidate >= (best.get(nextKey) ?? Infinity)) continue;
      best.set(nextKey, candidate);
      cameFrom.set(nextKey, current);
      heap.push(nextKey, candidate + Math.hypot(ex - nx, ez - nz) * STREET_GRID);
    }
  }
  return null;
}

/** The steepest step along a straight run, or Infinity if it crosses unbuildable ground. */
function worstGradeAlong(a: CellPoint, b: CellPoint, ground: Ground): number {
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  const steps = Math.max(1, Math.ceil(length / 2));
  let previous = ground.height(a.x, a.z);
  let worst = 0;
  for (let i = 1; i <= steps; i++) {
    const x = a.x + ((b.x - a.x) * i) / steps;
    const z = a.z + ((b.z - a.z) * i) / steps;
    if (!buildable(ground.sample(x, z), 6)) return Infinity;
    const h = ground.height(x, z);
    worst = Math.max(worst, Math.abs(h - previous) / (length / steps));
    previous = h;
  }
  return worst;
}

/**
 * Replaces the lattice staircase with the longest straight runs the ground allows: from each kept
 * point, the farthest later point whose straight line is no steeper than the stretch of route it
 * replaces (or than STREET_STRAIGHT_MAX_GRADE, whichever is more). On flat ground a street becomes
 * one straight line; on a slope it keeps the bends that were there to ease the climb.
 */
function straightenStreet(path: CellPoint[], ground: Ground): CellPoint[] {
  const out: CellPoint[] = [path[0]];
  let i = 0;
  while (i < path.length - 1) {
    let pathWorst = 0;
    let chosen = i + 1;
    for (let j = i + 1; j < path.length; j++) {
      pathWorst = Math.max(pathWorst, worstGradeAlong(path[j - 1], path[j], ground));
      if (worstGradeAlong(path[i], path[j], ground) <= Math.max(STREET_STRAIGHT_MAX_GRADE, pathWorst)) chosen = j;
    }
    out.push(path[chosen]);
    i = chosen;
  }
  return out;
}

/** Street surface heights along `points`: the ground, smoothed along the street, then blended over
 *  its first and last STREET_JOIN_BLEND to the levels it joins (a gate's road, a main street, the
 *  square), so junctions meet without a step. */
function streetProfile(points: CellPoint[], ground: Ground, startHeight: number | null, endHeight: number | null): number[] {
  const arcs = arcLengths(points);
  const raw = points.map((p) => ground.height(p.x, p.z));
  let heights = raw;
  for (let pass = 0; pass < 2; pass++) {
    heights = heights.map((_, i) => {
      let sum = 0;
      let weight = 0;
      for (let j = 0; j < heights.length; j++) {
        if (Math.abs(arcs[j] - arcs[i]) <= STREET_PROFILE_SMOOTH_REACH / 2) {
          sum += heights[j];
          weight++;
        }
      }
      return sum / weight;
    });
  }
  const total = arcs[arcs.length - 1];
  // Long enough that the join climbs no steeper than STREET_JOIN_MAX_GRADE (the smoothstep's
  // steepest point is 1.5x its average), but never more than half the street each.
  const joinLength = (target: number | null, own: number): number =>
    target === null ? 0 : Math.min(total / 2, Math.max(STREET_JOIN_BLEND, (1.5 * Math.abs(target - own)) / STREET_JOIN_MAX_GRADE));
  const startBlend = joinLength(startHeight, heights[0]);
  const endBlend = joinLength(endHeight, heights[heights.length - 1]);
  const joined = heights.map((h, i) => {
    let out = h;
    if (startHeight !== null && arcs[i] < startBlend) {
      const t = arcs[i] / startBlend;
      out = startHeight + (out - startHeight) * t * t * (3 - 2 * t);
    }
    if (endHeight !== null && total - arcs[i] < endBlend) {
      const t = (total - arcs[i]) / endBlend;
      out = endHeight + (out - endHeight) * t * t * (3 - 2 * t);
    }
    return out;
  });

  // Held to STREET_PROFILE_MAX_GRADE both ways, climbing and falling - a street starting in a road's
  // cutting at a gate would otherwise follow the cutting's bank straight up. Unlike a road's
  // profile this may fill as well as cut, and never moves a joined end.
  const last = joined.length - 1;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1; i <= last; i++) {
      if (i === last && endHeight !== null) continue;
      const step = (arcs[i] - arcs[i - 1]) * STREET_PROFILE_MAX_GRADE;
      joined[i] = Math.min(joined[i - 1] + step, Math.max(joined[i - 1] - step, joined[i]));
    }
    for (let i = last - 1; i >= 0; i--) {
      if (i === 0 && startHeight !== null) continue;
      const step = (arcs[i + 1] - arcs[i]) * STREET_PROFILE_MAX_GRADE;
      joined[i] = Math.min(joined[i + 1] + step, Math.max(joined[i + 1] - step, joined[i]));
    }
  }
  return joined;
}

function makeStreet(kind: Street["kind"], points: CellPoint[], ground: Ground, startHeight: number | null, endHeight: number | null): Street {
  const shaped = resample(chaikin(points, 3), 3);
  return {
    kind,
    points: shaped,
    heights: streetProfile(shaped, ground, startHeight, endHeight),
    widthScale: kind === "main" ? MAIN_STREET_WIDTH : SIDE_STREET_WIDTH,
    taperEnds: false,
  };
}

// ------------------------------------------------------------------------------------------------
// The layout

/**
 * Lays out one settlement: main streets from each gate in to the square, side streets branching off
 * them along the easiest ground, and houses on plots lining every street.
 *
 * Every placement is checked against the terrain rather than assumed to fit: a street only goes
 * where its grade is walkable and the ground is dry, a side street stops where the slope or another
 * street says so, and a house only stands where its footprint is dry and level enough to be
 * flattened into a plot - which on a hillside naturally gives a looser, terraced village instead of
 * a grid.
 */
function layoutSettlement(
  seed: number,
  site: SettlementSite,
  siteGates: SettlementGate[],
  nearbyRoads: RoadLine[],
  sampleTerrain: TerrainSampler,
): SettlementLayout {
  const rng = mulberry32(deriveSeed(seed, SETTLEMENT_LAYOUT_SALT + site.id));
  const between = ([lo, hi]: [number, number]): number => lo + rng() * (hi - lo);
  const tier = site.style.tiers[site.tier]!;
  const houseStyle = site.style.houses;
  const ground = createGround(sampleTerrain);

  // The square: a level patch at the centre, at the average height of the ground it covers.
  let squareSum = 0;
  for (let i = 0; i < 9; i++) {
    const a = (i / 8) * Math.PI * 2;
    const r = i === 8 ? 0 : tier.squareRadius * 0.7;
    squareSum += ground.height(site.x + Math.cos(a) * r, site.z + Math.sin(a) * r);
  }
  const square: SettlementSquare = { x: site.x, z: site.z, radius: tier.squareRadius, y: squareSum / 9 };

  // A settlement no road reached still gets a way in; one reached from a single direction also gets
  // a street out the far side, so a hamlet at the end of a road is a street, not a cul-de-sac.
  const gates = [...siteGates];
  if (gates.length === 0) {
    const gate = chooseGate(site, site.x + 1, site.z, gates, sampleTerrain, Math.PI);
    if (gate) gates.push(gate);
  }
  const streetEnds: SettlementGate[] = [...gates];
  if (gates.length === 1) {
    const back = chooseGate(site, site.x - Math.cos(gates[0].angle), site.z - Math.sin(gates[0].angle), gates, sampleTerrain);
    if (back) streetEnds.push(back);
  }

  const streets: Street[] = [];
  const streetNodes = new Set<number>();
  for (const gate of streetEnds) {
    // Straight in from the gate first, continuing the line the road arrived on, then routed.
    const inward = {
      x: gate.x - Math.cos(gate.angle) * STREET_GATE_STRAIGHT,
      z: gate.z - Math.sin(gate.angle) * STREET_GATE_STRAIGHT,
    };
    const route = routeStreet(inward, { x: site.x, z: site.z }, site, ground, streetNodes);
    if (!route) continue;
    for (const p of route) streetNodes.add((Math.round(p.x / STREET_GRID) + 32768) * 65536 + (Math.round(p.z / STREET_GRID) + 32768));
    streets.push(makeStreet("main", [{ x: gate.x, z: gate.z }, ...straightenStreet(route, ground)], ground, gate.roadHeight, square.y));
  }

  // Side streets: at intervals along each main street, the easiest straight line off to one side.
  // Each remembers its main street and where along it, to which side, it leaves it.
  const mainStreets = [...streets];
  const leaves: ({ parent: number; s: number; side: number } | null)[] = streets.map(() => null);
  // A side street keeps at least a row of plots - the shallowest the style rolls, and both streets'
  // level ground - from every other street, its own main street included once it is past the corner:
  // no wedge of ground too narrow for a plot between two streets.
  const rowClearance = plotFront(1) * 2 + houseStyle.plotDepth[0];
  for (const [mainIndex, main] of mainStreets.entries()) {
    const arcs = arcLengths(main.points);
    const total = arcs[arcs.length - 1];
    for (let s = 18 + between(SIDE_STREET_SPACING) * 0.5; s < total - square.radius - 8; s += between(SIDE_STREET_SPACING)) {
      if (rng() >= tier.sideStreetChance) continue;
      const at = pointAt(main, arcs, s);
      const side = rng() < 0.5 ? 1 : -1;
      const length = between(tier.sideStreetLength);
      let bestPoints: CellPoint[] | null = null;
      let bestScore = -Infinity;
      // Straight out to this side (the street's normal), or angled up to 40 degrees either way.
      const normalAngle = Math.atan2(at.tx * side, -at.tz * side);
      for (const offset of [0, 0.35, -0.35, 0.7, -0.7]) {
        const dirX = Math.cos(normalAngle + offset);
        const dirZ = Math.sin(normalAngle + offset);
        let reached = 0;
        let previous = at.y;
        let climb = 0;
        for (let d = 3; d <= length; d += 3) {
          const x = at.x + dirX * d;
          const z = at.z + dirZ * d;
          if ((x - site.x) ** 2 + (z - site.z) ** 2 > (site.radius - 6) ** 2) break;
          if (!buildable(ground.sample(x, z), 6)) break;
          const h = ground.height(x, z);
          if (Math.abs(h - previous) / 3 > STREET_STRAIGHT_MAX_GRADE) break;
          if (d > 10 && streets.some((other) => other !== main && distanceToPolyline(x, z, other.points) < Math.max(SIDE_STREET_CLEARANCE, rowClearance))) break;
          // Off its main street steeply enough that the ground between them widens to a row soon.
          if (d > 10 && distanceToPolyline(x, z, main.points) < Math.min(d * 0.7, rowClearance)) break;
          if (d > 6 && nearbyRoads.some((road) => distanceToPolyline(x, z, road.points) < SIDE_STREET_CLEARANCE)) break;
          climb += Math.abs(h - previous);
          previous = h;
          reached = d;
        }
        if (reached < tier.sideStreetLength[0]) continue;
        const score = reached - climb * 4 - Math.abs(offset) * 6;
        if (score > bestScore) {
          bestScore = score;
          bestPoints = [
            { x: at.x, z: at.z },
            { x: at.x + dirX * reached, z: at.z + dirZ * reached },
          ];
        }
      }
      if (bestPoints) {
        streets.push(makeStreet("side", bestPoints, ground, at.y, null));
        leaves.push({ parent: mainIndex, s, side });
      }
    }
  }

  // Plots: the town's land cut along both sides of every street, main streets first so they fill up
  // best, a house on each (see plots.ts) - its plot's size and where on it it stands its building's.
  // The plots are cut with their own rolls, the same each time they are cut: cut again without a bare
  // side street, every other row rolls as it did, and the buildings measured are measured once.
  const plotSeed = deriveSeed(seed, SETTLEMENT_LAYOUT_SALT + site.id + PLOT_SALT);
  const measured = new Map<string, ReturnType<typeof measureBuilding>>();
  const measureOnce = (building: BuildingDef, variant: number): ReturnType<typeof measureBuilding> => {
    const key = `${building.id}:${variant}`;
    let model = measured.get(key);
    if (!model) measured.set(key, (model = measureBuilding(building, seed, variant)));
    return model;
  };
  const cutPlots = () => {
    // Rolls of their own for each thing, so one street fewer changes nothing else.
    const rollsFor = (what: number): (() => number) => mulberry32(deriveSeed(plotSeed, what));
    let rng = rollsFor(1);
    const between = ([lo, hi]: [number, number]): number => lo + rng() * (hi - lo);
    const houses: House[] = [];
    // Every street and road near the settlement as points every few metres, each with how far a house
    // footprint has to keep from it: clear of the line's level ground by enough that the plot's
    // levelling, which fades out toward a road (see terrainSampler.ts), is at full strength across the
    // whole footprint. In road-width units (see RoadQuery.distance), so it holds for a main street as
    // wide as a road just as for a narrow side street.
    //
    // Points along the lines, tested against the footprint rectangle - not the footprint's corners
    // tested against the lines: a narrow street can pass straight between the corners of a big house.
    const obstaclePoints: { x: number; z: number; clearance: number }[] = [];
    const addObstacle = (points: CellPoint[], clearance: number): void => {
      for (const p of resample(points, 3)) {
        if ((p.x - site.x) ** 2 + (p.z - site.z) ** 2 < (site.radius + 30) ** 2) obstaclePoints.push({ x: p.x, z: p.z, clearance });
      }
    };
    for (const street of streets) addObstacle(street.points, (ROAD_HALF_WIDTH + 3.2) * street.widthScale);
    for (const road of nearbyRoads) addObstacle(road.points, ROAD_HALF_WIDTH + 3.5);
    /** Distance from a point to a rectangle (0 inside). */
    const gapToRectangle = (px: number, pz: number, x: number, z: number, ux: number, uz: number, hw: number, hd: number): number => {
      const dx = px - x;
      const dz = pz - z;
      const along = Math.abs(dx * ux + dz * uz) - hw;
      const across = Math.abs(-dx * uz + dz * ux) - hd;
      return Math.hypot(Math.max(0, along), Math.max(0, across));
    };
    // How many of each of the style's buildings stand so far - for their min and max.
    const built = new Map<StyleBuilding, number>();
    /** Which of the style's buildings may stand on a plot this far out (a fraction of the radius)
     *  along a street of this kind: those still short of their min if any are, else all of them.
     *  `owedFirst` false: as if nothing were still owed - for the house after an owed one gave up at a
     *  spot, so a building too big for the stretch it is owed on does not leave the stretch empty. */
    const choicesFor = (kind: StreetKind, ring: number, owedFirst = true): StyleBuilding[] => {
      const fits = houseStyle.buildings.filter(
        (entry) =>
          (entry.tiers === null || entry.tiers.includes(site.tier)) &&
          (entry.streets === null || entry.streets.includes(kind)) &&
          ring >= entry.ring[0] &&
          ring <= entry.ring[1] &&
          (entry.max === null || (built.get(entry) ?? 0) < entry.max),
      );
      const wanted = owedFirst ? fits.filter((entry) => (built.get(entry) ?? 0) < entry.min) : [];
      const rest = fits.filter((entry) => entry.weight > 0);
      return wanted.length > 0 ? wanted : rest.length > 0 || !owedFirst ? rest : fits;
    };
    /** One of them, by weight - evenly where none has any (a building wanted only for its min). */
    const pickFrom = (choices: StyleBuilding[]): StyleBuilding => {
      const total = choices.reduce((sum, entry) => sum + entry.weight, 0);
      if (total <= 0) return choices[Math.floor(rng() * choices.length)];
      let pick = rng() * total;
      return choices.find((entry) => (pick -= entry.weight) < 0) ?? choices[choices.length - 1];
    };
    const pickOf = <T,>(list: T[]): T => list[Math.floor(rng() * list.length)];

    // The land: along each side of each street a row of plots, back to a line parallel to it - each
    // row's depth rolled here (right side, left side) - and the roads near, which take none.
    const plotLines: PlotLine[] = [
      ...streets.map((street, k) => {
        rng = rollsFor(100 + k);
        return { points: street.points, widthScale: street.widthScale, kind: street.kind, depth: [between(houseStyle.plotDepth), between(houseStyle.plotDepth)] as [number, number], junction: street.kind === "main" };
      }),
      ...nearbyRoads.map((road) => ({ points: road.points, widthScale: road.widthScale ?? 1, kind: "road" as const, depth: [0, 0] as [number, number] })),
    ];
    // The town's outline: an octagon, turned at random, its corners a little in or out - plots along
    // its edge get straight backs, not the bows a circle gives.
    rng = rollsFor(2);
    const turn = rng() * Math.PI * 2;
    const outline: CellPoint[] = Array.from({ length: OUTLINE_CORNERS }, (_, c) => {
      const angle = turn + (c / OUTLINE_CORNERS) * Math.PI * 2;
      const reach = site.radius * between(OUTLINE_REACH);
      return { x: site.x + Math.cos(angle) * reach, z: site.z + Math.sin(angle) * reach };
    });
    const territory = measureTerritory(site, outline, square, plotLines, (x, z) => buildable(ground.sample(x, z), 4));
    const keyOf = (street: number, side: number): SideKey => street * 2 + (side > 0 ? 1 : 0);
    // Where side streets leave each main street's side: no house stands across one, and the plots
    // either side of it run up to its middle - corner plots, fronting both streets.
    const crossings = new Map<SideKey, [number, number][]>();
    streets.forEach((street, k) => {
      const leave = leaves[k];
      if (!leave) return;
      const half = plotFront(street.widthScale);
      const key = keyOf(leave.parent, leave.side);
      crossings.set(key, [...(crossings.get(key) ?? []), [leave.s - half, leave.s + half]]);
    });
    const plotHouse: (number | null)[] = [];
    const plotDoor: (CellPoint | null)[] = [];

    // Twice along every street: first only the buildings the style owes (its min), at the first
    // plots where they may stand; then everything else round them.
    const plansBySide = new Map<SideKey, LotPlan[]>();
    const isOwed = (entry: StyleBuilding): boolean => (built.get(entry) ?? 0) < entry.min && (entry.tiers === null || entry.tiers.includes(site.tier));
    for (const owedPass of [true, false]) {
    for (const [streetIndex, street] of streets.entries()) {
      if (owedPass && !houseStyle.buildings.some(isOwed)) break;
      const arcs = arcLengths(street.points);
      const total = arcs[arcs.length - 1];
      const streetHalf = ROAD_HALF_WIDTH * street.widthScale;
      const front = plotFront(street.widthScale);
      for (const side of [1, -1]) {
        const key = keyOf(streetIndex, side);
        rng = rollsFor((owedPass ? 5000 : 1000) + key);
        const across = crossings.get(key) ?? [];
        const crosses = (a: number, b: number): [number, number] | undefined => across.find(([lo, hi]) => a < hi && b > lo);
        /** The last plot cut on this side, and where it ends - a small gap after it is taken into it. */
        let last: LotPlan | null = null;
        /** Every plot cut on this side, both passes. */
        const sidePlans = plansBySide.get(key) ?? [];
        plansBySide.set(key, sidePlans);
        let s = 0;
        // The row's back line: every plot along this side reaches back to it (or to where the ground
        // stops being this row's - another row's, the town's edge, water).
        const rowDepth = plotLines[streetIndex].depth[side > 0 ? 1 : 0];
        // A building that did not fit is tried a few steps further on before another is picked - so
        // one wanted near the square is not given up on at the first awkward plot.
        let pending: {
          entry: StyleBuilding;
          variant: number;
          width: number;
          depth: number;
          sides: number;
          setback: number;
          along: PlotAlong;
          place: PlotDepth;
          tries: number;
          doors: BuildingDoor[];
        } | null = null;
        /** Whether an owed building just gave up here: the next pick is from the ordinary choices. */
        let owedGaveUp = false;
        while (s < total - 3) {
          // Past a plot the first pass cut.
          const taken = owedPass ? undefined : sidePlans.find((plan) => s >= plan.s0 && s < plan.s1);
          if (taken) {
            s = taken.s1;
            last = taken;
            continue;
          }
          const crossing = crosses(s, s + 0.01);
          if (crossing) {
            // The plot before runs on to the side street's middle, if it ended near; the next starts there.
            const middle = (crossing[0] + crossing[1]) / 2;
            if (last && crossing[0] - last.s1 < PLOT_GAP_MERGE) last.s1 = middle;
            s = crossing[1];
            last = { key, s0: middle, s1: middle, depth: 0 };
            continue;
          }
          // A building that may stand here, and its own variant of it: the model says how much ground
          // it takes.
          const spot = pointAt(street, arcs, s);
          const ring = Math.hypot(spot.x - site.x, spot.z - site.z) / site.radius;
          if (pending && !choicesFor(street.kind, ring).includes(pending.entry) && !choicesFor(street.kind, ring, false).includes(pending.entry)) pending = null;
          if (!pending) {
            const choices = owedPass ? choicesFor(street.kind, ring).filter(isOwed) : choicesFor(street.kind, ring, !owedGaveUp);
            owedGaveUp = false;
            if (choices.length === 0) {
              s += 2.5;
              continue;
            }
            const entry = pickFrom(choices);
            const variant = Math.floor(rng() * BUILDING_VARIANT_SPACE);
            const model = measureOnce(entry.building, variant);
            const plot = entry.building.plot;
            pending = {
              entry,
              variant,
              width: model.halfWidth * 2,
              depth: model.halfDepth * 2,
              // The plot's ground at its sides, rolled once for this house wherever it is tried.
              sides: plot ? between(plot.sides) : 0,
              setback: between(houseStyle.setback),
              along: plot ? pickOf(plot.at.along) : "centre",
              place: plot ? pickOf(plot.at.depth) : "front",
              tries: 0,
              doors: model.doors,
            };
            if (!owedPass && rng() >= tier.plotFill) {
              // Left as open ground.
              s += (pending.width + pending.sides * 2) * 0.8;
              pending = null;
              last = null;
              continue;
            }
          }
          const { entry, variant, width, depth, setback, along, place } = pending;
          const building = entry.building;
          /** The house here on a plot `sides` wide at each side, back to the row's line: its plot's
           *  frontage if it stands, else null. */
          const tryPlot = (sides: number): number | null => {
            // Along the street: the plot's frontage, the house across it as its building says - left
            // as seen from the street is back along the street on its left side, on along it on its right.
            const frontage = width + sides * 2;
            const s1 = s + frontage;
            // (It may run on past the street's end - into the junction at the centre: what ground
          // there is past it is another row's or a street's, and the plot simply stops.)
          if (crosses(s, s1) || sidePlans.some((plan) => s < plan.s1 && s1 > plan.s0)) return null;
            const leftEnd = side > 0 ? s + width / 2 : s1 - width / 2;
            const rightEnd = side > 0 ? s1 - width / 2 : s + width / 2;
            const houseS = along === "left" ? leftEnd : along === "right" ? rightEnd : s + frontage / 2;
            const at = pointAt(street, arcs, Math.min(total, houseS));
            // Normal pointing away from the street on this side; the house faces back along it.
            const nx = -at.tz * side;
            const nz = at.tx * side;
            // From the street back: its front wall `setback` past the street's level ground, its yard
            // what is left to the row's back line - at least what its building needs - and a house
            // standing back or in the middle has all or half of it in front.
            const yard = rowDepth - (streetHalf + setback - front) - depth;
            // (One still owed - the style's min - takes what yard the row leaves: a village has its inn.)
          const owed = (built.get(entry) ?? 0) < entry.min;
          if (yard < (owed ? 0 : building.plot?.yard ?? 0)) return null;
            const yardInFront = place === "back" ? yard : place === "middle" ? yard / 2 : 0;
            const offset = streetHalf + setback + yardInFront + depth / 2;
            const x = at.x + nx * offset;
            const z = at.z + nz * offset;
            const ux = at.tx;
            const uz = at.tz;
            const hw = width / 2;
            const hd = depth / 2;
            // (Inside the outline: its plot is - see territory.holds below.)
            const fromCentre = Math.hypot(x - site.x, z - site.z);
            if (fromCentre - Math.max(hw, hd) < square.radius + 2) return null;
            // The floor is at street level (see HOUSE_FLOOR_ABOVE_STREET). Footprint - corners, edge
            // midpoints and centre - has to be dry, and near enough that level to be flattened to it.
            const floor = at.y + HOUSE_FLOOR_ABOVE_STREET;
            for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [-1, 0], [1, 0], [0, 0]]) {
              const px = x + ux * hw * a - uz * hd * b;
              const pz = z + uz * hw * a + ux * hd * b;
              if (!buildable(ground.sample(px, pz), 4)) return null;
              if (Math.abs(ground.height(px, pz) - floor) > HOUSE_MAX_CUT_FILL) return null;
            }
            if (obstaclePoints.some((o) => gapToRectangle(o.x, o.z, x, z, ux, uz, hw, hd) < o.clearance)) return null;
            // The plot: its stretch of the street side, as deep as the house and its yard reach - and
            // the whole footprint, with a little room round it, on it and on no other.
            const plan: LotPlan = { key, s0: s, s1, depth: rowDepth };
            const points: CellPoint[] = [];
            for (let a = -1; a <= 1.001; a += Math.min(1, 1.5 / hw)) {
              for (let b = -1; b <= 1.001; b += Math.min(1, 1.5 / hd)) {
                points.push({ x: x + ux * (hw + 0.5) * a + nx * (hd + 0.5) * b, z: z + uz * (hw + 0.5) * a + nz * (hd + 0.5) * b });
              }
            }
            const reach = territory.holds(plan, points);
            if (!reach) return null;
            plan.s0 = reach.s0;
            plan.s1 = reach.s1;
            // A small gap since the last plot is taken into this one: no slivers of nobody's ground.
            if (!owedPass && last && s - last.s1 < PLOT_GAP_MERGE) plan.s0 = Math.max(plan.s0 - PLOT_GAP_MERGE, last.s1);
            else if (!owedPass && !last && s < PLOT_GAP_MERGE) plan.s0 = Math.min(plan.s0, 0);
            const plotIndex = territory.cut(plan);
            sidePlans.push(plan);
            last = plan;
            // Its doors turned as it is: its +z to its front (-n), its +x to (front z, -front x).
            const doors = pending!.doors.map((d) => ({ x: x - nz * d.x - nx * d.z, z: z + nx * d.x - nz * d.z, nx: -nz * d.nx - nx * d.nz, nz: nx * d.nx - nz * d.nz }));
            houses.push({ x, z, y: floor, frontX: -nx, frontZ: -nz, width, depth, building, variant, plot: plotIndex, doors });
            plotHouse[plotIndex] = houses.length - 1;
            plotDoor[plotIndex] = { x: doors[0].x, z: doors[0].z };
            built.set(entry, (built.get(entry) ?? 0) + 1);
            return plan.s1 - s;
          };
          // The plot as rolled; failing that as narrow as its kind takes - a house on cramped ground
          // keeps a narrow plot rather than going.
          const plotSpec = building.plot;
          const widths = plotSpec ? [pending.sides, plotSpec.sides[0], pending.sides + CORNER_SHIFT, pending.sides + CORNER_SHIFT * 2] : [0];
          let frontage: number | null = null;
          for (const sides of widths) {
            frontage = tryPlot(sides);
            if (frontage !== null) break;
          }
          s += frontage ?? 2.5;
          if (frontage === null && pending.tries + 1 >= PENDING_TRIES && (built.get(entry) ?? 0) < entry.min) owedGaveUp = true;
          if (frontage !== null || ++pending.tries >= PENDING_TRIES) pending = null;
        }
        // What is left of the row with no house on it, if too short to be worth leaving open, goes
        // to the plot beside it: between two plots (split between them), before the first, after
        // the last - for a main street that is on into the junction, its row carrying on past its
        // end (plots.ts). Not across a side street leaving.
        if (owedPass) continue;
        sidePlans.sort((a, b) => a.s0 - b.s0);
        const end = total + (street.kind === "main" ? site.radius : 0);
        for (let i = 0; i < sidePlans.length; i++) {
          const plan = sidePlans[i];
          const next = sidePlans[i + 1];
          if (next && next.s0 - plan.s1 > 0 && next.s0 - plan.s1 < LEFTOVER_MERGE && !crosses(plan.s1, next.s0)) {
            const middle = (plan.s1 + next.s0) / 2;
            plan.s1 = middle;
            next.s0 = middle;
          }
          if (i === 0 && plan.s0 > 0 && plan.s0 < LEFTOVER_MERGE && !crosses(0, plan.s0)) plan.s0 = -PLOT_GAP_MERGE;
          if (!next && total - plan.s1 < LEFTOVER_MERGE && !crosses(plan.s1, total)) plan.s1 = Math.max(plan.s1, end + PLOT_GAP_MERGE);
        }
      }
    }
    }
    const { plots, edges: plotEdges } = territory.finish(plotHouse, plotDoor);
    return { houses, plots, plotEdges, outline };
  };
  let cut = cutPlots();
  // A side street nothing was built along goes, and the land is cut again without it.
  const bare = streets.flatMap((street, k) => (street.kind === "side" && !cut.plots.some((plot) => plot.street === k && plot.house !== null) ? [k] : []));
  if (bare.length > 0) {
    for (const k of bare.reverse()) {
      streets.splice(k, 1);
      leaves.splice(k, 1);
    }
    cut = cutPlots();
  }
  const { houses, plots, plotEdges, outline } = cut;
  const yards = frontYards(plots, houses, streets);
  const { fences, gates: fenceGates } = planPlotFences(plots, plotEdges, houses, houseStyle, seed, mulberry32(deriveSeed(plotSeed, 3)));
  const yardProps = placeYardProps(plots, houses, yards, fenceGates, seed, mulberry32(deriveSeed(plotSeed, 4)), sampleTerrain);

  return { siteId: site.id, styleId: site.style.id, x: site.x, z: site.z, radius: site.radius, outline, gates: streetEnds, square, streets, houses, plots, plotEdges, fences, fenceGates, frontYards: yards, yardProps };
}

/** Every settlement's layout. Deterministic from the seed, sites, gates and terrain. */
export function generateSettlementLayouts(
  seed: number,
  sites: SettlementSite[],
  gates: SettlementGate[][],
  roads: RoadLine[],
  sampleTerrain: TerrainSampler,
): SettlementLayout[] {
  return sites.map((site) => {
    // Only the roads that come near enough to matter for house plots - measured to the line, not its
    // vertices, which on a simplified road can be hundreds of metres apart either side of a village.
    const reach = site.radius + 20;
    const nearbyRoads = roads.filter((road) => distanceToPolyline(site.x, site.z, road.points) < reach);
    return layoutSettlement(seed, site, gates[site.id] ?? [], nearbyRoads, sampleTerrain);
  });
}
