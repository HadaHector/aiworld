// The quests test (QUESTS.md): the quest runtime on a real `tiny` server, with GAMEPLAY.md's test
// chain made by hand from the starting village's own people and its zone's creatures - talk, kill
// and loot, talk, gather from the ground, receive a quest item, use it on an enemy, talk to finish -
// a saved character logging out half way, and the rewards: XP, money, standing and an item chosen.
// Then the text: templates filled. Later steps add the generator.
//   npm run probe -- scripts/probe/quests.mjs
import { pick } from "./mode.mjs";
import { loadContentFromDisk, loadCreatureRulesFromDisk, loadItemRulesFromDisk, loadProgressionRulesFromDisk, loadRulesFromDisk } from "../diskContent.mjs";
import { createWorldData } from "../../src/world/worldData.ts";
import { createServer } from "../../src/sim/server.ts";
import { createLocalChannel } from "../../src/sim/channel.ts";
import { PROTOCOL_VERSION } from "../../src/sim/protocol.ts";
import { createMemoryStore } from "../../src/save/memoryStore.ts";
import { createWorldRecord } from "../../src/save/records.ts";
import { addThreat } from "../../src/sim/skills/combat.ts";
import { fillText } from "../../src/sim/text.ts";
import { hashString } from "../../src/world/content/dimensions.ts";
import { bindOf } from "../../src/sim/quests/quest.ts";
import { composeChain, themeFits } from "../../src/sim/quests/chains.ts";
import { bindFor, questOrder } from "../../src/sim/quests/generator.ts";

let failures = 0;
let checks = 0;
function check(what, ok, detail = "") {
  checks++;
  if (!ok) {
    failures++;
    console.log(`FAIL ${what}${detail ? `: ${detail}` : ""}`);
  }
}
async function section(name, run) {
  const t0 = performance.now();
  try {
    await run();
  } catch (error) {
    failures++;
    console.log(`FAIL ${name} threw:`, error);
  }
  if (process.env.PROBE_TIMES) console.log(`  [${name}: ${((performance.now() - t0) / 1000).toFixed(1)} s]`);
}
const log = console.log;
const quiet = (run) => {
  console.log = (...args) => (String(args[0]).startsWith("[") ? undefined : log(...args));
  try {
    return run();
  } finally {
    console.log = log;
  }
};

const CONFIG = "tiny";
const SEED = 1338;

await section("text", () => {
  check("an argument", fillText("Hello {name}.", { name: "Tam" }) === "Hello Tam.");
  check("plural one", fillText("{count, plural, one {# wolf} other {# wolves}}", { count: 1 }) === "1 wolf");
  check("plural other", fillText("{count, plural, one {# wolf} other {# wolves}}", { count: 4 }) === "4 wolves");
  check("select", fillText("{sex, select, male {he} female {she} other {they}}", { sex: "female" }) === "she");
  check("nested", fillText("{count, plural, one {a {thing}} other {# {thing}s}}", { count: 3, thing: "fang" }) === "3 fangs");
  check("a missing argument stays", fillText("{nope}", {}) === "{nope}");
});

await section("the test chain", async () => {
  const { content, packs } = loadContentFromDisk(CONFIG);
  const rules = loadRulesFromDisk(CONFIG);
  const creatures = loadCreatureRulesFromDisk(CONFIG, rules, SEED);
  // Progression first: it adds the origins' templates, which the item rules give belongings to.
  const progression = loadProgressionRulesFromDisk(CONFIG, rules, SEED);
  const items = loadItemRulesFromDisk(CONFIG, rules, SEED);
  const worldData = quiet(() => createWorldData(SEED, content));
  const store = createMemoryStore();
  const world = createWorldRecord({ id: "probe", name: "Probe", seed: SEED, config: CONFIG, packs: [], hashes: { rules: rules.hash, items: items.hash, creatures: creatures.hash, progression: progression.hash } });
  await store.writeWorld(world);
  const server = createServer({ seed: SEED, config: CONFIG, packs, dimensions: content.dimensions, rules, creatures, items, progression, loadDimension: () => ({ world: worldData }), saves: { store, world, interval: 1000 } });
  const channel = createLocalChannel();
  server.connect(channel.server);
  channel.client.send({ type: "hello", protocol: PROTOCOL_VERSION, select: true, name: "", dimension: "" });
  const inbox = [];
  let id = 0;
  const pump = async (steps = 1, dt = 1 / 30) => {
    for (let i = 0; i < steps; i++) {
      await new Promise((resolve) => setImmediate(resolve));
      server.step(dt);
      for (const m of channel.client.receive()) {
        if (m.type === "entered") id = m.playerId;
        if (m.type === "transfer") channel.client.send({ type: "arrived" });
        inbox.push(m);
      }
    }
  };
  const send = async (m, steps = 2) => {
    channel.client.send(m);
    await pump(steps);
  };
  const last = (type) => inbox.filter((m) => m.type === type).at(-1);
  await pump(2);
  await send({ type: "characterCreate", name: "Questa", origins: {}, look: { seed: 9, race: "human", outfit: "", sex: "" } });
  const character = last("characters").list.find((c) => c.name === "Questa").id;
  await send({ type: "enterWorld", character, dimension: "" }, 15);
  let me = server.debug.entity(id);
  check("a fresh character is told an empty quest log", last("questLog")?.active.length === 0);

  // The cast: a giver, a healer, a maker - the reeve, the priest (else the innkeeper), the smith.
  const npcs = server.debug.npcs;
  const at = (role) => npcs.debug.active("mainland").find((e) => npcs.npcOf(e)?.role === role);
  let giverE = at("reeve");
  let healerE = at("priest") ?? at("innkeeper");
  let makerE = at("smith") ?? at("shopkeeper");
  const giver = npcs.npcOf(giverE).id;
  const healer = npcs.npcOf(healerE).id;
  const maker = npcs.npcOf(makerE).id;
  // A beast of the zone, and a place to gather in at the edge of the village.
  const zone = server.debug.creatures.debug.zoneAt("mainland", me.x, me.z);
  const kind = zone.roster.find((r) => r.kind.template.hostility !== "friendly")?.kind.id ?? zone.roster[0].kind.id;
  const species = kind.split(".")[0];
  const [start] = server.debug.starts.get("mainland");
  const layout = worldData.settlementLayouts.find((l) => l.siteId === start.settlement);
  const field = { dimension: "mainland", x: layout.x + layout.radius + 40, z: layout.z, radius: 15 };
  const t = (text, args = {}) => ({ text, args });
  const beasts = { kinds: [species], name: t("{species}", { species }) };
  const choice = items.generated.get("sword").slice(0, 3).map((i) => items.types[i].id);
  const quest = (n, fields) => ({
    id: `q:probe/${n}`, level: 1, chain: { id: "q:probe", index: n, of: 6 }, requires: { quests: n > 1 ? [`q:probe/${n - 1}`] : [], level: 1 }, ordered: true, within: 0, where: [],
    text: { title: t(`Part ${n}`), offer: t("Go on, {player}."), progress: t("Well?"), done: t("Good.") },
    rewards: { xp: 100, money: 20, choice: [], items: [], standing: [] },
    ...fields,
  });
  const folk = giverE.faction;
  const chain = [
    quest(1, { giver, ender: healer, objectives: [{ kind: "talk", npc: healer, line: t("Talk to the healer") }] }),
    quest(2, { giver: healer, ender: healer, objectives: [{ kind: "kill", creatures: beasts, count: 2, line: t("Beasts slain") }, { kind: "loot", from: beasts, count: 1, chance: 1, line: t("A sample") }] }),
    quest(3, { giver: healer, ender: maker, objectives: [{ kind: "talk", npc: maker, line: t("Talk to the maker") }] }),
    quest(4, { giver: maker, ender: maker, objectives: [{ kind: "gather", object: "Gravebloom", count: 3, area: field, line: t("Gravebloom picked") }] }),
    quest(5, { giver: maker, ender: maker, objectives: [{ kind: "receive", item: "herbalSalve", from: maker, line: t("Take the salve") }] }),
    quest(6, {
      giver: maker, ender: giver,
      objectives: [{ kind: "use", item: "herbalSalve", on: beasts, below: 1, count: 1, line: t("Salve a beast") }],
      rewards: { xp: 300, money: 75, choice, items: [], standing: [{ faction: folk, amount: 250 }] },
    }),
  ];
  server.debug.quests.define(chain);

  const goTo = async (npc) => send({ type: "teleport", x: npc.x + Math.sin(npc.facing) * 1.6, z: npc.z + Math.cos(npc.facing) * 1.6 }, 3);
  const talk = async (npc) => {
    await goTo(npc);
    await send({ type: "talk", npc: npc.id });
    return last("npcWindow");
  };
  const state = (n) => server.debug.quests.export(me).active.find((a) => a.id === `q:probe/${n}`);
  const done = (n) => server.debug.quests.export(me).done.includes(`q:probe/${n}`);
  const xp = () => me.progress.disciplines.get(progression.disciplineIndex.get("adventure"));
  const xpTotal = () => xp().level * 1e6 + xp().xp;
  const killBeast = async () => {
    const beast = server.debug.creatures.debug.spawn("mainland", kind, me.x + 4, me.z, 1);
    addThreat(server.debug.skills.sys, beast, me, 10);
    server.debug.skills.kill(beast);
    await pump(2);
  };

  // 1. Talk to an NPC.
  let window = await talk(giverE);
  check("the giver offers the first", window?.quests.some((q) => q.id === "q:probe/1" && q.state === "offer"), JSON.stringify(window?.quests));
  check("...and the client is told it whole", inbox.some((m) => m.type === "questDefs" && m.defs.some((d) => d.id === "q:probe/1")));
  check("...but not the second yet", !window.quests.some((q) => q.id === "q:probe/2"));
  await send({ type: "questAccept", npc: giverE.id, quest: "q:probe/1" });
  check("taken", state(1)?.state === "active" && last("questUpdate")?.quest === "q:probe/1");
  await send({ type: "questComplete", npc: giverE.id, quest: "q:probe/1", choice: 0 });
  check("not handed in at the wrong NPC", last("questRefused")?.reason === "notEnder");
  window = await talk(healerE);
  check("talking to the healer is the objective", window?.quests.some((q) => q.id === "q:probe/1" && q.state === "ready"), JSON.stringify(window?.quests));
  let before = xpTotal();
  await send({ type: "questComplete", npc: healerE.id, quest: "q:probe/1", choice: 0 });
  check("handed in: done, and XP", done(1) && xpTotal() > before, `${JSON.stringify(xp())}`);

  // 2. Kill creatures and loot something from them.
  await send({ type: "questAccept", npc: healerE.id, quest: "q:probe/2" });
  await killBeast();
  check("a kill counts", state(2)?.counts[0] === 1, JSON.stringify(state(2)));
  check("...but the loot waits its turn (ordered)", state(2)?.counts[1] === 0);
  await killBeast();
  await killBeast();
  check("two kills, and then the sample", state(2)?.counts.join() === "2,1" && state(2)?.state === "ready", JSON.stringify(state(2)));
  window = await talk(healerE);
  await send({ type: "questComplete", npc: healerE.id, quest: "q:probe/2", choice: 0 });
  check("the second done", done(2));

  // 3. Talk to another NPC - and a log out and in half way.
  await send({ type: "questAccept", npc: healerE.id, quest: "q:probe/3" });
  await send({ type: "logout", toMenu: false }, 10);
  const record = await store.readCharacter("probe", character);
  check("saved: active and done", record.quests?.active.some((a) => a.id === "q:probe/3") && record.quests.done.includes("q:probe/2"), JSON.stringify(record.quests));
  await send({ type: "enterWorld", character, dimension: "" }, 15);
  me = server.debug.entity(id);
  // The dimension went with the last player out, and its people were made anew.
  giverE = npcs.entityOf(giver);
  healerE = npcs.entityOf(healer);
  makerE = npcs.entityOf(maker);
  check("the same people back, by their ids", giverE && healerE && makerE);
  check("back: the log as it was", last("questLog")?.active.some((a) => a.id === "q:probe/3") && last("questLog").done.includes("q:probe/1"));
  window = await talk(makerE);
  check("the maker's talk done on talking", state(3)?.state === "ready");
  await send({ type: "questComplete", npc: makerE.id, quest: "q:probe/3", choice: 0 });

  // 4. Pick up items lying on the ground. They stand there before the quest is taken, but cannot be taken without it.
  await send({ type: "teleport", x: field.x, z: field.z }, 10);
  const standingBefore = [...server.debug.dimensions.get("mainland").entities.values()].filter((e) => e.key.startsWith("qo:q:probe/4"));
  check("ground objects stand before anyone has the quest", standingBefore.length === rules.quests.objects.count, String(standingBefore.length));
  if (standingBefore[0]) {
    await send({ type: "teleport", x: standingBefore[0].x + 1, z: standingBefore[0].z }, 2);
    await send({ type: "questObjectTake", entity: standingBefore[0].id });
    check("...and cannot be taken without it", last("questRefused")?.reason === "notNeeded" && server.debug.dimensions.get("mainland").entities.has(standingBefore[0].id), JSON.stringify(last("questRefused")));
  }
  await talk(makerE);
  await send({ type: "questAccept", npc: makerE.id, quest: "q:probe/4" });
  await send({ type: "teleport", x: field.x, z: field.z }, 10);
  const objects = [...server.debug.dimensions.get("mainland").entities.values()].filter((e) => e.key.startsWith("qo:q:probe/4"));
  check("ground objects stand in the field", objects.length === rules.quests.objects.count, String(objects.length));
  for (const object of objects.slice(0, 3)) {
    await send({ type: "teleport", x: object.x + 1, z: object.z }, 2);
    await send({ type: "questObjectTake", entity: object.id });
  }
  check("three picked", state(4)?.counts[0] === 3 && state(4)?.state === "ready", JSON.stringify(state(4)));
  check("a taken one is gone", !server.debug.dimensions.get("mainland").entities.has(objects[0].id));
  await send({ type: "questObjectTake", entity: objects[3].id });
  check("one more is not needed", last("questRefused")?.reason === "notNeeded" || last("questRefused")?.reason === "range");
  window = await talk(makerE);
  await send({ type: "questComplete", npc: makerE.id, quest: "q:probe/4", choice: 0 });

  // 5. Talk to an NPC and get a quest item.
  await send({ type: "questAccept", npc: makerE.id, quest: "q:probe/5" });
  const salve = items.typeIndex.get("herbalSalve");
  const salveSlot = () => me.belongings.bag.findIndex((x) => x != null && server.debug.items.ctx.store.get(x).type === salve);
  check("the salve received on taking it", salveSlot() >= 0 && state(5)?.state === "ready");
  await send({ type: "questComplete", npc: makerE.id, quest: "q:probe/5", choice: 0 });
  check("...and kept for the next part", done(5) && salveSlot() >= 0);
  await send({ type: "itemDrop", from: { container: 0, slot: salveSlot() }, count: 0 });
  check("a quest item cannot be dropped", salveSlot() >= 0);

  // 6. Use the quest item on an enemy.
  await send({ type: "questAccept", npc: makerE.id, quest: "q:probe/6" });
  const beast = server.debug.creatures.debug.spawn("mainland", kind, me.x + 3, me.z, 1);
  await send({ type: "target", id: beast.id });
  await send({ type: "itemUse", from: { container: 0, slot: salveSlot() } }, 70);
  check("the salve used on a beast counts", state(6)?.state === "ready", JSON.stringify(state(6)));

  // 7. Talk to an NPC to finish - with the rewards.
  window = await talk(giverE);
  check("ready at the first giver", window?.quests.some((q) => q.id === "q:probe/6" && q.state === "ready"));
  await send({ type: "questComplete", npc: giverE.id, quest: "q:probe/6", choice: 9 });
  check("an item must be chosen", last("questRefused")?.reason === "choose");
  before = xpTotal();
  const money = me.belongings.wallet[items.main];
  const standing = me.standing.get(folk) ?? 3000;
  await send({ type: "questComplete", npc: giverE.id, quest: "q:probe/6", choice: 1 });
  check("the chain done", done(6));
  check("XP", xpTotal() > before);
  check("money", me.belongings.wallet[items.main] === money + 75, String(me.belongings.wallet[items.main] - money));
  check("standing with the folk", me.standing.get(folk) === standing + 250, String(me.standing.get(folk)));
  const chosen = items.typeIndex.get(choice[1]);
  check("the item chosen", me.belongings.bag.some((x) => x != null && server.debug.items.ctx.store.get(x).type === chosen));
  check("the salve taken back", salveSlot() < 0);
  check("done once: not offered again", !(await talk(giverE)).quests.some((q) => q.id === "q:probe/1"));

  // A quest that hands an item over on taking it (no objective for it); with a full bag it is refused whole.
  const gift = quest(20, { giver, ender: maker, requires: { quests: [], level: 1 }, gives: ["sealedLetter"], objectives: [{ kind: "deliver", item: "sealedLetter", to: maker, line: t("Bring the letter") }] });
  server.debug.quests.define([gift]);
  const letter = items.typeIndex.get("sealedLetter");
  const itemSystem = server.debug.items;
  const holds = () => me.belongings.bag.filter((x) => x != null && itemSystem.ctx.store.get(x).type === letter).length;
  await talk(giverE);
  const filler = items.typeIndex.get("tunic");
  while (me.belongings.bag.includes(null)) itemSystem.give(me, filler, 1);
  await send({ type: "questAccept", npc: giverE.id, quest: "q:probe/20" });
  check("a quest that gives an item with a full bag is refused", last("questRefused")?.reason === "bagFull" && !state(20) && holds() === 0, JSON.stringify(last("questRefused")));
  const at8 = me.belongings.bag.findIndex((x) => x != null && itemSystem.ctx.store.get(x).type === filler);
  await send({ type: "itemDrop", from: { container: 0, slot: at8 }, count: 0 });
  await send({ type: "questAccept", npc: giverE.id, quest: "q:probe/20" });
  check("...taken once there is room, the item handed over and no objective for it", state(20)?.state === "active" && holds() === 1 && state(20).counts.length === 1, JSON.stringify(state(20)));
  await send({ type: "questAbandon", quest: "q:probe/20" });
  check("abandoned: the item taken back", holds() === 0);
  // The filler goes, so the bag has room for what the next tests hand over.
  for (let slot = 0; slot < me.belongings.bag.length; slot++) {
    const held = me.belongings.bag[slot];
    if (held != null && itemSystem.ctx.store.get(held).type === filler) await send({ type: "itemDrop", from: { container: 0, slot }, count: 0 });
  }

  // Abandoning and failing leave nothing behind.
  const timed = quest(7, { giver, ender: giver, requires: { quests: [], level: 1 }, within: 2, objectives: [{ kind: "receive", item: "sealedLetter", from: maker, line: t("Fetch the letter") }] });
  server.debug.quests.define([timed]);
  await talk(giverE);
  await send({ type: "questAccept", npc: giverE.id, quest: "q:probe/7" });
  await pump(5, 1);
  check("out of time: failed", state(7)?.state === "failed");
  await send({ type: "questAbandon", quest: "q:probe/7" });
  check("abandoned: gone, and can be taken again", !state(7) && (await talk(giverE)).quests.some((q) => q.id === "q:probe/7" && q.state === "offer"));

  // --- quest items belong to their quest line (QUESTS.md, *Quest items*) ---
  const bind = (chainId) => (hashString(chainId) >>> 0) || 1;
  const letterType = items.typeIndex.get("sealedLetter");
  const salveType = items.typeIndex.get("herbalSalve");
  const stack = () => me.belongings.bag.map((x) => (x != null ? server.debug.items.ctx.store.get(x) : null)).filter(Boolean);
  const letters = () => stack().filter((x) => x.type === letterType);
  const salves = () => stack().filter((x) => x.type === salveType);
  const errand = (n, to) => quest(n, { giver, ender: to, chain: { id: `q:errand${n}`, index: 1, of: 1 }, requires: { quests: [], level: 1 }, objectives: [{ kind: "receive", item: "sealedLetter", from: giver, line: t("Take the letter") }, { kind: "deliver", item: "sealedLetter", to, line: t("Deliver it") }] });
  const cure = (n) => quest(n, { giver: maker, ender: maker, chain: { id: `q:cure${n}`, index: 1, of: 1 }, requires: { quests: [], level: 1 }, objectives: [{ kind: "receive", item: "herbalSalve", from: maker, line: t("Take the salve") }, { kind: "use", item: "herbalSalve", on: beasts, below: 1, count: 1, line: t("Salve a beast") }] });
  server.debug.quests.define([errand(8, healer), errand(9, maker), cure(10), cure(11)]);

  // Two errands with the same kind of letter: each has its own.
  await talk(giverE);
  await send({ type: "questAccept", npc: giverE.id, quest: "q:probe/8" });
  await send({ type: "questAccept", npc: giverE.id, quest: "q:probe/9" });
  check("two errands, two letters of one type held at once", letters().length === 2, String(letters().length));
  check("...each made for its quest line", letters().map((x) => x.roll).sort().join() === [bind("q:errand8"), bind("q:errand9")].sort().join(), letters().map((x) => x.roll).join());
  await talk(makerE);
  check("the letter delivered is the one made for that errand", state(9)?.state === "ready" && state(8)?.counts[1] === 0, `${JSON.stringify(state(8))} ${JSON.stringify(state(9))}`);
  check("...the other errand keeps its own", letters().length === 1 && letters()[0].roll === bind("q:errand8"), letters().map((x) => x.roll).join());
  // Abandoning takes its item, and only its item.
  await send({ type: "questAbandon", quest: "q:probe/8" });
  check("abandoned: its letter is gone", letters().length === 0, String(letters().length));
  await talk(makerE);
  await send({ type: "questComplete", npc: makerE.id, quest: "q:probe/9", choice: 0 });
  check("the other errand still handed in", done(9));
  await talk(giverE);
  await send({ type: "questAccept", npc: giverE.id, quest: "q:probe/8" });
  check("taken again: handed the letter again", letters().length === 1 && letters()[0].roll === bind("q:errand8"));
  await send({ type: "questAbandon", quest: "q:probe/8" });

  // Two cures: only the salve of its own quest line counts when used.
  await talk(makerE);
  await send({ type: "questAccept", npc: makerE.id, quest: "q:probe/10" });
  await send({ type: "questAccept", npc: makerE.id, quest: "q:probe/11" });
  check("two cures, two salves", salves().length === 2 && new Set(salves().map((x) => x.roll)).size === 2, String(salves().length));
  const slotOfSalve = (chainId) => me.belongings.bag.findIndex((x) => x != null && server.debug.items.ctx.store.get(x).type === salveType && server.debug.items.ctx.store.get(x).roll === bind(chainId));
  const wounded = server.debug.creatures.debug.spawn("mainland", kind, me.x + 3, me.z, 1);
  await send({ type: "target", id: wounded.id });
  await send({ type: "itemUse", from: { container: 0, slot: slotOfSalve("q:cure11") } }, 70);
  check("the salve of the second cure counts for the second", state(11)?.state === "ready", JSON.stringify(state(11)));
  check("...and not for the first, which has a salve of its own", state(10)?.counts[1] === 0, JSON.stringify(state(10)));
  await send({ type: "questAbandon", quest: "q:probe/10" });
  check("abandoned: its salve is gone, the other's stays", salves().length === 1 && salves()[0].roll === bind("q:cure11"));
  await talk(makerE);
  await send({ type: "questComplete", npc: makerE.id, quest: "q:probe/11", choice: 0 });
  check("handed in: the salve taken back", done(11) && salves().length === 0, String(salves().length));

  // A salve lost with an abandoned try of the quest that uses it is handed again when it is taken again.
  const parts = (n, chainId, index) => quest(n, { giver: maker, ender: maker, chain: { id: chainId, index, of: 2 }, requires: { quests: [], level: 1 }, objectives: index === 1 ? [{ kind: "receive", item: "herbalSalve", from: maker, line: t("Take the salve") }] : [{ kind: "use", item: "herbalSalve", on: beasts, below: 1, count: 1, line: t("Salve a beast") }] });
  const looked = { herbalSalve: { name: t("Maker's Salve"), icon: "herb-clover", tint: "" } };
  const first = { ...parts(12, "q:line", 1), itemLooks: looked };
  const second = { ...parts(13, "q:line", 2), requires: { quests: ["q:probe/12"], level: 1 }, itemLooks: looked };
  server.debug.quests.define([first, second]);
  await talk(makerE);
  await send({ type: "questAccept", npc: makerE.id, quest: "q:probe/12" });
  await send({ type: "questComplete", npc: makerE.id, quest: "q:probe/12", choice: 0 });
  check("a chain's first quest done: its salve kept for the next", done(12) && salves().length === 1);
  // A quest item no quest could use (one kept from before, or from a quest that is gone) goes when the
  // character enters; one a quest line still to do could use stays, even between two of its quests.
  server.debug.items.give(me, letterType, 1);
  check("a letter of no quest line held (a leftover)", letters().length === 1 && letters()[0].roll !== bind("q:errand8"));
  await send({ type: "logout", toMenu: false }, 10);
  await send({ type: "enterWorld", character, dimension: "" }, 15);
  me = server.debug.entity(id);
  giverE = npcs.entityOf(giver);
  healerE = npcs.entityOf(healer);
  makerE = npcs.entityOf(maker);
  check("entering: the leftover letter is gone", letters().length === 0, String(letters().length));
  check("...and the client is told the quest of the salve it holds between two, to name it", inbox.some((m) => m.type === "questDefs" && m.defs.some((d) => d.id === "q:probe/12")));
  check("...and the salve kept between two quests of a line stays", salves().length === 1 && salves()[0].roll === bind("q:line"), String(salves().length));
  await talk(makerE);
  await send({ type: "questAccept", npc: makerE.id, quest: "q:probe/13" });
  await send({ type: "questAbandon", quest: "q:probe/13" });
  check("the next one abandoned: the salve goes with it", salves().length === 0, String(salves().length));
  await send({ type: "questAccept", npc: makerE.id, quest: "q:probe/13" });
  check("...and is handed again when it is taken again", salves().length === 1 && salves()[0].roll === bind("q:line"));
  await send({ type: "questAbandon", quest: "q:probe/13" });

  // --- dropped quest items: only while the quest is active, only for those on it, a chance that can be set ---
  const pelt = items.typeIndex.get("questPelt");
  const peltsOf = (list) => list.map((id) => (id == null ? null : server.debug.items.ctx.store.get(id))).filter((x) => x && x.type === pelt);
  // A second player, with a character of its own (the world saves, so there are no quick ones).
  const others = createLocalChannel();
  server.connect(others.server);
  others.client.send({ type: "hello", protocol: PROTOCOL_VERSION, select: true, name: "", dimension: "" });
  let otherId = 0;
  let otherCharacter = "";
  const pumpOthers = async (steps) => {
    for (let i = 0; i < steps; i++) {
      await pump(1);
      for (const m of others.client.receive()) {
        if (m.type === "entered") otherId = m.playerId;
        if (m.type === "transfer") others.client.send({ type: "arrived" });
        if (m.type === "characters") otherCharacter = m.list.find((c) => c.name === "Bystander")?.id ?? otherCharacter;
      }
    }
  };
  await pumpOthers(3);
  others.client.send({ type: "characterCreate", name: "Bystander", origins: {}, look: { seed: 31, race: "human", outfit: "", sex: "" } });
  await pumpOthers(3);
  others.client.send({ type: "enterWorld", character: otherCharacter, dimension: "" });
  await pumpOthers(15);
  const bystander = server.debug.entity(otherId);
  check("a second player is in the world", !!bystander && bystander !== me);
  const dropLine = (n, chance) => quest(n, { giver, ender: giver, chain: { id: `q:drop${n}`, index: 1, of: 1 }, requires: { quests: [], level: 1 }, objectives: [{ kind: "drop", item: "questPelt", from: beasts, count: 2, chance, line: t("Pelts") }] });
  server.debug.quests.define([dropLine(14, 1), dropLine(15, 0)]);
  /** A creature killed with both players on its threat table: its corpse. */
  const killedBy = async () => {
    const corpse = server.debug.creatures.debug.spawn("mainland", kind, me.x + 2, me.z, 1);
    addThreat(server.debug.skills.sys, corpse, me, 10);
    addThreat(server.debug.skills.sys, corpse, bystander, 10);
    server.debug.skills.kill(corpse);
    await pump(2);
    return corpse;
  };
  const seenBy = (corpse, who) => peltsOf(server.debug.items.lootSeenBy(corpse, who));
  const heldPelts = () => stack().filter((x) => x.type === pelt);
  await talk(giverE);
  let corpse = await killedBy();
  check("no quest, no drop: a kill before the quest leaves nothing for anyone", seenBy(corpse, me).length === 0 && seenBy(corpse, bystander).length === 0);
  await send({ type: "questAccept", npc: giverE.id, quest: "q:probe/14" });
  corpse = await killedBy();
  check("on the quest: the kill leaves the item in the loot, for that player", seenBy(corpse, me).length === 1 && seenBy(corpse, me)[0].roll === bind("q:drop14"), String(seenBy(corpse, me).length));
  check("...and not for the player who is not on it, though on the threat table", seenBy(corpse, bystander).length === 0);
  check("it does not count until taken", state(14)?.counts[0] === 0, JSON.stringify(state(14)));
  check("the corpse is lootable for the player on the quest", server.debug.items.lootable(corpse, me));
  check("...and its window shows the item", server.debug.items.lootSeenBy(corpse, me).some((id) => id != null && server.debug.items.ctx.store.get(id).type === pelt));
  await send({ type: "teleport", x: corpse.x + 1, z: corpse.z }, 3);
  await send({ type: "lootOpen", entity: corpse.id });
  check("the loot window is sent with the item for them", last("loot")?.entity === corpse.id && last("loot").items.some((x) => x && x.type === "questPelt"), JSON.stringify(last("loot")?.items?.map((x) => x?.type)));
  await send({ type: "lootTake", slot: 0xffff });
  check("taken: it counts, and is in the bag", state(14)?.counts[0] === 1 && heldPelts().length === 1 && heldPelts()[0].roll === bind("q:drop14"), JSON.stringify(state(14)));
  await send({ type: "lootClose" });
  // A second corpse: the item goes on the same stack.
  corpse = await killedBy();
  await send({ type: "teleport", x: corpse.x + 1, z: corpse.z }, 3);
  await send({ type: "lootOpen", entity: corpse.id });
  await send({ type: "lootTake", slot: 0xffff });
  check("a second one stacks with the first (one stack of 2)", heldPelts().length === 1 && heldPelts()[0].count === 2, JSON.stringify(heldPelts().map((x) => x.count)));
  check("the objective is done at its count", state(14)?.state === "ready");
  await send({ type: "itemDrop", from: { container: 0, slot: me.belongings.bag.findIndex((x) => x != null && server.debug.items.ctx.store.get(x).type === pelt) }, count: 0 });
  check("a dropped quest item cannot be dropped", heldPelts().length === 1);
  await send({ type: "questAbandon", quest: "q:probe/14" });
  check("abandoned: the whole stack goes", heldPelts().length === 0);
  await talk(giverE);
  await send({ type: "questAccept", npc: giverE.id, quest: "q:probe/14" });
  check("taken again: it starts from nothing", state(14)?.counts[0] === 0 && heldPelts().length === 0);
  await send({ type: "questAbandon", quest: "q:probe/14" });
  // The chance is the part's, and a rule scales every one.
  await send({ type: "questAccept", npc: giverE.id, quest: "q:probe/15" });
  let none = 0;
  for (let i = 0; i < 6; i++) none += seenBy(await killedBy(), me).length;
  check("a chance of 0: nothing ever drops", none === 0, String(none));
  await send({ type: "questAbandon", quest: "q:probe/15" });
  await send({ type: "questAccept", npc: giverE.id, quest: "q:probe/14" });
  rules.quests.dropChance = 0;
  none = 0;
  for (let i = 0; i < 6; i++) none += seenBy(await killedBy(), me).length;
  check("the rules' drop chance at 0 stops a chance of 1", none === 0, String(none));
  rules.quests.dropChance = 1;
  let some = 0;
  for (let i = 0; i < 6; i++) some += seenBy(await killedBy(), me).length;
  check("...and at 1 every kill drops one (a chance of 1)", some === 6, String(some));
  await send({ type: "questAbandon", quest: "q:probe/14" });
  check("abandoned: nothing left in the bag", heldPelts().length === 0);

  // A named creature (QUESTS.md, *Named creatures*): made at its spot while one on the quest is near, and only it counts.
  const namedAt = { x: field.x, z: field.z };
  server.debug.quests.define([quest(30, { giver, ender: giver, chain: null, requires: { quests: [], level: 1 }, objectives: [{ kind: "kill", creatures: beasts, count: 1, line: t("Old Greytooth slain"), named: { name: t("Old Greytooth"), ...namedAt, level: 3 } }] })]);
  await talk(giverE);
  await send({ type: "questAccept", npc: giverE.id, quest: "q:probe/30" });
  await send({ type: "teleport", x: namedAt.x - 4, z: namedAt.z }, 3);
  const greytooth = () => [...server.debug.dimensions.get("mainland").entities.values()].find((e) => e.creature && e.name === "Old Greytooth" && !e.combat?.dead);
  for (let k = 0; k < 20 && !greytooth(); k++) await pump(3);
  const old = greytooth();
  check("the named creature stands at its spot, at its level, by its name", !!old && Math.hypot(old.x - namedAt.x, old.z - namedAt.z) < 3 && old.creature.level === 3, JSON.stringify(old && { x: old.x - namedAt.x, z: old.z - namedAt.z, level: old.creature.level }));
  await killBeast();
  check("another of its kind does not count", state(30)?.counts[0] === 0, JSON.stringify(state(30)));
  if (old) {
    addThreat(server.debug.skills.sys, old, me, 10);
    server.debug.skills.kill(old);
    await pump(2);
  }
  check("the named one counts", state(30)?.state === "ready", JSON.stringify(state(30)));
  await send({ type: "questAbandon", quest: "q:probe/30" });
});

// --- segments: the pieces fit together, whatever the world ---
/** Every chain the rules could make, by walking from each opener, ignoring what a settlement has:
 *  of these themes (any free segments if none), between `min` and `max` segments. */
function chainsOf(q, { themes = null, min = 1, max = q.chain.max } = {}) {
  const segments = [...q.segments.values()];
  const allowed = (s) => s.weight > 0 && (themes ? s.theme.some((t) => themes.includes(t)) : s.free);
  const found = [];
  const walk = (chain) => {
    const last = chain[chain.length - 1];
    if (last.roles.includes("closer") && chain.length >= min) found.push(chain);
    if (chain.length >= max || (chain.length > 1 && !last.roles.includes("middle"))) return;
    const final = chain.length + 1 >= max;
    for (const s of segments) {
      if (!allowed(s) || chain.includes(s) || !(s.roles.includes("closer") || (!final && s.roles.includes("middle"))) || !themeFits(chain, s)) continue;
      if (composeChain("", [...chain, s])) walk([...chain, s]);
    }
  };
  for (const s of segments) if (allowed(s) && s.roles.includes("opener")) walk([s]);
  return found;
}
/** The objective kinds a chain asks, in order. */
const kindsOf = (q, chain) => chain.flatMap((s) => s.quest.parts.map((p) => q.parts.get(p.part).kind));

await section("segments", async () => {
  const q = loadRulesFromDisk(CONFIG).quests;
  const segments = [...q.segments.values()];
  check("there are segments of each role", ["opener", "middle", "closer"].every((r) => segments.some((s) => s.roles.includes(r))));
  // The free chains.
  const free = chainsOf(q);
  const reached = new Set(free.flat().map((s) => s.id));
  for (const s of segments) if (s.weight > 0 && s.free && s.roles.includes("opener")) check(`opener ${s.id} reaches a closer`, free.some((c) => c[0] === s));
  for (const s of segments) if (s.weight > 0 && s.free && s.theme.every((t) => !q.plots.some((p) => p.draw?.themes.includes(t)))) check(`segment ${s.id} is on some free chain`, reached.has(s.id));
  log(`${segments.length} segments, ${free.length} possible free chains of at most ${q.chain.max}`);
  // The plots that draw a chain (the intro's story): every one it could be.
  for (const plot of q.plots.filter((p) => p.draw)) {
    const variants = chainsOf(q, plot.draw);
    log(`${plot.id}: ${variants.length} possible stories of ${plot.draw.min} to ${plot.draw.max}`);
    const used = new Set(variants.flat().map((s) => s.id));
    for (const s of segments) if (s.theme.some((t) => plot.draw.themes.includes(t)) && s.weight > 0) check(`${plot.id}: ${s.id} is in some story`, used.has(s.id));
  }
  // Every tag a quest asks of creatures is one some creature of the pack has, with the family and
  // hostility it asks alongside.
  const kinds = [...loadCreatureRulesFromDisk(CONFIG, loadRulesFromDisk(CONFIG), SEED).kinds.values()];
  for (const s of segments) {
    const need = s.creatures;
    if (!need) continue;
    const some = kinds.some((k) => (!need.family || need.family.includes(k.family)) && (!need.hostility || need.hostility.includes(k.template.hostility)) && (!need.tags || need.tags.every((t) => k.tags.includes(t))));
    check(`segment ${s.id}: a creature has what it asks (${JSON.stringify(need)})`, some);
  }
  // A recipe or chain that breaks its own rules does not compose.
  const get = (id) => q.segments.get(id);
  check("a closer cannot start a chain that wants what it lacks", composeChain("x", [get("sicknessTry")]) === null);
  check("segments out of order do not fit", composeChain("x", [get("sicknessAsk"), get("sicknessHerbs")]) === null);
  check("a curse does not follow a sickness", composeChain("x", [get("sicknessAsk"), get("sicknessSample"), get("curseSigns")]) === null);
  check("the same help is not asked twice", composeChain("x", [get("sicknessAsk"), get("sicknessSample"), get("sicknessMaker"), get("makerGone")]) === null);
  check("wanting creatures nobody is does not fit", composeChain("x", [{ ...get("foldTrouble"), creatures: { hostility: ["hostile"], family: null } }, { ...get("pelts"), roles: ["middle"], creatures: { hostility: ["friendly"], family: null } }]) === null);
  // A quest item's technical identity (its roll) is unique by construction: made of where the line is.
  {
    const seen = new Map();
    let clash = 0;
    for (let d = 0; d < 3; d++) for (let site = 0; site < 40; site++) for (let n = 0; n < 30; n++) {
      const bind = bindFor(d, site, n);
      if (seen.has(bind) || bind === 0) clash++;
      seen.set(bind, `${d}/${site}/${n}`);
    }
    check("rolls of lines of different places never clash, nor are 0 (3 dimensions, 40 settlements, 30 quests)", clash === 0, String(clash));
    check("...the highest places fit", bindFor(63, 65535, 1022) > 0 && bindFor(63, 65535, 1022) <= 4294967295 && bindFor(0, 0, 0) === 1);
    check("a line that would outgrow its bits fails loudly, not silently", ["dimension", "site", "index"].every((what, i) => { try { bindFor(i === 0 ? 64 : 0, i === 1 ? 65536 : 0, i === 2 ? 1023 : 0); return false; } catch { return true; } }));
    check("the same place gives the same roll", bindFor(1, 7, 3) === bindFor(1, 7, 3) && bindFor(1, 7, 3) !== bindFor(1, 7, 4) && bindFor(1, 7, 3) !== bindFor(1, 8, 3) && bindFor(1, 7, 3) !== bindFor(2, 7, 3));
  }
  // Someone who is gone can be spoken of, never met.
  const dead = { ...get("makerGone"), quest: { ...get("makerGone").quest, ender: "gone" } };
  check("a quest cannot be ended by someone who is gone", composeChain("x", [get("sicknessAsk"), get("sicknessSample"), dead]) === null);
});

// --- the order the world's quests are made in ---
await section("quest order", () => {
  const ids = Array.from({ length: 40 }, (_, i) => i);
  const a = questOrder(1, "mainland", ids);
  check("a permutation of the settlements", [...a].sort((x, y) => x - y).join() === ids.join());
  check("the same however they are listed", questOrder(1, "mainland", [...ids].reverse()).join() === a.join());
  check("shuffled, not in id order", a.join() !== ids.join());
  check("different for another seed", questOrder(2, "mainland", ids).join() !== a.join());
});

// --- the generator: every settlement's quests, well formed, the same for the same seed ---
/** A server on a config and seed, with one quick player at the start; its casts made on asking. */
/** The last world made: the same config and seed again (the determinism and weighting checks) reuses it - a world is the slow part, and the quests are what is under test. */
let lastWorld = null;
async function generatedWorld(config, seed, weights = true, tweak = null) {
  const { content, packs } = loadContentFromDisk(config);
  const rules = loadRulesFromDisk(config);
  tweak?.(rules);
  // Weighting off: every place, kind and object as likely as any other, wherever it is and however used.
  if (!weights) rules.quests.weighting = { distance: 1e12, reuse: { here: 0, elsewhere: 0 }, kind: { here: 0, elsewhere: 0 }, crowding: { radius: 0, each: 0 } };
  const creatures = loadCreatureRulesFromDisk(config, rules, seed);
  const progression = loadProgressionRulesFromDisk(config, rules, seed);
  const items = loadItemRulesFromDisk(config, rules, seed);
  if (lastWorld?.key !== `${config}/${seed}`) lastWorld = { key: `${config}/${seed}`, worldData: quiet(() => createWorldData(seed, content)) };
  const worldData = lastWorld.worldData;
  const server = createServer({ seed, config, packs, dimensions: content.dimensions, rules, creatures, items, progression, loadDimension: () => ({ world: worldData }) });
  const channel = createLocalChannel();
  server.connect(channel.server);
  channel.client.send({ type: "hello", protocol: PROTOCOL_VERSION, name: "Scout", dimension: "" });
  for (let i = 0; i < 6; i++) {
    await new Promise((resolve) => setImmediate(resolve));
    server.step(1 / 30);
    for (const m of channel.client.receive()) if (m.type === "transfer") channel.client.send({ type: "arrived" });
  }
  // Every settlement's quests exist as soon as the dimension has loaded, with no one near them.
  const quests = [];
  for (const l of worldData.settlementLayouts) for (let n = 0; ; n++) {
    const def = server.debug.quests.def(`q:mainland/${l.siteId}/${n}`);
    if (!def) break;
    quests.push(def);
  }
  const casts = new Map(worldData.settlementLayouts.map((l) => [l.siteId, server.debug.npcs.debug.cast("mainland", l.siteId)]));
  return { server, rules, items, worldData, casts, quests, channel, creatures };
}

await section("the generator", async () => {
  // Small worlds only (the owner, 2026-12-08): a tiny one may hold a single settlement, with no road on to another.
  for (const [config, seeds] of [["small", pick(2, 3)]]) {
    for (let s = 0; s < seeds; s++) {
      const seed = 4000 + s * 911;
      const tag = `${config} seed ${seed}`;
      const w = await generatedWorld(config, seed);
      // The same quests from a second server on the same world: once per config in quick mode, every world in full.
      const again = s === 0 || pick(false, true) ? await generatedWorld(config, seed) : null;
      check(`${tag}: every settlement has quests before anyone is near`, w.worldData.settlementLayouts.every((l) => w.quests.some((q) => q.id.startsWith(`q:mainland/${l.siteId}/`))), `${w.quests.length} quests`);
      if (again) check(`${tag}: the same quests twice`, JSON.stringify(w.quests) === JSON.stringify(again.quests));
      const npcIds = new Map();
      for (const cast of w.casts.values()) for (const n of cast?.npcs ?? []) npcIds.set(n.id, n);
      const [start] = w.server.debug.starts.get("mainland");
      const startQuests = w.quests.filter((q) => q.id.startsWith(`q:mainland/${start.settlement}/`));
      // The intro is one chain: the welcome, a story drawn for this world, and the letter on.
      let length = 1;
      while (length < startQuests.length && startQuests[length].requires.quests[0] === startQuests[length - 1].id) length++;
      const intro = startQuests.slice(0, length);
      const story = intro.filter((q) => q.chain);
      const plot = w.rules.quests.plots.find((p) => p.draw);
      check(`${tag}: the start has an intro of ${length}, its story ${story.length}`, story.length >= plot.draw.min && story.length <= plot.draw.max, String(story.length));
      const first = npcIds.get(intro[0]?.giver);
      check(`${tag}: the intro begins with the reeve`, first?.role === "reeve", first?.role);
      // A part that hands an item over from the quest's own giver is no objective, so "receive" is left out of both.
      const bare = (list) => list.filter((k) => k !== "receive").join();
      const kinds = bare(story.flatMap((q) => q.objectives.map((o) => o.kind)));
      const stories = chainsOf(w.rules.quests, plot.draw).map((c) => bare(kindsOf(w.rules.quests, c)));
      check(`${tag}: its story is one the rules can make`, stories.includes(kinds), kinds);
      const letter = intro.at(-1);
      const to = npcIds.get(letter?.ender);
      check(`${tag}: the road on to another settlement`, letter?.objectives.at(-1)?.kind === "deliver" && to && !to.id.startsWith(`npc:mainland/${start.settlement}/`), letter?.ender);
      // Where the generator sends a player, and who stands there.
      {
        // A hunt is sent to a hunting ground of its kind, and is at that ground's level (QUESTS.md, *Levels*).
        const hunts = w.quests.flatMap((q) => q.objectives.filter((o) => o.kind === "kill" || o.kind === "drop" || o.kind === "loot" || o.kind === "use").map((o) => ({ q, o })));
        const grounded = hunts.filter(({ q, o }) => {
          if (!o.area) return false;
          const kinds = (o.kind === "kill" ? o.creatures : o.kind === "use" ? o.on : o.from).kinds;
          const points = w.server.debug.creatures.debug.points("mainland", o.area.x, o.area.z, 5).filter((p) => p.members.some((m) => kinds.includes(m.kind.id)));
          return points.some((p) => Math.max(...p.members.map((m) => m.level)) === q.level);
        });
        check(`${tag}: hunts are sent to a ground of their kind, at its level`, hunts.length === 0 || grounded.length / hunts.length >= 0.9, `${grounded.length}/${hunts.length}`);
        // Someone in trouble (QUESTS.md): a held feature's giver stands at its anchor, and its quests are about its occupants.
        const pts = (x, z) => w.server.debug.creatures.debug.points("mainland", x, z, 80);
        const heldPoints = [
          ...w.worldData.features.filter((f) => w.rules.quests.troubleGivers[f.kind.id]).map((f) => pts(f.x, f.z).find((p) => p.feature && p.feature.kind === f.kind.id && p.feature.site === f.id)),
          ...w.worldData.caveMouths.map((m, i) => (m.style === "mine" || !w.rules.quests.troubleGivers.caveMouth ? undefined : pts(m.x, m.z).find((p) => p.feature && p.feature.kind === "caveMouth" && p.feature.site === i))),
        ].filter((p) => p?.feature?.anchor);
        const castPeople = [...w.casts.values()].flatMap((c) => c?.npcs ?? []).filter((n) => n.spot);
        const atAnchor = heldPoints.map((p) => ({ p, n: castPeople.find((n) => Math.hypot(n.spot.x - p.feature.anchor.x, n.spot.z - p.feature.anchor.z) < 0.5) })).filter((x) => x.n);
        const aboutThem = atAnchor.filter(({ p, n }) => w.quests.some((q) => q.giver === n.id && q.objectives.some((o) => (o.kind === "kill" ? o.creatures : o.kind === "use" ? o.on : o.kind === "drop" || o.kind === "loot" ? o.from : null)?.kinds.some((k) => p.members.some((m) => m.kind.id === k)))));
        log(`${tag}: ${heldPoints.length} held features (${heldPoints.map((p) => p.feature.group).join(", ")}), ${atAnchor.length} with someone in trouble at the anchor, ${aboutThem.length} of them with a quest about the occupants`);
        check(`${tag}: a held feature has someone in trouble at its anchor`, atAnchor.length === heldPoints.length, `${atAnchor.length}/${heldPoints.length}`);
        check(`${tag}: ...whose quests are about the occupants`, aboutThem.length === atAnchor.length, `${aboutThem.length}/${atAnchor.length}`);
      }
      // Quest items are named for their line and drawn from the rules' lists (QUESTS.md, *Quest items*).
      {
        const lists = w.rules.quests.itemLooks;
        // A part reference's own icon for its item (a daybook among parcels) is as good as the lists'.
        const ownIcons = new Set([...w.rules.quests.plots.flatMap((p) => p.quests), ...[...w.rules.quests.segments.values()].map((x) => x.quest)].flatMap((qq) => qq.parts.map((r) => r.itemIcon)).filter(Boolean));
        const lines = new Map();
        let broken = 0;
        for (const q of w.quests) {
          const types = [...new Set(q.objectives.flatMap((o) => (o.kind === "receive" || o.kind === "use" || o.kind === "deliver" ? [o.item] : [])))];
          for (const type of types) {
            const look = q.itemLooks?.[type];
            const shown = look ? fillText(look.name.text, look.name.args) : "";
            const list = lists[type] ?? { icons: [], tints: [] };
            if (!look || shown === "" || shown.includes("{") || /undefined| {2}/.test(shown)) broken++;
            else if ((look.icon !== "" || list.icons.length > 0) && !list.icons.includes(look.icon) && !ownIcons.has(look.icon)) broken++;
            else if ((look.tint !== "" || list.tints.length > 0) && !list.tints.includes(look.tint)) broken++;
            else {
              const key = `${bindOf(q)}/${type}`;
              if (lines.has(key) && JSON.stringify(lines.get(key)) !== JSON.stringify(look)) broken++;
              lines.set(key, look);
            }
          }
        }
        check(`${tag}: every quest item named, drawn from the lists, and the same all along its line (${lines.size} lines)`, broken === 0, `${broken} not`);
        // No two quest lines have the same roll (their items' technical identity).
        const owners = new Map();
        let shared = 0;
        for (const q of w.quests) {
          const line = q.chain?.id ?? q.id;
          if (owners.has(bindOf(q)) && owners.get(bindOf(q)) !== line) shared++;
          owners.set(bindOf(q), line);
        }
        check(`${tag}: no two quest lines share a roll (${owners.size} lines)`, shared === 0, `${shared} shared`);
        const withItems = w.quests.filter((q) => q.itemLooks);
        const dims = new Set(withItems.map((q) => q.bind >>> 26));
        check(`${tag}: the roll says where its line is (one dimension, its settlement, its index)`, dims.size === 1 && withItems.every((q) => ((q.bind >>> 10) & 0xffff) === Number(q.id.split("/")[1]) && (q.bind & 0x3ff) - 1 === Number((q.chain ? q.chain.id.split("#")[0] : q.id).split("/")[2])), JSON.stringify([...dims]));
      }
      let bad = 0;
      let huntQuests = 0;
      for (const q of w.quests) {
        const site = Number(q.id.split("/")[1]);
        const layout = w.worldData.settlementLayouts.find((l) => l.siteId === site);
        const problems = [];
        if (!npcIds.has(q.giver)) problems.push("giver");
        if (!npcIds.has(q.ender)) problems.push("ender");
        for (const o of q.objectives) {
          if ((o.kind === "talk" && !npcIds.has(o.npc)) || (o.kind === "receive" && !npcIds.has(o.from)) || (o.kind === "deliver" && !npcIds.has(o.to))) problems.push(`${o.kind} npc`);
          if ((o.kind === "receive" || o.kind === "use" || o.kind === "deliver") && !w.items.typeIndex.has(o.item)) problems.push(`item ${o.item}`);
          if ((o.kind === "kill" || o.kind === "loot" || o.kind === "drop" || o.kind === "use") && (o.kind === "loot" || o.kind === "drop" ? o.from : o.kind === "use" ? o.on : o.creatures).kinds.length === 0) problems.push(`${o.kind} creatures`);
          // Within reach, or anywhere in the giver's own zone (QUESTS.md, *Levels*).
          const ownZone = w.worldData.settlements.find((x) => x.id === layout.siteId)?.areaId;
          // (A feature's giver's quests start from the feature: measured from where the giver stands too.)
          const giverSpot = npcIds.get(q.giver)?.spot;
          const far = (x, z) => Math.hypot(o.area.x - x, o.area.z - z) > w.rules.quests.reach + 200;
          if ((o.kind === "gather" || o.kind === "reach") && far(layout.x, layout.z) && (!giverSpot || far(giverSpot.x, giverSpot.z)) && w.worldData.sampleTerrain(o.area.x, o.area.z).primaryAreaId !== ownZone) problems.push(`${o.kind} too far`);
          if (fillText(o.line.text, o.line.args).includes("{")) problems.push(`line "${o.line.text}"`);
          // What a quest asks you to hunt has what it asks: pelts of the furred, a sickness of mammals.
          const wants = o.line.text.startsWith("Good pelts") ? "furred" : /^(Tainted blood|Salve a weakened)/.test(o.line.text) ? "mammal" : null;
          const targets = o.kind === "loot" || o.kind === "drop" ? o.from.kinds : o.kind === "use" ? o.on.kinds : o.kind === "kill" ? o.creatures.kinds : [];
          if (wants) {
            huntQuests++;
            if (!targets.every((id) => w.creatures.kinds.get(id)?.tags.includes(wants))) problems.push(`${wants} quest for ${targets.join()}`);
          }
        }
        for (const text of Object.values(q.text)) {
          if (fillText(text.text, text.args).includes("{")) problems.push(`text "${text.text.slice(0, 40)}"`);
          // An argument that is there but empty makes a hole in a sentence.
          for (const [, name] of text.text.matchAll(/\{(\w+)[,}]/g)) if (text.args[name] === "") problems.push(`empty {${name}} in "${text.text.slice(0, 40)}"`);
          if (/ {2}|\[|\]|\|/.test(text.text)) problems.push(`stray markup in "${text.text.slice(0, 40)}"`);
        }
        if (problems.length > 0) {
          bad++;
          if (bad <= 3) log(`  ${q.id}: ${problems.join(", ")}`);
        }
      }
      check(`${tag}: every quest well formed (${w.quests.length})`, bad === 0, `${bad} not`);
      log(`${tag}: ${huntQuests} pelt and sickness objectives, all on the right creatures`);
      const free = w.quests.filter((x) => x.chain && !x.id.startsWith(`q:mainland/${start.settlement}/`) && x.chain.index > 1);
      log(`${tag}: ${free.length} later quests in chains drawn from segments, ${new Set(w.quests.map((x) => x.text.title.text)).size} different titles`);
      const people = [...w.casts.values()].flatMap((c) => c?.npcs ?? []).filter((n) => n.spot);
      log(`${tag}: ${w.quests.length} quests in ${w.casts.size} settlements, ${people.length} quest people (${[...new Set(people.map((p) => p.role))].join(", ")})`);
    }
  }
});

// --- the same name, told apart by the roll ---
await section("names that would clash", async () => {
  // Every letter called just "Letter": any two lines would share a name.
  const plain = { lines: [{ text: "Letter", weight: 1, when: null }], banks: [], motive: false };
  const w = await generatedWorld("small", 4911, true, (rules) => {
    // As many letters as the plots' weights alone give: the mix would draw fewer errands.
    rules.quests.mix.pull = 0;
    for (const part of rules.quests.parts.values()) if (part.item === "sealedLetter") part.itemName = plain;
    for (const owner of [...rules.quests.plots, ...rules.quests.segments.values()]) for (const quest of owner.quests ?? [owner.quest]) for (const ref of quest.parts) if (ref.itemName) ref.itemName = plain;
  });
  const letters = new Map();
  for (const q of w.quests) if (q.itemLooks?.sealedLetter) letters.set(q.chain?.id ?? q.id, { name: fillText(q.itemLooks.sealedLetter.name.text, q.itemLooks.sealedLetter.name.args), roll: bindOf(q) });
  const all = [...letters.values()];
  log(`${all.length} letters all called "Letter": rolls ${all.map((x) => x.roll).join(", ")}`);
  check("there are several letters that share a name", all.length >= 4 && new Set(all.map((x) => x.name)).size === 1, String(all.length));
  check("...and each has a roll of its own", new Set(all.map((x) => x.roll)).size === all.length);
});

// --- the intro chain, played: a new character from the start to its gear, with a log out half way ---
// One seed: INTRO_SEEDS=2,7,8,15 plays one of each kind of story.
for (const introSeed of (process.env.INTRO_SEEDS ?? "2").split(",").map(Number)) await section(`the intro chain (seed ${introSeed})`, async () => {
  const config = "tiny";
  const seed = introSeed;
  const { content, packs } = loadContentFromDisk(config);
  const rules = loadRulesFromDisk(config);
  const creatures = loadCreatureRulesFromDisk(config, rules, seed);
  const progression = loadProgressionRulesFromDisk(config, rules, seed);
  const items = loadItemRulesFromDisk(config, rules, seed);
  const worldData = quiet(() => createWorldData(seed, content));
  const store = createMemoryStore();
  const world = createWorldRecord({ id: "intro", name: "Intro", seed, config, packs: [], hashes: { rules: rules.hash, items: items.hash, creatures: creatures.hash, progression: progression.hash } });
  await store.writeWorld(world);
  const server = createServer({ seed, config, packs, dimensions: content.dimensions, rules, creatures, items, progression, loadDimension: () => ({ world: worldData }), saves: { store, world, interval: 1000 } });
  const channel = createLocalChannel();
  server.connect(channel.server);
  channel.client.send({ type: "hello", protocol: PROTOCOL_VERSION, select: true, name: "", dimension: "" });
  const inbox = [];
  let id = 0;
  const pump = async (steps = 1, dt = 1 / 30) => {
    for (let i = 0; i < steps; i++) {
      await new Promise((resolve) => setImmediate(resolve));
      server.step(dt);
      for (const m of channel.client.receive()) {
        if (m.type === "entered") id = m.playerId;
        if (m.type === "transfer") channel.client.send({ type: "arrived" });
        inbox.push(m);
      }
    }
  };
  const send = async (m, steps = 2) => {
    channel.client.send(m);
    await pump(steps);
  };
  const last = (type) => inbox.filter((m) => m.type === type).at(-1);
  await pump(2);
  await send({ type: "characterCreate", name: "Novice", origins: {}, look: { seed: 21, race: "human", outfit: "", sex: "" } });
  const character = last("characters").list.find((c) => c.name === "Novice").id;
  await send({ type: "enterWorld", character, dimension: "" }, 15);
  let me = server.debug.entity(id);
  const npcs = server.debug.npcs;
  const [start] = server.debug.starts.get("mainland");
  check("the new character stands in the starting village", Math.hypot(me.x - start.x, me.z - start.z) < 3);
  const intro = [];
  for (let n = 0; ; n++) {
    const def = server.debug.quests.def(`q:mainland/${start.settlement}/${n}`);
    if (!def || (n > 0 && def.requires.quests[0] !== intro[n - 1].id)) break;
    intro.push(def);
  }
  check("the intro is there", intro.length >= 6, String(intro.length));
  const half = Math.floor(intro.length / 2);
  const rewarding = intro.find((q) => q.rewards.choice.length > 0);
  const marks = () => inbox.filter((m) => m.type === "markers").at(-1)?.list ?? [];

  /** The entity of an NPC id, its settlement filled first if it is not (the letter's end is elsewhere). */
  const npcEntity = async (npcId) => {
    let e = npcs.entityOf(npcId);
    if (!e) {
      const site = Number(npcId.split("/")[1]);
      const layout = worldData.settlementLayouts.find((l) => l.siteId === site);
      await send({ type: "teleport", x: layout.square.x, z: layout.square.z }, 5);
      e = npcs.entityOf(npcId);
    }
    return e;
  };
  const goTo = async (npcId) => {
    const npc = await npcEntity(npcId);
    await send({ type: "teleport", x: npc.x + Math.sin(npc.facing) * 1.6, z: npc.z + Math.cos(npc.facing) * 1.6 }, 3);
    return npc;
  };
  const talkTo = async (npcId) => {
    const npc = await goTo(npcId);
    await send({ type: "talk", npc: npc.id });
    return npc;
  };
  const state = (q) => server.debug.quests.export(me).active.find((a) => a.id === q.id);
  const done = (q) => server.debug.quests.export(me).done.includes(q.id);
  const fight = async (kind, health = 0) => {
    const beast = server.debug.creatures.debug.spawn("mainland", kind, me.x + 3, me.z, 1);
    if (health === 0) {
      addThreat(server.debug.skills.sys, beast, me, 10);
      server.debug.skills.kill(beast);
    } else beast.resources.current[rules.health] = beast.resources.max[rules.health] * health;
    await pump(2);
    return beast;
  };

  for (const [n, q] of intro.entries()) {
    const giver = await npcEntity(q.giver);
    // The giver's mark, before taking it.
    await goTo(q.giver);
    await pump(16);
    check(`${n + 1}: "!" over its giver`, marks().some(([e, m]) => e === giver.id && m === "!"), JSON.stringify(marks()));
    if (n === 0) {
      // The map's pin says which quest the "!" is for, and what it asks (the map's tooltip).
      const pin = last("mapPins")?.npcs.find(([x, z]) => Math.hypot(x - giver.x, z - giver.z) < 0.2);
      const quest = pin?.[6]?.find(([mark, title]) => mark === "!" && title.text === q.text.title.text);
      check(`the map pin over the giver names its quest and objectives`, !!quest && quest[2].length === q.objectives.length, JSON.stringify(pin?.[6]));
    }
    await talkTo(q.giver);
    check(`${n + 1}: offered`, last("npcWindow")?.quests.some((x) => x.id === q.id && x.state === "offer"), JSON.stringify(last("npcWindow")?.quests));
    await send({ type: "questAccept", npc: giver.id, quest: q.id });
    if (q.objectives[0]?.kind === "talk") {
      // Where talking completes it, the mark over that NPC is yellow from the start, not grey.
      const target = await goTo(q.objectives[0].npc);
      await pump(16);
      check(`${n + 1}: "?" (not grey) over the NPC it sends you to`, marks().some(([e, m]) => e === target.id && m === "?"), JSON.stringify(marks().filter(([e]) => e === target.id)));
    }
    for (const [i, o] of q.objectives.entries()) {
      const at = () => state(q)?.counts[i] ?? (done(q) ? Infinity : 0);
      if (o.kind === "talk") await talkTo(o.npc);
      else if (o.kind === "receive") await talkTo(o.from);
      else if (o.kind === "deliver") await talkTo(o.to);
      else if (o.kind === "kill") for (let k = 0; k < o.count; k++) await fight(o.creatures.kinds[0]);
      else if (o.kind === "loot") for (let k = 0; k < 30 && at() < o.count; k++) await fight(o.from.kinds[0]);
      // A dropped quest item: kill, open the corpse, take what it holds for this player.
      else if (o.kind === "drop") {
        for (let k = 0; k < 40 && at() < o.count; k++) {
          const corpse = await fight(o.from.kinds[0]);
          await send({ type: "lootOpen", entity: corpse.id });
          await send({ type: "lootTake", slot: 0xffff });
          await send({ type: "lootClose" });
        }
      }
      else if (o.kind === "gather") {
        await send({ type: "teleport", x: o.area.x, z: o.area.z }, 10);
        const standing = () => [...server.debug.dimensions.get("mainland").entities.values()].filter((e) => e.key.startsWith(`qo:${q.id}/${i}/`));
        // The objects are filled on the quest system's half-second look: wait for it.
        for (let k = 0; k < 20 && standing().length === 0; k++) await pump(3);
        const objects = standing();
        check(`${n + 1}: the whole area is filled, within its radius`, objects.length === rules.quests.objects.count && objects.every((e) => Math.hypot(e.x - o.area.x, e.z - o.area.z) <= o.area.radius + 0.01), `${objects.length} standing`);
        for (const object of objects.slice(0, o.count)) {
          await send({ type: "teleport", x: object.x + 1, z: object.z }, 2);
          await send({ type: "questObjectTake", entity: object.id });
        }
      } else if (o.kind === "use") {
        const beast = await fight(o.on.kinds[0], Math.min(o.below, 0.5));
        await send({ type: "target", id: beast.id });
        const slot = me.belongings.bag.findIndex((x) => x != null && server.debug.items.ctx.store.get(x).type === items.typeIndex.get(o.item));
        await send({ type: "itemUse", from: { container: 0, slot } }, 80);
        // A salved beast is at peace (E10): renamed, on the folk's side, and told so to the client.
        if (o.calm) {
          const told = inbox.filter((m) => m.type === "entitySpawn" && m.id === beast.id).at(-1);
          check(`${n + 1}: the salved beast is at peace: "${beast.name}"`, beast.hostility === "friendly" && beast.name === fillText(o.calm.text, o.calm.args) && told?.hostility === "friendly" && told?.name === beast.name, JSON.stringify({ name: beast.name, hostility: beast.hostility, told: told && { name: told.name, hostility: told.hostility } }));
          check(`${n + 1}: ...and no fight with it is left`, !beast.combat.attacking && (beast.combat.threat?.size ?? 0) === 0 && !me.combat.attacking);
          log(`  salved: "${beast.name}", ${beast.hostility}, on ${beast.faction}`);
        }
      } else if (o.kind === "reach") await send({ type: "teleport", x: o.area.x, z: o.area.z }, 20);
      check(`${n + 1}: ${o.kind} done`, at() >= ("count" in o ? o.count : 1), JSON.stringify(state(q)));
    }
    check(`${n + 1}: ready`, state(q)?.state === "ready", JSON.stringify(state(q)));
    const ender = await talkTo(q.ender);
    await send({ type: "questComplete", npc: ender.id, quest: q.id, choice: 0 });
    check(`${n + 1}: "${fillText(q.text.title.text, q.text.title.args)}" handed in`, done(q), JSON.stringify(last("questRefused")));
    if (n === half - 1) {
      // Half way: log out and back in.
      await send({ type: "logout", toMenu: false }, 10);
      await send({ type: "enterWorld", character, dimension: "" }, 15);
      me = server.debug.entity(id);
      check(`back half way: the ${half} done, kept`, intro.slice(0, half).every(done));
    }
  }
  const reward = items.typeIndex.get(rewarding.rewards.choice[0]);
  const slot = me.belongings.bag.findIndex((x) => x != null && server.debug.items.ctx.store.get(x).type === reward);
  check("the chosen reward in the bag", slot >= 0, rewarding.rewards.choice.join());
  log(`the intro (seed ${seed}, ${intro.filter((q) => q.chain).map((q) => q.objectives.map((o) => o.kind).join("+")).join(" / ")}): played, rewarded ${items.types[reward].name}`);
});

console.log(`${checks - failures}/${checks} checks passed`);
process.exit(failures > 0 ? 1 : 0);
