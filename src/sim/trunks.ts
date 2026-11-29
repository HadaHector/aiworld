import { buildChunkCollisionOnGround, heightInSquare } from "../world/terrain/chunkGround";
import { SEA_LEVEL } from "../world/cells/areaField";
import type { TreeScatter } from "../world/foliage/treeScatter";
import { treeVariant, type TreeCollider, type TreeHulls } from "../world/foliage/treeColliders";
import { hullOfTriangles, type Plane } from "../world/collision/hull";
import type { Vec3 } from "../world/collision/vec";
import type { WorldData } from "../world/worldData";
import { COLLISION_CHUNK_SIZE, COLLISION_SUBDIVISIONS, collisionChunkRequest } from "./collisionStreamer";

/** A tree's pieces lower than this over the ground under a body, in metres, are a root it steps
 *  onto rather than one it is stuck in - under the motor's step height (see characterMotor.ts). */
const STEP = 0.5;
/** ...and higher than this are over its head (a capsule 1.8 m tall). */
const HEAD = 1.8;
/** A profile's rings, and the directions round each it looks along, in a tree's own units. */
const RING = 0.1;
const DIRECTIONS = 32;
/** Chunks whose trees and ground are kept, the most recently asked for: enough for the spawn points
 *  round a few players and the debug map's square (96 thrashed: some 330 builds for 170 chunks a km²). */
const KEEP_CHUNKS = 640;
/** The collision grid's step, metres: a chunk's ground is (COLLISION_SUBDIVISIONS + 1)² heights. */
const GRID_STEP = COLLISION_CHUNK_SIZE / COLLISION_SUBDIVISIONS;
/** Ground under this much over the sea is the shore or under water: not walked on, for reachability. */
const SHORE = 0.6;

/** Where the trees and buildings stand, roughly: whether a body fits somewhere, without the
 *  collision world. */
export interface TrunkField {
  /** Whether a body standing at (x, z) keeps `reach` clear of every tree's trunk and roots and of
   *  every building's footprint. */
  clear(x: number, z: number, reach: number): boolean;
  /** The ground's height at (x, z), on the collision grid - the ground a body stands on. */
  heightAt(x: number, z: number): number;
  /** The steepest grade (rise over run) from (x, z) to any point `r` round it, on that ground. */
  grade(x: number, z: number, r: number): number;
  /** Whether a body at (x, z) can walk `reach` metres away over the ground - not a ledge in a cliff
   *  or a hollow it could never leave nor be reached in: the collision grid's points flooded from the
   *  nearest, a step to a neighbour taken where it rises or falls at most `maxGrade`, over dry land. */
  reachable(x: number, z: number, reach: number, maxGrade: number): boolean;
  /** How many chunks it has built, and keeps now (a build is a chunk's ground and trees, ~7 ms). */
  stats(): { built: number; kept: number };
}

/** A grid point's four neighbours. */
const NEIGHBOURS: readonly [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Where a tree's pieces stand at each distance from its foot, in its own units: ring i, i * RING
 *  out, holds each piece reaching it as its lowest and highest point all the way round, in turn. */
type Profile = Float32Array[];

/** The lowest and highest points of a convex piece straight over (x, z), or null where none is. */
function column(planes: readonly Plane[], x: number, z: number): [number, number] | null {
  let top = Infinity;
  let bottom = -Infinity;
  for (const { normal: n, d } of planes) {
    // n.x x + n.y y + n.z z <= d along the column.
    const rest = d - n.x * x - n.z * z;
    if (n.y > 1e-6) top = Math.min(top, rest / n.y);
    else if (n.y < -1e-6) bottom = Math.max(bottom, rest / n.y);
    else if (rest < 0) return null;
  }
  return top >= bottom ? [bottom, top] : null;
}

function heightProfile(pieces: readonly TreeCollider[]): Profile {
  const hullsOf = pieces.map(({ corners, triangles }) => {
    const points: Vec3[] = [];
    for (let i = 0; i < corners.length; i += 3) points.push({ x: corners[i], y: corners[i + 1], z: corners[i + 2] });
    let r = 0;
    for (const p of points) r = Math.max(r, Math.hypot(p.x, p.z));
    return { planes: hullOfTriangles(points, triangles).planes, r };
  });
  const out = Math.max(0, ...hullsOf.map((h) => h.r));
  const profile: Profile = [];
  for (let i = 0; i * RING <= out; i++) {
    const r = i * RING;
    const ring: number[] = [];
    for (const h of hullsOf) {
      if (h.r < r) continue;
      let low = Infinity;
      let high = -Infinity;
      for (let k = 0; k < DIRECTIONS; k++) {
        const angle = (k / DIRECTIONS) * Math.PI * 2;
        const span = column(h.planes, Math.sin(angle) * r, Math.cos(angle) * r);
        if (!span) continue;
        low = Math.min(low, span[0]);
        high = Math.max(high, span[1]);
      }
      if (high >= low) ring.push(low, high);
    }
    profile.push(Float32Array.from(ring));
  }
  return profile;
}

/** A chunk as the trunk field keeps it: its trees, and its ground on the collision grid - each
 *  point's height, and whether it is dry land - row 0 at its far (+z) edge. */
interface Chunk {
  trunks: Trunk[];
  heights: Float32Array;
  dry: Uint8Array;
}

/** A tree, as the trunk field keeps it: where its foot is, how big, its kind's profile, and how
 *  far out its pieces reach at all, in metres. */
interface Trunk {
  x: number;
  y: number;
  z: number;
  scale: number;
  profile: Profile;
  r: number;
}

/**
 * Each tree as rings round its foot - how high its collision pieces stand at each distance, all the
 * way round - so a body is put down only where none is in its way above a step, standing at most
 * on a root or under a branch; and each building as its footprint: what a creature must not be put down inside of (see
 * CREATURES.md, *Spawn points*). The trees are the ones the server's collision chunks scatter, from
 * the same requests, so they are the trees a body would bump into there - whether that chunk's
 * collision is in yet or not.
 */
export function createTrunkField(world: WorldData, hulls: TreeHulls, scatterTrees: TreeScatter): TrunkField {
  /** Each kind's variants' height profiles, worked out the first time a tree of it is met. */
  const profiles = new Map<string, { near: Profile[]; stump: Profile[] } | null>();
  function profilesOf(kind: string): { near: Profile[]; stump: Profile[] } | null {
    let own = profiles.get(kind);
    if (own === undefined) {
      const variants = hulls.get(kind);
      own = variants ? { near: variants.map((v) => heightProfile(v.near)), stump: variants.map((v) => heightProfile(v.stump)) } : null;
      profiles.set(kind, own);
    }
    return own;
  }
  let widest = 0;
  const chunks = new Map<string, Chunk>();
  const side = COLLISION_SUBDIVISIONS + 1;
  let built = 0;

  /** A chunk's trees and ground: built the first time asked for (the server's own collision request,
   *  so the same trees its collision has, and the client draws), then kept. */
  function chunkOf(cx: number, cz: number): Chunk {
    const key = `${cx},${cz}`;
    let chunk = chunks.get(key);
    if (chunk) {
      // Most recently used last, so the first is the one to drop.
      chunks.delete(key);
      chunks.set(key, chunk);
      return chunk;
    }
    built++;
    const { source, ground } = buildChunkCollisionOnGround(collisionChunkRequest(cx, cz), { sampleTerrain: world.sampleTerrain, scatterTrees });
    const trunks: Trunk[] = [];
    for (const tree of source.trees) {
      const own = profilesOf(tree.kind);
      if (!own) continue;
      const list = tree.stump ? own.stump : own.near;
      const profile = list[treeVariant(tree, list.length)];
      const r = profile.length * RING * tree.scale;
      if (r <= 0) continue;
      trunks.push({ x: tree.x, y: tree.y, z: tree.z, scale: tree.scale, profile, r });
      widest = Math.max(widest, r);
    }
    const heights = new Float32Array(side * side);
    const dry = new Uint8Array(side * side);
    for (let row = 0; row < side; row++) {
      for (let col = 0; col < side; col++) {
        const sample = ground.paddedSamples[ground.padded(row, col)];
        heights[row * side + col] = source.shadowPositions[(row * side + col) * 3 + 1];
        dry[row * side + col] = sample.isLand && sample.height >= SEA_LEVEL + SHORE && sample.lakeFactor <= 0.05 ? 1 : 0;
      }
    }
    chunk = { trunks, heights, dry };
    chunks.set(key, chunk);
    if (chunks.size > KEEP_CHUNKS) chunks.delete(chunks.keys().next().value!);
    return chunk;
  }
  const trunksOf = (cx: number, cz: number): Trunk[] => chunkOf(cx, cz).trunks;

  /** A point of the whole world's collision grid (chunks share their edges): its chunk and place in it. */
  function gridPoint(gx: number, gz: number): { chunk: Chunk; i: number } {
    const cx = Math.floor(gx / COLLISION_SUBDIVISIONS), cz = Math.floor(gz / COLLISION_SUBDIVISIONS);
    const col = gx - cx * COLLISION_SUBDIVISIONS, fromSouth = gz - cz * COLLISION_SUBDIVISIONS;
    return { chunk: chunkOf(cx, cz), i: (COLLISION_SUBDIVISIONS - fromSouth) * side + col };
  }

  /** The ground's height at a point, inside its grid square as the collision mesh splits it. */
  function groundAt(x: number, z: number): number {
    const cx = Math.floor(x / COLLISION_CHUNK_SIZE), cz = Math.floor(z / COLLISION_CHUNK_SIZE);
    const { heights } = chunkOf(cx, cz);
    const colF = (x - cx * COLLISION_CHUNK_SIZE) / GRID_STEP;
    const rowF = COLLISION_SUBDIVISIONS - (z - cz * COLLISION_CHUNK_SIZE) / GRID_STEP;
    const col = Math.min(COLLISION_SUBDIVISIONS - 1, Math.max(0, Math.floor(colF)));
    const row = Math.min(COLLISION_SUBDIVISIONS - 1, Math.max(0, Math.floor(rowF)));
    return heightInSquare((r, c) => heights[r * side + c], row, col, colF - col, rowF - row);
  }

  function grade(x: number, z: number, r: number): number {
    const h = groundAt(x, z);
    let worst = 0;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      worst = Math.max(worst, Math.abs(groundAt(x + Math.sin(a) * r, z + Math.cos(a) * r) - h) / r);
    }
    return worst;
  }

  function reachable(x: number, z: number, reach: number, maxGrade: number): boolean {
    const gx0 = Math.round(x / GRID_STEP), gz0 = Math.round(z / GRID_STEP);
    const start = gridPoint(gx0, gz0);
    if (!start.chunk.dry[start.i]) return false;
    const rise = maxGrade * GRID_STEP;
    const span = Math.ceil(reach / GRID_STEP) + 1;
    const width = 2 * span + 1;
    const seen = new Uint8Array(width * width);
    seen[span * width + span] = 1;
    const queue: [number, number, number][] = [[gx0, gz0, start.chunk.heights[start.i]]];
    for (let head = 0; head < queue.length; head++) {
      const [gx, gz, h] = queue[head];
      if (Math.hypot(gx - gx0, gz - gz0) * GRID_STEP >= reach) return true;
      for (const [dx, dz] of NEIGHBOURS) {
        const nx = gx + dx, nz = gz + dz;
        const ox = nx - gx0 + span, oz = nz - gz0 + span;
        if (ox < 0 || oz < 0 || ox >= width || oz >= width || seen[ox * width + oz]) continue;
        const p = gridPoint(nx, nz);
        const nh = p.chunk.heights[p.i];
        if (!p.chunk.dry[p.i] || Math.abs(nh - h) > rise) continue;
        seen[ox * width + oz] = 1;
        queue.push([nx, nz, nh]);
      }
    }
    return false;
  }

  /** Whether a tree has a piece in the way of a body `reach` wide standing on the ground at (x, z),
   *  `distance` from its foot: higher than a step over that ground and lower than its head, in any
   *  ring the body covers. */
  function inTheWay(t: Trunk, distance: number, reach: number, ground: number): boolean {
    const unit = RING * t.scale;
    const low = (ground - t.y + STEP) / t.scale;
    const high = (ground - t.y + HEAD) / t.scale;
    const last = Math.min(t.profile.length - 1, Math.ceil((distance + reach) / unit));
    for (let i = Math.max(0, Math.floor((distance - reach) / unit)); i <= last; i++) {
      const ring = t.profile[i];
      for (let k = 0; k < ring.length; k += 2) if (ring[k + 1] > low && ring[k] < high) return true;
    }
    return false;
  }

  function clearOfTrees(x: number, z: number, reach: number): boolean {
    // Trees are scattered within their chunk: one standing just across a border reaches over it.
    // The widest seen so far stands in for any; the chunk under the point comes first, so it is known.
    const own = trunksOf(Math.floor(x / COLLISION_CHUNK_SIZE), Math.floor(z / COLLISION_CHUNK_SIZE));
    const far = reach + Math.max(widest, 3);
    const ground = world.heightAt(x, z);
    for (let cx = Math.floor((x - far) / COLLISION_CHUNK_SIZE); cx <= Math.floor((x + far) / COLLISION_CHUNK_SIZE); cx++) {
      for (let cz = Math.floor((z - far) / COLLISION_CHUNK_SIZE); cz <= Math.floor((z + far) / COLLISION_CHUNK_SIZE); cz++) {
        const trunks = cx === Math.floor(x / COLLISION_CHUNK_SIZE) && cz === Math.floor(z / COLLISION_CHUNK_SIZE) ? own : trunksOf(cx, cz);
        for (const t of trunks) {
          const distance = Math.hypot(t.x - x, t.z - z);
          if (distance < reach + t.r && inTheWay(t, distance, reach, ground)) return false;
        }
      }
    }
    return true;
  }

  function clearOfBuildings(x: number, z: number, reach: number): boolean {
    const y = world.heightAt(x, z) + 1;
    if (world.buildingAt(x, y, z)) return false;
    for (let k = 0; k < 8; k++) {
      const angle = (k / 8) * Math.PI * 2;
      if (world.buildingAt(x + Math.sin(angle) * reach, y, z + Math.cos(angle) * reach)) return false;
    }
    return true;
  }

  return {
    clear: (x, z, reach) => clearOfBuildings(x, z, reach) && clearOfTrees(x, z, reach),
    heightAt: groundAt,
    grade,
    reachable,
    stats: () => ({ built, kept: chunks.size }),
  };
}
