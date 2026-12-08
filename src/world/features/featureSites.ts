import { CAVE_MOUTH, mouthFacing, mouthKeepOut, siteMound, MOUND_KEEP, type CaveMouthSite, type KeepOut } from "../dungeons/caveMouths";
import type { RaiseMound } from "../dungeons/mouthMound";
import { SEA_LEVEL } from "../cells/areaField";
import type { CellPoint } from "../cells/cellGrid";
import type { TerrainSampler } from "../terrain/terrainSampler";
import type { SettlementSite } from "../settlements/settlementSites";
import { CELL_SPACING } from "../cells/config";
import { deriveSeed, mulberry32 } from "../rng";
import type { FeatureKindDef } from "./featureTypes";
import { evaluateQuarry, quarryEntrance, quarryFootprint, type QuarryShape } from "./quarry";
import { evaluateCompound, planCompound, type CompoundSite, type SeaShore } from "./compound";
import type { TreeCover } from "../foliage/treeScatter";
import type { RoadStretch } from "../roads/roadGraph";
import { ROAD_HALF_WIDTH } from "../roads/roadConfig";
import type { RoadDistance } from "../roads/roadDistance";
import { CellTrace, NO_TRACE, type Trace } from "./placementWhy";

/** One feature as it stands in the world. */
export interface FeatureSite {
  id: number;
  /** Its kind's index in WorldContent.featureKinds - what the ground's samples carry. */
  kindIndex: number;
  kind: FeatureKindDef;
  x: number;
  z: number;
  areaId: number;
  /** Roads keep out of this circle (other than the feature's own track). 0 for a settlement, whose
   *  roads come in at its gates instead. */
  footprint: number;
  /** Where its track starts, the point a little way out it is routed from, and the level it starts
   *  at. Null for a feature with no track of its own (a settlement is on the road network itself). */
  entrance: { x: number; z: number; approachX: number; approachZ: number; height: number } | null;
  /** The type's own data: one of these is set. */
  quarry: QuarryShape | null;
  settlement: SettlementSite | null;
  /** A compound as sited - laid out once the roads are built (see compound.ts). */
  compound: CompoundSite | null;
  /** Its own name, for a kind that names its own (FeatureKindDef.names) - a settlement's is its
   *  site's. Given once every feature is placed. */
  name?: string;
  /** The land cell it was placed for (its index in the land cells), where known: not always the cell
   *  nearest it - a sea-facing kind walks to the coast, a mine into its slope, a cell or more away. A
   *  settlement's is its site's `cellId`. */
  cell?: number;
}

/** No feature rolled. */
export const NO_ROLL = -1;

/** Candidates are drawn over the cell's own ground (cellRegions): the land nearest its site, on a grid this
 *  fine, each point jittered within its square. Not a disc round the site: a cell on the coast runs out to
 *  the shore, a kilometre or more past where a disc reached (the owner's theory, 2026-12-07: vale 1234's
 *  only good hamlet spots were all outside it). */
const REGION_STEP = 50;
/** How far a kind that looks to the sea searches from a candidate for the water. */
const SEA_SEARCH = 400;
const SEA_WAYS = 12;
const SEA_STEP = 20;
const CANDIDATES_PER_CELL = 24;
/** Mounds and roadside kinds still look within this of the cell's site. */
const CANDIDATE_RADIUS = CELL_SPACING * 0.4;

/** A cell's ground: its land points (REGION_STEP apart), and those of them by the sea. */
interface CellRegion {
  points: { x: number; z: number }[];
  coast: { x: number; z: number }[];
}

/**
 * Each cell's ground: every land point of a REGION_STEP grid over the world, given to the nearest cell
 * site (what a cell is), and marked coast where a grid neighbour is sea.
 */
function cellRegions(cellSites: CellPoint[], sampleTerrain: TerrainSampler, worldExtent: number): CellRegion[] {
  const regions: CellRegion[] = cellSites.map(() => ({ points: [], coast: [] }));
  if (cellSites.length === 0) return regions;
  const n = Math.ceil((2 * worldExtent) / REGION_STEP) + 1;
  const land = new Uint8Array(n * n);
  const at = (i: number): number => -worldExtent + i * REGION_STEP;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (sampleTerrain(at(i), at(j)).isLand) land[j * n + i] = 1;
  // The nearest site through a bucket grid of the sites, a cell's size each, searched outward ring by ring.
  const bucket = CELL_SPACING;
  const buckets = new Map<string, number[]>();
  cellSites.forEach((site, index) => {
    const key = `${Math.floor(site.x / bucket)},${Math.floor(site.z / bucket)}`;
    (buckets.get(key) ?? buckets.set(key, []).get(key)!).push(index);
  });
  const nearest = (x: number, z: number): number => {
    const bx = Math.floor(x / bucket), bz = Math.floor(z / bucket);
    let best = -1, bestDistance = Infinity;
    for (let ring = 0; ring < 64; ring++) {
      // Past the ring a found site is sure to be the nearest: nothing further out can beat it.
      if (best >= 0 && (ring - 1) * bucket > Math.sqrt(bestDistance)) break;
      for (let dz = -ring; dz <= ring; dz++) for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
        for (const index of buckets.get(`${bx + dx},${bz + dz}`) ?? []) {
          const d = (cellSites[index].x - x) ** 2 + (cellSites[index].z - z) ** 2;
          if (d < bestDistance) { bestDistance = d; best = index; }
        }
      }
    }
    return best;
  };
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      if (!land[j * n + i]) continue;
      const x = at(i), z = at(j);
      const cell = nearest(x, z);
      if (cell < 0) continue;
      regions[cell].points.push({ x, z });
      const byTheSea = (i > 0 && !land[j * n + i - 1]) || (i < n - 1 && !land[j * n + i + 1]) || (j > 0 && !land[(j - 1) * n + i]) || (j < n - 1 && !land[(j + 1) * n + i]);
      if (byTheSea) regions[cell].coast.push({ x, z });
    }
  }
  return regions;
}

/** A point drawn over a cell's ground: one of its grid points, jittered within its square. */
function drawInRegion(points: { x: number; z: number }[], rng: () => number): { x: number; z: number } {
  const p = points[Math.floor(rng() * points.length)];
  return { x: p.x + (rng() - 0.5) * REGION_STEP, z: p.z + (rng() - 0.5) * REGION_STEP };
}
/** Kept this far clear of a settlement's edge, and of each other. */
const SETTLEMENT_CLEARANCE = 150;
const MIN_FEATURE_SPACING = 150;
/** A main road is kept this far off a feature's own circle, for its shoulders. */
const ROAD_MARGIN = 25;
/** The share of a kind's longest road that its track may be as the crow flies: it winds. */
const TRACK_STRAIGHT = 0.8;

/** A mine's adit: points tried for it over a cell's ground, how far before it the yard's middle lies past
 *  the yard's radius, and how far the yard's ground may stand off its floor. */
const ADIT_CANDIDATES = 600;
export const ADIT_GAP = 14;
const ADIT_STEP = 9;
/** How steep a slope a mine's yard is levelled into (rise over run across it). */
const ADIT_SLOPE: [number, number] = [0.2, 0.6];
/** The face its levelling cuts at the adit's foot: the ground there at least this far over the floor. */
const ADIT_CUT = 4;

/**
 * A mine's adit for a yard at (x, z) of `yardRadius` levelled into the slope there, or null: the yard at
 * the ground's height at its middle, and its adit ADIT_GAP past its uphill edge at that floor, driven into
 * the face the levelling cuts. The hill there must stand as a cave mouth's does over its slip and beyond
 * (CAVE_MOUTH: its back wall's rise, rock over and beside the way in) - from the yard's floor, so the cut
 * makes up for a slope gentler than a cliff.
 */
function aditInto(sampleTerrain: TerrainSampler, x: number, z: number, yardRadius: number, t: Trace): (CaveMouthSite & { score: number }) | null {
  const c = CAVE_MOUTH;
  const h = (px: number, pz: number): number => sampleTerrain(px, pz).height;
  const gx = h(x + 8, z) - h(x - 8, z), gz = h(x, z + 8) - h(x, z - 8);
  const g = Math.hypot(gx, gz);
  if (!t.test("slope", g / 16, ADIT_SLOPE[0], ADIT_SLOPE[1])) return null;
  const ux = gx / g, uz = gz / g;
  const sx = -uz, sz = ux;
  const floor = h(x, z);
  if (!t.test("floorHeight", floor, SEA_LEVEL + c.aboveSea, Infinity)) return null;
  const away = yardRadius + ADIT_GAP;
  const fx = x + ux * away, fz = z + uz * away;
  if (!t.test("cut", h(fx, fz) - floor, ADIT_CUT, Infinity)) return null;
  const bx = fx + ux * c.length, bz = fz + uz * c.length;
  const back = h(bx, bz);
  const rise = back - floor;
  if (!t.test("backRise", rise, c.rise[0], c.rise[1])) return null;
  const hw = c.width / 2;
  const corner = Math.min(h(bx - sx * hw, bz - sz * hw), h(bx + sx * hw, bz + sz * hw)) - floor;
  if (!t.test("backCorners", corner, c.rise[0] * 0.7, Infinity)) return null;
  if (!t.test("risingBehind", h(fx + ux * (c.length + c.behind), fz + uz * (c.length + c.behind)) - back, c.behindRise, Infinity)) return null;
  let deep = Infinity;
  for (const d of c.deepAt) deep = Math.min(deep, h(fx + ux * (c.length + d), fz + uz * (c.length + d)) - floor);
  if (!t.test("rockOver", deep, c.deepRise, Infinity)) return null;
  const far = c.length + c.deepAt[c.deepAt.length - 1];
  let side = Infinity;
  for (const k of [-1, 1]) side = Math.min(side, h(fx + ux * far + sx * k * c.deepSide, fz + uz * far + sz * k * c.deepSide) - floor);
  if (!t.test("rockBeside", side, c.deepRise, Infinity)) return null;
  let wet = 0;
  for (const [px, pz] of [[fx, fz], [bx, bz], [fx - sx * hw, fz - sz * hw], [fx + sx * hw, fz + sz * hw]]) {
    const q = sampleTerrain(px, pz);
    if (!q.isLand || q.lakeFactor > 0.01 || q.riverGap < c.waterClear) wet = 1;
  }
  if (!t.test("dry", wet, -Infinity, 0)) return null;
  // Best on a middling slope: enough cut for a face, not so much fill before it.
  const score = -Math.abs(g / 16 - 0.35);
  return { id: 0, x: fx, y: floor, z: fz, facing: (Math.atan2(-ux, -uz) * 180) / Math.PI, ux, uz, score };
}

const FEATURE_ROLL_SALT = 901;
const FEATURE_PLACE_SALT = 902;
const ZONE_SALT = 903_000;
const MOUND_SALT = 904_000;
const ROADSIDE_SALT = 905_000;

function roll(range: [number, number], rng: () => number): number {
  return range[0] + (range[1] - range[0]) * rng();
}

/**
 * What each land cell would like to hold: one kind (its index in `kinds`) drawn from its biome's
 * `features` list, or NO_ROLL. Each cell has its own random stream, so what one cell rolls never
 * shifts another's.
 */
export function rollCellFeatures(seed: number, cellSites: CellPoint[], sampleTerrain: TerrainSampler, kinds: FeatureKindDef[]): number[] {
  const kindIndex = new Map(kinds.map((kind, i) => [kind.id, i]));
  return cellSites.map((site, cell) => {
    const chances = sampleTerrain(site.x, site.z).primaryBiome.features;
    const total = chances.reduce((sum, chance) => sum + chance.odds, 0);
    if (total <= 0) return NO_ROLL;
    let pick = mulberry32(deriveSeed(seed, FEATURE_ROLL_SALT + cell))() * total;
    const chosen = chances.find((chance) => (pick -= chance.odds) < 0) ?? chances[chances.length - 1];
    const index = kindIndex.get(chosen.featureId) ?? NO_ROLL;
    // A roadside kind is not a roll: it takes empty cells once the roads are laid (placeRoadsideFeatures).
    // Drawn here it leaves the cell empty, so every other cell's roll stands as it did.
    return index !== NO_ROLL && kinds[index].compound?.arrangement === "roadside" ? NO_ROLL : index;
  });
}

export interface FeatureInput {
  seed: number;
  cellSites: CellPoint[];
  sampleTerrain: TerrainSampler;
  kinds: FeatureKindDef[];
  /** rollCellFeatures's answer. */
  rolls: number[];
  /** Already placed (settlements/settlementSites.ts), in the cells that rolled one. */
  settlements: SettlementSite[];
  /** The same as features (settlementFeatures): the list starts with them. */
  settled: FeatureSite[];
  /** How far the main roads are, laid before the features (roads/roadDistance.ts). */
  roadDistance: RoadDistance;
  /** How thick the woods are - what a compound that wants to stand in them reads. */
  treeCover: TreeCover;
  /** Each cell's record of what it rolled and why it did or did not place (placementWhy.ts), by cell
   *  - filled in by every stage that places something. Optional: placement is the same without. */
  traces?: CellTrace[];
  /** The caves' mouths' ground, placed before the features (dungeons/caveMouths.ts). */
  keepOuts: KeepOut[];
  worldExtent: number;
  /** Raises a mound into the terrain (dungeons/mouthMound.ts): a mine with no slope to go into. */
  raise: RaiseMound;
}

/** The sited settlements as features. */
export function settlementFeatures(settlements: SettlementSite[], kinds: FeatureKindDef[]): FeatureSite[] {
  return settlements.map((settlement) => ({
    id: 0,
    kindIndex: kinds.findIndex((kind) => kind.id === settlement.kindId),
    kind: kinds.find((kind) => kind.id === settlement.kindId)!,
    x: settlement.x,
    z: settlement.z,
    areaId: settlement.areaId,
    footprint: 0,
    entrance: null,
    quarry: null,
    settlement,
    compound: null,
  }));
}

/**
 * Every cell's feature, placed.
 *
 * Settlements come first, as their sites were placed by their own rules in the cells that rolled
 * one. Every other cell looks for ground that suits its roll - a quarry wants a hillside - among a
 * scatter of points over the cell, and takes the best. A cell where nothing suits is simply empty:
 * the roll is what the cell would like, the ground is what it gets.
 */
export function placeFeatures({ seed, cellSites, sampleTerrain, kinds, rolls, settlements, settled, roadDistance, treeCover, traces, keepOuts, worldExtent, raise }: FeatureInput): { features: FeatureSite[]; replace: (old: FeatureSite, clear: (site: FeatureSite) => boolean) => FeatureSite | null } {
  // Ground taken by the caves, and by the mounds raised here.
  const taken = [...keepOuts];
  /** A mine's mound's own ground, off the yard before it, whose road must reach it. */
  const MINE_HILL = { along: 110, radius: 105 };
  const features: FeatureSite[] = [...settled];
  const regions = cellRegions(cellSites, sampleTerrain, worldExtent);
  /** Whether a feature of `radius` here keeps off the main roads, and is near enough one for a track. */
  const byRoads = (x: number, z: number, radius: number, kind: FeatureKindDef, trace: Trace): boolean =>
    trace.test("roadDistance", roadDistance(x, z), radius + ROAD_MARGIN, kind.road ? kind.road.maxLength * TRACK_STRAIGHT : Infinity);

  // What the nearest settlement's edge and the nearest other feature are away, for the record.
  const clearOfOthers = (x: number, z: number, trace: Trace): boolean => {
    let settlementGap = Infinity;
    for (const s of settlements) settlementGap = Math.min(settlementGap, Math.hypot(s.x - x, s.z - z) - s.radius);
    if (!trace.test("settlementGap", settlementGap, SETTLEMENT_CLEARANCE, Infinity)) return false;
    const caveGap = Math.min(Infinity, ...taken.map((k) => Math.hypot(k.x - x, k.z - z) - k.radius));
    if (!trace.test("caveGap", caveGap, SETTLEMENT_CLEARANCE, Infinity)) return false;
    let featureGap = Infinity;
    for (const f of features) if (f.settlement === null) featureGap = Math.min(featureGap, Math.hypot(f.x - x, f.z - z));
    return trace.test("featureGap", featureGap, MIN_FEATURE_SPACING, Infinity);
  };

  const mineSite = (index: number, kind: FeatureKindDef, plan: ReturnType<typeof planCompound>, x: number, z: number, areaId: number, mouth: CaveMouthSite): FeatureSite => ({
    id: 0,
    kindIndex: index,
    kind,
    x,
    z,
    areaId,
    footprint: plan.radius,
    entrance: null,
    quarry: null,
    settlement: null,
    compound: { ...plan, x, z, height: mouth.y, roadAngles: [], adit: { ...mouth, style: kind.compound!.adit! } },
  });

  /** A mine that found no slope to go into: a mound raised for it, its yard on the level before it. */
  const moundMine = (index: number, cell: number): FeatureSite | null => {
    const kind = kinds[index];
    const rng = mulberry32(deriveSeed(seed, MOUND_SALT + cell));
    const plan = planCompound(kind, seed, rng);
    const away = plan.yardRadius + ADIT_GAP;
    // The mound's own circle and the yard's before it, clear of everything: a mound reshapes the land it
    // stands on, so nothing placed already may be under it.
    const clear = (kx: number, kz: number): boolean => {
      const keep = MOUND_KEEP + away + plan.radius + 100;
      return settlements.every((s) => Math.hypot(s.x - kx, s.z - kz) - s.radius >= keep)
        && taken.every((k) => Math.hypot(k.x - kx, k.z - kz) - k.radius >= keep)
        && features.every((f) => f.settlement !== null || Math.hypot(f.x - kx, f.z - kz) >= keep)
        // No main road under the hill, and one near enough for its track.
        && roadDistance(kx, kz) >= MOUND_KEEP && roadDistance(kx, kz) <= (kind.road ? kind.road.maxLength * TRACK_STRAIGHT : Infinity);
    };
    const mound = siteMound(rng, cellSites[cell], CANDIDATE_RADIUS, away + plan.radius, sampleTerrain, clear, worldExtent, raise);
    if (!mound) return null;
    taken.push(mouthKeepOut(mound, true));
    // (Into the caves' list too: the roads, laid after this, must not grade through the hill.)
    keepOuts.push({ x: mound.x + mound.ux * MINE_HILL.along, z: mound.z + mound.uz * MINE_HILL.along, radius: MINE_HILL.radius });
    const x = mound.x - mound.ux * away, z = mound.z - mound.uz * away;
    const mouth: CaveMouthSite = { id: 0, x: mound.x, y: mound.y, z: mound.z, facing: mouthFacing(mound.ux, mound.uz), ux: mound.ux, uz: mound.uz };
    return mineSite(index, kind, plan, x, z, sampleTerrain(x, z).primaryAreaId, mouth);
  };

  /** One kind tried in a cell: the best of its candidates, or null where nothing suits. */
  const tryKind = (index: number, cell: number, rng: () => number, trace: Trace, begin: () => void): { site: FeatureSite; fit: number } | null => {
    const kind = kinds[index];
    if (kind.type === "compound" && kind.compound?.adit) {
      // A mine, sited the other way round (the owner's sketch, 2026-11-27): a yard levelled into a slope
      // - cut at its back, filled at its front - and the adit driven into the face the cut leaves.
      const plan = planCompound(kind, seed, rng);
      const found: { mouth: CaveMouthSite & { score: number }; x: number; z: number; areaId: number }[] = [];
      const ground = regions[cell].points;
      for (let attempt = 0; attempt < ADIT_CANDIDATES && ground.length > 0; attempt++) {
        const { x, z } = drawInRegion(ground, rng);
        begin();
        if (!clearOfOthers(x, z, trace) || !byRoads(x, z, plan.radius, kind, trace)) continue;
        const mouth = aditInto(sampleTerrain, x, z, plan.yardRadius, trace);
        if (!mouth) continue;
        const scored = evaluateCompound(x, z, kind.compound, plan.radius, sampleTerrain, treeCover, trace);
        if (scored && Math.abs(scored.height - mouth.y) <= ADIT_STEP) found.push({ mouth, x, z, areaId: scored.areaId });
      }
      const best = found.sort((a, b) => b.mouth.score - a.mouth.score)[0];
      if (!best) return null;
      const { score: _score, ...mouth } = best.mouth;
      return { site: mineSite(index, kind, plan, best.x, best.z, best.areaId, mouth), fit: 1 + best.mouth.score };
    }
    if (kind.type === "compound" && kind.compound && kind.compound.arrangement !== "roadside") {
      // Everything that decides its size first, so where it lands does not change how big it is.
      const plan = planCompound(kind, seed, rng);
      let best: { x: number; z: number; height: number; areaId: number; score: number; sea: SeaShore | null } | null = null;
      // A kind that looks to the sea is tried along the cell's coast only: from a point by the sea, to the
      // nearest water, and back from its edge to where its yard would lie.
      const nearSea = kind.compound.site.nearSea;
      const ground = nearSea ? regions[cell].coast : regions[cell].points;
      for (let attempt = 0; attempt < CANDIDATES_PER_CELL && ground.length > 0; attempt++) {
        let { x, z } = drawInRegion(ground, rng);
        if (nearSea) {
          const gap = plan.yardReach + nearSea[0] + rng() * (nearSea[1] - nearSea[0]);
          // The nearest water over a ring of ways out, from a drawn start: the coast is where this point is
          // nearest it, not wherever one random way happens to run.
          const start = rng() * Math.PI * 2;
          let way = 0;
          let reach = -1;
          for (let k = 0; k < SEA_WAYS; k++) {
            const a = start + (k / SEA_WAYS) * Math.PI * 2;
            for (let d = SEA_STEP; d <= SEA_SEARCH && (reach < 0 || d < reach); d += SEA_STEP) {
              if (!sampleTerrain(x + Math.cos(a) * d, z + Math.sin(a) * d).isLand) {
                if (reach < 0 || d < reach) { reach = d; way = a; }
                break;
              }
            }
          }
          if (reach < 0) continue;
          // (The edge to a metre: the march above is SEA_STEP at a time.)
          let lo = reach - SEA_STEP;
          let hi = reach;
          for (let i = 0; i < 5; i++) {
            const mid = (lo + hi) / 2;
            if (sampleTerrain(x + Math.cos(way) * mid, z + Math.sin(way) * mid).isLand) lo = mid;
            else hi = mid;
          }
          reach = lo;
          const back = reach - gap;
          x += Math.cos(way) * back;
          z += Math.sin(way) * back;
        }
        begin();
        if (!clearOfOthers(x, z, trace) || !byRoads(x, z, plan.radius, kind, trace)) continue;
        const scored = evaluateCompound(x, z, kind.compound, plan.radius, sampleTerrain, treeCover, trace, plan.yardReach, plan.across);
        if (scored && (!best || scored.score > best.score)) best = { x, z, ...scored };
      }
      if (!best) return null;
      // A sea-facing yard is long: its long side (x) lies along the shore, across the way to the water.
      if (best.sea && plan.yardPolygon) {
        const turn = best.sea.angle + Math.PI / 2;
        const cos = Math.cos(turn), sin = Math.sin(turn);
        plan.yardPolygon = plan.yardPolygon.map((p) => ({ x: p.x * cos - p.z * sin, z: p.x * sin + p.z * cos }));
      }
      return {
        fit: best.score,
        site: {
          id: 0,
          kindIndex: index,
          kind,
          x: best.x,
          z: best.z,
          areaId: best.areaId,
          footprint: plan.radius,
          entrance: null,
          quarry: null,
          settlement: null,
          compound: { ...plan, x: best.x, z: best.z, height: kind.compound.site.level === null ? best.height : SEA_LEVEL + kind.compound.site.level, fixedLevel: kind.compound.site.level === null ? null : SEA_LEVEL + kind.compound.site.level, roadAngles: [], sea: best.sea },
        },
      };
    }

    const spec = kind.quarry;
    if (kind.type !== "quarry" || !spec) return null;
    // One size per cell, rolled before the search, so where it lands does not change how big it is.
    const size = {
      halfLength: roll(spec.floorLength, rng) / 2,
      halfWidth: roll(spec.floorWidth, rng) / 2,
      benchHeight: roll(spec.benchHeight, rng),
      benchWidth: roll(spec.benchWidth, rng),
    };
    let best: ReturnType<typeof evaluateQuarry> = null;
    for (let attempt = 0; attempt < CANDIDATES_PER_CELL && regions[cell].points.length > 0; attempt++) {
      const { x, z } = drawInRegion(regions[cell].points, rng);
      begin();
      if (!clearOfOthers(x, z, trace)) continue;
      const scored = evaluateQuarry(x, z, spec, size, sampleTerrain, trace);
      if (scored && byRoads(scored.shape.x, scored.shape.z, quarryFootprint(scored.shape), kind, trace) && (!best || scored.score > best.score)) best = scored;
    }
    if (!best) return null;
    const shape = best.shape;
    return { fit: best.score, site: {
      id: 0,
      kindIndex: index,
      kind,
      x: shape.x,
      z: shape.z,
      areaId: best.areaId,
      footprint: quarryFootprint(shape),
      entrance: kind.road ? { ...quarryEntrance(shape), height: shape.level } : null,
      quarry: shape,
      settlement: null,
      compound: null,
    } };
  };

  // Placement by zone (PLACEMENT.md): each zone works out how many of each kind its cells' odds add up to,
  // looks at what ground each open cell offers each kind, then places the pickiest kinds first, each turn
  // drawing among the spots that suit, weighted by fit squared. Settlements' and caves' cells are full.
  const kindIndex = new Map(kinds.map((kind, i) => [kind.id, i]));
  const placeable = (index: number): boolean => kinds[index].type === "quarry" || (kinds[index].type === "compound" && kinds[index].compound?.arrangement !== "roadside");
  const zoneOf = cellSites.map((site) => sampleTerrain(site.x, site.z).primaryAreaId);
  /** Each open cell's odds per placeable kind, as a share of its biome's placeable total: the mix of kinds, not
   *  how many (that is the biome's `featureFill`). Settlement and cave cells are full; roadside kinds come
   *  after the roads. */
  const shares = cellSites.map((site, cell) => {
    const out = new Map<number, number>();
    const full = settlements.some((s) => s.cellId === cell) || (rolls[cell] !== NO_ROLL && kinds[rolls[cell]].type === "cave");
    if (full) return out;
    const chances = sampleTerrain(site.x, site.z).primaryBiome.features;
    const total = chances.filter((chance) => kindIndex.has(chance.featureId) && placeable(kindIndex.get(chance.featureId)!)).reduce((sum, chance) => sum + chance.odds, 0);
    if (total <= 0) return out;
    for (const chance of chances) {
      const index = kindIndex.get(chance.featureId);
      if (index !== undefined && placeable(index) && chance.odds > 0) out.set(index, (out.get(index) ?? 0) + chance.odds / total);
    }
    return out;
  });
  const fillOf = cellSites.map((site) => sampleTerrain(site.x, site.z).primaryBiome.featureFill);
  type Spot = { cell: number; site: FeatureSite; fit: number };
  interface ZoneState {
    open: Set<number>;
    weight: Map<number, number>;
    out: Set<number>;
    rng: () => number;
    spotsOf: (index: number) => Spot[];
  }
  const zoneStates = new Map<number, ZoneState>();
  /** Where a placed feature came from, for its replacement, and how many replacements stand behind it. */
  const origin = new WeakMap<FeatureSite, { zone: number; index: number; tries: number }>();
  /** Features the roads turned down: no longer in the way of anything. */
  const rejected = new Set<FeatureSite>();
  const farFromPlaced = (site: FeatureSite): boolean => features.every((f) => f.settlement !== null || rejected.has(f) || Math.hypot(f.x - site.x, f.z - site.z) >= MIN_FEATURE_SPACING);
  /** One of a kind's spots in a zone, drawn by fit squared among those still open and clear (a near one of its
   *  kind weighs a third), or null. A replacement's spot must also be `clear` of the roads laid before it. */
  const drawSpot = (index: number, zs: ZoneState, clear: (site: FeatureSite) => boolean = () => true): Spot | null => {
    const choices = zs.spotsOf(index).filter((spot) => zs.open.has(spot.cell) && farFromPlaced(spot.site) && clear(spot.site));
    if (choices.length === 0) return null;
    const weights = choices.map((spot) => {
      const near = features.some((f) => f.kindIndex === index && !rejected.has(f) && Math.hypot(f.x - spot.site.x, f.z - spot.site.z) < MIN_FEATURE_SPACING * 3);
      return spot.fit * spot.fit * (near ? 0.33 : 1);
    });
    let drawn = zs.rng() * weights.reduce((sum, w) => sum + w, 0);
    return choices[Math.max(0, weights.findIndex((w) => (drawn -= w) < 0))];
  };
  const settle = (zone: number, zs: ZoneState, cell: number, site: FeatureSite, note: string, tries: number): void => {
    zs.open.delete(cell);
    features.push(site);
    origin.set(site, { zone, index: site.kindIndex, tries });
    site.cell = cell;
    if (traces) { traces[cell].placed = true; traces[cell].note = note; }
  };
  for (const zone of [...new Set(zoneOf)].sort((p, q) => p - q)) {
    const rng = mulberry32(deriveSeed(seed, ZONE_SALT + zone));
    const cells = zoneOf.flatMap((z, cell) => (z === zone ? [cell] : []));
    const open = new Set(cells.filter((cell) => shares[cell].size > 0));
    // How many in all: its open cells times its biome's fill, drawn once for the zone (the odd part by
    // chance). Which kinds is not decided yet: they are drawn turn by turn, in proportion to their odds,
    // until the zone has this many (or nothing more suits).
    const weight = new Map<number, number>();
    for (const cell of cells) for (const [index, share] of shares[cell]) weight.set(index, (weight.get(index) ?? 0) + share);
    const fillRoll = rng();
    const wanted = [...open].reduce((sum, cell) => sum + fillOf[cell][0] + (fillOf[cell][1] - fillOf[cell][0]) * fillRoll, 0);
    let target = Math.floor(wanted + rng());
    if (target <= 0) continue;
    // What each kind finds in each open cell where it is listed, looked at when it is first drawn.
    const spots = new Map<number, { cell: number; site: FeatureSite; fit: number }[]>();
    const spotsOf = (index: number) => {
      let found = spots.get(index);
      if (!found) {
        found = [];
        for (const cell of cells) {
          if (!open.has(cell) || !shares[cell].has(index)) continue;
          const placed = tryKind(index, cell, mulberry32(deriveSeed(seed, FEATURE_PLACE_SALT + cell + index * 1009)), NO_TRACE, () => undefined);
          if (placed) found.push({ cell, site: placed.site, fit: Math.max(0.05, Math.min(1, placed.fit)) });
        }
        spots.set(index, found);
      }
      return found;
    };
    const out = new Set<number>();
    const zs: ZoneState = { open, weight, out, rng, spotsOf };
    zoneStates.set(zone, zs);
    const place = (cell: number, site: FeatureSite, note: string): void => settle(zone, zs, cell, site, note, 0);
    // Kinds are drawn in proportion to their odds, none far ahead of the rest.
    const count = new Map<number, number>();
    while (target > 0) {
      const kindsLeft = [...weight.keys()].filter((index) => !out.has(index));
      if (kindsLeft.length === 0) break;
      // The kind furthest behind its share goes next: placed so far (plus a chance part) over its weight, so a
      // kind of small odds waits, and one is not added again while the others still have far fewer.
      const behind = kindsLeft.map((i) => ({ i, lag: ((count.get(i) ?? 0) + rng()) / weight.get(i)! }));
      const index = behind.reduce((best, k) => (k.lag < best.lag ? k : best)).i;
      const spot = drawSpot(index, zs);
      if (!spot) {
        // A mine with no slope to go into: a mound raised for it, in a cell still open.
        if (kinds[index].compound?.adit) {
          const tryCells = cells.filter((cell) => open.has(cell) && shares[cell].has(index)).sort(() => rng() - 0.5);
          const cell = tryCells.find((c) => { const mound = moundMine(index, c); if (mound) place(c, mound, "no slope suited: a mound raised"); return mound !== null; });
          if (cell !== undefined) { count.set(index, (count.get(index) ?? 0) + 1); target--; continue; }
        }
        out.add(index);
        continue;
      }
      place(spot.cell, spot.site, `${kinds[index].id} chosen by its zone (fit ${spot.fit.toFixed(2)})`);
      count.set(index, (count.get(index) ?? 0) + 1);
      target--;
    }
  }
  features.forEach((feature, id) => (feature.id = id));
  /**
   * Another feature for one the roads turned down (no track, or one that winds too far): its own kind's next
   * spot in its zone clear of the roads laid so far, or failing that another kind's - at most MAX_REPLACEMENTS times over, then null. The
   * turned-down feature stays in the list (rejected) for the caller to drop; the new one is added to it.
   */
  const replace = (old: FeatureSite, clear: (site: FeatureSite) => boolean): FeatureSite | null => {
    const from = origin.get(old);
    const zs = from && zoneStates.get(from.zone);
    if (!from || !zs || from.tries >= MAX_REPLACEMENTS) return null;
    rejected.add(old);
    const order = [from.index, ...[...zs.weight.keys()].filter((i) => i !== from.index && !zs.out.has(i)).sort(() => zs.rng() - 0.5)];
    for (const index of order) {
      const spot = drawSpot(index, zs, clear);
      if (!spot) continue;
      spot.site.id = features.length;
      settle(from.zone, zs, spot.cell, spot.site, `${kinds[index].id} chosen to replace ${old.kind.id}, which no good road reached`, from.tries + 1);
      return spot.site;
    }
    return null;
  };
  return { features, replace };
}

/** How many times a feature the roads turned down is replaced before its cell is left empty. */
const MAX_REPLACEMENTS = 3;

/** Along a road, a roadside compound is tried every this many metres. */
const ROADSIDE_STEP = 8;
/** The road across a roadside compound's circle may bend this far (radians) from one side to the
 *  other: it runs through the yard nearly straight. */
const ROADSIDE_MAX_BEND = 0.35;

/**
 * The roadside compounds (a coaching inn), placed once the roads are laid, in cells still empty: each
 * kind takes its `site.share` of the land cells, among those whose biome lists it and that have a road
 * that suits - not a track, nearly straight across the compound's circle, with no other road and no
 * junction within it, its ground as the kind asks, and as far from the settlements as the road allows -
 * past its `fromSettlements` from each at the least. Returned to be added to the features already
 * placed, which they keep clear of.
 */
export function placeRoadsideFeatures({ seed, cellSites, sampleTerrain, kinds, settlements, treeCover, features, stretches, traces, keepOuts }: Omit<FeatureInput, "rolls" | "worldExtent" | "raise" | "settled" | "roadDistance"> & { features: FeatureSite[]; stretches: RoadStretch[] }): FeatureSite[] {
  const placed: FeatureSite[] = [];
  const roads = stretches.filter((stretch) => stretch.roadClass !== "track" && stretch.roadClass !== "abandoned");
  // Each road's length along it, point by point, to walk it by distance.
  const along = roads.map((stretch) => {
    const lengths = [0];
    for (let i = 1; i < stretch.points.length; i++) lengths.push(lengths[i - 1] + Math.hypot(stretch.points[i].x - stretch.points[i - 1].x, stretch.points[i].z - stretch.points[i - 1].z));
    return lengths;
  });
  // Each road's box, to find the few near a cell without walking them all.
  const boxes = roads.map((stretch) => {
    const xs = stretch.points.map((p) => p.x);
    const zs = stretch.points.map((p) => p.z);
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
  });
  const pointAt = (r: number, s: number): CellPoint => {
    const { points } = roads[r];
    const lengths = along[r];
    let i = 1;
    while (i < lengths.length - 1 && lengths[i] < s) i++;
    const t = (s - lengths[i - 1]) / Math.max(1e-6, lengths[i] - lengths[i - 1]);
    return { x: points[i - 1].x + (points[i].x - points[i - 1].x) * t, z: points[i - 1].z + (points[i].z - points[i - 1].z) * t };
  };
  const distanceTo = (points: CellPoint[], x: number, z: number): number => {
    let best = Infinity;
    for (let i = 0; i + 1 < points.length; i++) {
      const a = points[i];
      const b = points[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const u = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(x - a.x - u * dx, z - a.z - u * dz));
    }
    return best;
  };

  // The cells holding something: a feature in them, or a cave's mouth.
  const cellAt = (x: number, z: number): number => cellSites.reduce((best, site, i) => (Math.hypot(site.x - x, site.z - z) < Math.hypot(cellSites[best].x - x, cellSites[best].z - z) ? i : best), 0);
  const full = new Set([...features, ...keepOuts].map((f) => cellAt(f.x, f.z)));

  kinds.forEach((kind, index) => {
    const spec = kind.compound;
    if (!spec || spec.arrangement !== "roadside") return;
    const rng = mulberry32(deriveSeed(seed, ROADSIDE_SALT + index));
    // Its share of the land, the odd part of one by chance; tried over the empty cells in a drawn order.
    let wanted = Math.floor(spec.site.share * cellSites.length + rng());
    const open = cellSites
      .map((site, cell) => ({ cell, order: rng(), site }))
      .filter(({ cell, site }) => !full.has(cell) && sampleTerrain(site.x, site.z).primaryBiome.features.some((chance) => chance.featureId === kind.id && chance.odds > 0))
      .sort((p, q) => p.order - q.order);
    for (const { cell, site } of open) {
      if (wanted <= 0) break;
      const plan = planCompound(kind, seed, mulberry32(deriveSeed(seed, FEATURE_PLACE_SALT + cell)));
      const away = spec.site.fromSettlements ?? 0;
      let best: { x: number; z: number; height: number; areaId: number; score: number; roadAngles: number[] } | null = null;
      const reach = CANDIDATE_RADIUS + plan.radius + ROAD_HALF_WIDTH;
      const near = boxes.flatMap((box, r) => (box.minX - reach < site.x && box.maxX + reach > site.x && box.minZ - reach < site.z && box.maxZ + reach > site.z ? [r] : []));
      near.forEach((r) => {
        const length = along[r][along[r].length - 1];
        // Its ends are junctions or gates: kept out of the circle.
        for (let s = plan.radius; s <= length - plan.radius; s += ROADSIDE_STEP) {
          const p = pointAt(r, s);
          if (Math.hypot(p.x - site.x, p.z - site.z) > CANDIDATE_RADIUS) continue;
          const gap = Math.min(Infinity, ...settlements.map((other) => Math.hypot(other.x - p.x, other.z - p.z) - other.radius));
          if (!NO_TRACE.test("settlementGap", gap, away, Infinity)) continue;
          // How far clear of the nearest feature, past what it needs (negative: inside it).
          const featureSlack = Math.min(Infinity, ...[...features, ...placed].filter((f) => f.settlement === null).map((f) => Math.hypot(f.x - p.x, f.z - p.z) - Math.max(MIN_FEATURE_SPACING, f.footprint + plan.radius)));
          if (!NO_TRACE.test("featureGap", featureSlack, 0, Infinity)) continue;
          // Nearly straight across it, both ways out from its middle.
          const back = pointAt(r, s - plan.radius);
          const ahead = pointAt(r, s + plan.radius);
          const a1 = Math.atan2(p.z - back.z, p.x - back.x);
          const a2 = Math.atan2(ahead.z - p.z, ahead.x - p.x);
          let bend = Math.abs(a2 - a1) % (Math.PI * 2);
          if (bend > Math.PI) bend = Math.PI * 2 - bend;
          if (!NO_TRACE.test("roadBend", bend, -Infinity, ROADSIDE_MAX_BEND)) continue;
          const otherRoad = Math.min(Infinity, ...near.filter((o) => o !== r).map((o) => distanceTo(roads[o].points, p.x, p.z) - (plan.radius + ROAD_HALF_WIDTH)));
          if (!NO_TRACE.test("otherRoad", otherRoad, 0, Infinity)) continue;
          const scored = evaluateCompound(p.x, p.z, spec, plan.radius, sampleTerrain, treeCover, NO_TRACE);
          if (!scored) continue;
          // The further from the towns either way the better - an inn half way between them.
          const score = 0.5 * scored.score + 0.5 * Math.min(1, gap / Math.max(1, away * 2));
          if (!best || score > best.score) {
            best = { x: p.x, z: p.z, height: scored.height, areaId: scored.areaId, score, roadAngles: [Math.atan2(back.z - p.z, back.x - p.x), Math.atan2(ahead.z - p.z, ahead.x - p.x)] };
          }
        }
      });
      if (!best) continue;
      wanted--;
      full.add(cell);
      if (traces) traces[cell].note = `${traces[cell].note ? `${traces[cell].note}; ` : ""}${kind.id} placed by its road`;
      const { x, z, height, areaId, roadAngles } = best;
      placed.push({
        id: 0,
        kindIndex: index,
        kind,
        x,
        z,
        areaId,
        footprint: plan.radius,
        entrance: null,
        quarry: null,
        settlement: null,
        compound: { ...plan, x, z, height, roadAngles },
        cell,
      });
    }
  });
  return placed;
}
