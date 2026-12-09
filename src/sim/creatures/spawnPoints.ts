import { hashString } from "../../world/content/dimensions";
import { SEA_LEVEL } from "../../world/cells/areaField";
import { deriveSeed, mulberry32 } from "../../world/rng";
import type { WorldData } from "../../world/worldData";
import type { CampDef, CreatureKind, CreatureRules, OccupantGroup, WatersideMix } from "../rules/creatureRules";
import { rollRange, type Zone } from "./zones";

/** One creature a spawn point holds. */
export interface SpawnMember {
  /** `<point key>/<n>`: what the delta keys its death by, and what seeds its rolls. */
  key: string;
  kind: CreatureKind;
  level: number;
  /** Its own name over its kind's (a camp's captain), or "". */
  name: string;
  /** Where it stands and wanders about - and on what floor, in a dungeon (else on the ground). */
  homeX: number;
  homeY?: number;
  homeZ: number;
  /** How far from the point it may come back, and wander from its home. */
  spread: number;
  wander: number;
  respawn: [number, number];
}

/** A spawn point (see CREATURES.md, *Spawn points*): a place, and the creatures it holds. */
export interface SpawnPoint {
  /** `<dimension>/s/<i>,<j>` - stable for a seed, whatever else changes. */
  key: string;
  x: number;
  /** Its floor's height, in a dungeon; else it is on the ground. */
  y?: number;
  z: number;
  zone: number;
  /** The camp it is, or null for a lone creature, a pair or a group. */
  camp: CampDef | null;
  /** Every member is one group: pulling one pulls them all. */
  members: SpawnMember[];
  /** A feature's occupants (CREATURES.md, *Feature occupants*): which feature - its kind, and its
   *  index in the world's features (a cave mouth's in the world's caveMouths) - and which of its kind's
   *  groups, by id and name. What quests find them by. */
  feature?: FeatureOccupancy;
}

/** A feature its kind's occupants may hold: where, how big, and its spawn point's key. */
interface OccupiedSite {
  kind: string;
  site: number;
  siteName: string;
  x: number;
  z: number;
  radius: number;
  /** How far the whole feature reaches: a compound's buildings stand outside its yard. */
  extent: number;
  key: string;
}

/** Whose spawn point a feature's occupants are (SpawnPoint.feature). */
export interface FeatureOccupancy {
  /** The feature kind's id: "abandonedCamp", "cemetery", "caveMouth"... */
  kind: string;
  /** Its index in world.features - or, for a cave mouth, in world.caveMouths. */
  site: number;
  /** Its own name, if it has one. */
  siteName: string;
  /** The group rolled for it: `<feature kind>.<group id>`, and what it is called. */
  group: string;
  name: string;
  /** Where a person in trouble among them stands (a captive tied up, a wounded survivor - placed by
   *  the quests): a level spot with room by the feature's middle (or its yard's edge, as its kind
   *  says), its occupants kept 5 m off it. Null where none was found. */
  anchor: { x: number; z: number } | null;
}

/** Ground no creature stands on: roads and their verges, water, settlements, yards. A settlement's and
 *  a yard's margins were 25 and 15 m (the owner, 2026-11-29: the clear ring round them too wide). */
const ROAD_CLEARANCE = 8;
const RIVER_CLEARANCE = 10;
const SETTLEMENT_CLEARANCE = 8;
const YARD_CLEARANCE = 5;
/** Ground under this much over the sea is the shore or under water. */
const SHORE_HEIGHT = 0.6;
/** How far a point that fell on a tree or a wall may move to find room, and in what steps. */
const NUDGE = 16;
const NUDGE_STEP = 1;

/** The ground as bodies walk it, where the server has it (the trunk field's collision grid, trunks.ts):
 *  its grade round a point, and whether a point is part of the walkable ground at all. */
export interface SpawnTerrain {
  grade(x: number, z: number, r: number): number;
  reachable(x: number, z: number): boolean;
}

/** How far round a point its ground's grade is measured: a body's footprint and a little. */
const GRADE_REACH = 2;
/** A feature's occupant stands on ground this level (rise over run round it), at least this far from
 *  the next - each its own spot, as in a lair; a cave mouth's stand this far out before its slip, in a
 *  round this wide. */
const OCCUPANT_GRADE = 0.3;
const OCCUPANT_APART = 5;
/** How far past a feature's own radius its occupants spread. */
const OCCUPANT_REACH = 10;
/** The turn between one occupant's share of the ground and the next: they never line up. */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const MOUTH_OUT = 10;
const MOUTH_ROUND = 12;
/** How much a group's counts grow or shrink with its feature's yard against the radius they are for. */
const YARD_SCALE: [number, number] = [0.6, 2];
/** The rings a point looks for the sea or a lake on, metres apart, out to the farthest mix's reach. */
const WATER_STEP = 8;

export interface SpawnPointField {
  /** Every spawn point whose place is within `radius` of (x, z): worked out the first time it is
   *  asked for, then kept. */
  near(x: number, z: number, radius: number): SpawnPoint[];
  /** The zones, by id. */
  zones: readonly Zone[];
  /** Whether a creature may stand at a point: wild, dry, walkable ground, with room for its body. */
  open(x: number, z: number): boolean;
}

/**
 * The spawn points of one dimension's world, derived lazily from the world's seed: a jittered
 * lattice at the rules' spacing, each candidate kept only on open wild ground, and what stands there
 * drawn from its zone's roster.
 */
export function createSpawnPointField(
  dimension: string,
  world: WorldData,
  rules: CreatureRules,
  zones: readonly Zone[],
  keepOut: readonly { x: number; z: number }[],
  /** Whether a body standing at a point is clear of every tree and building (see trunks.ts). */
  roomAt: (x: number, z: number) => boolean = () => true,
  /** The walked ground, for grades and reachability; without it, grades from the world's heights and
   *  every point taken as reachable. */
  terrain?: SpawnTerrain,
): SpawnPointField {
  const { config } = rules;
  const spacing = config.spacing;
  const cache = new Map<string, SpawnPoint | null>();

  function slope(x: number, z: number, h: number): number {
    const d = 2;
    const dx = (world.heightAt(x + d, z) - world.heightAt(x - d, z)) / (2 * d);
    const dz = (world.heightAt(x, z + d) - world.heightAt(x, z - d)) / (2 * d);
    return Math.max(Math.abs(dx), Math.abs(dz), Math.abs(world.heightAt(x, z) - h));
  }

  /** Whether (x, z) is wild, dry, walkable ground - trees and walls aside. */
  function ground(x: number, z: number): boolean {
    // (No bound but the land's own: the world's extent is not where its land ends - a fifth of one
    // vale's land lay past it, a headland and a lobe with no creature on them, 2026-11-29.)
    const s = world.sampleTerrain(x, z);
    if (!s.isLand || s.height < SEA_LEVEL + SHORE_HEIGHT || s.lakeFactor > 0.05) return false;
    if (s.riverGap < RIVER_CLEARANCE || s.roadGap < ROAD_CLEARANCE) return false;
    if ((terrain ? terrain.grade(x, z, GRADE_REACH) : slope(x, z, s.height)) > config.maxSlope) return false;
    if (world.buildingAt(x, s.height + 1, z)) return false;
    for (const l of world.settlementLayouts) if (Math.hypot(x - l.x, z - l.z) < l.radius + SETTLEMENT_CLEARANCE) return false;
    for (const c of world.compoundLayouts) if (Math.hypot(x - c.yard.x, z - c.yard.z) < c.yard.radius + YARD_CLEARANCE) return false;
    return true;
  }

  /** Whether a creature may stand at (x, z): wild, dry, walkable ground, with room for its body -
   *  not inside a trunk, its roots or a wall, where a body put down would be stuck. */
  function open(x: number, z: number): boolean {
    if (ground(x, z) && roomAt(x, z)) return true;
    // An occupied feature's own ground is its occupants' (they wander and come back there).
    return occupiedAt(x, z) && occupantGround(x, z);
  }

  /** Whether (x, z) is within an occupied feature's reach: its yard and the round outside it. */
  function occupiedAt(x: number, z: number): boolean {
    for (const site of sitesOfFeatures()) {
      if (Math.hypot(site.x - x, site.z - z) > site.extent + OCCUPANT_REACH + 6) continue;
      const point = occupiedCache.get(site.key);
      if (point) return true;
    }
    return false;
  }

  /** The nearest spot to open ground (x, z) with room for a body, rings out to NUDGE metres, or
   *  null - a point that fell on a tree moves off it rather than going. */
  function roomNear(x: number, z: number): { x: number; z: number } | null {
    if (roomAt(x, z)) return { x, z };
    for (let r = NUDGE_STEP; r <= NUDGE; r += NUDGE_STEP) {
      const around = Math.ceil((2 * Math.PI * r) / NUDGE_STEP);
      for (let k = 0; k < around; k++) {
        const angle = (k / around) * Math.PI * 2;
        const sx = x + Math.sin(angle) * r;
        const sz = z + Math.cos(angle) * r;
        if (open(sx, sz)) return { x: sx, z: sz };
      }
    }
    return null;
  }

  /** A spot within `spread` of (x, z) that is open, tried a few times; the point itself failing that. */
  function spotNear(x: number, z: number, spread: number, random: () => number): { x: number; z: number } {
    for (let tries = 0; tries < 6; tries++) {
      const angle = random() * Math.PI * 2;
      const r = spread * Math.sqrt(random());
      const sx = x + Math.sin(angle) * r;
      const sz = z + Math.cos(angle) * r;
      if (open(sx, sz)) return { x: sx, z: sz };
    }
    return { x, z };
  }

  /**
   * A spot for the `k`th of `n` spread between `inner` and `outer` metres of a middle: in its own share
   * of that ground - shares of equal area, a golden angle apart from `turn`, so the density is even -
   * looking wider the longer nothing there will do. At least OCCUPANT_APART from those `taken`, and
   * added to them. Null when nowhere will do.
   */
  function shareSpot(middle: { x: number; z: number }, inner: number, outer: number, k: number, n: number, turn: number, random: () => number, taken: { x: number; z: number }[], fits: (x: number, z: number, tries: number) => boolean): { x: number; z: number } | null {
    const r = Math.sqrt(inner * inner + ((k + 0.5) / Math.max(1, n)) * (outer * outer - inner * inner));
    const angle = turn + k * GOLDEN_ANGLE;
    for (let tries = 0; tries < 60; tries++) {
      const a = random() * Math.PI * 2;
      const off = (3 + tries * 0.5) * Math.sqrt(random());
      const x = middle.x + Math.sin(angle) * r + Math.sin(a) * off;
      const z = middle.z + Math.cos(angle) * r + Math.cos(a) * off;
      const from = Math.hypot(x - middle.x, z - middle.z);
      if (from > outer || from < inner) continue;
      if (taken.some((t) => Math.hypot(t.x - x, t.z - z) < OCCUPANT_APART) || !fits(x, z, tries)) continue;
      taken.push({ x, z });
      return { x, z };
    }
    return null;
  }

  /** Which water a point is beside, of those with a mix, nearest first: the river (its own gap), a
   *  lake or the sea (looked for on rings round it). */
  const waterside = config.waterside;
  const lakeOrSeaReach = Math.max(waterside.lake?.within ?? 0, waterside.shore?.within ?? 0);
  function besideWater(x: number, z: number, riverGap: number): WatersideMix | null {
    let found: { mix: WatersideMix; d: number } | null = waterside.river && riverGap <= waterside.river.within ? { mix: waterside.river, d: riverGap } : null;
    for (let r = WATER_STEP; r <= lakeOrSeaReach && (!found || r < found.d); r += WATER_STEP) {
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const s = world.sampleTerrain(x + Math.sin(a) * r, z + Math.cos(a) * r);
        const mix = s.lakeFactor > 0.05 ? waterside.lake : !s.isLand || s.height < SEA_LEVEL ? waterside.shore : null;
        if (mix && r <= mix.within) return mix;
      }
    }
    return found?.mix ?? null;
  }

  /** A kind from a waterside mix, for a point in `biome`: an entry fitting the biome by weight, its
   *  variant fitting the biome else its first. Null when none fits. */
  function watersideKind(mix: WatersideMix, biome: string, random: () => number): CreatureKind | null {
    const fits = mix.kinds.filter((k) => !k.habitat || k.habitat.has(biome));
    if (fits.length === 0) return null;
    const entry = fits[pickWeighted(fits, random)];
    const kinds = entry.kinds.map((id) => rules.kinds.get(id)!);
    return kinds.find((k) => k.habitat.has(biome)) ?? kinds[0];
  }

  function pickWeighted(list: { weight: number }[], random: () => number): number {
    const total = list.reduce((sum, e) => sum + e.weight, 0);
    let r = random() * total;
    for (let i = 0; i < list.length - 1; i++) {
      if (r < list[i].weight) return i;
      r -= list[i].weight;
    }
    return list.length - 1;
  }

  /** A cell's stream of rolls, and the place it rolls first - before a point there moves for room. */
  function rolls(i: number, j: number): { key: string; random: () => number; jitteredX: number; jitteredZ: number } {
    const key = `${dimension}/s/${i},${j}`;
    const random = mulberry32(deriveSeed(world.seed, hashString(key)));
    const jitteredX = (i + 0.5 + (random() - 0.5) * 0.8) * spacing;
    const jitteredZ = (j + 0.5 + (random() - 0.5) * 0.8) * spacing;
    return { key, random, jitteredX, jitteredZ };
  }

  function make(i: number, j: number): SpawnPoint | null {
    const { key, random, jitteredX, jitteredZ } = rolls(i, j);
    if (random() < config.emptyChance) return null;
    if (keepOut.some((p) => Math.hypot(jitteredX - p.x, jitteredZ - p.z) < config.safeRadius)) return null;
    if (!ground(jitteredX, jitteredZ)) return null;
    const room = roomNear(jitteredX, jitteredZ);
    if (!room) return null;
    const { x, z } = room;
    // Not a ledge in a cliff or a hollow walled in: a body there can walk off into the country.
    if (terrain && !terrain.reachable(x, z)) return null;
    const zone = zones[world.sampleTerrain(x, z).primaryAreaId];
    if (!zone || zone.roster.length === 0) return null;
    const band = zone.levelsAt(x, z);
    const levelFor = (offset: number): number => Math.max(1, rollRange(band, random) + offset);
    const members: SpawnMember[] = [];
    const add = (kind: CreatureKind, level: number, name: string, home: { x: number; z: number }, spread: number, wander: number, respawn: [number, number]): void => {
      members.push({ key: `${key}/${members.length}`, kind, level, name, homeX: home.x, homeZ: home.z, spread, wander, respawn });
    };

    if (zone.camps.length > 0 && random() < config.campChance) {
      const camp = zone.camps[pickWeighted(zone.camps, random)].camp;
      // Who there is, counted first: the ground is shared out among those not in the middle.
      const roster = camp.members.flatMap((member) => {
        // A member naming a species takes the variant whose habitat fits the zone, else the first.
        const kinds = member.kinds.map((id) => rules.kinds.get(id)!);
        const kind = kinds.find((k) => k.habitat.has(zone.biome)) ?? kinds[0];
        return Array.from({ length: rollRange(member.count, random) }, () => ({ member, kind }));
      });
      const spread = roster.filter((r) => !r.member.centre).length;
      const turn = random() * Math.PI * 2;
      const taken = roster.some((r) => r.member.centre) ? [{ x, z }] : [];
      let share = 0;
      for (const { member, kind } of roster) {
        const home = member.centre ? { x, z } : shareSpot({ x, z }, 0, camp.radius + OCCUPANT_REACH, share++, spread, turn, random, taken, open);
        if (home) add(kind, levelFor(kind.levelOffset + member.levelOffset), member.name, home, camp.radius, camp.wander, camp.respawn);
      }
      return members.length > 0 ? { key, x, z, zone: zone.id, camp, members } : null;
    }

    // Beside a river, a lake or the sea, a share of the points draw from that water's mix instead (its
    // own stream of rolls, so the rest of the point's rolls stay as they were).
    const sample = world.sampleTerrain(x, z);
    const mix = besideWater(x, z, sample.riverGap);
    const water = mulberry32(deriveSeed(world.seed, hashString(`${key}/water`)));
    const fromWater = mix && water() < mix.share ? watersideKind(mix, zone.biome, water) : null;
    const rolled = zone.roster[pickWeighted(zone.roster, random)].kind;
    const kind = fromWater ?? rolled;
    const { single, pair, group } = config.groups;
    const shape = pickWeighted([{ weight: single }, { weight: pair }, { weight: group }], random);
    const count = shape === 0 ? 1 : shape === 1 ? 2 : rollRange(kind.group.size, random);
    // A group stands together at one level, give or take one.
    const level = levelFor(kind.levelOffset);
    for (let m = 0; m < count; m++) {
      const home = m === 0 ? { x, z } : spotNear(x, z, kind.group.spread, random);
      add(kind, Math.max(1, level + (m === 0 ? 0 : Math.floor(random() * 3) - 1)), "", home, Math.max(kind.group.spread, 4), kind.wander, kind.respawn);
    }
    return { key, x, z, zone: zone.id, camp: null, members };
  }

  /** The places features' occupants stand round: each occupied feature kind's features - a compound's
   *  yard, a quarry's floor, the ground before a cave mouth - found once. */
  let featureSites: OccupiedSite[] | null = null;
  function sitesOfFeatures(): OccupiedSite[] {
    if (featureSites) return featureSites;
    const occupied = rules.featureOccupants;
    const list: OccupiedSite[] = [];
    for (const layout of world.compoundLayouts) {
      const feature = world.features[layout.featureId];
      if (!feature || !occupied.has(feature.kind.id)) continue;
      list.push({ kind: feature.kind.id, site: feature.id, siteName: feature.name ?? "", x: layout.yard.x, z: layout.yard.z, radius: layout.yard.radius, extent: Math.max(layout.yard.radius, ...layout.buildings.map((b) => Math.hypot(b.x - layout.yard.x, b.z - layout.yard.z))), key: `${dimension}/f/${feature.id}` });
    }
    for (const feature of world.features) {
      if (!feature.quarry || !occupied.has(feature.kind.id)) continue;
      const q = feature.quarry;
      list.push({ kind: feature.kind.id, site: feature.id, siteName: feature.name ?? "", x: q.x, z: q.z, radius: Math.min(q.halfLength, q.halfWidth), extent: Math.min(q.halfLength, q.halfWidth), key: `${dimension}/f/${feature.id}` });
    }
    if (occupied.has("caveMouth")) {
      world.caveMouths.forEach((m, i) => {
        if (m.style && m.style !== "cave") return;
        list.push({ kind: "caveMouth", site: i, siteName: "", x: m.x - m.ux * MOUTH_OUT, z: m.z - m.uz * MOUTH_OUT, radius: MOUTH_ROUND, extent: MOUTH_ROUND, key: `${dimension}/f/cave${i}` });
      });
    }
    return (featureSites = list);
  }

  /** Whether an occupant may stand at (x, z): dry land off the water, near level, with room for a
   *  body and a way off - the yard's own ground is theirs. */
  function occupantGround(x: number, z: number, steepest = OCCUPANT_GRADE): boolean {
    const s = world.sampleTerrain(x, z);
    if (!s.isLand || s.height < SEA_LEVEL + SHORE_HEIGHT || s.lakeFactor > 0.05 || s.riverGap < 4) return false;
    if ((terrain ? terrain.grade(x, z, GRADE_REACH) : slope(x, z, s.height)) > steepest) return false;
    if (world.buildingAt(x, s.height + 1, z)) return false;
    return roomAt(x, z) && (!terrain || terrain.reachable(x, z));
  }

  /** A feature's occupants, rolled from its site's key: whether it holds any, which group (of those
   *  fitting its biome), and each member on its own level spot, apart. Null when it holds none. */
  function occupy(site: OccupiedSite): SpawnPoint | null {
    const occupants = rules.featureOccupants.get(site.kind);
    if (!occupants) return null;
    const random = mulberry32(deriveSeed(world.seed, hashString(site.key)));
    if (random() >= occupants.chance) return null;
    const zone = zones[world.sampleTerrain(site.x, site.z).primaryAreaId];
    if (!zone) return null;
    const groups = occupants.groups.filter((g) => !g.habitat || g.habitat.has(zone.biome));
    if (groups.length === 0) return null;
    const group: OccupantGroup = groups[pickWeighted(groups, random)];
    const camp = group.camp;
    const scale = Math.min(YARD_SCALE[1], Math.max(YARD_SCALE[0], site.radius / camp.radius));
    const band = zone.levelsAt(site.x, site.z);
    const taken: { x: number; z: number }[] = [];
    // First the spot for someone in trouble, so the occupants keep off it: nearest the middle (or
    // along the yard's edge) that is level, dry and has room.
    let anchor: { x: number; z: number } | null = null;
    for (let tries = 0; tries < 40 && !anchor; tries++) {
      const r = occupants.anchor === "edge" ? site.radius * (0.7 + random() * 0.2) : tries === 0 ? 0 : Math.min(site.radius * 0.6, 1 + tries * 0.4);
      const a = random() * Math.PI * 2;
      const px = site.x + Math.sin(a) * r, pz = site.z + Math.cos(a) * r;
      if (occupantGround(px, pz, tries < 25 ? OCCUPANT_GRADE : config.maxSlope)) anchor = { x: px, z: pz };
    }
    if (anchor) taken.push(anchor);
    // Who there is, counted first: the ground is shared out among them.
    const roster: { member: (typeof camp.members)[number]; kind: CreatureKind }[] = [];
    for (const member of camp.members) {
      const kinds = member.kinds.map((id) => rules.kinds.get(id)!);
      const kind = kinds.find((k) => k.habitat.has(zone.biome)) ?? kinds[0];
      if (!kind) continue;
      const rolled = rollRange(member.count, random);
      const n = member.centre ? rolled : Math.max(rolled > 0 ? 1 : 0, Math.round(rolled * scale));
      for (let m = 0; m < n; m++) roster.push({ member, kind });
    }
    // The whole feature and OCCUPANT_REACH round it - for a group standing outside the yard, only
    // what is outside it.
    const outer = site.extent + OCCUPANT_REACH;
    const inner = group.at === "yard" ? 0 : group.at === "edge" ? site.radius * 0.7 : site.radius;
    const spread = roster.filter((r) => !r.member.centre).length;
    const turn = random() * Math.PI * 2;
    let share = 0;
    // In the yard, level ground first; past half the tries, and anywhere round it (the banks of a
    // levelled yard, a hillside before a cave), any a creature may stand on.
    const fits = (px: number, pz: number, tries: number): boolean => {
      const inYard = Math.hypot(px - site.x, pz - site.z) <= site.radius;
      return occupantGround(px, pz, inYard && tries < 30 ? OCCUPANT_GRADE : config.maxSlope);
    };
    /** A spot for one member: its feature's middle for one that stands there, else one in its own
     *  share of the ground. */
    const spotFor = (centre: boolean): { x: number; z: number } | null => {
      if (!centre) return shareSpot(site, inner, outer, share++, spread, turn, random, taken, fits);
      for (let tries = 0; tries < 60; tries++) {
        const a = random() * Math.PI * 2;
        const r = tries === 0 ? 0 : Math.min(site.radius, 1 + tries * 0.5);
        const px = site.x + Math.sin(a) * r;
        const pz = site.z + Math.cos(a) * r;
        if (taken.some((t) => Math.hypot(t.x - px, t.z - pz) < OCCUPANT_APART) || !fits(px, pz, tries)) continue;
        taken.push({ x: px, z: pz });
        return { x: px, z: pz };
      }
      return null;
    };
    // Those of the middle take their places first; the rest keep off them.
    const homes = new Array<{ x: number; z: number } | null>(roster.length).fill(null);
    for (const centre of [true, false]) {
      roster.forEach((r, i) => {
        if (r.member.centre === centre) homes[i] = spotFor(centre);
      });
    }
    const members: SpawnMember[] = [];
    roster.forEach(({ member, kind }, i) => {
      const home = homes[i];
      if (!home) return;
      const level = Math.max(1, rollRange(band, random) + kind.levelOffset + member.levelOffset);
      members.push({ key: `${site.key}/${members.length}`, kind, level, name: member.name, homeX: home.x, homeZ: home.z, spread: Math.max(4, site.radius * 0.5), wander: camp.wander, respawn: camp.respawn });
    });
    if (members.length === 0) return null;
    return {
      key: site.key,
      x: site.x,
      z: site.z,
      zone: zone.id,
      camp,
      members,
      feature: { kind: site.kind, site: site.site, siteName: site.siteName, group: group.id, name: group.name, anchor },
    };
  }
  const occupiedCache = new Map<string, SpawnPoint | null>();

  return {
    zones,
    open,
    near(x, z, radius) {
      const out: SpawnPoint[] = [];
      for (const site of sitesOfFeatures()) {
        if (Math.hypot(site.x - x, site.z - z) > radius) continue;
        let point = occupiedCache.get(site.key);
        if (point === undefined) occupiedCache.set(site.key, (point = occupy(site)));
        if (point) out.push(point);
      }
      // A point lies within 0.4 spacing of its lattice cell's middle.
      const reach = radius + spacing;
      for (let i = Math.floor((x - reach) / spacing); i <= Math.floor((x + reach) / spacing); i++) {
        for (let j = Math.floor((z - reach) / spacing); j <= Math.floor((z + reach) / spacing); j++) {
          const id = `${i},${j}`;
          let point = cache.get(id);
          if (point === undefined) {
            // Too far for the point to be near even once moved for room: left unmade for now, since
            // making one looks for trees round it.
            const { jitteredX, jitteredZ } = rolls(i, j);
            if (Math.hypot(jitteredX - x, jitteredZ - z) > radius + NUDGE) continue;
            point = make(i, j);
            cache.set(id, point);
          }
          if (point && Math.hypot(point.x - x, point.z - z) <= radius) out.push(point);
        }
      }
      return out;
    },
  };
}

/** A spot for a member coming back: within its spread of its point, from a stream of its key and
 *  how many times it has come back (see CREATURES.md, *Death, corpses and respawn*). */
export function respawnSpot(point: SpawnPoint, member: SpawnMember, counter: number, isOpen?: (x: number, z: number) => boolean): { x: number; z: number } {
  // A camp's or a feature's members come back each to its own spot, so they stay spread out.
  if (point.camp || point.feature) return { x: member.homeX, z: member.homeZ };
  const random = mulberry32(deriveSeed(hashString(member.key), counter + 1));
  for (let tries = 0; tries < 6; tries++) {
    const angle = random() * Math.PI * 2;
    const r = member.spread * Math.sqrt(random());
    const x = point.x + Math.sin(angle) * r;
    const z = point.z + Math.cos(angle) * r;
    if (!isOpen || isOpen(x, z)) return { x, z };
  }
  return { x: member.homeX, z: member.homeZ };
}
