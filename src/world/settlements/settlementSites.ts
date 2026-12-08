import type { CellPoint } from "../cells/cellGrid";
import type { TerrainSampler } from "../terrain/terrainSampler";
import type { BiomeDefinition } from "../biomes/biomeTypes";
import { deriveSeed, mulberry32 } from "../rng";
import { smoothstep } from "../mathUtils";
import { CELL_SPACING } from "../cells/config";
import { NO_TRACE, type CellTrace, type Trace } from "../features/placementWhy";
import { TOWN_MIN_SCORE, VILLAGE_MIN_SCORE, type SettlementStyle, type SettlementTier } from "./settlementConfig";

/**
 * Where a settlement would stand. Nothing renders one yet - this is the set of named places a road
 * network has to connect, and having nothing to connect is why roads were not the thing to build
 * first.
 */
export interface SettlementSite {
  id: number;
  name: string;
  x: number;
  z: number;
  height: number;
  areaId: number;
  biome: BiomeDefinition;
  /** Its biome's settlement style - how big each tier grows, and what it builds. */
  style: SettlementStyle;
  /** 0..1, how good this spot is by the rules below. Also the order sites were claimed in. */
  score: number;
  /** How big a place grows here - the best ground gets the biggest. */
  tier: SettlementTier;
  /** Gates sit on a circle this far out; streets and houses stay inside it. */
  radius: number;
  /** The land cell (its index among all of them) it stands in. */
  cellId: number;
  /** Its kind (a settlement feature kind's id), drawn from its zone's `settlements` row. */
  kindId: string;
}

// Candidates are drawn inside each land cell rather than over a world-wide grid, so the search
// effort follows the land instead of the ocean, and every cell gets the same number of chances
// however big the land around it is.
const CANDIDATES_PER_CELL = 12;
const CANDIDATE_RADIUS = CELL_SPACING * 0.42;

// A settlement wants dry, level, well-inside ground. Each of these is a hard rejection; the soft
// preferences that decide between the survivors are further down.
const MIN_SITE_HEIGHT = 2; // world units above sea level - a beach at +0.5 floods
const MAX_LAKE_FACTOR = 0.05;
const MAX_RELIEF = 9; // world units of height spread across the footprint

// Measured around the footprint a village would actually occupy, not at a single point: a point
// sample says nothing about slope, and the whole question here is whether the ground is level.
//
// Eight probes rather than four. With four, the worst relief actually present under an accepted
// site measured 17.9 units against a limit of 6 - a ridge running between two probe directions is
// invisible to them. Eight halves the angular gap and brought the worst case inside the limit.
const FOOTPRINT_RADIUS = 14;
const FOOTPRINT_PROBES = 8;

// A zone border is where the boundary hills are, and a town wedged into a mountain pass reads as a
// mistake. The same gap drives the soft preference: comfortably inland scores better.
const MIN_BORDER_GAP = 120;
const COMFORTABLE_BORDER_GAP = 500;

// Fresh water within a walk is the single strongest real reason a settlement is where it is. It is
// a preference rather than a requirement because not every zone has a river through it, and a zone
// with no settlement at all is worse than one whose settlement carries its water uphill.
const WATER_ACCESS_REACH = 500;

// The core probe above only says the centre is level. A settlement spreads out to its radius
// (settlementConfig.ts's tiers), and what decides how many houses it can hold is how much of THAT
// ground is usable - dry, clear of rivers and lakes, and not far above or below the centre. Rings of
// probes out to the biggest settlement's reach measure it; a site where too little of it is usable
// is rejected, since it could only ever grow a couple of houses.
const AREA_RINGS: [radius: number, probes: number][] = [
  [30, 8],
  [55, 12],
  [80, 16],
];
/** A probe is usable ground if it is within this grade of the centre's height - a street can reach
 *  it and a house plot there needs no more than ordinary levelling. */
const AREA_MAX_GRADE = 0.14;
const AREA_RIVER_CLEARANCE = 12;
const MIN_USABLE_FRACTION = 0.45;

const SCORE_FLATNESS = 0.55;
const SCORE_WATER = 0.3;
const SCORE_INLAND = 0.15;

// Kept between any two settlements, as the best spots are claimed. It is above the candidate disc's
// diameter (CANDIDATE_RADIUS * 2), so no cell can ever hold two.
const MIN_SETTLEMENT_SPACING = 900;

const SETTLEMENT_SALT = 702;
/** Seeds a zone's roll of its `settlements` rows. */
const SETTLEMENT_COUNT_SALT = 7_030_000;
/** Seeds which of its biome's styles a place is built in, by the place's id. */
const STYLE_SALT = 7_020_000;
// Settlement ids share the name generator uniqueness pool with zone ids, and sit well clear of them
// so the two can never derive the same name stream.
const SETTLEMENT_ID_BASE = 100000;

interface Candidate {
  x: number;
  z: number;
  height: number;
  areaId: number;
  biome: BiomeDefinition;
  /** 0..1 on ground that passes every rule below; on ground that does not, below 0 by how far it misses. */
  score: number;
  cellId?: number;
}

export interface SettlementInput {
  seed: number;
  /** Every land cell's centre, by its index among all land cells (which seeds its candidates). */
  cellSites: CellPoint[];
  sampleTerrain: TerrainSampler;
  nameFor: (biome: BiomeDefinition, id: number) => string;
  /** Each land cell's record (features/placementWhy.ts), by cell id: what its candidates measured. */
  traces?: CellTrace[];
}

/**
 * Scores one candidate point, or rejects it.
 *
 * Ordered so the cheap point test runs before the extra terrain samples the footprint needs:
 * the overwhelming majority of candidates die on "under water", "too near a zone border" or "not
 * land at all", and paying nine samples each to learn that would cost nine times what this does.
 */
function evaluate(x: number, z: number, sampleTerrain: TerrainSampler, trace: Trace = NO_TRACE, full = false): Candidate | null {
  const here = sampleTerrain(x, z);
  if (!trace.test("land", here.isLand ? 1 : 0, 1, 1)) return null;
  // A biome with no settlement style is one nobody settles.
  if (!trace.test("settlementStyles", here.primaryBiome.settlementStyles.length, 1, Infinity)) return null;
  if (!trace.test("height", here.height, MIN_SITE_HEIGHT, Infinity)) return null;
  if (!trace.test("lake", here.lakeFactor, -Infinity, MAX_LAKE_FACTOR)) return null;
  // The rest reject only on the first look (`full` false), which stops paying for samples once a spot has
  // missed. Looked at `full`, a spot that misses is still scored, below every spot that passes them all, so a
  // zone short of good ground still has its best to choose from (task #18), however poor.
  const borderOk = trace.test("borderGap", here.areaBorderGap, MIN_BORDER_GAP, Infinity);
  if (!borderOk && !full) return null;

  let lowest = here.height;
  let highest = here.height;
  for (let probe = 0; probe < FOOTPRINT_PROBES; probe++) {
    const angle = (probe / FOOTPRINT_PROBES) * Math.PI * 2;
    const around = sampleTerrain(x + Math.cos(angle) * FOOTPRINT_RADIUS, z + Math.sin(angle) * FOOTPRINT_RADIUS);
    if (around.height < lowest) lowest = around.height;
    if (around.height > highest) highest = around.height;
    if (highest - lowest > MAX_RELIEF && !full) {
      trace.test("relief", highest - lowest, -Infinity, MAX_RELIEF);
      return null;
    }
  }
  const relief = highest - lowest;
  const reliefOk = trace.test("relief", relief, -Infinity, MAX_RELIEF);

  // Usable ground across the whole footprint.
  const totalProbes = AREA_RINGS.reduce((sum, [, probes]) => sum + probes, 0);
  const allowedMisses = Math.floor(totalProbes * (1 - MIN_USABLE_FRACTION));
  let misses = 0;
  for (const [radius, probes] of AREA_RINGS) {
    for (let probe = 0; probe < probes; probe++) {
      const angle = (probe / probes) * Math.PI * 2 + radius;
      const at = sampleTerrain(x + Math.cos(angle) * radius, z + Math.sin(angle) * radius);
      const usable =
        at.isLand &&
        at.height >= MIN_SITE_HEIGHT &&
        at.lakeFactor <= MAX_LAKE_FACTOR &&
        at.riverGap > AREA_RIVER_CLEARANCE &&
        Math.abs(at.height - here.height) / radius <= AREA_MAX_GRADE;
      if (!usable && ++misses > allowedMisses && !full) {
        trace.test("usableGround", 1 - misses / totalProbes, MIN_USABLE_FRACTION, Infinity);
        return null;
      }
    }
  }
  const usableFraction = 1 - misses / totalProbes;
  const usableOk = trace.test("usableGround", usableFraction, MIN_USABLE_FRACTION, Infinity);

  // Mostly how much usable ground there is; a little for how level the centre (the square) is.
  const flatness = 0.25 * (1 - relief / MAX_RELIEF) + 0.75 * usableFraction;
  // riverGap is Infinity where no river is in range, which smoothstep clamps to 1 - so "no water
  // anywhere near" scores exactly zero here rather than needing a branch of its own.
  const water = 1 - smoothstep(0, WATER_ACCESS_REACH, here.riverGap);
  const inland = smoothstep(MIN_BORDER_GAP, COMFORTABLE_BORDER_GAP, here.areaBorderGap);

  const good = flatness * SCORE_FLATNESS + water * SCORE_WATER + inland * SCORE_INLAND;
  // How far it misses the rules it does not pass, each as a share of its limit: the least amiss first.
  const miss =
    (borderOk ? 0 : (MIN_BORDER_GAP - here.areaBorderGap) / MIN_BORDER_GAP) +
    (reliefOk ? 0 : (relief - MAX_RELIEF) / MAX_RELIEF) +
    (usableOk ? 0 : (MIN_USABLE_FRACTION - usableFraction) / MIN_USABLE_FRACTION);

  return {
    x,
    z,
    height: here.height,
    areaId: here.primaryAreaId,
    biome: here.primaryBiome,
    score: miss > 0 ? -miss - 1 + good * 0.01 : good,
  };
}

/**
 * Which of its biome's styles a place is built in: one of those that build the tier its ground
 * earned, each as likely. Where none does, the nearest tier one of them builds - a smaller one
 * before a bigger.
 */
function styleFor(styles: SettlementStyle[], earned: SettlementTier, seed: number): { style: SettlementStyle; tier: SettlementTier } {
  const rng = mulberry32(seed);
  const order: SettlementTier[] = ["hamlet", "village", "town"];
  const at = order.indexOf(earned);
  const byNearness = [...order].sort((a, b) => Math.abs(order.indexOf(a) - at) - Math.abs(order.indexOf(b) - at) || order.indexOf(a) - order.indexOf(b));
  for (const tier of byNearness) {
    const building = styles.filter((style) => style.tiers[tier]);
    if (building.length > 0) return { style: building[Math.floor(rng() * building.length)], tier };
  }
  throw new Error("a settlement style builds no tier");
}

function tierFor(score: number): SettlementTier {
  if (score >= TOWN_MIN_SCORE) return "town";
  if (score >= VILLAGE_MIN_SCORE) return "village";
  return "hamlet";
}

/**
 * Picks the places settlements will stand (task #18): how many first, then the best ground for them.
 *
 * Each zone rolls its biome's `settlements` rows - each one more settlement with its chance, of a kind
 * drawn by weight. Then every land cell scatters candidates and scores them (a spot that misses a rule
 * still scores, below every spot that passes them all). The settlements are claimed in rounds - every
 * zone's first, then every zone's second... - each taking the best candidate in its zone that is at least
 * MIN_SETTLEMENT_SPACING from every one claimed already. A zone whose ground is all taken gets fewer.
 */
export function generateSettlementSites({ seed, cellSites, sampleTerrain, nameFor, traces }: SettlementInput): SettlementSite[] {
  const byZone = new Map<number, Candidate[]>();
  /** The spots that missed a rule on the first look, by zone - scored in full only for a zone that runs out
   *  of good ones (`poorGround`). */
  const missed = new Map<number, { x: number; z: number; cell: number }[]>();
  const zoneBiome = new Map<number, BiomeDefinition>();
  for (let cell = 0; cell < cellSites.length; cell++) {
    const centre = sampleTerrain(cellSites[cell].x, cellSites[cell].z);
    if (!zoneBiome.has(centre.primaryAreaId)) zoneBiome.set(centre.primaryAreaId, centre.primaryBiome);
    const rng = mulberry32(deriveSeed(seed, SETTLEMENT_SALT + cell));
    for (let attempt = 0; attempt < CANDIDATES_PER_CELL; attempt++) {
      // The square root spreads points evenly over the disc; a raw roll would pile them at the
      // centre and barely sample the cell edges, which are often the flattest ground it has.
      const radius = Math.sqrt(rng()) * CANDIDATE_RADIUS;
      const angle = rng() * Math.PI * 2;
      traces?.[cell].begin();
      const x = cellSites[cell].x + Math.cos(angle) * radius;
      const z = cellSites[cell].z + Math.sin(angle) * radius;
      const scored = evaluate(x, z, sampleTerrain, traces?.[cell]);
      if (!scored) {
        const list = missed.get(centre.primaryAreaId);
        if (list) list.push({ x, z, cell });
        else missed.set(centre.primaryAreaId, [{ x, z, cell }]);
        continue;
      }
      // Only in its own cell's zone: a spot over the border is the other zone's ground.
      if (scored.areaId !== centre.primaryAreaId) continue;
      const list = byZone.get(scored.areaId);
      if (list) list.push({ ...scored, cellId: cell });
      else byZone.set(scored.areaId, [{ ...scored, cellId: cell }]);
    }
  }

  // Each zone's kinds, in its rows' order.
  const zones = [...zoneBiome.keys()].sort((a, b) => a - b);
  const wanted = new Map<number, string[]>();
  for (const zone of zones) {
    const biome = zoneBiome.get(zone)!;
    const rng = mulberry32(deriveSeed(seed, SETTLEMENT_COUNT_SALT + zone));
    const kinds: string[] = [];
    for (const row of biome.settlements) {
      const roll = rng();
      let pick = rng() * row.kinds.reduce((sum, k) => sum + k.weight, 0);
      if (roll >= row.chance || biome.settlementStyles.length === 0) continue;
      kinds.push((row.kinds.find((k) => (pick -= k.weight) < 0) ?? row.kinds[row.kinds.length - 1]).featureId);
    }
    wanted.set(zone, kinds);
    // Tie-broken by position, so the order is fixed for a given seed.
    byZone.get(zone)?.sort((a, b) => b.score - a.score || a.x - b.x || a.z - b.z);
  }

  const spacingSq = MIN_SETTLEMENT_SPACING * MIN_SETTLEMENT_SPACING;
  const sites: SettlementSite[] = [];
  const clear = (c: Candidate): boolean => sites.every((taken) => (taken.x - c.x) ** 2 + (taken.z - c.z) ** 2 >= spacingSq);
  /** A zone's spots that missed a rule, scored in full, least amiss first - worked out once, when first wanted. */
  const poor = new Map<number, Candidate[]>();
  const poorGround = (zone: number): Candidate[] => {
    let list = poor.get(zone);
    if (!list) {
      list = [];
      for (const { x, z, cell } of missed.get(zone) ?? []) {
        const scored = evaluate(x, z, sampleTerrain, NO_TRACE, true);
        if (scored && scored.areaId === zone) list.push({ ...scored, cellId: cell });
      }
      list.sort((a, b) => b.score - a.score || a.x - b.x || a.z - b.z);
      poor.set(zone, list);
    }
    return list;
  };
  const rounds = Math.max(0, ...[...wanted.values()].map((kinds) => kinds.length));
  for (let round = 0; round < rounds; round++) {
    for (const zone of zones) {
      const kindId = wanted.get(zone)![round];
      if (kindId === undefined) continue;
      const candidate = byZone.get(zone)?.find(clear) ?? poorGround(zone).find(clear);
      if (!candidate) continue;
      if (traces) {
        traces[candidate.cellId!].placed = true;
        traces[candidate.cellId!].rolled = kindId;
        traces[candidate.cellId!].note = candidate.score < 0 ? `${kindId}: the zone's best ground, though it misses a rule` : `${kindId}: the zone's best ground (score ${candidate.score.toFixed(2)})`;
      }
      const { style, tier } = styleFor(candidate.biome.settlementStyles, tierFor(candidate.score), deriveSeed(seed, STYLE_SALT + sites.length));
      sites.push({
        id: sites.length,
        name: nameFor(candidate.biome, SETTLEMENT_ID_BASE + sites.length),
        x: candidate.x,
        z: candidate.z,
        height: candidate.height,
        areaId: candidate.areaId,
        biome: candidate.biome,
        style,
        score: candidate.score,
        tier,
        radius: style.tiers[tier]!.radius,
        cellId: candidate.cellId!,
        kindId,
      });
    }
  }
  return sites;
}
