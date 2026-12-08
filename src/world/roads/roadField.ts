import { ROAD_CLASSES, ROAD_HALF_WIDTH, ROAD_SIDE_SLOPE, ROAD_SHOULDER_MIN, ROAD_SHOULDER_MAX, type RoadClassId, type RoadProfile } from "./roadConfig";
import { smoothstep } from "../mathUtils";
import type { CellPoint } from "../cells/cellGrid";

/** Anything the ground is graded to and painted as road: countryside roads and settlement streets. */
export interface RoadLine {
  points: CellPoint[];
  heights: number[];
  /** How wide this line is next to a countryside road (1): its level ground, painted surface and
   *  verge all scale with it. Streets are narrower. */
  widthScale?: number;
  /** A share of that width at each point, where it changes along the line - narrower where a road
   *  climbs a steep hillside (roadShaping.ts's steepWidths). All 1 if left out. */
  widths?: number[];
  /** False for a line that joins another at its ends (a road at a gate, a street at a junction),
   *  whose grading must not fade out there. */
  taperEnds?: boolean;
  /** A road's class (see ROAD_CLASSES) - its cross-section - or none: a street, a lane, a path,
   *  level across. */
  roadClass?: RoadClassId;
  /** Where along it (metres, from its start) it is carried over the water on a bridge - see
   *  bridges.ts: there it grades and paints nothing, the ground under it left as it lies. */
  bridges?: [number, number][];
}

export interface RoadQuery {
  /** Distance to the nearest road centreline in countryside-road units: the true distance divided
   *  by that line's widthScale, so everything keyed on it - grading, the painted surface, grass and
   *  tree clearance - narrows with the line. Infinity past the search radius. */
  distance: number;
  /** The road surface height there - the smoothed profile, not the ground under it. */
  height: number;
  /** 0 at either end of the road, 1 once clear of both. What lets a road's grading die away
   *  instead of leaving a step where the road stops. */
  taper: number;
  /** The nearest road's cross-section, or null for one level across - and how much of it there
   *  is: none at its ends, all of it ROAD_PROFILE_END_FADE along, so where two roads meet (a track
   *  and a road at a junction) neither's cross-section steps into the other's. */
  profile: RoadProfile | null;
  profileWeight: number;
  /** Whether the nearest road is on a bridge there. */
  bridged: boolean;
  /** The ground there, `ground` as it lay, graded to the roads: every stretch in reach that is not
   *  on a bridge says what height it wants and how strongly (fully on its level ground, fading out
   *  across its shoulder), and the nearer a stretch the more its height counts - so each road is flat
   *  on its own bed and the ground between two at different heights runs smoothly from one to the
   *  other. Past the end of an approach at a bridge its level ground stops at the bridge's start and
   *  the bank begins there (the abutment), so the ground under the deck's end runs down at the side
   *  slope instead of standing as a wall. */
  graded: number;
}

/** A road's cross-section fades in over this far from either of its ends. */
const ROAD_PROFILE_END_FADE = 25;
/** And toward another road: gone where the two are equally near (the cross-section changes over there,
 *  and would step), all of it once the other is this much further off. */
const ROAD_PROFILE_OTHER_FADE = 8;
/** Stretches of one road this far apart along it (a switchback's legs) count as two roads for that. */
const ROAD_PROFILE_SAME_REACH = 60;
/** An ungraded path is still brought to its own height this near a bridge's end, fading out over the
 *  second distance on from there - it has to meet the deck. */
const PATH_BRIDGE_APPROACH: [number, number] = [20, 45];

/** How much of the ground's grading a segment does at arc length `arc`: all, or for a path only
 *  what its bridges ask. */
function gradingAt(segment: { ungraded: boolean; bridges: [number, number][] }, arc: number): number {
  if (!segment.ungraded) return 1;
  let near = Infinity;
  for (const [s0, s1] of segment.bridges) near = Math.min(near, Math.max(0, s0 - arc, arc - s1));
  const t = Math.min(1, Math.max(0, (near - PATH_BRIDGE_APPROACH[0]) / (PATH_BRIDGE_APPROACH[1] - PATH_BRIDGE_APPROACH[0])));
  return 1 - t * t * (3 - 2 * t);
}

const MISS = { distance: Infinity, height: 0, taper: 0, profile: null, profileWeight: 0, bridged: false };

interface Segment {
  /** Which line it is of. */
  line: number;
  x0: number;
  z0: number;
  dx: number;
  dz: number;
  lengthSq: number;
  h0: number;
  h1: number;
  /** Arc length of this segment's two ends along its own road. */
  a0: number;
  a1: number;
  total: number;
  /** widthScale at the segment's two ends: true distance over it is in countryside-road units. */
  w0: number;
  w1: number;
  taperEnds: boolean;
  profile: RoadProfile | null;
  /** A path that leaves the ground at its own height (RoadClass.ungraded). */
  ungraded: boolean;
  /** Metres of level ground added either side (RoadClass.levelPadding). */
  levelPadding: number;
  /** Wholly on a bridge. */
  bridged: boolean;
  /** Its road's bridges, by arc length - its cross-section fades out toward their ends too. */
  bridges: [number, number][];
  /** Its start (end) is a bridge's end: past it the level ground stops and the bank begins. */
  abutsStart: boolean;
  abutsEnd: boolean;
}

/**
 * Buckets much smaller than riverField's.
 *
 * Same construction - a segment goes into every bucket its bounding box reaches once grown by the
 * search radius, so a query is one lookup and no ring search - but roads are two orders of
 * magnitude denser than rivers: 82792 points against a few hundred. At riverField's 1000-unit
 * bucket a single bucket in road country would hold a couple of thousand segments and every
 * terrain sample would test all of them. At 100 a bucket spans its own width plus the radius
 * either side, which is a couple of hundred units of road - a few dozen segments.
 */
const BUCKET_SIZE = 100;
const KEY_OFFSET = 1 << 15;
const KEY_STRIDE = 1 << 16;

function bucketKey(gx: number, gz: number): number {
  return (gx + KEY_OFFSET) * KEY_STRIDE + (gz + KEY_OFFSET);
}

export interface RoadField {
  query(x: number, z: number, ground: number): RoadQuery;
  /** Segments held, for reporting what the index costs. */
  segmentCount: number;
}

/**
 * Distance to the nearest road, and the height that road's surface has there.
 *
 * The same shape as riverField, and for the same reason: a distance to a real polyline is defined
 * and continuous everywhere, so terrain can be graded toward a road as a smooth function of it with
 * no gate to flip. The addition is that this carries the road's own surface height, because a road
 * is not a depth to subtract from the ground - it is a level the ground is brought to.
 */
export function createRoadField(links: RoadLine[], searchRadius: number, endTaper: number): RoadField {
  const buckets = new Map<number, Segment[]>();
  let segmentCount = 0;

  for (const [line, link] of links.entries()) {
    const points = link.points;
    const heights = link.heights;
    if (points.length < 2 || heights.length !== points.length) continue;

    const lengths: number[] = [];
    let total = 0;
    for (let i = 0; i < points.length - 1; i++) {
      const length = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].z - points[i].z);
      lengths.push(length);
      total += length;
    }
    if (total <= 0) continue;

    let travelled = 0;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const lengthSq = dx * dx + dz * dz;
      const segment: Segment = {
        line,
        x0: a.x,
        z0: a.z,
        dx,
        dz,
        lengthSq,
        h0: heights[i],
        h1: heights[i + 1],
        a0: travelled,
        a1: travelled + lengths[i],
        total,
        w0: (link.widthScale ?? 1) * (link.widths?.[i] ?? 1),
        w1: (link.widthScale ?? 1) * (link.widths?.[i + 1] ?? 1),
        taperEnds: link.taperEnds ?? true,
        profile: link.roadClass ? (ROAD_CLASSES.find((c) => c.id === link.roadClass)?.profile ?? null) : null,
        ungraded: ROAD_CLASSES.find((c) => c.id === link.roadClass)?.ungraded ?? false,
        levelPadding: ROAD_CLASSES.find((c) => c.id === link.roadClass)?.levelPadding ?? 0,
        bridged: (link.bridges ?? []).some(([s0, s1]) => travelled >= s0 - 1e-3 && travelled + lengths[i] <= s1 + 1e-3),
        bridges: link.bridges ?? [],
        abutsStart: false,
        abutsEnd: false,
      };
      if (!segment.bridged) {
        segment.abutsStart = segment.bridges.some(([, s1]) => Math.abs(segment.a0 - s1) < 1e-3);
        segment.abutsEnd = segment.bridges.some(([s0]) => Math.abs(segment.a1 - s0) < 1e-3);
      }
      travelled += lengths[i];
      if (lengthSq <= 0) continue;
      segmentCount++;

      const gxMin = Math.floor((Math.min(a.x, b.x) - searchRadius) / BUCKET_SIZE);
      const gxMax = Math.floor((Math.max(a.x, b.x) + searchRadius) / BUCKET_SIZE);
      const gzMin = Math.floor((Math.min(a.z, b.z) - searchRadius) / BUCKET_SIZE);
      const gzMax = Math.floor((Math.max(a.z, b.z) + searchRadius) / BUCKET_SIZE);
      for (let gx = gxMin; gx <= gxMax; gx++) {
        for (let gz = gzMin; gz <= gzMax; gz++) {
          const key = bucketKey(gx, gz);
          const bucket = buckets.get(key);
          if (bucket) bucket.push(segment);
          else buckets.set(key, [segment]);
        }
      }
    }
  }

  const searchRadiusSq = searchRadius * searchRadius;

  const taperAt = (segment: Segment, u: number): number => {
    const arc = segment.a0 + (segment.a1 - segment.a0) * u;
    const t = segment.taperEnds ? Math.min(1, Math.max(0, Math.min(arc, segment.total - arc) / endTaper)) : 1;
    return t * t * (3 - 2 * t);
  };

  // The last query's segments in reach: each one's distance, for the cross-section's fade.
  const near: Segment[] = [];
  const nearDistance: number[] = [];

  function query(x: number, z: number, ground: number): RoadQuery {
    const bucket = buckets.get(bucketKey(Math.floor(x / BUCKET_SIZE), Math.floor(z / BUCKET_SIZE)));
    if (!bucket) return { ...MISS, graded: ground };

    let bestDistSq = Infinity;
    let best: Segment | null = null;
    let bestU = 0;
    // The grading: the strongest any stretch asks for, and the heights asked weighted.
    let amount = 0;
    let heights = 0;
    let weights = 0;
    near.length = 0;
    nearDistance.length = 0;
    for (const segment of bucket) {
      const px = x - segment.x0;
      const pz = z - segment.z0;
      const along = (px * segment.dx + pz * segment.dz) / segment.lengthSq;
      const u = Math.min(1, Math.max(0, along));
      const ox = px - u * segment.dx;
      const oz = pz - u * segment.dz;
      // Nearest in scaled units, so a wide road beside a narrow street still owns the ground its
      // own width covers.
      const width = segment.w0 + (segment.w1 - segment.w0) * u;
      const distSq = (ox * ox + oz * oz) / (width * width);
      if (distSq > searchRadiusSq) continue;
      const distance = Math.sqrt(distSq);
      near.push(segment);
      nearDistance.push(distance);
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        best = segment;
        bestU = u;
      }
      if (segment.bridged) continue;
      // A path away from any bridge grades nothing.
      const grading = taperAt(segment, u) * gradingAt(segment, segment.a0 + (segment.a1 - segment.a0) * u);
      if (grading <= 0) continue;
      // The abutment: past an approach's end at a bridge, the distance is to the edge of its level
      // ground, measured on from the bridge's start - so the bank starts there, not a half-width on.
      let from = distance;
      // The edge of its level ground, in the same scaled units: its own half-width and any verge past it.
      const level = ROAD_HALF_WIDTH + segment.levelPadding / width;
      if ((along > 1 && segment.abutsEnd) || (along < 0 && segment.abutsStart)) {
        const length = Math.sqrt(segment.lengthSq);
        const beyond = ((along > 1 ? along - 1 : -along) * length) / width;
        const across = Math.abs(px * segment.dz - pz * segment.dx) / length / width;
        from = level + Math.hypot(Math.max(0, across - level), beyond);
      }
      const height = segment.h0 + (segment.h1 - segment.h0) * u;
      // The shoulder is as wide as it has to be to get from the road's level back to the ground's at
      // ROAD_SIDE_SLOPE, so its gradient is the constant and its width follows. A fixed width would be
      // a wall wherever the cut or fill happened to be deep.
      const shoulder = Math.min(ROAD_SHOULDER_MAX, Math.max(ROAD_SHOULDER_MIN, Math.abs(ground - height) / ROAD_SIDE_SLOPE));
      const blend = (1 - smoothstep(level, level + shoulder, from)) * grading;
      if (blend <= 0) continue;
      amount = Math.max(amount, blend);
      // Falling off steeply with distance, so on a road's own middle the others hardly count.
      const close = 1 / (1 + (from * from) / 4);
      const weight = blend * close * close * close;
      heights += height * weight;
      weights += weight;
    }
    const graded = weights > 0 ? ground + (heights / weights - ground) * amount : ground;
    if (!best) return { ...MISS, graded };

    const arc = best.a0 + (best.a1 - best.a0) * bestU;
    const fromEnds = Math.min(arc, best.total - arc);
    const t = best.taperEnds ? Math.min(1, Math.max(0, fromEnds / endTaper)) : 1;
    const distance = Math.sqrt(bestDistSq);
    let other = Infinity;
    for (let i = 0; i < near.length; i++) {
      const segment = near[i];
      if (segment.line === best.line && Math.abs((segment.a0 + segment.a1) / 2 - arc) < ROAD_PROFILE_SAME_REACH) continue;
      other = Math.min(other, nearDistance[i]);
    }
    return {
      distance,
      height: best.h0 + (best.h1 - best.h0) * bestU,
      taper: t * t * (3 - 2 * t),
      profile: best.profile,
      // (And toward a bridge's ends, where the deck takes over from the ground.)
      profileWeight:
        Math.min(1, Math.min(fromEnds, ...best.bridges.map(([s0, s1]) => Math.max(0, s0 - arc, arc - s1))) / ROAD_PROFILE_END_FADE) *
        Math.min(1, (other - distance) / ROAD_PROFILE_OTHER_FADE),
      bridged: best.bridged,
      graded,
    };
  }

  return { query, segmentCount };
}

/** Re-exported for callers that only need the point type. */
export type { CellPoint };
