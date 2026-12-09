import { dimensionSeed, type DimensionDef } from "../world/content/dimensions";
import { createDimension, type Dimension, type DimensionWorld } from "./dimension";
import type { BodyInput } from "./playerBody";
import { PROTOCOL_VERSION, cleanChoices, type ChatSend, type ClientMessage, type EntityAppearance, type MapPins, type PinQuest, type ServerMessage } from "./protocol";
import { createReplicator, type Replicator } from "./replication";
import { addModifier, removeSource } from "./stats";
import { restore } from "./resources";
import type { ServerEnd } from "./channel";
import { PLAYER_TEMPLATE, type GameRules } from "./rules/gameRules";
import { createEntity, entityStat, stepResources, type Entity } from "./entity";
import { createSkillSystem, type SkillSystem } from "./skills/system";
import { canMove } from "./skills/flags";
import { Layers } from "../world/collision/shapes";
import type { ItemRules } from "./rules/itemRules";
import { createItemSystem, type ItemSystem } from "./items/itemSystem";
import { createItemReplicator, type ItemReplicator } from "./items/itemReplication";
import { handleItemMessage, refusedItem } from "./items/itemMessages";
import type { ItemHooks } from "./items/itemHooks";
import type { CreatureRules } from "./rules/creatureRules";
import { createCreatureSystem, type CreatureSystem, type KillRecord } from "./creatures/system";
import type { NavQuery } from "../world/nav/navQuery";
import { createServerNav, type ServerNav } from "./nav";
import { createWorldDelta, type WorldDelta } from "./creatures/worldDelta";
import type { ProgressionRules } from "./rules/progressionRules";
import { createProgressionSystem, type ProgressionSystem } from "./progression/system";
import type { ProgressEvent } from "./progression/progress";
import { progressMessages } from "./progression/replication";
import { EVENT_KIND } from "./skills/events";
import { exportBelongings, importBelongings } from "./items/save";
import { startingPlace, startPoint } from "./spawn";
import { chooseStarts, standingPoint, type ChosenStart } from "../world/settlements/starts";
import { clampStanding, factionDef, standingWith, tierOf } from "./factions";
import { buy, buyBack, buyPrice, sell } from "./items/shop";
import { itemState } from "./items/itemReplication";
import { createNpcSystem, type NpcSystem } from "./npcs/system";
import { createQuestSystem, type QuestSystem } from "./quests/system";
import { type HeldPlace, createWorldQuestState, generateQuests, questOrder } from "./quests/generator";
import type { Cast, CastContext } from "./npcs/cast";
import type { QuestDef } from "./quests/quest";
import type { SettlementSite } from "../world/settlements/settlementSites";
import type { SettlementLayout } from "../world/settlements/settlementLayout";

/** Quest marks are worked out for NPCs this near a player. */
const MARK_RANGE = 90;
/** How far round a player the map's pins reach (MAP.md): the minimap's edge arrows go this far. */
const MAP_PIN_RANGE = 400;

/** Where a body is to be made: a point, or (with `start`) the start of that id, once it is placed. */
type Arrival = { x: number; z: number; start?: string; y?: number; lair?: SavedLair };
import type { SaveStore } from "../save/store";
import { cleanChat, createRateLimit, parseArgs, splitWords } from "./chat/chat";
import { createServerCommands, nameBook, type CommandHost } from "./chat/serverCommands";
import { createDimensionDungeons, dungeonSiteNear, mouthNear, type PlacedDungeon } from "./dungeons";
import { dungeonChests } from "./dungeons";
import { dungeonSpawnPoints } from "./creatures/dungeonSpawns";
import type { DungeonContent } from "../world/dungeons/dungeonDefs";
import { deriveSeed } from "../world/rng";
import { SAVE_VERSION, makeSaveId, nameProblem, tidyName, type CharacterRecord, type CharacterSummary, type SavedLair, type WorldRecord } from "../save/records";

/** How near a mausoleum a player comes before the dungeon under it is laid out and drawn, and how far
 *  off it is let go again (DUNGEONS.md, *Seamless*). */
const MOUTH_OPEN = 300;
const MOUTH_CLOSE = 400;

/** Each step spends at most this long bringing in collision chunks per dimension (always at least one). */
const CHUNK_BUDGET_MS = 2;

/** One connected client and the player it plays. */
interface Connection {
  end: ServerEnd;
  player: Player | null;
  /** What this client has been told of the entities around its player. */
  replicator: Replicator;
  /** ...and of items: its own, and the gear and loot of what it sees (null without item rules). */
  items: ItemReplicator | null;
  /** Whether it has been told its player's whole progress since it arrived somewhere. */
  progressSent: boolean;
  /** ...and its whole standing with factions (NPCS.md, *Factions*). */
  standingSent: boolean;
  /** The quest marks it was last told, as sent (QUESTS.md, *Markers*). */
  marks: string;
  /** The map's pins it was last told, as sent, and the dimension whose zones it was told (MAP.md). */
  pins: string;
  zonesSent: string;
  /** Choosing a character (a Hello that selects, or after a logout), with none in the world. */
  selecting: boolean;
  /** A character being read from the store, to enter. */
  entering: boolean;
  /** Whether it may send another chat line now (CHAT.md). */
  chatRate: (now: number) => boolean;
}

/** A connected player: its entity, and what its client has said. */
export interface Player {
  /** Its entity: made on Hello, kept until it leaves, from one dimension to the next. Its `body` is
   *  null while travelling - from a Transfer until its client has Arrived and the dimension is loaded. */
  readonly entity: Entity;
  /** Where the body goes once it can be made: a point, or a start of its dimension (`start`, its id),
   *  whose point is known once the dimension's world is (NPCS.md, *The starting site*). */
  arrival: Arrival;
  /** Whether the client has said Arrived since the last Transfer. */
  arrived: boolean;
  /** The latest intent; a jump stays set until a step takes it. */
  input: BodyInput;
  ackSeq: number;
  /** The saved character it plays - null for a quick, unsaved one. */
  character: CharacterRecord | null;
  /** A quick character's home, once it has made an inn its home (NPCS.md, *The inn*). */
  quickHome?: { dimension: string; x: number; z: number };
  /** Seconds in the world since its record was last brought up to date. */
  playing: number;
}

/** A dimension the server has asked its host for: loading, then loaded. */
interface Slot {
  dimension: Dimension | null;
  /** Set when nobody wants it any more: a load still running is thrown away when it finishes. */
  dropped: boolean;
}

export interface ServerOptions {
  /** The world seed: the start dimension's own, and the root of every other's (see DIMENSIONS.md). */
  seed: number;
  /** Which world config the server runs, by name - told to every client that joins. */
  config: string;
  /** Which packs it runs, by id - told to every client that joins. */
  packs?: string[];
  /** Every dimension the config keeps. */
  dimensions: readonly DimensionDef[];
  /** Stats, resources and entity templates (see ENTITIES.md). */
  rules: GameRules;
  /**
   * Makes a dimension's world, when the first player heads for it. The host's: in Node, it resolves
   * the dimension's content from disk and generates it; in the page, it hands over the page's own
   * build of it, so nothing is generated twice.
   */
  loadDimension: (definition: DimensionDef, seed: number) => DimensionWorld | Promise<DimensionWorld>;
  /** Dungeon styles and parts (DUNGEONS.md); left out, no dungeon opens. */
  dungeons?: DungeonContent;
  /** Called when a load fails; the players waiting for it stay waiting. */
  onLoadError?: (definition: DimensionDef, error: unknown) => void;
  /** Item types, slots, currencies and loot (see ITEMS.md); left out, nobody has items. */
  items?: ItemRules;
  /** How items cast skills - the ability system's own hooks unless a host says otherwise. */
  itemHooks?: ItemHooks;
  /** Creature kinds, rosters and spawning (see CREATURES.md); left out, no creatures spawn. */
  creatures?: CreatureRules;
  /** Called for every creature killed - what progression turns into XP (CREATURES.md, *Kills and XP*). */
  onKill?: (kill: KillRecord) => void;
  /** How creatures find their way (NAVIGATION.md); left out, straight lines. */
  nav?: NavQuery;
  /** Disciplines, origins and talents (see PROGRESSION.md); left out, players are made from the
   *  `player` template and nobody gains XP. */
  progression?: ProgressionRules;
  /** Where the world and its characters are saved (FRONTEND.md, *Saves*); left out, only quick
   *  characters play and nothing is kept. */
  saves?: ServerSaves;
  /** Whether developer commands (/give, /tp...) work (CHAT.md): off unless the host turns it on -
   *  single player does, a dedicated server by its flag. Told to clients, and checked here. */
  devCommands?: boolean;
}

export interface ServerSaves {
  store: SaveStore;
  /** The world, as read from the store: its clock, delta and item ids carry on from where it was. */
  world: WorldRecord;
  /** Seconds of world time between autosaves; 30 if left out. */
  interval?: number;
  /** A write that failed, or ids a load skipped - the host says where it goes. */
  onProblem?: (message: string) => void;
}

export interface Server {
  /** Takes a client: it says Hello, and is a player from the next step. */
  connect: (end: ServerEnd) => void;
  /** Reads every client's messages, moves every player, and sends each client a snapshot. */
  step: (deltaSeconds: number) => void;
  readonly tick: number;
  /** For hosts and debugging - not for clients, which only see messages. */
  readonly debug: {
    readonly rules: GameRules;
    /** The dimensions loaded now, by id. */
    readonly dimensions: ReadonlyMap<string, Dimension>;
    /** Every connected player, by its entity's id. */
    readonly players: ReadonlyMap<number, Player>;
    /** Any entity by id - a player's (wherever it is), or one in a loaded dimension. */
    entity: (id: number) => Entity | undefined;
    /** The ability system (ABILITIES.md). */
    readonly skills: SkillSystem;
    /** The item system (ITEMS.md), null without item rules. */
    readonly items: ItemSystem | null;
    /** The creature system (CREATURES.md), null without creature rules. */
    readonly creatures: CreatureSystem | null;
    /** What has been cleared or emptied, until when (GAMEPLAY.md, *World delta*). */
    readonly delta: WorldDelta;
    /** The progression system (PROGRESSION.md), null without progression rules. */
    readonly progression: ProgressionSystem | null;
    /** The latest progress events, by character (the last 256). */
    readonly progressEvents: { entity: number; event: ProgressEvent }[];
    /** Moves a player's standing with a faction (NPCS.md, *Factions*): the new standing, or null. */
    changeStanding: (entity: Entity, faction: string, delta: number) => number | null;
    /** Each loaded dimension's starts (NPCS.md, *The starting site*). */
    readonly starts: ReadonlyMap<string, readonly ChosenStart[]>;
    /** Settlements' people (NPCS.md). */
    readonly npcs: NpcSystem;
    /** Quests (QUESTS.md). */
    readonly quests: QuestSystem;
    /** How creatures find their way (NAVIGATION.md); `surface` only on the server's own. */
    readonly nav: NavQuery & Partial<Pick<ServerNav, "surface">>;
  };
  /** The server's clock: seconds stepped since it started - or since the saved world began. */
  readonly time: number;
  /** Saves every character in the world and the world itself now: when a page is hidden, or a
   *  dedicated server is told to stop. Resolves once written. */
  save: () => Promise<void>;
}

/**
 * The simulation: the players, the dimensions they are in, the entities in those (see ENTITIES.md),
 * and each dimension's collision around them (see DIMENSIONS.md). A dimension is loaded when the
 * first player heads for it and dropped when the last one leaves. Everything it knows comes from its
 * host (the seed, the packs, the worlds it is handed) and from its clients' messages; everything it
 * tells them goes out as messages. No Babylon, no browser: the same server runs inside the page for
 * single player and on its own in Node (see SIMULATION.md).
 */
export function createServer(options: ServerOptions): Server {
  const { rules } = options;
  const definitions = new Map(options.dimensions.map((def) => [def.id, def]));
  const start = options.dimensions.find((def) => def.start) ?? options.dimensions[0];
  if (!start) throw new Error("A server needs at least one dimension");
  const playerTemplate = rules.templates.get(PLAYER_TEMPLATE);
  if (!playerTemplate) throw new Error(`The game rules have no "${PLAYER_TEMPLATE}" template`);

  const connections: Connection[] = [];
  const players = new Map<number, Player>();
  const slots = new Map<string, Slot>();
  const loaded = new Map<string, Dimension>();
  let nextId = 1;
  let tick = 0;
  const saves = options.saves ?? null;
  const world = saves?.world ?? null;
  let time = world?.time ?? 0;
  const delta = createWorldDelta(() => time);
  for (const [key, until] of world?.delta ?? []) if (until > time) delta.set(key, until);

  /** Any entity by id: a player's wherever it is, or one in a loaded dimension. */
  function findEntity(id: number): Entity | undefined {
    const player = players.get(id);
    if (player) return player.entity;
    for (const dimension of loaded.values()) {
      const entity = dimension.entities.get(id);
      if (entity) return entity;
    }
    return undefined;
  }

  /** Makes an entity of a template standing on the ground at a point, with its spells. */
  function spawnIn(dimension: Dimension, template: string, x: number, z: number, facing: number, key?: string): Entity | undefined {
    const def = rules.templates.get(template);
    if (!def) return undefined;
    const id = nextId++;
    const entity = createEntity(rules, def, id, { dimension: dimension.id, x, y: dimension.groundAt(x, z), z, facing, key });
    dimension.entities.set(id, entity);
    skills.adopt(entity);
    itemSystem?.adopt(entity);
    return entity;
  }

  const escaping: Entity[] = [];
  const skills = createSkillSystem(rules, {
    seed: options.seed,
    time: () => time,
    tick: () => tick,
    entity: findEntity,
    entitiesIn: (dimension) => loaded.get(dimension)?.entities.values() ?? [],
    lineOfSight(dimension, from, to) {
      const world = loaded.get(dimension)?.collision.world;
      if (!world) return true;
      const eye = (e: Entity) => Math.min(rules.combat.losHeight, e.template.look.height * 0.9);
      const origin = { x: from.x, y: from.y + eye(from), z: from.z };
      const dx = to.x - from.x;
      const dy = to.y + eye(to) - origin.y;
      const dz = to.z - from.z;
      const distance = Math.hypot(dx, dy, dz);
      if (distance < 1e-6) return true;
      return !world.raycastAny(origin, { x: dx / distance, y: dy / distance, z: dz / distance }, distance, Layers.sight);
    },
    spawn: (dimension, template, x, z, facing) => {
      const dim = loaded.get(dimension);
      return dim ? spawnIn(dim, template, x, z, facing) : undefined;
    },
    despawn: (entity) => {
      skills.leave(entity, true);
      loaded.get(entity.dimension)?.entities.delete(entity.id);
    },
    // Done after the skills' step: leaving a lair despawns what is in it.
    escape: (entity) => void escaping.push(entity),
    push(entity, motion) {
      if (motion.to) {
        if (entity.body) {
          entity.body.teleport(motion.to.x, motion.to.z);
          follow(entity);
        } else {
          entity.x = motion.to.x;
          entity.z = motion.to.z;
        }
        return;
      }
      if (entity.body) entity.body.push(motion);
      else {
        // No body to carry it: it lands where the motion would have taken it.
        let t = motion.duration;
        const speed = Math.max(Math.hypot(motion.vx, motion.vz), 1e-6);
        if (motion.stopAt) t = Math.min(t, Math.max(0, Math.hypot(motion.stopAt.x - entity.x, motion.stopAt.z - entity.z) - motion.stopAt.within) / speed);
        entity.x += motion.vx * t;
        entity.z += motion.vz * t;
        const dimension = loaded.get(entity.dimension);
        if (dimension) entity.y = dimension.groundAt(entity.x, entity.z);
      }
    },
  });

  const progression: ProgressionSystem | null = options.progression
    ? createProgressionSystem(rules, options.progression, skills, {
        entity: findEntity,
        mainHand(entity) {
          const slot = options.items?.slotIndex.get("mainHand");
          const id = slot === undefined ? null : entity.belongings?.equipment[slot];
          const item = id == null ? undefined : itemSystem?.store.get(id);
          return item ? options.items!.types[item.type] : null;
        },
        pay(entity, amount) {
          const wallet = entity.belongings?.wallet;
          const main = options.items?.main;
          if (!wallet || main === undefined || wallet[main] < amount) return false;
          wallet[main] -= amount;
          return true;
        },
      })
    : null;
  const progressEvents: { entity: number; event: ProgressEvent }[] = [];

  const itemSystem: ItemSystem | null = options.items
    ? createItemSystem(
        rules,
        options.items,
        {
          seed: options.seed,
          time: () => time,
          entity: findEntity,
          entitiesIn: (dimension) => loaded.get(dimension)?.entities.values() ?? [],
          spawn: (dimension, template, x, z, facing) => {
            const dim = loaded.get(dimension);
            return dim ? spawnIn(dim, template, x, z, facing) : undefined;
          },
          despawn: (entity) => {
            skills.leave(entity, true);
            loaded.get(entity.dimension)?.entities.delete(entity.id);
          },
          delta,
          firstItemId: world?.nextItemId,
          originsOf: (entity) => (progression ? [...(entity.progress?.origins.values() ?? [])].map((i) => progression.rules.origins[i]?.id ?? "") : []),
          // Items taken from loot into a bag: a quest's dropped item counts (QUESTS.md, *Quest items*).
          gained: (entity, type, roll, count) => questSystem.itemGained(entity, options.items!.types[type].id, roll, count),
        },
        questAwareHooks(progression ? progression.itemHooks(options.itemHooks ?? skills.items) : (options.itemHooks ?? skills.items)),
      )
    : null;

  /** Item hooks that also tell the quest system which item was used (and for which quest line), for a
   *  `use` objective to count only its own (QUESTS.md, *Quest items*). */
  function questAwareHooks(base: ItemHooks): ItemHooks {
    return {
      ...base,
      use(user, item, skill, spend) {
        const went = base.use(user, item, skill, spend);
        if (went && options.items) questSystem.itemUsed(user, options.items.types[item.type].id, item.roll);
        return went;
      },
    };
  }

  /** The players standing in a dimension. */
  const playersIn = (id: string): Entity[] => [...players.values()].filter((p) => p.entity.dimension === id && p.entity.body).map((p) => p.entity);

  const nav: NavQuery & Partial<Pick<ServerNav, "surface">> = options.nav ?? createServerNav((id) => loaded.get(id));
  const creatureSystem: CreatureSystem | null = options.creatures
    ? createCreatureSystem(rules, options.creatures, skills, {
        seed: options.seed,
        time: () => time,
        entity: findEntity,
        spawn: (dimension, template, x, z, facing, key) => {
          const dim = loaded.get(dimension);
          return dim ? spawnIn(dim, template, x, z, facing, key) : undefined;
        },
        despawn: (entity) => {
          skills.leave(entity, true);
          itemSystem?.release(entity);
          loaded.get(entity.dimension)?.entities.delete(entity.id);
        },
        playersIn,
        killed: (kill) => {
          progression?.kill(kill);
          questSystem.kill(kill);
        },
        lineOfSight: (dimension, from, to) => skills.sys.world.lineOfSight(dimension, from, to),
        hasLoot: (entity) => itemSystem?.hasLoot(entity) ?? false,
        delta,
        nav,
      })
    : null;

  // Settlements' people (NPCS.md, *NPCs in the world*).
  const npcSystem: NpcSystem = createNpcSystem(rules, {
    time: () => time,
    spawn: (dimension, template, x, z, facing, key) => {
      const dim = loaded.get(dimension);
      return dim ? spawnIn(dim, template, x, z, facing, key) : undefined;
    },
    despawn: (entity) => {
      skills.leave(entity, true);
      itemSystem?.release(entity);
      loaded.get(entity.dimension)?.entities.delete(entity.id);
    },
    playersIn,
    delta,
    classes: (options.progression?.origins ?? []).filter((o) => o.slot === "class").map((o) => ({ id: o.id, name: o.name })),
    animate: (npc, name) => skills.animate(npc, name),
    castsMade: (dimension, settlements, context) => generateAll(dimension, settlements, context),
    bark: (npc, text, to) => {
      const hearers = new Set(to.map((e) => e.id));
      for (const connection of connections) if (connection.player && hearers.has(connection.player.entity.id)) connection.end.send({ type: "bark", npc: npc.id, text: text.text, args: text.args });
    },
  });

  /** Makes the entities a dimension's definition places, standing on its ground. */
  function placeEntities(dimension: Dimension, definition: DimensionDef): void {
    definition.entities.forEach((placed, i) => {
      const template = rules.templates.get(placed.template);
      if (!template) return; // checked when the rules were loaded (checkPlacements)
      spawnIn(dimension, template.id, placed.at.x, placed.at.z, placed.facing, `${dimension.id}/${i}`);
    });
    // ...and what stands at each start: the dummy, the chest.
    for (const start of startsOf.get(dimension.id) ?? []) {
      start.entities.forEach((placed, i) => {
        if (rules.templates.has(placed.template)) spawnIn(dimension, placed.template, placed.x, placed.z, placed.facing, `${dimension.id}/start/${start.id}/${i}`);
      });
    }
  }

  /** Factions whose standing changed this step, by player entity: told to its client with the step. */
  const standingChanged = new Map<number, Set<string>>();

  /** Moves a player's standing with a faction that keeps reputation (NPCS.md, *Factions*), within
   *  the scale; the new standing, or null for a faction whose standing cannot change. */
  function changeStanding(entity: Entity, faction: string, delta: number): number | null {
    const def = factionDef(rules.factions, faction);
    if (!entity.standing || !def?.reputation) return null;
    const value = clampStanding(rules.factions, standingWith(rules.factions, { faction: entity.template.faction, standing: entity.standing }, faction) + delta);
    entity.standing.set(faction, value);
    const changed = standingChanged.get(entity.id) ?? new Set<string>();
    standingChanged.set(entity.id, changed.add(faction));
    return value;
  }

  /** A player's standing from its record: only factions that keep it, and only numbers. */
  const readStanding = (saved: Record<string, number> | undefined): Map<string, number> =>
    new Map(Object.entries(saved ?? {}).filter(([id, v]) => factionDef(rules.factions, id)?.reputation && Number.isFinite(v)).map(([id, v]) => [id, clampStanding(rules.factions, v)]));

  /** Seconds each empty resource that hurts has been empty since its last hurt (entity id * 64 + resource). */
  const emptyFor = new Map<number, number>();

  /** Each loaded dimension's starts, placed in its world (NPCS.md, *The starting site*). */
  const startsOf = new Map<string, ChosenStart[]>();

  /** Where a body is made: its point, or its start's once the dimension has placed its starts. */
  function arrivalPoint(arrival: Arrival, dimension: string): { x: number; z: number; facing?: number } {
    const starts = arrival.start !== undefined ? startsOf.get(dimension) : undefined;
    return starts ? startPoint(starts, arrival.start!) : arrival;
  }

  /** Asks the host for a dimension, unless it is loaded or on its way. */
  function want(id: string): void {
    if (slots.has(id)) return;
    const definition = definitions.get(id)!;
    const slot: Slot = { dimension: null, dropped: false };
    slots.set(id, slot);
    Promise.resolve()
      .then(() => options.loadDimension(definition, dimensionSeed(options.seed, definition)))
      .then(
        (world) => {
          if (slot.dropped) return;
          slot.dimension = createDimension(id, world);
          slot.dimension.water = rules.water;
          if (options.dungeons) slot.dimension.dungeons = createDimensionDungeons(world.world, slot.dimension.collision.world, options.dungeons);
          startsOf.set(id, chooseStarts(world.world, definition, problem));
          placeEntities(slot.dimension, definition);
          creatureSystem?.load(slot.dimension, definition, startsOf.get(id)!);
          npcSystem.load(slot.dimension, definition, dimensionSeed(options.seed, definition), startsOf.get(id)!);
          loaded.set(id, slot.dimension);
        },
        (error) => {
          if (slots.get(id) === slot) slots.delete(id);
          options.onLoadError?.(definition, error);
        },
      );
  }

  /** Drops a dimension nobody is in or heading for - and every entity in it. */
  function release(id: string): void {
    for (const player of players.values()) if (player.entity.dimension === id) return;
    const slot = slots.get(id);
    if (!slot) return;
    slot.dropped = true;
    slots.delete(id);
    loaded.delete(id);
    startsOf.delete(id);
    creatureSystem?.unload(id);
    npcSystem.unload(id);
  }

  // Quests (QUESTS.md, *Tracking*).
  const typeOf = (id: string) => options.items?.types[options.items.typeIndex.get(id) ?? -1];
  const connectionOf = (entity: Entity): Connection | undefined => connections.find((c) => c.player?.entity === entity);
  const questSystem: QuestSystem = createQuestSystem(rules, rules.quests, {
    time: () => time,
    entity: findEntity,
    npcId: (entity) => npcSystem.npcOf(entity)?.id,
    npcEntity: (id) => npcSystem.entityOf(id),
    playersIn,
    spawn: (dimension, template, x, z, key) => {
      const dim = loaded.get(dimension);
      return dim && rules.templates.has(template) ? spawnIn(dim, template, x, z, 0, key) : undefined;
    },
    despawn: (entity) => {
      skills.leave(entity, true);
      loaded.get(entity.dimension)?.entities.delete(entity.id);
    },
    // A quest item is its quest line's own: the roll of the instance (`bind`) is the line's. 0: any, or an ordinary item.
    give: (entity, type, count, bind) => {
      const def = typeOf(type);
      return def && itemSystem ? itemSystem.give(entity, def.index, count, bind || undefined) : count;
    },
    take: (entity, type, bind) => {
      const def = typeOf(type);
      const b = entity.belongings;
      if (!def || !b || !itemSystem) return false;
      const slot = b.bag.findIndex((id) => id != null && itemSystem.store.get(id)?.type === def.index && (!bind || itemSystem.store.get(id)?.roll === bind));
      if (slot < 0) return false;
      itemSystem.store.remove(b.bag[slot]!);
      b.bag[slot] = null;
      return true;
    },
    drop: (player, source, type, bind) => {
      const def = typeOf(type);
      const corpse = findEntity(source);
      return !!def && !!corpse && !!itemSystem && itemSystem.dropFor(player, corpse, def.index, 1, bind);
    },
    sweep: (entity, keep) => {
      const b = entity.belongings;
      if (!b || !itemSystem || !options.items) return 0;
      let removed = 0;
      for (const list of [b.bag, b.bank, b.equipment]) {
        list.forEach((id, i) => {
          const item = id == null ? undefined : itemSystem.store.get(id);
          const type = item && options.items!.types[item.type];
          if (!item || !type?.quest || keep(type.id, item.roll)) return;
          itemSystem.store.remove(item.id);
          list[i] = null;
          removed++;
        });
      }
      return removed;
    },
    has: (entity, type, bind) => {
      const def = typeOf(type);
      return !!def && !!itemSystem && !!entity.belongings?.bag.some((id) => id != null && itemSystem.store.get(id)?.type === def.index && (!bind || itemSystem.store.get(id)?.roll === bind));
    },
    useSkill: (type) => typeOf(type)?.use?.skill ?? "",
    pay: (entity, money) => {
      if (entity.belongings && options.items) entity.belongings.wallet[options.items.main] += money;
    },
    award: (entity, xp) => progression?.award(entity, "quest", xp),
    changeStanding: (entity, faction, amount) => void changeStanding(entity, faction, amount),
    spawnNamed: (dimension, kind, x, z, level, name) => {
      // A filter may name a species ("wolf"): one of its kinds then.
      const ids = creatureSystem?.debug.kindIds() ?? [];
      const id = ids.includes(kind) ? kind : ids.find((k) => k.startsWith(`${kind}.`));
      const entity = id ? creatureSystem?.debug.spawn(dimension, id, x, z, level) : undefined;
      if (entity) entity.name = name;
      return entity;
    },
    calm: (creature, faction, name) => {
      // At peace (QUESTS.md, *Use*): renamed, on the giver's folk's side - so no player may fight it -
      // and every fight with it dropped; clients are told it anew (replication sees the change).
      creature.name = name;
      creature.faction = faction;
      creature.hostility = "friendly";
      skills.stopCast(creature);
      skills.setAttacking(creature, false);
      skills.setTarget(creature, 0);
      creature.combat?.threat?.clear();
      for (const unit of loaded.get(creature.dimension)?.entities.values() ?? []) {
        unit.combat?.threat?.delete(creature.id);
        if (unit.combat?.target === creature.id && unit.combat.attacking) skills.setAttacking(unit, false);
      }
    },
    level: (entity) => entityStat(rules, entity, "level", 1),
    send: (entity, message) => connectionOf(entity)?.end.send(message),
  });

  /**
   * A dimension's quests (QUESTS.md, *The generator*), all of them as it loads, in the seed's order
   * (`questOrder`): for each settlement what is around it - its zone's level and creatures, the
   * places near it with a `quest` block, the settlements down the road and their reeves - and, for a
   * starting settlement, its start's intro. The quest people they need are added to the casts, and the
   * quests defined with the quest system.
   */
  function generateAll(dimension: string, settlements: readonly { site: SettlementSite; layout: SettlementLayout; cast: Cast }[], context: CastContext): void {
    const loadedDim = loaded.get(dimension) ?? slots.get(dimension)?.dimension;
    const definition = definitions.get(dimension);
    if (!loadedDim || !definition) return;
    const data = loadedDim.world;
    const zones = creatureSystem?.debug.zones(dimension) ?? [];
    const reach = rules.quests.reach;
    const byId = new Map(settlements.map((s) => [s.site.id, s]));
    const defs: QuestDef[] = [];
    // What the quests made so far have used - places, creatures, where the objectives lie - which
    // the settlements after weigh by.
    const world = createWorldQuestState([...definitions.keys()].sort().indexOf(dimension));
    // Which settlement looks after each feature with givers: the nearest of its zone, else the nearest.
    const keeperOf = new Map<string, number>();
    const givesAt = (kind: string): boolean => !!rules.quests.featureGivers[kind] || !!rules.quests.troubleGivers[kind];
    const keep = (x: number, z: number, areaId: number): void => {
      const ofZone = settlements.filter((s) => s.site.areaId === areaId);
      const from = ofZone.length > 0 ? ofZone : settlements;
      if (from.length === 0) return;
      const nearest = from.reduce((a, b) => (Math.hypot(b.site.x - x, b.site.z - z) < Math.hypot(a.site.x - x, a.site.z - z) ? b : a));
      keeperOf.set(`${Math.round(x)},${Math.round(z)}`, nearest.site.id);
    };
    for (const f of data.features) if (f.kind.quest && !f.settlement && givesAt(f.kind.id)) keep(f.x, f.z, f.areaId);
    for (const m of data.caveMouths) if (m.style !== "mine" && givesAt("caveMouth")) keep(m.x, m.z, data.sampleTerrain(m.x, m.z).primaryAreaId);
    // Who holds a feature, if anyone (CREATURES.md, *Feature occupants*): its spawn point's group, kind,
    // level and where its person in trouble stands - what a trouble giver's quests are about.
    const heldAt = (kind: string, siteIndex: number, x: number, z: number): HeldPlace | undefined => {
      const point = (creatureSystem?.debug.points(dimension, x, z, 80) ?? []).find((p) => p.feature && p.feature.kind === kind && p.feature.site === siteIndex);
      if (!point?.feature || point.members.length === 0) return undefined;
      const k = point.members[0].kind;
      return {
        creature: { id: k.id, name: k.template.name, levelOffset: k.levelOffset, hostility: k.template.hostility, family: k.family, tags: k.tags },
        level: Math.max(...point.members.map((m) => m.level)),
        x: point.x,
        z: point.z,
        anchor: point.feature.anchor,
        name: point.feature.name,
      };
    };
    for (const id of questOrder(context.seed, dimension, settlements.map((s) => s.site.id))) {
      const { site, layout, cast } = byId.get(id)!;
      const zone = zones[site.areaId];
      // Its zone's places wherever they are, and those of other zones within reach (QUESTS.md, *Levels*).
      const places = data.features
        .filter((f) => f.kind.quest && !f.settlement && (f.areaId === site.areaId || Math.hypot(f.x - site.x, f.z - site.z) <= reach || keeperOf.get(`${Math.round(f.x)},${Math.round(f.z)}`) === site.id))
        .map((f) => ({
          inZone: f.areaId === site.areaId,
          kind: f.kind.id,
          held: heldAt(f.kind.id, f.id, f.x, f.z),
          name: f.name ?? f.kind.name,
          x: f.x,
          z: f.z,
          radius: Math.max(12, f.footprint * 0.6),
          quest: f.kind.quest!,
          props: (data.compoundLayouts.find((l) => l.featureId === f.id)?.props ?? []).filter((p) => !p.on).map((p) => ({ id: p.prop.id, x: p.x, z: p.z, reach: Math.min(p.halfWidth, p.halfDepth) })),
        }));
      // The cave mouths too (not a mine's adit, which is its mine's): sited apart from the features.
      const caveKind = data.content.featureKinds.find((k) => k.id === "caveMouth");
      if (caveKind?.quest) {
        data.caveMouths.forEach((m, i) => {
          if (m.style === "mine") return;
          const area = data.sampleTerrain(m.x, m.z).primaryAreaId;
          if (area !== site.areaId && Math.hypot(m.x - site.x, m.z - site.z) > reach && keeperOf.get(`${Math.round(m.x)},${Math.round(m.z)}`) !== site.id) return;
          places.push({ inZone: area === site.areaId, kind: caveKind.id, held: heldAt("caveMouth", i, m.x, m.z), name: caveKind.name, x: m.x, z: m.z, radius: 12, quest: caveKind.quest!, props: [] });
        });
      }
      // Down the road: the settlements nearest first, the next ring's before the same ring's.
      const ring = zone?.ring ?? 0;
      const others = settlements
        .filter((o) => o.site.id !== site.id)
        .map((o) => ({ o, distance: Math.hypot(o.layout.x - site.x, o.layout.z - site.z), ring: zones[o.site.areaId]?.ring ?? 0 }))
        .sort((a, b) => Number(b.ring > ring) - Number(a.ring > ring) || a.distance - b.distance)
        .slice(0, 3)
        .map(({ o, distance }) => ({ name: o.site.name, distance, npc: o.cast.npcs.find((n) => n.role === "reeve") ?? o.cast.npcs.find((n) => n.out) ?? null }));
      const start = (startsOf.get(dimension) ?? []).find((s) => s.settlement === site.id);
      const intro = start ? (definition.starts.find((s) => s.id === start.id)?.intro ?? []) : [];
      defs.push(
        ...generateQuests({
          cast,
          castInput: { seed: context.seed, dimension, site, layout, voices: context.voices, rules: rules.npcs },
          site,
          layout,
          zone: data.areaNames.get(site.areaId) ?? "",
          // The whole zone's band; where levels go by cell, a point's own (QUESTS.md, *Levels*).
          levels: zone?.levels ?? [1, 3],
          levelAt: zone ? (x, z) => zone.levelsAt(x, z) : undefined,
          zoneSettlements: settlements.filter((o) => o.site.areaId === site.areaId).length,
          // The lived-in features it looks after: those with givers whose nearest settlement of their zone it is.
          // An unheld lived-in or worked one has its ordinary giver; one held by creatures, a person in
          // trouble among them (QUESTS.md, *Someone in trouble*).
          hubs: places.filter((p) => keeperOf.get(`${Math.round(p.x)},${Math.round(p.z)}`) === site.id && (p.held ? !!rules.quests.troubleGivers[p.kind] && !!p.held.anchor : !!rules.quests.featureGivers[p.kind])),
          creatures: (zone?.roster ?? []).map((r) => ({ id: r.kind.id, name: r.kind.template.name, levelOffset: r.kind.levelOffset, hostility: r.kind.template.hostility, family: r.kind.family, tags: r.kind.tags })),
          places,
          others,
          intro,
          // Spawn points near a point: hostile ones guard a gathering (QUESTS.md, *Ground objects*), and
          // each is a hunting ground for its kinds (*Levels*).
          guards: (x, z, radius) =>
            (creatureSystem?.debug.points(dimension, x, z, radius) ?? [])
              .filter((p) => p.members.length > 0)
              .map((p) => ({ x: p.x, z: p.z, level: Math.max(...p.members.map((m) => m.level)), kinds: [...new Set(p.members.map((m) => m.kind.id))], hostile: p.members.some((m) => m.kind.template.hostility === "hostile") })),
          folk: `folk@${dimension}/${site.areaId}`,
          rules,
          items: options.items ?? null,
          world,
        }),
      );
    }
    questSystem.define(defs);
    // A character already in the world holds quests made only now: its client is told them whole.
    const ids = new Set(defs.map((d) => d.id));
    for (const connection of connections) {
      const entity = connection.player?.entity;
      if (!entity) continue;
      const held = questSystem.export(entity).active.filter((a) => ids.has(a.id));
      if (held.length > 0) connection.end.send({ type: "questDefs", defs: held.map((a) => questSystem.def(a.id)!) });
    }
  }

  /** A character's quests as it enters: whole, and each one defined. */
  function sendQuestLog(connection: Connection, entity: Entity): void {
    const saved = questSystem.export(entity);
    const defs = saved.active.map((a) => questSystem.def(a.id)).filter((d): d is NonNullable<typeof d> => d !== undefined);
    // ...and those whose items it holds between two quests of a line, to name them.
    for (const held of questSystem.defsOfHeldItems(entity)) if (!defs.some((d) => d.id === held.id)) defs.push(held);
    if (defs.length > 0) connection.end.send({ type: "questDefs", defs });
    connection.end.send({ type: "questLog", active: saved.active, done: saved.done });
  }

  /** What a player asks of quests: to take one, hand one in, give one up, take a ground object. */
  function questMessage(connection: Connection, player: Player, message: Extract<ClientMessage, { type: "questAccept" | "questComplete" | "questAbandon" | "questObjectTake" }>): void {
    const here = loaded.get(player.entity.dimension);
    let why = "";
    let npc: Entity | undefined;
    if (player.entity.combat?.dead) why = "youDead";
    else if (message.type === "questAbandon") why = questSystem.abandon(player.entity, String(message.quest));
    else if (message.type === "questObjectTake") {
      const object = here?.entities.get(message.entity >>> 0);
      why = object ? questSystem.takeObject(player.entity, object) : "notObject";
      if (!why) skills.animate(player.entity, "gather");
    } else {
      npc = here?.entities.get(message.npc >>> 0);
      if (!npc) why = "range";
      else if (message.type === "questAccept") why = questSystem.accept(player.entity, npc, String(message.quest));
      else why = questSystem.complete(player.entity, npc, String(message.quest), message.choice >>> 0);
    }
    const quest = "quest" in message ? String(message.quest) : "";
    if (why) connection.end.send({ type: "questRefused", quest, reason: why });
    // The NPC's window again: what it has now.
    else if (npc) npcMessage(connection, player, { type: "talk", npc: npc.id });
    if (!why && message.type === "questComplete" && player.character) void writeCharacter(player, connection);
  }

  /** What a player asks of an NPC (NPCS.md, *Services*): to talk, buy, sell, have gear mended, or
   *  make its inn home. Each checks again that the NPC is near and will talk. */
  /** Each vendor's stock as made (playtest notes, owner 2026-12-01): one roll per entry, so its
   *  tooltip shows the item's real stats and buying gives exactly that one. Rolled when first shown,
   *  re-rolled when bought; kept with the NPC entity, not saved. */
  const shopRolls = new WeakMap<Entity, number[]>();
  const freshRoll = (): number => Math.floor(Math.random() * 4294967296) >>> 0;
  function stockRolls(npc: Entity, stock: { items: readonly unknown[] }): number[] {
    const kept = shopRolls.get(npc);
    if (kept && kept.length === stock.items.length) return kept;
    const rolls = stock.items.map(() => freshRoll());
    shopRolls.set(npc, rolls);
    return rolls;
  }

  function npcMessage(connection: Connection, player: Player, message: Extract<ClientMessage, { type: "talk" | "shopBuy" | "shopSell" | "shopBuyback" | "npcRepair" | "setHome" }>): void {
    const id = message.npc >>> 0;
    const npc = loaded.get(player.entity.dimension)?.entities.get(id);
    const talked = npc ? npcSystem.talk(player.entity, npc) : "notNpc";
    const refuse = (reason: string): void => connection.end.send({ type: "npcRefused", npc: id, reason });
    if (player.entity.combat?.dead) return refuse("youDead");
    if (typeof talked === "string") return refuse(talked);
    const services = talked.services;
    const stock = typeof services.vendor === "string" ? options.items?.stocks.get(services.vendor) : undefined;
    const ctx = itemSystem?.ctx;
    const standing = standingWith(rules.factions, { faction: player.entity.template.faction, standing: player.entity.standing }, npc!.faction ?? npc!.template.faction);
    const discount = rules.npcs.discounts[tierOf(rules.factions, standing).id] ?? 0;
    const home = player.character?.travel.home ?? player.quickHome;
    switch (message.type) {
      case "talk": {
        // It answers with its hands (animations/talk.json5).
        skills.animate(npc!, "talk");
        // Quests first: what talking to it does, then what it has for this character, defined for the client.
        questSystem.talked(player.entity, npc!);
        const quests = questSystem.questsAt(player.entity, npc!);
        const defs = quests.map((q) => questSystem.def(q.id)).filter((d): d is NonNullable<typeof d> => d !== undefined);
        if (defs.length > 0) connection.end.send({ type: "questDefs", defs });
        connection.end.send({
          type: "npcWindow",
          npc: id,
          greeting: talked.greeting.text,
          greetingArgs: talked.greeting.args,
          trainer: progression?.rules.config.trainers.has(npc!.template.id) ?? false,
          banker: options.items?.entities.get(npc!.template.id)?.banker ?? false,
          repair: services.repair === true,
          innkeeper: services.innkeeper === true,
          home: !!home && home.dimension === npc!.dimension && Math.hypot(home.x - npc!.x, home.z - npc!.z) < 12,
          stock: stock && ctx ? stock.items.map((e, i) => ({ type: ctx.items.types[e.type].id, count: e.count, price: buyPrice(ctx, e, discount), roll: stockRolls(npc!, stock)[i] })) : [],
          sellRate: stock && options.items ? options.items.config.sellRate : 0,
          buyback: stock && ctx ? (player.entity.belongings?.buyback ?? []).flatMap((e) => {
            const item = itemState(ctx.items, ctx.store, e.item);
            return item ? [{ item, price: e.price }] : [];
          }) : [],
          quests,
        });
        return;
      }
      case "shopBuy": {
        if (!stock || !ctx || !itemSystem) return refuse("notVendor");
        // What was shown is what is bought: the entry's own roll, then a fresh one stocked in its place.
        const index = message.index >>> 0;
        const rolls = stockRolls(npc!, stock);
        const why = buy(ctx, player.entity, stock, index, discount, () => rolls[index] ?? 0);
        if (why) return refuse(why);
        if (index < rolls.length) rolls[index] = freshRoll();
        break;
      }
      case "shopSell": {
        if (!stock || !ctx) return refuse("notVendor");
        const why = sell(ctx, player.entity, { container: message.from?.container >>> 0, slot: message.from?.slot >>> 0 });
        if (why) return refuse(why);
        break;
      }
      case "shopBuyback": {
        if (!stock || !ctx) return refuse("notVendor");
        const why = buyBack(ctx, player.entity, message.index >>> 0);
        if (why) return refuse(why);
        break;
      }
      case "npcRepair": {
        if (services.repair !== true || !itemSystem) return refuse("notSmith");
        const why = itemSystem.repair(player.entity);
        if (why) return refuse(why);
        break;
      }
      case "setHome": {
        if (services.innkeeper !== true) return refuse("notInnkeeper");
        // In front of where the innkeeper stands: in its inn.
        const at = { dimension: npc!.dimension, x: npc!.x + Math.sin(npc!.facing) * 1.5, z: npc!.z + Math.cos(npc!.facing) * 1.5 };
        if (player.character) player.character.travel.home = at;
        else player.quickHome = at;
        if (player.character) void writeCharacter(player, connection);
        break;
      }
    }
    connection.end.send({ type: "npcDone", npc: id, what: message.type === "shopBuy" || message.type === "shopBuyback" ? "buy" : message.type === "shopSell" ? "sell" : message.type === "npcRepair" ? "repair" : "home" });
  }

  /** Takes a player out of where it is and sends it to a dimension, at a point or a start. */
  function transfer(connection: Connection, player: Player, to: DimensionDef, at: Arrival): void {
    const entity = player.entity;
    const from = entity.dimension;
    skills.leave(entity);
    loaded.get(from)?.entities.delete(entity.id);
    entity.dimension = to.id;
    entity.body = null;
    player.arrival = at;
    player.arrived = false;
    player.input = { moveX: 0, moveZ: 0, jump: false };
    want(to.id);
    if (from !== to.id) release(from);
    // The client clears what it knows of entities on a Transfer; so does what tells it of them.
    connection.replicator.reset();
    connection.items?.reset();
    connection.progressSent = false;
    connection.standingSent = false;
    connection.end.send({ type: "transfer", dimension: to.id, seed: dimensionSeed(options.seed, to), x: at.x, z: at.z, start: at.start ?? "" });
  }

  /** A dimension's own start for a character with these origins: where it arrives with no other point. */
  const startOf = (dimension: DimensionDef, origins: Readonly<Record<string, string>>): Arrival => ({ ...dimension.spawn, start: startingPlace(dimension, origins).start });

  const pointsIn = (id: string): { x: number; z: number }[] =>
    [...players.values()].filter((p) => p.entity.dimension === id && p.entity.body).map((p) => ({ x: p.entity.x, z: p.entity.z }));

  /** Copies a body's capsule into its entity's position. */
  function follow(entity: Entity): void {
    if (!entity.body) return;
    const { feet, grounded } = entity.body.motor.state;
    entity.x = feet.x;
    entity.y = feet.y;
    entity.z = feet.z;
    entity.facing = entity.body.facing;
    entity.grounded = grounded;
    entity.water = entity.body.water;
  }

  /** A debug command's target: the sender's own player for 0, else an entity in its dimension. */
  function targetOf(player: Player, id: number): Entity | undefined {
    return id === 0 || id === player.entity.id ? player.entity : loaded.get(player.entity.dimension)?.entities.get(id);
  }

  // --- Saves (FRONTEND.md, *Saves*) -------------------------------------------------------------

  /** Writes waiting or running, by what they write: each key's in order, one at a time. */
  const writing = new Map<string, Promise<void>>();
  let lastAutosave = time;
  const problem = (message: string): void => (saves?.onProblem ?? console.warn)(message);

  function queue(key: string, write: () => Promise<void>): Promise<void> {
    const next = (writing.get(key) ?? Promise.resolve()).then(write).catch((error: unknown) => problem(`Saving ${key} failed: ${String(error)}`));
    writing.set(key, next);
    void next.then(() => {
      if (writing.get(key) === next) writing.delete(key);
    });
    return next;
  }

  /** The world's record brought up to date and written. */
  function writeWorld(): Promise<void> {
    if (!saves || !world) return Promise.resolve();
    world.time = time;
    world.delta = delta.entries();
    world.nextItemId = itemSystem?.store.nextId ?? world.nextItemId;
    world.played = Date.now();
    const copy = structuredClone(world);
    return queue("world", () => saves.store.writeWorld(copy));
  }

  const levelOf = (entity: Entity): number => {
    const level = progression?.rules.config.level;
    return (level === undefined ? undefined : entity.progress?.disciplines.get(level)?.level) ?? 1;
  };

  /** A player's record brought up to date from its entity: progress, belongings, resources, where it is. */
  function capture(player: Player): CharacterRecord | null {
    const record = player.character;
    if (!record) return null;
    const entity = player.entity;
    record.progress = progression?.export(entity) ?? record.progress;
    if (itemSystem && entity.belongings) record.belongings = exportBelongings(itemSystem.ctx, entity);
    if (entity.resources) {
      record.resources = {};
      for (const index of entity.resources.has) record.resources[rules.resources[index].id] = entity.resources.current[index];
    }
    record.dead = entity.combat?.dead ?? false;
    if (entity.standing) record.standing = Object.fromEntries(entity.standing);
    record.quests = questSystem.export(entity);
    // Travelling, it has no body yet: it is wherever it is headed.
    const at: Arrival = entity.body ? { x: entity.x, z: entity.z, ...lairOf(entity) } : player.arrival;
    const { y: _y, lair: _lair, ...rest } = record.travel;
    record.travel = { ...rest, dimension: entity.dimension, x: at.x, z: at.z, facing: entity.facing, ...(at.lair ? { y: at.y, lair: structuredClone(at.lair) } : {}) };
    record.played = Date.now();
    record.playedSeconds += player.playing;
    player.playing = 0;
    const summary = world?.characters.find((c) => c.id === record.id);
    if (summary) Object.assign(summary, summaryOf(record, levelOf(entity), entity.gear ?? []));
    return record;
  }

  function summaryOf(record: CharacterRecord, level: number, gear: string[]): CharacterSummary {
    return { id: record.id, name: record.name, origins: { ...record.origins }, level, place: definitions.get(record.travel.dimension)?.name ?? record.travel.dimension, played: record.played, look: structuredClone(record.look), gear: [...gear] };
  }

  /** Writes a player's character as it is now; the client is told once it is written. */
  function writeCharacter(player: Player, connection?: Connection): Promise<void> {
    const record = capture(player);
    if (!saves || !world || !record) return Promise.resolve();
    const copy = structuredClone(record);
    return queue(`character ${record.id}`, () => saves.store.writeCharacter(world.id, copy)).then(() => {
      if (connection && !connection.end.closed) connection.end.send({ type: "saved" });
    });
  }

  /** Every character in the world and the world itself. */
  function saveAll(): Promise<void> {
    const writes: Promise<void>[] = [];
    for (const connection of connections) if (connection.player?.character) writes.push(writeCharacter(connection.player, connection));
    writes.push(writeWorld());
    return Promise.all(writes).then(() => undefined);
  }

  // Summaries saved before they had looks get the record's when it is next written; until then, none.
  const characterList = (): ServerMessage => ({ type: "characters", list: (world?.characters ?? []).map((c) => ({ ...structuredClone(c), look: c.look ?? { seed: 0, race: "", outfit: "", sex: "" }, gear: c.gear ?? [] })) });

  /** A player goes from the world: its body, its things in the store, and its dimension if it was the last. */
  function removePlayer(player: Player): void {
    const entity = player.entity;
    skills.leave(entity);
    progression?.leave(entity);
    const b = entity.belongings;
    if (b && itemSystem) for (const list of [b.bag, b.bank, b.equipment]) for (const id of list) if (id != null) itemSystem.store.remove(id);
    players.delete(entity.id);
    loaded.get(entity.dimension)?.entities.delete(entity.id);
    release(entity.dimension);
  }

  /** Makes a character's entity from its record and puts it in the world where it was left. */
  function enterCharacter(connection: Connection, record: CharacterRecord, debugDimension: string): void {
    const origins = record.progress?.origins ?? record.origins;
    const chosen = progression?.originsFor(origins);
    const template = (chosen && rules.templates.get(chosen.template)) || playerTemplate!;
    const asked = definitions.get(debugDimension);
    const left = definitions.get(record.travel.dimension);
    const home = definitions.get(record.travel.home.dimension) ? record.travel.home : null;
    // Where it was left - at home if it left dead; a start if it is new or that dimension has gone.
    const fresh = record.travel.start !== undefined ? left : undefined;
    const to = asked ?? (fresh ? fresh : record.dead && home ? definitions.get(home.dimension)! : left ?? start);
    const at: Arrival = asked
      ? asked.spawn
      : fresh
        ? { ...fresh.spawn, start: record.travel.start }
        : record.dead && home
          ? home
          : left
            ? record.travel
            : startOf(start, record.origins);
    const entity = createEntity(rules, template, nextId++, { dimension: "", x: at.x, y: 0, z: at.z, facing: asked ? 0 : record.travel.facing, name: record.name, look: cleanLook(record.look) });
    entity.standing = readStanding(record.standing);
    questSystem.adopt(entity, record.quests ?? null);
    skills.adopt(entity);
    itemSystem?.adopt(entity);
    if (chosen) progression!.adopt(entity, chosen.origins);
    const skipped: string[] = [];
    if (record.progress && progression) skipped.push(...progression.import(entity, record.progress));
    if (record.belongings && itemSystem && entity.belongings) skipped.push(...importBelongings(itemSystem.ctx, entity, record.belongings));
    // Quest items no quest of theirs could use (QUESTS.md, *Quest items*) are not kept.
    questSystem.sweep(entity);
    if (entity.resources && !record.dead) {
      for (const [id, value] of Object.entries(record.resources)) {
        const index = rules.resourceIndex.get(id);
        if (index === undefined || !entity.resources.has.includes(index)) continue;
        entity.resources.current[index] = Math.max(0, Math.min(entity.resources.max[index], Number(value) || 0));
      }
    }
    if (skipped.length > 0) problem(`${record.name}'s save names what the packs no longer have: ${skipped.join(", ")}`);
    const arrival: Arrival = { x: at.x, z: at.z, start: (at as Arrival).start };
    // Left in a lair: laid out again once its dimension is there and the body is made (restoreLair).
    if (at === record.travel && record.travel.lair && record.travel.y !== undefined) Object.assign(arrival, { y: record.travel.y, lair: record.travel.lair });
    const joined: Player = { entity, arrival, arrived: false, input: { moveX: 0, moveZ: 0, jump: false }, ackSeq: 0, character: record, playing: 0 };
    players.set(entity.id, joined);
    connection.player = joined;
    connection.selecting = false;
    connection.end.send({ type: "entered", playerId: entity.id, character: record.id, look: entity.look, interface: record.interface });
    connection.end.send(commandList());
    sendQuestLog(connection, entity);
    transfer(connection, joined, to, arrival);
  }

  /** Makes a character from what the client chose; why it will not do, or "" once it is saved. */
  function createCharacter(message: Extract<ClientMessage, { type: "characterCreate" }>): string {
    if (!saves || !world) return "Characters are not kept on this server.";
    const name = tidyName(String(message.name ?? ""));
    const why = nameProblem(name, world.characters.map((c) => c.name));
    if (why) return why;
    const requested = message.origins && typeof message.origins === "object" ? message.origins : {};
    const origins: Record<string, string> = {};
    if (progression) {
      const chosen = progression.originsFor(requested);
      for (const [slot, index] of chosen.origins) {
        const id = progression.rules.origins[index].id;
        // A slot given wrong falls to its default in originsFor: here it is refused instead.
        if (requested[slot] !== undefined && requested[slot] !== id) return `"${requested[slot]}" cannot be chosen as ${slot} with the rest.`;
        origins[slot] = id;
      }
    }
    const place = startingPlace(start, origins);
    const now = Date.now();
    const record: CharacterRecord = {
      version: SAVE_VERSION,
      id: makeSaveId(name, now),
      name,
      origins,
      look: cleanLook(message.look ?? { seed: 0, race: "", outfit: "", sex: "" }),
      created: now,
      played: now,
      playedSeconds: 0,
      progress: null,
      belongings: null,
      resources: {},
      dead: false,
      // Its point and home are written when it first enters, once the start's world is generated.
      travel: { dimension: place.dimension, x: start.spawn.x, z: start.spawn.z, facing: 0, start: place.start, home: { dimension: place.dimension, ...start.spawn } },
      interface: "",
    };
    world.characters.push(summaryOf(record, 1, []));
    void queue(`character ${record.id}`, () => saves.store.writeCharacter(world.id, structuredClone(record)));
    void writeWorld();
    return "";
  }

  // --- Chat and commands (CHAT.md) ---------------------------------------------------------------

  const devCommands = options.devCommands === true;
  const commands = createServerCommands(rules.commands);
  const sayRange = 30;
  const commandHost: CommandHost = {
    seed: options.seed >>> 0,
    config: options.config,
    packs: options.packs ?? [],
    rules,
    itemRules: options.items ?? null,
    give: (entity, type, count) => itemSystem?.give(entity, type, count) ?? count,
    progression,
    skills,
    creatures: creatureSystem,
    dimension: (entity) => loaded.get(entity.dimension),
    teleport(entity, x, z) {
      if (!entity.body) return;
      entity.body.teleport(x, z);
      follow(entity);
      loaded.get(entity.dimension)?.streamer.loadAround(x, z, pointsIn(entity.dimension));
    },
    say: (entity, text) => say(entity, text),
    dungeonStyles: () => [...(options.dungeons?.styles.values() ?? [])].map((style) => ({ id: style.id, sizes: Object.keys(style.sizes) })),
    enterDungeon(entity, style, size, seed) {
      const dimension = loaded.get(entity.dimension);
      if (!dimension?.dungeons || !entity.body) return null;
      const feet = entity.body.motor.state.feet;
      // A crypt under the nearest mausoleum (or a hillside); a cave in a hillside.
      const site = dungeonSiteNear(dimension.world, feet.x, feet.z, 1500, options.dungeons?.styles.get(style)?.builder !== "field", style);
      if (!site) return null;
      // One dungeon a site, a style and a size, unless a seed is asked for.
      const key = `${siteKey(dimension.id, site)}/${style}/${size}`;
      const rolled = seed ?? deriveSeed(options.seed >>> 0, Math.round(site.x) * 7349 + Math.round(site.z) * 31);
      const id = seed === undefined ? key : `${key}/${rolled}`;
      // One dungeon a site at a time: their rock would stand in each other's ways. The one there (a
      // mouth's own, opened as it was walked up to) goes, unless someone else is down in it.
      const there = placedAt(dimension, site);
      if (there && there.id !== id) {
        if (playersIn(dimension.id).some((p) => p !== entity && dimension.dungeons!.at(p.x, p.y + 1, p.z) === there)) return "taken";
        closeDungeon(dimension, there);
      }
      const dungeon = dimension.dungeons.open(id, style, size, rolled, site);
      peopleDungeon(dimension.id, dungeon);
      chestsDungeon(dimension.id, dungeon);
      enterDungeonAt(entity, dungeon);
      return { dungeon, kind: site.kind };
    },
    leaveDungeon(entity) {
      const dimension = loaded.get(entity.dimension);
      const id = inDungeon.get(entity.id);
      const dungeon = id ? dimension?.dungeons?.placed.get(id) : undefined;
      if (!dimension || !dungeon || !entity.body) return false;
      inDungeon.delete(entity.id);
      nearMouth.delete(entity.id);
      entity.body.teleport(dungeon.exit.x, dungeon.exit.z);
      follow(entity);
      dimension.streamer.loadAround(dungeon.exit.x, dungeon.exit.z, pointsIn(entity.dimension));
      connectionOf(entity)?.end.send({ type: "dungeon", id: "", style: "", size: "", seed: 0, x: 0, y: 0, z: 0, facing: 0, entry: "" });
      // One /dungeon opened over a mouth goes once nobody is sent into it, so the mouth's own comes back.
      if (!mouthOpened.has(dungeon.id) && ![...inDungeon.values()].includes(dungeon.id)) closeDungeon(dimension, dungeon);
      return true;
    },
  };

  /** Puts a player on the square of the nearest village or town - from underground, the one nearest
   *  the lair's entrance; where there is neither, the nearest settlement at all (ITEMS.md). */
  function escapeToTown(entity: Entity): void {
    const dimension = loaded.get(entity.dimension);
    if (!dimension || !entity.body || entity.combat?.dead) return;
    const lair = inDungeon.get(entity.id);
    const from = (lair ? dimension.dungeons?.placed.get(lair)?.site : undefined) ?? entity;
    const layouts = new Map(dimension.world.settlementLayouts.map((l) => [l.siteId, l]));
    const sites = dimension.world.settlements.filter((s) => layouts.has(s.id));
    const towns = sites.filter((s) => s.tier !== "hamlet");
    const away = (s: SettlementSite): number => Math.hypot(s.x - from.x, s.z - from.z);
    const nearest = (towns.length > 0 ? towns : sites).sort((a, b) => away(a) - away(b))[0];
    if (!nearest) return;
    const { square } = layouts.get(nearest.id)!;
    const at = standingPoint(dimension.world, { x: square.x, z: square.z });
    if (lair) commandHost.leaveDungeon(entity);
    entity.body.teleport(at.x, at.z);
    follow(entity);
    dimension.streamer.loadAround(at.x, at.z, pointsIn(entity.dimension));
  }

  /** A dungeon just opened: its spawn points to the creature system (DUNGEONS.md, *What fills it*). */
  function peopleDungeon(dimension: string, dungeon: PlacedDungeon): void {
    const style = options.dungeons?.styles.get(dungeon.style);
    if (!creatureSystem || !options.creatures || !style?.creatures) return;
    const zone = creatureSystem.zoneAt(dimension, dungeon.site.x, dungeon.site.z);
    const points = dungeonSpawnPoints(dungeon.id, dungeon.layout, style.creatures, options.creatures, zone, zone?.levelsAt(dungeon.site.x, dungeon.site.z));
    // A cave's floor swells and dips: each on its floor as it is where it stands.
    const floor = dungeon.floorAt;
    if (floor) {
      for (const point of points) {
        if (point.y === undefined) continue;
        for (const m of point.members) if (m.homeY !== undefined) m.homeY = floor(m.homeX, m.homeY, m.homeZ);
        point.y = floor(point.x, point.y, point.z);
      }
    }
    creatureSystem.setPoints(dimension, dungeon.id, points);
  }

  /** Chests of a dungeon just opened, once (by key); each stands where its spot is. */
  function chestsDungeon(dimension: string, dungeon: PlacedDungeon): void {
    const dim = loaded.get(dimension);
    if (!dim || !rules.templates.has("dungeonChest")) return;
    const have = new Set([...dim.entities.values()].map((e) => e.key));
    for (const c of dungeonChests(dungeon)) {
      if (have.has(c.key)) continue;
      const chest = spawnIn(dim, "dungeonChest", c.x, c.z, c.facing, c.key);
      if (chest) chest.y = c.y;
    }
  }

  /** Which dungeon each player was last sent into, by entity id. */
  const inDungeon = new Map<number, string>();
  /** Those of them sent because the player came near its mouth (not by /dungeon). */
  const nearMouth = new Set<number>();
  /** The dungeons the seamless entry opened, under their mouths (not by /dungeon). */
  const mouthOpened = new Set<string>();

  /** The start of the id of every dungeon at a site. */
  function siteKey(dimension: string, site: { x: number; z: number }): string {
    return `${dimension}/dungeon/${Math.round(site.x)},${Math.round(site.z)}`;
  }
  /** The dungeon placed at a site, if any (there is one a site at a time). */
  function placedAt(dimension: Dimension, site: { x: number; z: number }): PlacedDungeon | undefined {
    for (const d of dimension.dungeons?.placed.values() ?? []) if (Math.round(d.site.x) === Math.round(site.x) && Math.round(d.site.z) === Math.round(site.z)) return d;
    return undefined;
  }
  /** Takes a dungeon away: its rock, its creatures and chests, and its drawing from whoever was sent it. */
  function closeDungeon(dimension: Dimension, dungeon: PlacedDungeon): void {
    creatureSystem?.setPoints(dimension.id, dungeon.id, null);
    const chests = `${dungeon.id}/c/`;
    for (const e of [...dimension.entities.values()]) {
      if (!e.key?.startsWith(chests)) continue;
      skills.leave(e, true);
      itemSystem?.release(e);
      dimension.entities.delete(e.id);
    }
    dimension.dungeons?.close(dungeon.id);
    mouthOpened.delete(dungeon.id);
    for (const player of players.values()) {
      if (inDungeon.get(player.entity.id) !== dungeon.id) continue;
      inDungeon.delete(player.entity.id);
      nearMouth.delete(player.entity.id);
      connectionOf(player.entity)?.end.send({ type: "dungeon", id: "", style: "", size: "", seed: 0, x: 0, y: 0, z: 0, facing: 0, entry: "" });
    }
  }
  /** How long since the players were last looked over for mouths near them. */
  let sinceMouths = 0;
  /**
   * The dungeons under the mausoleums near each player (DUNGEONS.md, *Seamless*): laid out and in the
   * way from MOUTH_OPEN off, and its client told to draw it; let go past MOUTH_CLOSE, unless it is
   * in it. One a player - the nearest.
   */
  function nearMouths(): void {
    for (const player of players.values()) {
      const entity = player.entity;
      const dimension = loaded.get(entity.dimension);
      if (!entity.body || !dimension?.dungeons) continue;
      const feet = entity.body.motor.state.feet;
      const site = mouthNear(dimension.world, feet.x, feet.z, MOUTH_OPEN);
      const current = inDungeon.get(entity.id);
      if (site) {
        // The mouth's own - or whatever /dungeon put there instead, one dungeon a site.
        const there = placedAt(dimension, site);
        const key = there?.id ?? `${siteKey(dimension.id, site)}/${site.style}/dungeon`;
        if (current === key) continue;
        if (current && !nearMouth.has(entity.id)) continue;
        // Inside a lair it is in, under another's mouth (a crypt's far rooms can reach under a
        // hillside's cave): it stays in its own, not switched to the one whose mouth is overhead.
        const standing = dimension.dungeons.at(feet.x, feet.y, feet.z) ?? dimension.dungeons.at(feet.x, feet.y + 1, feet.z);
        if (current && standing?.id === current) continue;
        const dungeon = there ?? mouthDungeon(dimension, site);
        inDungeon.set(entity.id, dungeon.id);
        nearMouth.add(entity.id);
        connectionOf(entity)?.end.send({ type: "dungeon", id: dungeon.id, style: dungeon.style, size: dungeon.size, seed: dungeon.seed, x: site.x, y: site.y, z: site.z, facing: site.facing, mouth: site.mouth ?? false, entry: dungeon.entry });
      } else if (current && nearMouth.has(entity.id) && !mouthNear(dimension.world, feet.x, feet.z, MOUTH_CLOSE) && !dimension.dungeons.at(feet.x, feet.y, feet.z)) {
        inDungeon.delete(entity.id);
        nearMouth.delete(entity.id);
        connectionOf(entity)?.end.send({ type: "dungeon", id: "", style: "", size: "", seed: 0, x: 0, y: 0, z: 0, facing: 0, entry: "" });
        // A /dungeon one walked away from by its last: gone, as on /dungeon leave.
        const left = dimension.dungeons.placed.get(current);
        if (left && !mouthOpened.has(current) && ![...inDungeon.values()].includes(current)) closeDungeon(dimension, left);
      }
    }
  }
  /** A mouth's own dungeon, laid out under it and filled (or the one already there by its key). */
  function mouthDungeon(dimension: Dimension, site: ReturnType<typeof mouthNear> & object): PlacedDungeon {
    const key = `${siteKey(dimension.id, site)}/${site.style}/dungeon`;
    const known = dimension.dungeons!.placed.get(key);
    if (known) return known;
    const seed = deriveSeed(options.seed >>> 0, Math.round(site.x) * 7349 + Math.round(site.z) * 31);
    const dungeon = dimension.dungeons!.open(key, site.style, "dungeon", seed, site);
    mouthOpened.add(key);
    peopleDungeon(dimension.id, dungeon);
    chestsDungeon(dimension.id, dungeon);
    return dungeon;
  }

  /** The lair a body stands in, as a save keeps it (with its feet's height), or nothing. */
  function lairOf(entity: Entity): Pick<Arrival, "y" | "lair"> {
    const dungeons = loaded.get(entity.dimension)?.dungeons;
    const dungeon = dungeons?.at(entity.x, entity.y, entity.z) ?? dungeons?.at(entity.x, entity.y + 1, entity.z);
    if (!dungeon) return {};
    return { y: entity.y, lair: { id: dungeon.id, style: dungeon.style, size: dungeon.size, seed: dungeon.seed, site: structuredClone(dungeon.site), mouth: mouthOpened.has(dungeon.id) } };
  }

  /**
   * A body just made where its character was left in a lair (FRONTEND.md, *Saves*): the lair laid out
   * again as entering it does - a mouth's from its mouth, a /dungeon's from its seed - and the body put
   * on its floor at the spot. If the lair is not there any more (its mouth gone, the content changed,
   * the spot no longer inside it), the body goes out before its entrance instead.
   */
  function restoreLair(entity: Entity, dimension: Dimension, lair: SavedLair, y: number): void {
    if (!entity.body || !dimension.dungeons) return;
    const dungeons = dimension.dungeons;
    let dungeon: PlacedDungeon | undefined;
    try {
      if (lair.mouth) {
        const site = mouthNear(dimension.world, lair.site.x, lair.site.z, 2, lair.style);
        if (site && Math.round(site.x) === Math.round(lair.site.x) && Math.round(site.z) === Math.round(lair.site.z)) dungeon = placedAt(dimension, site) ?? mouthDungeon(dimension, site);
      } else {
        const there = placedAt(dimension, lair.site);
        if (!there) {
          dungeon = dungeons.open(lair.id, lair.style, lair.size, lair.seed, lair.site);
          peopleDungeon(dimension.id, dungeon);
          chestsDungeon(dimension.id, dungeon);
        } else if (there.id === lair.id) dungeon = there;
      }
    } catch (error) {
      problem(`The lair "${lair.id}" could not be laid out again: ${String(error)}`);
    }
    const { x, z } = entity;
    if (dungeon && (dungeons.at(x, y, z) === dungeon || dungeons.at(x, y + 1, z) === dungeon)) {
      entity.body.teleportTo({ x, y: dungeon.floorAt ? dungeon.floorAt(x, y, z) + 0.3 : y + 0.05, z });
      follow(entity);
      inDungeon.set(entity.id, dungeon.id);
      if (lair.mouth) nearMouth.add(entity.id);
      else nearMouth.delete(entity.id);
      const site = dungeon.site;
      connectionOf(entity)?.end.send({ type: "dungeon", id: dungeon.id, style: dungeon.style, size: dungeon.size, seed: dungeon.seed, x: site.x, y: site.y, z: site.z, facing: site.facing, mouth: site.mouth ?? false, entry: dungeon.entry });
      return;
    }
    // Out before its door, on the ground; a /dungeon's opened for this alone goes again.
    const out = (lair.site.facing * Math.PI) / 180;
    const exit = dungeon?.exit ?? { x: lair.site.x + Math.sin(out) * 4, z: lair.site.z + Math.cos(out) * 4 };
    entity.body.teleport(exit.x, exit.z);
    follow(entity);
    if (dungeon && !mouthOpened.has(dungeon.id) && ![...inDungeon.values()].includes(dungeon.id)) closeDungeon(dimension, dungeon);
    problem(`${entity.name ?? "A character"} was left in a lair that is not there as it was: put outside its entrance.`);
  }

  /** Puts a player at the foot of a dungeon's entrance, and tells its client what to draw. */
  function enterDungeonAt(entity: Entity, dungeon: PlacedDungeon): void {
    if (!entity.body) return;
    const { arrival, site } = dungeon;
    entity.body.teleportTo(arrival);
    entity.body.face(arrival.facing);
    follow(entity);
    loaded.get(entity.dimension)?.streamer.loadAround(arrival.x, arrival.z, pointsIn(entity.dimension));
    inDungeon.set(entity.id, dungeon.id);
    nearMouth.delete(entity.id);
    connectionOf(entity)?.end.send({ type: "dungeon", id: dungeon.id, style: dungeon.style, size: dungeon.size, seed: dungeon.seed, x: site.x, y: site.y, z: site.z, facing: site.facing, mouth: site.mouth ?? false, entry: dungeon.entry });
  }

  function tell(connection: Connection, text: string, args: Readonly<Record<string, string | number>> = {}): void {
    connection.end.send({ type: "chatEvent", channel: "system", from: 0, fromName: "", text, args, typed: false });
  }
  /** A player's words to those in its dimension within hearing, itself included. */
  function say(entity: Entity, text: string): void {
    for (const c of connections) {
      const other = c.player?.entity;
      if (!other || other.dimension !== entity.dimension) continue;
      if (other !== entity && Math.hypot(other.x - entity.x, other.z - entity.z) > sayRange) continue;
      c.end.send({ type: "chatEvent", channel: "say", from: entity.id, fromName: entity.name, text, args: {}, typed: true });
    }
  }
  function commandList(): ServerMessage {
    return {
      type: "commandList",
      commands: commands.all().filter((c) => !c.dev || devCommands).map((c) => ({ id: c.id, aliases: c.aliases ?? [], usage: c.usage, summary: c.summary, dev: c.dev, args: c.args.map((a) => ({ name: a.name, kind: a.kind, optional: a.optional === true, names: a.names, extra: a.extra })) })),
    };
  }
  /** Runs a command line (without its slash) as a player: checks, reads its arguments, runs it. */
  function runCommand(connection: Connection, entity: Entity, text: string, depth: number): void {
    const words = splitWords(text);
    const def = commands.find(words[0] ?? "");
    if (!def) return tell(connection, 'Unknown command "{name}". Type /help for the list.', { name: words[0] ?? "" });
    if (def.dev && !devCommands) return tell(connection, "Developer commands are off on this server.");
    if (!entity.body) return tell(connection, "You cannot do that now.");
    if (depth > 4) return tell(connection, "That command calls itself too deeply.");
    const parsed = parseArgs(def, words.slice(1), nameBook(commandHost, entity));
    if (!parsed.ok) {
      tell(connection, parsed.reason.text, parsed.reason.args);
      return tell(connection, "Usage: /{name} {usage}", { name: def.id, usage: def.usage });
    }
    def.run({ entity, host: commandHost, exec: (line) => runCommand(connection, entity, line, depth + 1), reply: (reply, args) => tell(connection, reply, args) }, parsed.values);
  }
  function chatMessage(connection: Connection, player: Player, message: ChatSend): void {
    const entity = player.entity;
    const text = cleanChat(message.text);
    if (!text) return;
    const slow = (): boolean => !connection.chatRate(time) && (tell(connection, "You are talking too fast."), true);
    if (message.channel === "command") {
      // Only talking is rate limited; a command is its own effect.
      if (splitWords(text)[0]?.toLowerCase() === "say" && slow()) return;
      runCommand(connection, entity, text, 0);
      return;
    }
    if (message.channel === "say" || message.channel === "") {
      if (!slow()) say(entity, text);
    }
    else tell(connection, "There is no such channel.");
  }

  function handle(connection: Connection, message: ClientMessage): void {
    const player = connection.player;
    const body = player?.entity.body;
    // Items (see ITEMS.md): only for a player standing in a dimension.
    if (message.type.startsWith("item") || message.type.startsWith("loot") || message.type === "debugItem" || message.type === "debugWear") {
      if (!itemSystem || !player || !body) return;
      const why = handleItemMessage(itemSystem, player.entity, message);
      // Bending for what it picks up, kneeling at what it loots (animations/, CHARACTERS.md).
      if (why === "" && message.type === "itemPickUp") skills.animate(player.entity, "gather");
      if (why === "" && message.type === "lootOpen") skills.animate(player.entity, "kneel");
      if (why) connection.end.send({ type: "itemRefused", reason: why, ...(why === "requires" ? refusedItem(itemSystem, player.entity, message) : {}) });
      return;
    }
    switch (message.type) {
      case "hello": {
        if (player || connection.selecting || message.protocol !== PROTOCOL_VERSION) return;
        if (message.select) {
          connection.selecting = true;
          connection.end.send({ type: "welcome", protocol: PROTOCOL_VERSION, playerId: 0, world: world?.name ?? "", saves: saves !== null, config: options.config, packs: options.packs ?? [], rules: rules.hash, items: options.items?.hash ?? 0, creatures: options.creatures?.hash ?? 0, seed: options.seed >>> 0, progression: options.progression?.hash ?? 0, devCommands });
          connection.end.send(characterList());
          return;
        }
        const first = definitions.get(message.dimension) ?? start;
        // Its origins make its template (PROGRESSION.md, *Origins*).
        const chosen = progression?.originsFor(message.origins && typeof message.origins === "object" ? message.origins : undefined);
        const template = (chosen && rules.templates.get(chosen.template)) || playerTemplate!;
        const entity = createEntity(rules, template, nextId++, { dimension: "", x: first.spawn.x, y: 0, z: first.spawn.z, facing: 0, name: message.name, look: message.look && cleanLook(message.look) });
        entity.standing = new Map();
        questSystem.adopt(entity, null);
        skills.adopt(entity);
        itemSystem?.adopt(entity);
        if (chosen) progression!.adopt(entity, chosen.origins);
        // A quick character starts where a new one would (NPCS.md, *The starting site*).
        const arrival = startOf(first, message.origins && typeof message.origins === "object" ? message.origins : {});
        const joined: Player = { entity, arrival, arrived: false, input: { moveX: 0, moveZ: 0, jump: false }, ackSeq: 0, character: null, playing: 0 };
        players.set(entity.id, joined);
        connection.player = joined;
        connection.end.send({ type: "welcome", protocol: PROTOCOL_VERSION, playerId: entity.id, world: world?.name ?? "", saves: saves !== null, config: options.config, packs: options.packs ?? [], rules: rules.hash, items: options.items?.hash ?? 0, creatures: options.creatures?.hash ?? 0, seed: options.seed >>> 0, progression: options.progression?.hash ?? 0, devCommands });
        transfer(connection, joined, first, arrival);
        connection.end.send(commandList());
        sendQuestLog(connection, entity);
        return;
      }
      case "characterCreate": {
        if (!connection.selecting || player) return;
        const why = createCharacter(message);
        connection.end.send(why ? { type: "refused", what: "characterCreate", reason: why } : characterList());
        return;
      }
      case "characterDelete": {
        if (!connection.selecting || player || !saves || !world) return;
        const i = world.characters.findIndex((c) => c.id === message.id);
        const playing = [...players.values()].some((p) => p.character?.id === message.id);
        if (i < 0 || playing) {
          connection.end.send({ type: "refused", what: "characterDelete", reason: playing ? "That character is in the world." : "There is no such character." });
          return;
        }
        world.characters.splice(i, 1);
        void queue(`character ${message.id}`, () => saves.store.deleteCharacter(world.id, message.id));
        void writeWorld();
        connection.end.send(characterList());
        return;
      }
      case "enterWorld": {
        if (!connection.selecting || player || connection.entering) return;
        const refuse = (reason: string): void => connection.end.send({ type: "refused", what: "enterWorld", reason });
        if (!saves || !world || !world.characters.some((c) => c.id === message.character)) return refuse("There is no such character.");
        if ([...players.values()].some((p) => p.character?.id === message.character)) return refuse("That character is already in the world.");
        connection.entering = true;
        // After any write of it still under way.
        const key = `character ${message.character}`;
        void (writing.get(key) ?? Promise.resolve())
          .then(() => saves.store.readCharacter(world.id, message.character))
          .then(
            (record) => {
              connection.entering = false;
              if (connection.end.closed || connection.player) return;
              if (!record) return refuse("That character's save is missing.");
              enterCharacter(connection, record, message.dimension);
            },
            (error: unknown) => {
              connection.entering = false;
              refuse(`That character could not be loaded: ${String(error instanceof Error ? error.message : error)}`);
            },
          );
        return;
      }
      case "logout": {
        if (!player) return;
        const write = writeCharacter(player);
        removePlayer(player);
        connection.player = null;
        connection.selecting = true;
        const wrote = Promise.all([write, writeWorld()]);
        void wrote.then(() => {
          if (connection.end.closed) return;
          connection.end.send({ type: "loggedOut" });
          connection.end.send(characterList());
        });
        return;
      }
      case "saveInterface": {
        if (player?.character && typeof message.value === "string" && message.value.length <= 16384) player.character.interface = message.value;
        return;
      }
      case "intent": {
        if (!player) return;
        const length = Math.hypot(message.moveX, message.moveZ);
        const scale = length > 1 ? 1 / length : 1;
        player.input = { moveX: message.moveX * scale, moveZ: message.moveZ * scale, jump: player.input.jump || message.jump, back: message.back === true, rise: message.rise === true, dive: message.dive === true };
        player.ackSeq = message.seq;
        return;
      }
      case "teleport": {
        if (!player || !body) return;
        body.teleport(message.x, message.z);
        follow(player.entity);
        loaded.get(player.entity.dimension)!.streamer.loadAround(message.x, message.z, pointsIn(player.entity.dimension));
        return;
      }
      case "teleportTo": {
        if (!player || !body) return;
        body.teleportTo({ x: message.x, y: message.y, z: message.z });
        follow(player.entity);
        loaded.get(player.entity.dimension)!.streamer.loadAround(message.x, message.z, pointsIn(player.entity.dimension));
        return;
      }
      case "travel": {
        const to = definitions.get(message.dimension);
        if (!player || !to || player.entity.combat?.dead) return;
        const link = definitions.get(player.entity.dimension)?.links.find((l) => l.to === to.id);
        transfer(connection, player, to, link ? link.arrive : startOf(to, player.character?.origins ?? {}));
        void writeCharacter(player, connection);
        return;
      }
      case "arrived": {
        if (player) player.arrived = true;
        return;
      }
      case "chat": {
        if (player) chatMessage(connection, player, message);
        return;
      }
      // Debug commands on entities (see ENTITIES.md): 0 is the sender's own player.
      case "debugModifier": {
        const target = player && targetOf(player, message.entity);
        if (!target?.stats || !rules.stats[message.stat] || !rules.modifierKinds[message.kind] || !Number.isFinite(message.value)) return;
        addModifier(target.stats, { stat: message.stat, kind: message.kind, value: message.value, source: message.source });
        return;
      }
      case "debugRemoveSource": {
        const target = player && targetOf(player, message.entity);
        if (target?.stats) removeSource(target.stats, message.source);
        return;
      }
      case "debugCombat": {
        const target = player && targetOf(player, message.entity);
        if (target?.combat) target.combat.forceCombat = message.inCombat;
        return;
      }
      case "debugResource": {
        const target = player && targetOf(player, message.entity);
        if (target?.resources && Number.isFinite(message.delta)) restore(target.resources, message.resource, message.delta);
        return;
      }
      case "debugSpawn": {
        const dimension = player && loaded.get(player.entity.dimension);
        const template = rules.templates.get(message.template);
        if (!dimension || !template) return;
        const { x, z } = message;
        spawnIn(dimension, template.id, x, z, Math.atan2(player!.entity.x - x, player!.entity.z - z));
        return;
      }
      case "debugStanding": {
        if (player) changeStanding(player.entity, String(message.faction), Number(message.delta) || 0);
        return;
      }
      case "debugDespawn": {
        const dimension = player && loaded.get(player.entity.dimension);
        const gone = dimension?.entities.get(message.entity);
        if (gone && !players.has(message.entity)) {
          skills.leave(gone, true);
          dimension!.entities.delete(message.entity);
        }
        return;
      }
      case "debugApply": {
        const target = player && targetOf(player, message.entity);
        if (target && rules.skills[message.skill]) skills.apply(message.skill, player!.entity, target);
        return;
      }
      case "debugKill": {
        const target = player && targetOf(player, message.entity);
        if (!target) return;
        if (message.revive) skills.revive(target);
        else skills.kill(target);
        return;
      }
      // Progression (see PROGRESSION.md, *Messages*).
      case "talentPick": {
        if (player && progression) progression.pick(player.entity, message.tree >>> 0, message.node >>> 0);
        return;
      }
      case "statSpend": {
        if (player && progression) progression.spendStat(player.entity, message.stat >>> 0);
        return;
      }
      case "talentReset": {
        if (player && !player.entity.combat?.dead && progression) progression.reset(player.entity, message.tree >>> 0);
        return;
      }
      case "questAccept":
      case "questComplete":
      case "questAbandon":
      case "questObjectTake": {
        if (player && body) questMessage(connection, player, message);
        return;
      }
      case "talk":
      case "shopBuy":
      case "shopSell":
      case "shopBuyback":
      case "npcRepair":
      case "setHome": {
        if (player && body) npcMessage(connection, player, message);
        return;
      }
      case "learn": {
        const trainer = player && loaded.get(player.entity.dimension)?.entities.get(message.trainer >>> 0);
        if (!player || player.entity.combat?.dead || !progression || !trainer || !rules.skills[message.skill]) return;
        const why = progression.train(player.entity, trainer, message.skill);
        if (why) player.entity.progress?.events.push({ kind: "refused", discipline: -1, amount: 0, level: 0, skill: message.skill, source: why });
        return;
      }
      case "debugXp": {
        if (player && progression?.rules.disciplines[message.discipline] && Number.isFinite(message.amount)) progression.debugXp(player.entity, message.discipline, message.amount);
        return;
      }
      case "debugLevel": {
        if (player && progression?.rules.disciplines[message.discipline] && Number.isInteger(message.level)) progression.debugLevel(player.entity, message.discipline, Math.max(1, Math.min(1000, message.level)));
        return;
      }
      case "debugLearnAll": {
        if (player && progression) progression.learnAll(player.entity);
        return;
      }
      // Combat (see ABILITIES.md, *Casting*).
      case "target": {
        if (!player) return;
        const id = message.id >>> 0;
        const target = id ? targetOf(player, id) : undefined;
        skills.setTarget(player.entity, target ? target.id : 0);
        return;
      }
      case "cast": {
        if (!player || !player.entity.body || !rules.skills[message.skill]) return;
        const point = Number.isFinite(message.x) && Number.isFinite(message.z) ? { x: message.x, z: message.z } : null;
        skills.cast(player.entity, message.skill, message.target >>> 0, { point, queue: true });
        return;
      }
      case "stopCast": {
        if (player) skills.stopCast(player.entity);
        return;
      }
      case "attack": {
        if (player) skills.setAttacking(player.entity, message.on);
        return;
      }
      case "respawn": {
        if (!player?.entity.combat?.dead || !body) return;
        // Home, if it is in this dimension; else its first start's home, or its spawn.
        const home = player.character?.travel.home ?? player.quickHome;
        const here = player.entity.dimension;
        const spawn = home && home.dimension === here ? home : (startsOf.get(here)?.[0]?.home ?? definitions.get(here)?.spawn ?? start.spawn);
        skills.revive(player.entity);
        body.teleport(spawn.x, spawn.z);
        follow(player.entity);
        loaded.get(player.entity.dimension)?.streamer.loadAround(spawn.x, spawn.z, pointsIn(player.entity.dimension));
        return;
      }
    }
  }

  function step(deltaSeconds: number): void {
    for (let i = connections.length - 1; i >= 0; i--) {
      const connection = connections[i];
      for (const message of connection.end.receive()) handle(connection, message);
      if (connection.end.closed) {
        const gone = connection.player;
        connections.splice(i, 1);
        if (gone) {
          // Gone without logging out: saved as it was.
          void writeCharacter(gone);
          removePlayer(gone);
        }
      }
    }
    // Into the world: every player whose client is ready and whose dimension has loaded.
    for (const player of players.values()) {
      const entity = player.entity;
      const dimension = loaded.get(entity.dimension);
      if (entity.body || !player.arrived || !dimension) continue;
      const at = arrivalPoint(player.arrival, entity.dimension);
      entity.body = dimension.createBody(at.x, at.z);
      if (at.facing !== undefined) entity.body.face(at.facing);
      follow(entity);
      dimension.entities.set(entity.id, entity);
      if (player.arrival.lair && player.arrival.y !== undefined) restoreLair(entity, dimension, player.arrival.lair, player.arrival.y);
      delete player.arrival.lair;
      delete player.arrival.y;
      dimension.streamer.loadAround(entity.x, entity.z, pointsIn(entity.dimension));
      // A new character placed at its start for the first time: its point and first home kept.
      const travel = player.character?.travel;
      if (travel?.start !== undefined && player.arrival.start !== undefined) {
        const chosen = startPoint(startsOf.get(entity.dimension) ?? [], travel.start);
        if (chosen) {
          Object.assign(travel, { dimension: entity.dimension, x: at.x, z: at.z, facing: chosen.facing, home: { dimension: entity.dimension, ...chosen.home } });
          delete travel.start;
        }
      }
    }
    for (const [id, dimension] of loaded) dimension.streamer.update(pointsIn(id), CHUNK_BUDGET_MS);
    sinceMouths += deltaSeconds;
    if (sinceMouths >= 1) {
      sinceMouths = 0;
      nearMouths();
    }
    time += deltaSeconds;
    for (const player of players.values()) {
      const entity = player.entity;
      if (!entity.body) continue;
      player.playing += deltaSeconds;
      // Stunned, rooted or dead: the body stands (ABILITIES.md, *States on a unit*).
      const free = canMove(entity.combat?.flags);
      const input = free ? player.input : { moveX: 0, moveZ: 0, jump: false };
      const { x, y, z } = entity;
      entity.body.step(deltaSeconds, input, entityStat(rules, entity, "speed", 1));
      player.input = { ...player.input, jump: false };
      follow(entity);
      // Moved by its own doing - not pushed - breaks a cast that moving breaks.
      const tried = input.jump || input.moveX !== 0 || input.moveZ !== 0;
      if (entity.combat && tried && !entity.body.pushed && Math.hypot(entity.x - x, entity.y - y, entity.z - z) > 0.02) entity.combat.moved = true;
    }
    // Creatures think and move (CREATURES.md), then every magic runs.
    if (creatureSystem) {
      creatureSystem.step(deltaSeconds);
      if (options.onKill) for (const kill of creatureSystem.drainKills()) options.onKill(kill);
    }
    // ...and settlements' people stand, walk their rounds and bark (NPCS.md).
    npcSystem.step(deltaSeconds);
    questSystem.step();
    skills.step(loaded.values());
    for (const entity of escaping.splice(0)) escapeToTown(entity);
    const events = skills.drainEvents();
    itemSystem?.combatEvents(events);
    npcSystem.combatEvents(events.map((e) => e.event));
    questSystem.combatEvents(events.map((e) => e.event));
    // XP from what happened, and level-ups as combat events for those near (PROGRESSION.md).
    progression?.combatEvents(events);
    const progressed = progression?.drain() ?? null;
    if (progressed) {
      for (const [entity, list] of progressed) for (const event of list) progressEvents.push({ entity, event });
      if (progressEvents.length > 256) progressEvents.splice(0, progressEvents.length - 256);
    }
    // A level gained or a death is saved at once (FRONTEND.md, *When the server saves*).
    if (saves) {
      const now = new Set<number>();
      for (const [id, list] of progressed ?? []) if (list.some((e) => e.kind === "levelUp")) now.add(id);
      for (const { event } of events) if (event.kind === EVENT_KIND.death && players.get(event.target)?.character) now.add(event.target);
      for (const id of now) {
        const connection = connections.find((c) => c.player?.entity.id === id);
        const player = players.get(id);
        if (player?.character) void writeCharacter(player, connection);
      }
      if (time - lastAutosave >= (saves.interval ?? 30)) {
        lastAutosave = time;
        // A save still under way is not queued behind: the next one is due soon enough.
        if (writing.size === 0) void saveAll();
      }
    }
    itemSystem?.step(loaded.values());
    for (const dimension of loaded.values()) {
      stepResources(dimension.entities.values(), deltaSeconds);
      // A resource run out can hurt: breath at 0 is drowning (WATER.md).
      for (const entity of dimension.entities.values()) {
        const block = entity.resources;
        if (!block || entity.combat?.dead) continue;
        for (const index of block.has) {
          const share = rules.resources[index].hurtAtEmpty;
          if (share <= 0 || block.current[index] > 0) {
            emptyFor.delete(entity.id * 64 + index);
            continue;
          }
          // Once a second, so the log and the numbers over its head are a line a second, not thirty.
          const waited = (emptyFor.get(entity.id * 64 + index) ?? 0) + deltaSeconds;
          if (waited >= 1) {
            emptyFor.set(entity.id * 64 + index, waited - 1);
            skills.hurt(entity, block.max[rules.health] * share, rules.resources[index].harmName);
          } else emptyFor.set(entity.id * 64 + index, waited);
        }
      }
    }
    tick++;
    // What each client is told: the entities around its player, then where they have moved to.
    for (const connection of connections) {
      const entity = connection.player?.entity;
      const viewer = entity?.body ? entity : null;
      const around = viewer ? loaded.get(viewer.dimension)?.entities.values() ?? [] : [];
      const messages = connection.replicator.update(viewer, around, tick, connection.player?.ackSeq ?? 0, time, events);
      // Items go after the entity messages and before the snapshot, which is last.
      const snapshot = messages.pop()!;
      if (connection.items) messages.push(...connection.items.update(viewer, connection.replicator.known, findEntity));
      // Its own progress (PROGRESSION.md): whole when it changed or on arrival, and the step's events.
      if (progression && entity?.progress) {
        messages.push(...progressMessages(progression.ctx, entity, progressed?.get(entity.id), !connection.progressSent));
        connection.progressSent = true;
      }
      // ...and its standing with factions: whole on arrival, else what changed.
      if (entity?.standing) {
        const changed = connection.standingSent ? standingChanged.get(entity.id) : entity.standing.keys();
        const values = [...(changed ?? [])].map((faction): [string, number] => [faction, entity.standing!.get(faction) ?? 0]);
        if (values.length > 0 || !connection.standingSent) messages.push({ type: "standing", values });
        connection.standingSent = true;
      }
      // The quest marks over the NPCs near it, twice a second, when they changed.
      if (entity?.body && tick % 15 === 0) {
        const list: [number, string][] = [];
        for (const npc of npcSystem.debug.active(entity.dimension)) {
          if (Math.hypot(npc.x - entity.x, npc.z - entity.z) > MARK_RANGE) continue;
          const mark = questSystem.markerFor(entity, npc);
          if (mark) list.push([npc.id, mark]);
        }
        const sent = JSON.stringify(list);
        if (sent !== connection.marks) {
          connection.marks = sent;
          messages.push({ type: "markers", list });
        }
        // The map's pins: the NPCs further out too, with their marks and services, and the home.
        const npcs: MapPins["npcs"] = [];
        for (const npc of npcSystem.debug.active(entity.dimension)) {
          if (Math.hypot(npc.x - entity.x, npc.z - entity.z) > MAP_PIN_RANGE) continue;
          const mark = questSystem.markerFor(entity, npc) ?? "";
          const services = npcSystem.servicesOf(npc);
          // The quests behind the mark, for the map's tooltip: those to take or hand in first.
          const quests = mark ? questSystem.marksFor(entity, npc).map(({ def, mark: own }): PinQuest => [own, def.text.title, def.objectives.map((o) => o.line)]) : [];
          if (mark || services.length > 0) npcs.push([Math.round(npc.x * 10) / 10, Math.round(npc.z * 10) / 10, mark, services, npc.name, npc.title ?? "", quests]);
        }
        const player = connection.player;
        const home = player?.character?.travel.home ?? player?.quickHome;
        const pins = { type: "mapPins" as const, npcs, home: home && home.dimension === entity.dimension ? ([home.x, home.z] as [number, number]) : null };
        const pinsSent = JSON.stringify(pins);
        if (pinsSent !== connection.pins) {
          connection.pins = pinsSent;
          messages.push(pins);
        }
        if (connection.zonesSent !== entity.dimension && creatureSystem) {
          connection.zonesSent = entity.dimension;
          messages.push({ type: "mapZones", dimension: entity.dimension, zones: creatureSystem.debug.zones(entity.dimension).map((z): [number, number, number] => [z.id, z.levels[0], z.levels[1]]) });
        }
      }
      messages.push(snapshot);
      for (const message of messages) connection.end.send(message);
    }
    standingChanged.clear();
  }

  return {
    connect: (end) => {
      connections.push({ end, player: null, replicator: createReplicator(rules), items: itemSystem && options.items ? createItemReplicator(options.items, itemSystem) : null, progressSent: false, standingSent: false, marks: "", pins: "", zonesSent: "", selecting: false, entering: false, chatRate: createRateLimit() });
    },
    step,
    save: saveAll,
    get tick() {
      return tick;
    },
    get time() {
      return time;
    },
    debug: {
      rules,
      dimensions: loaded,
      players,
      entity: findEntity,
      skills,
      items: itemSystem,
      creatures: creatureSystem,
      delta,
      progression,
      progressEvents,
      changeStanding,
      starts: startsOf,
      npcs: npcSystem,
      quests: questSystem,
      nav,
    },
  };
}

/** A look a client asked for, kept to what one can be: names of a few plain characters, a u32 seed.
 *  Whether the names are races and outfits is the clients' business - the server never reads them. */
function cleanLook(look: EntityAppearance): EntityAppearance {
  const name = (s: unknown): string => (typeof s === "string" && /^[A-Za-z0-9_-]{0,32}$/.test(s) ? s : "");
  const choices = cleanChoices(look.choices);
  return { seed: Number(look.seed) >>> 0, race: name(look.race), outfit: name(look.outfit), sex: look.sex === "male" || look.sex === "female" ? look.sex : "", ...(choices ? { choices } : {}) };
}
