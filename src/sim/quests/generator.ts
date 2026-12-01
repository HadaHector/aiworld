import type { NpcRoleDef } from "../rules/npcRules";
import { deriveSeed, mulberry32 } from "../../world/rng";
import { hashString } from "../../world/content/dimensions";
import type { SettlementLayout } from "../../world/settlements/settlementLayout";
import type { SettlementSite } from "../../world/settlements/settlementSites";
import type { QuestPlaceDef } from "../../world/features/featureTypes";
import type { Text } from "../text";
import type { GameRules } from "../rules/gameRules";
import type { ItemRules } from "../rules/itemRules";
import { addPerson, type Cast, type CastInput, type CastNpc } from "../npcs/cast";
import type { ItemLook, NamedCreature, Objective, QuestDef } from "./quest";
import { fillText } from "../text";
import type { CreatureNeed, LineCondition, PlaceNeed, Pool, QuestPlotDef, QuestSegmentDef } from "./plots";
import { composeChain, themeFits } from "./chains";

/**
 * The quest generator (QUESTS.md, *The generator*): a settlement's quests, put together from the
 * packs' plots and parts and what is around it - its people and their relations, its zone's
 * creatures and level, the places near it and what they offer, the road to the next settlement. A
 * pure function of the seed, the settlement and its context, worked out with its cast; the quest
 * people it needs are added to the cast as it goes.
 */

/** A creature kind of the zone: what the quests can ask to hunt. */
export interface ContextCreature {
  id: string;
  name: string;
  /** Added to the zone's band for its level (CREATURES.md). */
  levelOffset: number;
  hostility: string;
  family: string;
  /** What it is like (CREATURES.md): "furred", "venomous". */
  tags: readonly string[];
}

/** A place near the settlement that quests can use. */
export interface ContextPlace {
  name: string;
  x: number;
  z: number;
  radius: number;
  quest: QuestPlaceDef;
  /** The props standing there (a compound's): what a person made there may work at (NpcRoleDef.workAt). */
  props?: { id: string; x: number; z: number; reach: number }[];
  /** False for a place outside the settlement's zone: a quest goes there now and then (`zones.outside`). */
  inZone?: boolean;
  /** Its feature kind's id: which givers it has (the rules' `featureGivers`, `troubleGivers`). */
  kind?: string;
  /** Who holds it, if creatures do (CREATURES.md, *Feature occupants*): its giver is then someone in trouble among them. */
  held?: HeldPlace;
}

/** A feature held by creatures (CREATURES.md, *Feature occupants*): what they are, their level, their spot, and
 *  where a person in trouble among them stands (null: nowhere fit). */
export interface HeldPlace {
  creature: ContextCreature;
  level: number;
  x: number;
  z: number;
  anchor: { x: number; z: number } | null;
  /** The group's name: "Bandits", "The Restless Dead". */
  name: string;
}

/** A person who works at a prop stands this far off its edge, on its side toward the place's middle. */
const WORK_STAND_OFF = 0.7;

/** Where a person of `role` made at `place` stands to work: before the work prop nearest the place's
 *  middle - of the first kind in its list the place has - looking at it; or null when it works at
 *  none there. */
function workSpot(role: NpcRoleDef, place: ContextPlace): { x: number; z: number; look: { x: number; z: number } } | null {
  const id = role.workAt.find((w) => place.props?.some((p) => p.id === w));
  const props = (place.props ?? []).filter((p) => p.id === id);
  if (props.length === 0) return null;
  const prop = props.reduce((a, b) => (Math.hypot(b.x - place.x, b.z - place.z) < Math.hypot(a.x - place.x, a.z - place.z) ? b : a));
  const dx = place.x - prop.x;
  const dz = place.z - prop.z;
  const length = Math.hypot(dx, dz) || 1;
  const off = prop.reach + WORK_STAND_OFF;
  return { x: prop.x + (dx / length) * off, z: prop.z + (dz / length) * off, look: { x: prop.x, z: prop.z } };
}

/** A spawn point near the settlement: what stands guard over a gathering, or a hunting ground. */
export interface QuestGuard {
  x: number;
  z: number;
  /** Its creatures' level (the highest of them). */
  level: number;
  /** The kinds standing there. */
  kinds: readonly string[];
  /** Whether any of them is hostile: only those guard a gathering. */
  hostile: boolean;
}

/** Another settlement down the road. */
export interface ContextSettlement {
  name: string;
  distance: number;
  /** Its reeve (or anyone out), to be sent to. */
  npc: CastNpc | null;
}

/**
 * What the world's quests have used so far, shared by every settlement's generation as a dimension
 * loads, in `questOrder`: how many quests use each place, object and creature kind, and where the
 * objectives lie. What the generator weighs by (QUESTS.md, *Weighting*).
 */
export interface WorldQuestState {
  /** Uses by key: "place:x,z", "object:x,z/name", "kind:zone/kind". */
  uses: Map<string, number>;
  /** Where each objective so far lies: a place for gathering and going, the settlement for hunting. */
  anchors: { x: number; z: number }[];
  /** This dimension's number among the dimensions, for the rolls of quest lines' items (`bindFor`). */
  dimension: number;
  /** The names quest items have taken, by "type/name": a line tries another pattern than one in use. */
  itemNames: Set<string>;
}

/** What a quest line's roll is made of: 6 bits of dimension, 16 of settlement, 10 of the line's index in it, with 1 added so it is not 0. */
const BIND_DIMENSIONS = 1 << 6;
const BIND_SITES = 1 << 16;
const BIND_LINES = (1 << 10) - 1;

/**
 * The roll of a quest line's items - their technical identity (QUESTS.md, *Quest items*) - made of
 * where the line is: its dimension's number, its settlement, and the index of its first quest there
 * (the `n` of `q:<dimension>/<site>/<n>`). No two lines can have the same, with nothing to look up,
 * and it does not change when a quest elsewhere does. Never 0. Fails loudly if a number outgrows its bits.
 */
export function bindFor(dimension: number, site: number, index: number): number {
  if (!(dimension >= 0 && dimension < BIND_DIMENSIONS && site >= 0 && site < BIND_SITES && index >= 0 && index < BIND_LINES)) {
    throw new Error(`a quest line's items cannot be told apart: dimension ${dimension} (of ${BIND_DIMENSIONS}), settlement ${site} (of ${BIND_SITES}), quest ${index} (of ${BIND_LINES}) are too many`);
  }
  return ((dimension << 26) | (site << 10) | (index + 1)) >>> 0;
}

export const createWorldQuestState = (dimension = 0): WorldQuestState => ({ uses: new Map(), anchors: [], dimension, itemNames: new Set() });

export interface GeneratorInput {
  cast: Cast;
  castInput: Pick<CastInput, "seed" | "dimension" | "site" | "layout" | "voices" | "rules">;
  site: SettlementSite;
  layout: SettlementLayout;
  zone: string;
  levels: [number, number];
  creatures: ContextCreature[];
  places: ContextPlace[];
  others: ContextSettlement[];
  /** The starting place's intro plots, in order, for a starting settlement (NPCS.md). */
  intro: string[];
  folk: string;
  rules: GameRules;
  items: ItemRules | null;
  /** What earlier settlements' quests have used; this one's are added as they are made. */
  world: WorldQuestState;
  /** The spawn points within `radius` of a point (QUESTS.md, *Ground objects*, *Levels*): the hostile
   *  ones guard a gathering, and each is a hunting ground for its kinds. None given: every place is
   *  unguarded, and hunts have no ground. */
  guards?: (x: number, z: number, radius: number) => QuestGuard[];
  /** The level band at a point - its cell's, where levels go by cell - which sets the level of a quest
   *  that sends you there (QUESTS.md, *Levels*). `levels` is then the whole zone's band. */
  levelAt?: (x: number, z: number) => [number, number];
  /** How many settlements share the zone: its quests per level are split among them. */
  zoneSettlements?: number;
  /** Lived-in places this settlement looks after (QUESTS.md, *Givers at features*): each gets a giver of its
   *  own, of the rules' `featureGivers` for its kind, whose quests start from there. */
  hubs?: ContextPlace[];
}

type Rng = () => number;
const pick = <T>(rng: Rng, list: readonly T[]): T => list[Math.floor(rng() * list.length) % list.length];
const between = (rng: Rng, [lo, hi]: readonly [number, number]): number => lo + Math.floor(rng() * (hi - lo + 1));

/** A gathering's area: this much wider than its place when nothing guards it, so it is not all picked up in passing;
 *  among guards, round the place and the guards both, this much over half the way between them. */
const GATHER_PLACE_FACTOR = 1.5;
const GATHER_GUARD_MARGIN = 15;
/** A share of quests by kind is smoothed as if this many had been drawn at the target already. */
const MIX_SMOOTHING = 3;
const GENERATOR_SALT = 31_337;
const ORDER_SALT = 41_011;

/**
 * The order a dimension's settlements' quests are made in, all together as it loads (QUESTS.md,
 * *The generator*): shuffled by the seed, so no settlement always gets the first pick of what the
 * world has, and the same whatever order the settlements are listed in.
 */
export function questOrder(seed: number, dimension: string, siteIds: readonly number[]): number[] {
  const key = (id: number): number => deriveSeed(seed, ORDER_SALT + hashString(dimension) * 17 + id);
  return [...siteIds].sort((a, b) => key(a) - key(b) || a - b);
}

/** `[this|that|]`: one of the alternatives is said, one of them perhaps nothing. */
const ALTERNATIVES = /\[([^\[\]|]*(?:\|[^\[\]|]*)+)\]/g;
const vary = (rng: Rng, text: string): string => text.replace(ALTERNATIVES, (_, inner: string) => pick(rng, inner.split("|")));
const tidy = (text: string): string => text.replace(/ {2,}/g, " ").replace(/ ([.,!?;:])/g, "$1").trim();

/** Who is speaking, and what the quest is about: what a line's `when` is held against. */
interface LineContext {
  mood: string;
  role: string;
  sex: string;
  age: string;
  place: readonly string[];
  object: readonly string[];
  creature: readonly string[];
  tags: readonly string[];
  tier: string;
}

function matches(when: LineCondition | null, ctx: LineContext): boolean {
  if (!when) return true;
  for (const key of Object.keys(when) as (keyof LineCondition)[]) {
    const want = when[key]!;
    const have = ctx[key];
    if (!want.some((w) => (typeof have === "string" ? have === w : have.includes(w)))) return false;
  }
  return true;
}

export function generateQuests(input: GeneratorInput): QuestDef[] {
  const { cast, rules, site, layout } = input;
  const q = rules.quests;
  const rng = mulberry32(deriveSeed(input.castInput.seed, GENERATOR_SALT + hashString(input.castInput.dimension) * 17 + site.id));
  const quests: QuestDef[] = [];
  const out = cast.npcs.filter((n) => n.out);
  const roleOf = (id: string | null) => (id === null ? undefined : rules.npcs.roles[rules.npcs.roleIndex.get(id) ?? -1]);
  /** How many quest lines each NPC gives: no more than two each. */
  const lines = new Map<number, number>();
  const usedPlots = new Set<string>();
  /** Sentences already said in this settlement's quests: a line is drawn fresh where one is left. */
  const usedLines = new Set<string>();
  /** A quest's level: the middle of the zone's band, and for a quest about creatures, as they stand -
   *  the band's middle plus their kind's offset, so a quest is never far below what it sends you to fight. */
  const level = (beast: ContextCreature | null): number => Math.round((input.levels[0] + input.levels[1]) / 2) + (beast?.levelOffset ?? 0);
  /** The level of a point: the low end of its band (its cell's, or the zone's) - an errand there, or the
   *  intro at the start, is for one just arrived; creatures set a hunt's and a gathering's own level. */
  const levelHere = (x: number, z: number): number => Math.max(1, (input.levelAt?.(x, z) ?? input.levels)[0]);
  const homeLevel = levelHere(site.x, site.z);
  // --- the level spread (QUESTS.md, *Levels*): each plot aims at the zone's least-served level ---
  const levelKey = (lvl: number): string => `level:${site.areaId}/${lvl}`;
  /** The level a plot aims at: of the zone's band, the one its quests so far serve least (ties by the draw). */
  const aimLevel = (local: Rng): number => {
    const [lo, hi] = input.levels;
    let best = lo;
    let bestN = Infinity;
    for (let lvl = Math.max(1, lo); lvl <= hi; lvl++) {
      const n = (world.uses.get(levelKey(lvl)) ?? 0) + local() * 0.5;
      if (n < bestN) {
        bestN = n;
        best = lvl;
      }
    }
    return best;
  };
  /** How well a level fits the one aimed at: 1 on it, half at `fit` levels off. */
  const levelFit = (lvl: number, aim: number): number => 1 / (1 + ((lvl - aim) / q.levelSpread.fit) ** 2);
  /** Every spawn point within reach, asked once: hunting grounds and guards. */
  let points: QuestGuard[] | null = null;
  const pointsNear = (): QuestGuard[] => (points ??= input.guards ? input.guards(site.x, site.z, q.reach) : []);
  const plural = (name: string): string => {
    const words = name.split(" ");
    const last = words[words.length - 1];
    return [...words.slice(0, -1), q.plurals[last] ?? `${last}s`].join(" ");
  };
  // The fields outside the settlement: a place every settlement has.
  const gate = layout.gates[0];
  const fieldsAt = gate ? { x: layout.x + (gate.x - layout.x) * 1.6, z: layout.z + (gate.z - layout.z) * 1.6 } : { x: layout.x + layout.radius * 1.5, z: layout.z };
  const places: ContextPlace[] = [...input.places, { name: site.name, ...fieldsAt, radius: 25, quest: { tags: ["fields", "open"], objects: q.fields.objects, people: [], text: q.fields.text } }];

  const creatureFits = (need: CreatureNeed | null) => (c: ContextCreature): boolean =>
    !need || ((!need.hostility || need.hostility.includes(c.hostility)) && (!need.family || need.family.includes(c.family)) && (!need.tags || need.tags.every((t) => c.tags.includes(t))) && (!need.species || need.species.includes(c.id.split(".")[0])));
  /** An object of a place that a need allows: it has all the tags asked and none that are shut out. */
  const objectFits = (need: PlaceNeed) => (o: { tags: readonly string[] }): boolean => (need.objects ?? []).every((t) => o.tags.includes(t)) && !need.not.some((t) => o.tags.includes(t));
  const placeFits = (need: PlaceNeed | null) => (p: ContextPlace): boolean => !need || (need.tags.every((t) => p.quest.tags.includes(t)) && (need.objects === null || p.quest.objects.some(objectFits(need))));

  // --- weights (QUESTS.md, *Weighting*) ---
  const wt = q.weighting;
  const world = input.world;
  /** Uses in this settlement, by the same keys as the world's. */
  const here = new Map<string, number>();
  const placeKey = (p: { x: number; z: number }): string => `place:${Math.round(p.x)},${Math.round(p.z)}`;
  const objectKey = (p: ContextPlace, name: string): string => `object:${Math.round(p.x)},${Math.round(p.z)}/${name}`;
  const kindKey = (c: ContextCreature): string => `kind:${site.areaId}/${c.id}`;
  const reuse = (key: string, k: { here: number; elsewhere: number }): number => {
    const mine = here.get(key) ?? 0;
    return 1 / (1 + k.here * mine + k.elsewhere * ((world.uses.get(key) ?? 0) - mine));
  };
  const crowded = (p: { x: number; z: number }): number => world.anchors.reduce((n, a) => n + (Math.hypot(a.x - p.x, a.z - p.z) <= wt.crowding.radius ? 1 : 0), 0);
  /** How likely a place is: near, little used, and not crowded with objectives. */
  const placeScore = (p: ContextPlace, from: { x: number; z: number } = site): number => (1 / (1 + (Math.hypot(p.x - from.x, p.z - from.z) / wt.distance) ** 2)) * reuse(placeKey(p), wt.reuse) * (1 / (1 + wt.crowding.each * crowded(p)));
  const kindScore = (c: ContextCreature): number => reuse(kindKey(c), wt.kind);
  // --- guards (QUESTS.md, *Ground objects*): gathering goes where hostile creatures are ---
  const guardCache = new Map<string, QuestGuard[]>();
  /** The hostile spawn points by a place, within the rules' reach and of about the zone's levels. */
  const guardsOf = (p: ContextPlace): QuestGuard[] => {
    const key = placeKey(p);
    if (!guardCache.has(key)) {
      const g = q.guards;
      const near = input.guards && g.reach > 0 ? input.guards(p.x, p.z, p.radius + g.reach) : [];
      guardCache.set(key, near.filter((x) => x.hostile && x.level >= input.levels[0] - g.levels && x.level <= input.levels[1] + g.levels));
    }
    return guardCache.get(key)!;
  };
  /** A place's guard for a gathering aimed at a level (none aimed: the nearest); null if none. */
  const guardOf = (p: ContextPlace, aim: number | null = null): QuestGuard | null => {
    const list = guardsOf(p);
    if (list.length === 0) return null;
    const score = (x: QuestGuard): number => (aim === null ? 1 : levelFit(x.level, aim)) / (1 + Math.hypot(x.x - p.x, x.z - p.z) / 100);
    return list.reduce((a, b) => (score(b) > score(a) ? b : a));
  };
  const gathers = (plot: QuestPlotDef): boolean => plot.quests.some((pq) => pq.parts.some((ref) => rules.quests.parts.get(ref.part)?.kind === "gather"));
  /** A place for a plot: by the weights, by its zone, for a gathering by whether creatures guard it, and,
   *  aimed at a level, by how near the place's level (or its guards') is to it. */
  const placeScoreFor = (plot: QuestPlotDef, aim: number | null = null, from: { x: number; z: number } = site) => (p: ContextPlace): number => {
    const guard = gathers(plot) ? guardOf(p, aim) : null;
    const here = guard ? guard.level : levelHere(p.x, p.z);
    return placeScore(p, from) * (p.inZone === false ? q.levelSpread.outside : 1) * (gathers(plot) && !guard ? q.guards.unguarded : 1) * (aim === null ? 1 : levelFit(here, aim));
  };
  // --- the mix (QUESTS.md, *The mix*): hunts, gatherings and errands in the rules' shares, over the world's drawn quests (not the intro) ---
  type MixKind = "hunt" | "gather" | "errand";
  const MIX_KINDS: readonly MixKind[] = ["hunt", "gather", "errand"];
  const partsKind = (kinds: readonly string[]): MixKind => (kinds.some((k) => k === "kill" || k === "loot" || k === "drop" || k === "use") ? "hunt" : kinds.includes("gather") ? "gather" : "errand");
  const plotKinds = (plot: QuestPlotDef): MixKind[] => plot.quests.map((pq) => partsKind(pq.parts.map((ref) => rules.quests.parts.get(ref.part)?.kind ?? "")));
  /** How much a plot is wanted for the mix: for each of its quests, by how far under its share its kind is so far -
   *  so a chain growing by a quest is weighed by that quest's kind. */
  const mixScore = (plot: QuestPlotDef): number => {
    const m = q.mix;
    if (m.pull <= 0) return 1;
    const total = MIX_KINDS.reduce((sum, k) => sum + m[k], 0) || 1;
    const drawn = MIX_KINDS.reduce((sum, k) => sum + (world.uses.get(`mix:${k}`) ?? 0), 0);
    return plotKinds(plot).reduce((f, k) => {
      const target = m[k] / total;
      const share = ((world.uses.get(`mix:${k}`) ?? 0) + target * MIX_SMOOTHING) / (drawn + MIX_SMOOTHING);
      return f * (target <= 0 ? 0 : (target / share) ** m.pull);
    }, 1);
  };
  /** One of a list by the score of each (evenly if all score nothing). */
  function pickBy<T>(rng: Rng, list: readonly T[], score: (item: T) => number): T {
    const weights = list.map(score);
    const total = weights.reduce((sum, w) => sum + w, 0);
    if (total <= 0) return pick(rng, list);
    let roll = rng() * total;
    return list.find((_, i) => (roll -= weights[i]) < 0) ?? list[list.length - 1];
  }
  /** Notes what a plot's quests used, for the ones drawn after (in this settlement and the world). */
  function record(place: ContextPlace | null, beast: ContextCreature | null, object: { name: string } | undefined, objectives: readonly Objective[]): void {
    const bump = (key: string): void => {
      here.set(key, (here.get(key) ?? 0) + 1);
      world.uses.set(key, (world.uses.get(key) ?? 0) + 1);
    };
    if (place) bump(placeKey(place));
    if (place && object) bump(objectKey(place, object.name));
    if (beast) bump(kindKey(beast));
    for (const o of objectives) {
      if (o.kind === "gather" || o.kind === "reach") world.anchors.push({ x: o.area.x, z: o.area.z });
      else if (o.kind === "kill" || o.kind === "loot" || o.kind === "drop" || o.kind === "use") world.anchors.push({ x: layout.x, z: layout.z });
    }
  }

  /** One line of a pool, by weight, among those that fit the speaker and the quest - its own and its
   *  voice banks' - and fresh if any is. The line's `[a|b]` alternatives are drawn. "" if none fits. */
  function pickLine(local: Rng, pool: Pool, ctx: LineContext): string {
    const all = [...pool.lines, ...pool.banks.flatMap((bank) => q.voices.get(bank) ?? [])];
    let fits = all.filter((l) => matches(l.when, ctx));
    if (fits.length === 0) fits = all.filter((l) => !l.when);
    const fresh = fits.filter((l) => l.text === "" || !usedLines.has(l.text));
    const from = fresh.length > 0 ? fresh : fits;
    if (from.length === 0) return "";
    let roll = local() * from.reduce((sum, l) => sum + l.weight, 0);
    const line = from.find((l) => (roll -= l.weight) < 0) ?? from[0];
    usedLines.add(line.text);
    return vary(local, line.text);
  }

  /** One plot drawn into quests, or null when the settlement cannot fill it. */
  function draw(plot: QuestPlotDef, after: string | null, hub: { npc: CastNpc; place: ContextPlace } | null = null): QuestDef[] | null {
    // A person in trouble's stories are about who holds their place: those creatures, there.
    const held = hub?.place.held;
    // Where its quests start from: a feature's giver's place, or the settlement.
    const from: { x: number; z: number } = hub ? hub.place : site;
    const local = mulberry32(deriveSeed(rng() * 4294967296, hashString(plot.id)));
    // The intro may ask anyone as often as it needs; other plots spread their givers.
    // A feature's giver gives any story; the settlement's, those of their roles.
    const givers = hub ? [hub.npc] : out.filter((n) => n.role !== null && plot.giver.includes(n.role) && (plot.intro || (lines.get(n.index) ?? 0) < q.levelSpread.giverLines));
    if (givers.length === 0) return null;
    const giver = pick(local, givers);
    const creature = held ? [held.creature].filter(creatureFits(plot.creatures)) : plot.creatures ? input.creatures.filter(creatureFits(plot.creatures)) : [];
    if ((plot.creatures || held) && creature.length === 0) return null;
    const beast = creature.length > 0 ? pickBy(local, creature, kindScore) : null;
    const placeList = held ? [hub!.place] : plot.place ? places.filter(placeFits(plot.place)) : [];
    if (plot.place && placeList.length === 0) return null;
    // The level it aims at (QUESTS.md, *Levels*): the intro the start's own; else the zone's least served.
    const aim = plot.intro ? homeLevel : aimLevel(local);
    const place = placeList.length > 0 ? pickBy(local, placeList, placeScoreFor(plot, aim, from)) : null;
    // A gathering goes among the place's guards, if it has any, and is at their level.
    const guard = held ? { x: held.x, z: held.z, level: held.level, kinds: [held.creature.id], hostile: true } : place && gathers(plot) ? guardOf(place, aim) : null;
    // A hunt's ground: a spawn point of the kind near the level aimed at (and near), whose level the hunt is.
    const grounds = held ? [{ x: held.x, z: held.z, level: held.level, kinds: [held.creature.id], hostile: true }] : beast ? pointsNear().filter((p) => p.kinds.includes(beast.id)) : [];
    const ground = grounds.length === 0 ? null : grounds.reduce((a, b) => {
      const score = (x: QuestGuard): number => levelFit(x.level, aim) / (1 + (Math.hypot(x.x - from.x, x.z - from.z) / wt.distance) ** 2);
      return score(b) > score(a) ? b : a;
    });
    const other = plot.road ? input.others.find((o) => o.npc) : undefined;
    if (plot.road && !other) return null;
    // Its people: the giver's relations first, then anyone of the roles, then someone made new.
    const people = new Map<string, CastNpc>([["giver", giver]]);
    if (other?.npc) people.set("road", other.npc);
    for (const [name, want] of Object.entries(plot.people)) {
      const taken = new Set([...people.values()].map((p) => p.index));
      if (want.gone) {
        // Someone who stays at home, spoken of and never met: a relative of the giver's if there is one.
        const home = cast.npcs.filter((n) => !n.out && !taken.has(n.index));
        const kin = giver.relations.map((r) => cast.npcs[r.to]).filter((n) => !n.out && !taken.has(n.index));
        const gone = kin.length > 0 ? pick(local, kin) : home.length > 0 ? pick(local, home) : undefined;
        if (!gone) return null;
        people.set(name, gone);
        continue;
      }
      const related = want.relation ? giver.relations.filter((r) => want.relation!.includes(r.call)).map((r) => cast.npcs[r.to]).filter((n) => n.out && !taken.has(n.index) && (want.roles.length === 0 || (n.role !== null && want.roles.includes(n.role)))) : [];
      const anyone = out.filter((n) => !taken.has(n.index) && n.role !== null && want.roles.includes(n.role));
      let person = related[0] ?? (anyone.length > 0 ? pick(local, anyone) : undefined);
      if (!person && want.make.length > 0) {
        const role = want.make.map(roleOf).find((r) => r && (!place || place.quest.people.length === 0 || place.quest.people.includes(r.id)));
        if (role) {
          const anywhere = place ? { x: place.x + (local() - 0.5) * place.radius, z: place.z + (local() - 0.5) * place.radius } : { x: layout.square.x, z: layout.square.z };
          const at = (place && workSpot(role, place)) || anywhere;
          person = addPerson(cast, input.castInput, role, at, hashString(`${plot.id}/${name}`) + quests.length);
        }
      }
      if (!person) return null;
      people.set(name, person);
    }
    const objectsHere = place ? place.quest.objects.filter(plot.place ? objectFits(plot.place) : () => true) : [];
    const object = place ? pickBy(local, objectsHere.length > 0 ? objectsHere : place.quest.objects, (o) => reuse(objectKey(place, o.name), wt.reuse)) : undefined;
    const placeName = place ? place.quest.text.replace("{name}", place.name) : "";
    const plotLevel = ground ? Math.max(1, ground.level) : level(beast);
    const huntArea = ground ? { dimension: input.castInput.dimension, x: ground.x, z: ground.z, radius: q.levelSpread.ground } : undefined;
    // A part that names its creature (QUESTS.md, *Named creatures*): one, at the ground (or the place, or
    // the settlement's fields), the rules' levels over the hunt's.
    const namedFor = (part: { named: Pool }): NamedCreature | undefined => {
      if (part.named.lines.length === 0 && part.named.banks.length === 0) return undefined;
      const name = tidy(pickLine(local, part.named, speaking(giver, [])));
      if (!name) return undefined;
      const at = ground ?? place ?? { x: fieldsAt.x, z: fieldsAt.z };
      return { name: t(name), x: at.x, z: at.z, level: plotLevel + q.named.levels };
    };
    // What lies about to gather: among the guards, round them and the place both; else round the place.
    const [areaMin, areaMax] = q.objects.radius;
    const gatherArea = ((): { dimension: string; x: number; z: number; radius: number } => {
      const dimension = input.castInput.dimension;
      const at = place ?? { x: fieldsAt.x, z: fieldsAt.z, radius: 25 };
      if (!guard) return { dimension, x: at.x, z: at.z, radius: Math.max(areaMin, Math.min(areaMax, at.radius * GATHER_PLACE_FACTOR)) };
      const apart = Math.hypot(guard.x - at.x, guard.z - at.z);
      return { dimension, x: (at.x + guard.x) / 2, z: (at.z + guard.z) / 2, radius: Math.max(areaMin, Math.min(areaMax, apart / 2 + GATHER_GUARD_MARGIN)) };
    })();
    // The arguments every text of the plot can use.
    // Someone else in the settlement the giver might speak of, and when it happened.
    const involved = new Set([...people.values()].map((p) => p.index));
    const neighbours = out.filter((n) => !involved.has(n.index));
    const neighbour = neighbours.length > 0 ? pick(local, neighbours) : undefined;
    const args: Record<string, string | number> = { settlement: site.name, zone: input.zone, giver: giver.name, giverGiven: giver.given, place: placeName, object: object?.name ?? "", objects: object ? plural(object.name) : "", creature: beast?.name ?? "", creatures: beast ? plural(beast.name) : "", other: other?.name ?? "", neighbour: neighbour?.given ?? "a neighbour", neighbourFamily: neighbour?.family ?? "the neighbours", when: q.whens.length > 0 ? pick(local, q.whens) : "lately" };
    for (const [name, person] of people) {
      args[name] = person.name;
      args[`${name}Given`] = person.given;
      args[`${name}Title`] = person.title;
      args[`${name}Sex`] = person.sex;
    }
    const speaking = (who: CastNpc, tags: readonly string[]): LineContext => ({ mood: who.mood, role: who.role ?? "", sex: who.sex, age: who.age, place: place?.quest.tags ?? [], object: object?.tags ?? [], creature: beast ? [beast.family, ...beast.tags] : [], tags, tier: site.tier });
    /** What a quest asks of the player, in kill-equivalents (QUESTS.md, *Rewards*): its objectives, and
     *  the walking to the farthest place or person - out and back, but one way to the next settlement. */
    const effortOf = (objectives: readonly Objective[]): number => {
      const e = q.effort;
      const person = (npcId: string): CastNpc | undefined => [...people.values()].find((p) => p.id === npcId);
      const away = (npcId: string): { metres: number; oneWay: boolean } => {
        if (other?.npc?.id === npcId) return { metres: other.distance, oneWay: true };
        const spot = person(npcId)?.spot;
        return { metres: spot ? Math.hypot(spot.x - layout.x, spot.z - layout.z) : 0, oneWay: false };
      };
      const hard = 1 + e.levelOffset * Math.max(0, beast?.levelOffset ?? 0);
      let units = 0;
      let metres = 0;
      let oneWay = false;
      const go = (to: { metres: number; oneWay: boolean }): void => {
        if (to.metres > metres) {
          metres = to.metres;
          oneWay = to.oneWay;
        }
      };
      for (const o of objectives) {
        switch (o.kind) {
          case "kill": units += o.count * e.kill * hard * (o.named ? e.named : 1); if (o.area) go({ metres: Math.hypot(o.area.x - layout.x, o.area.z - layout.z), oneWay: false }); break;
          case "loot":
          case "drop": units += (o.count / Math.max(0.05, o.chance * q.dropChance)) * e.loot * hard * (o.kind === "drop" && o.named ? e.named : 1); if (o.area) go({ metres: Math.hypot(o.area.x - layout.x, o.area.z - layout.z), oneWay: false }); break;
          case "use": units += o.count * e.use; if (o.area) go({ metres: Math.hypot(o.area.x - layout.x, o.area.z - layout.z), oneWay: false }); break;
          case "gather": units += o.count * e.gather * (guard ? e.guarded : 1); go({ metres: Math.hypot(o.area.x - layout.x, o.area.z - layout.z), oneWay: false }); break;
          case "reach": units += e.reach; go({ metres: Math.hypot(o.area.x - layout.x, o.area.z - layout.z), oneWay: false }); break;
          case "talk": units += e.talk; go(away(o.npc)); break;
          case "receive": units += e.talk; go(away(o.from)); break;
          case "deliver": units += e.deliver; go(away(o.to)); break;
        }
      }
      return Math.max(0.25, units + ((oneWay ? metres : metres * 2) / 100) * e.travel);
    };
    const t = (text: string): Text => ({ text, args });
    const id = (n: number): string => `q:${input.castInput.dimension}/${site.id}/${quests.length + n}`;
    const made: QuestDef[] = [];
    // How this line's quest items are called and drawn (QUESTS.md, *Quest items*): named for the person or
    // place they are about, with an icon and a tint drawn from the rules' lists - the same in every quest
    // of the line, and not that of another line made from the same template. What a deliver or a use
    // says comes first (the letter is for the one it is delivered to), then what a receive says.
    const lineBind = bindFor(world.dimension, site.id, quests.length);
    const looks: Record<string, ItemLook> = {};
    // The roll follows where the line is, so its icon and tint are chosen by a scramble of it.
    const spun = Math.imul(lineBind, 2654435761) >>> 0;
    const named = plot.quests
      .flatMap((pq) => pq.parts.map((ref) => ({ ref, part: rules.quests.parts.get(ref.part)! })))
      .filter((c) => c.ref.item ?? c.part.item)
      .sort((a, b) => Number(a.part.kind === "receive") - Number(b.part.kind === "receive"));
    for (const { ref, part } of named) {
      const type = (ref.item ?? part.item)!;
      const pool = ref.itemName ?? part.itemName;
      if (looks[type] || (pool.lines.length === 0 && pool.banks.length === 0)) continue;
      const who = ref.npc ? people.get(ref.npc) : undefined;
      const nameArgs = { ...args, npc: who?.name ?? "", npcGiven: who?.given ?? "", npcFamily: who?.family ?? "" };
      // A name no other line's item of the type has, if another pattern is free; if not, the same name and the
      // roll tells them apart (the tooltip says which quest it is for).
      const render = (text: string): string => fillText(text, nameArgs);
      let template = "";
      for (let attempt = 0; attempt < 8; attempt++) {
        template = tidy(pickLine(local, pool, speaking(giver, [])));
        if (!template || !world.itemNames.has(`${type}/${render(template)}`)) break;
      }
      if (!template) continue;
      world.itemNames.add(`${type}/${render(template)}`);
      const lists = q.itemLooks[type];
      // What is written on it, if the part says (a letter's lines, a daybook's page).
      const textPool = ref.itemText ?? part.itemText;
      const written = textPool.lines.length > 0 || textPool.banks.length > 0 ? tidy(pickLine(local, textPool, speaking(giver, []))) : "";
      looks[type] = {
        name: { text: template, args: nameArgs },
        icon: ref.itemIcon ?? (lists && lists.icons.length > 0 ? lists.icons[(spun >>> 8) % lists.icons.length] : ""),
        tint: lists && lists.tints.length > 0 ? lists.tints[(spun >>> 16) % lists.tints.length] : "",
        ...(written ? { text: { text: written, args: nameArgs } } : {}),
      };
    }
    plot.quests.forEach((pq, n) => {
      const objectives: Objective[] = [];
      const gives: string[] = [];
      const motives: string[] = [];
      const giverNpc = people.get(pq.giver!)!;
      const ender = people.get(pq.ender!)!;
      const asked = speaking(giverNpc, pq.tags);
      for (const ref of pq.parts) {
        const part = rules.quests.parts.get(ref.part)!;
        const count = between(local, part.count);
        const who = ref.npc ? people.get(ref.npc) : undefined;
        const item = ref.item ?? part.item ?? "";
        const line = (extra: Record<string, string | number>): Text => ({ text: ref.line ?? part.line, args: { ...args, ...extra } });
        const filter = beast ? { kinds: [beast.id], name: t("{creatures}") } : { kinds: [], name: t("") };
        const area = place ? { dimension: input.castInput.dimension, x: place.x, z: place.z, radius: place.radius } : { dimension: input.castInput.dimension, x: fieldsAt.x, z: fieldsAt.z, radius: 25 };
        const motive = pickLine(local, part.motive, asked);
        if (motive) motives.push(motive);
        switch (part.kind) {
          case "talk":
            objectives.push({ kind: "talk", npc: who?.id ?? giver.id, line: line({ npc: who?.name ?? giver.name }) });
            break;
          case "kill":
            {
              const named = namedFor(part);
              objectives.push({ kind: "kill", creatures: filter, count: named ? 1 : count, line: line({ count: named ? 1 : count, ...(named ? { named: fillText(named.name.text, named.name.args) } : {}) }), ...(huntArea ? { area: huntArea } : {}), ...(named ? { named } : {}), ...(part.fixed ? { fixed: true } : {}) });
            }
            break;
          case "loot":
            objectives.push({ kind: "loot", from: filter, count, chance: part.chance, line: line({ count }), ...(huntArea ? { area: huntArea } : {}) });
            break;
          case "drop":
            {
              const named = namedFor(part);
              objectives.push({ kind: "drop", item, from: filter, count: named ? 1 : count, chance: named ? 1 : (ref.chance ?? part.chance), line: line({ count: named ? 1 : count, ...(named ? { named: fillText(named.name.text, named.name.args) } : {}) }), ...(huntArea ? { area: huntArea } : {}), ...(named ? { named } : {}) });
            }
            break;
          case "gather": {
            // Its own thing, or the place's; beside the place's props it names, or anywhere in the area.
            const thing = part.object ?? object?.name ?? "";
            const props = part.nearProps.length > 0 && place ? (place.props ?? []).filter((p) => part.nearProps.includes(p.id)) : [];
            const spots = props.map((p) => ({ x: p.x, z: p.z }));
            const area = spots.length > 0 && place ? { dimension: input.castInput.dimension, x: place.x, z: place.z, radius: Math.max(areaMin, Math.min(areaMax, Math.max(...spots.map((s) => Math.hypot(s.x - place.x, s.z - place.z))) + 6)) } : gatherArea;
            objectives.push({ kind: "gather", object: thing, count, area, line: line({ count, ...(part.object ? { objects: plural(part.object), object: part.object } : {}) }), ...(spots.length > 0 ? { spots } : {}), ...(part.fixed ? { fixed: true } : {}) });
            break;
          }
          case "receive":
            // From the quest's own giver the item is simply handed over with the quest.
            if ((who ?? giver).id === people.get(pq.giver!)!.id) gives.push(item);
            else objectives.push({ kind: "receive", item, from: who?.id ?? giver.id, line: line({ npc: who?.name ?? giver.name, item: itemName(item) }) });
            break;
          case "use":
            {
              const named = namedFor(part);
              objectives.push({ kind: "use", item, on: filter, below: part.below, count, line: line({ count, item: itemName(item), ...(named ? { named: fillText(named.name.text, named.name.args) } : {}) }), ...(part.calm && beast ? { calm: t(part.calm) } : {}), ...(huntArea ? { area: huntArea } : {}), ...(named ? { named } : {}) });
            }
            break;
          case "deliver":
            objectives.push({ kind: "deliver", item, to: who?.id ?? giver.id, line: line({ npc: who?.name ?? giver.name, item: itemName(item) }) });
            break;
          case "reach":
            objectives.push({ kind: "reach", area, line: line({}) });
            break;
        }
      }
      const fights = objectives.some((o) => o.kind === "kill" || o.kind === "loot" || o.kind === "drop" || o.kind === "use");
      // A gathering among guards is at their level; one in empty land, the ring's.
      const guarded = guard !== null && objectives.some((o) => o.kind === "gather");
      // An errand is at the level of where it sends you: the farthest place or person's.
      const errandLevel = (): number => {
        let lvl = hub ? levelHere(from.x, from.z) : homeLevel;
        const person = (npcId: string): CastNpc | undefined => [...people.values()].find((p) => p.id === npcId);
        for (const o of objectives) {
          const at = o.kind === "gather" || o.kind === "reach" ? o.area : o.kind === "talk" ? person(o.npc)?.spot : o.kind === "deliver" ? person(o.to)?.spot : o.kind === "receive" ? person(o.from)?.spot : undefined;
          if (at) lvl = Math.max(lvl, levelHere(at.x, at.z));
        }
        return lvl;
      };
      const lvl = fights ? plotLevel : guarded ? Math.max(1, guard!.level) : errandLevel();
      sizeQuest(local, objectives, lvl, effortOf);
      // The offer: a line from each group, the parts' motives where the plot says, in the giver's voice.
      const sentences = pq.offer.flatMap((group) => (group.motive ? motives : [pickLine(local, group, asked)]));
      const offer = tidy(sentences.filter((sentence) => sentence !== "").join(" "));
      const title = tidy(pickLine(local, pq.title, asked)) || "A Task";
      const answering = speaking(ender, pq.tags);
      const progress = tidy(pickLine(local, pq.progress, answering)) || "Well?";
      const done = tidy(pickLine(local, pq.done, answering)) || "My thanks.";
      const effort = effortOf(objectives);
      const xp = Math.round(effort * (q.xp.base + q.xp.perLevel * lvl) * q.xp.rate);
      // An item to choose where the segment says, and the level allows; else perhaps consumables; else nothing.
      const finaleOf = plot.quests.length > 1 && n === plot.quests.length - 1;
      const choice = pq.choice ? rewardChoice(local, lvl, finaleOf ? q.rewardRarity.finale : q.rewardRarity.quest, q.rewardChoices, pq.reward) : [];
      // A plain quest perhaps gives one item of the quest pool, else perhaps consumables.
      const item = !pq.choice && effort >= q.rewardItem.minEffort && local() < q.rewardItem.chance ? rewardChoice(local, lvl, q.rewardItem.rarity, 1, pq.reward) : [];
      const consumables = choice.length === 0 && item.length === 0 && (pq.choice || local() < q.rewardConsumables.chance) ? consumablesFor(local, lvl, effort, pq.choice) : [];
      const previous = n === 0 ? after : made[n - 1].id;
      made.push({
        id: id(n),
        level: lvl,
        giver: giverNpc.id,
        ender: ender.id,
        chain: plot.quests.length > 1 ? { id: `${id(0)}#${plot.id}`, index: n + 1, of: plot.quests.length } : null,
        // Only the first quest of a chain asks a level, and not the intro's, which is for a character just made: the rest ask
        // the one before, so a story is never stuck for want of XP.
        requires: { quests: previous ? [previous] : [], level: n === 0 && !plot.intro ? Math.max(1, lvl - 2) : 1 },
        objectives,
        ...(gives.length > 0 ? { gives } : {}),
        ordered: true,
        text: { title: t(title), offer: { text: offer, args }, progress: t(progress), done: t(done) },
        rewards: {
          xp,
          money: Math.max(1, Math.round(effort * (q.money.base + q.money.perLevel * lvl))),
          choice,
          items: [...item, ...consumables],
          standing: [{ faction: input.folk, amount: q.standing }],
        },
        within: 0,
        where: [],
        bind: lineBind,
        itemLooks: Object.fromEntries(
          [...new Set(objectives.flatMap((o) => (o.kind === "receive" || o.kind === "use" || o.kind === "deliver" || o.kind === "drop" ? [o.item] : [])))].filter((type) => looks[type]).map((type) => [type, looks[type]]),
        ),
      });
    });
    // A chain's last quest also pays a share of what the rest of it paid.
    if (made.length > 1) {
      const rest = made.slice(0, -1);
      const finale = made[made.length - 1].rewards;
      finale.xp += Math.round(q.finale * rest.reduce((sum, m) => sum + m.rewards.xp, 0));
      finale.money += Math.round(q.finale * rest.reduce((sum, m) => sum + m.rewards.money, 0));
    }
    lines.set(giver.index, (lines.get(giver.index) ?? 0) + 1);
    usedPlots.add(plot.id);
    for (const m of made) world.uses.set(levelKey(m.level), (world.uses.get(levelKey(m.level)) ?? 0) + 1);
    // The mix counts what the generator draws: the intro is written as it is.
    if (!plot.intro) for (const m of made) {
      const key = `mix:${partsKind(m.objectives.map((o) => o.kind))}`;
      world.uses.set(key, (world.uses.get(key) ?? 0) + 1);
    }
    record(place, beast, object, made.flatMap((m) => m.objectives));
    return made;
  }

  /**
   * Sizes a quest with something to count (QUESTS.md, *Size*): its kills, drops and gatherings are
   * scaled so its effort is one drawn between the balance curves' least and most at its level (a
   * gathering's at the rules' share of that) - so kill counts vary, and grow with the level. Its
   * walking and its one-off steps stay; a count is at least 1 and at most the rules' `maxCount`.
   */
  function sizeQuest(local: Rng, objectives: Objective[], lvl: number, effortOf: (objectives: readonly Objective[]) => number): void {
    const balance = input.items?.balance;
    const counted = objectives.filter((o): o is Extract<Objective, { kind: "kill" | "loot" | "drop" | "gather" }> => (o.kind === "kill" || o.kind === "loot" || o.kind === "drop" || o.kind === "gather") && !("named" in o && o.named) && !("fixed" in o && o.fixed));
    if (!balance || counted.length === 0) return;
    const lo = balance.curve("questEffortMin", lvl);
    const hi = balance.curve("questEffortMax", lvl);
    const hunts = counted.some((o) => o.kind !== "gather");
    const target = (lo + local() * (hi - lo)) * (hunts ? 1 : q.size.gather);
    const was = counted.map((o) => o.count);
    const full = effortOf(objectives);
    for (const o of counted) o.count = 0;
    const fixed = effortOf(objectives);
    const factor = full > fixed ? Math.max(0, target - fixed) / (full - fixed) : 1;
    counted.forEach((o, i) => {
      o.count = Math.max(1, Math.min(q.size.maxCount, Math.round(was[i] * factor)));
      // Its line was made for it alone (`line()` copies the arguments), so its count can be put right.
      if ("count" in o.line.args) (o.line.args as Record<string, string | number>).count = o.count;
    });
  }

  function itemName(id: string): string {
    return input.items?.types[input.items.typeIndex.get(id) ?? -1]?.name ?? id;
  }

  /** A few consumables as a fixed reward - of a kind available at the quest's level, as many as its
   *  effort asks - or none: for a quest too small to give any, unless it should give something. */
  function consumablesFor(local: Rng, lvl: number, effort: number, owed: boolean): string[] {
    const c = q.rewardConsumables;
    const kinds = c.items.filter((x) => x.from <= lvl && input.items?.typeIndex.has(x.item));
    if (kinds.length === 0 || (effort < c.minEffort && !owed)) return [];
    const count = Math.max(1, Math.min(c.max, Math.round(effort * c.perEffort)));
    const kind = pick(local, kinds);
    return Array.from({ length: count }, () => kind.item);
  }

  /**
   * A choice of items for a quest's reward (QUESTS.md, *Rewards*): `rewardChoices` of them, balanced.
   * Every option is of one rarity - the best that all the templates it draws on have, up to the one
   * aimed for (a chain's last quest aims higher) - and about the quest's level, so none is simply
   * better. The kinds (weapon, armour) go round: the one offered least so far in the world comes first
   * and again, so the quests of an area do not all give a sword; within a kind, the template used
   * least, and the type used least. No type twice in a choice.
   */
  function rewardChoice(local: Rng, lvl: number, rarityId: string, choices: number, allow: { only: string[]; not: string[] }): string[] {
    const items = input.items;
    if (!items) return [];
    const aim = items.rarities.find((r) => r.id === rarityId)?.order ?? Infinity;
    const used = (key: string): number => world.uses.get(key) ?? 0;
    const bump = (key: string): void => void world.uses.set(key, used(key) + 1);
    /** A template's types within the rules' reach of the quest's level: none above it by more, none below. */
    const roleFits = (t: { parts: Record<string, string> }): boolean => q.rewardRoles.length === 0 || !t.parts.role || q.rewardRoles.includes(t.parts.role);
    const nearLevel = (template: string) => (items.generated.get(template) ?? []).map((i) => items.types[i]).filter((t) => Math.abs(t.itemLevel - lvl) <= q.rewardLevel && roleFits(t));
    const kindOf = (id: string): string => items.types[items.generated.get(id)?.[0] ?? 0]?.kind ?? "";
    // What the quest allows: its kinds or templates listed, and none of those it shuts out.
    const allowed = (id: string): boolean => (allow.only.length === 0 || allow.only.includes(id) || allow.only.includes(kindOf(id))) && !allow.not.includes(id) && !allow.not.includes(kindOf(id));
    const templates = q.rewardTemplates.filter(allowed).map((id) => ({ id, types: nearLevel(id) })).filter((t) => t.types.length > 0);
    if (templates.length === 0) return [];
    // The rarity every template can offer, up to the one aimed for.
    const best = Math.min(...templates.map((t) => Math.max(...t.types.map((x) => items.rarities[x.rarity].order).filter((o) => o <= aim), -Infinity)));
    const rarity = Number.isFinite(best) ? best : Math.min(...templates.flatMap((t) => t.types.map((x) => items.rarities[x.rarity].order)));
    // The level the options aim for: the one nearest the quest's that a template has, and each option
    // is of its template's tier nearest that, so they are of about one tier and all of about the quest's level.
    const nearest = (types: readonly { itemLevel: number }[], to: number): number => types.map((x) => x.itemLevel).sort((a, b) => Math.abs(a - to) - Math.abs(b - to) || a - b)[0];
    const level = nearest(templates.flatMap((t) => t.types), lvl);
    // Kinds, the least offered first; ties by the draw.
    const kinds = [...new Set(templates.map((t) => kindOf(t.id)))].sort((a, b) => used(`reward:kind:${a}`) - used(`reward:kind:${b}`) || local() - 0.5);
    const out: string[] = [];
    for (let i = 0; out.length < choices && i < choices * 3; i++) {
      const kind = kinds[i % kinds.length];
      const ofKind = templates.filter((t) => kindOf(t.id) === kind).sort((a, b) => used(`reward:template:${a.id}`) - used(`reward:template:${b.id}`) || local() - 0.5);
      const template = ofKind[Math.floor(i / kinds.length) % ofKind.length];
      // The types at that rarity nearest that level (the lower, if two are as near), then one the world has seen least of.
      const atRarity = template.types.filter((x) => items.rarities[x.rarity].order === rarity && !out.includes(x.id));
      if (atRarity.length === 0) continue;
      const aimLevel = nearest(atRarity, level);
      const pool = atRarity.filter((x) => x.itemLevel === aimLevel);
      const type = pickBy(local, pool, (x) => 1 / (1 + used(`reward:type:${x.id}`)));
      out.push(type.id);
      bump(`reward:kind:${kind}`);
      bump(`reward:template:${template.id}`);
      bump(`reward:type:${type.id}`);
    }
    return out;
  }

  const segments = [...q.segments.values()];
  const recipes = q.plots.filter((p) => !p.intro && p.weight > 0);

  /** While a feature's giver draws: any story will do for a giver. */
  let hubDrawing = false;
  /** Whether the settlement could give a plot's needs at all: a giver, creatures, a place, a road,
   *  someone who is gone. */
  function feasible(plot: QuestPlotDef): boolean {
    return (
      (hubDrawing || out.some((n) => n.role !== null && plot.giver.includes(n.role) && (lines.get(n.index) ?? 0) < q.levelSpread.giverLines)) &&
      (!plot.creatures || input.creatures.some(creatureFits(plot.creatures))) &&
      (!plot.place || places.some(placeFits(plot.place))) &&
      (!plot.road || input.others.some((o) => o.npc)) &&
      (!Object.values(plot.people).some((p) => p.gone) || cast.npcs.some((n) => !n.out))
    );
  }

  /** How well a plot fits here, 0 if it cannot be made: the best place and the best creature it could
   *  use, by the weights - so a plot whose only place is far, crowded or well used is drawn less. */
  function fitness(plot: QuestPlotDef): number {
    if (!feasible(plot)) return 0;
    let f = 1;
    if (plot.creatures) f *= Math.max(...input.creatures.filter(creatureFits(plot.creatures)).map(kindScore));
    if (plot.place) f *= Math.max(...places.filter(placeFits(plot.place)).map(placeScoreFor(plot)));
    return f * mixScore(plot);
  }

  const fitnessOf = (list: readonly QuestSegmentDef[]): number => {
    const plot = composeChain("", list);
    return plot ? fitness(plot) : 0;
  };

  /** How a chain is grown: its shortest and longest, how likely each next segment is once it could
   *  end, the generator's random numbers, and the themes it keeps to (none: any that chains may use). */
  interface ChainOptions {
    rng: Rng;
    min: number;
    max: number;
    more: number;
    themes: readonly string[] | null;
  }

  /** A chain from an opener: segments that fit what it has so far are added by weight, each time
   *  perhaps stopping where the chain could end, up to the most; a dead end falls back to the last
   *  place it could have ended, if that is long enough. Null when it cannot be made here. */
  function chainFrom(opener: QuestSegmentDef, o: ChainOptions): QuestPlotDef | null {
    const chain = [opener];
    let closed = opener.roles.includes("closer") ? 1 : 0;
    const allowed = (s: QuestSegmentDef): boolean => s.weight > 0 && (o.themes ? s.theme.some((t) => o.themes!.includes(t)) : s.free);
    /** How well these segments fit here: 0 if they do not go together or cannot be made. */
    const score = (list: readonly QuestSegmentDef[]): number => {
      const plot = composeChain("", list);
      return plot ? fitness(plot) : 0;
    };
    if (score(chain) <= 0) return null;
    for (;;) {
      if (chain.length >= o.max) break;
      if (closed === chain.length && chain.length >= o.min && o.rng() >= o.more) break;
      const final = chain.length + 1 >= o.max;
      const next = segments
        .filter((s) => allowed(s) && !chain.includes(s) && (s.roles.includes("closer") || (!final && s.roles.includes("middle"))) && themeFits(chain, s))
        .map((s) => ({ s, weight: s.weight * score([...chain, s]) }))
        .filter((c) => c.weight > 0);
      if (next.length === 0) break;
      let roll = o.rng() * next.reduce((sum, c) => sum + c.weight, 0);
      const chosen = (next.find((c) => (roll -= c.weight) < 0) ?? next[0]).s;
      chain.push(chosen);
      if (chosen.roles.includes("closer")) closed = chain.length;
      // A segment that cannot stand in the middle is where the chain ends.
      if (!chosen.roles.includes("middle")) break;
    }
    if (closed < o.min) return null;
    const made = chain.slice(0, closed);
    return composeChain(made.map((s) => s.id).join("+"), made);
  }

  /** A plot ready to draw: itself, or for a `draw` plot the chain drawn for it now - an opener of its
   *  themes by weight, grown by the chain rules - or null when none fits here. */
  function realise(plot: QuestPlotDef): QuestPlotDef | null {
    if (!plot.draw) return plot;
    const local = mulberry32(deriveSeed(rng() * 4294967296, hashString(plot.id) + 7));
    const { themes, min, max, more } = plot.draw;
    const openers = segments.filter((s) => s.roles.includes("opener") && s.weight > 0 && s.theme.some((t) => themes.includes(t)));
    for (let attempt = 0; attempt < 12 && openers.length > 0; attempt++) {
      const weighted = openers.map((s) => ({ s, weight: s.weight * (fitnessOf([s]) || 0.0001) }));
      let roll = local() * weighted.reduce((sum, c) => sum + c.weight, 0);
      const opener = (weighted.find((c) => (roll -= c.weight) < 0) ?? weighted[0]).s;
      const chain = chainFrom(opener, { rng: local, min, max, more: more ?? q.chain.more, themes });
      if (chain) return { ...chain, id: `${plot.id}#${chain.id}`, weight: plot.weight, intro: plot.intro };
    }
    return null;
  }

  // The intro first, in order, each plot after the one before (NPCS.md's `intro`).
  let last: string | null = null;
  for (const id of input.intro) {
    const named = q.plots.find((p) => p.id === id);
    const plot = named ? realise(named) : null;
    const made: QuestDef[] | null = plot ? draw(plot, last) : null;
    if (!made) continue;
    quests.push(...made);
    last = made[made.length - 1].id;
  }
  // Then plots and chains by weight: a plot is a recipe, an opener starts a chain of segments put
  // together as they fit (QUESTS.md, *Segments*). Each story once in a settlement and its features.
  type Option = { weight: number; plot?: QuestPlotDef; opener?: QuestSegmentDef };
  /** The next story by weight, marked used; null when none is left that fits. */
  function nextPlot(): QuestPlotDef | null | undefined {
    const open: Option[] = [
      ...recipes.filter((p) => !usedPlots.has(p.id)).map((plot) => ({ weight: plot.weight * (plot.draw ? 1 : fitness(plot)), plot })),
      ...segments.filter((s) => s.roles.includes("opener") && s.free && s.weight > 0 && !usedPlots.has(`segment:${s.id}`)).map((opener) => ({ weight: opener.weight * fitnessOf([opener]), opener })),
    ].filter((o) => o.weight > 0);
    if (open.length === 0) return undefined;
    let roll = rng() * open.reduce((sum, o) => sum + o.weight, 0);
    const option = open.find((o) => (roll -= o.weight) < 0) ?? open[0];
    if (option.plot) usedPlots.add(option.plot.id);
    else usedPlots.add(`segment:${option.opener!.id}`);
    return option.plot ? realise(option.plot) : chainFrom(option.opener!, { rng, min: 1, max: q.chain.max, more: q.chain.more, themes: null });
  }
  /** A story of someone in trouble (theme `trouble`, kept out of free drawing): its opener by weight, grown in its
   *  theme. These may come again at each held feature: each is about its own place and its own creatures. */
  function nextTrouble(): QuestPlotDef | null | undefined {
    const openers = segments.filter((s) => s.roles.includes("opener") && s.weight > 0 && s.theme.includes("trouble"));
    if (openers.length === 0) return undefined;
    let roll = rng() * openers.reduce((sum, s) => sum + s.weight, 0);
    const opener = openers.find((s) => (roll -= s.weight) < 0) ?? openers[0];
    return chainFrom(opener, { rng, min: 1, max: q.chain.max, more: q.chain.more, themes: ["trouble"] });
  }
  // The givers at the lived-in features it looks after (QUESTS.md, *Givers at features*): each a person
  // of the kind's roles, standing at its work there, with a few stories that start from the place.
  let hubQuests = 0;
  for (const place of input.hubs ?? []) {
    // Held by creatures: someone in trouble among them, at the place's anchor (QUESTS.md, *Someone in trouble*).
    const trouble = !!place.held;
    const def = place.kind ? (trouble ? q.troubleGivers : q.featureGivers)[place.kind] : undefined;
    const role = def?.roles.map(roleOf).find((r) => r !== undefined);
    if (!def || !role || (trouble && !place.held!.anchor)) continue;
    const at = trouble ? place.held!.anchor! : (workSpot(role, place) ?? { x: place.x + place.radius * 0.3, z: place.z });
    const npc = addPerson(cast, input.castInput, role, at, hashString(`hub/${place.kind}/${Math.round(place.x)},${Math.round(place.z)}`));
    const wanted = between(rng, def.lines);
    hubDrawing = true;
    let made = 0;
    for (let tries = 0; made < wanted && tries < wanted * 6; tries++) {
      const plot = trouble ? nextTrouble() : nextPlot();
      if (plot === undefined) break;
      const drawn = plot ? draw(plot, null, { npc, place }) : null;
      if (!drawn) continue;
      quests.push(...drawn);
      hubQuests += drawn.length;
      made++;
    }
    hubDrawing = false;
    // Nobody stands there to give nothing: a giver with no story is taken back out of the cast.
    if (made === 0 && cast.npcs.at(-1) === npc) {
      cast.npcs.pop();
      if (cast.households.at(-1)?.index === npc.household) cast.households.pop();
    }
  }
  // Then the settlement's own, until its quota is met: its share of its zone's quests by level
  // (QUESTS.md, *Levels*) less what its features give, or its tier's quota if more.
  const zoneShare = Math.round((q.levelSpread.perLevel * Math.max(1, input.levels[1] - input.levels[0] + 1)) / Math.max(1, input.zoneSettlements ?? 1));
  const quota = Math.max(between(rng, q.quota[site.tier] ?? [2, 4]), zoneShare - hubQuests) + quests.length;
  for (let tries = 0; quests.length < quota && tries < Math.max(40, quota * 4); tries++) {
    const plot = nextPlot();
    if (plot === undefined) break;
    const made = plot ? draw(plot, null) : null;
    if (made) quests.push(...made);
  }
  return quests;
}
