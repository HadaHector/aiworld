import type { SpawnPoint } from "../sim/creatures/spawnPoints";

/**
 * The debug map's creature layer (CREATURES.md, *Spawn points*): what the world's spawn points hold,
 * a mark each - coloured by species, labelled with its level - and how dense they stand, so "there
 * are too few creatures" becomes a number. Read only: it shows the points the server's field makes,
 * and changes nothing about where or what.
 */

/** One spawn point as the map draws it. */
export interface SpawnMark {
  key: string;
  x: number;
  z: number;
  /** The zone (area id) it is in. */
  zone: number;
  /** Its first member's species and kind: what it is coloured by. */
  species: string;
  kind: string;
  /** The levels of its members, lowest and highest. */
  levels: [number, number];
  /** Members it holds. */
  count: number;
  /** Its camp's id, or "". */
  camp: string;
  /** Every member dead and waiting to come back. */
  dead: boolean;
  hostile: boolean;
  title: string;
}

/** The square a layer was worked out for: the map's view, or (when the view is too large to make
 *  every point in it) a square of the largest size round the player. */
export interface SpawnRegion {
  x: number;
  z: number;
  half: number;
}

/** The largest square the layer makes points for, half its side in metres: most zone views fit, the
 *  whole world does not. The points are made, with their room checks, the first time one is asked
 *  for; on the page a check builds the trees of the collision chunks round it, about a second a km²,
 *  so even this square is made a tile at a time over many frames (see `regionTiles`). */
export const SPAWN_REGION_MAX_HALF = 2000;

/**
 * A tile of a region, in metres a side: half a spawn lattice cell (core's spacing is 80), so a step
 * makes at most a point or so and builds the few collision chunks round it. Measured headless with
 * the game's room checks on the same 0.64 km²: 160 m tiles, worst step 63 ms; 80 m, 31 ms; 40 m,
 * 15 ms, and the least work in all (the field makes each point once, whatever the tiles). Building a
 * tile's chunks ahead, one a step, cut the worst to 15-19 ms at 80 m but did three times the work:
 * it builds chunks over water, roads and settlements no point is ever checked on.
 */
export const SPAWN_TILE = 40;

/**
 * A region cut into tiles, nearest `from` first, so the points round the player come in before the
 * rest. Asking the field for each tile's square (`regionRadius` of it, then `inRegion`) finds every
 * point of the region, each in the tile it stands in; one on a shared edge is in both, and is told
 * apart by its key.
 */
export function regionTiles(region: SpawnRegion, from: { x: number; z: number }, size = SPAWN_TILE): SpawnRegion[] {
  const n = Math.max(1, Math.ceil((2 * region.half) / size));
  const step = (2 * region.half) / n;
  const tiles: SpawnRegion[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) tiles.push({ x: region.x - region.half + (i + 0.5) * step, z: region.z - region.half + (j + 0.5) * step, half: step / 2 });
  }
  const d = (t: SpawnRegion) => Math.max(Math.abs(t.x - from.x), Math.abs(t.z - from.z));
  return tiles.sort((a, b) => d(a) - d(b));
}

/** The region for a view: the view itself, or the largest square round the player when it is bigger. */
export function spawnRegion(view: SpawnRegion, player: { x: number; z: number }): { region: SpawnRegion; clipped: boolean } {
  if (view.half <= SPAWN_REGION_MAX_HALF) return { region: view, clipped: false };
  return { region: { x: player.x, z: player.z, half: SPAWN_REGION_MAX_HALF }, clipped: true };
}

/** The radius that holds the whole square, for SpawnPointField.near. */
export const regionRadius = (r: SpawnRegion): number => r.half * Math.SQRT2;

export const inRegion = (r: SpawnRegion, x: number, z: number): boolean => Math.abs(x - r.x) <= r.half && Math.abs(z - r.z) <= r.half;

/** Spawn points as marks, those in the region only; `isDead` says whether a member's key is waiting to respawn. */
export function spawnMarks(points: readonly SpawnPoint[], region: SpawnRegion, isDead: (memberKey: string) => boolean): SpawnMark[] {
  const marks: SpawnMark[] = [];
  for (const p of points) {
    if (!inRegion(region, p.x, p.z) || p.members.length === 0) continue;
    const first = p.members[0];
    const levels = p.members.map((m) => m.level);
    marks.push({
      key: p.key,
      x: p.x,
      z: p.z,
      zone: p.zone,
      species: first.kind.species,
      kind: first.kind.id,
      levels: [Math.min(...levels), Math.max(...levels)],
      count: p.members.length,
      camp: p.camp?.id ?? "",
      dead: p.members.every((m) => isDead(m.key)),
      hostile: p.members.some((m) => m.kind.template.hostility === "hostile"),
      title: `${p.key}${p.camp ? ` - camp ${p.camp.id}` : ""}${p.feature ? `, ${p.feature.name} at ${p.feature.siteName || p.feature.kind}` : ""}: ${p.members.map((m) => `${m.name || m.kind.template.name} L${m.level}`).join(", ")}`,
    });
  }
  return marks;
}

/** A level label: "4", or "3-5" for a group of several. */
export const levelLabel = (m: SpawnMark): string => (m.levels[0] === m.levels[1] ? String(m.levels[0]) : `${m.levels[0]}-${m.levels[1]}`);

/** A level's colour against the player's, as MMOs tint a name: grey far below, green, yellow even,
 *  orange above, red well above. White when the player's level is not known. */
export function levelColour(level: number, player: number | null): string {
  if (player === null) return "rgb(255,255,255)";
  const d = level - player;
  if (d <= -5) return "rgb(160,160,160)";
  if (d <= -3) return "rgb(110,220,110)";
  if (d <= 2) return "rgb(250,230,90)";
  if (d <= 4) return "rgb(255,150,60)";
  return "rgb(255,70,60)";
}

/** Well-told colours for the core species, by name; any other gets one from its name. */
const SPECIES_COLOURS: Record<string, string> = {
  wolf: "rgb(160,170,190)",
  boar: "rgb(190,120,70)",
  bear: "rgb(120,75,40)",
  spider: "rgb(40,40,50)",
  stag: "rgb(230,190,120)",
  lynx: "rgb(240,150,200)",
  bandit: "rgb(230,50,50)",
  undead: "rgb(235,235,190)",
  crocodile: "rgb(70,150,60)",
  rat: "rgb(140,120,110)",
  scorpion: "rgb(250,200,40)",
  beetle: "rgb(40,150,170)",
  ant: "rgb(170,60,200)",
};

export function speciesColour(species: string): string {
  const known = SPECIES_COLOURS[species];
  if (known) return known;
  let h = 0;
  for (let i = 0; i < species.length; i++) h = (h * 31 + species.charCodeAt(i)) >>> 0;
  return `hsl(${h % 360}, 65%, 58%)`;
}

export interface SpawnSummary {
  /** Land in the region, km² (sampled). */
  landKm2: number;
  points: number;
  creatures: number;
  /** Per km² of land. */
  pointsPerKm2: number;
  creaturesPerKm2: number;
  /** Each zone with land in the region: its land there and what stands on it, densest last. */
  zones: { zone: number; landKm2: number; points: number; creatures: number; creaturesPerKm2: number }[];
  /** Each species in the region, most creatures first. */
  species: { species: string; colour: string; points: number; creatures: number }[];
}

/** Land by zone, km² (sea and lakes left out). */
export type LandShare = Map<number, number>;

/** Land is sampled every this many metres: 4 samples in a 40 m tile, 40 000 in the largest region. */
const LAND_SAMPLE = 20;

/** How much of a square is land, by zone, sampled on a grid. */
export function landOf(square: SpawnRegion, landAt: (x: number, z: number) => { land: boolean; zone: number }, grid = Math.max(1, Math.round((2 * square.half) / LAND_SAMPLE))): LandShare {
  const cellKm2 = ((2 * square.half) / grid) ** 2 / 1e6;
  const land: LandShare = new Map();
  for (let i = 0; i < grid; i++) {
    for (let j = 0; j < grid; j++) {
      const s = landAt(square.x - square.half + ((i + 0.5) / grid) * 2 * square.half, square.z - square.half + ((j + 0.5) / grid) * 2 * square.half);
      if (s.land) land.set(s.zone, (land.get(s.zone) ?? 0) + cellKm2);
    }
  }
  return land;
}

/** Adds one land share into another. */
export function addLand(into: LandShare, more: LandShare): void {
  for (const [zone, km2] of more) into.set(zone, (into.get(zone) ?? 0) + km2);
}

/** How dense the creatures stand over `land` (the land they were made over), and by zone and species. */
export function summarise(marks: readonly SpawnMark[], land: LandShare): SpawnSummary {
  let landKm2 = 0;
  for (const km2 of land.values()) landKm2 += km2;
  const creatures = marks.reduce((n, m) => n + m.count, 0);
  const zones = new Map<number, { points: number; creatures: number }>();
  const species = new Map<string, { points: number; creatures: number }>();
  for (const m of marks) {
    const z = zones.get(m.zone) ?? { points: 0, creatures: 0 };
    z.points++;
    z.creatures += m.count;
    zones.set(m.zone, z);
    const s = species.get(m.species) ?? { points: 0, creatures: 0 };
    s.points++;
    s.creatures += m.count;
    species.set(m.species, s);
  }
  const per = (n: number, km2: number) => (km2 > 0 ? n / km2 : 0);
  return {
    landKm2,
    points: marks.length,
    creatures,
    pointsPerKm2: per(marks.length, landKm2),
    creaturesPerKm2: per(creatures, landKm2),
    zones: [...new Set([...land.keys(), ...zones.keys()])]
      .map((zone) => {
        const z = zones.get(zone) ?? { points: 0, creatures: 0 };
        const km2 = land.get(zone) ?? 0;
        return { zone, landKm2: km2, points: z.points, creatures: z.creatures, creaturesPerKm2: per(z.creatures, km2) };
      })
      .filter((z) => z.landKm2 >= 0.05 || z.points > 0)
      .sort((a, b) => a.creaturesPerKm2 - b.creaturesPerKm2),
    species: [...species]
      .map(([id, s]) => ({ species: id, colour: speciesColour(id), ...s }))
      .sort((a, b) => b.creatures - a.creatures),
  };
}
