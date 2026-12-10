import { CAVE_MOUTH, type CaveMouthSite } from "../dungeons/caveMouths";
import type { CellPoint } from "../cells/cellGrid";
import { SEA_LEVEL } from "../cells/areaField";
import type { TerrainSampler } from "../terrain/terrainSampler";
import type { TreeCover } from "../foliage/treeScatter";
import type { BuildingDef } from "../buildings/buildingTypes";
import type { RoadLine } from "../roads/roadField";
import type { SettlementGate } from "../settlements/gates";
import type { House } from "../settlements/settlementLayout";
import { measureBuilding } from "../buildings/buildingGenerator";
import { HOUSE_FLOOR_ABOVE_STREET, HOUSE_MAX_CUT_FILL } from "../settlements/settlementConfig";
import { smoothstep } from "../mathUtils";
import { deriveSeed, mulberry32 } from "../rng";
import type { BoundaryOpeningSpec, CompoundDoor, CompoundPlace, CompoundSpec, FeatureKindDef, TrailDestination } from "./featureTypes";
import type { FeatureSite } from "./featureSites";
import { NO_TRACE, type Trace } from "./placementWhy";
import type { RoadNetwork } from "../roads/roadNetwork";
import { ROAD_HALF_WIDTH } from "../roads/roadConfig";
import { arrangeGroup, arrangeProp, setDown, type Arranged, type PlacedProp } from "../props/propGroups";
import { measureProp } from "../props/propGenerator";
import { compoundPads, createPadField } from "../settlements/padField";
import type { PropDef, Spill } from "../props/propTypes";
import { generateLine, type LineEnd, type LineRun } from "../props/propGenerator";
import type { BuildingModel } from "../buildings/buildingTypes";
import type { Vec3 } from "../buildings/buildingGeometry";
import { convexHull, offsetPolygon, perimeter, pointAt, polygonGap, rayHit, reachOf, rollYardUnit, scaled, translated } from "./yardShape";

/**
 * A compound (see FEATURES.md): a yard with buildings round it, entrances where its roads arrive and
 * trails leading off. It is sited in two halves, like a settlement. Before the roads, its spot is
 * chosen and everything about it that decides how big it is is rolled - the yard, the buildings
 * (measured, not built) - so the roads keep out of a circle that is sure to hold it. After the
 * roads, its gates known, it is laid out: lanes in from the gates, trails out, the buildings round
 * the rim.
 */

/** A compound's building as rolled: a variant of a building, measured - its width along the yard's
 *  rim and its depth back from it. */
export interface CompoundBuilding {
  building: BuildingDef;
  variant: number;
  width: number;
  depth: number;
  required: boolean;
  doorTo: CompoundDoor;
  place: CompoundPlace;
  /** Where its door is on its footprint's edge, in its own frame: x along its front, z out of it. */
  door: { x: number; z: number };
}

/** The open sea's nearest edge from a compound: the point where the land ends, the way to it
 *  (radians, as atan2(z, x)) and its distance from the compound's middle. */
export interface SeaShore {
  x: number;
  z: number;
  angle: number;
  distance: number;
}

/** A compound as sited, before the roads. */
export interface CompoundSite {
  x: number;
  z: number;
  /** The ground at its centre. */
  height: number;
  /** The height its yard is levelled to (`site.level`, metres over the sea), or null: the ground's mean over it. */
  fixedLevel?: number | null;
  yardRadius: number;
  /** A polygon yard's corners round its middle (`yard.shape: "polygon"`, see yardShape.ts) - its
   *  area that of a round of `yardRadius` - or null for a round one. */
  yardPolygon: CellPoint[] | null;
  /** How far the yard reaches from its middle: `yardRadius`, or a polygon's furthest corner. */
  yardReach: number;
  /** What it covers, once laid out, round its middle - a lane compound's: the hull round its fields,
   *  lane and buildings - its clearing measured from that (compoundGap) in place of its yard's round.
   *  Set by its layout; null (or missing) till then, and for the others. */
  covered?: CellPoint[] | null;
  /** A `rows` one's yard's width (its yardRadius half its length); 0 for the others. */
  yardWidth: number;
  /** The circle it stands within: its gates are on it, and other roads keep out of it. */
  radius: number;
  /** A polygon yard's reach across its long side (its local z, before it is turned), its buildings and
   *  margin included: how far a sea-facing one reaches inland, where `radius` is its reach along the shore. */
  across?: number;
  /** Required first, then largest - the order they are placed in. */
  buildings: CompoundBuilding[];
  trails: { to: TrailDestination; length: number }[];
  /** The open sea's edge it looks to (`site.nearSea`), or null for a compound that has none. */
  sea: SeaShore | null;
  /** Seeds its layout, so it is the same however the roads came out. */
  seed: number;
  /** A mine's adit (features/mine.json5, `compound.adit`): the mouth cut in the slope behind its yard. */
  adit?: CaveMouthSite;
  /** A roadside compound's road: the angles (from its middle) it leaves the yard at either way -
   *  its two ways in, kept free as a ring's gates are. Empty for one the roads come to. */
  roadAngles: number[];
  /** A `lane` compound's plan (see LanePlan); none for the others. */
  lane?: LanePlan;
}

/**
 * A `lane` compound (a farm) as planned, in its own frame round its middle, before it is turned to
 * its roads: its lane's `nodes` - its ends, and its bend if it has one (an L) - its field's crops,
 * rolled and measured, one to each strip (one strip, a homestead's field): each one's middle, and its
 * half-extents across its front and front to back - its front toward the lane's first leg, -z - side
 * by side along the lane, their fronts in line; and the box round all their fences, `field`.
 */
export interface LanePlan {
  nodes: CellPoint[];
  crops: { prop: PropDef; variant: number; x: number; z: number; halfWidth: number; halfDepth: number }[];
  field: { x: number; z: number; hw: number; hd: number };
}

/** A way into a compound: a road's gate, or a trail's start, and the direction it leaves in. */
export interface CompoundEntrance {
  kind: "road" | "trail";
  angle: number;
}

/** A compound laid out. Positions are world positions. */
export interface CompoundLayout {
  featureId: number;
  kindId: string;
  x: number;
  z: number;
  /** The yard: a round of `radius` at `y` - and the ground levelled with it out to `level`, under
   *  the buildings' fronts, corners and all, so each is come up to on the level. A polygon yard
   *  (see CompoundSite.yardPolygon) has `outline` too - its corners - and a polygon of level ground,
   *  `levelOutline`, in place of the round: `radius` and `level` then reach to their furthest corners. */
  yard: { x: number; z: number; y: number; radius: number; level: number; outline?: CellPoint[]; levelOutline?: CellPoint[] };
  entrances: CompoundEntrance[];
  /** In from each gate to the yard's rim - narrow road lines, graded from the road's level to the
   *  yard's. */
  lanes: RoadLine[];
  /** Out from the yard's rim, on the ground as it lies. */
  trails: RoadLine[];
  buildings: House[];
  /** Buildings rolled that found no room - a required one among them is a fault in the siting. */
  dropped: number;
  droppedRequired: number;
  /** Its props, set down by their anchors - their heights filled in once the ground is final (see
   *  settleProps). */
  props: PlacedProp[];
  /** Props (or groups) rolled that found no room, by id. */
  droppedProps: string[];
  /** How its level ground blends back to the ground round it (its kind's `pads`). */
  padBlend: { slope: number; min: number; max: number };
  /** The ground under and round each of its buildings and props painted (its kind's pads.spill), or
   *  none. */
  padSpill: Spill | null;
  /** Its lanes painted with this too, over the zone's road surface - a farm's lanes are dirt
   *  track whatever the biome's roads are (the owner, 2026-12-09) - or not (most compounds). */
  laneSpill?: Spill | null;
  /** Its boundary's runs, between its buildings and openings (see WallRun) - none without one. */
  walls: WallRun[];
  /** A mine's track (CompoundSite.adit): from the yard's middle out to just before its adit's mouth.
   *  Laid as a line prop once the ground is final; its carts stand on it (`at: "rails"`) and every
   *  other prop keeps off it. */
  rails?: CellPoint[];
  /** A mine's: its pads level nothing past its adit's slip's foot (see Pad.stop) - the hill it goes into. */
  padStop?: { x: number; z: number; ux: number; uz: number };
  /** The props its kind's list set down (placeProps) - not its gates, graves or portal: each on ground
   *  no steeper than PROP_MAX_SLOPE (see dropSteepProps). */
  looseProps?: PlacedProp[];
}

/**
 * A run of a compound's boundary: its wall (a line prop) along `points` - their ground `heights`
 * filled in once the ground is final (see settleOnGround) - and how each end is finished (see LineRun):
 * `breach`, where it has fallen.
 */
export interface WallRun {
  prop: PropDef;
  variant: number;
  points: CellPoint[];
  heights: number[];
  ends: [LineEnd, LineEnd];
  breach: boolean;
  /** For one not on the ground - a bridge - its width and how low its piers reach (see LineRun). */
  width?: number;
  base?: number;
}

/** A building variant is drawn from this many, as a settlement's houses are. */
const BUILDING_VARIANT_SPACE = 1 << 20;
/** Between the yard's rim and the buildings' fronts: trodden ground before their doors. */
const SETBACK = 5;
/** The yard's level ground reaches this far past the buildings' fronts - their furthest corners - under them. */
const LEVEL_UNDER_FRONTS = 1;
/** Kept between two buildings along the rim. */
const BUILDING_GAP = 3;
/** Past the buildings' furthest corners, inside the compound's circle - where its gates stand: a
 *  road's level ground (ROAD_HALF_WIDTH) and the few metres past it where a building's pad still
 *  gives way to it, so a road arriving along the circle at a gate never grades a building's ground. */
const RING_MARGIN = 14;
/** A lane is this wide next to a road (1), and kept this far clear either side of its middle. */
const LANE_WIDTH = 0.6;
const LANE_CLEARANCE = 8;
/** A trail is this wide next to a road (1), and keeps this far from any road: it leads out into the
 *  wood, and stops short of a road rather than meet it. A trail left shorter than TRAIL_MIN_LENGTH
 *  past the compound's circle is not made. */
const TRAIL_WIDTH = 0.35;
const TRAIL_ROAD_CLEARANCE = 25;
const TRAIL_MIN_LENGTH = 15;
/** How many directions a trail is tried in. */
const TRAIL_DIRECTIONS = 72;
/** Props on the shore: tried along it this far either side of the sea trail's foot, every step
 *  metres, the edge looked for this far along each line, the origin this far inland of the water's
 *  edge, a prop at least this long (metres) wanting water under it from this far out. */
const SHORE_MIN_SPAN = 8;
/** Piers share the yard's frontage between them, the outer ones this share of its half-length out. */
const PIER_SPREAD = 0.75;
const SHORE_STEP = 3;
const SHORE_SEARCH = 12;
const SHORE_INSET = 0.4;
const SHORE_LONG = 8;
const SHORE_WET_FROM = 1.2;
/** Beach props: from this far back of the water's edge, out to this far either side of the way down. */
const BEACH_SET_BACK = 1.5;
const BEACH_SPAN = 18;
/** A trail to the sea may leave this far (radians) off straight toward it: the nearest of the
 *  directions tried and the one either side - or, where a building or a road is in the way of those,
 *  up to 30 degrees off. */
const SEA_TRAIL_TURNS = [(Math.PI * 2 / 72) * 1.5, Math.PI / 6];
/** Room on the rim kept for each road a compound may take and each trail: no more of the rim than
 *  this share of it is built on, so a building never has to stand in a gate's way. */
const RIM_FILL = 0.8;
/** A yard that cannot hold its buildings grows, but never past this times its largest roll; then
 *  its least buildings are left out instead. */
const YARD_MAX_GROWTH = 1.6;
/** How steps round the rim a building is tried at. */
const RING_STEPS = 180;

const COMPOUND_LAYOUT_SALT = 905;

function roll(range: [number, number], rng: () => number): number {
  return range[0] + (range[1] - range[0]) * rng();
}

/** Half the angle a width takes up on a circle of radius r. */
function halfAngle(width: number, r: number): number {
  return Math.atan2(width / 2, r);
}

/**
 * What a compound of this kind will hold, rolled before it is sited: its yard, its buildings
 * (measured) and its trails, and from them the circle it needs. The rim is checked to hold every
 * building with room for its entrances; a yard too small for them grows, and past that the least
 * of its buildings that are not required are left out.
 */
export function planCompound(
  kind: FeatureKindDef,
  worldSeed: number,
  rng: () => number,
): Omit<CompoundSite, "x" | "z" | "height" | "roadAngles"> {
  // (A `rows` one returns early, below, once its buildings are measured.)
  const spec = kind.compound!;
  let yardRadius = roll(spec.yard.radius, rng);
  const buildings: CompoundBuilding[] = [];
  for (const entry of spec.buildings) {
    const count = entry.count[0] + Math.floor(rng() * (entry.count[1] - entry.count[0] + 1));
    for (let k = 0; k < count; k++) {
      if (rng() >= entry.chance) continue;
      const variant = Math.floor(rng() * BUILDING_VARIANT_SPACE);
      const { halfWidth, halfDepth, door } = measureBuilding(entry.building, worldSeed, variant);
      buildings.push({ building: entry.building, variant, width: halfWidth * 2, depth: halfDepth * 2, required: entry.required, doorTo: entry.doorTo, place: entry.place, door });
    }
  }
  // Required first, then largest: the order they are placed in, so a required one never finds the
  // rim taken by one that is not.
  buildings.sort((a, b) => Number(b.required) - Number(a.required) || b.width - a.width);
  const trails = spec.trails.flatMap((trail) => (rng() < trail.chance ? [{ to: trail.to, length: roll(trail.length, rng) }] : []));

  // A `rows` one: its yard long and narrow, a building at each end - its circle round them all.
  if (spec.arrangement === "rows") {
    const yardWidth = roll(spec.yard.width ?? spec.yard.radius, rng);
    // (Turned to face its door to the yard, a building may lie either way: its longer side counts.)
    const reach = (place: CompoundPlace): number => Math.max(0, ...buildings.filter((b) => b.place === place).map((b) => Math.max(b.depth, b.width) + ROWS_END_GAP));
    const along = yardRadius + Math.max(reach("head"), reach("foot"));
    const across = yardWidth / 2 + ROWS_WALL_SET_BACK + reach("side");
    return { yardRadius, yardPolygon: null, yardReach: yardRadius, yardWidth, radius: Math.hypot(along, across) + RING_MARGIN, buildings, trails, sea: null, seed: Math.floor(rng() * 0x7fffffff) };
  }

  if (spec.arrangement === "lane") return planLane(kind, worldSeed, rng, buildings, trails);

  // A road running through takes the rim twice, as two gates would.
  const entrances = (spec.arrangement === "roadside" ? 2 : (kind.road?.links[1] ?? 0)) + trails.length;
  // A polygon yard: its corners rolled once on the unit circle, scaled to the yard's radius as it grows.
  let unit = spec.yard.polygon ? rollYardUnit(spec.yard.polygon.points, spec.yard.polygon.weights, rng) : null;
  if (unit && spec.yard.polygon) {
    // Stretched along x (and squeezed across, its area kept); a sea-facing compound is turned along its shore later.
    const [lo, hi] = spec.yard.polygon.elongate;
    const aspect = hi > lo ? lo + rng() * (hi - lo) : lo;
    if (aspect > 1) unit = unit.map((p) => ({ x: p.x * Math.sqrt(aspect), z: p.z / Math.sqrt(aspect) }));
  }
  if (unit) {
    // Its rim (the yard moved out by SETBACK) is what the buildings and entrances share, in metres.
    const rimLength = (): number => perimeter(offsetPolygon(scaled(unit, yardRadius), SETBACK));
    const needsMetres = (): number => entrances * 2 * LANE_CLEARANCE + buildings.reduce((sum, b) => sum + b.width + BUILDING_GAP, 0);
    const maxPolygonYard = spec.yard.radius[1] * YARD_MAX_GROWTH;
    while (needsMetres() > rimLength() * RIM_FILL) {
      if (yardRadius < maxPolygonYard) {
        yardRadius = Math.min(maxPolygonYard, yardRadius + 1);
        continue;
      }
      const optional = buildings.map((b) => !b.required).lastIndexOf(true);
      if (optional < 0) break;
      buildings.splice(optional, 1);
    }
    const yardPolygon = scaled(unit, yardRadius);
    const rim = offsetPolygon(yardPolygon, SETBACK);
    // The furthest of the buildings' corners: each stands on an edge of the rim, its middle
    // somewhere along it and its width reaching half past, out to its depth.
    let furthest = reachOf(rim);
    for (let i = 0; i < rim.length; i++) {
      const a = rim[i];
      const b = rim[(i + 1) % rim.length];
      const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const dx = (b.x - a.x) / length;
      const dz = (b.z - a.z) / length;
      const out = a.x * dz - a.z * dx;
      const along = [a.x * dx + a.z * dz, b.x * dx + b.z * dz];
      for (const building of buildings) {
        const edge = Math.max(Math.abs(along[0]), Math.abs(along[1])) + building.width / 2;
        furthest = Math.max(furthest, Math.hypot(Math.abs(out) + building.depth, edge));
      }
    }
    const across = Math.max(...rim.map((p) => Math.abs(p.z))) + Math.max(0, ...buildings.map((b) => b.depth)) + RING_MARGIN;
    return { yardRadius, yardPolygon, yardReach: reachOf(yardPolygon), yardWidth: 0, radius: furthest + RING_MARGIN, across: Math.min(across, furthest + RING_MARGIN), buildings, trails, sea: null, seed: Math.floor(rng() * 0x7fffffff) };
  }
  const needed = (): number => {
    const r = yardRadius + SETBACK;
    let angle = entrances * 2 * halfAngle(LANE_CLEARANCE * 2, r);
    for (const b of buildings) angle += 2 * halfAngle(b.width + BUILDING_GAP, r);
    return angle;
  };
  const maxYard = spec.yard.radius[1] * YARD_MAX_GROWTH;
  while (needed() > Math.PI * 2 * RIM_FILL) {
    if (yardRadius < maxYard) {
      yardRadius = Math.min(maxYard, yardRadius + 1);
      continue;
    }
    const optional = buildings.map((b) => !b.required).lastIndexOf(true);
    if (optional < 0) break;
    buildings.splice(optional, 1);
  }
  // Out to the furthest of the buildings' back corners - a wide one's reach past its back's middle.
  const furthest = Math.max(yardRadius + SETBACK, ...buildings.map((b) => Math.hypot(yardRadius + SETBACK + b.depth, b.width / 2)));
  return {
    yardRadius,
    yardPolygon: null,
    yardReach: yardRadius,
    yardWidth: 0,
    radius: furthest + RING_MARGIN,
    buildings,
    trails,
    sea: null,
    seed: Math.floor(rng() * 0x7fffffff),
  };
}

// Where a compound may go: dry ground, clear of water and zone borders (whose hills it has no
// business on), as level across its whole circle as its kind asks.
const MIN_HEIGHT = 3;
/** A yard of a fixed `site.level` is filled up to it: a low beach will do, so long as it is dry. */
const MIN_LEVELLED_HEIGHT = 0.5;
const MAX_LAKE_FACTOR = 0.02;
const RIVER_CLEARANCE = 15;
const BORDER_CLEARANCE = 30;
/** How far the ground under it may stand off a plane through it - a ridge or a dip across it - as a
 *  share of its radius: a big camp's circle may be as uneven as a small one's, in proportion. */
const MAX_UNEVENNESS = 0.1;
const MAX_UNEVENNESS_LEVELLED = 0.2;
/** Tree cover is judged out to this times its radius: the wood it stands in, not the clearing. */
const COVER_REACH = 1.8;

const SEA_DIRECTIONS = 16;
/** A sea-facing compound keeps its buildings off this much (radians, either side) of the way to the
 *  water: the yard opens on the shore, its buildings stand behind it. */
const SEA_CONE = (80 * Math.PI) / 180;
/** A polygon yard's seafront: its edges facing the sea within this angle, and any whose middle
 *  is more than this many metres seaward of its centre, take no building. */
const SEA_FRONT = (60 * Math.PI) / 180;
const SEA_FRONT_DEPTH = 3;
const SEA_STEP = 8;
/** Open sea: water this far on past the edge, straight on and a little to either side. */
const SEA_OPEN = [40, 80, 120, 160];
const SEA_OPEN_SIDE = 100;
/** The most the ground may stand above the water at its edge, and fall from the yard to it per
 *  metre - a cliff coast has no way down to boats. */
const SEA_MAX_EDGE_HEIGHT = 8;
const SEA_MAX_FALL = 0.5;
/** A yard of a fixed `site.level` may stand on ground this far from it (it is cut or filled to the level). */
const LEVEL_TOLERANCE = 10;
/** A jetty's deck stands this far over the water, whatever the bank beside it is. */
const SHORE_DECK = 1.2;

/**
 * The nearest open-sea edge within `reach` of a point: marched out each way to the first water, the
 * edge found to a metre, and kept only where sea - not a pocket of it, a bay too small to sail
 * from - lies on beyond it. Null where there is none.
 */
export function findSea(x: number, z: number, reach: number, sampleTerrain: TerrainSampler): SeaShore | null {
  let best: SeaShore | null = null;
  for (let k = 0; k < SEA_DIRECTIONS; k++) {
    const angle = (k / SEA_DIRECTIONS) * Math.PI * 2;
    const ux = Math.cos(angle);
    const uz = Math.sin(angle);
    let from = 0;
    let hit = -1;
    for (let d = SEA_STEP; d <= reach; d += SEA_STEP) {
      if (!sampleTerrain(x + ux * d, z + uz * d).isLand) { hit = d; break; }
      from = d;
    }
    if (hit < 0 || (best && hit >= best.distance)) continue;
    let lo = from;
    let hi = hit;
    for (let i = 0; i < 3; i++) {
      const mid = (lo + hi) / 2;
      if (sampleTerrain(x + ux * mid, z + uz * mid).isLand) lo = mid;
      else hi = mid;
    }
    const open = SEA_OPEN.every((past) => !sampleTerrain(x + ux * (hi + past), z + uz * (hi + past)).isLand)
      && [-0.45, 0.45].every((turn) => !sampleTerrain(x + Math.cos(angle + turn) * (hi + SEA_OPEN_SIDE), z + Math.sin(angle + turn) * (hi + SEA_OPEN_SIDE)).isLand);
    if (open) best = { x: x + ux * lo, z: z + uz * lo, angle, distance: lo };
  }
  return best;
}

/** A candidate's height and area and how good it is (0-1), or null where the compound cannot go. */
export function evaluateCompound(
  x: number,
  z: number,
  spec: CompoundSpec,
  radius: number,
  sampleTerrain: TerrainSampler,
  treeCover: TreeCover,
  trace: Trace = NO_TRACE,
  /** How far its yard reaches (`site.nearSea` is measured from the yard's edge). */
  yardReach = radius,
  /** A sea-facing one's reach inland (CompoundSite.across): its ground is judged over an oval, `radius`
   *  along the shore and this across it, not the whole circle. */
  across = radius,
): { height: number; areaId: number; score: number; sea: SeaShore | null } | null {
  const here = sampleTerrain(x, z);
  const minHeight = spec.site.level !== null ? SEA_LEVEL + MIN_LEVELLED_HEIGHT : MIN_HEIGHT;
  if (!trace.test("land", here.isLand ? 1 : 0, 1, 1)) return null;
  if (!trace.test("height", here.height, minHeight, Infinity)) return null;
  // A yard at a fixed height is cut or filled to it: the ground may not stand far from it.
  if (spec.site.level !== null && !trace.test("levelGap", Math.abs(here.height - (SEA_LEVEL + spec.site.level)), -Infinity, LEVEL_TOLERANCE)) return null;
  if (!trace.test("lake", here.lakeFactor, -Infinity, MAX_LAKE_FACTOR)) return null;
  if (!trace.test("riverGap", here.riverGap, radius + RIVER_CLEARANCE, Infinity)) return null;
  if (!trace.test("borderGap", here.areaBorderGap, radius + BORDER_CLEARANCE, Infinity)) return null;

  // The sea's edge it looks down to, with a walkable way to it: its yard's edge within `nearSea` of the
  // water, its buildings on the land side.
  let sea: SeaShore | null = null;
  const nearSea = spec.site.nearSea;
  if (nearSea) {
    sea = findSea(x, z, yardReach + nearSea[1], sampleTerrain);
    if (!trace.test("sea", sea ? sea.distance - yardReach : Infinity, nearSea[0], nearSea[1]) || !sea) return null;
    const edge = sampleTerrain(sea.x, sea.z);
    if (!trace.test("seaEdgeHeight", edge.height, -Infinity, SEA_MAX_EDGE_HEIGHT)) return null;
    if (!trace.test("seaFall", (here.height - edge.height) / sea.distance, -Infinity, SEA_MAX_FALL)) return null;
  }

  // The ground across its circle: its grade (the plane through it) and how far it stands off that.
  // Every point of it must be dry land (stopping at the first that is not).
  const ring: { dx: number; dz: number; h: number }[] = [];
  // (A sea-facing one lies along the shore: an oval, its long axis across the way to the water.)
  const oval = sea && across < radius;
  const reachAt = (a: number): number => {
    if (!oval) return radius;
    const along = a - (sea!.angle + Math.PI / 2);
    return 1 / Math.hypot(Math.cos(along) / radius, Math.sin(along) / across);
  };
  for (const share of [0.5, 1]) {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const dx = Math.cos(a) * reachAt(a) * share;
      const dz = Math.sin(a) * reachAt(a) * share;
      // (Toward the sea its circle reaches over the water: only the ground of the yard counts there.)
      if (sea && share * radius > yardReach && angleBetween(Math.atan2(dz, dx), sea.angle) < SEA_CONE) {
        ring.push({ dx, dz, h: here.height });
        continue;
      }
      const sample = sampleTerrain(x + dx, z + dz);
      if (!trace.test("ringLand", sample.isLand ? 1 : 0, 1, 1)) return null;
      if (!trace.test("ringHeight", sample.height, minHeight, Infinity)) return null;
      if (!trace.test("ringLake", sample.lakeFactor, -Infinity, MAX_LAKE_FACTOR)) return null;
      ring.push({ dx, dz, h: sample.height });
    }
  }
  const outer = ring.slice(8);
  // The plane through it: across opposite points of the outer ring (their distances differ on an oval).
  const gx = (outer[0].h - outer[4].h) / (outer[0].dx - outer[4].dx);
  const gz = (outer[2].h - outer[6].h) / (outer[2].dz - outer[6].dz);
  const grade = Math.hypot(gx, gz);
  if (!trace.test("grade", grade, spec.site.grade[0], spec.site.grade[1])) return null;
  const unevenness = Math.max(...ring.map((p) => Math.abs(p.h - (here.height + gx * p.dx + gz * p.dz))));
  // A yard cut and filled to its level (`site.level`) may stand on rougher ground than one laid on it.
  const maxUnevenness = (spec.site.level !== null ? MAX_UNEVENNESS_LEVELLED : MAX_UNEVENNESS) * radius;
  if (!trace.test("unevenness", unevenness, -Infinity, maxUnevenness)) return null;

  // The wood round it.
  const slope = grade / Math.sqrt(1 + grade * grade);
  let cover = 0;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const px = x + Math.cos(a) * radius * COVER_REACH;
    const pz = z + Math.sin(a) * radius * COVER_REACH;
    const sample = sampleTerrain(px, pz);
    cover += treeCover(px, pz, { height: sample.height, surfaceHeight: sample.height, slope, sample }) / 8;
  }
  if (!trace.test("cover", cover, spec.site.cover[0], Infinity)) return null;

  const level = 1 - unevenness / maxUnevenness;
  const wooded = spec.site.cover[1] > spec.site.cover[0] ? Math.min(1, (cover - spec.site.cover[0]) / (spec.site.cover[1] - spec.site.cover[0])) : 1;
  const nearWater = spec.site.nearWater;
  const score =
    nearWater === null
      ? 0.45 * level + 0.55 * wooded
      : 0.35 * level + 0.45 * wooded + 0.2 * (1 - smoothstep(radius + RIVER_CLEARANCE, nearWater, here.riverGap));
  return { height: here.height, areaId: here.primaryAreaId, score, sea };
}

/** Distance past a compound's yard, 0 inside it. */
export function compoundGap(site: CompoundSite, x: number, z: number): number {
  if (site.covered) return polygonGap(site.covered, x - site.x, z - site.z);
  if (site.yardPolygon) return polygonGap(site.yardPolygon, x - site.x, z - site.z);
  return Math.max(0, Math.hypot(x - site.x, z - site.z) - site.yardRadius);
}

/** The arcs of the rim already taken - by entrances and by buildings - as [centre, half-width]. */
type Arc = [number, number];

/** The way round between two places on a loop of length `period` (a circle's angle, or a polygon's
 *  perimeter in metres). */
function angleBetween(a: number, b: number, period = Math.PI * 2): number {
  const d = Math.abs(a - b) % period;
  return d > period / 2 ? period - d : d;
}

function overlaps(arcs: Arc[], centre: number, half: number, period = Math.PI * 2): boolean {
  return arcs.some(([c, h]) => angleBetween(c, centre, period) < h + half);
}

/** How far a point is from a polyline. */
function distanceToLine(points: CellPoint[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lengthSq = dx * dx + dz * dz;
    const u = lengthSq > 0 ? Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / lengthSq)) : 0;
    best = Math.min(best, Math.hypot(x - a.x - u * dx, z - a.z - u * dz));
  }
  return best;
}

/**
 * Lays a compound out, once its roads are built. `gates` are where they arrived, on its circle.
 *
 * 1. The yard: level at the ground's mean height over it.
 * 2. A lane in from each gate to the yard's rim.
 * 3. Its buildings, required first and then largest, round the rim, fronts to the yard, each where
 *    the ground under it needs the least cut and fill and clear of the lanes and of each other. One
 *    that fits nowhere within HOUSE_MAX_CUT_FILL is tried again without that limit if it is
 *    required, and is left out otherwise.
 * 4. Each trail out through the rim that leaves, as far from the roads' gates as it can be and
 *    clear of every road round it - so the felling lies away from the way in - stopping short of
 *    any road it would still meet.
 */
export function layoutCompound(
  featureId: number,
  kind: FeatureKindDef,
  site: CompoundSite,
  gates: SettlementGate[],
  roadLines: RoadLine[],
  sampleTerrain: TerrainSampler,
  worldSeed: number,
): CompoundLayout {
  if (site.roadAngles.length > 0) return layoutRoadside(featureId, kind, site, roadLines, sampleTerrain, worldSeed);
  if (site.lane) return layoutLane(featureId, kind, site, gates, roadLines, sampleTerrain, worldSeed);
  if (kind.compound!.arrangement === "rows") return layoutRows(featureId, kind, site, gates, roadLines, sampleTerrain, worldSeed);
  if (site.yardPolygon) return layoutPolygonRing(featureId, kind, site, gates, roadLines, sampleTerrain, worldSeed);
  const rng = mulberry32(deriveSeed(site.seed, COMPOUND_LAYOUT_SALT));
  const { x, z, yardRadius } = site;
  const rim = yardRadius + SETBACK;

  // The yard's level: the ground's mean over it - a mine's, its adit's floor (site.height), so the
  // yard and the mouth are one level and its track runs out to it flat.
  let sum = sampleTerrain(x, z).height;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    sum += sampleTerrain(x + Math.cos(a) * yardRadius * 0.7, z + Math.sin(a) * yardRadius * 0.7).height;
  }
  const y = site.adit ? site.height : site.fixedLevel ?? sum / 9;
  const rails = railsOf(site);
  const rimPoint = (angle: number, r: number): CellPoint => ({ x: x + Math.cos(angle) * r, z: z + Math.sin(angle) * r });

  // The gates' lanes.
  const taken: Arc[] = [];
  const entrances: CompoundEntrance[] = [];
  const lanes: RoadLine[] = [];
  const laneHalf = halfAngle(LANE_CLEARANCE * 2, rim);
  for (const gate of gates) {
    const angle = Math.atan2(gate.z - z, gate.x - x);
    entrances.push({ kind: "road", angle });
    taken.push([angle, laneHalf]);
    const inner = rimPoint(angle, yardRadius);
    lanes.push({ points: [{ x: gate.x, z: gate.z }, inner], heights: [gate.roadHeight ?? sampleTerrain(gate.x, gate.z).height, y], widthScale: LANE_WIDTH, taperEnds: false });
  }
  // A mine's track leaves the yard toward its adit: no building across it.
  if (rails) taken.push([Math.atan2(rails[1].z - z, rails[1].x - x), laneHalf]);
  // The way down to the sea is left clear of buildings (its trail is laid after them).
  const seaWay = site.sea ? site.sea.angle : null;

  // Buildings round the rim.
  const buildings: House[] = [];
  let dropped = 0;
  let droppedRequired = 0;
  const floor = y + HOUSE_FLOOR_ABOVE_STREET;
  const start = rng() * Math.PI * 2;
  for (const building of site.buildings) {
    const half = halfAngle(building.width + BUILDING_GAP, rim);
    const centreDistance = rim + building.depth / 2;
    let best: { angle: number; cost: number } | null = null;
    let bestAny: { angle: number; cost: number } | null = null;
    for (let step = 0; step < RING_STEPS; step++) {
      const angle = start + (step / RING_STEPS) * Math.PI * 2;
      if (overlaps(taken, angle, half) || (seaWay !== null && angleBetween(angle, seaWay) < SEA_CONE)) continue;
      const cx = x + Math.cos(angle) * centreDistance;
      const cz = z + Math.sin(angle) * centreDistance;
      // Along the rim (u) and out from the yard (w).
      const ux = -Math.sin(angle);
      const uz = Math.cos(angle);
      const wx = Math.cos(angle);
      const wz = Math.sin(angle);
      let worst = 0;
      let total = 0;
      let dry = true;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [-1, 0], [1, 0], [0, 0]]) {
        const sample = sampleTerrain(cx + ux * (building.width / 2) * a + wx * (building.depth / 2) * b, cz + uz * (building.width / 2) * a + wz * (building.depth / 2) * b);
        if (!sample.isLand || sample.lakeFactor > MAX_LAKE_FACTOR) dry = false;
        const off = Math.abs(sample.height - floor);
        worst = Math.max(worst, off);
        total += off;
      }
      if (!dry) continue;
      // A little chance in it, so two camps on the same ground do not come out alike.
      const cost = total / 9 + rng() * 0.3;
      if (!bestAny || cost < bestAny.cost) bestAny = { angle, cost };
      if (worst <= HOUSE_MAX_CUT_FILL && (!best || cost < best.cost)) best = { angle, cost };
    }
    const chosen = best ?? (building.required ? bestAny : null);
    if (!chosen) {
      dropped++;
      if (building.required) droppedRequired++;
      continue;
    }
    taken.push([chosen.angle, half]);
    buildings.push({
      x: x + Math.cos(chosen.angle) * centreDistance,
      z: z + Math.sin(chosen.angle) * centreDistance,
      y: floor,
      // Its front to the yard's middle.
      frontX: -Math.cos(chosen.angle),
      frontZ: -Math.sin(chosen.angle),
      width: building.width,
      depth: building.depth,
      building: building.building,
      variant: building.variant,
    });
  }

  // The yard's level ground: out under the buildings' fronts - a wide one's corners stand further
  // out than its middle, its front straight and the yard round.
  const level = Math.max(rim, ...buildings.map((b) => Math.hypot(rim, b.width / 2))) + LEVEL_UNDER_FRONTS;

  // Then the trails, through the rim the gates and the buildings leave.
  const trails: RoadLine[] = [];
  const reach = site.radius + Math.max(0, ...site.trails.map((t) => t.length)) + TRAIL_ROAD_CLEARANCE;
  const nearbyRoads = roadLines.filter((line) => distanceToLine(line.points, x, z) < reach);
  const roadClearance = (p: CellPoint): number => Math.min(Infinity, ...nearbyRoads.map((line) => distanceToLine(line.points, p.x, p.z)));
  for (const trail of site.trails) {
    // Out from the rim, wandering a little - a sea trail straight down to the water's edge.
    const toSea = trail.to === "sea" && site.sea;
    if (trail.to === "sea" && !site.sea) continue;
    const bend = toSea ? 0 : (rng() - 0.5) * 0.6;
    const length = toSea && site.sea ? Math.max(0, site.sea.distance - yardRadius) : trail.length;
    const pathFor = (angle: number): CellPoint[] => {
      const steps = Math.max(2, Math.ceil(length / 10));
      return Array.from({ length: steps + 1 }, (_, k) => {
        const t = k / steps;
        return rimPoint(angle + bend * t * t, yardRadius + length * t);
      });
    };
    let best: { angle: number; path: CellPoint[]; clear: boolean; spread: number; clearance: number } | null = null;
    for (const turnLimit of toSea ? SEA_TRAIL_TURNS : [Infinity]) {
      if (best) break;
      for (let k = 0; k < TRAIL_DIRECTIONS; k++) {
        const angle = (k / TRAIL_DIRECTIONS) * Math.PI * 2;
        if (toSea && site.sea && angleBetween(angle, site.sea.angle) > turnLimit) continue;
        if (overlaps(taken, angle, laneHalf)) continue;
        const path = pathFor(angle);
        const clearance = Math.min(...path.map(roadClearance));
        const spread = taken.length === 0 ? Math.PI : Math.min(...taken.map(([c]) => angleBetween(c, angle)));
        const candidate = { angle, path, clear: clearance >= TRAIL_ROAD_CLEARANCE, spread, clearance };
        // Clear of the roads first; then as far from the entrances as it can be - or, with no
        // direction clear, as far from the roads as it can get.
        if (!best || (candidate.clear && !best.clear) || (candidate.clear === best.clear && (candidate.clear ? candidate.spread > best.spread : candidate.clearance > best.clearance))) best = candidate;

      }
    }
    if (!best) continue;
    // Stopping short of a road it would still meet.
    const end = best.path.findIndex((p) => roadClearance(p) < TRAIL_ROAD_CLEARANCE);
    const points = end < 0 ? best.path : best.path.slice(0, end);
    if (points.length < 2 || Math.hypot(points[points.length - 1].x - x, points[points.length - 1].z - z) < (toSea ? yardRadius : site.radius + TRAIL_MIN_LENGTH)) continue;
    entrances.push({ kind: "trail", angle: best.angle });
    taken.push([best.angle, laneHalf]);
    // On the ground as it lies - but starting at the yard's level, where it leaves it.
    const heights = points.map((p, k) => (k === 0 ? y : sampleTerrain(p.x, p.z).height));
    trails.push({ points, heights, widthScale: TRAIL_WIDTH, taperEnds: false });
  }

  const boundary = kind.compound!.boundary ? layoutBoundary(kind.compound!.boundary, worldSeed, rng, buildings, lanes, trails, sampleTerrain, circleOutline(x, z, rim + GATE_SET_BACK)) : { walls: [], gates: [] };
  const padBlend = { slope: kind.compound!.pads.slope, min: kind.compound!.pads.blend[0], max: kind.compound!.pads.blend[1] };
  const ground = groundAhead(sampleTerrain, { x, z, y, radius: yardRadius, level }, buildings, padBlend);
  const { props, droppedProps, looseProps } = placeProps(kind.compound!, site, worldSeed, rng, buildings, lanes, trails, nearbyRoads, sampleTerrain, { x, z, yardRadius, rim }, boundary, rails, ground);
  return { featureId, kindId: kind.id, x, z, yard: { x, z, y, radius: yardRadius, level }, entrances, lanes, trails, buildings, dropped, droppedRequired, props, droppedProps, padBlend, padSpill: kind.compound!.pads.spill, walls: boundary.walls, rails, looseProps, padStop: padStopOf(site) };
}

/** A building keeps this far from a lane's middle - a polygon yard's buildings are found by where
 *  they stand, not only by the stretch of rim they take. */
const LANE_BUILDING_CLEARANCE = 4;

/**
 * A `ring` compound whose yard is a polygon (`yard.shape: "polygon"`, yardShape.ts): laid out as the
 * round one is - lanes in from the gates, its buildings round the rim, trails out, boundary, props -
 * but round the polygon. Each building stands against an edge of the rim (the yard moved out by
 * SETBACK), its front parallel to the edge, facing in. Where along the rim is measured in metres
 * round it, not by angle, and a building must clear the others as footprints too, for two on
 * neighbouring edges may meet at the corner between them.
 */
function layoutPolygonRing(
  featureId: number,
  kind: FeatureKindDef,
  site: CompoundSite,
  gates: SettlementGate[],
  roadLines: RoadLine[],
  sampleTerrain: TerrainSampler,
  worldSeed: number,
): CompoundLayout {
  const rng = mulberry32(deriveSeed(site.seed, COMPOUND_LAYOUT_SALT));
  const { x, z, yardRadius } = site;
  const yardRel = site.yardPolygon!;
  const rimRel = offsetPolygon(yardRel, SETBACK);
  const gateRel = offsetPolygon(yardRel, SETBACK + GATE_SET_BACK);
  const total = perimeter(rimRel);

  // The yard's level: the ground's mean over it - a mine's, its adit's floor (site.height), so the
  // yard and the mouth are one level and its track runs out to it flat.
  let sum = sampleTerrain(x, z).height;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    sum += sampleTerrain(x + Math.cos(a) * yardRadius * 0.7, z + Math.sin(a) * yardRadius * 0.7).height;
  }
  const y = site.adit ? site.height : site.fixedLevel ?? sum / 9;
  const rails = railsOf(site);
  const rimPoint = (angle: number, r: number): CellPoint => ({ x: x + Math.cos(angle) * r, z: z + Math.sin(angle) * r });

  // The gates' lanes, in to the yard's edge. `taken` is metres round the rim.
  const taken: Arc[] = [];
  const entrances: CompoundEntrance[] = [];
  const lanes: RoadLine[] = [];
  for (const gate of gates) {
    const angle = Math.atan2(gate.z - z, gate.x - x);
    entrances.push({ kind: "road", angle });
    taken.push([rayHit(rimRel, angle).s, LANE_CLEARANCE]);
    const inner = rimPoint(angle, rayHit(yardRel, angle).distance);
    lanes.push({ points: [{ x: gate.x, z: gate.z }, inner], heights: [gate.roadHeight ?? sampleTerrain(gate.x, gate.z).height, y], widthScale: LANE_WIDTH, taperEnds: false });
  }
  // A mine's track leaves the yard toward its adit: no building across it.
  if (rails) taken.push([rayHit(rimRel, Math.atan2(rails[1].z - z, rails[1].x - x)).s, LANE_CLEARANCE]);
  // The way down to the sea is left clear of buildings (its trail is laid after them).
  const seaWay = site.sea ? site.sea.angle : null;

  // Buildings against the rim's edges.
  const buildings: House[] = [];
  let dropped = 0;
  let droppedRequired = 0;
  const floor = y + HOUSE_FLOOR_ABOVE_STREET;
  const start = rng() * total;
  const boxOf = (house: House): Box => ({ x: house.x, z: house.z, ax: house.frontZ, az: -house.frontX, hw: house.width / 2, hd: house.depth / 2 });
  for (const building of site.buildings) {
    const half = (building.width + BUILDING_GAP) / 2;
    let best: { s: number; cost: number } | null = null;
    let bestAny: { s: number; cost: number } | null = null;
    for (let step = 0; step < RING_STEPS; step++) {
      const s = start + (step / RING_STEPS) * total;
      if (overlaps(taken, s, half, total)) continue;
      const edge = pointAt(rimRel, s);
      // Nothing on the seafront: no edge facing the sea, and none whose middle lies seaward of the yard's.
      if (seaWay !== null && (angleBetween(Math.atan2(edge.nz, edge.nx), seaWay) < SEA_FRONT || edge.x * Math.cos(seaWay) + edge.z * Math.sin(seaWay) > SEA_FRONT_DEPTH)) continue;
      // Out from the yard (w) and along the edge (u).
      const wx = edge.nx;
      const wz = edge.nz;
      const cx = x + edge.x + wx * (building.depth / 2);
      const cz = z + edge.z + wz * (building.depth / 2);
      const box: Box = { x: cx, z: cz, ax: -wz, az: wx, hw: building.width / 2, hd: building.depth / 2 };
      // At a corner two buildings on neighbouring edges may reach into each other.
      if (buildings.some((other) => boxGap(boxOf(other), box) < BUILDING_GAP) || lanes.some((lane) => lineToBox(lane.points, box) < LANE_BUILDING_CLEARANCE)) continue;
      let worst = 0;
      let totalOff = 0;
      let dry = true;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [-1, 0], [1, 0], [0, 0]]) {
        const sample = sampleTerrain(cx - wz * (building.width / 2) * a + wx * (building.depth / 2) * b, cz + wx * (building.width / 2) * a + wz * (building.depth / 2) * b);
        if (!sample.isLand || sample.lakeFactor > MAX_LAKE_FACTOR) dry = false;
        const off = Math.abs(sample.height - floor);
        worst = Math.max(worst, off);
        totalOff += off;
      }
      if (!dry) continue;
      const cost = totalOff / 9 + rng() * 0.3;
      if (!bestAny || cost < bestAny.cost) bestAny = { s, cost };
      if (worst <= HOUSE_MAX_CUT_FILL && (!best || cost < best.cost)) best = { s, cost };
    }
    const chosen = best ?? (building.required ? bestAny : null);
    if (!chosen) {
      dropped++;
      if (building.required) droppedRequired++;
      continue;
    }
    taken.push([chosen.s, half]);
    const edge = pointAt(rimRel, chosen.s);
    buildings.push({
      x: x + edge.x + edge.nx * (building.depth / 2),
      z: z + edge.z + edge.nz * (building.depth / 2),
      y: floor,
      // Its front to the yard, square to its edge.
      frontX: -edge.nx,
      frontZ: -edge.nz,
      width: building.width,
      depth: building.depth,
      building: building.building,
      variant: building.variant,
    });
  }

  // The yard's level ground: the yard moved out under the buildings' fronts - a wide one's corners
  // reaching past the rim's corners - so each is come up to on the level.
  const levelPoints = offsetPolygon(yardRel, SETBACK + LEVEL_UNDER_FRONTS);
  for (const house of buildings) {
    const front = { x: house.x + house.frontX * (house.depth / 2) - x, z: house.z + house.frontZ * (house.depth / 2) - z };
    const ux = -house.frontZ;
    const uz = house.frontX;
    for (const side of [-1, 1]) levelPoints.push({ x: front.x + ux * side * (house.width / 2 + LEVEL_UNDER_FRONTS) - house.frontX * LEVEL_UNDER_FRONTS, z: front.z + uz * side * (house.width / 2 + LEVEL_UNDER_FRONTS) - house.frontZ * LEVEL_UNDER_FRONTS });
  }
  // A mine's: on out along its track to its adit's mouth, as wide as RAIL_APRON there, so the yard
  // and the mouth are one level ground.
  if (rails) {
    const [a, b] = rails;
    const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const nx = -(b.z - a.z) / length;
    const nz = (b.x - a.x) / length;
    for (const side of [-1, 1]) levelPoints.push({ x: b.x - x + nx * side * RAIL_APRON, z: b.z - z + nz * side * RAIL_APRON });
  }
  const levelRel = convexHull(levelPoints);

  // Then the trails, out through the rim the gates and the buildings leave.
  const trails: RoadLine[] = [];
  const reach = site.radius + Math.max(0, ...site.trails.map((t) => t.length)) + TRAIL_ROAD_CLEARANCE;
  const nearbyRoads = roadLines.filter((line) => distanceToLine(line.points, x, z) < reach);
  const roadClearance = (p: CellPoint): number => Math.min(Infinity, ...nearbyRoads.map((line) => distanceToLine(line.points, p.x, p.z)));
  for (const trail of site.trails) {
    const toSea = trail.to === "sea" && site.sea;
    if (trail.to === "sea" && !site.sea) continue;
    const bend = toSea ? 0 : (rng() - 0.5) * 0.6;
    const pathFor = (angle: number): CellPoint[] => {
      const from = rayHit(yardRel, angle).distance;
      // A sea trail runs to the water's edge, however far that is from the yard's rim there.
      const length = toSea && site.sea ? Math.max(0, site.sea.distance - from) : trail.length;
      const steps = Math.max(2, Math.ceil(length / 10));
      return Array.from({ length: steps + 1 }, (_, k) => {
        const t = k / steps;
        return rimPoint(angle + bend * t * t, from + length * t);
      });
    };
    let best: { angle: number; path: CellPoint[]; clear: boolean; spread: number; clearance: number } | null = null;
    for (const turnLimit of toSea ? SEA_TRAIL_TURNS : [Infinity]) {
      if (best) break;
      for (let k = 0; k < TRAIL_DIRECTIONS; k++) {
        const angle = (k / TRAIL_DIRECTIONS) * Math.PI * 2;
        if (toSea && site.sea && angleBetween(angle, site.sea.angle) > turnLimit) continue;
        const s = rayHit(rimRel, angle).s;
        if (overlaps(taken, s, LANE_CLEARANCE, total)) continue;
        const path = pathFor(angle);
        if (buildings.some((house) => lineToBox(path, boxOf(house)) < 2)) continue;
        const clearance = Math.min(...path.map(roadClearance));
        const spread = taken.length === 0 ? total / 2 : Math.min(...taken.map(([c]) => angleBetween(c, s, total)));
        const candidate = { angle, path, clear: clearance >= TRAIL_ROAD_CLEARANCE, spread, clearance };
        if (!best || (candidate.clear && !best.clear) || (candidate.clear === best.clear && (candidate.clear ? candidate.spread > best.spread : candidate.clearance > best.clearance))) best = candidate;

      }
    }
    if (!best) continue;
    const end = best.path.findIndex((p) => roadClearance(p) < TRAIL_ROAD_CLEARANCE);
    const points = end < 0 ? best.path : best.path.slice(0, end);
    if (points.length < 2 || Math.hypot(points[points.length - 1].x - x, points[points.length - 1].z - z) < (toSea ? 0 : site.radius + TRAIL_MIN_LENGTH)) continue;
    entrances.push({ kind: "trail", angle: best.angle });
    taken.push([rayHit(rimRel, best.angle).s, LANE_CLEARANCE]);
    const heights = points.map((p, k) => (k === 0 ? y : sampleTerrain(p.x, p.z).height));
    trails.push({ points, heights, widthScale: TRAIL_WIDTH, taperEnds: false });
  }

  const boundary = kind.compound!.boundary ? layoutBoundary(kind.compound!.boundary, worldSeed, rng, buildings, lanes, trails, sampleTerrain, translated(gateRel, x, z)) : { walls: [], gates: [] };
  const padBlend = { slope: kind.compound!.pads.slope, min: kind.compound!.pads.blend[0], max: kind.compound!.pads.blend[1] };
  const ground = groundAhead(sampleTerrain, { x, z, y, radius: site.yardReach, level: reachOf(levelRel), levelOutline: translated(levelRel, x, z) }, buildings, padBlend, padStopOf(site));
  const { props, droppedProps, looseProps } = placeProps(kind.compound!, site, worldSeed, rng, buildings, lanes, trails, nearbyRoads, sampleTerrain, { x, z, yardRadius: site.yardReach, rim: reachOf(rimRel), shape: { yard: yardRel, rim: rimRel, gate: gateRel } }, boundary, rails, ground);
  return {
    featureId, kindId: kind.id, x, z,
    yard: { x, z, y, radius: site.yardReach, level: reachOf(levelRel), outline: translated(yardRel, x, z), levelOutline: translated(levelRel, x, z) },
    entrances, lanes, trails, buildings, dropped, droppedRequired, props, droppedProps,
    padBlend: { slope: kind.compound!.pads.slope, min: kind.compound!.pads.blend[0], max: kind.compound!.pads.blend[1] },
    padSpill: kind.compound!.pads.spill,
    walls: boundary.walls,
    rails,
    looseProps,
    padStop: padStopOf(site),
  };
}

/** A boundary is followed this finely - for where buildings and openings break it. */
const BOUNDARY_STEP = 0.25;
/** A boundary keeps this clear of a building's footprint (eaves and all - so its end stands under
 *  them, by the building's wall) - more than the half step its runs reach past their last step. */
const BOUNDARY_BUILDING_GAP = 0.2;
/** An opening `anywhere` keeps this far from any other opening and from a building. */
const OPENING_SPACING = 4;
/** A way in with no opening of its own kind is left this wide open: a lane, a trail. */
const ROAD_GAP = 5;
const TRAIL_GAP = 2.5;
/** A wall variant is drawn from this many. */
const WALL_VARIANT_SPACE = 1 << 20;

/** A closed outline - a boundary's line round a compound: its length, where it is `s` metres round
 *  (from its first point, wrapping), which way it runs there and which way is out, where round it
 *  its points are and which of them are corners (turning by more than OUTLINE_CORNER), and where a
 *  line crosses it. */
interface Outline {
  length: number;
  at(s: number): { x: number; z: number; dx: number; dz: number; outX: number; outZ: number };
  vertices: number[];
  corners: number[];
  crossing(line: CellPoint[]): number | null;
}

const OUTLINE_CORNER = 0.25;

function outlineOf(points: CellPoint[]): Outline {
  const n = points.length;
  const lengths = [0];
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    lengths.push(lengths[i] + Math.hypot(b.x - a.x, b.z - a.z));
  }
  const length = lengths[n];
  const cx = points.reduce((sum, p) => sum + p.x, 0) / n;
  const cz = points.reduce((sum, p) => sum + p.z, 0) / n;
  const wrap = (s: number): number => ((s % length) + length) % length;
  const turn = (i: number): number => {
    const a = points[(i - 1 + n) % n], p = points[i], b = points[(i + 1) % n];
    const ux = p.x - a.x, uz = p.z - a.z, vx = b.x - p.x, vz = b.z - p.z;
    return Math.abs(Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz));
  };
  return {
    length,
    vertices: lengths.slice(0, n),
    corners: lengths.slice(0, n).filter((_, i) => turn(i) > OUTLINE_CORNER),
    at(s) {
      const w = wrap(s);
      let i = 0;
      while (i < n - 1 && lengths[i + 1] <= w) i++;
      const a = points[i];
      const b = points[(i + 1) % n];
      const l = Math.max(1e-6, lengths[i + 1] - lengths[i]);
      const t = (w - lengths[i]) / l;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      const dx = (b.x - a.x) / l;
      const dz = (b.z - a.z) / l;
      // Out: square to it, away from the middle.
      const flip = -dz * (x - cx) + dx * (z - cz) >= 0 ? 1 : -1;
      return { x, z, dx, dz, outX: -dz * flip, outZ: dx * flip };
    },
    crossing(line) {
      for (let j = 0; j + 1 < line.length; j++) {
        const p = line[j];
        const q = line[j + 1];
        for (let i = 0; i < n; i++) {
          const a = points[i];
          const b = points[(i + 1) % n];
          const rx = q.x - p.x, rz = q.z - p.z, sx = b.x - a.x, sz = b.z - a.z;
          const den = rx * sz - rz * sx;
          if (Math.abs(den) < 1e-9) continue;
          const t = ((a.x - p.x) * sz - (a.z - p.z) * sx) / den;
          const u = ((a.x - p.x) * rz - (a.z - p.z) * rx) / den;
          if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return lengths[i] + u * (lengths[i + 1] - lengths[i]);
        }
      }
      return null;
    },
  };
}

/** A circle as an outline: a polygon of short sides. */
function circleOutline(x: number, z: number, radius: number): CellPoint[] {
  const sides = Math.max(32, Math.ceil((2 * Math.PI * radius) / 1));
  return Array.from({ length: sides }, (_, k) => ({ x: x + Math.cos((k / sides) * Math.PI * 2) * radius, z: z + Math.sin((k / sides) * Math.PI * 2) * radius }));
}

/**
 * A compound's boundary (see CompoundBoundarySpec), round its `outline` (any closed line - a circle
 * through a ring's buildings' sides, a rectangle round a churchyard), its buildings standing in it
 * as part of it: an opening across each lane and each trail where it crosses the outline (a gate
 * set in it, as its kind's openings say, or a plain gap), then its openings `anywhere`, each where
 * it fits, spread out; then its wall in runs between them all, each end finished to what it meets -
 * a gate or a gap (a free end), a building (the same), a breach (broken). A breach is a run of its
 * own, of fallen wall.
 */
function layoutBoundary(
  spec: NonNullable<CompoundSpec["boundary"]>,
  worldSeed: number,
  rng: () => number,
  buildings: House[],
  lanes: RoadLine[],
  trails: RoadLine[],
  sampleTerrain: TerrainSampler,
  outlinePoints: CellPoint[],
  anywhereAllowed: ((p: CellPoint) => boolean) | null = null,
): { walls: WallRun[]; gates: PlacedProp[] } {
  // Of several walls it may be made of, one for the whole boundary (no roll when there is but one).
  const wallProp = spec.walls.length > 1 ? spec.walls[Math.floor(rng() * spec.walls.length)] : spec.walls[0];
  const outline = outlineOf(outlinePoints);
  const steps = Math.max(16, Math.ceil(outline.length / BOUNDARY_STEP));
  const step = outline.length / steps;
  const sOf = (i: number): number => i * step;
  // What each step is: the wall (-1), a building in it (-2), or an opening (its index).
  const BUILT = -2;
  const WALL = -1;
  const at: number[] = new Array(steps).fill(WALL);
  const boxes = buildings.map((house): Box => ({ x: house.x, z: house.z, ax: house.frontZ, az: -house.frontX, hw: house.width / 2 + BOUNDARY_BUILDING_GAP, hd: house.depth / 2 + BOUNDARY_BUILDING_GAP }));
  for (let i = 0; i < steps; i++) {
    const p = outline.at(sOf(i));
    const ground = sampleTerrain(p.x, p.z);
    if (!ground.isLand || ground.lakeFactor > 0.02 || boxes.some((box) => lineToBox([p, p], box) === 0)) at[i] = BUILT;
  }
  /** The step nearest a place round it, and how many steps a width takes either side of it. */
  const stepOf = (s: number): number => ((Math.round(s / step) % steps) + steps) % steps;
  // Its steps either side of the middle one: the opening reaching to within a step short of its
  // width's edge, so a wall's end meets a gate's post rather than leave a slot beside it.
  const halfSteps = (width: number): number => Math.max(0, Math.floor(width / 2 / step - 0.5));
  /** How far apart two places round it are, the short way. */
  const apart = (a: number, b: number): number => {
    const d = Math.abs(a - b) % outline.length;
    return Math.min(d, outline.length - d);
  };

  interface Opening {
    spec: BoundaryOpeningSpec | null;
    kind: "gate" | "gap" | "breach";
    centre: number;
    half: number;
    s: number;
    arranged: Arranged | null;
  }
  const openings: Opening[] = [];
  const open = (opening: Omit<Opening, "centre" | "half">, width: number): void => {
    const centre = stepOf(opening.s);
    const half = halfSteps(width);
    const index = openings.length;
    openings.push({ ...opening, centre, half });
    for (let k = -half; k <= half; k++) {
      const i = (centre + k + steps) % steps;
      if (at[i] !== BUILT) at[i] = index;
    }
  };
  const widthOf = (spec: BoundaryOpeningSpec, arranged: Arranged | null): number => (arranged ? arranged.box.hw * 2 : spec.width[0] + (spec.width[1] - spec.width[0]) * rng());
  const arrange = (spec: BoundaryOpeningSpec | null): Arranged | null => (spec?.kind === "gate" && spec.gate ? arrangeProp(spec.gate, worldSeed, rng) : null);
  // Where the lanes and trails cross it.
  for (const [lines, kind, gap] of [[lanes, "road", ROAD_GAP], [trails, "trail", TRAIL_GAP]] as const) {
    const opening = spec.openings.find((o) => o.at === kind) ?? null;
    for (const line of lines) {
      const s = outline.crossing(line.points);
      if (s === null) continue;
      const arranged = arrange(opening);
      open({ spec: opening, kind: opening?.kind ?? "gap", s, arranged }, opening ? widthOf(opening, arranged) : gap);
    }
  }
  // Then those anywhere: where the whole of one is wall - clear of its corners, too - as far from
  // the others as it can be.
  for (const opening of spec.openings) {
    if (opening.at !== "anywhere") continue;
    const count = opening.count[0] + Math.floor(rng() * (opening.count[1] - opening.count[0] + 1));
    for (let n = 0; n < count; n++) {
      if (rng() >= opening.chance) continue;
      const arranged = arrange(opening);
      const width = widthOf(opening, arranged);
      const half = halfSteps(width) + halfSteps(OPENING_SPACING * 2);
      let best: { s: number; score: number } | null = null;
      for (let i = 0; i < steps; i += 2) {
        let clear = true;
        for (let k = -half; k <= half && clear; k++) clear = at[(i + k + steps) % steps] === WALL;
        if (!clear) continue;
        const s = sOf(i);
        if (anywhereAllowed && !anywhereAllowed(outline.at(s))) continue;
        if (outline.corners.some((corner) => apart(corner, s) < width / 2 + 1)) continue;
        const spread = Math.min(outline.length / 2, ...openings.map((o) => apart(o.s, s)));
        const score = spread + rng() * 2;
        if (!best || score > best.score) best = { s, score };
      }
      if (!best) continue;
      open({ spec: opening, kind: opening.kind, s: best.s, arranged }, width);
    }
  }

  // The gates set in their openings, facing out.
  const gates: PlacedProp[] = [];
  openings.forEach((opening, n) => {
    if (!opening.arranged) return;
    const p = outline.at(opening.s);
    gates.push(...setDown(opening.arranged, p.x, p.z, p.outX, p.outZ, -1 - n));
  });

  // The runs: each stretch of steps that is all wall - or all one breach - from where it starts.
  const walls: WallRun[] = [];
  const kindOf = (i: number): "wall" | "breach" | "stop" => (at[i] === WALL ? "wall" : at[i] >= 0 && openings[at[i]].kind === "breach" ? "breach" : "stop");
  const endFor = (i: number, self: "wall" | "breach"): LineEnd => {
    const kind = kindOf((i + steps) % steps);
    if (self === "wall") return kind === "breach" ? "broken" : "free";
    return "free";
  };
  // Start where one kind gives way to another, so no run wraps past the start.
  let start = 0;
  while (start < steps && kindOf(start) === kindOf((start - 1 + steps) % steps)) start++;
  const closed = start === steps;
  if (closed) start = 0;
  // Each step stands for the half step either side of it; the outline's own points kept.
  const pointsFor = (from: number, count: number): CellPoint[] => {
    const s0 = sOf(from - 0.5);
    const s1 = s0 + count * step;
    const inside = outline.vertices.flatMap((corner) => {
      let c = corner;
      while (c <= s0) c += outline.length;
      return c < s1 - 1e-6 ? [c] : [];
    });
    return [s0, ...inside.sort((a, b) => a - b), s1].map((s) => {
      const p = outline.at(s);
      return { x: p.x, z: p.z };
    });
  };
  let i = 0;
  while (i < steps) {
    const first = (start + i) % steps;
    const kind = kindOf(first);
    let length = 1;
    while (i + length < steps && kindOf((start + i + length) % steps) === kind && (kind !== "breach" || at[(start + i + length) % steps] === at[first])) length++;
    if (kind !== "stop") {
      walls.push({
        prop: wallProp,
        variant: Math.floor(rng() * WALL_VARIANT_SPACE),
        points: pointsFor(first, closed ? steps : length),
        heights: [],
        ends: closed ? ["join", "join"] : [endFor(first - 1, kind), endFor(first + length, kind)],
        breach: kind === "breach",
      });
    }
    i += length;
  }
  return { walls, gates };
}

/** A `rows` compound's head and foot buildings stand this far past its yard's ends, fronts to it;
 *  its wall this far out past its yard's long sides. */
const ROWS_END_GAP = 1.5;
const ROWS_WALL_SET_BACK = 1.2;
/** Its graves keep this far either side of the path down its middle, and this far along it either
 *  side of the way in across it. */
const GRAVE_PATH_CLEARANCE = 1.4;
const GRAVE_WAY_IN_CLEARANCE = 2.5;
/** A grave is dug nowhere steeper than this (rise over run), along it or across it. */
const GRAVE_MAX_SLOPE = 0.35;
/** And this far from a building - off the bank its level ground blends back by. */
const GRAVE_BUILDING_CLEARANCE = 4;
/** Its other openings keep this far along its long sides from either end - their paths in clear of
 *  the head's and foot's buildings. */
const ROWS_OPENING_END_CLEARANCE = 5;
/** A path's points are this far apart, each on the ground; a churchyard's paths are this wide next
 *  to a road (1). */
const PATH_STEP = 3;
const ROWS_PATH_WIDTH = 0.22;

/**
 * Lays a `rows` compound out (a churchyard): a long yard on the ground as it lies, its way in
 * across one long side - toward its road's gate - and its length along that side.
 *
 * 1. Its `head` building at one end of the yard, its `foot` building at the other, fronts to it;
 *    `side` ones outside its far long side, their backs to it.
 * 2. A path down its middle from the head's door to the foot's; its road's lane up to its long
 *    side, and a path on from there to the middle one.
 * 3. Its graves in rows either side of the middle path (see GravesSpec) - the oldest at its head.
 * 4. Its boundary round the yard, through its head and foot buildings - each part of it - opened
 *    where the way in crosses it.
 * 5. Its props, by their anchors, among it all.
 */
function layoutRows(featureId: number, kind: FeatureKindDef, site: CompoundSite, gates: SettlementGate[], roadLines: RoadLine[], sampleTerrain: TerrainSampler, worldSeed: number): CompoundLayout {
  const spec = kind.compound!;
  const rng = mulberry32(deriveSeed(site.seed, COMPOUND_LAYOUT_SALT));
  const { x, z } = site;
  const halfLength = site.yardRadius;
  const halfWidth = site.yardWidth / 2;
  // Across it (v) toward its way in, and along it (u) toward its head.
  const inAngle = gates.length > 0 ? Math.atan2(gates[0].z - z, gates[0].x - x) : rng() * Math.PI * 2;
  const vx = Math.cos(inAngle);
  const vz = Math.sin(inAngle);
  const flip = rng() < 0.5 ? 1 : -1;
  const ux = -vz * flip;
  const uz = vx * flip;
  /** A point `a` along it (toward its head) and `b` across it (toward its way in) from its middle. */
  const P = (a: number, b: number): CellPoint => ({ x: x + ux * a + vx * b, z: z + uz * a + vz * b });
  const ground = (p: CellPoint): number => sampleTerrain(p.x, p.z).height;
  /** A path on the ground between two points, a point every PATH_STEP metres. */
  const path = (from: CellPoint, to: CellPoint, widthScale: number, fromHeight?: number): RoadLine => {
    const n = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / PATH_STEP));
    const points = Array.from({ length: n + 1 }, (_, k) => ({ x: from.x + ((to.x - from.x) * k) / n, z: from.z + ((to.z - from.z) * k) / n }));
    return { points, heights: points.map((p, k) => (k === 0 && fromHeight !== undefined ? fromHeight : ground(p))), widthScale, taperEnds: false };
  };

  // Its buildings: at its ends, turned so their doors face it, wherever in them their doors are (a
  // chapel's may be in its side) - and by its far side, backs to its wall.
  const buildings: House[] = [];
  /** Each building's door, a step out before it, and how far the building reaches along the yard
   *  from its middle. */
  const doors: { place: CompoundPlace; at: CellPoint; reach: number }[] = [];
  let dropped = 0;
  let droppedRequired = 0;
  const sides = { side: 0 };
  for (const building of site.buildings) {
    // One at each end at most.
    if (building.place !== "side" && doors.some((d) => d.place === building.place)) {
      dropped++;
      if (building.required) droppedRequired++;
      continue;
    }
    let cx: number, cz: number, fx: number, fz: number;
    let reach = building.depth / 2;
    // Which way its door faces, in its own frame (x across its front, z out of it): out of its
    // front, its back, or a side.
    const { door } = building;
    const [ox, oz] = door.z >= (building.depth / 2) * 0.5 ? [0, 1] : door.z <= -(building.depth / 2) * 0.5 ? [0, -1] : [Math.sign(door.x) || 1, 0];
    let tx = 0;
    let tz = 0;
    if (building.place === "side") {
      const a = (rng() - 0.5) * halfLength + sides.side * (building.width + BUILDING_GAP);
      const p = P(a, -(halfWidth + ROWS_WALL_SET_BACK + 0.5 + building.depth / 2));
      [cx, cz, fx, fz] = [p.x, p.z, -vx, -vz];
      sides.side++;
    } else {
      const sign = building.place === "head" ? 1 : -1;
      // Its door toward the yard: its front turned so its door's own way out points there (its +x
      // is (fz, -fx) to its front).
      [tx, tz] = [-ux * sign, -uz * sign];
      [fx, fz] = oz === 1 ? [tx, tz] : oz === -1 ? [-tx, -tz] : ox === 1 ? [-tz, tx] : [tz, -tx];
      reach = Math.abs(fx * ux + fz * uz) * (building.depth / 2) + Math.abs(fz * ux - fx * uz) * (building.width / 2);
      const p = P(sign * (halfLength + ROWS_END_GAP + reach), 0);
      [cx, cz] = [p.x, p.z];
    }
    // On the mean of the ground under it.
    let sum = 0;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) sum += sampleTerrain(cx + fz * (building.width / 2) * a + fx * (building.depth / 2) * b, cz - fx * (building.width / 2) * a + fz * (building.depth / 2) * b).height;
    const house: House = { x: cx, z: cz, y: sum / 5 + HOUSE_FLOOR_ABOVE_STREET, frontX: fx, frontZ: fz, width: building.width, depth: building.depth, building: building.building, variant: building.variant };
    buildings.push(house);
    // Its door, and the ground a step out before it.
    const at = { x: cx + fz * door.x + fx * door.z + tx * PATH_DOOR_GAP, z: cz - fx * door.x + fz * door.z + tz * PATH_DOOR_GAP };
    doors.push({ place: building.place, at, reach });
  }

  // Its paths: down its middle, door to door; its road's lane to its long side, and on in.
  const headDoor = doors.find((d) => d.place === "head")?.at ?? P(halfLength, 0);
  const footDoor = doors.find((d) => d.place === "foot")?.at ?? P(-halfLength, 0);
  const lanes: RoadLine[] = [path(headDoor, footDoor, ROWS_PATH_WIDTH)];
  const outside = P(0, halfWidth + ROWS_WALL_SET_BACK + 3);
  const entrances: CompoundEntrance[] = [];
  if (gates.length > 0) {
    const gate = gates[0];
    lanes.push(path({ x: gate.x, z: gate.z }, outside, LANE_WIDTH, gate.roadHeight ?? undefined));
    entrances.push({ kind: "road", angle: inAngle });
  }
  lanes.push(path(outside, P(0, 0), ROWS_PATH_WIDTH));

  // Its wall: round the yard, its ends through its head and foot buildings.
  const endReach = (place: CompoundPlace): number => halfLength + ROWS_END_GAP + (doors.find((d) => d.place === place)?.reach ?? 0);
  const [head, foot] = [endReach("head"), endReach("foot")];
  const across = halfWidth + ROWS_WALL_SET_BACK;
  const outline = [P(head, across), P(-foot, across), P(-foot, -across), P(head, -across)];
  // (Its other openings in its long sides, along its yard - their paths in run straight across to
  // the middle one.)
  const alongSide = (p: CellPoint): boolean => Math.abs((p.x - x) * ux + (p.z - z) * uz) <= halfLength - ROWS_OPENING_END_CLEARANCE && Math.abs(Math.abs((p.x - x) * vx + (p.z - z) * vz) - across) < 0.5;
  const boundary = spec.boundary ? layoutBoundary(spec.boundary, worldSeed, rng, buildings, lanes, [], sampleTerrain, outline, alongSide) : { walls: [], gates: [] };
  // A path in from each of its other gates - a wicket in its side - to the middle one, so no grave
  // stands in a gate's way.
  for (const gate of boundary.gates) {
    if (lanes.some((line) => distanceToLine(line.points, gate.x, gate.z) < 2)) continue;
    const a = (gate.x - x) * ux + (gate.z - z) * uz;
    const from = { x: gate.x + gate.frontX * 1.5, z: gate.z + gate.frontZ * 1.5 };
    lanes.push(path(from, P(a, 0), ROWS_PATH_WIDTH));
  }

  // Its graves.
  const props: PlacedProp[] = [];
  const graves = spec.graves;
  const houseBoxes = buildings.map((house): Box => ({ x: house.x, z: house.z, ax: house.frontZ, az: -house.frontX, hw: house.width / 2 + GRAVE_BUILDING_CLEARANCE, hd: house.depth / 2 + GRAVE_BUILDING_CLEARANCE }));
  if (graves && graves.markers.length > 0) {
    const [along, across] = graves.spacing;
    let group = 1000;
    for (const side of [-1, 1]) {
      for (let row = 0; ; row++) {
        const b = side * (GRAVE_PATH_CLEARANCE + across / 2 + row * across);
        if (Math.abs(b) + across / 2 > halfWidth - graves.margin) break;
        for (let a = halfLength - graves.margin - along / 2; a >= -halfLength + graves.margin + along / 2; a -= along) {
          if (side > 0 && Math.abs(a) < GRAVE_WAY_IN_CLEARANCE + along / 2) continue;
          if (rng() >= graves.fill) continue;
          // Which marker: one whose stretch of the yard holds it, by weight.
          const t = (halfLength - a) / (2 * halfLength);
          const fitting = graves.markers.filter((m) => t >= m.from && t <= m.to);
          const total = fitting.reduce((sum, m) => sum + m.weight, 0);
          if (total <= 0) continue;
          let pick = rng() * total;
          const marker = fitting.find((m) => (pick -= m.weight) < 0) ?? fitting[fitting.length - 1];
          const arranged = marker.placed.kind === "prop" ? arrangeProp(marker.placed.prop, worldSeed, rng) : arrangeGroup(marker.placed.group, worldSeed, rng);
          if (arranged.members.length === 0) continue;
          // A little out of line, as graves are.
          const p = P(a + (rng() - 0.5) * 0.25, b + (rng() - 0.5) * 0.2);
          const turn = (rng() - 0.5) * 0.08;
          const fx = -(ux * Math.cos(turn) - uz * Math.sin(turn));
          const fz = -(uz * Math.cos(turn) + ux * Math.sin(turn));
          const { cx, cz, hw, hd } = arranged.box;
          const box: Box = { x: p.x + fz * cx + fx * cz, z: p.z - fx * cx + fz * cz, ax: fz, az: -fx, hw, hd };
          if (houseBoxes.some((house) => boxGap(house, box) < 0) || lanes.some((line) => lineToBox(line.points, box) < 0.6)) continue;
          // Not on ground too steep to dig a grave in, either way.
          const rise = (dx: number, dz: number, reach: number): number => Math.abs(ground({ x: p.x + dx * reach, z: p.z + dz * reach }) - ground({ x: p.x - dx * reach, z: p.z - dz * reach })) / (2 * reach);
          if (Math.max(rise(ux, uz, 1.2), rise(vx, vz, 0.6)) > GRAVE_MAX_SLOPE) continue;
          props.push(...setDown(arranged, p.x, p.z, fx, fz, group++));
        }
      }
    }
  }


  const nearbyRoads = roadLines.filter((line) => distanceToLine(line.points, x, z) < site.radius + TRAIL_ROAD_CLEARANCE);
  const rowsGround = groundAhead(sampleTerrain, null, buildings, { slope: spec.pads.slope, min: spec.pads.blend[0], max: spec.pads.blend[1] });
  const placed = placeProps(spec, site, worldSeed, rng, buildings, lanes, [], nearbyRoads, sampleTerrain, { x, z, yardRadius: Math.min(halfLength, halfWidth), rim: halfWidth }, { walls: boundary.walls, gates: [...boundary.gates, ...props] }, undefined, rowsGround);
  return {
    featureId,
    kindId: kind.id,
    x,
    z,
    yard: { x, z, y: ground({ x, z }), radius: halfLength, level: 0 },
    entrances,
    lanes,
    trails: [],
    buildings,
    dropped,
    droppedRequired,
    props: placed.props,
    droppedProps: placed.droppedProps,
    padBlend: { slope: spec.pads.slope, min: spec.pads.blend[0], max: spec.pads.blend[1] },
    padSpill: spec.pads.spill,
    walls: boundary.walls,
    looseProps: placed.looseProps,
  };
}

/** A roadside compound's buildings stand back from its road this far past its level ground (times
 *  its width), fronts to it - and along it no further than its circle less this. */
const ROADSIDE_SETBACK = 4;
const ROADSIDE_SPAN_MARGIN = 12;
/** And a path to each one's door, this wide next to a road (1). */
const PATH_WIDTH = 0.4;
/** How far apart along its road a roadside building is tried. */
const ROADSIDE_STEP = 2;

/**
 * Lays a roadside compound out (a coaching inn): no yard of its own - its buildings stand along both
 * sides of the road it was sited on, fronts to it, set back past the road's level ground, each where
 * the ground under it needs the least cut and fill and as near the middle as it can; and a narrow
 * path from the road to each one's door. Its props are set down about them (see placeProps). Its
 * "yard" is the strip between the road and the fronts.
 */
function layoutRoadside(featureId: number, kind: FeatureKindDef, site: CompoundSite, roadLines: RoadLine[], sampleTerrain: TerrainSampler, worldSeed: number): CompoundLayout {
  const rng = mulberry32(deriveSeed(site.seed, COMPOUND_LAYOUT_SALT));
  const { x, z } = site;
  const nearbyRoads = roadLines.filter((line) => distanceToLine(line.points, x, z) < site.radius + TRAIL_ROAD_CLEARANCE);
  const [way] = waysOut(nearbyRoads, [], x, z, true);
  const entrances: CompoundEntrance[] = site.roadAngles.map((angle) => ({ kind: "road", angle }));
  const buildings: House[] = [];
  const lanes: RoadLine[] = [];
  let dropped = 0;
  let droppedRequired = 0;
  const padBlend = { slope: kind.compound!.pads.slope, min: kind.compound!.pads.blend[0], max: kind.compound!.pads.blend[1] };
  if (!way) {
    return { featureId, kindId: kind.id, x, z, yard: { x, z, y: site.height, radius: 0, level: 0 }, entrances, lanes, trails: [], buildings, dropped: site.buildings.length, droppedRequired: site.buildings.filter((b) => b.required).length, props: [], droppedProps: [], padBlend, padSpill: kind.compound!.pads.spill, walls: [] };
  }
  const road = way.line;
  const setback = ROAD_HALF_WIDTH * (road.widthScale ?? 1) + ROADSIDE_SETBACK;
  const span = Math.max(10, site.radius - ROADSIDE_SPAN_MARGIN);
  const heightAt = (s: number): number => {
    const { lengths } = way;
    let i = 1;
    while (i < lengths.length - 1 && lengths[i] < s) i++;
    const t = Math.max(0, Math.min(1, (s - lengths[i - 1]) / Math.max(1e-6, lengths[i] - lengths[i - 1])));
    return road.heights[i - 1] + (road.heights[i] - road.heights[i - 1]) * t;
  };
  const footprints: Box[] = [];
  /** The side of the road they all stand on (CompoundSpec.oneSide): the first one's, once it is down. */
  let oneSide: number | null = null;
  for (const building of site.buildings) {
    type Spot = { house: House; box: Box; s: number; cost: number; side: number };
    let best: Spot | null = null;
    let bestAny: Spot | null = null;
    const first = rng() < 0.5 ? 1 : -1;
    for (let t = -span; t <= span; t += ROADSIDE_STEP) {
      const s = way.start + t;
      const p = alongWay(way, s);
      if (!p) continue;
      for (const side of (oneSide !== null ? [oneSide] : [first, -first]) as number[]) {
        // Out from the road on this side, its front back to it.
        const nx = -p.dz * side;
        const nz = p.dx * side;
        const out = setback + building.depth / 2;
        const cx = p.x + nx * out;
        const cz = p.z + nz * out;
        const box: Box = { x: cx, z: cz, ax: p.dx, az: p.dz, hw: building.width / 2, hd: building.depth / 2 };
        if (footprints.some((other) => boxGap(other, box) < BUILDING_GAP)) continue;
        if (nearbyRoads.some((line) => lineToBox(line.points, box) < ROAD_HALF_WIDTH * (line.widthScale ?? 1) + 1)) continue;
        let total = 0;
        let worst = 0;
        let dry = true;
        const samples: number[] = [];
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [-1, 0], [1, 0], [0, 0]]) {
          const sample = sampleTerrain(cx + p.dx * box.hw * a + nx * box.hd * b, cz + p.dz * box.hw * a + nz * box.hd * b);
          if (!sample.isLand || sample.lakeFactor > MAX_LAKE_FACTOR) dry = false;
          samples.push(sample.height);
        }
        if (!dry) continue;
        const ground = samples.reduce((sum, h) => sum + h, 0) / samples.length;
        for (const h of samples) {
          worst = Math.max(worst, Math.abs(h - ground));
          total += Math.abs(h - ground);
        }
        // Level ground first, then near the middle, and a little chance.
        const cost = total / samples.length + Math.abs(t) * 0.02 + rng() * 0.3;
        const house: House = { x: cx, z: cz, y: ground + HOUSE_FLOOR_ABOVE_STREET, frontX: -nx, frontZ: -nz, width: building.width, depth: building.depth, building: building.building, variant: building.variant };
        const candidate: Spot = { house, box, s, cost, side };
        if (!bestAny || cost < bestAny.cost) bestAny = candidate;
        if (worst <= HOUSE_MAX_CUT_FILL && (!best || cost < best.cost)) best = candidate;
      }
    }
    const chosen = best ?? (building.required ? bestAny : null);
    if (!chosen) {
      dropped++;
      if (building.required) droppedRequired++;
      continue;
    }
    buildings.push(chosen.house);
    footprints.push(chosen.box);
    if (kind.compound!.oneSide) oneSide = chosen.side;
    lanes.push(pathToDoor(way, chosen.s, chosen.house, building.door, heightAt));
  }
  const { props, droppedProps, looseProps } = placeProps(kind.compound!, site, worldSeed, rng, buildings, lanes, [], nearbyRoads, sampleTerrain, { x, z, yardRadius: 0, rim: 0 }, undefined, undefined, groundAhead(sampleTerrain, null, buildings, padBlend));
  return { featureId, kindId: kind.id, x, z, yard: { x, z, y: site.height, radius: 0, level: 0 }, entrances, lanes, trails: [], buildings, dropped, droppedRequired, props, droppedProps, padBlend, padSpill: kind.compound!.pads.spill, walls: [], looseProps };
}

// --- A `lane` compound: a farm ---

/** A farm's lane is this wide, times a road's (its level ground's half-width ROAD_HALF_WIDTH times it). */
const FARM_LANE_WIDTH = 0.5;
/** Its field's fence stands this far past the lane's level ground; its buildings' fronts this far. */
const FARM_FENCE_GAP = 1;
const FARM_SETBACK = 3;
/** The fence runs this far out round the crop. */
const FIELD_HEADLAND = 0.8;
/** The lane runs on this far past the field at its free ends. */
const LANE_OVERHANG = 8;
/** Buildings keep this far from the lane's ends and bend along it - room for a road to come in. */
const LANE_NODE_CLEARANCE = 6;
/** How likely a farm's lane is bent once (an L), its field in the bend - else straight. */
const LANE_BEND_CHANCE = 0.65;
/** Its plan's lane is lengthened this much at a time, up to LANE_MAX_GROWTH, till its buildings fit. */
const LANE_GROWTH_STEP = 2;
const LANE_MAX_GROWTH = 30;
/** A farm's circle reaches this far past its furthest corner. */
const LANE_MARGIN = 8;
/** A lane's points are laid this far apart at most, each at the ground's height there. */
const LANE_POINT_STEP = 5;
/** How many ways round a farm is tried turned (and each mirrored), to bring its lane's ends to its roads. */
const LANE_TURNS = 72;
/** A gate is kept this far from the fence's corners. */
const FIELD_GATE_CORNER = 3;

/**
 * Plans a `lane` compound (a farm, see LanePlan): its crop rolled and measured, its fence round it,
 * and its lane along the front of the field - and, bent, on round its side - set back past the
 * fence; long enough, its free ends run on past the field, that its buildings fit along its outer
 * side - else its optional buildings dropped. Its middle is the middle of all it covers.
 */
function planLane(kind: FeatureKindDef, worldSeed: number, rng: () => number, buildings: CompoundBuilding[], trails: CompoundSite["trails"]): Omit<CompoundSite, "x" | "z" | "height" | "roadAngles"> {
  const field = kind.compound!.field!;
  // Its strips' crops, each rolled again - not the one beside it, where another can be.
  const count = field.strips[0] + Math.floor(rng() * (field.strips[1] - field.strips[0] + 1));
  const strips: { prop: PropDef; variant: number; halfWidth: number; halfDepth: number }[] = [];
  for (let k = 0; k < count; k++) {
    const before = strips[k - 1]?.prop;
    const choices = field.crops.length > 1 && before ? field.crops.filter((c) => c.prop !== before) : field.crops;
    const total = choices.reduce((sum, c) => sum + c.weight, 0);
    let pick = rng() * total;
    const crop = choices.find((c) => (pick -= c.weight) < 0) ?? choices[choices.length - 1];
    const variant = Math.floor(rng() * crop.prop.variants);
    const size = measureProp(crop.prop, worldSeed, variant);
    strips.push({ prop: crop.prop, variant, halfWidth: size.halfWidth, halfDepth: size.halfDepth });
  }
  const bent = rng() < LANE_BEND_CHANCE;
  const laneHalf = ROAD_HALF_WIDTH * FARM_LANE_WIDTH;
  // The fences' box, its half-extents - the strips side by side, sharing their fences, their fronts in
  // line - and the lane's legs' lines (z of the first, x of the bend's).
  const fw = strips.reduce((sum, strip) => sum + strip.halfWidth + FIELD_HEADLAND, 0);
  const fd = Math.max(...strips.map((strip) => strip.halfDepth + FIELD_HEADLAND));
  let left = -fw;
  const crops = strips.map((strip) => {
    const sw = strip.halfWidth + FIELD_HEADLAND;
    const sd = strip.halfDepth + FIELD_HEADLAND;
    const placed = { ...strip, x: left + sw, z: -fd + sd };
    left += sw * 2;
    return placed;
  });
  const legZ = -(fd + laneHalf + FARM_FENCE_GAP);
  const legX = fw + laneHalf + FARM_FENCE_GAP;
  const nodesFor = (grow: number): CellPoint[] => {
    const over = LANE_OVERHANG + grow;
    return bent ? [{ x: -fw - over, z: legZ }, { x: legX, z: legZ }, { x: legX, z: fd + over }] : [{ x: -fw - over, z: legZ }, { x: fw + over, z: legZ }];
  };
  // Room along the outer side: each leg's length less the clearance at its ends.
  const room = (nodes: CellPoint[]): number => {
    let sum = 0;
    for (let i = 0; i + 1 < nodes.length; i++) sum += Math.max(0, Math.hypot(nodes[i + 1].x - nodes[i].x, nodes[i + 1].z - nodes[i].z) - LANE_NODE_CLEARANCE * 2);
    return sum;
  };
  const needs = (): number => buildings.reduce((sum, b) => sum + b.width + BUILDING_GAP, 0);
  let grow = 0;
  while (needs() > room(nodesFor(grow)) * RIM_FILL) {
    if (grow < LANE_MAX_GROWTH) {
      grow += LANE_GROWTH_STEP;
      continue;
    }
    const optional = buildings.map((b) => !b.required).lastIndexOf(true);
    if (optional < 0) break;
    buildings.splice(optional, 1);
  }
  let nodes = nodesFor(grow);
  // All it covers: the fence, the lane, and the buildings' depth out past its outer side.
  const deepest = Math.max(0, ...buildings.map((b) => Math.max(b.depth, b.width)));
  const out = laneHalf + FARM_SETBACK + deepest;
  const xs = [-fw, fw, ...nodes.map((n) => n.x)];
  const zs = [-fd, fd, ...nodes.map((n) => n.z), legZ - out];
  if (bent) xs.push(legX + out);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  nodes = nodes.map((n) => ({ x: n.x - cx, z: n.z - cz }));
  const reach = Math.hypot((Math.max(...xs) - Math.min(...xs)) / 2, (Math.max(...zs) - Math.min(...zs)) / 2);
  return {
    // Its "yard" for its clearing (compoundGap): the round all of it covers - farmland, the wood
    // cleared off it long ago. (It is laid out with no yard of its own: see layoutLane.)
    yardRadius: reach,
    yardPolygon: null,
    yardReach: reach,
    yardWidth: 0,
    radius: reach + LANE_MARGIN,
    buildings,
    trails,
    sea: null,
    seed: Math.floor(rng() * 0x7fffffff),
    lane: { nodes, crops: crops.map((c) => ({ ...c, x: c.x - cx, z: c.z - cz })), field: { x: -cx, z: -cz, hw: fw, hd: fd } },
  };
}

/** A line through `points` with a point every LANE_POINT_STEP at most, each at the ground's height
 *  there - its first and last at `from` and `to`, if given - smoothed a little. */
function groundLine(points: CellPoint[], widthScale: number, sampleTerrain: TerrainSampler, from?: number, to?: number): RoadLine {
  const dense: CellPoint[] = [points[0]];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / LANE_POINT_STEP));
    for (let k = 1; k <= steps; k++) dense.push({ x: a.x + ((b.x - a.x) * k) / steps, z: a.z + ((b.z - a.z) * k) / steps });
  }
  const raw = dense.map((p) => sampleTerrain(p.x, p.z).height);
  const heights = raw.map((h, i) => (i === 0 || i === raw.length - 1 ? h : (raw[i - 1] + h * 2 + raw[i + 1]) / 4));
  if (from !== undefined) heights[0] = from;
  if (to !== undefined) heights[heights.length - 1] = to;
  return { points: dense, heights, widthScale, taperEnds: false };
}

/** A way along a line from its start (see WayOut) - a farm's lane's leg. */
function wayAlong(line: RoadLine): WayOut {
  const lengths = [0];
  for (let i = 1; i < line.points.length; i++) lengths.push(lengths[i - 1] + Math.hypot(line.points[i].x - line.points[i - 1].x, line.points[i].z - line.points[i - 1].z));
  return { line, lengths, start: 0, direction: 1 };
}

/**
 * Lays a `lane` compound out (a farm - see LanePlan): turned (and mirrored) the way that brings its
 * lane's ends and bend nearest the gates its roads arrived at, no road's lane in across its field;
 * a lane in from each gate to the nearest of them. Its buildings along the lane's outer side, fronts
 * to it, set back, each where the ground needs the least cut and fill and as near its leg's middle as
 * it can, with a path to its door. Its crop in the lane's inner side, its fence round it, and a gate
 * in the fence where it is nearest a building's door, a path out from it to the lane. Its props about
 * them (see placeProps: its yard the strip along the lane before the buildings).
 */
function layoutLane(featureId: number, kind: FeatureKindDef, site: CompoundSite, gates: SettlementGate[], roadLines: RoadLine[], sampleTerrain: TerrainSampler, worldSeed: number): CompoundLayout {
  const rng = mulberry32(deriveSeed(site.seed, COMPOUND_LAYOUT_SALT));
  const spec = kind.compound!;
  const plan = site.lane!;
  const { x, z } = site;
  const laneHalf = ROAD_HALF_WIDTH * FARM_LANE_WIDTH;
  const fw = plan.field.hw;
  const fd = plan.field.hd;

  // Its turn: the one whose nodes are nearest the gates, no gate's lane across the field.
  let turn = { angle: rng() * Math.PI * 2, mirror: 1, cost: Infinity };
  for (let k = 0; k < LANE_TURNS; k++) {
    for (const mirror of [1, -1]) {
      const angle = (k / LANE_TURNS) * Math.PI * 2;
      const c = Math.cos(angle);
      const sn = Math.sin(angle);
      const place = (p: CellPoint): CellPoint => ({ x: x + p.x * mirror * c - p.z * sn, z: z + p.x * mirror * sn + p.z * c });
      const nodes = plan.nodes.map(place);
      const centre = place(plan.field);
      const fieldBox: Box = { x: centre.x, z: centre.z, ax: mirror * c, az: mirror * sn, hw: fw, hd: fd };
      let cost = rng() * 0.5;
      for (const gate of gates) {
        const node = nodes.reduce((best, n) => (Math.hypot(n.x - gate.x, n.z - gate.z) < Math.hypot(best.x - gate.x, best.z - gate.z) ? n : best));
        cost += Math.hypot(node.x - gate.x, node.z - gate.z);
        if (lineToBox([{ x: gate.x, z: gate.z }, node], fieldBox) < laneHalf) cost += 1000;
      }
      if (cost < turn.cost) turn = { angle, mirror, cost };
    }
  }
  const c = Math.cos(turn.angle);
  const sn = Math.sin(turn.angle);
  const mirror = turn.mirror;
  const place = (p: CellPoint): CellPoint => ({ x: x + p.x * mirror * c - p.z * sn, z: z + p.x * mirror * sn + p.z * c });
  /** A direction in its own frame, turned as it is. */
  const dir = (dx: number, dz: number): CellPoint => ({ x: dx * mirror * c - dz * sn, z: dx * mirror * sn + dz * c });
  const nodes = plan.nodes.map(place);
  const centre = place(plan.field);
  // The crop's +x (across its front) and its front (toward the lane's first leg).
  const across = dir(1, 0);
  const front = dir(0, -1);
  const fieldBox: Box = { x: centre.x, z: centre.z, ax: across.x, az: across.z, hw: fw, hd: fd };

  // The lane, and a lane in from each gate to its nearest node.
  const lane = groundLine(nodes, FARM_LANE_WIDTH, sampleTerrain);
  const nodeHeights = nodes.map((n) => sampleTerrain(n.x, n.z).height);
  const lanes: RoadLine[] = [lane];
  const entrances: CompoundEntrance[] = [];
  for (const gate of gates) {
    let nearest = 0;
    nodes.forEach((n, i) => {
      if (Math.hypot(n.x - gate.x, n.z - gate.z) < Math.hypot(nodes[nearest].x - gate.x, nodes[nearest].z - gate.z)) nearest = i;
    });
    entrances.push({ kind: "road", angle: Math.atan2(gate.z - z, gate.x - x) });
    lanes.push(groundLine([{ x: gate.x, z: gate.z }, nodes[nearest]], FARM_LANE_WIDTH, sampleTerrain, gate.roadHeight ?? sampleTerrain(gate.x, gate.z).height, nodeHeights[nearest]));
  }

  // Its legs, each with its outer side: away from the field.
  const legs = nodes.slice(0, -1).map((a, i) => {
    const b = nodes[i + 1];
    const way = wayAlong(groundLine([a, b], FARM_LANE_WIDTH, sampleTerrain));
    const length = way.lengths[way.lengths.length - 1];
    const dx = (b.x - a.x) / (Math.hypot(b.x - a.x, b.z - a.z) || 1);
    const dz = (b.z - a.z) / (Math.hypot(b.x - a.x, b.z - a.z) || 1);
    // The side (of -dz, dx) the field is not on.
    const side = (centre.x - a.x) * -dz + (centre.z - a.z) * dx > 0 ? -1 : 1;
    return { way, length, side };
  });
  const heightOn = (way: WayOut) => (s: number): number => {
    const { lengths } = way;
    let i = 1;
    while (i < lengths.length - 1 && lengths[i] < s) i++;
    const t = Math.max(0, Math.min(1, (s - lengths[i - 1]) / Math.max(1e-6, lengths[i] - lengths[i - 1])));
    return way.line.heights[i - 1] + (way.line.heights[i] - way.line.heights[i - 1]) * t;
  };

  // The buildings along the outer side.
  const nearbyRoads = roadLines.filter((line) => distanceToLine(line.points, x, z) < site.radius + TRAIL_ROAD_CLEARANCE);
  const buildings: House[] = [];
  const doors: CellPoint[] = [];
  const footprints: Box[] = [];
  let dropped = 0;
  let droppedRequired = 0;
  for (const building of site.buildings) {
    type Spot = { house: House; box: Box; leg: number; s: number; cost: number };
    let best: Spot | null = null;
    let bestAny: Spot | null = null;
    for (let index = 0; index < legs.length; index++) {
      const leg = legs[index];
      for (let s = LANE_NODE_CLEARANCE + building.width / 2; s <= leg.length - LANE_NODE_CLEARANCE - building.width / 2; s += ROADSIDE_STEP) {
        const p = alongWay(leg.way, s);
        if (!p) continue;
        const nx = -p.dz * leg.side;
        const nz = p.dx * leg.side;
        const out = laneHalf + FARM_SETBACK + building.depth / 2;
        const cx = p.x + nx * out;
        const cz = p.z + nz * out;
        const box: Box = { x: cx, z: cz, ax: p.dx, az: p.dz, hw: building.width / 2, hd: building.depth / 2 };
        if (footprints.some((other) => boxGap(other, box) < BUILDING_GAP)) continue;
        if (boxGap(fieldBox, box) < BUILDING_GAP) continue;
        if (lanes.some((line) => lineToBox(line.points, box) < ROAD_HALF_WIDTH * (line.widthScale ?? 1) + 0.5)) continue;
        if (nearbyRoads.some((line) => lineToBox(line.points, box) < ROAD_HALF_WIDTH * (line.widthScale ?? 1) + 1)) continue;
        const samples: number[] = [];
        let dry = true;
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [-1, 0], [1, 0], [0, 0]]) {
          const sample = sampleTerrain(cx + p.dx * box.hw * a + nx * box.hd * b, cz + p.dz * box.hw * a + nz * box.hd * b);
          if (!sample.isLand || sample.lakeFactor > MAX_LAKE_FACTOR) dry = false;
          samples.push(sample.height);
        }
        if (!dry) continue;
        const ground = samples.reduce((sum, h) => sum + h, 0) / samples.length;
        let total = 0;
        let worst = 0;
        for (const h of samples) {
          worst = Math.max(worst, Math.abs(h - ground));
          total += Math.abs(h - ground);
        }
        // Level ground first, then near its leg's middle, and a little chance.
        const cost = total / samples.length + Math.abs(s - leg.length / 2) * 0.02 + rng() * 0.3;
        const house: House = { x: cx, z: cz, y: ground + HOUSE_FLOOR_ABOVE_STREET, frontX: -nx, frontZ: -nz, width: building.width, depth: building.depth, building: building.building, variant: building.variant };
        const candidate: Spot = { house, box, leg: index, s, cost };
        if (!bestAny || cost < bestAny.cost) bestAny = candidate;
        if (worst <= HOUSE_MAX_CUT_FILL && (!best || cost < best.cost)) best = candidate;
      }
    }
    const chosen: Spot | null = best ?? (building.required ? bestAny : null);
    if (!chosen) {
      dropped++;
      if (building.required) droppedRequired++;
      continue;
    }
    buildings.push(chosen.house);
    footprints.push(chosen.box);
    const way = legs[chosen.leg].way;
    const path = pathToDoor(way, chosen.s, chosen.house, building.door, heightOn(way));
    lanes.push(path);
    doors.push(path.points[path.points.length - 1]);
  }

  // The crops, one to each strip, their fronts to the lane's first leg.
  const crops: PlacedProp[] = plan.crops.map((strip) => {
    const at = place(strip);
    return {
      prop: strip.prop,
      variant: strip.variant,
      x: at.x,
      z: at.z,
      y: 0,
      frontX: front.x,
      frontZ: front.z,
      on: null,
      lift: 0,
      reach: Math.hypot(strip.halfWidth, strip.halfDepth),
      halfWidth: strip.halfWidth,
      halfDepth: strip.halfDepth,
      group: -100,
      up: [0, 1, 0],
      bare: true,
    };
  });
  /** A point of the field's own frame (x across, z front to back, -z its front) in the world. */
  const inField = (u: number, v: number): CellPoint => ({ x: centre.x + across.x * u - front.x * v, z: centre.z + across.z * u - front.z * v });
  const stripSpans = plan.crops.map((strip) => ({ left: strip.x - plan.field.x - strip.halfWidth - FIELD_HEADLAND, right: strip.x - plan.field.x + strip.halfWidth + FIELD_HEADLAND, depth: strip.halfDepth + FIELD_HEADLAND }));

  // Its gates: one field's on a side of its fence along the lane, where it is nearest a building's
  // door; a strip's in its own front, the same way. A path out from each square across to the lane.
  const sides = plan.crops.length > 1
    ? stripSpans.map((span) => ({ out: front, half: (span.right - span.left) / 2, depth: fd, run: across, offset: (span.left + span.right) / 2 }))
    : legs.map((leg) => {
      const p = alongWay(leg.way, leg.length / 2)!;
      // The fence's side facing this leg: out from the field's middle toward it.
      const toward = { x: p.x - centre.x, z: p.z - centre.z };
      const alongFront = Math.abs(toward.x * front.x + toward.z * front.z) > Math.abs(toward.x * across.x + toward.z * across.z);
      const out = alongFront ? front : { x: across.x * Math.sign(toward.x * across.x + toward.z * across.z), z: across.z * Math.sign(toward.x * across.x + toward.z * across.z) };
      const half = alongFront ? fw : fd;
      const depth = alongFront ? fd : fw;
      const run = alongFront ? across : front;
      return { out, half, depth, run, offset: 0 };
    });
  const crossings: RoadLine[] = [];
  const pickGate = (candidates: typeof sides): void => {
    let gateAt: { p: CellPoint; out: CellPoint; score: number } | null = null;
    for (const side of candidates) {
      for (let u = -side.half + FIELD_GATE_CORNER; u <= side.half - FIELD_GATE_CORNER; u += 0.5) {
        const w = u + side.offset;
        const p = { x: centre.x + side.out.x * side.depth + side.run.x * w, z: centre.z + side.out.z * side.depth + side.run.z * w };
        const score = Math.min(Infinity, ...doors.map((d) => Math.hypot(d.x - p.x, d.z - p.z))) + rng() * (doors.length ? 0.5 : 20);
        if (!gateAt || score < gateAt.score) gateAt = { p, out: side.out, score };
      }
    }
    if (!gateAt) return;
    const { p, out } = gateAt;
    const reachLane = laneHalf + FARM_FENCE_GAP;
    const fieldPath = groundLine([{ x: p.x + out.x * reachLane, z: p.z + out.z * reachLane }, p], PATH_WIDTH, sampleTerrain);
    lanes.push(fieldPath);
    // Across the fence, so the boundary opens a gate there.
    crossings.push({ ...fieldPath, points: [fieldPath.points[0], { x: p.x - out.x * 2, z: p.z - out.z * 2 }] });
  };
  if (plan.crops.length > 1) for (const side of sides) pickGate([side]);
  else pickGate(sides);

  // The boundary round them all - its back stepped where the strips are not as deep - and a run of it
  // between each two strips, of the same wall, from the front to the shallower one's back.
  const outline: CellPoint[] = [inField(-fw, -fd), inField(fw, -fd)];
  for (let k = stripSpans.length - 1; k >= 0; k--) {
    const back = -fd + stripSpans[k].depth * 2;
    outline.push(inField(stripSpans[k].right, back), inField(stripSpans[k].left, back));
  }
  const corners = outline.filter((p, i) => {
    const a = outline[(i + outline.length - 1) % outline.length];
    const b = outline[(i + 1) % outline.length];
    return Math.abs((p.x - a.x) * (b.z - a.z) - (p.z - a.z) * (b.x - a.x)) > 1e-3 && Math.hypot(p.x - a.x, p.z - a.z) > 1e-3;
  });
  const boundary = layoutBoundary(spec.field!.boundary, worldSeed, rng, [], crossings, [], sampleTerrain, corners);
  const walls: WallRun[] = boundary.walls;
  /** The boundary's own runs, round the outside - not the ones between strips, pushed after them. */
  const outer = walls.length;
  const fieldGates: PlacedProp[] = boundary.gates;
  const wall = walls.find((run) => !run.breach) ?? walls[0];
  if (wall) {
    for (let k = 0; k + 1 < stripSpans.length; k++) {
      const u = stripSpans[k].right;
      const back = -fd + Math.min(stripSpans[k].depth, stripSpans[k + 1].depth) * 2;
      const line = groundLine([inField(u, -fd), inField(u, back)], 1, sampleTerrain);
      walls.push({ prop: wall.prop, variant: wall.variant + 1 + k, points: line.points, heights: line.heights, ends: ["free", "free"], breach: false });
    }
  }

  // Trees standing in its hedges (FieldSpec.trees): along each run of theirs, one every so often.
  const treeProps: PlacedProp[] = [];
  const trees = spec.field!.trees;
  if (trees) {
    const size = measureProp(trees.prop, worldSeed, 0);
    // Only in the hedges round the outside (the owner): one between two strips would stand its big
    // trunk and crown over both.
    for (const run of walls.slice(0, outer)) {
      if (run.breach || !trees.along.includes(run.prop.id)) continue;
      let next = trees.spacing * (0.3 + rng() * 0.7);
      let travelled = 0;
      for (let i = 0; i + 1 < run.points.length; i++) {
        const a = run.points[i];
        const b = run.points[i + 1];
        const length = Math.hypot(b.x - a.x, b.z - a.z);
        while (travelled + length >= next) {
          const t = (next - travelled) / Math.max(1e-6, length);
          // Its trunk just outside the hedge, off the field: out from the hedge, away from the field's middle.
          const on = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
          let ox = -(b.z - a.z) / Math.max(1e-6, length);
          let oz = (b.x - a.x) / Math.max(1e-6, length);
          if (ox * (on.x - centre.x) + oz * (on.z - centre.z) < 0) {
            ox = -ox;
            oz = -oz;
          }
          const p = { x: on.x + ox * HEDGE_TREE_OUT, z: on.z + oz * HEDGE_TREE_OUT };
          next += trees.spacing * (0.7 + rng() * 0.6);
          if (rng() >= trees.chance || treeProps.length >= trees.most) continue;
          // No nearer another than its spacing - the hedge is in many runs (broken at each gate), each
          // walked on its own.
          if (treeProps.some((tree) => Math.hypot(tree.x - p.x, tree.z - p.z) < trees.spacing)) continue;
          // Not over a lane or path.
          if (lanes.some((line) => distanceToLine(line.points, p.x, p.z) < ROAD_HALF_WIDTH * (line.widthScale ?? 1) + 2)) continue;
          treeProps.push({ prop: trees.prop, variant: 0, x: p.x, z: p.z, y: 0, frontX: 0, frontZ: 1, on: null, lift: 0, reach: size.halfWidth, halfWidth: size.halfWidth, halfDepth: size.halfDepth, group: -101, up: [0, 1, 0], bare: true });
        }
        travelled += length;
      }
    }
  }

  const padBlend = { slope: spec.pads.slope, min: spec.pads.blend[0], max: spec.pads.blend[1] };
  const { props, droppedProps, looseProps } = placeProps(
    spec, site, worldSeed, rng, buildings, lanes, [], nearbyRoads, sampleTerrain, { x, z, yardRadius: 0, rim: 0 },
    { walls, gates: fieldGates }, undefined, groundAhead(sampleTerrain, null, buildings, padBlend),
    { legs: legs.map((leg) => ({ way: leg.way, side: leg.side })), field: fieldBox, strips: crops.map((crop) => ({ crop: crop.prop, box: { x: crop.x, z: crop.z, ax: across.x, az: across.z, hw: crop.halfWidth + FIELD_HEADLAND, hd: crop.halfDepth + FIELD_HEADLAND } })) },
  );
  // Its clearing the shape of what it covers (the owner: not a round), not the round its plan was
  // measured in - the hull round its fences, its lane and its buildings (their reach round each).
  const covered: CellPoint[] = [...corners, ...nodes];
  for (const house of buildings) {
    const reach = Math.hypot(house.width, house.depth) / 2;
    for (let k = 0; k < 8; k++) covered.push({ x: house.x + Math.cos((k * Math.PI) / 4) * reach, z: house.z + Math.sin((k * Math.PI) / 4) * reach });
  }
  site.covered = convexHull(covered.map((p) => ({ x: p.x - x, z: p.z - z })));
  return { featureId, kindId: kind.id, x, z, yard: { x, z, y: site.height, radius: 0, level: 0 }, entrances, lanes, trails: [], buildings, dropped, droppedRequired, props: [...crops, ...treeProps, ...props], droppedProps, padBlend, padSpill: spec.pads.spill, laneSpill: spec.pads.spill, walls, looseProps };
}

/** A path ends this far out from the door it leads to. */
const PATH_DOOR_GAP = 1.5;

/**
 * The path from a roadside compound's road to one of its buildings' doors (`door` in the building's
 * own frame - x along its front, z out of it): from the road's middle square across to a door in its
 * front; to one in a side wall, across to the front and round its corner. From the road's level to
 * the building's ground. A door at the back is come to at the front's middle instead.
 */
function pathToDoor(way: WayOut, s: number, house: House, door: { x: number; z: number }, heightAt: (s: number) => number): RoadLine {
  // The building's own axes in the world: x along its front, z out of it.
  const ax = house.frontZ;
  const az = -house.frontX;
  const world = (x: number, z: number): CellPoint => ({ x: house.x + ax * x + house.frontX * z, z: house.z + az * x + house.frontZ * z });
  const hd = house.depth / 2;
  const hw = house.width / 2;
  const front = door.z > hd * 0.5;
  const side = !front && Math.abs(door.x) > hw * 0.5 ? Math.sign(door.x) : 0;
  // Where it meets the front: before the door, or past the corner on the door's side.
  const frontX = front ? door.x : side !== 0 ? door.x + side * PATH_DOOR_GAP : 0;
  // (Its depth measures its eaves too: a door in its front stands on the wall, further in.)
  const ends: CellPoint[] = [world(frontX, (front ? door.z : hd) + PATH_DOOR_GAP)];
  if (side !== 0) ends.push(world(door.x + side * PATH_DOOR_GAP, door.z));
  // Along the road to square across from where it meets the front.
  const road = alongWay(way, s)!;
  const along = ((ends[0].x - road.x) * road.dx + (ends[0].z - road.z) * road.dz);
  const start = alongWay(way, s + along) ?? road;
  const ground = house.y - HOUSE_FLOOR_ABOVE_STREET;
  return { points: [{ x: start.x, z: start.z }, ...ends], heights: [heightAt(s + along), ...ends.map(() => ground)], widthScale: PATH_WIDTH, taperEnds: false };
}

/** A prop is only set down where the ground under it (and round it, PROP_SLOPE_MARGIN) rises no more
 *  than this over its run, either way: on level enough ground - not a crate on a bank. */
export const PROP_MAX_SLOPE = 0.15;
export const PROP_SLOPE_MARGIN = 0.5;

/** How steep the ground is under a footprint and a margin round it: the rise over run of the plane
 *  through its corners' heights, along it and across it together. */
export function footprintSlope(box: { x: number; z: number; ax: number; az: number; hw: number; hd: number }, groundAt: (x: number, z: number) => number): number {
  const hw = box.hw + PROP_SLOPE_MARGIN;
  const hd = box.hd + PROP_SLOPE_MARGIN;
  const h = (a: number, b: number): number => groundAt(box.x + box.ax * hw * a - box.az * hd * b, box.z + box.az * hw * a + box.ax * hd * b);
  const [p, q, r, t] = [h(-1, -1), h(1, -1), h(1, 1), h(-1, 1)];
  const along = (q + r - p - t) / (4 * hw);
  const across = (r + t - p - q) / (4 * hd);
  return Math.hypot(along, across);
}

/** The ground a compound's props will stand on, judged before the world's pads exist: the ground as it
 *  lies, brought to its own yard's and buildings' pads (as the world will bring it - padField). */
function groundAhead(sampleTerrain: TerrainSampler, yard: CompoundLayout["yard"] | null, buildings: House[], padBlend: CompoundLayout["padBlend"], padStop?: CompoundLayout["padStop"]): (x: number, z: number) => number {
  const pads = createPadField(compoundPads([{ yard: yard ?? { x: 0, z: 0, y: 0, radius: 0, level: 0 }, buildings, padBlend, padStop } as CompoundLayout]));
  return (x, z) => {
    const height = sampleTerrain(x, z).height;
    return pads.level(x, z, height, 1)?.height ?? height;
  };
}

/** A prop keeps this far from anything else - a building, another prop. */
const PROP_GAP = 0.6;
/** A tree in a field's hedge (FieldSpec.trees) stands this far out from it, off the field. */
const HEDGE_TREE_OUT = 2.5;

/** A farm's field's own props (`at: "field"`) keep this far in from its fence. */
const FIELD_INSET = 2;
/** Between the props of a roadside compound's row (anchor `row`): room to walk round each kiln. */
const ROW_GAP = 2;
/** And this far from a boundary's line (a wall's middle). */
const WALL_PROP_GAP = 0.9;
/** And clear of the ground before a building's front, this deep - its door's approach. */
const DOOR_APRON = 4;
/** And this far from a lane's middle or a trail's (beyond its own reach); a trail's props lie this
 *  far off it. */
const PROP_LANE_CLEARANCE = 3;
const PROP_TRAIL_OFFSET = 2;
/** Where round the yard's rim a prop is tried: this many steps round. */
const PROP_RIM_STEPS = 72;
/** The ways across the yard - from each lane's end and each trail's start to its middle - are kept
 *  this clear either side, so every way in leads on across it. */
const YARD_PATH_CLEARANCE = 2.5;
/** In the yard, a prop is tried on rings this far apart, and this far apart round each. */
const YARD_STEP = 2.5;
/** A lane's gate stands this far out past the yard's rim - back among the buildings' sides. */
const GATE_SET_BACK = 3;
/** A mine's track: every prop but its carts keeps this far from its middle (its sleepers reach
 *  1.2 m either side); its carts are tried this far apart along it. */
const RAIL_PROP_CLEARANCE = 1.8;
const RAIL_CART_STEP = 0.5;
/** And stand this far back from the track's end at the mouth, clear of the adit's portal. */
const RAIL_CART_MOUTH_GAP = 5;
/** A mine's level ground reaches out along its track to its adit's mouth this wide either side there:
 *  the whole of its slip's foot, so the face's opening stands on the yard's level. */
const RAIL_APRON = CAVE_MOUTH.width / 2;

/** A mine's pads' stop line (CompoundLayout.padStop): its adit's slip's foot, facing into the hill. */
function padStopOf(site: CompoundSite): CompoundLayout["padStop"] {
  const mouth = site.adit;
  return mouth ? { x: mouth.x, z: mouth.z, ux: mouth.ux, uz: mouth.uz } : undefined;
}

/** A mine's track (see CompoundLayout.rails): from the yard's middle to a metre short of its adit's
 *  mouth, or none. */
function railsOf(site: CompoundSite): CellPoint[] | undefined {
  const mouth = site.adit;
  return mouth ? [{ x: site.x, z: site.z }, { x: mouth.x - mouth.ux, z: mouth.z - mouth.uz }] : undefined;
}

/** A prop by a road stands this far from its middle (times its width), past its painted surface. */
const ROADSIDE_PROP_OFFSET = 6;

/** A road leading away from a compound: its line, how far along it the compound is, and which way
 *  along it is away. */
interface WayOut {
  line: RoadLine;
  lengths: number[];
  start: number;
  direction: 1 | -1;
}

/** Where a road is `s` metres along it, and which way it runs there - or null past its ends. */
function alongWay(way: WayOut, s: number): { x: number; z: number; dx: number; dz: number } | null {
  const { points } = way.line;
  const { lengths } = way;
  if (s < 0 || s > lengths[lengths.length - 1]) return null;
  let i = 1;
  while (i < lengths.length - 1 && lengths[i] < s) i++;
  const a = points[i - 1];
  const b = points[i];
  const length = Math.max(1e-6, lengths[i] - lengths[i - 1]);
  const t = (s - lengths[i - 1]) / length;
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, dx: (b.x - a.x) / length, dz: (b.z - a.z) / length };
}

/** The ways out of a compound along the roads: a roadside one's road both ways from its middle; a
 *  ring's, each road from where it arrives at a gate (its lane's outer end), on away from it. */
function waysOut(roads: RoadLine[], lanes: RoadLine[], x: number, z: number, roadside: boolean): WayOut[] {
  const starts = roadside ? [{ x, z }] : lanes.map((lane) => lane.points[0]);
  return starts.flatMap((start) => {
    let best: { line: RoadLine; segment: number; u: number; distance: number } | null = null;
    for (const line of roads) {
      for (let i = 0; i + 1 < line.points.length; i++) {
        const a = line.points[i];
        const b = line.points[i + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const u = Math.max(0, Math.min(1, ((start.x - a.x) * dx + (start.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
        const distance = Math.hypot(start.x - a.x - u * dx, start.z - a.z - u * dz);
        if (!best || distance < best.distance) best = { line, segment: i, u, distance };
      }
    }
    if (!best || best.distance > 3) return [];
    const { line, segment, u } = best;
    const lengths = [0];
    for (let i = 1; i < line.points.length; i++) lengths.push(lengths[i - 1] + Math.hypot(line.points[i].x - line.points[i - 1].x, line.points[i].z - line.points[i - 1].z));
    const startAt = lengths[segment] + u * (lengths[segment + 1] - lengths[segment]);
    const ways: WayOut[] = [1, -1].map((direction) => ({ line, lengths, start: startAt, direction: direction as 1 | -1 }));
    if (roadside) return ways;
    // From a gate, only the way that leads off from the compound.
    const further = (way: WayOut): number => {
      const p = alongWay(way, way.start + way.direction * 10);
      return p ? Math.hypot(p.x - x, p.z - z) : -Infinity;
    };
    return [ways[0], ways[1]].sort((p, q) => further(q) - further(p)).slice(0, 1);
  });
}

/**
 * Sets a compound's props down by their anchors, in their list's order: each where it fits - clear
 * of the buildings (and the ground before their doors), the lanes, the trails, the roads and the
 * props already down - and, among those, as far from the props already down as it can be, so they
 * spread out. One that fits nowhere is left out.
 */
function placeProps(
  spec: CompoundSpec,
  site: CompoundSite,
  worldSeed: number,
  rng: () => number,
  buildings: House[],
  lanes: RoadLine[],
  trails: RoadLine[],
  roads: RoadLine[],
  sampleTerrain: TerrainSampler,
  at: { x: number; z: number; yardRadius: number; rim: number; shape?: { yard: CellPoint[]; rim: CellPoint[]; gate: CellPoint[] } },
  boundary: { walls: WallRun[]; gates: PlacedProp[] } = { walls: [], gates: [] },
  rails?: CellPoint[],
  /** The ground as its own pads will leave it (see groundAhead) - what a prop is judged level on. */
  groundAt: (x: number, z: number) => number = (x, z) => sampleTerrain(x, z).height,
  /** A `lane` compound's legs, each with its buildings' side, and its field's fence - kept clear by
   *  all but its own (`at: "field"`). */
  farm?: { legs: { way: WayOut; side: number }[]; field: Box; strips: { crop: PropDef; box: Box }[] },
): { props: PlacedProp[]; droppedProps: string[]; looseProps: PlacedProp[] } {
  // The boundary's gates are down already, and its wall in the way.
  const props: PlacedProp[] = [...boundary.gates];
  /** The footprints of what is down already. */
  const rowBoxes: Box[] = [];
  const down: Box[] = boundary.gates.map((gate): Box => ({ x: gate.x, z: gate.z, ax: gate.frontZ, az: -gate.frontX, hw: gate.halfWidth, hd: gate.halfDepth }));
  const walled = (box: Box): boolean => boundary.walls.some((run) => lineToBox(run.points, box) < WALL_PROP_GAP);
  const droppedProps: string[] = [];
  const looseProps: PlacedProp[] = [];
  // The buildings, and the ground before each one's door.
  const houseBoxes = buildings.map((house): Box => ({ x: house.x, z: house.z, ax: house.frontZ, az: -house.frontX, hw: house.width / 2, hd: house.depth / 2 }));
  const aprons = buildings.map((house): Box => {
    const ahead = house.depth / 2 + DOOR_APRON / 2;
    return { x: house.x + house.frontX * ahead, z: house.z + house.frontZ * ahead, ax: house.frontZ, az: -house.frontX, hw: house.width / 2, hd: DOOR_APRON / 2 };
  });
  const roadside = site.roadAngles.length > 0;
  // The ways across the yard: from where each lane and trail meets it to its middle. A roadside
  // one has no yard to cross - its paths are its lanes.
  const paths: CellPoint[][] = roadside || farm ? [] : [...lanes.map((line) => line.points[line.points.length - 1]), ...trails.map((line) => line.points[0])].map((end) => [end, { x: at.x, z: at.z }]);
  /** The lanes with a gate across them already. */
  const gated = new Set<RoadLine>();
  // The roads leading away from it, and those with a prop by them already.
  const ways = waysOut(roads, lanes, at.x, at.z, site.roadAngles.length > 0);
  const signed = new Set<WayOut>();
  // Beside a road out on its own: on dry land, off every other road, clear of what is down already.
  const fitsByRoad = (box: Box, own: RoadLine): boolean => {
    if (footprintSlope(box, groundAt) > PROP_MAX_SLOPE) return false;
    if (roads.some((line) => line !== own && lineToBox(line.points, box) < ROAD_HALF_WIDTH)) return false;
    if (houseBoxes.some((house) => boxGap(house, box) < PROP_GAP) || down.some((other) => boxGap(other, box) < PROP_GAP)) return false;
    return corners(box).every((p) => {
      const ground = sampleTerrain(p.x, p.z);
      return ground.isLand && ground.lakeFactor < 0.02;
    });
  };
  // A gate stands across its lane: only the other ways are kept clear of it.
  // One set before a building's front stands on its apron, off the path to its door.
  // A mine's track is kept clear but by its carts, which stand on it.
  const fits = (box: Box, limit: number | CellPoint[] | null, onTrail: RoadLine | null, acrossLane: RoadLine | null = null, onApron = false, onRails = false, inField: Box | null = null): boolean => {
    if (rails && !onRails && lineToBox(rails, box) < RAIL_PROP_CLEARANCE) return false;
    // A farm's field: its own props inside their strip, clear of its fences; every other one clear of it.
    if (farm && (inField ? corners(box).some((p) => polygonGap(corners({ ...inField, hw: inField.hw - FIELD_INSET, hd: inField.hd - FIELD_INSET }), p.x, p.z) > 0) : boxGap(farm.field, box) < PROP_GAP)) return false;
    if (footprintSlope(box, groundAt) > PROP_MAX_SLOPE) return false;
    // Within a round of this radius, or - a polygon yard - inside that polygon.
    if (limit !== null && corners(box).some((p) => (typeof limit === "number" ? Math.hypot(p.x - at.x, p.z - at.z) > limit : polygonGap(limit, p.x - at.x, p.z - at.z) > 0))) return false;
    if (!acrossLane && paths.some((path) => lineToBox(path, box) < YARD_PATH_CLEARANCE)) return false;
    if (houseBoxes.some((house) => boxGap(house, box) < PROP_GAP) || (!onApron && aprons.some((apron) => boxGap(apron, box) < 0))) return false;
    if (lanes.some((line) => line !== acrossLane && lineToBox(line.points, box) < PROP_LANE_CLEARANCE)) return false;
    if (trails.some((line) => line !== onTrail && lineToBox(line.points, box) < PROP_LANE_CLEARANCE)) return false;
    if (onTrail && lineToBox(onTrail.points, box) < PROP_TRAIL_OFFSET - 0.01) return false;
    if (roads.some((line) => distanceToLine(line.points, box.x, box.z) < Math.hypot(box.hw, box.hd) + ROAD_HALF_WIDTH + 1)) return false;
    if (down.some((other) => boxGap(other, box) < PROP_GAP)) return false;
    if (!acrossLane && walled(box)) return false;
    return corners(box).every((p) => {
      const ground = sampleTerrain(p.x, p.z);
      return ground.isLand && ground.lakeFactor < 0.02;
    });
  };
  // On the shore: its origin on the dry land's last step, nothing down there already, and - a long one
  // - water for the whole of its length and breadth, from just past the edge out.
  const fitsShore = (box: Box, origin: CellPoint, long: boolean): boolean => {
    if (houseBoxes.some((house) => boxGap(house, box) < PROP_GAP) || down.some((other) => boxGap(other, box) < PROP_GAP)) return false;
    if (roads.some((line) => distanceToLine(line.points, box.x, box.z) < Math.hypot(box.hw, box.hd) + ROAD_HALF_WIDTH + 1)) return false;
    // The box's own axes: ax is its width's way, and its length's is across that.
    const lx = -box.az;
    const lz = box.ax;
    const ground = sampleTerrain(origin.x, origin.z);
    if (!ground.isLand || ground.height > SEA_MAX_EDGE_HEIGHT || ground.lakeFactor >= MAX_LAKE_FACTOR) return false;
    if (!long) return true;
    const far = (box.x - origin.x) * lx + (box.z - origin.z) * lz + box.hd;
    for (let t = SHORE_WET_FROM; t <= far; t += 2) {
      for (const w of [-box.hw, 0, box.hw]) {
        if (sampleTerrain(origin.x + lx * t + box.ax * w, origin.z + lz * t + box.az * w).isLand) return false;
      }
    }
    return true;
  };
  const spread = (box: Box): number => Math.min(Infinity, ...down.map((other) => boxGap(other, box)));

  for (const entry of spec.props) {
    const count = entry.count[0] + Math.floor(rng() * (entry.count[1] - entry.count[0] + 1));
    for (let k = 0; k < count; k++) {
      if (rng() >= entry.chance) continue;
      const arranged: Arranged = entry.placed.kind === "prop" ? arrangeProp(entry.placed.prop, worldSeed, rng, entry.at === "shore") : arrangeGroup(entry.placed.group, worldSeed, rng);
      if (arranged.members.length === 0) continue;
      const r = arranged.reach;
      /** A long one on the shore (a jetty) runs out over the water and wants it for its length. */
      const long = arranged.box.hd * 2 >= SHORE_LONG;
      /** Candidates: where, which way it faces, the trail it lies by, and how far from the middle it
       *  may reach (null: no matter). */
      const candidates: { x: number; z: number; fx: number; fz: number; trail: RoadLine | null; limit: number | CellPoint[] | null; lane?: RoadLine; way?: WayOut; front?: boolean; rails?: boolean; shore?: boolean; row?: boolean; field?: Box }[] = [];
      /** Where its footprint lies, set down as a candidate says. */
      const boxAt = (c: (typeof candidates)[number]): Box => {
        const length = Math.hypot(c.fx, c.fz) || 1;
        const fx = c.fx / length;
        const fz = c.fz / length;
        const { cx, cz, hw, hd } = arranged.box;
        return { x: c.x + fz * cx + fx * cz, z: c.z - fx * cx + fz * cz, ax: fz, az: -fx, hw, hd };
      };
      if (farm && (entry.at === "yard" || entry.at === "yardEdge")) {
        // A farm's yard: the strip along its lane on its buildings' side, before their fronts -
        // further back for its edge - turned freely.
        for (const leg of farm.legs) {
          const length = leg.way.lengths[leg.way.lengths.length - 1];
          const near = ROAD_HALF_WIDTH * (leg.way.line.widthScale ?? 1) + r + 0.5;
          const offsets = entry.at === "yard" ? [near, near + 1.5, near + 3] : [near + 7, near + 10, near + 14];
          for (let t = 0; t <= length; t += YARD_STEP) {
            const p = alongWay(leg.way, t);
            if (!p) continue;
            for (const off of offsets) {
              const turn = rng() * Math.PI * 2;
              candidates.push({ x: p.x - p.dz * leg.side * off, z: p.z + p.dx * leg.side * off, fx: Math.sin(turn), fz: Math.cos(turn), trail: null, limit: null });
            }
          }
        }
      } else if (entry.at === "field") {
        // In a farm's field, among the crop of one of its strips (of the crops it wants), facing out
        // over its front.
        if (!farm) continue;
        const strips = farm.strips.filter((strip) => !entry.crops || entry.crops.includes(strip.crop));
        const area = strips.reduce((sum, strip) => sum + strip.box.hw * strip.box.hd, 0);
        for (let k = 0; k < 40 && strips.length > 0; k++) {
          let pick = rng() * area;
          const field = (strips.find((strip) => (pick -= strip.box.hw * strip.box.hd) < 0) ?? strips[strips.length - 1]).box;
          const fx = field.az;
          const fz = -field.ax;
          const u = (rng() * 2 - 1) * (field.hw - FIELD_INSET);
          const w = (rng() * 2 - 1) * (field.hd - FIELD_INSET);
          candidates.push({ x: field.x + field.ax * u + fx * w, z: field.z + field.az * u + fz * w, fx: -fx, fz: -fz, trail: null, limit: null, field });
        }
      } else if (roadside && (entry.at === "yard" || entry.at === "yardEdge") && ways.length > 0) {
        // A roadside one's yard: the strip either side of its road, between it and the fronts -
        // further out for its edge - turned freely.
        const way = ways[0];
        const span = Math.max(10, site.radius - ROADSIDE_SPAN_MARGIN);
        const near = ROAD_HALF_WIDTH * (way.line.widthScale ?? 1) + r + 1;
        const offsets = entry.at === "yard" ? [near, near + 2, near + 4] : [near + 8, near + 12];
        for (let t = -span; t <= span; t += YARD_STEP) {
          const p = alongWay(way, way.start + t);
          if (!p) continue;
          for (const side of [-1, 1]) {
            for (const off of offsets) {
              const turn = rng() * Math.PI * 2;
              candidates.push({ x: p.x - p.dz * side * off, z: p.z + p.dx * side * off, fx: Math.sin(turn), fz: Math.cos(turn), trail: null, limit: null });
            }
          }
        }
      } else if (entry.at === "row") {
        // Along the road on the side the buildings leave free, fronts to it, set back as they are:
        // from the middle out, the first spot that fits - each beside the last.
        const way = ways[0];
        if (!way) continue;
        const mid = alongWay(way, way.start);
        if (!mid) continue;
        const sideOf = (house: House): number => Math.sign((house.x - mid.x) * -mid.dz + (house.z - mid.z) * mid.dx) || 1;
        const side = buildings.length > 0 ? -sideOf(buildings[0]) : 1;
        const span = Math.max(10, site.radius - ROADSIDE_SPAN_MARGIN);
        // Its front edge (its box's reach toward +z) at the setback.
        const out = ROAD_HALF_WIDTH * (way.line.widthScale ?? 1) + ROADSIDE_SETBACK + arranged.box.cz + arranged.box.hd;
        const offsets: number[] = [];
        for (let t = 0; t <= span; t += ROADSIDE_STEP) offsets.push(...(t === 0 ? [0] : [t, -t]));
        for (const t of offsets) {
          const p = alongWay(way, way.start + t);
          if (!p) continue;
          const nx = -p.dz * side;
          const nz = p.dx * side;
          candidates.push({ x: p.x + nx * out, z: p.z + nz * out, fx: -nx, fz: -nz, trail: null, limit: null, row: true });
        }
      } else if (entry.at === "shore") {
        // On the water's edge of the sea it looks to, along the yard's frontage, its origin where the
        // land ends, +z out over the water. A long one (a pier) is one of `count` spread evenly along
        // the frontage - each tried nearest its own share first; the rest anywhere along it.
        const sea = site.sea;
        if (!sea) continue;
        const ux = Math.cos(sea.angle);
        const uz = Math.sin(sea.angle);
        // How far the yard reaches along the shore either side of the way down.
        const frontage = Math.max(SHORE_MIN_SPAN, ...(at.shape ? at.shape.yard.map((p) => Math.abs(-p.x * uz + p.z * ux)) : [at.yardRadius]));
        const share = long && count > 1 ? frontage * PIER_SPREAD * (((k + 0.5) / count) * 2 - 1) : 0;
        const offsets: number[] = [];
        for (let o = -frontage; o <= frontage; o += SHORE_STEP) offsets.push(o);
        offsets.sort((a, b) => Math.abs(a - share) - Math.abs(b - share));
        for (const o of offsets) {
          for (const side of [1]) {
            const bx = sea.x - uz * o * side;
            const bz = sea.z + ux * o * side;
            // The edge along this line: the last dry step before the first water.
            let edge: CellPoint | null = null;
            for (let t = -SHORE_SEARCH; t <= SHORE_SEARCH; t += 1) {
              const here = sampleTerrain(bx + ux * t, bz + uz * t);
              const ahead = sampleTerrain(bx + ux * (t + 1), bz + uz * (t + 1));
              if (here.isLand && !ahead.isLand) { edge = { x: bx + ux * (t + 0.5 - SHORE_INSET), z: bz + uz * (t + 0.5 - SHORE_INSET) }; break; }
            }
            if (edge) candidates.push({ x: edge.x, z: edge.z, fx: ux, fz: uz, trail: null, limit: null, shore: true });
          }
        }
      } else if (entry.at === "beach") {
        // Between the yard and the water: back from the edge, either side of the way down, boats
        // drawn up with their bows to the sea.
        const sea = site.sea;
        if (!sea) continue;
        const ux = Math.cos(sea.angle);
        const uz = Math.sin(sea.angle);
        const inland = sea.distance - at.yardRadius - r - 0.5;
        for (let back = BEACH_SET_BACK + r; back <= inland; back += 2) {
          for (let o = 0; o <= BEACH_SPAN; o += 3) {
            for (const side of o === 0 ? [1] : [1, -1]) {
              const turn = (rng() - 0.5) * 0.5;
              candidates.push({ x: sea.x - ux * back - uz * o * side, z: sea.z - uz * back + ux * o * side, fx: Math.cos(sea.angle + turn), fz: Math.sin(sea.angle + turn), trail: null, limit: null });
            }
          }
        }
      } else if (entry.at === "rails") {
        // On a mine's track, along it (its level ground reaches out to the mouth with it): from just
        // short of the mouth's portal in.
        if (rails) {
          const [a, b] = rails;
          const length = Math.hypot(b.x - a.x, b.z - a.z);
          const dx = (b.x - a.x) / length;
          const dz = (b.z - a.z) / length;
          for (let t = length - RAIL_CART_MOUTH_GAP; t >= 0; t -= RAIL_CART_STEP) candidates.push({ x: a.x + dx * t, z: a.z + dz * t, fx: dx, fz: dz, trail: null, limit: null, rails: true });
        }
      } else if (entry.at === "yard") {
        // Anywhere in the yard, on rings out from its middle, turned freely.
        for (let ring = 0; ring * YARD_STEP <= at.yardRadius - Math.min(arranged.box.hw, arranged.box.hd); ring++) {
          const radius = ring * YARD_STEP;
          const steps = Math.max(1, Math.floor((2 * Math.PI * radius) / YARD_STEP));
          const start = rng() * Math.PI * 2;
          for (let s = 0; s < steps; s++) {
            const angle = start + (s / steps) * Math.PI * 2;
            const turn = rng() * Math.PI * 2;
            candidates.push({ x: at.x + Math.cos(angle) * radius, z: at.z + Math.sin(angle) * radius, fx: Math.sin(turn), fz: Math.cos(turn), trail: null, limit: at.shape ? at.shape.yard : at.yardRadius });
          }
        }
      } else if (entry.at === "yardEdge") {
        // Round the rim: just inside the yard's edge, or back between the buildings, facing in.
        const start = rng() * Math.PI * 2;
        for (let s = 0; s < PROP_RIM_STEPS; s++) {
          const angle = start + (s / PROP_RIM_STEPS) * Math.PI * 2;
          // (A polygon's rim and yard are further or nearer the middle by the way the ray meets
          // them, and it faces in square to its edge.)
          const rimHit = at.shape ? rayHit(at.shape.rim, angle) : null;
          const yardHit = at.shape ? rayHit(at.shape.yard, angle) : null;
          const facing = yardHit ? Math.atan2(yardHit.nz, yardHit.nx) : angle;
          for (const radius of [(rimHit ? rimHit.distance : at.rim) + r + 0.5, (rimHit ? rimHit.distance : at.rim) + r + 3, (yardHit ? yardHit.distance : at.yardRadius) - r - 0.5]) {
            if (radius <= r) continue;
            const turn = (rng() - 0.5) * 0.6;
            candidates.push({ x: at.x + Math.cos(angle) * radius, z: at.z + Math.sin(angle) * radius, fx: -Math.cos(facing + turn), fz: -Math.sin(facing + turn), trail: null, limit: site.radius });
          }
        }
      } else if (entry.at === "byBuilding") {
        // Along a building's sides, from just behind its front back - then along its back - facing
        // as it does.
        // By its building where it has one - otherwise by any.
        const named = buildings.filter((house) => house.building === entry.building);
        const houses = entry.building && named.length > 0 ? named : buildings;
        for (const house of shuffled(houses, rng)) {
          const hw = house.width / 2;
          const hd = house.depth / 2;
          const at = (u: number, w: number) => ({ x: house.x + house.frontZ * u + house.frontX * w, z: house.z - house.frontX * u + house.frontZ * w, fx: house.frontX, fz: house.frontZ, trail: null, limit: site.radius });
          for (let w = hd - r - PROP_GAP; w >= -hd + r; w -= 1.5) {
            for (const side of rng() < 0.5 ? [-1, 1] : [1, -1]) candidates.push(at(side * (hw + r + PROP_GAP + 0.05), w));
          }
          for (let u = -hw + r; u <= hw - r; u += 1.5) candidates.push(at(u, -(hd + r + PROP_GAP + 0.05)));
        }
      } else if (entry.at === "front") {
        // Along a building's front, just out from it (past its eaves), anywhere across it the path
        // to its door leaves free - facing out as it does.
        const named = buildings.filter((house) => house.building === entry.building);
        const houses = entry.building && named.length > 0 ? named : buildings;
        for (const house of shuffled(houses, rng)) {
          const hw = house.width / 2;
          const out = house.depth / 2 + r + PROP_GAP;
          const across: number[] = [];
          for (let u = -hw + r; u <= hw - r; u += 1) across.push(u);
          for (const u of shuffled(across, rng)) {
            candidates.push({ x: house.x + house.frontZ * u + house.frontX * out, z: house.z - house.frontX * u + house.frontZ * out, fx: house.frontX, fz: house.frontZ, trail: null, limit: null, front: true });
          }
        }
      } else if (entry.at === "gate") {
        // Across a lane not gated yet, out past the yard's rim, facing out along it.
        const open = lanes.filter((line) => !gated.has(line));
        if (open.length === 0) continue;
        for (const lane of shuffled(open, rng)) {
          const outer = lane.points[0];
          const angle = Math.atan2(outer.z - at.z, outer.x - at.x);
          // Square to the wall where it crosses the lane.
          const hit = at.shape ? rayHit(at.shape.gate, angle) : null;
          const radius = hit ? hit.distance : at.rim + GATE_SET_BACK;
          candidates.push({ x: at.x + Math.cos(angle) * radius, z: at.z + Math.sin(angle) * radius, fx: hit ? hit.nx : Math.cos(angle), fz: hit ? hit.nz : Math.sin(angle), trail: null, limit: null, lane });
        }
      } else if (entry.at === "road") {
        // Out along a road not signed yet, beside it - either side - its +x towards the road, so a
        // sign's arm reaches over it and its board faces the way the road runs.
        const open = ways.filter((way) => !signed.has(way));
        if (open.length === 0) continue;
        const out = entry.distance[0] + rng() * (entry.distance[1] - entry.distance[0]);
        for (const way of shuffled(open, rng)) {
          for (const tried of [out, out * 0.8, out * 1.2, out * 0.6]) {
            const p = alongWay(way, way.start + way.direction * tried);
            if (!p) continue;
            for (const side of rng() < 0.5 ? [-1, 1] : [1, -1]) {
              const nx = -p.dz * side;
              const nz = p.dx * side;
              const off = ROADSIDE_PROP_OFFSET * (way.line.widthScale ?? 1) + r;
              candidates.push({ x: p.x + nx * off, z: p.z + nz * off, fx: nz, fz: -nx, trail: null, limit: null, way });
            }
          }
        }
      } else {
        // Beside a trail, out past the buildings, lying along it.
        for (const trail of trails) {
          let travelled = 0;
          for (let i = 0; i + 1 < trail.points.length; i++) {
            const a = trail.points[i];
            const b = trail.points[i + 1];
            const length = Math.hypot(b.x - a.x, b.z - a.z);
            const dx = (b.x - a.x) / length;
            const dz = (b.z - a.z) / length;
            for (let t = 0; t < length; t += 3) {
              const along = travelled + t;
              // Out past the buildings' furthest corners.
              if (along + at.yardRadius < site.radius - RING_MARGIN + 2) continue;
              const px = a.x + dx * t;
              const pz = a.z + dz * t;
              for (const side of rng() < 0.5 ? [-1, 1] : [1, -1]) {
                const off = r + PROP_TRAIL_OFFSET;
                const turn = (rng() - 0.5) * 0.5;
                // Its +x (the long way of a log) along the trail.
                candidates.push({ x: px - dz * side * off, z: pz + dx * side * off, fx: -Math.sin(Math.atan2(dz, dx) + turn), fz: Math.cos(Math.atan2(dz, dx) + turn), trail, limit: null });
              }
            }
            travelled += length;
          }
        }
      }
      let best: (typeof candidates)[number] | null = null;
      let bestBox: Box | null = null;
      let bestSpread = -Infinity;
      for (const c of candidates) {
        const box = boxAt(c);
        if (c.row && rowBoxes.some((other) => boxGap(box, other) < ROW_GAP)) continue;
        if (!(c.shore ? fitsShore(box, c, long) : c.way ? fitsByRoad(box, c.way.line) : fits(box, c.limit, c.trail, c.lane ?? null, c.front === true, c.rails === true, c.field ?? null))) continue;
        const score = spread(box) + rng() * 2;
        if (score > bestSpread) {
          bestSpread = score;
          best = c;
          bestBox = box;
          // Along a building or a trail, the first that fits - near the front, near the yard; a gate
          // on the first lane it fits.
          if (entry.at === "byBuilding" || entry.at === "front" || entry.at === "trail" || entry.at === "gate" || entry.at === "road" || entry.at === "row" || entry.at === "field" || (entry.at === "shore" && long)) break;
        }
      }
      if (!best) {
        droppedProps.push(entry.placed.kind === "prop" ? entry.placed.prop.id : entry.placed.group.id);
        continue;
      }
      if (best.lane) gated.add(best.lane);
      if (best.way) signed.add(best.way);
      const length = Math.hypot(best.fx, best.fz) || 1;
      const set = setDown(arranged, best.x, best.z, best.fx / length, best.fz / length, down.length);
      props.push(...set);
      looseProps.push(...set);
      if (entry.at === "shore") for (const prop of set) SHORE_PROPS.add(prop);
      down.push(bestBox!);
      if (best.row) rowBoxes.push(bestBox!);
    }
  }
  return { props, droppedProps, looseProps };
}

/** The props set down on a shore (anchor `shore`): they run out over the water, so the ground's slope
 *  under them is no judge (dropSteepProps leaves them). */
const SHORE_PROPS = new WeakSet<PlacedProp>();

/** How far apart a draped prop's ground is read (PlacedProp.drape). */
const DRAPE_STEP = 2;

/** A draped prop (PropDef.ground "drape") on the ground: its middle on the ground under it, and the
 *  ground under the rest of it read, a grid over its footprint, against that (see drapeModel). */
function drapeOver(prop: PlacedProp, sampleTerrain: TerrainSampler): void {
  prop.y = sampleTerrain(prop.x, prop.z).height;
  const nx = Math.max(2, Math.ceil((prop.halfWidth * 2) / DRAPE_STEP) + 1);
  const nz = Math.max(2, Math.ceil((prop.halfDepth * 2) / DRAPE_STEP) + 1);
  const heights = new Float32Array(nx * nz);
  // Its +x is (frontZ, -frontX) in the world, its +z (frontX, frontZ).
  for (let b = 0; b < nz; b++) {
    for (let a = 0; a < nx; a++) {
      const lx = -prop.halfWidth + a * DRAPE_STEP;
      const lz = -prop.halfDepth + b * DRAPE_STEP;
      heights[b * nx + a] = sampleTerrain(prop.x + lx * prop.frontZ + lz * prop.frontX, prop.z - lx * prop.frontX + lz * prop.frontZ).height - prop.y;
    }
  }
  prop.drape = { step: DRAPE_STEP, nx, nz, heights };
}

/** The height a plumb prop stands at: the ground under its middle - but a jetty (a long shore prop) has its deck a
 *  fixed way over the water, as the bank beside it may stand high or be cut away. */
function plumbHeight(prop: PlacedProp, sampleTerrain: TerrainSampler): number {
  const ground = sampleTerrain(prop.x, prop.z);
  return SHORE_PROPS.has(prop) && prop.halfDepth * 2 >= SHORE_LONG ? Math.max(ground.waterSurface, SEA_LEVEL) + SHORE_DECK : ground.height;
}

/** A footprint: a rectangle round (x, z), its half-extents along its unit axis (ax, az) and across
 *  it. */
interface Box {
  x: number;
  z: number;
  ax: number;
  az: number;
  hw: number;
  hd: number;
}

function corners(box: Box): CellPoint[] {
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({ x: box.x + box.ax * box.hw * a - box.az * box.hd * b, z: box.z + box.az * box.hw * a + box.ax * box.hd * b }));
}

/** How far apart two footprints are along the axis that parts them most - negative where they
 *  overlap (a lower bound of the distance between them). */
function boxGap(p: Box, q: Box): number {
  let gap = -Infinity;
  for (const box of [p, q]) {
    for (const [ux, uz] of [[box.ax, box.az], [-box.az, box.ax]]) {
      const project = (b: Box): [number, number] => {
        const values = corners(b).map((c) => c.x * ux + c.z * uz);
        return [Math.min(...values), Math.max(...values)];
      };
      const [p0, p1] = project(p);
      const [q0, q1] = project(q);
      gap = Math.max(gap, q0 - p1, p0 - q1);
    }
  }
  return gap;
}

/** How far a line comes to a footprint - 0 where it crosses it. */
function lineToBox(points: CellPoint[], box: Box): number {
  let best = Infinity;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5));
    for (let s = 0; s <= steps; s++) {
      const px = a.x + ((b.x - a.x) * s) / steps - box.x;
      const pz = a.z + ((b.z - a.z) * s) / steps - box.z;
      const u = Math.abs(px * box.ax + pz * box.az) - box.hw;
      const w = Math.abs(-px * box.az + pz * box.ax) - box.hd;
      best = Math.min(best, Math.hypot(Math.max(0, u), Math.max(0, w)));
    }
  }
  return best;
}

function shuffled<T>(list: T[], rng: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * The props its kind's list set down (CompoundLayout.looseProps) taken out again where the ground as
 * it now lies - roads graded, the yards and buildings levelled, before the props' own pads - is too
 * steep under them (PROP_MAX_SLOPE): placeProps judged it ahead, from the compound's own pads alone.
 * A whole group goes with any of it that stands on the ground, and what stands on what goes.
 */
export function dropSteepProps(layouts: CompoundLayout[], sampleTerrain: TerrainSampler): void {
  const groundAt = (x: number, z: number): number => sampleTerrain(x, z).height;
  for (const layout of layouts) {
    if (!layout.looseProps?.length) continue;
    const steep = new Set<number>();
    for (const prop of layout.looseProps) {
      if (prop.on || SHORE_PROPS.has(prop)) continue;
      const box = { x: prop.x, z: prop.z, ax: prop.frontZ, az: -prop.frontX, hw: prop.halfWidth, hd: prop.halfDepth };
      if (footprintSlope(box, groundAt) > PROP_MAX_SLOPE) steep.add(prop.group);
    }
    if (steep.size === 0) continue;
    const gone = new Set(layout.looseProps.filter((prop) => steep.has(prop.group)));
    // (One on another goes with it.)
    for (const prop of layout.props) if (prop.on && gone.has(prop.on)) gone.add(prop);
    for (const prop of gone) layout.droppedProps.push(prop.prop.id);
    layout.props = layout.props.filter((prop) => !gone.has(prop));
    layout.looseProps = layout.looseProps.filter((prop) => !gone.has(prop));
  }
}

/**
 * Each prop's height, once the yard and the buildings' pads are levelled: a group's members on the
 * ground all at the mean of the ground under them (a pad of its own levels it there - see
 * propPads), and one on another on that one's top. One that lies on the slope (PropDef.ground)
 * sits on the ground under its middle instead, tilted to the ground's rise across its footprint
 * either way. In list order - one is always after what it stands on.
 */
export function settleProps(layouts: CompoundLayout[], sampleTerrain: TerrainSampler): void {
  for (const layout of layouts) settlePlacedProps(layout.props, sampleTerrain);
}

/** Props set on the ground as it lies - each as its `ground` says, a group's level ones at their
 *  mean height, one on another at that one's top - with no level ground made under them (a
 *  settlement's yard props, see plotProps.ts; a compound's, before its pads are made to them). */
export function settlePlacedProps(props: PlacedProp[], sampleTerrain: TerrainSampler): void {
  for (const prop of props) if (!prop.on && prop.prop.ground === "slope") lieOnSlope(prop, sampleTerrain);
  // One standing plumb: on the ground under its middle, upright.
  for (const prop of props) if (!prop.on && prop.prop.ground === "plumb") prop.y = plumbHeight(prop, sampleTerrain);
  for (const prop of props) if (!prop.on && prop.prop.ground === "drape") drapeOver(prop, sampleTerrain);
  const levels = new Map<number, number[]>();
  for (const prop of props) {
    if (prop.on || prop.prop.ground !== "level") continue;
    const list = levels.get(prop.group) ?? [];
    list.push(sampleTerrain(prop.x, prop.z).height);
    levels.set(prop.group, list);
  }
  const mean = (list: number[]): number => list.reduce((a, b) => a + b, 0) / list.length;
  for (const prop of props) {
    if (prop.on) prop.y = prop.on.y + prop.lift;
    else if (prop.prop.ground === "level") prop.y = mean(levels.get(prop.group)!);
  }
}

/** A mine's timber portal stands this far in from its adit's slip's foot: at the slip's back wall,
 *  where the hill closes over it and the lair's tunnel opens (dungeonParts/caveMouth.json5: the
 *  tunnel is cut from 17 m in, the lair's own first set stands 2.5 m past the slip). */
export const ADIT_PORTAL_IN = CAVE_MOUTH.length - 0.5;

/**
 * A mine's adit's fixtures, once the ground is final: its timber portal framing the mouth at the
 * slip's back wall, and its track on along the slip's floor from the yard's track (which ends at the
 * slip's foot) in under the portal - both at the slip's floor level, which the ground under the slip
 * (taken out, not lowered) does not know.
 */
export function aditFixtures(mouth: CaveMouthSite, frame: PropDef | undefined, railTrack: PropDef | undefined, seed: number): { props: PlacedProp[]; walls: WallRun[] } {
  const props: PlacedProp[] = [];
  const walls: WallRun[] = [];
  if (frame) {
    const { halfWidth, halfDepth } = measureProp(frame, seed, 0);
    props.push({ prop: frame, variant: 0, x: mouth.x + mouth.ux * ADIT_PORTAL_IN, z: mouth.z + mouth.uz * ADIT_PORTAL_IN, y: mouth.y, frontX: -mouth.ux, frontZ: -mouth.uz, on: null, lift: 0, reach: Math.hypot(halfWidth, halfDepth), halfWidth, halfDepth, group: -1, up: [0, 1, 0] });
  }
  if (railTrack) {
    const points: CellPoint[] = [];
    const steps = Math.ceil((ADIT_PORTAL_IN + 1) / 1.5);
    for (let i = 0; i <= steps; i++) {
      const along = -1 + ((ADIT_PORTAL_IN + 1) * i) / steps;
      points.push({ x: mouth.x + mouth.ux * along, z: mouth.z + mouth.uz * along });
    }
    walls.push({ prop: railTrack, variant: 0, points, heights: points.map(() => mouth.y), ends: ["join", "free"], breach: false });
  }
  return { props, walls };
}

/** A boundary run is drawn (and comes into the collision world) in stretches no longer than this - by
 *  default (`wallStretches`' `stretch`: a bridge is one, its arches and ramps laid along the whole). */
const WALL_STRETCH = 24;

/**
 * A boundary run as the stretches it is drawn in - each its own model, stood at its first point, its
 * points in its own space from there - joined end to end (see LineRun's `join`).
 */
export function wallStretches(run: WallRun, seed: number, stretch = WALL_STRETCH): { x: number; y: number; z: number; frontX: number; frontZ: number; model: (far: boolean) => BuildingModel }[] {
  const cuts = [0];
  let travelled = 0;
  for (let k = 1; k < run.points.length; k++) {
    travelled += Math.hypot(run.points[k].x - run.points[k - 1].x, run.points[k].z - run.points[k - 1].z);
    if (travelled >= stretch && k < run.points.length - 1) {
      cuts.push(k);
      travelled = 0;
    }
  }
  cuts.push(run.points.length - 1);
  const stretches = [];
  for (let n = 0; n + 1 < cuts.length; n++) {
    const from = cuts[n];
    const to = cuts[n + 1];
    const origin = { x: run.points[from].x, y: run.heights[from], z: run.points[from].z };
    const points: Vec3[] = [];
    for (let k = from; k <= to; k++) points.push([run.points[k].x - origin.x, run.heights[k] - origin.y, run.points[k].z - origin.z]);
    const line: LineRun = { points, ends: [n === 0 ? run.ends[0] : "join", n === cuts.length - 2 ? run.ends[1] : "join"], breach: run.breach, width: run.width, base: run.base === undefined ? undefined : run.base - origin.y };
    const variant = run.variant + n;
    stretches.push({ ...origin, frontX: 0, frontZ: 1, model: (far: boolean) => generateLine(run.prop, seed, variant, line, far) });
  }
  return stretches;
}

/** A prop lying on the slope (PropDef.ground "slope"): on the ground under its middle, tilted to
 *  the ground's rise across its footprint either way. */
function lieOnSlope(prop: PlacedProp, sampleTerrain: TerrainSampler): void {
  // The ground's rise across it (along its width, its +x) and along it (front to back).
  const ax = prop.frontZ;
  const az = -prop.frontX;
  const h = (u: number, w: number): number => sampleTerrain(prop.x + ax * u + prop.frontX * w, prop.z + az * u + prop.frontZ * w).height;
  const across = (h(prop.halfWidth, 0) - h(-prop.halfWidth, 0)) / Math.max(0.1, 2 * prop.halfWidth);
  const along = (h(0, prop.halfDepth) - h(0, -prop.halfDepth)) / Math.max(0.1, 2 * prop.halfDepth);
  const gx = ax * across + prop.frontX * along;
  const gz = az * across + prop.frontZ * along;
  const length = Math.hypot(gx, 1, gz);
  prop.up = [-gx / length, 1 / length, -gz / length];
  prop.y = h(0, 0);
}

/** A wall run's ground (and a plumb prop's) is read at least this often along it. */
const WALL_GROUND_STEP = 1.5;

/**
 * What stands on the ground as it lies, set on it once the ground is final - pads, props' pads and
 * all: each plumb prop (a headstone) on the ground under its middle; and each boundary run, its
 * line (any polyline - a long straight side as well as a curve) filled in with points no further
 * apart than WALL_GROUND_STEP, its corners kept where they are, and the ground read at each - so it
 * follows every dip and rise between its corners.
 */
export function settleOnGround(layouts: CompoundLayout[], sampleTerrain: TerrainSampler): void {
  for (const layout of layouts) {
    for (const prop of layout.props) {
      if (prop.on) continue;
      if (prop.prop.ground === "plumb") prop.y = plumbHeight(prop, sampleTerrain);
      // (And one lying on the slope again - a pad may have changed it.)
      else if (prop.prop.ground === "slope") lieOnSlope(prop, sampleTerrain);
      else if (prop.prop.ground === "drape") drapeOver(prop, sampleTerrain);
    }
    settleWallRuns(layout.walls, sampleTerrain);
  }
}

/** Wall runs set on the ground as it lies (see settleOnGround) - a compound's boundary, a road's
 *  fences. */
export function settleWallRuns(runs: WallRun[], sampleTerrain: TerrainSampler): void {
  for (const run of runs) {
    const points: CellPoint[] = [run.points[0]];
    for (let k = 1; k < run.points.length; k++) {
      const a = run.points[k - 1];
      const b = run.points[k];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / WALL_GROUND_STEP));
      for (let i = 1; i <= n; i++) points.push({ x: a.x + ((b.x - a.x) * i) / n, z: a.z + ((b.z - a.z) * i) / n });
    }
    run.points = points;
    run.heights = points.map((p) => sampleTerrain(p.x, p.z).height);
  }
}

/** Every compound laid out, round the gates its roads arrived at (RoadNetwork.gates, by place). */
export function layoutCompounds(features: FeatureSite[], roads: Pick<RoadNetwork, "places" | "gates" | "stretches">, sampleTerrain: TerrainSampler, worldSeed: number): CompoundLayout[] {
  const placeOf = new Map(roads.places.flatMap((place) => (place.feature ? [[place.feature, place.id] as const] : [])));
  return features.flatMap((feature) => {
    if (!feature.compound) return [];
    const placeId = placeOf.get(feature);
    const gates = placeId === undefined ? [] : roads.gates[placeId];
    return [layoutCompound(feature.id, feature.kind, feature.compound, gates, roads.stretches, sampleTerrain, worldSeed)];
  });
}
