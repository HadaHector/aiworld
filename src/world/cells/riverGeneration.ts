import { mulberry32, deriveSeed } from "../rng";
import type { WorldShape } from "../content/worldConfig";
import { RIVER_SOURCE_SALT, RIVER_LENGTH_SALT, RIVER_WALK_SALT } from "./config";
import { RIVER_TRIBUTARY_SALT } from "../terrain/rivers/riverConfig";

function randomIntInRange(rng: () => number, [min, max]: [number, number]): number {
  return Math.round(min + rng() * (max - min));
}

function isOceanAdjacent(cell: number, adjacency: number[][], landCells: ReadonlySet<number>): boolean {
  return adjacency[cell].some((n) => !landCells.has(n));
}

/**
 * The open ocean: the cells off the land that join up with the world's outer sea - not a pocket of sea the
 * land closes round. Flooded from the off-land cell furthest from the world's middle (the land is grown from
 * the middle and the cell bounds have a margin past it, so that one is always open sea). Empty if all is land.
 */
export function openOcean(points: readonly { x: number; z: number }[], adjacency: number[][], landCells: ReadonlySet<number>): Set<number> {
  let start = -1;
  let furthest = -1;
  points.forEach((p, i) => {
    const d = p.x * p.x + p.z * p.z;
    if (!landCells.has(i) && d > furthest) {
      furthest = d;
      start = i;
    }
  });
  const ocean = new Set<number>();
  if (start === -1) return ocean;
  ocean.add(start);
  const queue = [start];
  while (queue.length > 0) {
    for (const n of adjacency[queue.pop()!]) {
      if (landCells.has(n) || ocean.has(n)) continue;
      ocean.add(n);
      queue.push(n);
    }
  }
  return ocean;
}

/**
 * The neighbour whose shared border the river's centreline should START at, or -1 if there is none.
 *
 * A river's path is a chain of cells, and its centreline runs through the midpoint of each
 * consecutive pair's shared border. Left alone, that line therefore begins at the border between
 * the mouth cell and the SECOND cell - a full cell away from the water the river drains into, with
 * untouched land in between. Prepending the water body itself to the chain puts the first point of
 * the line on the shore where it belongs.
 *
 * Open ocean is not a single cell, but the cells beyond the coastline are, and the coastline runs
 * roughly along their border with the land - so an ocean neighbour works here exactly like a lake.
 * A trunk river is preferred (which makes a tributary actually meet the river it was generated to join),
 * then the open ocean. Never a lake or a pocket of sea the land closes round: from any river a boat can
 * get out to the ocean (task #17).
 *
 * MUST be called before walkRiver, which adds this path's own cells to usedRiverCells - afterwards
 * a neighbour that merely happens to lie further along this same river would look like a trunk.
 */
function findMouthLink(
  cell: number,
  adjacency: number[][],
  oceanCells: ReadonlySet<number>,
  usedRiverCells: ReadonlySet<number>,
): number {
  const trunk = adjacency[cell].find((n) => usedRiverCells.has(n));
  if (trunk !== undefined) return trunk;
  return adjacency[cell].find((n) => oceanCells.has(n)) ?? -1;
}

/** A valid river mouth is adjacent to the open ocean OR an already-placed river cell (a tributary
 *  joining an existing one, which runs out to the ocean itself) - never a lake, a lake's or a closed-in
 *  sea's shore alone, or an already-used cell. */
function isMouthCandidate(
  cell: number,
  adjacency: number[][],
  lakeCells: ReadonlySet<number>,
  oceanCells: ReadonlySet<number>,
  usedRiverCells: ReadonlySet<number>,
): boolean {
  if (lakeCells.has(cell) || usedRiverCells.has(cell)) return false;
  return adjacency[cell].some((n) => oceanCells.has(n) || usedRiverCells.has(n));
}

/**
 * Randomized walk through the adjacency graph, staying on land, never
 * crossing into a lake cell, never revisiting an already-used cell. After the mouth, PREFERS a
 * cell that isn't itself ocean-adjacent (steering inland, away from the coast, so a river doesn't
 * read as a short shortcut connecting one patch of open water to another) but FALLS BACK to an
 * ocean-adjacent candidate when that's the only option - a coastal cell's neighbors are often also
 * coastal (the shore clusters together), so unconditionally banning every ocean-adjacent cell
 * meant almost every ocean-mouthed river immediately had zero valid next steps and got discarded
 * as a 1-cell dud, while lake mouths (always comfortably inland, see areaField.ts's lake-roll)
 * never hit that wall - silently biasing every generated river toward lake mouths only. Stops at a
 * genuine dead end (no unclaimed neighbor at all) or maxLength.
 */
function walkRiver(
  rng: () => number,
  adjacency: number[][],
  landCells: ReadonlySet<number>,
  lakeCells: ReadonlySet<number>,
  usedRiverCells: Set<number>,
  mouth: number,
  maxLength: number,
): number[] {
  const path = [mouth];
  usedRiverCells.add(mouth);

  for (let i = 0; i < maxLength - 1; i++) {
    const current = path[path.length - 1];
    const allCandidates = adjacency[current].filter((n) => landCells.has(n) && !lakeCells.has(n) && !usedRiverCells.has(n));
    if (allCandidates.length === 0) break;

    const inlandCandidates = allCandidates.filter((n) => !isOceanAdjacent(n, adjacency, landCells));
    const candidates = inlandCandidates.length > 0 ? inlandCandidates : allCandidates;

    const picked = candidates[Math.floor(rng() * candidates.length)];
    path.push(picked);
    usedRiverCells.add(picked);
  }

  return path;
}

/** One generated river: its path through the cell graph, plus the neighbour whose shared border its
 *  centreline starts at - the lake, trunk river or stretch of sea it drains into. */
/** How many spots a tributary tries before giving up (see generateRivers). */
const TRIBUTARY_ATTEMPTS = 6;

export interface RiverPath {
  cells: number[];
  mouthLink: number;
}

export interface RiverGenParams {
  /** The landmass's seed (see cells/worldLayout.ts). */
  landSeed: number;
  adjacency: number[][];
  landCells: ReadonlySet<number>;
  lakeCells: ReadonlySet<number>;
  /** The open ocean (openOcean): the only water a river runs out to. */
  oceanCells: ReadonlySet<number>;
  usedRiverCells: Set<number>;
  /** How many rivers, and how long - the world config's. */
  shape: WorldShape;
}

/**
 * Pure graph-topology river generation - no height signal exists yet at this point (cell/area
 * generation runs before createBedrockSampler/the height pipelines are constructed), so this is
 * deliberately not downhill-routed, matching how growLandmass/partitionIntoAreas also ignore
 * height entirely. Each river starts at a cell adjacent to the open ocean or an already-placed
 * river (a tributary) and randomly extends inland; a river never crosses into a lake's interior
 * (only touches one at the mouth), prefers to steer inland after its own mouth rather than
 * re-touching open ocean (falling back to a coastal step only when no inland option exists), and
 * never shares a cell with another river, so no two rivers can ever cross or merge. Each
 * path also carries the neighbour it drains into, so its centreline can start at that shore rather
 * than a cell away from it (see findMouthLink).
 */
export function generateRivers(params: RiverGenParams): RiverPath[] {
  const { landSeed, adjacency, landCells, lakeCells, oceanCells, usedRiverCells, shape } = params;

  const countRng = mulberry32(deriveSeed(landSeed, RIVER_SOURCE_SALT));
  const riverCount = randomIntInRange(countRng, shape.rivers);
  const lengthRng = mulberry32(deriveSeed(landSeed, RIVER_LENGTH_SALT));
  const walkRng = mulberry32(deriveSeed(landSeed, RIVER_WALK_SALT));
  // Its own stream, and consulted only when a world asks for tributaries, so a world that asks for
  // none rolls exactly as it did.
  const tributaryCount = shape.riverTributaries[1] > 0 ? randomIntInRange(mulberry32(deriveSeed(landSeed, RIVER_TRIBUTARY_SALT)), shape.riverTributaries) : 0;

  const paths: RiverPath[] = [];

  // For tributaries: each placed river's cells by their place along it (0 its mouth). A tributary joins
  // a river part way along - beside one of its middle cells, not its first or last: beside its last it
  // only carries the river on past its source (one river drawn as two), beside its first it shares its
  // mouth.
  const placeOnRiver = new Map<number, { index: number; length: number }>();

  for (let i = 0; i < riverCount; i++) {
    let mouths = [...landCells].filter((c) => isMouthCandidate(c, adjacency, lakeCells, oceanCells, usedRiverCells));
    // A tributary: one of the later rivers starts beside a river already placed, if a free cell is there.
    const tributary = i >= 1 && i <= tributaryCount;
    const middleOf = (c: number): boolean => {
      const at = placeOnRiver.get(c);
      return at !== undefined && at.index > 0 && at.index < at.length - 1;
    };
    const endOf = (c: number): boolean => {
      const at = placeOnRiver.get(c);
      return at !== undefined && (at.index === 0 || at.index === at.length - 1);
    };
    if (tributary) {
      const beside = mouths.filter((c) => adjacency[c].some((n) => usedRiverCells.has(n)));
      // The best spot there is, in turn: beside a middle cell and clear of the ends and the coast; beside
      // one and clear of the ends; beside one at all. With none (a river too short to have a middle) it is
      // a river of its own, kept from beside the others' ends - it would only carry one on past its source.
      const midway = beside.filter((c) => adjacency[c].some(middleOf));
      const clearOfEnds = midway.filter((c) => !adjacency[c].some(endOf));
      const inland = clearOfEnds.filter((c) => !isOceanAdjacent(c, adjacency, landCells));
      const apart = mouths.filter((c) => !adjacency[c].some((n) => usedRiverCells.has(n)));
      const best = [inland, clearOfEnds, midway, apart].find((tier) => tier.length > 0);
      if (best) mouths = best;
    }
    if (mouths.length === 0) break;

    const length = randomIntInRange(lengthRng, shape.riverLength);
    // A tributary whose spot is boxed in (no free cell to run on into) tries another, a few times.
    let mouth = -1;
    let mouthLink = -1;
    let path: number[] = [];
    for (let attempt = 0; attempt < (tributary ? TRIBUTARY_ATTEMPTS : 1) && mouths.length > 0; attempt++) {
      mouth = mouths[Math.floor(walkRng() * mouths.length)];
      // A tributary drains into the trunk's cell beside it that lies furthest down the trunk.
      const trunkCells = tributary ? adjacency[mouth].filter(middleOf).sort((a, b) => placeOnRiver.get(a)!.index - placeOnRiver.get(b)!.index) : [];
      mouthLink = trunkCells.length > 0 ? trunkCells[0] : findMouthLink(mouth, adjacency, oceanCells, usedRiverCells);
      path = walkRiver(walkRng, adjacency, landCells, lakeCells, usedRiverCells, mouth, length);
      if (path.length >= 2 || !tributary) break;
      usedRiverCells.delete(mouth);
      mouths = mouths.filter((c) => c !== mouth);
    }
    if (path.length >= 2) {
      paths.push({ cells: path, mouthLink });
      path.forEach((cell, index) => placeOnRiver.set(cell, { index, length: path.length }));
    }
  }

  return paths;
}
