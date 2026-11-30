import { Reader, type ContentIssue } from "../../world/content/contentReader";
import type { Text } from "../text";
import { readQuestParts, readQuestPlots, readQuestSegments, readQuestVoices, poolsOf, type Line, type QuestPartDef, type QuestPlotDef, type QuestSegmentDef } from "./plots";
import { composeChain } from "./chains";
import { hashString } from "../../world/content/dimensions";

/**
 * A quest (QUESTS.md, *A quest*): who gives and ends it, what it asks, how it reads, what it gives.
 * Made by the generator (or by hand, in a probe), defined on the server, and sent whole to a client
 * that needs it: its text is templates and arguments, worded by the reader's client.
 */
export interface QuestDef {
  /** `q:<dimension>/<settlement>/<n>`: stable for the seed. */
  id: string;
  level: number;
  /** NPC ids (NPCS.md's `npc:...`). */
  giver: string;
  ender: string;
  chain: { id: string; index: number; of: number } | null;
  requires: { quests: string[]; level: number };
  objectives: Objective[];
  /** Item types the giver hands over when the quest is taken (QUESTS.md, *Items given*): a letter to
   *  carry. Not an objective - it would be done the moment it was shown. Taken again when the quest ends. */
  gives?: string[];
  /** One after another (each shows once the one before is done), or all at once. */
  ordered: boolean;
  text: { title: Text; offer: Text; progress: Text; done: Text };
  rewards: QuestRewards;
  /** Seconds to do it in, from accepting; 0 for no limit. Running out fails it. */
  within: number;
  /** Where its objectives are, for the map: circles. */
  where: { dimension: string; x: number; z: number; radius: number }[];
  /** How the quest items it hands over, asks for or has used look - by item type: "Letter for Thilsell". */
  itemLooks?: Record<string, ItemLook>;
  /** The roll of its quest line's items, made by the generator from where the line is, so that no two
   *  lines share one (see `bindOf`); a quest made by hand has none, and takes the hash of its id. */
  bind?: number;
}

/** What one quest line's item is called and drawn as, in place of its type's (QUESTS.md, *Quest items*). */
export interface ItemLook {
  name: Text;
  /** An icon name from the loaded sets, or "" for the type's own. */
  icon: string;
  /** "#rrggbb" for the placeholder, or "". */
  tint: string;
  /** What is written on it (QUESTS.md, *Readable items*): a letter's lines, a daybook's page - shown in its tooltip. */
  text?: Text;
}

/**
 * The roll of a quest line's items - their technical identity, so a letter for one errand is not that of
 * another made from the same template (QUESTS.md, *Quest items*): the quest's `bind` where the generator
 * gave one - made of the line's place (dimension, settlement and index), so no two lines have the same -
 * else, for a quest made by hand, the hash of the chain's id or the quest's own. Never 0.
 */
export const bindOf = (def: Pick<QuestDef, "id" | "chain"> & { bind?: number }): number => def.bind ?? lineHash(def.chain?.id ?? def.id);

/** The first choice of a quest line's roll: the hash of its id. Never 0. */
export const lineHash = (lineId: string): number => (hashString(lineId) >>> 0) || 1;

/** Creatures an objective is about: kind ids, or species (the kind id's first part, `wolf`). */
export interface KindFilter {
  kinds: string[];
  /** What they are called in the log: "Timber Wolves". */
  name: Text;
}

/** One creature a quest names (QUESTS.md, *Named creatures*): made at its spot while a player on the quest is
 *  near, at its level, called by its name; only it counts for the objective. */
export interface NamedCreature {
  name: Text;
  x: number;
  z: number;
  level: number;
}

/** A circle in a dimension: where a quest sends you. */
export interface QuestArea {
  dimension: string;
  x: number;
  z: number;
  radius: number;
}

export type Objective =
  | { kind: "talk"; npc: string; line: Text }
  /** `area` on a hunt: its hunting ground (QUESTS.md, *Levels*), marked on the map; kills anywhere count. */
  | { kind: "kill"; creatures: KindFilter; count: number; line: Text; area?: QuestArea; named?: NamedCreature; fixed?: boolean }
  | { kind: "loot"; from: KindFilter; count: number; chance: number; line: Text; area?: QuestArea }
  /** A quest item the creatures drop, in the loot of the corpse for the players on the quest alone; the objective counts what is taken. */
  | { kind: "drop"; item: string; from: KindFilter; count: number; chance: number; line: Text; area?: QuestArea; named?: NamedCreature }
  /** `spots`: where its objects lie, beside props of the place (QUESTS.md, *Clues by a prop*); else anywhere in the area.
   *  `fixed`: its count as written, not sized. */
  | { kind: "gather"; object: string; count: number; area: { dimension: string; x: number; z: number; radius: number }; line: Text; spots?: { x: number; z: number }[]; fixed?: boolean }
  | { kind: "receive"; item: string; from: string; line: Text }
  /** `calm`: the creature's name once it is done, when the use leaves it at peace (a salved beast). */
  | { kind: "use"; item: string; on: KindFilter; below: number; count: number; line: Text; calm?: Text; area?: QuestArea; named?: NamedCreature }
  | { kind: "deliver"; item: string; to: string; line: Text }
  | { kind: "reach"; area: { dimension: string; x: number; z: number; radius: number }; line: Text };

export interface QuestRewards {
  xp: number;
  money: number;
  /** Item types to choose one of; empty for none. */
  choice: string[];
  /** Item types given as well. */
  items: string[];
  standing: { faction: string; amount: number }[];
}

/** One quest a character has taken. */
export interface ActiveQuest {
  id: string;
  counts: number[];
  state: "active" | "ready" | "failed";
  /** World time it was taken. */
  accepted: number;
}

/** What a character keeps of quests (saved, FRONTEND.md's record): what it has, what it has done. */
export interface QuestPart {
  active: Map<string, ActiveQuest>;
  done: Set<string>;
}

export interface SavedQuests {
  active: { id: string; counts: number[]; state: "active" | "ready" | "failed"; accepted: number }[];
  done: string[];
}

/** How many an objective needs. */
export const needed = (objective: Objective): number =>
  objective.kind === "kill" || objective.kind === "loot" || objective.kind === "drop" || objective.kind === "gather" || objective.kind === "use" ? objective.count : 1;

/** Whether a creature kind is one a filter means. */
export const kindMatches = (filter: KindFilter, kind: string): boolean => filter.kinds.some((k) => k === kind || kind.split(".")[0] === k);

/** `rules/quests.json5` (QUESTS.md): numbers the quests run by. */
export interface QuestRules {
  maxActive: number;
  /** XP for one unit of effort (a kill-equivalent): `(base + perLevel × level) × rate` at the quest's
   *  level, falling to `greyShare` as the character outgrows it by `grey` levels. */
  xp: { base: number; perLevel: number; rate: number; grey: number; greyShare: number };
  /** Money for one unit of effort: `base + perLevel × level`. */
  money: { base: number; perLevel: number };
  /** Effort, in kill-equivalents (QUESTS.md, *Rewards*): per kill, per kill a drop takes, per object
   *  gathered, per talk, per use, per place gone to, per 100 m walked, and the share a creature's level
   *  offset adds to a kill. */
  effort: { kill: number; loot: number; gather: number; talk: number; deliver: number; use: number; reach: number; travel: number; levelOffset: number; guarded: number; named: number };
  /** How big a quest with something to count is (QUESTS.md, *Size*): its counts are scaled so its effort
   *  is drawn between the balance curves' `questEffortMin` and `questEffortMax` at its level - a
   *  gathering's at `gather` of that - and no count is over `maxCount`. */
  size: { gather: number; maxCount: number };
  /** The share of quests of each kind the generator steers to (QUESTS.md, *The mix*), and how hard. */
  mix: { hunt: number; gather: number; errand: number; pull: number };
  /** A plain quest's item (no choice): with `chance`, from `minEffort`, one item of the reward
   *  templates at about its level, of `rarity` at most. */
  rewardItem: { chance: number; minEffort: number; rarity: string };
  /** Gathering among creatures (QUESTS.md, *Ground objects*): a place's guards are the hostile spawn
   *  points within `reach` metres of it, of the zone's levels give or take `levels`; a gathering at a
   *  place with none is `unguarded` times as likely. */
  guards: { reach: number; levels: number; unguarded: number };
  /** Quests over their zone's levels (QUESTS.md, *Levels*): `perLevel` quests a level, the zone's
   *  settlements sharing them; a plot aims at the least-served level, and a place, a guard or a hunting
   *  ground is half as likely `fit` levels off it; a place outside the giver's zone is `outside` times as
   *  likely; a hunting ground's circle on the map is `ground` metres; a giver gives `giverLines` lines. */
  levelSpread: { perLevel: number; fit: number; outside: number; ground: number; giverLines: number };
  /** A named creature is this many levels over its ground's, and comes back this many seconds after it dies. */
  named: { levels: number; respawn: number };
  /** Givers at features, by feature kind (QUESTS.md, *Givers at features*): the roles one may be (the
   *  first the packs have), and how many story lines it gives. */
  featureGivers: Record<string, { roles: string[]; lines: [number, number] }>;
  /** Givers at features held by creatures (QUESTS.md, *Someone in trouble*), by feature kind: someone in
   *  trouble among them, at the feature's anchor - the roles one may be, and how many story lines. */
  troubleGivers: Record<string, { roles: string[]; lines: [number, number] }>;
  /** A chain's last quest also pays this share of what the rest of it paid. */
  finale: number;
  /** Standing with the giver's faction a quest gives. */
  standing: number;
  /** Ground objects for gathering: how many stand at once, and how soon a taken one is back. */
  objects: { count: number; respawn: number; template: string; radius: [number, number] };
  /** How far from a quest's giver it is offered, and how near an NPC to talk is. */
  talkRange: number;
  /** Level colours: how far over or under the character's level each starts. */
  colours: { red: number; orange: number; green: number; grey: number };
  /** What a quest's item choice is drawn from: item templates, balanced by kind (weapon, armour). */
  rewardTemplates: string[];
  /** How many items a choice offers. */
  rewardChoices: number;
  /** The ladder roles (ITEMS.md, *The ladder*) a quest's items are of - not the start gear, not trash;
   *  empty: any. A type off the ladder always may be. */
  rewardRoles: string[];
  /** A factor on every quest drop's chance (a part's `chance`): 1 as written, 0.5 half as often, 0 never. */
  dropChance: number;
  /** How a quest item's icon and tint are drawn from, by item type: lists, one chosen for each quest line. */
  itemLooks: Record<string, { icons: string[]; tints: string[] }>;
  /** The rarity a choice aims for (at most; the best every option has): a quest's, and a chain's last. */
  rewardRarity: { quest: string; finale: string };
  /** How far an offered item's level may be from the quest's. */
  rewardLevel: number;
  /** Consumables some quests give instead of an item choice. */
  rewardConsumables: { items: { item: string; from: number }[]; chance: number; minEffort: number; perEffort: number; max: number };
  /** Quests a settlement gets, by tier, chains counted by their quests. */
  quota: Record<string, [number, number]>;
  /** How far round a settlement its quests look for places, in metres. */
  reach: number;
  /** Plurals by a name's last word ("Wolf": "Wolves"); others take an "s". */
  plurals: Record<string, string>;
  /** The settlement's own fields as a place: what lies about in them. */
  fields: { objects: { name: string; tags: string[] }[]; text: string };
  /** Things that happened "when": the offers' `{when}`. */
  whens: string[];
  /** How the generator weighs what to use (QUESTS.md, *Weighting*). */
  weighting: QuestWeighting;
  /** Chains drawn from segments: the most segments one has, and how likely each next one is. */
  chain: { max: number; more: number };
  parts: ReadonlyMap<string, QuestPartDef>;
  segments: ReadonlyMap<string, QuestSegmentDef>;
  /** Voice banks by slot: lines any quest can draw on in how its giver talks. */
  voices: ReadonlyMap<string, Line[]>;
  plots: QuestPlotDef[];
}

/** How the generator weighs a place, a creature kind or an object, and the plots and chains that need them. */
export interface QuestWeighting {
  /** Metres at which a place is half as likely as one at the door: 1 / (1 + (d / distance)^2). */
  distance: number;
  /** Each earlier quest using the same place or object: 1 / (1 + here x (in this settlement) + elsewhere x (in others)). */
  reuse: { here: number; elsewhere: number };
  /** The same for a creature kind, which a whole zone shares. */
  kind: { here: number; elsewhere: number };
  /** Each earlier objective within `radius` metres of a place: 1 / (1 + each x how many). */
  crowding: { radius: number; each: number };
}

type Entry = { id: string; file: string; data: unknown };

export function readQuestRules(entry: { file: string; data: unknown } | undefined, partEntries: readonly Entry[], segmentEntries: readonly Entry[], plotEntries: readonly Entry[], voiceEntries: readonly Entry[], issues: ContentIssue[]): QuestRules {
  const reader = new Reader(issues, entry?.file ?? "rules/quests.json5");
  const obj = entry ? reader.object(entry.data, "") : {};
  reader.onlyKeys(obj, "", ["maxActive", "xp", "money", "standing", "objects", "talkRange", "colours", "rewardTemplates", "rewardChoices", "rewardRoles", "dropChance", "itemLooks", "rewardRarity", "rewardLevel", "rewardConsumables", "effort", "size", "mix", "rewardItem", "guards", "levelSpread", "featureGivers", "troubleGivers", "named", "finale", "quota", "reach", "plurals", "fields", "whens", "chain", "weighting"]);
  const parts = new Map(readQuestParts(partEntries, issues).map((p) => [p.id, p]));
  const segments = new Map(readQuestSegments(segmentEntries, parts, issues).map((s) => [s.id, s]));
  const voices = new Map<string, Line[]>();
  for (const voice of readQuestVoices(voiceEntries, issues)) voices.set(voice.slot, [...(voices.get(voice.slot) ?? []), ...voice.lines]);
  const plots = readQuestPlots(plotEntries, parts, segments, issues).map((plot) => {
    if (!plot.segments) return plot;
    // A recipe of segments is put together here, once, and drawn like any other plot.
    const composed = composeChain(plot.id, plot.segments.map((id) => segments.get(id)).filter((s): s is QuestSegmentDef => !!s), { weight: plot.weight, intro: plot.intro });
    if (!composed) {
      issues.push({ file: `questPlots/${plot.id}.json5`, path: "segments", message: "these segments do not fit together: one needs a tag, a person or a place that nothing before it gives, or two want creatures that no creature is" });
      return plot;
    }
    return { ...composed, giver: plot.giver.length > 0 ? plot.giver : composed.giver };
  });
  // Every voice bank a quest names is there.
  const known = new Set(voices.keys());
  const check = (where: string, pools: ReturnType<typeof poolsOf>) => {
    for (const pool of pools) for (const bank of pool.banks) if (!known.has(bank)) issues.push({ file: where, path: "", message: `no voice bank "${bank}" (questVoices/ has: ${[...known].join(", ") || "none"})` });
  };
  for (const s of segments.values()) check(`questSegments/${s.id}.json5`, poolsOf(s.quest));
  for (const p of plots) for (const q of p.quests) check(`questPlots/${p.id}.json5`, poolsOf(q));
  for (const part of parts.values()) check(`questParts/${part.id}.json5`, [part.motive]);
  const quota: Record<string, [number, number]> = {};
  if (obj.quota !== undefined) {
    const raw = reader.object(obj.quota, "quota");
    for (const tier of Object.keys(raw)) quota[tier] = reader.range(raw, tier, "quota", { allowEqual: true });
  }
  const plurals: Record<string, string> = {};
  if (obj.plurals !== undefined) {
    const raw = reader.object(obj.plurals, "plurals");
    for (const word of Object.keys(raw)) plurals[word] = reader.string(raw, word, "plurals");
  }
  const wRaw = obj.weighting === undefined ? {} : reader.object(obj.weighting, "weighting");
  const pair = (key: string, fallback: [number, number]): { here: number; elsewhere: number } => {
    const raw = wRaw[key] === undefined ? {} : reader.object(wRaw[key], `weighting.${key}`);
    return { here: reader.optionalNumber(raw, "here", `weighting.${key}`, fallback[0], { min: 0 }), elsewhere: reader.optionalNumber(raw, "elsewhere", `weighting.${key}`, fallback[1], { min: 0 }) };
  };
  const crowdingRaw = wRaw.crowding === undefined ? {} : reader.object(wRaw.crowding, "weighting.crowding");
  const weighting: QuestWeighting = {
    distance: reader.optionalNumber(wRaw, "distance", "weighting", 400, { min: 1 }),
    reuse: pair("reuse", [2, 0.5]),
    kind: pair("kind", [1, 0.15]),
    crowding: { radius: reader.optionalNumber(crowdingRaw, "radius", "weighting.crowding", 150, { min: 0 }), each: reader.optionalNumber(crowdingRaw, "each", "weighting.crowding", 0.7, { min: 0 }) },
  };
  const chainRaw = obj.chain === undefined ? {} : reader.object(obj.chain, "chain");
  const whens = obj.whens === undefined ? [] : reader.stringList(obj, "whens", "");
  const fieldsRaw = obj.fields === undefined ? {} : reader.object(obj.fields, "fields");
  const fields = {
    objects: reader.optionalArray(fieldsRaw, "objects", "fields").map((v, i) => {
      const o = reader.object(v, `fields.objects[${i}]`);
      return { name: reader.string(o, "name", `fields.objects[${i}]`), tags: o.tags === undefined ? [] : reader.stringList(o, "tags", `fields.objects[${i}]`) };
    }),
    text: reader.optionalString(fieldsRaw, "text", "fields") ?? "the fields outside {name}",
  };
  const xp = obj.xp === undefined ? {} : reader.object(obj.xp, "xp");
  const money = obj.money === undefined ? {} : reader.object(obj.money, "money");
  const objects = obj.objects === undefined ? {} : reader.object(obj.objects, "objects");
  const colours = obj.colours === undefined ? {} : reader.object(obj.colours, "colours");
  const effort = obj.effort === undefined ? {} : reader.object(obj.effort, "effort");
  const size = obj.size === undefined ? {} : reader.object(obj.size, "size");
  const mix = obj.mix === undefined ? {} : reader.object(obj.mix, "mix");
  const rewardItem = obj.rewardItem === undefined ? {} : reader.object(obj.rewardItem, "rewardItem");
  const guards = obj.guards === undefined ? {} : reader.object(obj.guards, "guards");
  const spread = obj.levelSpread === undefined ? {} : reader.object(obj.levelSpread, "levelSpread");
  const namedRaw = obj.named === undefined ? {} : reader.object(obj.named, "named");
  const readGivers = (key: string): Record<string, { roles: string[]; lines: [number, number] }> => {
    const out: Record<string, { roles: string[]; lines: [number, number] }> = {};
    if (obj[key] === undefined) return out;
    const raw = reader.object(obj[key], key);
    for (const kind of Object.keys(raw)) {
      const at = `${key}.${kind}`;
      const g = reader.object(raw[kind], at);
      reader.onlyKeys(g, at, ["roles", "lines"]);
      out[kind] = { roles: reader.stringList(g, "roles", at), lines: g.lines === undefined ? [1, 2] : reader.range(g, "lines", at, { allowEqual: true }) };
    }
    return out;
  };
  const featureGivers = readGivers("featureGivers");
  const troubleGivers = readGivers("troubleGivers");
  const rarity = obj.rewardRarity === undefined ? {} : reader.object(obj.rewardRarity, "rewardRarity");
  const looksRaw = obj.itemLooks === undefined ? {} : reader.object(obj.itemLooks, "itemLooks");
  const itemLooks: Record<string, { icons: string[]; tints: string[] }> = {};
  for (const type of Object.keys(looksRaw)) {
    const at = `itemLooks.${type}`;
    const raw = reader.object(looksRaw[type], at);
    reader.onlyKeys(raw, at, ["icons", "tints"]);
    itemLooks[type] = { icons: raw.icons === undefined ? [] : reader.stringList(raw, "icons", at), tints: raw.tints === undefined ? [] : reader.stringList(raw, "tints", at) };
  }
  const consumablesRaw = obj.rewardConsumables === undefined ? {} : reader.object(obj.rewardConsumables, "rewardConsumables");
  const consumables = {
    items: reader.optionalArray(consumablesRaw, "items", "rewardConsumables").map((v, i) => {
      const at = `rewardConsumables.items[${i}]`;
      const o = reader.object(v, at);
      return { item: reader.string(o, "item", at), from: reader.optionalNumber(o, "from", at, 1, { min: 1 }) };
    }),
    chance: reader.optionalNumber(consumablesRaw, "chance", "rewardConsumables", 0.4, { min: 0, max: 1 }),
    minEffort: reader.optionalNumber(consumablesRaw, "minEffort", "rewardConsumables", 1.5, { min: 0 }),
    perEffort: reader.optionalNumber(consumablesRaw, "perEffort", "rewardConsumables", 0.6, { min: 0 }),
    max: reader.optionalNumber(consumablesRaw, "max", "rewardConsumables", 5, { min: 1, integer: true }),
  };
  return {
    maxActive: reader.optionalNumber(obj, "maxActive", "", 25, { min: 1, integer: true }),
    xp: {
      base: reader.optionalNumber(xp, "base", "xp", 45),
      perLevel: reader.optionalNumber(xp, "perLevel", "xp", 5),
      rate: reader.optionalNumber(xp, "rate", "xp", 1.5, { min: 0 }),
      grey: reader.optionalNumber(xp, "grey", "xp", 6, { min: 1 }),
      greyShare: reader.optionalNumber(xp, "greyShare", "xp", 0.1, { min: 0, max: 1 }),
    },
    money: { base: reader.optionalNumber(money, "base", "money", 4), perLevel: reader.optionalNumber(money, "perLevel", "money", 2) },
    effort: {
      kill: reader.optionalNumber(effort, "kill", "effort", 1, { min: 0 }),
      loot: reader.optionalNumber(effort, "loot", "effort", 0.8, { min: 0 }),
      gather: reader.optionalNumber(effort, "gather", "effort", 0.25, { min: 0 }),
      talk: reader.optionalNumber(effort, "talk", "effort", 0.4, { min: 0 }),
      deliver: reader.optionalNumber(effort, "deliver", "effort", reader.optionalNumber(effort, "talk", "effort", 0.4, { min: 0 }), { min: 0 }),
      use: reader.optionalNumber(effort, "use", "effort", 1.5, { min: 0 }),
      reach: reader.optionalNumber(effort, "reach", "effort", 0.5, { min: 0 }),
      travel: reader.optionalNumber(effort, "travel", "effort", 0.4, { min: 0 }),
      levelOffset: reader.optionalNumber(effort, "levelOffset", "effort", 0.1, { min: 0 }),
      guarded: reader.optionalNumber(effort, "guarded", "effort", 1, { min: 0 }),
      named: reader.optionalNumber(effort, "named", "effort", 3, { min: 0 }),
    },
    size: { gather: reader.optionalNumber(size, "gather", "size", 1, { min: 0 }), maxCount: reader.optionalNumber(size, "maxCount", "size", 20, { min: 1, integer: true }) },
    mix: {
      hunt: reader.optionalNumber(mix, "hunt", "mix", 1, { min: 0 }),
      gather: reader.optionalNumber(mix, "gather", "mix", 1, { min: 0 }),
      errand: reader.optionalNumber(mix, "errand", "mix", 1, { min: 0 }),
      pull: reader.optionalNumber(mix, "pull", "mix", 0, { min: 0 }),
    },
    rewardItem: {
      chance: reader.optionalNumber(rewardItem, "chance", "rewardItem", 0, { min: 0, max: 1 }),
      minEffort: reader.optionalNumber(rewardItem, "minEffort", "rewardItem", 0, { min: 0 }),
      rarity: reader.optionalString(rewardItem, "rarity", "rewardItem") ?? "common",
    },
    guards: {
      reach: reader.optionalNumber(guards, "reach", "guards", 0, { min: 0 }),
      levels: reader.optionalNumber(guards, "levels", "guards", 1, { min: 0 }),
      unguarded: reader.optionalNumber(guards, "unguarded", "guards", 1, { min: 0 }),
    },
    featureGivers,
    troubleGivers,
    named: {
      levels: reader.optionalNumber(namedRaw, "levels", "named", 2, { min: 0 }),
      respawn: reader.optionalNumber(namedRaw, "respawn", "named", 60, { min: 0 }),
    },
    levelSpread: {
      perLevel: reader.optionalNumber(spread, "perLevel", "levelSpread", 0, { min: 0 }),
      fit: reader.optionalNumber(spread, "fit", "levelSpread", 1.5, { min: 0.1 }),
      outside: reader.optionalNumber(spread, "outside", "levelSpread", 1, { min: 0 }),
      ground: reader.optionalNumber(spread, "ground", "levelSpread", 60, { min: 1 }),
      giverLines: reader.optionalNumber(spread, "giverLines", "levelSpread", 2, { min: 1, integer: true }),
    },
    finale: reader.optionalNumber(obj, "finale", "", 0.3, { min: 0 }),
    standing: reader.optionalNumber(obj, "standing", "", 250),
    objects: {
      count: reader.optionalNumber(objects, "count", "objects", 8, { min: 1, integer: true }),
      respawn: reader.optionalNumber(objects, "respawn", "objects", 30, { min: 0 }),
      template: reader.optionalString(objects, "template", "objects") ?? "questObject",
      radius: objects.radius === undefined ? [25, 60] : reader.range(objects, "radius", "objects", { allowEqual: true }),
    },
    talkRange: reader.optionalNumber(obj, "talkRange", "", 6, { min: 0 }),
    colours: {
      red: reader.optionalNumber(colours, "red", "colours", 5),
      orange: reader.optionalNumber(colours, "orange", "colours", 3),
      green: reader.optionalNumber(colours, "green", "colours", -3),
      grey: reader.optionalNumber(colours, "grey", "colours", -6),
    },
    rewardTemplates: obj.rewardTemplates === undefined ? [] : reader.stringList(obj, "rewardTemplates", ""),
    rewardChoices: reader.optionalNumber(obj, "rewardChoices", "", 3, { min: 1, integer: true }),
    rewardRoles: obj.rewardRoles === undefined ? [] : reader.stringList(obj, "rewardRoles", ""),
    dropChance: reader.optionalNumber(obj, "dropChance", "", 1, { min: 0 }),
    itemLooks,
    rewardLevel: reader.optionalNumber(obj, "rewardLevel", "", 2, { min: 0 }),
    rewardConsumables: consumables,
    rewardRarity: { quest: reader.optionalString(rarity, "quest", "rewardRarity") ?? "uncommon", finale: reader.optionalString(rarity, "finale", "rewardRarity") ?? "rare" },
    quota,
    reach: reader.optionalNumber(obj, "reach", "", 1000, { min: 0 }),
    plurals,
    fields,
    whens,
    weighting,
    chain: { max: reader.optionalNumber(chainRaw, "max", "chain", 4, { min: 1, integer: true }), more: reader.optionalNumber(chainRaw, "more", "chain", 0.5, { min: 0, max: 1 }) },
    parts,
    segments,
    voices,
    plots,
  };
}

/** A quest's colour for a character's level (QUESTS.md, *The quest log and tracker*). */
export function questColour(rules: QuestRules, questLevel: number, level: number): "red" | "orange" | "yellow" | "green" | "grey" {
  const d = questLevel - level;
  if (d >= rules.colours.red) return "red";
  if (d >= rules.colours.orange) return "orange";
  if (d <= rules.colours.grey) return "grey";
  if (d <= rules.colours.green) return "green";
  return "yellow";
}
