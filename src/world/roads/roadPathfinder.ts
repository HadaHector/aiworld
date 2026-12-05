import type { CellPoint } from "../cells/cellGrid";
import type { TerrainSampler } from "../terrain/terrainSampler";
import {
  ROAD_GRID,
  ROAD_EASY_GRADE,
  ROAD_MAX_GRADE,
  ROAD_GRADE_WEIGHT,
  ROAD_MIN_HEIGHT,
  ROAD_MAX_LAKE_FACTOR,
  ROAD_REUSE_DISCOUNT,
  ROAD_ALONGSIDE_PENALTY,
  ROAD_RIVER_CORRIDOR,
  ROAD_RIVER_CROSSING_WEIGHT,
  ROAD_JUNCTION_RIVER_CLEARANCE,
  ROAD_OFF_ZONE_PENALTY,
  ROAD_MAX_DETOUR_FACTOR,
  ROAD_MAX_EXPANSIONS,
  ROAD_HEURISTIC_WEIGHT,
} from "./roadConfig";

/** Grid coordinates packed into one number, so the open set and the caches can be plain Maps keyed
 *  by a primitive. The world is ~70 km across, so a 25-unit grid needs about 2800 either way. */
/** Spacing of the finer lattice a straightened chord is validated on, and how often the chord is
 *  sampled along its own length. */
const FINE_LATTICE = ROAD_GRID / 4;
const FINE_STEP = ROAD_GRID / 2;
// Half a step is judged from one sample of ground that is itself only roughly placed. An ordinary
// link holds it to the same limit as a whole step; a rescue or access link - there because nothing
// better was found, and an indirect road beats none - may cross a ridge this much steeper.
const ROAD_RESCUE_MIDDLE_GRADE = ROAD_MAX_GRADE * 1.5;

const KEY_OFFSET = 1 << 15;
const KEY_STRIDE = 1 << 16;

export function nodeKey(gx: number, gz: number): number {
  return (gx + KEY_OFFSET) * KEY_STRIDE + (gz + KEY_OFFSET);
}

function keyToGx(key: number): number {
  return Math.floor(key / KEY_STRIDE) - KEY_OFFSET;
}

function keyToGz(key: number): number {
  return (key % KEY_STRIDE) - KEY_OFFSET;
}

export function nodePoint(key: number): CellPoint {
  return { x: keyToGx(key) * ROAD_GRID, z: keyToGz(key) * ROAD_GRID };
}

/** What the cost function needs to know about one grid node. Cached across every link in the
 *  world: corridors overlap heavily near settlements and along shared trunks, and a terrain sample
 *  is by far the most expensive thing here. */
interface GroundNode {
  height: number;
  areaId: number;
  /** True where nothing can be built: open water, a lake, or ground below road level that is not
   *  a river channel (a river channel is below road level by construction and must stay passable,
   *  or no road could ever cross one). */
  blocked: boolean;
  inRiver: boolean;
  /** Distance to the nearest river's centreline - see ROAD_JUNCTION_RIVER_CLEARANCE. */
  riverGap: number;
}

/** Minimal binary heap over (key, priority). A sorted array would be O(n) per insert, and the open
 *  set routinely holds thousands of nodes. */
class Frontier {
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
      const parent = (i - 1) >> 1;
      if (this.costs[parent] <= this.costs[i]) break;
      this.swap(i, parent);
      i = parent;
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
        const left = i * 2 + 1;
        const right = left + 1;
        let smallest = i;
        if (left < this.costs.length && this.costs[left] < this.costs[smallest]) smallest = left;
        if (right < this.costs.length && this.costs[right] < this.costs[smallest]) smallest = right;
        if (smallest === i) break;
        this.swap(i, smallest);
        i = smallest;
      }
    }
    return top;
  }

  private swap(a: number, b: number): void {
    [this.keys[a], this.keys[b]] = [this.keys[b], this.keys[a]];
    [this.costs[a], this.costs[b]] = [this.costs[b], this.costs[a]];
  }
}

/** Whether a lattice node is off the road but next to it - one of its eight neighbours carries road. */
function besideRoad(key: number, roadNodes: Set<number>): boolean {
  if (roadNodes.has(key)) return false;
  const gx = keyToGx(key);
  const gz = keyToGz(key);
  for (const [dx, dz] of NEIGHBOUR_OFFSETS) if (roadNodes.has(nodeKey(gx + dx, gz + dz))) return true;
  return false;
}

const NEIGHBOUR_OFFSETS: [number, number][] = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
];

export interface PathRequest {
  from: CellPoint;
  to: CellPoint;
  /** The zones the link runs between. Anywhere else costs ROAD_OFF_ZONE_PENALTY. */
  zones: Set<number>;
  /** Grid nodes already carrying road - the discount that produces junctions and shared trunks. */
  roadNodes: Set<number>;
  /** Whether a road already runs from one node to the other (two road nodes need not be joined). */
  roadStep(a: number, b: number): boolean;
  /** Overrides ROAD_MAX_DETOUR_FACTOR, for the rescue pass. */
  detourFactor?: number;
  /** Ground the route may not enter (other than at its own two ends) - settlement interiors, so a
   *  road ends at a gate instead of cutting across the houses. */
  avoid?: { x: number; z: number; radius: number }[];
  /** What a step in a river's channel off the roads costs, in place of ROAD_RIVER_CROSSING_WEIGHT. */
  bridgeWeight?: number;
  /** What the distance still to go is counted at, in place of ROAD_HEURISTIC_WEIGHT: lower looks wider
   *  for roads to follow, and costs more search. */
  heuristicWeight?: number;
}

export interface PathResult {
  /** Grid node keys from start to goal, or null when no route exists inside the search bounds. */
  nodes: number[] | null;
  expansions: number;
  /** A failure that ran out of budget rather than out of reachable ground. The two mean opposite
   *  things - one is a link that needs a bigger search, the other a link that has no route - so
   *  they are counted apart rather than both being "failed". */
  capped: boolean;
}

export interface RoadPathfinder {
  findPath(request: PathRequest): PathResult;
  /**
   * Whether a straight run between two points is road-worthy: every lattice cell it passes through
   * is buildable, no step between consecutive cells exceeds the grade limit, and it enters no zone
   * that `zones` does not allow.
   *
   * Checked over the same lattice at the same resolution the route itself was checked over, which
   * is the point - a straightened line is validated exactly as strictly as the line it replaces,
   * unlike a smoothing pass, which moves the road onto ground nobody ever looked at.
   */
  chordIsClear(from: CellPoint, to: CellPoint, zones: Set<number>, graded?: boolean): boolean;
  /** How much of a straight run lies inside a river channel. Straightening uses it to refuse a
   *  chord that would spend longer in the water than the path it replaces. */
  riverLengthAlong(from: CellPoint, to: CellPoint): number;
  /** Which zone a routed node stands in, so a caller can allow straightening exactly the zones its
   *  own route already passed through. */
  zoneOfNode(key: number): number;
  /** Whether a road may meet another at this node: it is ROAD_JUNCTION_RIVER_CLEARANCE from any river. */
  clearOfRivers(key: number): boolean;
  /** Whether a node stands in a river's channel. */
  inRiver(key: number): boolean;
  /** How many distinct grid nodes have been sampled so far - the real cost of the whole pass. */
  sampleCount(): number;
}

/**
 * A* over a fixed world-aligned grid.
 *
 * Every link searches the same lattice, which is what lets two links that run the same way share
 * nodes exactly rather than nearly - the reuse discount is a set membership test, not a distance
 * threshold, and a shared trunk is literally the same nodes.
 */
export function createRoadPathfinder(sampleTerrain: TerrainSampler): RoadPathfinder {
  const ground = new Map<number, GroundNode>();
  // A second, finer cache for validating straightened chords - see chordGroundIsClear. Kept apart
  // from the lattice cache because the search must keep seeing exactly the lattice it plans on.
  const fine = new Map<number, GroundNode>();

  function groundAt(key: number): GroundNode {
    const cached = ground.get(key);
    if (cached) return cached;
    const { x, z } = nodePoint(key);
    const sample = sampleTerrain(x, z);
    const inRiver = sample.riverGap < ROAD_RIVER_CORRIDOR;
    const node: GroundNode = {
      height: sample.height,
      areaId: sample.primaryAreaId,
      inRiver,
      riverGap: sample.riverGap,
      blocked:
        !sample.isLand ||
        sample.lakeFactor > ROAD_MAX_LAKE_FACTOR ||
        (sample.height < ROAD_MIN_HEIGHT && !inRiver),
    };
    ground.set(key, node);
    return node;
  }

  /**
   * Cost of one step, as a multiple of the distance travelled.
   *
   * Below ROAD_EASY_GRADE the climb is free - a road genuinely does not care between level and a
   * gentle rise - and past it the square is what makes going over a hill lose to going around it.
   * Inside a river channel the grade limit is suspended entirely: banks are cut at exactly
   * ROAD_MAX_GRADE, so enforcing it would make every river in the world impassable.
   */
  function stepCost(from: GroundNode, to: GroundNode, distance: number, zones: Set<number>, roadFactor: number, middle: GroundNode, middleLimit: number, bridgeWeight: number): number {
    // The ground half way along the step too: nodes are ROAD_GRID apart, and a ridge narrower than
    // that (a boundary hill's, say) can stand between two nodes at the same height and never be
    // seen from either - the road then climbs it and drops down the other side as steeply as it
    // likes (seen at seed 1430684961, 998,368 to 1050,315: 25 units up and 33 down in 30).
    const ends = Math.abs(to.height - from.height) / distance;
    const halves = Math.max(Math.abs(middle.height - from.height), Math.abs(to.height - middle.height)) / (distance / 2);
    const grade = middle.inRiver ? ends : Math.max(ends, halves);
    if (!to.inRiver && (ends > ROAD_MAX_GRADE || halves > middleLimit)) return Infinity;

    const excess = Math.max(0, grade - ROAD_EASY_GRADE);
    let multiplier = 1 + ROAD_GRADE_WEIGHT * (excess / ROAD_EASY_GRADE) ** 2;
    if (to.inRiver) multiplier += bridgeWeight;
    if (!zones.has(to.areaId)) multiplier *= ROAD_OFF_ZONE_PENALTY;
    return distance * multiplier * roadFactor;
  }

  /** The lattice cells a straight run passes through, in order. Stepping at a quarter of the grid
   *  is fine enough that consecutive distinct cells are always neighbours, which is what lets the
   *  grade between them be judged exactly as a search step would be. */
  function cellsAlong(from: CellPoint, to: CellPoint): number[] {
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    const steps = Math.max(1, Math.ceil(length / (ROAD_GRID / 4)));
    const cells: number[] = [];
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const key = nodeKey(
        Math.round((from.x + (to.x - from.x) * u) / ROAD_GRID),
        Math.round((from.z + (to.z - from.z) * u) / ROAD_GRID),
      );
      if (cells.length === 0 || cells[cells.length - 1] !== key) cells.push(key);
    }
    return cells;
  }

  /**
   * The second, finer gate: the chord's own ground rather than the ground at the lattice cells it
   * passes near.
   *
   * The cheap test above judges a chord by cell centres, which can sit up to half a grid step to
   * the side of the line - so a chord could pass while the ground the road would actually stand on
   * is steeper. Measured, that let 4.4% of 35-unit spans exceed the grade limit against 0.5% for
   * the unstraightened path. This walks the line itself, on its own finer cache, and is only
   * reached for chords the cheap test has already accepted.
   */
  function fineGroundAt(x: number, z: number): GroundNode {
    const key = nodeKey(Math.round(x / FINE_LATTICE), Math.round(z / FINE_LATTICE));
    const cached = fine.get(key);
    if (cached) return cached;
    const sample = sampleTerrain(x, z);
    const inRiver = sample.riverGap < ROAD_RIVER_CORRIDOR;
    const node: GroundNode = {
      height: sample.height,
      areaId: sample.primaryAreaId,
      inRiver,
      riverGap: sample.riverGap,
      blocked: !sample.isLand || sample.lakeFactor > ROAD_MAX_LAKE_FACTOR || (sample.height < ROAD_MIN_HEIGHT && !inRiver),
    };
    fine.set(key, node);
    return node;
  }

  function chordGroundIsClear(from: CellPoint, to: CellPoint): boolean {
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    const steps = Math.max(1, Math.ceil(length / FINE_STEP));
    let previousHeight: number | null = null;
    let previousInRiver = false;

    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const x = from.x + (to.x - from.x) * u;
      const z = from.z + (to.z - from.z) * u;
      const node = fineGroundAt(x, z);
      if (node.blocked) return false;

      if (previousHeight !== null && !node.inRiver && !previousInRiver) {
        if (Math.abs(node.height - previousHeight) / (length / steps) > ROAD_MAX_GRADE) return false;
      }
      previousHeight = node.height;
      previousInRiver = node.inRiver;
    }
    return true;
  }

  function riverLengthAlong(from: CellPoint, to: CellPoint): number {
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    const steps = Math.max(1, Math.ceil(length / FINE_STEP));
    let inside = 0;
    for (let i = 0; i < steps; i++) {
      const u = (i + 0.5) / steps;
      if (fineGroundAt(from.x + (to.x - from.x) * u, from.z + (to.z - from.z) * u).inRiver) inside += length / steps;
    }
    return inside;
  }

  /**
   * A short chord - a piece of a rounded corner's arc - judged on the ground itself, point by point.
   * The lattice cells it touches are bigger than it is and include neighbours it never goes near,
   * and the fine cache gives every point in a 13-unit cell the height of whichever was asked first,
   * so on a hillside either one calls an arc a cliff and leaves the corner sharp.
   */
  function shortChordIsClear(from: CellPoint, to: CellPoint, zones: Set<number>, graded: boolean): boolean {
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    const steps = Math.max(1, Math.ceil(length / 3));
    let previous: { height: number; inRiver: boolean } | null = null;
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const sample = sampleTerrain(from.x + (to.x - from.x) * u, from.z + (to.z - from.z) * u);
      const inRiver = sample.riverGap < ROAD_RIVER_CORRIDOR;
      if (!sample.isLand || sample.lakeFactor > ROAD_MAX_LAKE_FACTOR || (sample.height < ROAD_MIN_HEIGHT && !inRiver)) return false;
      if ((i === 0 || i === steps) && !zones.has(sample.primaryAreaId)) return false;
      if (!graded && previous && !inRiver && !previous.inRiver && Math.abs(sample.height - previous.height) / (length / steps) > ROAD_MAX_GRADE) return false;
      previous = { height: sample.height, inRiver };
    }
    return true;
  }

  function chordIsClear(from: CellPoint, to: CellPoint, zones: Set<number>, graded = false): boolean {
    // A graded run (a switchback) is judged on everything but its slope - the caller judges that
    // over the whole run - and only short pieces of one are ever asked about.
    if (graded || Math.hypot(to.x - from.x, to.z - from.z) < FINE_STEP) return shortChordIsClear(from, to, zones, graded);
    const cells = cellsAlong(from, to);
    let previous: GroundNode | null = null;
    let previousPoint: CellPoint | null = null;

    for (const key of cells) {
      const node = groundAt(key);
      if (node.blocked) return false;
      if (!zones.has(node.areaId)) return false;

      const point = nodePoint(key);
      if (previous && previousPoint) {
        const distance = Math.hypot(point.x - previousPoint.x, point.z - previousPoint.z);
        const grade = Math.abs(node.height - previous.height) / distance;
        if (!node.inRiver && !previous.inRiver && grade > ROAD_MAX_GRADE) return false;
      }
      previous = node;
      previousPoint = point;
    }
    return chordGroundIsClear(from, to);
  }

  function nearRiver(current: number, next: number, dx: number, dz: number, roadNodes: Set<number>, fromGround: GroundNode, toGround: GroundNode): boolean {
    const clear = (node: GroundNode): boolean => node.riverGap >= ROAD_JUNCTION_RIVER_CLEARANCE;
    // Joining, leaving, or stepping across from one road to another: not by a river either.
    if (roadNodes.has(current) || roadNodes.has(next)) return !clear(fromGround) || !clear(toGround);
    if (dx === 0 || dz === 0) return false;
    const a = nodeKey(keyToGx(current) + dx, keyToGz(current));
    const b = nodeKey(keyToGx(current), keyToGz(current) + dz);
    return roadNodes.has(a) && roadNodes.has(b) && (!clear(groundAt(a)) || !clear(groundAt(b)) || !clear(fromGround) || !clear(toGround));
  }

  function findPath({ from, to, zones, roadNodes, roadStep, detourFactor, avoid = [], bridgeWeight = ROAD_RIVER_CROSSING_WEIGHT, heuristicWeight = ROAD_HEURISTIC_WEIGHT }: PathRequest): PathResult {
    const startKey = nodeKey(Math.round(from.x / ROAD_GRID), Math.round(from.z / ROAD_GRID));
    const goalKey = nodeKey(Math.round(to.x / ROAD_GRID), Math.round(to.z / ROAD_GRID));
    if (startKey === goalKey) return { nodes: [startKey], expansions: 0, capped: false };

    const goal = nodePoint(goalKey);
    const start = nodePoint(startKey);
    const straight = Math.hypot(goal.x - start.x, goal.z - start.z);
    // The search is confined to an ellipse with the endpoints as foci: any node whose detour via
    // it exceeds the budget cannot be on an acceptable route, so it is never expanded. This is
    // what bounds the search, far more than the expansion cap below.
    const middleLimit = detourFactor === undefined ? ROAD_MAX_GRADE : ROAD_RESCUE_MIDDLE_GRADE;
    const detourBudget = straight * (detourFactor ?? ROAD_MAX_DETOUR_FACTOR);

    const cameFrom = new Map<number, number>();
    const bestCost = new Map<number, number>([[startKey, 0]]);
    const frontier = new Frontier();
    frontier.push(startKey, straight * heuristicWeight);
    const settled = new Set<number>();
    let expansions = 0;

    while (frontier.size > 0 && expansions < ROAD_MAX_EXPANSIONS) {
      const current = frontier.pop();
      if (settled.has(current)) continue;
      settled.add(current);
      expansions++;

      if (current === goalKey) {
        const nodes: number[] = [current];
        let step = current;
        while (step !== startKey) {
          step = cameFrom.get(step)!;
          nodes.push(step);
        }
        nodes.reverse();
        return { nodes, expansions, capped: false };
      }

      const fromGround = groundAt(current);
      const gx = keyToGx(current);
      const gz = keyToGz(current);
      const costSoFar = bestCost.get(current)!;

      for (const [dx, dz] of NEIGHBOUR_OFFSETS) {
        const nextKey = nodeKey(gx + dx, gz + dz);
        if (settled.has(nextKey)) continue;

        const next = nodePoint(nextKey);
        const toGoal = Math.hypot(goal.x - next.x, goal.z - next.z);
        if (Math.hypot(next.x - start.x, next.z - start.z) + toGoal > detourBudget) continue;

        const toGround = groundAt(nextKey);
        if (toGround.blocked) continue;
        if (nextKey !== goalKey && avoid.some((c) => (next.x - c.x) ** 2 + (next.z - c.z) ** 2 < c.radius * c.radius)) continue;

        const distance = dx !== 0 && dz !== 0 ? ROAD_GRID * Math.SQRT2 : ROAD_GRID;
        // Both ends, not the destination alone - see ROAD_REUSE_DISCOUNT.
        const onRoad = roadNodes.has(current) && roadNodes.has(nextKey);
        // Near a river a route keeps to itself: it neither joins nor leaves a road there (a step
        // with one end on the network), nor cuts across one between nodes (a diagonal past two of
        // its nodes) - each would be a junction by the water. See ROAD_JUNCTION_RIVER_CLEARANCE.
        if (!roadStep(current, nextKey) && nearRiver(current, nextKey, dx, dz, roadNodes, fromGround, toGround)) continue;
        const alongside = !onRoad && besideRoad(current, roadNodes) && besideRoad(nextKey, roadNodes);
        const from = nodePoint(current);
        const middle = fineGroundAt((from.x + next.x) / 2, (from.z + next.z) / 2);
        const step = stepCost(fromGround, toGround, distance, zones, onRoad ? ROAD_REUSE_DISCOUNT : alongside ? ROAD_ALONGSIDE_PENALTY : 1, middle, middleLimit, onRoad ? ROAD_RIVER_CROSSING_WEIGHT : bridgeWeight);
        if (!Number.isFinite(step)) continue;

        const candidate = costSoFar + step;
        const known = bestCost.get(nextKey);
        if (known !== undefined && known <= candidate) continue;
        bestCost.set(nextKey, candidate);
        cameFrom.set(nextKey, current);
        frontier.push(nextKey, candidate + toGoal * heuristicWeight);
      }
    }

    return { nodes: null, expansions, capped: expansions >= ROAD_MAX_EXPANSIONS };
  }

  return {
    findPath,
    chordIsClear,
    riverLengthAlong,
    zoneOfNode: (key) => groundAt(key).areaId,
    clearOfRivers: (key) => groundAt(key).riverGap >= ROAD_JUNCTION_RIVER_CLEARANCE,
    inRiver: (key) => groundAt(key).inRiver,
    sampleCount: () => ground.size + fine.size,
  };
}
