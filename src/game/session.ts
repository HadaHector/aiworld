import { pointerTravel } from "../player/thirdPersonCamera";
import { createDungeonPresence, type DungeonPresence } from "./dungeonPresence";
import type { DungeonMessage } from "../sim/protocol";
import { createQuestMirror } from "./questMirror";
import { createQuestItemLooks, setQuestItemLooks } from "../ui/questItemLook";
import { createQuestLog, objectiveLines } from "../ui/questLog";
import { renderText } from "../sim/text";
import { createNpcWindow } from "../ui/npcWindow";
import { castForSettlement } from "../sim/npcs/cast";
import { tierOf } from "../sim/factions";
import type { Engine } from "@babylonjs/core";
import { nextPaint } from "../world/world";
import { PROTOCOL_VERSION, type ClientMessage, type EntityMotion, type Transfer } from "../sim/protocol";
import { createEntityMirror } from "./entityMirror";
import { createEntityMeshes, type EntityMeshes } from "./entityMeshes";
import { createEntityPanel } from "../debug/entityPanel";
import { regionRadius, spawnMarks } from "../debug/spawnLayer";
import { describeEntity } from "../sim/entityText";
import { createDimensionView, type DimensionView, type ViewSettings } from "./dimensionView";
import { graphicsSettings } from "./graphicsSettings";
import { DEFAULT_AMBIENT_OCCLUSION } from "../world/lighting/ambientOcclusion";
import type { Minimap, MinimapSettings } from "../ui/minimap";
import { describeMemory, memoryReport } from "../debug/memoryPanel";
import type { PositionPanel, ViewSnapshot } from "../debug/positionPanel";
import type { LoadingScreen } from "../ui/loadingScreen";
import type { MusicControl } from "../ui/musicControl";
import { createGameFeedback, type GameFeedback } from "./feedback";
import { welcomeProblems, type Connection } from "./connection";
import { createLocalChannel } from "../sim/channel";
import type { WorldContent } from "../world/content/worldContent";
import type { GameMusic } from "../music/gameMusic";
import { BIOME_STYLES, BOSS_STYLE, BUILDING_STYLES, DEFAULT_STYLE, DUNGEON_STYLES } from "../music/places";
import { createBelongingsMirror } from "./belongingsMirror";
import { gearOfItems } from "./itemGear";
import { createInventoryScreen, createLootWindow } from "../ui/inventoryScreen";
import { GROUND_ITEM_TEMPLATE } from "../sim/items/itemSystem";
import { appearanceOf, type PlayerLook } from "./playerBody";
import { createBodyKit } from "./characterBody";
import { createBeastKit } from "./beastBody";
import { createCombatHud } from "./combatHud";
import { createChatCommands } from "./chatCommands";
import type { CommandDef } from "../sim/chat/chat";
import { createFloatingText, type FloatingText } from "./floatingText";
import { createProgressMirror } from "./progressMirror";
import { createProgressPanel } from "../ui/progressPanel";
import { createLevelUpScreen } from "../ui/levelUpScreen";
import { createRuleBook } from "../ui/ruleBook";
import { createMenuBar } from "../ui/menuBar";
import { createActionBar } from "../ui/actionBar";
import { createSpellBook } from "../ui/spellBook";
import { dock, type Hud } from "../ui/hud";
import { BUTTON_CLASS, DIM, GOLD, HEADING, PANEL, TITLE_FONT } from "../ui/theme";
import { createHealthBars, type HealthBars } from "./healthBars";
import { createNameplates, isNpc, type Nameplates } from "./nameplates";
import { nextEnemy } from "./targeting";
import { EVENT_KIND } from "../sim/skills/events";
import { FLAG } from "../sim/skills/flags";
import { attackIcon, loadIconSets, loadItemUseIcons } from "../ui/icons";
import { loadMarkerKinds, npcMarkers, type MapMarker, type MarkerLine } from "../map/markers";
import { mouthSite } from "../sim/dungeons";
import { PLAYER_TEMPLATE } from "../sim/rules/gameRules";
import { MAX_ZOOM } from "../ui/mapView";
import { createWorldMap } from "../ui/worldMap";
import { questColour } from "../sim/quests/quest";
import { COLOURS } from "../ui/questLog";
import { bookRequirement } from "../sim/progression/books";
import { levelGains } from "../sim/progression/levelUp";
import { REFUSALS } from "../ui/progressPanel";
import { refusalText, setTooltipContext } from "../ui/inventoryScreen";
import { createNavCells, createNavDebug, type NavDebug } from "./navDebug";

/** The animation a body plays while it casts (animations/castLoop.json5). */
const CAST_LOOP = "castLoop";

/** What lasts the whole page, that a session draws into and plays through (see FRONTEND.md). */
export interface Page {
  engine: Engine;
  canvas: HTMLCanvasElement;
  loadingScreen: LoadingScreen;
  /** Stops on the loading screen with what went wrong. */
  failLoading: (title: string, error: unknown) => never;
  hud: Hud;
  minimap: Minimap;
  positionPanel: PositionPanel;
  musicControl: MusicControl;
  music: GameMusic;
}

/** Who the player is, until characters are saved and chosen (FRONTEND.md, *Dev shortcut*). */
export interface QuickCharacter {
  name: string;
  look: PlayerLook;
  /** Whether `look.race` was chosen, rather than left to the people's. */
  raceGiven: boolean;
  /** Slot to origin id; anything else is ignored. */
  origins: Record<string, string>;
  /** Debug: the dimension to start in, "" for the server's choice. */
  dimension: string;
}

export interface SessionOptions {
  /** The world's server, and the rules its seed and config made (game/connection.ts). */
  connection: Connection;
  /** Who plays: a quick, unsaved character made from these (`?play`), or a saved one by id, chosen
   *  from the connection's character list (FRONTEND.md, *Handshake*). */
  enter: { quick: QuickCharacter } | { character: string; dimension?: string };
  /** Leaves the game from its pause menu: to the world's characters, or the main menu (FRONTEND.md,
   *  *In the game*). Left out - a quick game - the menu offers the main menu by reloading the page
   *  without `?play`. */
  leave?: (toMenu: boolean) => void;
}

/** One world being played: what `dispose` takes down again, leaving the page as it found it. */
export interface Session {
  /** Sounds and effects, for the page's volume and shake settings. */
  feedback: GameFeedback;
  /** Moves the view - the position panel's Go. */
  goto: (target: Partial<ViewSnapshot> & { x: number; z: number }) => void;
  dispose: () => void;
}

/**
 * Plays a character in a world, over its connection: builds the HUD's windows, bars and keys around
 * it, and draws the dimensions the server sends it to. Resolves once the first one is drawn; throws
 * (with the loading screen stopped on why) if the server will not let the character in.
 */
export async function startSession(page: Page, options: SessionOptions): Promise<Session> {
  const { engine, canvas, loadingScreen, hud, minimap, positionPanel, musicControl, music } = page;
  const { connection } = options;
  const { seed, server, client } = connection;
  // Every listener on the window and canvas goes when the session does.
  const listening = new AbortController();
  const signal = listening.signal;
  function listenWindow<K extends keyof WindowEventMap>(type: K, handler: (e: WindowEventMap[K]) => void): void {
    window.addEventListener(type, handler, { signal });
  }
  function listenCanvas<K extends keyof HTMLElementEventMap>(type: K, handler: (e: HTMLElementEventMap[K]) => void): void {
    canvas.addEventListener(type, handler, { signal });
  }
  /** What else stops when the session does: listeners on the HUD, buttons put in its regions. */
  const unlisten: (() => void)[] = [];

  // The packs as this world's config keeps them, and the rules its seed made of them.
  const { packSet, startContent, game: gameRules, items: itemRules, creatures: creatureRules, progression: progressionRules, feedback: feedbackRules } = connection.rules;

  const quick = "quick" in options.enter ? options.enter.quick : null;
  // Who the player is, as far as their body goes: a quick character's from its options, a saved
  // one's as Entered says (see CHARACTERS.md).
  const playerLook: PlayerLook = quick ? { ...quick.look } : { race: "human", outfit: "scout", seed: 7 };
  // Who a quick player is in the game's rules - its origins (see PROGRESSION.md, *Origins*), one per
  // slot. A slot left out or named wrong takes its default.
  const requestedOrigins: Record<string, string> = {};
  for (const slot of progressionRules.config.slots) {
    const id = quick?.origins[slot.id];
    const origin = id === undefined ? undefined : progressionRules.origins[progressionRules.originIndex.get(id) ?? -1];
    requestedOrigins[slot.id] = origin && origin.slot === slot.id ? origin.id : slot.default;
  }
  // A people's body race is the player's unless the character names one.
  if (quick && !quick.raceGiven) {
    for (const id of Object.values(requestedOrigins)) {
      const look = progressionRules.origins[progressionRules.originIndex.get(id) ?? -1]?.raw.look;
      if (look && typeof look === "object" && typeof (look as { race?: unknown }).race === "string") playerLook.race = (look as { race: string }).race;
    }
  }
  /** Races, gear and outfits for everyone else's bodies, resolved once. */
  loadIconSets(packSet.sources);
  loadItemUseIcons(itemRules);
  const markerKinds = loadMarkerKinds(packSet.sources);
  const bodyKit = createBodyKit(packSet.sources);
  /** Beast body plans (BEASTS.md), and each creature kind's traits this world. */
  const beastKit = createBeastKit(packSet.sources, (id) => creatureRules.kinds.get(id)?.traits ?? []);

  let playerId = -1;
  let intentSeq = 0;

  /** The dimension being drawn - null while travelling, between one and the next. */
  let view: DimensionView | null = null;
  /** Creatures' ways drawn, while asked for (`__aiworld.creatures.showPaths`). */
  let navDebug: NavDebug | null = null;
  /** The surface's nav cells marked, while asked for (`__aiworld.creatures.showNav`). */
  let navCells: NavDebug | null = null;
  /** The dungeon the player is in, drawn in the view (DUNGEONS.md). */
  let dungeon: DungeonPresence | null = null;
  /** A Transfer not acted on yet: the next frame starts building where it leads. */
  let pendingTransfer: Transfer | null = null;
  /** The quest marks over NPCs now, by entity. */
  const shownMarks = new Map<number, string>();
  /** The NPCs and home the server last put on the map (MapPins), as markers. */
  let pinMarkers: MapMarker[] = [];
  /** Each zone's level band, by area id, in the dimension the server last said (MapZones). */
  let zoneLevels = new Map<number, [number, number]>();
  /** The client's own layout, kept in the character's record by the server and never read by it
   *  (FRONTEND.md, *Saves*): the action bar's slots and the minimap's settings (MAP.md). */
  const savedInterface: { actionBar?: unknown; minimap?: unknown; worldMap?: unknown } = {};
  let interfaceSave: ReturnType<typeof setTimeout> | null = null;
  /** Sends it a moment after the last change, so a turn of the mouse wheel is one save. */
  function saveInterface(): void {
    if (quick) return;
    if (interfaceSave) clearTimeout(interfaceSave);
    interfaceSave = setTimeout(() => {
      interfaceSave = null;
      client.send({ type: "saveInterface", value: JSON.stringify(savedInterface) });
    }, 1000);
  }
  minimap.onSettings = (settings) => {
    savedInterface.minimap = settings;
    saveInterface();
  };
  // The world map (M, and the minimap's button): the same tiles and markers, larger (MAP.md).
  const worldMap = createWorldMap();
  minimap.onOpenMap = () => worldMap.open();
  worldMap.onChoices = (choices) => {
    savedInterface.worldMap = { markers: choices };
    saveInterface();
  };
  worldMap.setDescribe((x, z) => {
    const world = view?.world;
    if (!world) return { text: "Map", colour: GOLD };
    const area = world.sampleTerrain(x, z).primaryAreaId;
    const name = world.areaNames.get(area) ?? "Uncharted";
    const levels = zoneLevels.get(area);
    if (!levels) return { text: name, colour: GOLD };
    const band = levels[0] === levels[1] ? `${levels[0]}` : `${levels[0]}-${levels[1]}`;
    return { text: `${name}, ${band}`, colour: COLOURS[questColour(gameRules.quests, levels[0], ownLevel())] };
  });
  /** The dungeons' entrances (DUNGEONS.md): each mausoleum's door - worked out once per dimension. */
  let mouths: { world: unknown; markers: MapMarker[] } | null = null;
  function dungeonMarkers(): MapMarker[] {
    const world = view?.world;
    if (!world) return [];
    if (mouths?.world !== world) {
      const markers = [
        ...world.compoundLayouts.flatMap((layout) =>
          layout.buildings.flatMap((b): MapMarker[] => {
            const site = mouthSite(world, b);
            return site ? [{ kind: "dungeon", x: site.x, z: site.z, title: "Crypt" }] : [];
          }),
        ),
        ...world.caveMouths.map((m): MapMarker => ({ kind: "dungeon", x: m.x, z: m.z, title: m.style === "mine" ? "Mine" : "Cave" })),
      ];
      mouths = { world, markers };
    }
    return mouths.markers;
  }
  /** What is on the map now (MAP.md, *Where they come from*): the quest marks over NPCs, the tracked
   *  quests' areas, and the creatures the player can see. */
  function mapMarkers(): MapMarker[] {
    const markers: MapMarker[] = [...pinMarkers, ...dungeonMarkers()];
    for (const link of view?.content.dimension.links ?? []) markers.push({ kind: "link", x: link.at.x, z: link.at.z, title: `To ${link.to}` });
    for (const [id, active] of quests.active) {
      const def = quests.defs.get(id);
      if (!def || active.state !== "active" || !questLog.isTracked(id)) continue;
      const title = renderText(def.text.title, gameRules.text);
      // The tooltip: the quest and the objectives the area is for, with their counts.
      const lines = objectiveLines(def, active, gameRules.text);
      const detail = (only: number | null): MarkerLine[] => lines.filter((_, i) => only === null || i === only).map((l): MarkerLine => ({ kind: l.done ? "done" : "objective", text: l.text }));
      // Where it sends you: a gathering's or a place's area, a hunt's ground (QUESTS.md, *Levels*).
      def.objectives.forEach((o, i) => {
        if ("area" in o && o.area && o.area.dimension === currentDimension) markers.push({ kind: "questArea", x: o.area.x, z: o.area.z, radius: o.area.radius, title, detail: detail(i) });
      });
      for (const w of def.where) if (w.dimension === currentDimension) markers.push({ kind: "questArea", x: w.x, z: w.z, radius: w.radius, title, detail: detail(null) });
    }
    for (const entity of mirror.entities.values()) {
      if (entity.id === playerId || entity.templateId === PLAYER_TEMPLATE) continue;
      const hostility = entity.template?.hostility;
      // Creatures only: not a chest, which has no stats.
      if ((hostility !== "hostile" && hostility !== "neutral") || !entity.template?.hasStats || (entity.flags & (1 << FLAG.dead)) !== 0) continue;
      markers.push({ kind: hostility === "hostile" ? "creatureHostile" : "creatureNeutral", x: entity.x, z: entity.z, title: entity.name });
    }
    return markers;
  }
  /** Quests on the debug map (M): the marked NPCs where they stand, the objectives' areas. */
  function drawQuestMap(): void {
    const marks: { x: number; z: number; radius: number; mark: string; colour: string; title: string }[] = [];
    for (const [id, mark] of shownMarks) {
      const npc = mirror.entities.get(id);
      if (npc) marks.push({ x: npc.x, z: npc.z, radius: 0, mark: mark[0], colour: mark.endsWith("grey") ? "#9a9a9a" : "#f2d64b", title: npc.name });
    }
    for (const [id, active] of quests.active) {
      const def = quests.defs.get(id);
      if (!def || active.state !== "active") continue;
      const title = renderText(def.text.title, gameRules.text);
      for (const o of def.objectives) if ((o.kind === "gather" || o.kind === "reach") && o.area.dimension === currentDimension) marks.push({ ...o.area, mark: "", colour: "", title });
      for (const w of def.where) if (w.dimension === currentDimension) marks.push({ ...w, mark: "", colour: "", title });
    }
    view?.debugMap.setQuestMarks(marks);
  }
  /** The character's quests, as the server last said (QUESTS.md). */
  const quests = createQuestMirror();
  /** Whether the own player may take a quest's ground object (QUESTS.md, *Ground objects*): they stand for
   *  everyone, but only one with the gathering open - its object, in its area - can take one, and sees it glint. */
  const takeable = (entity: { templateId: string; name: string; x: number; z: number }): boolean => {
    if (entity.templateId !== gameRules.quests.objects.template) return false;
    for (const [id, active] of quests.active) {
      const def = quests.defs.get(id);
      if (!def || active.state !== "active") continue;
      const open = def.objectives.some((o, i) => o.kind === "gather" && o.object === entity.name && (active.counts[i] ?? 0) < o.count && Math.hypot(entity.x - o.area.x, entity.z - o.area.z) <= o.area.radius + 2);
      if (open) return true;
    }
    return false;
  };
  // Quest items are named for their quest line, from the quests this client has been told of.
  setQuestItemLooks(createQuestItemLooks(() => quests.defs, () => gameRules.text));
  /** The own character's level, for quests' colours. */
  const ownLevel = (): number => {
    const own = mirror.entities.get(playerId);
    const level = gameRules.statIndex.get("level");
    return (level !== undefined ? own?.stats.get(level) : undefined) ?? 1;
  };
  /** The character's standing with factions that keep reputation, as the server last said. */
  const standing = new Map<string, number>();
  /** Whether the whole standing has been told since entering: changes after it chime. */
  let standingTold = false;
  /** Set while a dimension is being built: no frames are drawn and the server is not stepped. */
  let entering = false;
  /** Where the player is, as the last snapshot that had it said - null since the last Transfer. */
  let me: EntityMotion | null = null;
  /** Every entity the server has told this page of (see ENTITIES.md) - cleared on each Transfer. */
  const mirror = createEntityMirror(gameRules);
  /** The own player's bag, bank, equipment, wallet and open loot (see ITEMS.md) - as the server says. */
  const belongings = createBelongingsMirror();
  /** The own player's disciplines, talents and what it has learned (see PROGRESSION.md). */
  const progressMirror = createProgressMirror();
  /** The other entities drawn in the current view's scene. */
  let entityMeshes: EntityMeshes | null = null;
  /** Damage and healing numbers over the units the own player fights, in the current view. */
  let floatingText: FloatingText | null = null;
  let healthBars: HealthBars | null = null;
  let nameplates: Nameplates | null = null;
  /** The unit the player has selected (see ABILITIES.md): 0 for none. */
  let targetId = 0;
  /** Why the server last refused what was asked - entering the world, above all. */
  let refusal = "";
  /** The pause menu is open (FRONTEND.md, *In the game*); the world waits meanwhile, as single
   *  player has its server in the page. */
  let menuOpen = false;
  const pausable = true;
  const paused = (): boolean => menuOpen && pausable;

  /** Applies whatever the server has said since last time - where the player is now, above all. */
  function takeServerMessages(): void {
    for (const message of client.receive()) {
      // What the own player wears goes on its body (ITEMS.md, *Equipment*).
      if (message.type === "entityGear" && message.id === playerId) view?.dress(gearOfItems(itemRules, message.gear));
      if (mirror.apply(message)) continue;
      // The loot closing gets the player up from kneeling at it (the server knelt them when it opened).
      if (message.type === "loot" && message.entity === 0) view?.character.stop("kneel");
      if (belongings.apply(message)) continue;
      if (progressMirror.apply(message)) continue;
      if (message.type === "welcome") {
        // A quick player's Welcome; a saved one's came to the character list.
        if (message.playerId) playerId = message.playerId;
        for (const problem of welcomeProblems(message, seed, connection.rules)) console.warn(problem);
      } else if (message.type === "entered") {
        playerId = message.playerId;
        const look = message.look;
        Object.assign(playerLook, { race: look.race || "human", outfit: look.outfit || "scout", sex: look.sex || undefined, seed: look.seed, choices: look.choices });
        // The action bar and the minimap as the character left them (its record's `interface`).
        let kept: { actionBar?: unknown; minimap?: Partial<MinimapSettings> } = {};
        try {
          kept = message.interface ? JSON.parse(message.interface) : {};
          if (kept.actionBar) actionBar.setLayout(JSON.stringify(kept.actionBar));
        } catch {
          // Not a layout: the default bar.
        }
        savedInterface.actionBar = kept.actionBar;
        savedInterface.minimap = kept.minimap;
        minimap.applySettings({ shown: true, zoom: MAX_ZOOM, markers: {}, ...kept.minimap });
        const keptChoices = (kept as { worldMap?: { markers?: Record<string, boolean> } }).worldMap?.markers;
        worldMap.choices = keptChoices && typeof keptChoices === "object" ? { ...keptChoices } : {};
        savedInterface.worldMap = { markers: worldMap.choices };
      } else if (message.type === "mapPins") {
        pinMarkers = message.npcs.flatMap(([x, z, mark, services, name, title, pinQuests]) => {
          // Under the name, the quests behind its mark - to take, to hand in - with their objectives.
          const detail = (pinQuests ?? []).flatMap(([own, questTitle, lines]): MarkerLine[] => [
            { kind: "quest", mark: own, text: renderText(questTitle, gameRules.text) },
            ...(own.startsWith("!") ? lines.map((line): MarkerLine => ({ kind: "objective", text: renderText(line, gameRules.text) })) : []),
          ]);
          return npcMarkers(markerKinds, x, z, mark, services, title ? `${name} <${title}>` : name, detail);
        });
        if (message.home) pinMarkers.push({ kind: "home", x: message.home[0], z: message.home[1], title: "Home" });
        minimap.invalidate();
      } else if (message.type === "mapZones") {
        zoneLevels = new Map(message.zones.map(([area, low, high]) => [area, [low, high]]));
      } else if (message.type === "saved") {
        savedMark.show();
      } else if (message.type.startsWith("quest")) {
        // Quests: the mirror, and a sound for what moved (FEEDBACK.md's client events).
        queueMicrotask(drawQuestMap);
        for (const change of quests.apply(message) ?? []) {
          const event = ({ accepted: "questAccept", progress: "questProgress", objectiveDone: "questObjectiveDone", ready: "questReady", failed: "questFailed", done: "questComplete", removed: "questAbandon", refused: "uiError" } as const)[change.what];
          feedback.client(event, { source: playerId, target: playerId, skill: null, crit: false, periodic: false });
          if (change.what === "refused") npcWindow.refused(quests.refused?.reason ?? "");
          if (change.what === "done") npcWindow.handedIn(change.quest);
        }
      } else if (message.type === "markers") {
        queueMicrotask(drawQuestMap);
        // Over the NPCs in view: "!" and "?" (QUESTS.md, *Markers*).
        for (const [id] of shownMarks) if (!message.list.some(([m]) => m === id)) nameplates?.setMark(id, "", "");
        shownMarks.clear();
        for (const [id, mark] of message.list) {
          shownMarks.set(id, mark);
          nameplates?.setMark(id, mark.startsWith("!") ? "!" : "?", mark.endsWith("grey") ? "#9a9a9a" : "#f2d64b");
        }
      } else if (message.type === "npcWindow") {
        const npc = mirror.entities.get(message.npc);
        npcWindow.open(message, npc?.name ?? "", npc?.title ?? "");
      } else if (message.type === "npcDone") {
        // Bought, sold, mended, made home: a sound, and the window asked for again (what it offers changed).
        const event = ({ buy: "shopBuy", sell: "shopSell", repair: "repair", home: "setHome" } as const)[message.what];
        feedback.client(event, { source: playerId, target: message.npc, skill: null, crit: false, periodic: false });
        if (npcWindow.npc === message.npc) client.send({ type: "talk", npc: message.npc });
      } else if (message.type === "npcRefused") {
        npcWindow.refused(message.reason);
        feedback.client("uiError", { source: playerId, target: message.npc, skill: null, crit: false, periodic: false });
      } else if (message.type === "bark") {
        // An NPC says something (NPCS.md, *Barks*): over its head.
        nameplates?.bark(message.npc, renderText({ text: message.text, args: message.args }, gameRules.text));
      } else if (message.type === "standing") {
        // Whole on arrival (NPCS.md, *Factions*), else what changed: a chime for standing gained.
        const gained = standingTold && message.values.some(([faction, value]) => value > (standing.get(faction) ?? -Infinity));
        standingTold = true;
        for (const [faction, value] of message.values) standing.set(faction, value);
        if (gained) feedback.client("standingChange", { source: playerId, target: playerId, skill: null, crit: false, periodic: false });
      } else if (message.type === "chatEvent") {
        const words = message.typed ? message.text : toWords(message.text, message.args);
        combatHud.chat.add(message.channel === "say" ? "say" : "system", words, message.fromName);
        if (message.channel === "say" && message.from !== playerId) feedback.client("uiClick", { source: playerId, target: playerId, skill: null, crit: false, periodic: false });
      } else if (message.type === "commandList") {
        serverCommands = message.commands.map((c) => ({ id: c.id, aliases: c.aliases, usage: c.usage, summary: c.summary, dev: c.dev, owner: "server", args: c.args.map((a) => ({ name: a.name, kind: a.kind as never, optional: a.optional, names: a.names as never, extra: a.extra })) }));
      } else if (message.type === "refused") {
        refusal = message.reason;
      } else if (message.type === "dungeon") {
        void showDungeon(message);
      } else if (message.type === "transfer") {
        pendingTransfer = message;
        me = null;
        targetId = 0;
        mirror.clear();
        belongings.clear();
      } else if (message.type === "combatEvents") {
        // Animations are played on the body they are for: a skill's by name, and while a spell is
        // cast the casting loop, until the cast is done, fails, stops or is broken. Everything goes
        // in the combat log.
        const play = (id: number, name: string): void => (id === playerId ? view?.character.play(name) : entityMeshes?.play(id, name));
        const stop = (id: number, name: string): void => (id === playerId ? view?.character.stop(name) : entityMeshes?.stop(id, name));
        for (const event of message.events) {
          if (event.kind === EVENT_KIND.animation && event.name) play(event.source, event.name);
          else if (event.kind === EVENT_KIND.castStart) play(event.source, CAST_LOOP);
          else if (event.kind === EVENT_KIND.castDone || event.kind === EVENT_KIND.castFailed || event.kind === EVENT_KIND.castStopped) stop(event.source, CAST_LOOP);
          else if (event.kind === EVENT_KIND.interrupted) stop(event.target, CAST_LOOP);
        }
        combatHud.log(message.events);
        floatingText?.add(message.events);
        feedback.events(message.events);
      } else if (message.type === "snapshot") {
        const mine = message.entities.find((p) => p.id === playerId);
        if (mine) {
          me = mine;
          view?.character.show(mine, ((mirror.entities.get(playerId)?.flags ?? 0) & (1 << FLAG.dead)) !== 0);
        }
      }
    }
  }
  /**
   * Draws the dungeon the server put the player in, or drops it (DUNGEONS.md): one entered as a space
   * of its own behind the loading screen until its torches are baked, a seamless one as it is walked.
   */
  async function showDungeon(message: DungeonMessage): Promise<void> {
    const v = view;
    if (!v || !dungeon) return;
    const screen = message.entry === "space";
    if (screen) {
      entering = true;
      loadingScreen.show();
    }
    try {
      await dungeon.receive(message, (phase, done, total) => screen && loadingScreen.update(phase, done, total));
    } catch (error) {
      console.error("The dungeon could not be drawn.", error);
    }
    if (!screen || view !== v) return;
    loadingScreen.update("Compiling shaders and drawing the first frame", 0, 0);
    await nextPaint();
    v.scene.render();
    loadingScreen.hide();
    entering = false;
  }
  /** Sends a command and has the server take it at once, so a teleport is done when this returns -
   *  what the console's `goto` and the map's clicks always had. */
  function command(message: ClientMessage): void {
    client.send(message);
    server.step(0);
    takeServerMessages();
  }
  /** Asks the server to move the player to another dimension, and starts building where it sends it -
   *  at once rather than on the next frame, which a background tab never draws. */
  function travel(dimension: string): void {
    if (entering) return;
    command({ type: "travel", dimension });
    if (pendingTransfer) void follow(false);
  }

  // What the settings panel sets, kept from one dimension to the next.
  const settings: ViewSettings = { graphics: graphicsSettings(), wireframe: false, aoLook: { strength: DEFAULT_AMBIENT_OCCLUSION.strength, radius: DEFAULT_AMBIENT_OCCLUSION.radius }, timeOfDay: 12 };

  // Windows opening and closing, the action bar's drags (FEEDBACK.md).
  queueMicrotask(() => feedback.watchScreens(hud.windows, hud.talk, hud.dialogs));
  // Sounds, effects and hit feel for what happens (see FEEDBACK.md), from the combat events.
  const feedback = createGameFeedback({
    rules: feedbackRules,
    game: gameRules,
    items: itemRules,
    kit: bodyKit,
    mirror,
    player: () => playerId,
    target: () => targetId,
    ownOutfit: () => playerLook.outfit,
    takeable,
    volume: musicControl.effects,
    ambienceVolume: musicControl.ambience,
    bodyPlace: (unit, bone, out) => (unit === playerId ? (view?.character.place(bone, out) ?? false) : (entityMeshes?.place(unit, bone, out) ?? false)),
    feelable: (unit) => (unit === playerId ? (view?.character.feelable() ?? null) : (entityMeshes?.feelable(unit) ?? null)),
    say: (unit, label, colour) => floatingText?.say(unit, label, colour),
    shake: musicControl.shake,
    steps: (unit) => (unit === playerId ? (view?.character.steps() ?? -1) : (entityMeshes?.steps(unit) ?? -1)),
    belongings,
  });

  /**
   * Tears down the dimension being drawn. Not inside `enter`: an async function's suspended frame can
   * keep its locals - the old view among them - alive across every await of the next build, and a
   * full-size world needs all the memory the last one held.
   */
  function leave(): void {
    if (!view) return;
    settings.timeOfDay = view.world.getTimeOfDay();
    const old = view;
    view = null;
    dungeon?.dispose();
    dungeon = null;
    minimap.setCache(null);
    worldMap.setCache(null);
    entityMeshes?.dispose();
    feedback.setScene(null);
    floatingText?.dispose();
    floatingText = null;
    healthBars?.dispose();
    healthBars = null;
    nameplates?.dispose();
    nameplates = null;
    entityMeshes = null;
    old.dispose();
  }

  /**
   * Builds the dimension a Transfer sends the player to, behind the loading screen: the old view torn
   * down first, then the new content, scene and world; the server handed the page's build; Arrived
   * said; and the first frame drawn once the server has put the body in. Joining goes through here
   * too - the server's first message after Welcome is a Transfer.
   */
  async function enter(transfer: Transfer, resume: boolean): Promise<void> {
    entering = true;
    // Already up on the first load, timing from the page's start.
    if (view) loadingScreen.show();
    leave();

    let content: WorldContent;
    try {
      content = transfer.dimension === startContent.dimension.id ? startContent : packSet.resolve(transfer.dimension);
    } catch (error) {
      page.failLoading(`The content for "${transfer.dimension}" could not be loaded`, error);
    }
    const next = await createDimensionView({
      engine,
      canvas,
      content,
      seed: transfer.seed,
      arrival: { x: transfer.x, z: transfer.z, start: transfer.start },
      settings,
      onProgress: (phase, completed, total) => loadingScreen.update(phase, completed, total),
      teleport: (x, z) => command({ type: "teleport", x, z }),
      travel,
      packs: packSet.sources,
      look: playerLook,
      hud: { graphics: hud.options.graphics, addGraphicsReset: (reset) => hud.options.addReset("graphics", reset), debugSettings: hud.debug.settings, debugStats: hud.debug.stats },
    });
    connection.provide(transfer.dimension, next.shared);
    view = next;
    // The debug map's creature layer (debug/spawnLayer.ts), from this page's own server: single player only.
    if (server.debug.creatures) {
      const dimension = transfer.dimension;
      next.debugMap.setSpawnSource({
        points: (region) => ({
          marks: spawnMarks(server.debug.creatures?.debug.points(dimension, region.x, region.z, regionRadius(region)) ?? [], region, (key) => server.debug.delta.get(key) !== undefined),
          playerLevel: progressMirror.progress?.disciplines.find((d) => d.discipline === progressionRules.config.level)?.level ?? null,
        }),
      });
    }
    dungeon = createDungeonPresence(next, connection.rules.dungeons, feedback.flames);
    minimap.setCache(next.mapTiles);
    worldMap.setCache(next.mapTiles);
    const world = next.world;
    floatingText = createFloatingText(next.scene, mirror, gameRules, () => playerId);
    healthBars = createHealthBars(next.scene, mirror, gameRules, () => playerId);
    nameplates = createNameplates(next.scene, mirror, () => playerId);
    feedback.setScene(next.scene, next.world);
    entityMeshes = createEntityMeshes(next.scene, mirror, gameRules, () => playerId, {
      kit: bodyKit,
      worldSeed: transfer.seed,
      onBody: (meshes) => meshes.forEach((mesh) => world.castShadow(mesh)),
      items: itemRules,
      beasts: beastKit,
      props: { find: (id) => next.content.props.find((p) => p.id === id), building: next.world.buildingMaterial },
    });
    client.send({ type: "arrived" });
    // The server puts the body in once it has the dimension too - a moment, as its load resolves.
    while (!me) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      server.step(0);
      takeServerMessages();
    }
    next.scene.onBeforeRenderObservable.add(frame);
    // Back where the page was last left, so a reload after a change shows the same spot.
    const resumeView = resume ? next.lastView.restore() : null;
    if (resumeView) next.gotoView(resumeView);

    // Render one frame explicitly before revealing the world, so the overlay never fades to a blank
    // canvas. Deliberately not hooked to onAfterRenderObservable/the render loop: those are driven by
    // requestAnimationFrame, which the browser pauses in a background tab - loading the page in one
    // would otherwise leave the loading screen up indefinitely.
    loadingScreen.update("Compiling shaders and drawing the first frame", 0, 0);
    // A paint for that line first - or a moment's wait, in a background tab, which never paints.
    await nextPaint();
    next.scene.render();
    loadingScreen.hide();
    entering = false;
  }

  /** One frame of the dimension being drawn - run before its scene renders. */
  function frame(): void {
    const v = view;
    if (!v) return;
    const { world, character, camera, spectator } = v;
    // Paused, the server is not stepped and nothing is asked of it: the world waits.
    if (paused()) return;
    const deltaSeconds = engine.getDeltaTime() / 1000;
    // The world streams, and its weather and light follow, wherever is being looked from: the player,
    // or the spectator camera while it flies.
    // What the player wants, to the server; the server steps; where the player is, back. While the
    // spectator camera flies the keys are its own, and the player stands.
    const started = performance.now();
    const intent = spectator.active ? { moveX: 0, moveZ: 0, jump: false } : character.readIntent(camera);
    intentSeq = (intentSeq + 1) & 0xffff;
    client.send({ type: "intent", seq: intentSeq, ...intent });
    for (const extra of extraPlayers) extra.step();
    server.step(deltaSeconds);
    takeServerMessages();
    if (pendingTransfer) return;
    if (targetId && !mirror.entities.has(targetId)) setTarget(0);
    entityMeshes?.setTarget(targetId);
    entityMeshes?.update();
    combatHud.update(targetId);
    actionBar.update();
    floatingText?.update();
    healthBars?.update(targetId);
    nameplates?.update(targetId);
    // Walked away from the NPC talked to: the window closes.
    if (npcWindow.visible) {
      const npc = mirror.entities.get(npcWindow.npc);
      const own = mirror.entities.get(playerId);
      if (!npc || (own && Math.hypot(npc.x - own.x, npc.z - own.z) > 8)) npcWindow.close();
    }
    if (!spectator.active) {
      v.playerLights.update(deltaSeconds);
      v.placeLabels.update(character.mesh.position, v.scene.activeCamera);
      v.collisionPanel.addPlayerMs(performance.now() - started);
      v.cameraCollision.update(deltaSeconds);
    }
    const body = character.mesh.position;
    dungeon?.update(body.x, body.y, body.z);
    const focus = spectator.active ? spectator.camera.position : character.mesh.position;
    world.updateChunks(focus.x, focus.z);
    v.debugMap.updateMarker(focus.x, focus.z, camera.alpha);
    const here = world.sampleTerrain(focus.x, focus.z);
    const zoneName = world.areaNames.get(here.primaryAreaId) ?? "Uncharted";
    // Under the minimap: the settlement the player is in, else the zone.
    const weather = world.weather.describe(here.primaryAreaId);
    const settlement = world.settlements.find((s) => Math.hypot(s.x - focus.x, s.z - focus.z) <= s.radius);
    minimap.setPlace(settlement?.name ?? zoneName, `${zoneName} (${here.primaryBiome.name})${weather ? ` · ${weather}` : ""}`);
    // The camera looks along -(cos alpha, sin alpha) across the ground, as the debug map draws it.
    minimap.update(focus.x, focus.z, character.mesh.rotation.y, -Math.cos(camera.alpha), -Math.sin(camera.alpha));
    worldMap.update(focus.x, focus.z, character.mesh.rotation.y);
    positionPanel.update(character.mesh.position, camera, zoneName, here.primaryBiome.name);
    v.lastView.remember(character.mesh.position, camera);
    // Inside a building with music of its own, that; else the zone's.
    const feet = spectator.active ? spectator.camera.position : character.mesh.position;
    const building = world.buildingAt(feet.x, feet.y, feet.z);
    const buildingStyle = building && BUILDING_STYLES[building.id];
    // In a lair (a cave, a crypt) its own music, and the boss's room another; its sound is under ground.
    const lair = dungeon?.where ?? null;
    feedback.setHollow(lair && (lair.style === "crypt" ? "crypt" : "cave"));
    const lairStyle = lair && (lair.boss ? BOSS_STYLE : DUNGEON_STYLES[lair.style]);
    music.update(
      lairStyle
        ? { style: lairStyle, place: lair.boss ? 1 : 0, inside: true }
        : buildingStyle
          ? { style: buildingStyle, place: building.key, inside: true }
          : { style: BIOME_STYLES[here.primaryBiome.id] ?? DEFAULT_STYLE, place: here.primaryAreaId, inside: false },
    );
    musicControl.setStatus(music.status());
    feedback.update(v.scene.activeCamera);
    // Day-night first: it owns the clock, and updateAtmosphere reads that clock's current value
    // (world.ts's updateAtmosphere calls sunLighting.getTimeHours() itself) - calling it after this
    // is what makes that read this frame's time rather than last frame's.
    world.updateWeather(deltaSeconds, here.areaWeights, focus.x, focus.z, feet.y);
    world.updateDayNight(deltaSeconds, here.areaWeights);
    world.updateAtmosphere(here.areaWeights);
  }

  /** A debug command for the server, taken at once. */
  function debugCommand(message: ClientMessage): void {
    command(message);
  }

  /** Makes an entity from a template a few metres in front of the player. */
  /** Spawn points near the player as map dots: red hostile, yellow neutral, purple camps; grey while
   *  all of a point's members are dead. */
  function creaturePoints(radius: number): { x: number; z: number; color: string; title: string }[] {
    const own = mirror.entities.get(playerId);
    if (!own || !server.debug.creatures) return [];
    return server.debug.creatures.debug.points(currentDimension, own.x, own.z, radius).map((p) => {
      const dead = p.members.every((m) => server.debug.delta.get(m.key) !== undefined);
      const hostile = p.members.some((m) => m.kind.template.hostility === "hostile");
      const color = dead ? "rgb(140,140,140)" : p.camp ? "rgb(190,120,255)" : hostile ? "rgb(235,70,60)" : "rgb(240,215,60)";
      return { x: p.x, z: p.z, color, title: `${p.key}: ${p.camp ? `${p.camp.id}, ` : ""}${p.members.map((m) => `${m.kind.template.name} L${m.level}`).join(", ")}` };
    });
  }

  function spawnInFront(template: string): void {
    const own = mirror.entities.get(playerId);
    if (!own) return;
    debugCommand({ type: "debugSpawn", template, x: own.x + Math.sin(own.facing) * 4, z: own.z + Math.cos(own.facing) * 4 });
  }

  /**
   * Debug: a second player in this page's server, over its own channel, as `npm run server -- --bot`
   * has one - walking a slow circle, so its body can be seen walk. It answers each Transfer with
   * Arrived at once, and its messages are read and dropped every frame.
   */
  const extraPlayers: { step: () => void; close: () => void }[] = [];
  function addPlayer(look: Partial<PlayerLook> = {}): void {
    const extra = createLocalChannel();
    server.connect(extra.server);
    const full: PlayerLook = { race: "elf", outfit: "apprentice", seed: 1 + extraPlayers.length, ...look };
    extra.client.send({ type: "hello", protocol: PROTOCOL_VERSION, name: `player ${extraPlayers.length + 2}`, dimension: currentDimension, look: appearanceOf(full) });
    let seq = 0;
    const started = performance.now() / 1000;
    extraPlayers.push({
      step() {
        for (const message of extra.client.receive()) if (message.type === "transfer") extra.client.send({ type: "arrived" });
        const t = performance.now() / 1000 - started;
        seq = (seq + 1) & 0xffff;
        extra.client.send({ type: "intent", seq, moveX: Math.cos(t / 4) * 0.25, moveZ: Math.sin(t / 4) * 0.25, jump: false });
      },
      close: () => extra.client.close(),
    });
  }

  /** The server's own account of an entity - single player has the server in the page. */
  function inspectOnServer(id: number): string[] | null {
    const entity = server.debug.entity(id);
    return entity ? describeEntity(gameRules, entity) : null;
  }

  // The entity inspector (see ENTITIES.md): I toggles it; a left click on an entity shows it.
  const entityPanel = createEntityPanel({
    rules: gameRules,
    mirror,
    ownId: () => playerId,
    command: debugCommand,
    spawnDummy: () => spawnInFront("trainingDummy"),
    inspectOnServer,
    itemTypes: itemRules.types.map((t) => ({ id: t.id, name: t.name })),
  });

  // Items (see ITEMS.md): B toggles the inventory; E loots or picks up the nearest thing in reach.
  const sendItem = (message: ClientMessage): void => {
    client.send(message);
    // Its sound at once, as the hand does it (FEEDBACK.md).
    feedback.itemIntent(message);
  };
  const inventory = createInventoryScreen({ game: gameRules, items: itemRules, mirror: belongings, send: sendItem, shop: () => npcWindow.shop });
  // What tooltips hold an item's requirements and books against: the own character.
  setTooltipContext({
    worn: (slot) => belongings.containers[2]?.[slot] ?? null,
    wear: () => progressMirror.progress?.wear ?? null,
    stat: (id) => {
      const index = gameRules.statIndex.get(id);
      return index === undefined ? undefined : mirror.entities.get(playerId)?.stats.get(index);
    },
    book: (skillId) => {
      const skill = gameRules.skillIndex.get(skillId);
      const teaches = skill === undefined ? undefined : gameRules.skills[skill]?.states.flatMap((st) => [...st.enter, ...st.tick, ...st.exit]).find((a) => a.kind === "learn")?.data;
      const target = (teaches as { skill?: number } | undefined)?.skill;
      const text = target === undefined ? null : bookRequirement(progressionRules, target);
      if (!text || target === undefined) return null;
      const known = progressMirror.progress?.learned.some((l) => l.skill === target) || progressMirror.progress?.available.some((a) => a.skill === target && a.how === "item");
      return { text, met: !!known };
    },
  });
  // Why an item could not be moved or worn, in the log as well as in the bag.
  let lastRefused: unknown = null;
  belongings.onChange(() => {
    const refused = belongings.refused;
    if (!refused || refused === lastRefused) return;
    lastRefused = refused;
    combatHud.say(refusalText(gameRules, itemRules, refused));
  });
  const lootWindow = createLootWindow({ game: gameRules, items: itemRules, mirror: belongings, send: sendItem });
  /** A window in the windows region: no taller than it, scrolling inside. */
  function dockWindow(element: HTMLElement): void {
    dock(element, hud.windows);
    element.style.maxHeight = "100%";
    element.style.overflowY = "auto";
    element.style.overflowX = "hidden";
    element.style.boxSizing = "border-box";
    // Windows keep their size: when they do not fit side by side, the HUD closes the oldest instead.
    element.style.flexShrink = "0";
  }
  dockWindow(inventory.element);
  dockWindow(lootWindow.element);
  dockWindow(entityPanel.element);
  /** The nearest entity with loot in reach of the own player, or 0. */
  function nearestLootable(): number {
    const me = mirror.entities.get(playerId);
    if (!me) return 0;
    let best = 0;
    let nearest = itemRules.config.lootRange;
    for (const entity of mirror.entities.values()) {
      if (!entity.lootable) continue;
      const range = entity.templateId === GROUND_ITEM_TEMPLATE ? itemRules.config.pickUpRange : itemRules.config.lootRange;
      const distance = Math.hypot(entity.x - me.x, entity.z - me.z);
      if (distance <= range && distance <= nearest) {
        nearest = distance;
        best = entity.id;
      }
    }
    return best;
  }
  function interact(id = nearestLootable()): void {
    const entity = mirror.entities.get(id);
    if (!entity) return;
    if (entity.templateId === GROUND_ITEM_TEMPLATE) sendItem({ type: "itemPickUp", entity: id });
    else sendItem({ type: "lootOpen", entity: id });
  }
  listenWindow("keydown", (e) => {
    if (!view || entering || menuOpen || e.repeat) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
    if (e.key.toLowerCase() === "e") interact();
  });

  // Combat (see ABILITIES.md): a target, spells on keys 1-9, the frames and the log.
  function setTarget(id: number): void {
    if (id && id !== targetId) feedback.client("target", { source: playerId, target: id, skill: null, crit: false, periodic: false });
    targetId = id;
    client.send({ type: "target", id });
    if (id && entityPanel.visible) entityPanel.select(id);
  }
  function castSpell(skill: number): void {
    intentSeq = (intentSeq + 1) & 0xffff;
    client.send({ type: "cast", seq: intentSeq, skill, target: 0, x: NaN, z: NaN });
  }
  // Chat and commands (CHAT.md): the window sends lines here; the client's own commands run here,
  // the rest go to the server, whose answers come back as chatEvents.
  let serverCommands: CommandDef[] = [];
  const toWords = (text: string, args: Readonly<Record<string, string | number>> = {}): string => renderText({ text, args }, gameRules.text);
  const chatCommands = createChatCommands({
    system: (text, args) => combatHud.chat.add("system", toWords(text, args)),
    plain: (line) => combatHud.chat.add("system", line),
    clear: () => combatHud.chat.clear(),
    send: (channel, text) => client.send({ type: "chat", channel, text }),
    devCommands: () => serverCommands.some((c) => c.dev),
    serverCommands: () => serverCommands,
    translate: (text) => toWords(text),
    clearMapTiles: () => view?.mapTiles.clear() ?? Promise.resolve(),
    setTime: (hour) => !!view && (view.world.setTimeOfDay(hour), true),
    setWeather: (id) => !!view && (view.world.weather.force(id), true),
    names(kind) {
      switch (kind) {
        case "item":
          return itemRules.types.map((t) => ({ id: t.id, name: t.name }));
        case "skill":
          return gameRules.skills.map((s) => ({ id: s.id, name: s.name }));
        case "creature":
          return [...creatureRules.kinds.keys()].map((id) => ({ id, name: gameRules.templates.get(id)?.name ?? id }));
        case "discipline":
          return progressionRules.disciplines.map((d) => ({ id: d.id, name: d.name }));
        case "zone":
          return view ? [...view.world.areaNames.values()].map((name) => ({ id: name, name })) : [];
        case "place":
          return view ? view.world.settlements.map((s) => ({ id: s.name, name: s.name })) : [];
        case "weather":
          return view ? view.world.weather.weathers.map((w) => ({ id: w.id, name: w.name ?? w.id })) : [];
        default:
          return [];
      }
    },
  });
  const combatHud = createCombatHud({
    rules: gameRules,
    mirror,
    ownId: () => playerId,
    onRespawn: () => command({ type: "respawn" }),
    regions: { frames: hud.frames, actions: hud.actions, log: hud.log },
    chat: {
      onSubmit: (line) => chatCommands.submit(line),
      complete: (line) => chatCommands.complete(line),
      canOpen: () => !!view && !entering && !menuOpen && !view.spectator.active,
    },
    experience() {
      const level = progressionRules.config.level;
      const d = progressMirror.progress?.disciplines.find((x) => x.discipline === level);
      if (!d) return null;
      const name = progressionRules.disciplines[level].name;
      return { label: `${name} ${d.level}: ${Math.floor(d.xp)} / ${Math.ceil(d.next)} XP`, fraction: d.level >= d.cap ? 1 : d.xp / d.next };
    },
  });

  // The action bar (ui/actionBar.ts) in the combat HUD's place for it, and the spell book (L) it is
  // filled from: the player arranges spells, the attack and items to use on it.
  const actionBar = createActionBar(combatHud.barSlot, {
    game: gameRules,
    items: itemRules,
    mirror,
    belongings,
    ownId: () => playerId,
    character: quick ? Object.values(requestedOrigins).join(".") : `saved:${"character" in options.enter ? options.enter.character : ""}`,
    cast: castSpell,
    setAttacking: (on) => client.send({ type: "attack", on }),
    useItem: (bagSlot) => sendItem({ type: "itemUse", from: { container: 0, slot: bagSlot } }),
    teleport: (byKey) => aimTeleport(byKey),
    target: () => targetId,
    // A saved character's layout goes to its record; a quick one's stays in this browser.
    onSave: quick
      ? undefined
      : (json) => {
          savedInterface.actionBar = JSON.parse(json);
          saveInterface();
        },
  });
  const spellBook = createSpellBook({
    game: gameRules,
    mirror,
    progress: progressMirror,
    cast: castSpell,
    setAttacking: (on) => client.send({ type: "attack", on }),
    teleport: () => aimTeleport(false),
    attackIcon: () => attackIcon(gameRules.skills[gameRules.skillIndex.get("autoAttack") ?? -1], itemRules, belongings.containers[2]),
    ownId: () => playerId,
  });
  listenWindow("keydown", (e) => {
    if (!view || entering || menuOpen || e.repeat) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
    if (e.key.toLowerCase() === "l") spellBook.toggle();
  });

  // Progression (see PROGRESSION.md): P toggles the panel; XP and level-ups float over the player and
  // are client events for the feedback system's cues.
  const progressPanel = createProgressPanel({
    game: gameRules,
    rules: progressionRules,
    items: itemRules,
    progress: progressMirror,
    entities: mirror,
    ownId: () => playerId,
    send: (message) => client.send(message),
    openBook: (key) => (key ? ruleBook.open(key) : ruleBook.toggle()),
  });
  // The level-up screen (SKILLBANK.md, SLICE.md P9): what the level gave, by the rules.
  const levelUpScreen = createLevelUpScreen({
    game: gameRules,
    rules: progressionRules,
    progress: progressMirror,
    send: (message) => client.send(message),
    ownStat: (stat) => mirror.entities.get(playerId)?.stats.get(stat) ?? null,
  });
  progressMirror.onEvents((events) => {
    const context = { source: playerId, target: playerId, skill: null, crit: false, periodic: false };
    const skillName = (skill: number): string => gameRules.skills[skill]?.name ?? "a skill";
    for (const e of events) {
      // In words in the log as well: why something was refused, and what a level gave.
      if (e.kind === "refused") {
        const who = e.source === "notYet" && e.skill >= 0 ? bookRequirement(progressionRules, e.skill) : null;
        combatHud.say(who ? `You cannot learn ${skillName(e.skill)}: it is for ${who}.` : (REFUSALS[e.source] ?? `Refused: ${e.source}`));
      }
      if (e.kind === "levelUp" && progressionRules.disciplines[e.discipline]) {
        const gains = levelGains(gameRules, progressionRules, progressMirror.progress?.origins ?? [], e.discipline, e.level);
        const parts = [`${progressionRules.disciplines[e.discipline].name} ${e.level} reached.`];
        if (gains.stats.length > 0) parts.push(gains.stats.map((g) => `${g.stat} ${g.amount > 0 ? "+" : ""}${g.amount}`).join(", ") + ".");
        const learned = events.filter((x) => x.kind === "learned").map((x) => skillName(x.skill));
        if (learned.length > 0) parts.push(`Learned: ${learned.join(", ")}.`);
        const waiting = events.filter((x) => x.kind === "unlocked" && x.level === e.level && x.discipline === e.discipline).map((x) => `${skillName(x.skill)} (${x.source === "item" ? "a book" : x.source === "trainer" ? "a trainer" : x.source})`);
        if (waiting.length > 0) parts.push(`Can now be learned from: ${waiting.join(", ")}.`);
        const ranked = gains.skills.filter((s) => s.how === "auto" && s.rank > 1).map((s) => `${skillName(s.skill)} ${s.rank}`);
        if (ranked.length > 0) parts.push(`Rank up: ${ranked.join(", ")}.`);
        if (gains.statMode === "manual" && gains.statPoints > 0) parts.push(`${gains.statPoints} stat point${gains.statPoints === 1 ? "" : "s"} to spend.`);
        if (gains.points > 0) parts.push(`${gains.points} talent point${gains.points === 1 ? "" : "s"} to spend.`);
        combatHud.say(parts.join(" "));
        if (e.discipline === progressionRules.config.level) levelUpScreen.show(e.level, gains);
      }
      const discipline = progressionRules.disciplines[e.discipline];
      if (e.kind === "xp" && e.discipline === progressionRules.config.level) floatingText?.say(playerId, `+${Math.round(e.amount)} XP`, "#c9a8ff");
      if (e.kind === "levelUp" && discipline) {
        floatingText?.say(playerId, `${discipline.name} ${e.level}!`, "#ffd27a", true);
        feedback.client(e.discipline === progressionRules.config.level ? "levelUp" : "disciplineUp", context);
      }
      if (e.kind === "xp") feedback.client("xpGained", context);
      if (e.kind === "learned") feedback.client("learned", { ...context, skill: gameRules.skills[e.skill] ?? null });
      if (e.kind === "talent" && e.amount >= 0) feedback.client("talentPicked", context);
    }
  });
  listenWindow("keydown", (e) => {
    if (!view || entering || menuOpen || e.repeat) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
    if (e.key.toLowerCase() === "p") progressPanel.toggle();
    if (e.key.toLowerCase() === "j") questLog.toggle();
    if (e.key.toLowerCase() === "k") ruleBook.toggle();
  });
  // How this game works, written from its rules (PROGRESSION.md, *The client*): K.
  const ruleBook = createRuleBook({
    game: gameRules,
    progression: progressionRules,
    items: itemRules,
    own() {
      const p = progressMirror.progress;
      const me = mirror.entities.get(playerId);
      if (!p || !me) return null;
      return { stats: me.stats, levels: new Map(p.disciplines.map((d) => [d.discipline, d.level])), origins: p.origins.filter((o) => o >= 0) };
    },
  });
  // Quests (QUESTS.md, *In the game*): the log (J), the tracker under the zone name.
  const questLog = createQuestLog({
    mirror: quests,
    rules: gameRules.quests,
    items: itemRules,
    game: gameRules,
    text: gameRules.text,
    send: (message) => client.send(message),
    level: ownLevel,
  });
  dockWindow(questLog.element);
  dock(questLog.tracker, hud.info);
  minimap.setMarkers(markerKinds, mapMarkers);
  // The world map also names the settlements.
  worldMap.setMarkers(markerKinds, () => [...mapMarkers(), ...(view?.world.settlements ?? []).map((s): MapMarker => ({ kind: "settlement", x: s.x, z: s.z, title: s.name }))]);
  questLog.onTracking(() => minimap.invalidate());
  // The screens that open from keys, as a row of buttons too; the debug tools sit in the debug panel.
  const menuBar = createMenuBar([
    { icon: "bag", label: "Inventory", key: "B", toggle: () => inventory.toggle(), open: () => inventory.visible },
    { icon: "progress", label: "Progression", key: "P", toggle: () => progressPanel.toggle(), open: () => progressPanel.visible },
    { icon: "spells", label: "Spell book", key: "L", toggle: () => spellBook.toggle(), open: () => spellBook.visible },
    { icon: "quests", label: "Quest log", key: "J", toggle: () => questLog.toggle(), open: () => questLog.visible },
    { icon: "map", label: "Map", key: "M", toggle: () => worldMap.toggle(), open: () => worldMap.visible },
    { icon: "book", label: "Rule book", key: "K", toggle: () => ruleBook.toggle(), open: () => ruleBook.visible },
    { icon: "options", label: "Options", key: "O", toggle: () => (hud.optionsVisible = !hud.optionsVisible), open: () => hud.optionsVisible },
    { icon: "debug", label: "Debug panel", key: "F2", toggle: () => (hud.debugVisible = !hud.debugVisible), open: () => hud.debugVisible, debug: true },
  ]);
  dock(menuBar.element, hud.menu);
  unlisten.push(hud.onMenuVertical((vertical) => menuBar.setVertical(vertical)));
  unlisten.push(hud.onActionsWidth((width) => actionBar.fitWidth(width)));
  dockWindow(progressPanel.element);
  // Talking to an NPC (NPCS.md, *Services*).
  const npcWindow = createNpcWindow({
    game: gameRules,
    items: itemRules,
    quests,
    questRules: gameRules.quests,
    level: ownLevel,
    text: gameRules.text,
    belongings,
    send: (message) => client.send(message),
    train: (npc) => progressPanel.train(npc),
    openBag: () => {
      if (!inventory.visible) inventory.toggle();
    },
  });
  dock(npcWindow.element, hud.talk);
  npcWindow.element.style.maxHeight = "100%";
  npcWindow.element.style.overflowY = "auto";
  npcWindow.element.style.boxSizing = "border-box";
  dockWindow(spellBook.element);
  // The debug panel's tools: what Shift+M, T and I open.
  for (const [label, key, open] of [
    ["Inspector", "I", () => entityPanel.toggle()],
    ["Debug map", "Shift+M", () => view?.debugMap.toggle()],
    ["Textures", "T", () => view?.textureBrowser.toggle()],
  ] as const) {
    const button = document.createElement("button");
    button.textContent = `${label} (${key})`;
    button.style.cssText = "font: 11px sans-serif; color: #eee; background: rgba(0,0,0,0.6); border: 1px solid rgba(255,255,255,0.3); border-radius: 4px; padding: 3px 8px; cursor: pointer;";
    button.addEventListener("mousedown", (e) => e.preventDefault());
    button.addEventListener("click", open);
    hud.debug.tools.appendChild(button);
    unlisten.push(() => button.remove());
  }
  hud.debug.tools.style.flexDirection = "row";
  listenWindow("keydown", (e) => {
    if (!view || entering || menuOpen || e.repeat) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
    if (e.key.toLowerCase() === "o") hud.optionsVisible = !hud.optionsVisible;
    if (e.key === "F2") {
      e.preventDefault();
      hud.debugVisible = !hud.debugVisible;
    }
  });
  listenWindow("keydown", (e) => {
    if (!view || entering || view.spectator.active) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.key === "Tab") {
      e.preventDefault();
      // The camera sits at its alpha from +x round the player, looking back across it.
      const alpha = view.camera.alpha;
      setTarget(nextEnemy(mirror, playerId, targetId, { x: -Math.cos(alpha), z: -Math.sin(alpha) }));
      return;
    }
    if (e.key === "Escape") {
      // Closed in order: the menu's own options, the menu; the aimed teleport, the cast, the target,
      // the open windows - and with nothing left to close, the menu opens.
      if (menuOpen) {
        if (hud.optionsVisible) hud.optionsVisible = false;
        else setMenu(false);
      } else if (teleportArmed) setTeleportArmed(false);
      else if (mirror.entities.get(playerId)?.cast) client.send({ type: "stopCast" });
      else if (targetId) setTarget(0);
      else if (!closeWindows()) setMenu(true);
      return;
    }
    if (menuOpen) return;
    if (e.repeat) return;
    // The action bar's keys: 1-9, 0, - and =. The attack is on the bar too (its first slot to begin with).
    const slot = actionBar.keys.indexOf(e.key);
    if (slot >= 0) actionBar.press(slot, true);
  });
  {
    let down: { x: number; y: number } | null = null;
    listenCanvas("pointerdown", (e) => {
      if (e.button === 0) down = { x: e.clientX, y: e.clientY };
    });
    listenCanvas("pointerup", (e) => {
      if (e.button !== 0 || !down || !view || !entityMeshes) return;
      // Travel, not the end point: a drag that turned the camera locked the pointer, which stays put.
      const moved = Math.max(Math.hypot(e.clientX - down.x, e.clientY - down.y), pointerTravel(canvas));
      down = null;
      if (moved > 4) return;
      // An aimed teleport takes this click.
      if (teleportArmed) {
        setTeleportArmed(false);
        teleportAt(e.clientX, e.clientY);
        return;
      }
      const rect = canvas.getBoundingClientRect();
      const meshes = entityMeshes;
      const pick = view.scene.pick(e.clientX - rect.left, e.clientY - rect.top, (mesh) => meshes.entityOf(mesh) !== null);
      const id = pick?.hit ? meshes.entityOf(pick.pickedMesh) : null;
      if (id === null) return;
      // A click targets it; the inspector, if open, follows.
      setTarget(id);
    });
  }

  // The debug teleport (an action on the bar and in the spell book): to where the pointer is, on what
  // it hits in the collision world - a roof, a floor, a tree - or, past where that reaches, on the
  // ground drawn. From its key it goes at once to the pointer; from a click on its slot it waits for
  // the next click on the world.
  let teleportArmed = false;
  let pointer: { x: number; y: number } | null = null;
  listenCanvas("pointermove", (e) => (pointer = { x: e.clientX, y: e.clientY }));
  listenCanvas("pointerleave", () => (pointer = null));
  function setTeleportArmed(on: boolean): void {
    teleportArmed = on;
    canvas.style.cursor = on ? "crosshair" : "";
  }
  function aimTeleport(byKey: boolean): void {
    if (byKey && pointer) teleportAt(pointer.x, pointer.y);
    else setTeleportArmed(true);
  }
  function teleportAt(clientX: number, clientY: number): void {
    if (!view) return;
    const { scene, world, character } = view;
    const rect = canvas.getBoundingClientRect();
    const ray = scene.createPickingRay(clientX - rect.left, clientY - rect.top, null, scene.activeCamera);
    const origin = { x: ray.origin.x, y: ray.origin.y, z: ray.origin.z };
    const direction = { x: ray.direction.x, y: ray.direction.y, z: ray.direction.z };
    const hit = world.collision.world.raycast(origin, direction, 3000);
    if (hit) {
      // Stood on what it hit - or, on a wall, just in front of it.
      const radius = character.settings.radius;
      const lift = hit.normal.y > 0.5 ? 0.05 : 0;
      const off = hit.normal.y > 0.5 ? 0 : radius * 1.2;
      command({ type: "teleportTo", x: hit.point.x + hit.normal.x * off, y: hit.point.y + lift, z: hit.point.z + hit.normal.z * off });
      return;
    }
    const pick = scene.pickWithRay(ray, (mesh) => mesh.name.startsWith("terrainChunk_"));
    if (pick?.hit && pick.pickedPoint) command({ type: "teleport", x: pick.pickedPoint.x, z: pick.pickedPoint.z });
  }

  // Hovering what can be used - loot, an item or a quest's thing on the ground, a person to talk to -
  // shows a hand and its name by the pointer: nothing else tells that it can be right-clicked.
  {
    const label = document.createElement("div");
    label.style.cssText = `position: fixed; z-index: 944; pointer-events: none; display: none; padding: 3px 8px; ${PANEL} font-size: 12px; white-space: nowrap;`;
    document.body.appendChild(label);
    signal.addEventListener("abort", () => label.remove());
    let next = 0;
    listenCanvas("pointermove", (e) => {
      const now = performance.now();
      if (now < next || !view || !entityMeshes || teleportArmed) return;
      next = now + 80;
      const rect = canvas.getBoundingClientRect();
      const meshes = entityMeshes;
      const pick = view.scene.pick(e.clientX - rect.left, e.clientY - rect.top, (mesh) => meshes.entityOf(mesh) !== null);
      const id = pick?.hit ? meshes.entityOf(pick.pickedMesh) : null;
      const entity = id === null ? undefined : mirror.entities.get(id);
      const usable = !!entity && id !== playerId && (entity.lootable || entity.templateId === GROUND_ITEM_TEMPLATE || takeable(entity) || isNpc(entity));
      // A person's name is already over their head: the hand alone for them.
      const what = usable && !isNpc(entity!) ? entity!.name : "";
      canvas.style.cursor = usable ? "pointer" : "";
      label.style.display = what ? "" : "none";
      if (what) {
        label.textContent = what;
        label.style.left = `${e.clientX + 16}px`;
        label.style.top = `${e.clientY + 14}px`;
      }
    });
    listenCanvas("pointerleave", () => {
      label.style.display = "none";
    });
  }

  // Right-click (a click, not a drag - a drag turns the camera) to interact with what is under the
  // pointer: open a corpse's or a chest's loot, pick up an item on the ground, see a trainer's lessons,
  // or target and attack an enemy.
  {
    let down: { x: number; y: number } | null = null;
    listenCanvas("contextmenu", (e) => e.preventDefault());
    listenCanvas("pointerdown", (e) => {
      if (e.button === 2) down = { x: e.clientX, y: e.clientY };
    });
    listenCanvas("pointerup", (e) => {
      if (e.button !== 2 || !down || !view || !entityMeshes) return;
      // Travel, not the end point: a drag that turned the camera locked the pointer, which stays put.
      const moved = Math.max(Math.hypot(e.clientX - down.x, e.clientY - down.y), pointerTravel(canvas));
      down = null;
      if (moved > 4) return;
      if (teleportArmed) return setTeleportArmed(false);
      const rect = canvas.getBoundingClientRect();
      const meshes = entityMeshes;
      const pick = view.scene.pick(e.clientX - rect.left, e.clientY - rect.top, (mesh) => meshes.entityOf(mesh) !== null);
      const id = pick?.hit ? meshes.entityOf(pick.pickedMesh) : null;
      const entity = id === null ? undefined : mirror.entities.get(id);
      if (id === null || !entity) return;
      if (entity.lootable || entity.templateId === GROUND_ITEM_TEMPLATE) return interact(id);
      // A quest's ground object: picked up (QUESTS.md, *Ground objects*).
      if (entity.templateId === gameRules.quests.objects.template) {
        if (takeable(entity)) client.send({ type: "questObjectTake", entity: id });
        return;
      }
      // A settlement's person: talk to it (NPCS.md, *Services*).
      if (isNpc(entity)) {
        setTarget(id);
        client.send({ type: "talk", npc: id });
        feedback.client("talk", { source: playerId, target: id, skill: null, crit: false, periodic: false });
        return;
      }
      if (progressionRules.config.trainers.has(entity.templateId)) {
        if (!progressPanel.visible) progressPanel.toggle();
        return;
      }
      setTarget(id);
      const dead = (entity.flags & (1 << FLAG.dead)) !== 0;
      const enemy = entity.template?.hostility === "hostile" || entity.template?.hostility === "neutral";
      if (enemy && !dead && id !== playerId) client.send({ type: "attack", on: true });
    });
  }

  /**
   * `goto`, then force every chunk around the new position to build right away instead of
   * streaming in over many frames - what a console session testing a spot always wants and `goto`
   * alone never gave it, so every session was hand-writing the same `for` loop calling
   * `updateChunks` a few thousand times afterward. `updateChunks` is already a no-op once its
   * queue is empty (see chunkManager.ts's `takeNearestQueued`), so an iteration count generous
   * enough for the worst case (a couple thousand chunks at the top of the draw-distance slider)
   * costs nothing extra once the ordinary case (a few hundred) has already drained.
   */
  function gotoLoaded(target: Partial<ViewSnapshot> & { x: number; z: number }, iterations = 6000): void {
    if (!view) return;
    view.gotoView(target);
    for (let i = 0; i < iterations; i++) {
      view.world.updateChunks(target.x, target.z, true);
    }
  }

  /**
   * A deliberate, permanent debug surface. `goto` restores a view captured by the position panel's
   * copy button, which is what makes a reported location reproducible rather than a set of numbers
   * someone has to translate by hand; the rest is here so the console can poke at the live world
   * without the app having to be re-instrumented to investigate anything. `world`, `scene`, `camera`
   * and the rest are the current dimension's: they change on travel.
   */
  (window as unknown as { __aiworld?: unknown }).__aiworld = {
    goto: (target: Partial<ViewSnapshot> & { x: number; z: number }) => view?.gotoView(target),
    gotoLoaded,
    /** Goes to feature `id` (world.features): a settlement's square, or in front of a quarry looking
     *  into it - its floor, its face. */
    gotoFeature(id: number): void {
      const feature = view?.world.features[id];
      if (!feature) return;
      const q = feature.quarry;
      if (!q) {
        gotoLoaded({ x: feature.x, z: feature.z, beta: 1.1, radius: 60 });
        return;
      }
      const x = q.x + q.ax * (q.halfLength + 25);
      const z = q.z + q.az * (q.halfLength + 25);
      // The camera's alpha is measured from +x; it sits behind the character, so it looks along -dir.
      gotoLoaded({ x, z, alpha: Math.atan2(q.az, q.ax), beta: 1.25, radius: 30 });
    },
    /** Goes to another dimension (see DIMENSIONS.md) - `travel("isles")`. Resolves once it is drawn. */
    async travel(dimension: string): Promise<void> {
      travel(dimension);
      while (pendingTransfer || entering) await new Promise((resolve) => setTimeout(resolve, 50));
    },
    /** The dimension being drawn, by id. */
    get dimension() {
      return currentDimension;
    },
    /** Where new characters start in the dimension drawn (NPCS.md, *The starting site*). */
    get starts() {
      return view?.starts;
    },
    /** Settlements' casts (NPCS.md, *A settlement's cast*): `npcs.cast()` for the settlement nearest
     *  the player, `npcs.cast(siteId)` for one by its id. */
    npcs: {
      /** Talks to an NPC by entity id, as a right-click on it does. */
      talk(id: number) {
        client.send({ type: "talk", npc: id });
      },
      cast(siteId?: number) {
        const v = view;
        if (!v) return null;
        const at = me ?? { x: 0, z: 0 };
        const near = siteId ?? [...v.world.settlementLayouts].sort((a, b) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(b.x - at.x, b.z - at.z))[0]?.siteId;
        if (near === undefined) return null;
        const classes = progressionRules.origins.filter((o) => o.slot === "class").map((o) => ({ id: o.id, name: o.name }));
        return castForSettlement(v.world, near, { seed: v.seed, dimension: currentDimension, voices: v.content.voices, rules: gameRules.npcs, classes, starts: new Set(v.starts.map((s) => s.settlement ?? -1)) });
      },
    },
    /** The character's standing with factions, with each one's tier (NPCS.md, *Factions*). */
    standing() {
      return [...standing].map(([faction, value]) => ({ faction, value, tier: tierOf(gameRules.factions, value).id }));
    },
    get world() {
      return view?.world;
    },
    /** The map (MAP.md): the minimap, and this dimension's tiles (`map.tiles.size` in memory). */
    map: {
      minimap,
      worldMap,
      /** Each zone's level band here, by area id, as the server said (MapZones). */
      get zones() {
        return zoneLevels;
      },
      get tiles() {
        return view?.mapTiles;
      },
    },
    music,
    /** Sounds, effects and cues (FEEDBACK.md): `feedback.sfx()?.play("swing")`, `feedback.sfx()?.voices()`. */
    feedback,
    /** The player as drawn, with teleports that go through the server like the map's. */
    get character() {
      return (
        view && {
          ...view.character,
          teleport: (x: number, z: number) => command({ type: "teleport", x, z }),
          teleportTo: (feet: { x: number; y: number; z: number }) => command({ type: "teleportTo", ...feet }),
        }
      );
    },
    /** The simulation running in this page - `server.debug` has its dimensions and players. */
    server,
    /** The dungeon drawn now (DUNGEONS.md): its layout and meshes, and the timings logged as it was built. */
    get dungeon() {
      return dungeon?.current ?? null;
    },
    /** Entities, stats and resources (see ENTITIES.md): what this page was told, the server's own
     *  account, and the inspector's debug commands. `entity` 0 (the default) is the own player. */
    entities: {
      rules: gameRules,
      /** The own player, as the mirror has it. */
      mine: () => mirror.entities.get(playerId),
      /** Every entity this page knows. */
      list: () => [...mirror.entities.values()],
      /** The server's breakdown of an entity, as text. */
      inspect: (id = playerId) => inspectOnServer(id)?.join("\n"),
      /** The server's own entity - single player only. */
      server: (id = playerId) => server.debug.entity(id),
      /** Abilities (ABILITIES.md): target, cast by skill id, start a skill's magic on an entity, kill. */
      target: (id: number) => setTarget(id),
      cast: (skill: string) => castSpell(gameRules.skillIndex.get(skill) ?? -1),
      apply: (skill: string, entity = 0) => debugCommand({ type: "debugApply", entity, skill: gameRules.skillIndex.get(skill) ?? -1 }),
      kill: (entity = 0, revive = false) => debugCommand({ type: "debugKill", entity, revive }),
      modify: (stat: string, kind: string, value: number, source = "debug", entity = 0) =>
        debugCommand({ type: "debugModifier", entity, stat: gameRules.statIndex.get(stat) ?? -1, kind: gameRules.kindIndex.get(kind) ?? -1, value, source }),
      removeSource: (source = "debug", entity = 0) => debugCommand({ type: "debugRemoveSource", entity, source }),
      combat: (inCombat: boolean, entity = 0) => debugCommand({ type: "debugCombat", entity, inCombat }),
      resource: (resource: string, delta: number, entity = 0) => debugCommand({ type: "debugResource", entity, resource: gameRules.resourceIndex.get(resource) ?? -1, delta }),
      spawn: (template = "trainingDummy") => spawnInFront(template),
      /** A second player (and third...) walking a circle near the start - its look as given, else an elf. */
      addPlayer,
      despawn: (entity: number) => debugCommand({ type: "debugDespawn", entity }),
      panel: entityPanel,
    },
    /** Creatures (see CREATURES.md), from this page's own server - single player only. */
    creatures: {
      rules: creatureRules,
      /** Every kind this world has, with its traits. */
      kinds: () => creatureRules.kindList.map((k) => `${k.id}: ${k.template.name}${k.traits.length ? ` (${k.traits.join(", ")})` : ""}`),
      /** The zone the player stands in: its ring, level band, roster and camps. */
      zone() {
        const own = mirror.entities.get(playerId);
        const zone = own && server.debug.creatures?.debug.zoneAt(currentDimension, own.x, own.z);
        return zone && { id: zone.id, name: zone.name, biome: zone.biome, ring: zone.ring, levels: zone.levels, roster: zone.roster.map((r) => `${r.kind.id} ${r.weight.toFixed(1)}`), camps: zone.camps.map((c) => c.camp.id) };
      },
      /** The spawn points within `radius` of the player, nearest first, with what stands at each and
       *  when its dead come back. */
      points(radius = 300) {
        const own = mirror.entities.get(playerId);
        if (!own || !server.debug.creatures) return [];
        return server.debug.creatures.debug
          .points(currentDimension, own.x, own.z, radius)
          .map((p) => ({ key: p.key, distance: Math.round(Math.hypot(p.x - own.x, p.z - own.z)), x: Math.round(p.x), z: Math.round(p.z), camp: p.camp?.id ?? "", members: p.members.map((m) => `${m.kind.id} L${m.level}${server.debug.delta.get(m.key) !== undefined ? ` (back in ${Math.ceil(server.debug.delta.get(m.key)! - server.time)} s)` : ""}`) }))
          .sort((a, b) => a.distance - b.distance);
      },
      /** Marks the spawn points within `radius` on the debug map (M); `showPoints(0)` clears them. */
      showPoints(radius = 800) {
        const points = radius > 0 ? creaturePoints(radius) : null;
        view?.debugMap.setSpawnPoints(points);
        return points?.length ?? 0;
      },
      /** Draws the ways creatures follow (NAVIGATION.md, *Debug*); `showPaths(false)` stops. */
      showPaths(on = true) {
        navDebug?.dispose();
        navDebug = on && view ? createNavDebug(view.scene, () => server.debug.creatures?.debug.creatures(currentDimension) ?? []) : null;
        return navDebug !== null;
      },
      /** Marks the surface's nav cells within `radius` of the player (NAVIGATION.md, *Debug*): red where
       *  shut, blue where deep; `showNav(0)` clears them. The number marked. */
      showNav(radius = 24) {
        navCells?.dispose();
        navCells = null;
        const own = mirror.entities.get(playerId);
        const surface = server.debug.nav.surface?.(currentDimension);
        if (radius <= 0 || !own || !surface || !view) return 0;
        const cells: { x: number; y: number; z: number; shut: boolean }[] = [];
        for (let z = Math.floor(own.z - radius); z <= own.z + radius; z++) {
          for (let x = Math.floor(own.x - radius); x <= own.x + radius; x++) {
            const c = surface.cell(x + 0.5, z + 0.5);
            if (c.shut || c.deep) cells.push({ x: x + 0.5, y: c.height, z: z + 0.5, shut: c.shut });
          }
        }
        navCells = createNavCells(view.scene, cells);
        return cells.length;
      },
      /** Makes a creature of a kind 6 m in front of the player, at a level (the zone's lowest if left out). */
      spawn(kind: string, level?: number) {
        const own = mirror.entities.get(playerId);
        if (!own) return undefined;
        return server.debug.creatures?.debug.spawn(currentDimension, kind, own.x + Math.sin(own.facing) * 6, own.z + Math.cos(own.facing) * 6, level)?.id;
      },
      /** What is dead and until when (the world delta). */
      delta: () => server.debug.delta.entries().map(([key, until]) => `${key}: back in ${Math.ceil(until - server.time)} s`),
      /** Kills since the last call (what progression will turn into XP). */
      kills: () => server.debug.creatures?.drainKills() ?? [],
      /** The server's own creature system. */
      server: () => server.debug.creatures,
    },
    /** Progression (see PROGRESSION.md): what this page was told of the own progress, and the messages
     *  a player sends. Disciplines and trees by id. */
    progress: {
      rules: progressionRules,
      mirror: progressMirror,
      mine: () => progressMirror.progress,
      xp: (discipline: string, amount: number) => client.send({ type: "debugXp", discipline: progressionRules.disciplineIndex.get(discipline) ?? -1, amount }),
      level: (discipline: string, level: number) => client.send({ type: "debugLevel", discipline: progressionRules.disciplineIndex.get(discipline) ?? -1, level }),
      pick(tree: string, node: string) {
        const t = progressionRules.treeIndex.get(tree) ?? -1;
        client.send({ type: "talentPick", tree: t, node: progressionRules.trees[t]?.nodes.find((n) => n.id === node)?.index ?? -1 });
      },
      reset: (tree: string) => client.send({ type: "talentReset", tree: progressionRules.treeIndex.get(tree) ?? -1 }),
      learn: (trainer: number, skill: string) => client.send({ type: "learn", trainer, skill: gameRules.skillIndex.get(skill) ?? -1 }),
      learnAll: () => client.send({ type: "debugLearnAll" }),
      /** The own character's progress as it would be saved, and loading one into it - single player only. */
      export: () => {
        const me = server.debug.entity(playerId);
        return me ? server.debug.progression?.export(me) : null;
      },
      import: (saved: Parameters<NonNullable<typeof server.debug.progression>["import"]>[1]) => {
        const me = server.debug.entity(playerId);
        return me ? server.debug.progression?.import(me, saved) : null;
      },
      panel: progressPanel,
      book: ruleBook,
      server: () => server.debug.progression,
    },
    /** Items (see ITEMS.md): what this page was told of the own belongings, and the messages a
     *  player sends. Containers: 0 bag, 1 bank, 2 equipment. */
    items: {
      rules: itemRules,
      belongings,
      bag: () => belongings.containers[0].map((s, i) => s && `${i}: ${s.type}${s.count > 1 ? ` x${s.count}` : ""}`).filter(Boolean),
      worn: () => belongings.containers[2].map((s, i) => s && `${itemRules.slots[i].id}: ${s.type}`).filter(Boolean),
      catalogue: () => itemRules.types.map((t) => t.id),
      give: (type: string, count = 1) => sendItem({ type: "debugItem", item: type, count }),
      move: (from: { container: number; slot: number }, to: { container: number; slot: number }, count = 0) => sendItem({ type: "itemMove", from, to, count }),
      equip: (slot: number) => sendItem({ type: "itemEquip", from: { container: 0, slot } }),
      unequip: (slot: string) => sendItem({ type: "itemUnequip", slot: itemRules.slotIndex.get(slot) ?? -1 }),
      use: (slot: number) => sendItem({ type: "itemUse", from: { container: 0, slot } }),
      drop: (slot: number, count = 0) => sendItem({ type: "itemDrop", from: { container: 0, slot }, count }),
      loot: (entity = nearestLootable()) => interact(entity),
      take: (slot = 0xffff) => sendItem({ type: "lootTake", slot }),
      wear: (what: "death" | "weapon" | "armour" | "repair") => sendItem({ type: "debugWear", what }),
      screen: inventory,
      /** The server's own item system - single player only. */
      server: () => server.debug.items,
    },
    get camera() {
      return view?.camera;
    },
    get spectator() {
      return view?.spectator;
    },
    /** Where the memory goes (see debug/memoryPanel.ts): printed, and returned for poking at.
     *  `?memory` in the URL counts every big CPU buffer by what made it. */
    memory() {
      if (!view) return null;
      const report = memoryReport(engine, view.scene);
      console.log(describeMemory(report));
      return report;
    },
    /** The collision profiler's last half second (see debug/collisionPanel.ts). */
    collisionProfile: () => view?.collisionPanel.last,
    get scene() {
      return view?.scene;
    },
    engine,
  };

  listenWindow("keydown", (e) => {
    if (!view || entering || menuOpen) return;
    // M the world map; Shift+M the debug map, for teleporting and spawn points (MAP.md).
    if (e.key.toLowerCase() === "m") {
      if (e.shiftKey) view.debugMap.toggle();
      else worldMap.toggle();
    }
    if (e.key.toLowerCase() === "t") {
      view.textureBrowser.toggle();
    }
  });

  /** Closes every open window; whether any was. */
  function closeWindows(): boolean {
    let closed = false;
    for (const w of [inventory, spellBook, progressPanel, ruleBook, entityPanel, questLog, worldMap]) {
      if (!w.visible) continue;
      w.toggle();
      closed = true;
    }
    if (npcWindow.visible) {
      npcWindow.close();
      closed = true;
    }
    if (belongings.loot) {
      client.send({ type: "lootClose" });
      closed = true;
    }
    if (hud.optionsVisible) {
      hud.optionsVisible = false;
      closed = true;
    }
    return closed;
  }

  // The pause menu (FRONTEND.md, *In the game*): over what floats over the world (health bars 930,
  // nameplates 931, combat numbers 940) and under the windows region (950), so Options shows over it.
  const pauseMenu = document.createElement("div");
  pauseMenu.style.cssText = "position: fixed; inset: 0; z-index: 945; display: none; align-items: center; justify-content: center; background: rgba(6, 5, 3, 0.55);";
  document.body.appendChild(pauseMenu);
  {
    const panel = document.createElement("div");
    panel.style.cssText = `${PANEL} padding: 16px 20px; width: 240px; display: flex; flex-direction: column; gap: 8px;`;
    pauseMenu.appendChild(panel);
    const title = document.createElement("div");
    title.style.cssText = `${HEADING} font: 600 20px ${TITLE_FONT}; color: ${GOLD}; margin: 0 0 4px; text-align: center;`;
    title.textContent = "Paused";
    panel.appendChild(title);
    const note = document.createElement("div");
    note.style.cssText = `font: 12px/1.4 sans-serif; color: ${DIM}; text-align: center; margin-bottom: 4px;`;
    note.textContent = pausable ? "The world waits while this is open." : "The world goes on while this is open.";
    panel.appendChild(note);
    const button = (label: string, act: () => void): void => {
      const b = document.createElement("button");
      b.className = BUTTON_CLASS;
      b.style.cssText = "font-size: 14px; padding: 9px 14px;";
      b.textContent = label;
      b.addEventListener("pointerenter", () => uiSound("uiHover"));
      b.addEventListener("click", act);
      panel.appendChild(b);
    };
    button("Resume", () => setMenu(false));
    button("Options", () => {
      uiSound("uiClick");
      hud.optionsVisible = !hud.optionsVisible;
    });
    const leave = options.leave;
    if (leave) {
      button("Log out", () => leave(false));
      button("Exit to menu", () => leave(true));
    } else {
      // A quick game has no characters to go back to: the menu is the page without `?play`.
      button("Main menu", () => location.assign(location.pathname));
    }
  }
  /** The front end's sounds (FRONTEND.md, *Sounds and cues*), through this game's feedback. */
  function uiSound(name: string): void {
    feedback.client(name, { source: playerId, target: playerId, skill: null, crit: false, periodic: false });
  }
  function setMenu(open: boolean): void {
    if (open !== menuOpen) uiSound(open ? "uiClick" : "uiBack");
    menuOpen = open;
    pauseMenu.style.display = open ? "flex" : "none";
    if (!open) hud.optionsVisible = false;
  }

  // "Saved", faded in and out at the top right after the server writes the character.
  const savedMark = (() => {
    const mark = document.createElement("div");
    mark.style.cssText = `font: 600 12px ${TITLE_FONT}; color: ${GOLD}; text-shadow: 0 1px 2px #000; opacity: 0; transition: opacity 0.6s ease; pointer-events: none;`;
    mark.textContent = "Saved";
    dock(mark, hud.info);
    let timer = 0;
    unlisten.push(() => {
      clearTimeout(timer);
      mark.remove();
    });
    return {
      show(): void {
        mark.style.opacity = "1";
        clearTimeout(timer);
        timer = window.setTimeout(() => (mark.style.opacity = "0"), 1800);
      },
    };
  })();

  /** The dimension last entered, by id. */
  let currentDimension = "";

  /** Starts building whatever dimension the server has sent the player to. */
  async function follow(resume: boolean): Promise<void> {
    const transfer = pendingTransfer!;
    pendingTransfer = null;
    currentDimension = transfer.dimension;
    await enter(transfer, resume);
  }

  // Joining is travelling: the server answers Hello with a Transfer to the first dimension - the
  // character's `dimension` asks for one (debug).
  if (quick) {
    command({ type: "hello", protocol: PROTOCOL_VERSION, name: quick.name, dimension: quick.dimension, look: appearanceOf(playerLook), origins: requestedOrigins });
  } else if ("character" in options.enter) {
    // The connection has said Hello and been told the characters; the character is read from the
    // store before the server answers.
    command({ type: "enterWorld", character: options.enter.character, dimension: options.enter.dimension ?? "" });
    for (let waited = 0; !pendingTransfer && !refusal && waited < 600; waited++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      server.step(0);
      takeServerMessages();
    }
  }
  if (!pendingTransfer) {
    disposeAll();
    page.failLoading("The character could not enter the world", new Error(refusal || "The server sent no dimension to enter."));
  }
  // A saved world is written when the page is hidden: the tab may be closed next.
  if (connection.saved) {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") void connection.save();
    }, { signal });
  }
  // Only a quick game comes back to the page's last view (a reload after a change shows the same
  // spot): a saved character is where its save left it - teleported to that view, one left in a lair
  // stood on the ground above it.
  await follow(quick !== null);

  function render(): void {
    if (entering) return;
    if (pendingTransfer) {
      void follow(false);
      return;
    }
    view?.scene.render();
  }
  engine.runRenderLoop(render);

  return {
    feedback,
    goto: (target) => view?.gotoView(target),
    dispose: disposeAll,
  };

  /** Takes the session down - when it ends, or when the server would not let its character in. */
  function disposeAll(): void {
    listening.abort();
    engine.stopRenderLoop(render);
    // The server saves the character, lets it go and drops the dimensions nobody is left in; the
    // connection stays, back at its character list.
    client.send({ type: "logout" });
    for (const extra of extraPlayers) extra.close();
    server.step(0);
    for (const stop of unlisten.splice(0)) stop();
    leave();
    entityPanel.dispose();
    inventory.dispose();
    lootWindow.dispose();
    combatHud.dispose();
    actionBar.dispose();
    spellBook.dispose();
    progressPanel.dispose();
    levelUpScreen.dispose();
    npcWindow.dispose();
    questLog.dispose();
    ruleBook.dispose();
    menuBar.dispose();
    worldMap.dispose();
    feedback.dispose();
    delete (window as unknown as { __aiworld?: unknown }).__aiworld;
    pauseMenu.remove();
  }
}
