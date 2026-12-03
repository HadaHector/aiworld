// The items test (see ITEMS.md): item rules and generated types, rolls, loot tables, belongings and
// equipment on the server, and what clients are told over the boundary.
//   npm run probe -- scripts/probe/items.mjs
import { ContentError } from "../../src/world/content/contentReader.ts";
import { loadItemRulesFromDisk, loadRulesFromDisk, packSourcesFromDisk, readConfigFromDisk } from "../diskContent.mjs";
import { formatMoney, itemStats, resolveItemRules, rollLoot, rollQuality } from "../../src/sim/rules/itemRules.ts";
import { requirementLines } from "../../src/sim/rules/requirements.ts";
import { mulberry32 } from "../../src/world/rng.ts";
import { createEntity } from "../../src/sim/entity.ts";
import { statValue } from "../../src/sim/stats.ts";
import { createItemSystem, GROUND_ITEM_TEMPLATE, TAKE_ALL } from "../../src/sim/items/itemSystem.ts";
import { BAG, BANK, EQUIPMENT } from "../../src/sim/items/items.ts";
import { wearRefusal } from "../../src/sim/items/wear.ts";
import { loadContentFromDisk } from "../diskContent.mjs";
import { createServer } from "../../src/sim/server.ts";
import { hurt } from "../../src/sim/skills/combat.ts";
import { unitMoved } from "../../src/sim/skills/casting.ts";
import { createLocalChannel } from "../../src/sim/channel.ts";
import { PROTOCOL_VERSION } from "../../src/sim/protocol.ts";
import { createWorldData, WORLD_SEED } from "../../src/world/worldData.ts";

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
  try {
    await run();
  } catch (error) {
    failures++;
    console.log(`FAIL ${name} threw:`, error);
  }
}

const CONFIG = "tiny";
const game = loadRulesFromDisk(CONFIG);
const items = loadItemRulesFromDisk(CONFIG, game, 1234);
const typeOf = (id) => items.types[items.typeIndex.get(id)];
const stat = (id) => game.statIndex.get(id);

/** The item rules from the packs plus one probe pack of extra files - for what must be refused. */
function withProbePack(files, seed = 1234) {
  const sources = packSourcesFromDisk(readConfigFromDisk(CONFIG)).sources;
  const probe = { id: "probe", files: [{ path: "pack.json5", text: "{ name: 'Probe', priority: 100 }" }, ...Object.entries(files).map(([path, text]) => ({ path, text }))] };
  return resolveItemRules([...sources, probe], game, seed);
}
// Core's gear is laddered (ITEMS.md, *The ladder*; scripts/probe/itemLadder.mjs tests it); the axis
// generator is tested on the old sword and chestpiece templates, brought by a probe pack.
const AXIS_PACK = { "itemTemplates/axisSword.json5": "// Swords from parts (see ITEMS.md, Generated item types): a metal times a form times how well it is\n// made (its model, weapons/sword.json5) times a rarity, so 3 x 3 x 3 x 3 = 81, less the crude rare and\n// plain ornate ones: 63 types. The metals' levels (1, 4, 8) leave a sword near every level a quest's reward can be at (QUESTS.md, *Item choices*). The rarer tiers draw extra stats from the pool below, which ones by the seed.\n{\n  kind: \"weapon\",\n  family: \"sword\",\n  icon: \"item-sword-{material}-{form}\",\n  slot: \"mainHand\",\n  name: \"{make}{material} {form}\",\n  axes: {\n    material: [\n      { id: \"bronze\", name: \"Bronze\", tint: \"#c89a5a\", level: 1, budget: 1 },\n      { id: \"hardened\", name: \"Hardened\", tint: \"#b98a4e\", level: 4, budget: 1.25 },\n      // Iron needs some skill with swords (PROGRESSION.md: a discipline's level is a stat items require).\n      { id: \"iron\", name: \"Iron\", tint: \"#d6dae0\", level: 8, budget: 1.5, requires: { and: [{ ge: [\"level\", { sub: [\"itemLevel\", 8] }] }, { ge: [\"swordSkill\", 10] }] } },\n    ],\n    form: [\n      { id: \"short\", name: \"Shortsword\", stats: { weaponMin: [2, 3], weaponMax: [4, 5], weaponSpeed: -0.4, agility: [1, 2] } },\n      { id: \"long\", name: \"Longsword\", stats: { weaponMin: [3, 4], weaponMax: [6, 8], strength: [1, 2] } },\n      { id: \"great\", name: \"Greatsword\", fills: [\"offHand\"], stats: { weaponMin: [6, 8], weaponMax: [11, 14], weaponSpeed: 1.2, strength: [2, 3] }, durability: 60 },\n    ],\n    // How well it is made (CHARACTERS.md, *Weapons and shields*): which of the family's models it is.\n    make: [\n      { id: \"crude\", name: \"Crude \", gear: [\"sword.crude\"], budget: 0.85 },\n      { id: \"standard\", name: \"\", gear: [\"sword.standard\"] },\n      { id: \"ornate\", name: \"Ornate \", gear: [\"sword.ornate\"], budget: 1.2, level: 5 },\n    ],\n  },\n  rarities: [\"common\", \"uncommon\", \"rare\"],\n  // No crude rarity, no plain ornament.\n  never: [{ make: \"crude\", rarity: \"rare\" }, { make: \"ornate\", rarity: \"common\" }],\n  unscaled: [\"weaponSpeed\"],\n  extra: { stamina: [1, 3], strength: [1, 2], agility: [1, 2], spirit: [1, 2], intellect: [1, 2] },\n  durability: 45,\n  value: \"balance\",   // from the curves (rules/balance.json5): the level, slot and rarity set it\n  requires: { ge: [\"level\", { sub: [\"itemLevel\", 8] }] },\n}\n", "itemTemplates/axisChest.json5": "// Body armour from parts: a material (which sets the gear and the piece) times how well it is made\n// times a rarity - 3 x 3 x 3 = 27 types, none of them a worn uncommon or rare.\n{\n  kind: \"armour\",\n  slot: \"chest\",\n  name: \"{make} {material}\",\n  axes: {\n    material: [\n      { id: \"leather\", armourType: \"leather\", icon: \"item-leather-jerkin\", name: \"Leather Jerkin\", gear: [\"jerkin\"], stats: { armor: [18, 24], agility: [1, 2] }, durability: 40 },\n      { id: \"mail\", armourType: \"mail\", icon: \"item-mail-hauberk\", name: \"Mail Hauberk\", gear: [\"mailShirt\"], stats: { armor: [40, 50], stamina: [1, 2] }, level: 5, budget: 1.2, durability: 55 },\n      { id: \"plate\", armourType: \"plate\", icon: \"item-plate-cuirass\", name: \"Plate Cuirass\", gear: [\"mailShirt\", \"breastplate\"], stats: { armor: [70, 85], stamina: [2, 3] }, level: 10, budget: 1.4, durability: 75 },\n    ],\n    make: [\n      { id: \"worn\", name: \"Worn\", budget: 0.8 },\n      { id: \"sturdy\", name: \"Sturdy\" },\n      { id: \"fine\", name: \"Fine\", budget: 1.15 },\n    ],\n  },\n  rarities: [\"common\", \"uncommon\", \"rare\"],\n  never: [{ make: \"worn\", rarity: \"uncommon\" }, { make: \"worn\", rarity: \"rare\" }],\n  extra: { stamina: [1, 2], strength: [1, 2], agility: [1, 2], spirit: [1, 2] },\n  value: \"balance\",   // from the curves (rules/balance.json5): the level, slot and rarity set it\n}\n" };
const axis = withProbePack(AXIS_PACK);
const axisOf = (id) => axis.types[axis.typeIndex.get(id)];
function refused(files, what, pattern) {
  try {
    withProbePack(files);
    check(`${what} refused`, false, "it loaded");
  } catch (error) {
    check(`${what} refused`, error instanceof ContentError && error.issues.some((i) => pattern.test(i.message)), error.message);
  }
}

// --- who may wear what (ITEMS.md) ---
await section("who may wear what", () => {
  const t = (id) => items.types[items.typeIndex.get(id)];
  const warrior = { armour: ["mail"], weapons: ["sword", "shield"] };
  const mage = { armour: ["cloth"], weapons: ["staff", "orb"] };
  check("mail allows mail, leather and cloth", ["mailChest.start", "leatherChest.start", "clothChest.start"].every((id) => wearRefusal(items, t(id), warrior) === ""));
  check("cloth does not allow leather or mail", wearRefusal(items, t("leatherChest.start"), mage) === "armour" && wearRefusal(items, t("mailChest.start"), mage) === "armour" && wearRefusal(items, t("clothChest.start"), mage) === "");
  check("weapons by family: a sword for the warrior, not the mage", wearRefusal(items, t("sword.start"), warrior) === "" && wearRefusal(items, t("sword.start"), mage) === "weapon" && wearRefusal(items, t("staff.start"), mage) === "");
  check("a shield and an orb are families too", wearRefusal(items, t("roundShield.start"), warrior) === "" && wearRefusal(items, t("roundShield.start"), mage) === "weapon" && wearRefusal(items, t("orb.start"), mage) === "" && wearRefusal(items, t("orb.start"), warrior) === "weapon");
  check("rings and amulets are anyone's", wearRefusal(items, t("ring.start"), mage) === "" && wearRefusal(items, t("amulet.start"), warrior) === "");
  check("a cloak is cloth: anyone's", wearRefusal(items, t("cloak.start"), mage) === "" && wearRefusal(items, t("cloak.start"), warrior) === "");
});

// --- the rules ---
await section("rules", () => {
  check("the core rarities in rank order", items.rarities.map((r) => r.id).join() === "poor,common,uncommon,rare,epic");
  check("13 equipment slots", items.slots.length === 13, String(items.slots.length));
  check("one main currency, with denominations", items.currencies[items.main].id === "coin" && items.currencies[items.main].denominations.length === 3);
  check("money shown in denominations", formatMoney(items.currencies[items.main], 12345) === "1g 23s 45c", formatMoney(items.currencies[items.main], 12345));
  check("a plain currency shown as a number", formatMoney(items.currencies[items.currencyIndex.get("marks")], 7) === "7");
  check("zero money shown", formatMoney(items.currencies[items.main], 0) === "0c");
  check("an axis template makes 63 types (3 metals x 3 forms x 3 makes x 3 rarities, never: crude rare, ornate common)", axis.generated.get("axisSword").length === 63, String(axis.generated.get("axisSword")?.length));
  check("another makes 21 types (never: worn uncommon or rare)", axis.generated.get("axisChest").length === 21, String(axis.generated.get("axisChest")?.length));
  check("core's sword is a ladder: six rungs and five greys", items.generated.get("sword").length === 11, String(items.generated.get("sword")?.length));
  const long = axisOf("axisSword.iron.long.standard.common");
  check("a generated type's name from its parts", long?.name === "Iron Longsword", long?.name);
  check("a generated type's item level from its parts", long?.itemLevel === 8);
  check("a part's field overrides (the greatsword fills the off hand)", axisOf("axisSword.bronze.great.standard.common").fills.join() === String(items.slotIndex.get("offHand")));
  check("the weapon speed is left unscaled", axisOf("axisSword.iron.great.standard.rare").stats.find((s) => s.stat === stat("weaponSpeed"))?.min === 1.2);
  const plain = axisOf("axisSword.bronze.long.standard.common").stats.find((s) => s.stat === stat("strength"));
  const iron = axisOf("axisSword.iron.long.standard.common").stats.find((s) => s.stat === stat("strength"));
  check("a material's budget scales stats", plain.max < iron.max, `${plain.max} vs ${iron.max}`);
  check("a rare type has two extra stats", axisOf("axisSword.bronze.great.standard.rare").stats.length === axisOf("axisSword.bronze.great.standard.common").stats.length + 2);
  // The same seed, the same catalogue; another seed, other extra stats somewhere.
  const again = withProbePack(AXIS_PACK);
  const sig = (r) => r.types.map((t) => `${t.id}:${t.stats.map((s) => `${s.stat}/${s.min}/${s.max}`).join(",")}`).join("|");
  check("the same seed gives the same catalogue", sig(again) === sig(axis) && again.hash === axis.hash);
  const other = withProbePack(AXIS_PACK, 99);
  check("another seed gives the same ids", other.types.map((t) => t.id).join() === axis.types.map((t) => t.id).join());
  check("another seed draws other extra stats", sig(other) !== sig(axis));
  check("bread's skill is listed for the skill rules", items.abilityRefs.some((r) => r.id === "eatBread" && r.path === "use.skill"));
  check("the player template's belongings", items.entities.get("player")?.bag === 20 && items.entities.get("player")?.bank === 40);
  check("the dummy's loot", items.entities.get("trainingDummy")?.loot === "trainingDummy");
  check("the chest is a container", items.entities.get("chest")?.container === true);

  refused({ "items/badStack.json5": "{ name: 'X', stack: 5, stats: { stamina: [1, 2] } }" }, "a stacking type with a range", /stacking type has no stat ranges/);
  refused({ "items/badSlot.json5": "{ name: 'X', slot: 'tail' }" }, "an unknown slot", /no equipment slot "tail"/);
  refused({ "items/badGear.json5": "{ name: 'X', slot: 'head', gear: ['crown'] }" }, "an unknown gear piece", /no gear piece "crown"/);
  // Who may wear what (ITEMS.md): every worn item but a trinket has a type.
  refused({ "items/untyped.json5": "{ name: 'X', kind: 'armour', slot: 'head' }" }, "a worn item with no type", /has a type/);
  refused({ "items/badType.json5": "{ name: 'X', kind: 'armour', slot: 'head', armourType: 'silk' }" }, "an unknown armour type", /no armour type "silk"/);
  check("every worn item but a trinket has a type", items.types.every((t) => t.slots.length === 0 || t.kind === "trinket" || t.armourType || t.family), items.types.filter((t) => t.slots.length > 0 && t.kind !== "trinket" && !t.armourType && !t.family).map((t) => t.id).join());
  check("a ladder piece takes its line's type", items.types.filter((t) => ["cloth", "leather", "mail"].includes(t.parts.line)).every((t) => t.armourType === t.parts.line) && items.types.filter((t) => t.parts.line === "sword").every((t) => t.family === "sword") && items.types.filter((t) => t.parts.line === "roundShield").every((t) => t.family === "shield"));
  check("no pre-ladder starter pieces are left", !items.typeIndex.has("plateHelm") && !items.typeIndex.has("leatherBoots") && !items.typeIndex.has("oakMace"));
  refused({ "lootTables/a.json5": "{ pick: [{ table: 'b' }] }", "lootTables/b.json5": "{ pick: [{ table: 'a' }] }" }, "a cycle of loot tables", /in a circle/);
  refused({ "lootTables/c.json5": "{ pick: [{ item: 'nothingLikeIt' }] }" }, "a loot entry naming no item", /no item type "nothingLikeIt"/);
  refused({ "currencies/gems.json5": "{ main: true }" }, "two main currencies", /exactly one currency/);
  refused({ "itemTemplates/huge.json5": `{ name: '{a}{b}', axes: { a: [${Array.from({ length: 50 }, (_, i) => `{ id: 'a${i}' }`).join()}], b: [${Array.from({ length: 50 }, (_, i) => `{ id: 'b${i}' }`).join()}] } }` }, "a template making too many types", /more than rules\/items.json5's maxGenerated/);
});

// --- rolls ---
await section("rolls", () => {
  const sword = typeOf("sword.loot9");
  let lowSeen = false;
  let highSeen = false;
  let inRange = true;
  for (let roll = 0; roll < 2000; roll++) {
    const values = itemStats(sword, roll * 2654435761);
    sword.stats.forEach((s, i) => {
      const v = values[i];
      if (v < s.min || v > s.max || (s.whole && !Number.isInteger(v))) inRange = false;
      if (s.min !== s.max && v === s.min) lowSeen = true;
      if (s.min !== s.max && v === s.max) highSeen = true;
    });
  }
  check("every rolled stat in its range, whole where whole", inRange);
  check("both ends of a range are reached", lowSeen && highSeen);
  check("the same roll gives the same values", itemStats(sword, 77).join() === itemStats(sword, 77).join());
  check("different rolls differ somewhere", new Set(Array.from({ length: 20 }, (_, r) => itemStats(sword, r).join())).size > 1);
  const q = rollQuality(sword, 5);
  check("quality between 0 and 1", q !== null && q >= 0 && q <= 1, String(q));
  check("nothing rolled, no quality", rollQuality(typeOf("bread"), 5) === null);
});

// --- loot ---
await section("loot", () => {
  const context = new Float64Array(game.stats.length * 2);
  const level = stat("level");
  // The chest table: the always entries every time, picks by weight.
  const random = mulberry32(42);
  const counts = new Map();
  let marks = 0;
  let money = 0;
  const N = 10000;
  for (let n = 0; n < N; n++) {
    for (const drop of rollLoot(items, "chest", context, random)) {
      if ("currency" in drop) {
        if (drop.currency === items.main) money++;
        else marks++;
      } else counts.set(items.types[drop.type].id, (counts.get(items.types[drop.type].id) ?? 0) + 1);
    }
  }
  check("money every time", money === N, String(money));
  check("marks every time", marks === N, String(marks));
  // A class's book drops only for that class (an entry's `origin`).
  const tomeFor = (origins) => rollLoot(items, "chest", context, mulberry32(7), new Set(origins)).some((d) => "type" in d && items.types[d.type].id === "tomeOfFrostNova");
  check("the mage's book drops for a mage", tomeFor(["mage"]));
  check("...and not for a priest or for nobody", !tomeFor(["priest"]) && !tomeFor([]));
  // 2-3 rolls, mean 2.5; wolf pelts weigh 20 of 103 (lootTables/chest.json5).
  const pelts = counts.get("wolfPelt") ?? 0;
  const expected = N * 2.5 * (20 / 103);
  check("weights hold over 10,000 rolls", Math.abs(pelts - expected) / expected < 0.05, `${pelts} vs ${expected.toFixed(0)}`);
  // Nesting and conditions: the dummy's table gives starter gear through a nested table, and the key
  // only to a looter under level 5.
  const dummyDrops = (looterLevel, seed) => {
    context[game.stats.length + level] = looterLevel;
    const r = mulberry32(seed);
    const all = [];
    for (let n = 0; n < 500; n++) all.push(...rollLoot(items, "trainingDummy", context, r));
    return all;
  };
  const low = dummyDrops(1, 7);
  const high = dummyDrops(10, 7);
  const isKey = (d) => "type" in d && items.types[d.type].id === "rustyKey";
  check("a condition holds for a low looter", low.filter(isKey).length === 500);
  check("a condition fails for a high one", high.filter(isKey).length === 0);
  // The nested starter table gives starting pieces; the gear entry grey trash near the source's level (1).
  check("a nested table gives its items", low.some((d) => "type" in d && items.types[d.type].parts.role === "start"));
  const greys = low.filter((d) => "type" in d && items.types[d.type].parts.role === "trash");
  check("a gear entry gives its role near the source's level", greys.length > 0 && greys.every((d) => items.types[d.type].itemLevel <= 3), [...new Set(greys.map((d) => items.types[d.type].itemLevel))].join());
  check("the same seed, the same drop", JSON.stringify(dummyDrops(1, 9)) === JSON.stringify(dummyDrops(1, 9)));
});

// --- belongings and equipment, on the item system alone ---
await section("belongings", () => {
  const entities = new Map();
  let time = 0;
  let nextId = 1;
  const make = (template, x = 0, z = 0) => {
    const entity = createEntity(game, game.templates.get(template), nextId++, { dimension: "d", x, y: 0, z, facing: 0, key: `d/${nextId}` });
    entities.set(entity.id, entity);
    system.adopt(entity);
    return entity;
  };
  const hookCalls = [];
  const hooks = {
    use: (user, item, skill, spend) => (hookCalls.push(`use ${skill}`), spend?.(), true),
    equip: (wearer, item, skill, source) => hookCalls.push(`equip ${skill} ${source}`),
    unequip: (wearer, source) => hookCalls.push(`unequip ${source}`),
  };
  const world = {
    seed: 1234,
    time: () => time,
    entity: (id) => entities.get(id),
    entitiesIn: () => entities.values(),
    spawn: (dimension, template, x, z) => make(template, x, z),
    despawn: (entity) => entities.delete(entity.id),
  };
  const system = createItemSystem(game, items, world, hooks);
  const dims = [{ id: "d", entities }];
  const slot = (id) => items.slotIndex.get(id);
  const bagItem = (p, i) => (p.belongings.bag[i] == null ? null : system.store.get(p.belongings.bag[i]));
  const worn = (p, s) => (p.belongings.equipment[slot(s)] == null ? null : system.store.get(p.belongings.equipment[slot(s)]));
  const typeIdOf = (item) => item && items.types[item.type].id;
  const statOf = (p, id) => statValue(p.stats, stat(id));
  const bagIndex = (p, typeId) => p.belongings.bag.findIndex((id) => id != null && items.types[system.store.get(id).type].id === typeId);
  const B = (s) => ({ container: BAG, slot: s });
  const E = (s) => ({ container: EQUIPMENT, slot: slot(s) });

  const p = make("player");
  check("a player has a bag of 20 and a bank of 40", p.belongings.bag.length === 20 && p.belongings.bank.length === 40);
  check("start clothes are worn", typeIdOf(worn(p, "chest")) === "tunic" && typeIdOf(worn(p, "legs")) === "linenTrousers" && typeIdOf(worn(p, "feet")) === "sandals");
  check("start bread is in the bag", bagIndex(p, "bread") >= 0 && bagItem(p, bagIndex(p, "bread")).count === 5);
  // Tidy the bag: the bread first.
  system.move(p, B(bagIndex(p, "bread")), B(0), 0);
  // A weapon comes from the class (its origin's `items.start`), not from every character: a classless one is bare-handed.
  check("a character without a class starts bare-handed", worn(p, "mainHand") === null);
  check("the body shows what is worn", p.gear.join() === "tunic,linenTrousers,sandals", p.gear.join());
  check("the dummy has loot, not belongings", !!make("trainingDummy").loot);

  // Stacks: merge, split, swap.
  system.give(p, items.typeIndex.get("bread"), 18); // 5 + 18: a full stack of 20 and one of 3
  const breads = p.belongings.bag.filter((id) => id != null && typeIdOf(system.store.get(id)) === "bread").map((id) => system.store.get(id).count).sort((a, b) => b - a);
  check("giving fills stacks first", breads.join() === "20,3", breads.join());
  check("splitting a stack", system.move(p, B(0), B(10), 4) === "" && bagItem(p, 0).count === 16 && bagItem(p, 10).count === 4);
  const small = p.belongings.bag.findIndex((id, i) => i !== 0 && i !== 10 && id != null && typeIdOf(system.store.get(id)) === "bread");
  check("merging onto a stack", system.move(p, B(10), B(small), 0) === "" && bagItem(p, small).count === 7 && bagItem(p, 10) === null);
  system.give(p, items.typeIndex.get("wolfPelt"), 1);
  const pelt = bagIndex(p, "wolfPelt");
  check("swapping two items", system.move(p, B(pelt), B(0), 0) === "" && typeIdOf(bagItem(p, 0)) === "wolfPelt" && typeIdOf(bagItem(p, pelt)) === "bread");
  check("the bank is out of reach away from a strongbox", system.move(p, B(0), { container: BANK, slot: 0 }, 0) === "bank");

  // Equipment: modifiers on, off, the look.
  const strengthBefore = statOf(p, "strength");
  const minBefore = statOf(p, "weaponMin");
  system.give(p, items.typeIndex.get("sword.start"), 1);
  const swordAt = bagIndex(p, "sword.start");
  const sword = bagItem(p, swordAt);
  const values = itemStats(items.types[sword.type], sword.roll);
  const swordStrength = values[items.types[sword.type].stats.findIndex((s) => s.stat === stat("strength"))] ?? 0;
  check("equipping", system.equip(p, B(swordAt)) === "" && typeIdOf(worn(p, "mainHand")) === "sword.start");
  check("the sword's strength is on the wearer", statOf(p, "strength") === strengthBefore + swordStrength, `${statOf(p, "strength")} vs ${strengthBefore}+${swordStrength}`);
  check("its weapon damage too", statOf(p, "weaponMin") > minBefore);
  check("under the slot's source", p.stats.modifiers.some((m) => m.source === "item:mainHand" && m.stat === stat("weaponMin")));
  check("the body shows the sword", p.gear.includes("sword.start"));
  check("unequipping", system.unequip(p, slot("mainHand")) === "" && statOf(p, "strength") === strengthBefore && statOf(p, "weaponMin") === minBefore && !p.gear.includes("sword.start"));
  check("no item:mainHand modifiers left", !p.stats.modifiers.some((m) => m.source === "item:mainHand"));
  check("a stack cannot be worn", system.equip(p, B(bagIndex(p, "bread"))) === "slot");

  // A two-handed sword fills the off hand; something in the off hand takes it off.
  system.give(p, items.typeIndex.get("bow.start"), 1);
  check("a two-handed bow goes on", system.equip(p, B(bagIndex(p, "bow.start"))) === "");
  check("bread cannot go in the off hand", system.move(p, B(bagIndex(p, "bread")), E("offHand"), 0) === "slot");
  // Equip the long sword back into the main hand: the greatsword swaps into its bag slot.
  check("a one-hander swaps the two-hander out", system.equip(p, B(bagIndex(p, "sword.start"))) === "" && typeIdOf(worn(p, "mainHand")) === "sword.start" && bagIndex(p, "bow.start") >= 0);

  // Who may wear what: a character with rights (its progress's wear) is refused what it may not equip.
  {
    const had = p.progress;
    p.progress = { wear: { armour: new Set(["cloth"]), weapons: new Set(["staff"]) } };
    system.give(p, items.typeIndex.get("mailChest.start"), 1);
    check("a cloth-wearer is refused mail", system.equip(p, B(bagIndex(p, "mailChest.start"))) === "untrained" && typeIdOf(worn(p, "chest")) !== "mailChest.start");
    system.give(p, items.typeIndex.get("axe.start"), 1);
    check("...and an axe it does not know", system.equip(p, B(bagIndex(p, "axe.start"))) === "untrained");
    p.progress.wear.armour.add("mail");
    check("let it wear mail, and it may", system.equip(p, B(bagIndex(p, "mailChest.start"))) === "" && typeIdOf(worn(p, "chest")) === "mailChest.start");
    p.progress = had;
  }
  // Requires: an iron greatsword wants level 0 (itemLevel 8 - 8), a level-1 player passes; push it.
  system.give(p, items.typeIndex.get("mailHead.loot3"), 1);
  check("a helm with a level requirement goes on at level 1", system.equip(p, B(bagIndex(p, "mailHead.loot3"))) === "");
  const knight = { ...items.types[items.typeIndex.get("mailHead.loot3")] };
  check("requires reads the wearer's level", knight.requires.run(Object.assign(new Float64Array(items.statCount + 1), { [stat("level")]: 0, [items.statCount]: knight.itemLevel })) === 0);

  // What an item asks, line by line: an iron sword wants sword skill 10 as well as its level - a
  // level-10 character with no sword skill lacks exactly that.
  const iron = items.types[items.typeIndex.get("sword.loot9")];
  const names = Object.fromEntries(game.stats.map((st) => [st.id, st.name]));
  const have = { level: 10, swordSkill: 0 };
  const lines = requirementLines(iron.requires.source, { itemLevel: iron.itemLevel }, (id) => have[id], names);
  check("an iron sword's requirements: the sword skill is the one missing", lines.length >= 1 && lines.filter((l) => !l.met).length === 1 && lines.find((l) => !l.met).text.includes("10"), JSON.stringify(lines));
  {
    const laddered = items.types.find((t) => t.parts.line && t.requires && t.itemLevel >= 4);
    if (laddered) {
      const text = requirementLines(laddered.requires.source, { itemLevel: laddered.itemLevel }, () => 0, names).map((l) => l.text).join("; ");
      check("a level requirement reads \"Level N\", not a comparison", /^Level \d+$/.test(text), text);
    }
  }
  have.swordSkill = 10;
  check("...and none missing with it", requirementLines(iron.requires.source, { itemLevel: iron.itemLevel }, (id) => have[id], names).every((l) => l.met));

  // Durability: broken gives nothing, repair brings it back.
  const helm = worn(p, "head");
  const stamina = statOf(p, "armor"); // (the helm's armour, what breaking takes away)
  system.wear(p, "armour");
  system.wear(p, "armour");
  system.wear(p, "armour");
  system.wear(p, "armour");
  system.wear(p, "armour");
  system.wear(p, "armour");
  check("armour wears down to 0", helm.durability === 0, String(helm.durability));
  check("a broken helm gives no stats", statOf(p, "armor") < stamina && !p.stats.modifiers.some((m) => m.source === "item:head"));
  check("a broken helm still shows", p.gear.includes(items.types[helm.type].id), p.gear.join());
  check("repair costs money", system.repair(p) === "money");
  p.belongings.wallet[items.main] = 100000;
  check("repairing", system.repair(p) === "" && helm.durability === items.types[helm.type].durability && statOf(p, "armor") === stamina);
  check("repair took money", p.belongings.wallet[items.main] < 100000);
  check("nothing to repair", system.repair(p) === "nothing");
  const tunic = worn(p, "chest");
  const had = tunic.durability;
  system.wear(p, "death");
  check("death wears every worn item", tunic.durability === had - Math.ceil(items.types[tunic.type].durability * items.config.wear.onDeath));

  // Use: the hook is called, the item used up.
  hookCalls.length = 0;
  const breadAt = bagIndex(p, "bread");
  const before = bagItem(p, breadAt).count;
  check("using bread", system.use(p, B(breadAt)) === "" && hookCalls[0] === "use eatBread" && bagItem(p, breadAt).count === before - 1);
  check("a sword is not used", system.use(p, B(bagIndex(p, "bow.start"))) === "cannot");

  // Quest items: one to a quest line (its roll), never dropped.
  system.give(p, items.typeIndex.get("rustyKey"), 1, 777);
  check("a second quest item of the same quest line is refused", system.give(p, items.typeIndex.get("rustyKey"), 1, 777) === 1);
  check("...one of another quest line is held beside it", system.give(p, items.typeIndex.get("rustyKey"), 1, 778) === 0);
  check("a quest item cannot be dropped", system.drop(p, B(bagIndex(p, "rustyKey")), 0) === "quest");

  // A full bag.
  while (p.belongings.bag.includes(null)) system.give(p, items.typeIndex.get("tunic"), 1);
  check("a full bag refuses more", system.give(p, items.typeIndex.get("tunic"), 1) === 1);
  check("unequipping into a full bag is refused", system.unequip(p, slot("legs")) === "bagFull");
  check("the store has every item", system.store.size > 20);

  // Loot: the dummy at 0 health; another player takes what the first leaves; dropping and picking up.
  const q = make("player");
  q.belongings.bag.fill(null);
  const dummy = [...entities.values()].find((e) => e.template.id === "trainingDummy");
  dummy.resources.current[game.health] = 0;
  system.step(dims);
  check("the dummy at 0 health is lootable", system.lootable(dummy) && dummy.loot.money[items.main] >= 20);
  check("the second player opens it", system.openLoot(q, dummy.id) === "");
  check("loot is taken first come", system.takeLoot(q, TAKE_ALL) === "" && !system.lootable(dummy));
  check("money taken is the taker's", q.belongings.wallet[items.main] >= 20);
  system.step(dims);
  check("it is not rolled again at 0 health", !system.lootable(dummy));
  dummy.resources.current[game.health] = 10;
  system.step(dims);
  dummy.resources.current[game.health] = 0;
  system.step(dims);
  check("after coming back above 0 it is rolled again", system.lootable(dummy) && dummy.loot.rolls === 2);
  const far = make("player", 50, 0);
  check("loot out of reach is refused", system.openLoot(far, dummy.id) === "range");

  {
    // The same stacking loot twice is one pile (playtest notes 2): over many chests, no two part-stacks of a type.
    let split = 0;
    for (let n = 0; n < 60; n++) {
      const other = make("chest", 1, 1);
      system.openLoot(q, other.id);
      const piles = other.loot.items.map((id) => system.store.get(id)).filter((it) => it && items.types[it.type].stack > 1);
      for (const it of piles) if (piles.some((o) => o !== it && o.type === it.type && o.count < items.types[o.type].stack && it.count < items.types[it.type].stack)) split++;
    }
    check("the same stacking loot is one slot", split === 0, `${split} split piles`);
  }
  const chest = make("chest", 1, 1);
  check("a chest is lootable before it is opened", system.lootable(chest) && chest.loot.items.length === 0);
  check("opening a chest rolls it", system.openLoot(q, chest.id) === "" && chest.loot.items.length >= 2);
  system.takeLoot(q, TAKE_ALL);
  check("an emptied chest waits", !system.lootable(chest) && system.openLoot(q, chest.id) === "empty");
  check("marks from the chest", q.belongings.wallet[items.currencyIndex.get("marks")] >= 1);
  time += 601;
  check("it comes back", system.lootable(chest));

  const droppable = (id) => id != null && !items.types[system.store.get(id).type].quest;
  const pick = q.belongings.bag.findIndex(droppable);
  const dropped = system.store.get(q.belongings.bag[pick]);
  check("dropping an item", system.drop(q, B(pick), 0) === "" && q.belongings.bag[pick] === null);
  const ground = [...entities.values()].find((e) => e.template.id === GROUND_ITEM_TEMPLATE);
  check("it lies on the ground, named after it", ground && ground.loot.items[0] === dropped.id && ground.name === items.types[dropped.type].name);
  check("someone else picks it up", system.pickUp(make("player", 0.5, 0.5), ground.id) === "" && !entities.has(ground.id));
  system.drop(q, B(q.belongings.bag.findIndex(droppable)), 0);
  const second = [...entities.values()].find((e) => e.template.id === GROUND_ITEM_TEMPLATE);
  time += items.config.groundLifetime + 1;
  system.step(dims);
  check("an item left on the ground goes", !entities.has(second.id));
});

// --- over the boundary: a real server on the tiny config's mainland, two clients ---
await section("boundary", async () => {
  const { content, packs } = loadContentFromDisk(CONFIG);
  const server = createServer({
    seed: WORLD_SEED,
    config: CONFIG,
    packs,
    dimensions: content.dimensions,
    rules: game,
    items: loadItemRulesFromDisk(CONFIG, game, WORLD_SEED),
    loadDimension: (definition, seed) => ({ world: createWorldData(seed, definition.start ? content : loadContentFromDisk(CONFIG, definition.id).content) }),
  });
  const rulesHere = server.debug.items.ctx.items;
  const client = (name) => {
    const channel = createLocalChannel();
    server.connect(channel.server);
    channel.client.send({ type: "hello", protocol: PROTOCOL_VERSION, name, dimension: "" });
    return { end: channel.client, id: 0, inbox: [] };
  };
  const a = client("a");
  const b = client("b");
  const pump = async (steps = 1) => {
    for (let i = 0; i < steps; i++) {
      await new Promise((resolve) => setImmediate(resolve));
      server.step(1 / 30);
      for (const c of [a, b]) {
        for (const m of c.end.receive()) {
          if (m.type === "welcome") c.id = m.playerId;
          if (m.type === "transfer") c.end.send({ type: "arrived" });
          c.inbox.push(m);
        }
      }
    }
  };
  const take = (c) => c.inbox.splice(0);
  const send = async (c, message, steps = 1) => {
    c.end.send(message);
    await pump(steps);
  };
  await pump(10);
  let inA = take(a);
  let inB = take(b);
  const welcome = inA.find((m) => m.type === "welcome");
  check("welcome carries the item rules' hash and the seed", welcome?.items === rulesHere.hash && welcome?.seed === WORLD_SEED >>> 0);
  check("a is told its bag, bank and equipment whole", [0, 1, 2].every((c) => inA.some((m) => m.type === "container" && m.container === c)));
  const equipment = inA.find((m) => m.type === "container" && m.container === EQUIPMENT);
  check("its equipment has the start clothes", equipment?.items[rulesHere.slotIndex.get("chest")]?.type === "tunic");
  check("a is told its wallet", inA.some((m) => m.type === "wallet"));
  check("b sees what a wears", inB.some((m) => m.type === "entityGear" && m.id === a.id && m.gear.includes("tunic")));
  check("b is not told a's bag", !inB.some((m) => m.type === "container" && m.items.length === 20 && false) && inB.filter((m) => m.type === "container").length === 3);
  const snapshotLast = (msgs) => msgs.length > 0 && msgs[msgs.length - 1].type === "snapshot";
  check("item messages come before the snapshot", snapshotLast(inA) && inA.findIndex((m) => m.type === "container") < inA.length - 1);
  const dummy = inA.find((m) => m.type === "entitySpawn" && m.template === "trainingDummy");
  const chest = inA.find((m) => m.type === "entitySpawn" && m.template === "chest");
  const inSpawns = inA.filter((m) => m.type === "entitySpawn");
  // The bank is the innkeeper's (NPCS.md, *The inn*), not a strongbox's.
  check("the chest and the innkeeper are placed", !!chest && inA.some((m) => m.type === "entitySpawn" && m.template === "innkeeper"));
  check("an unopened chest is lootable", inA.some((m) => m.type === "entityLootable" && m.id === chest?.id && m.lootable));

  // The dummy at 0 health: lootable to both.
  await send(a, { type: "debugResource", entity: dummy.id, resource: game.health, delta: -1e9 }, 2);
  inA = take(a);
  inB = take(b);
  check("the dummy at 0 health is lootable to both", [inA, inB].every((msgs) => msgs.some((m) => m.type === "entityLootable" && m.id === dummy.id && m.lootable)));
  await send(a, { type: "lootOpen", entity: dummy.id });
  check("out of reach it is refused", take(a).some((m) => m.type === "itemRefused" && m.reason === "range"));
  // Beside the dummy, wherever the start put it (NPCS.md, *The starting site*).
  a.end.send({ type: "teleport", x: dummy.x - 1, z: dummy.z - 1 });
  b.end.send({ type: "teleport", x: dummy.x - 0.5, z: dummy.z - 1 });
  await pump(2);
  take(a);
  take(b);
  await send(a, { type: "lootOpen", entity: dummy.id });
  await send(b, { type: "lootOpen", entity: dummy.id });
  const lootA = take(a).find((m) => m.type === "loot");
  const lootB = take(b).find((m) => m.type === "loot");
  check("both see the loot", lootA?.entity === dummy.id && lootB?.entity === dummy.id && lootA.items.length > 0, JSON.stringify(lootA));
  const first = lootA.items.findIndex((i) => i);
  await send(a, { type: "lootTake", slot: first });
  inA = take(a);
  inB = take(b);
  check("a takes an item: it is in a's bag", inA.some((m) => m.type === "itemSlot" && m.container === BAG && m.item?.id === lootA.items[first].id));
  check("b's window loses it", inB.some((m) => m.type === "loot" && m.items[first] === null));
  await send(b, { type: "lootTake", slot: 0xffff });
  inA = take(a);
  inB = take(b);
  check("b takes the rest and the money", inB.some((m) => m.type === "wallet" && m.amounts[rulesHere.main] > 0));
  check("emptied, it is no longer lootable", inA.some((m) => m.type === "entityLootable" && m.id === dummy.id && !m.lootable));

  // Dropping and picking up.
  const bag = server.debug.entity(a.id).belongings.bag;
  const at = bag.findIndex((id) => id != null && !rulesHere.types[server.debug.items.store.get(id).type].quest);
  const droppedId = bag[at];
  await send(a, { type: "itemDrop", from: { container: BAG, slot: at }, count: 0 }, 2);
  inA = take(a);
  inB = take(b);
  const ground = inB.find((m) => m.type === "entitySpawn" && m.template === "groundItem");
  check("a drop is a ground item b sees", !!ground && inA.some((m) => m.type === "itemSlot" && m.slot === at && m.item === null));
  await send(b, { type: "itemPickUp", entity: ground.id }, 2);
  inA = take(a);
  inB = take(b);
  // Onto a stack of its own, or as itself into a free slot.
  check("b picks it up", !inB.some((m) => m.type === "itemRefused") && inB.some((m) => m.type === "itemSlot" && m.container === BAG && m.item && (m.item.id === droppedId || m.item.type === rulesHere.types[server.debug.items.store.get(m.item.id).type].id)));
  check("and it is gone for a", inA.some((m) => m.type === "entityDespawn" && m.id === ground.id));

  // Equipping changes the look for the other client.
  await send(a, { type: "debugItem", item: "sword.start", count: 1 });
  const swordAt = server.debug.entity(a.id).belongings.bag.findIndex((id) => id != null && rulesHere.types[server.debug.items.store.get(id).type].id === "sword.start");
  take(a);
  take(b);
  await send(a, { type: "itemEquip", from: { container: BAG, slot: swordAt } });
  inA = take(a);
  inB = take(b);
  check("b sees a's new sword", inB.some((m) => m.type === "entityGear" && m.id === a.id && m.gear.includes("sword.start")));
  check("a gets the sword's modifiers", inA.some((m) => m.type === "entityModifiers" && m.modifiers.some((x) => x.source === "item:mainHand")));
  await send(a, { type: "itemMove", from: { container: BAG, slot: 19 }, to: { container: EQUIPMENT, slot: 0 }, count: 0 });
  check("a bad move is refused with a reason", take(a).some((m) => m.type === "itemRefused" && m.reason === "empty"));

  // The chest, and the bank at the innkeeper.
  a.end.send({ type: "teleport", x: chest.x + 0.5, z: chest.z - 0.5 });
  await pump(2);
  take(a);
  await send(a, { type: "lootOpen", entity: chest.id });
  const chestLoot = take(a).find((m) => m.type === "loot");
  check("opening the chest rolls it", chestLoot?.entity === chest.id && chestLoot.items.length >= 2);
  await send(a, { type: "itemMove", from: { container: BAG, slot: swordAt }, to: { container: BANK, slot: 0 }, count: 0 });
  check("the bank is out of reach here", take(a).some((m) => m.type === "itemRefused" && m.reason === "bank"));
  const banker = inSpawns.find((m) => m.template === "innkeeper");
  a.end.send({ type: "teleport", x: banker.x + 0.8, z: banker.z });
  await pump(2);
  inA = take(a);
  check("the innkeeper puts the bank in reach", inA.some((m) => m.type === "bankReach" && m.open));
  check("walking away closed the chest", inA.some((m) => m.type === "loot" && m.entity === 0));
  const some = server.debug.entity(a.id).belongings.bag.findIndex((id) => id != null);
  await send(a, { type: "itemMove", from: { container: BAG, slot: some }, to: { container: BANK, slot: 0 }, count: 0 });
  check("into the bank", take(a).some((m) => m.type === "itemSlot" && m.container === BANK && m.slot === 0 && m.item));

  // The Scroll of Escape (ITEMS.md): used up only when its ten seconds are done.
  const me = server.debug.entity(a.id);
  const scroll = rulesHere.typeIndex.get("escapeScroll");
  const mine = () => me.belongings.bag;
  const slotOf = () => mine().findIndex((id) => id != null && server.debug.items.ctx.store.get(id).type === scroll);
  check("a character starts with a Scroll of Escape", slotOf() >= 0);
  const world = server.debug.dimensions.get(me.dimension).world;
  const towns = world.settlements.filter((t) => t.tier !== "hamlet");
  const sites = towns.length > 0 ? towns : world.settlements;
  // Well away from every square.
  a.end.send({ type: "teleport", x: banker.x + 300, z: banker.z });
  await pump(30);
  // Each a global cooldown after the last.
  const read = async () => {
    await pump(60);
    await send(a, { type: "itemUse", from: { container: BAG, slot: slotOf() } }, 2);
  };
  await read();
  check("reading it starts a cast and keeps the scroll", !!me.combat.casting && slotOf() >= 0);
  unitMoved(server.debug.skills.sys, me);
  check("moving breaks it", !me.combat.casting && slotOf() >= 0);
  await read();
  check("reading again", !!me.combat.casting);
  hurt(server.debug.skills.sys, me, 1);
  check("damage breaks it", !me.combat.casting && slotOf() >= 0);
  await read();
  const before = { x: me.x, z: me.z };
  const nearest = [...sites].sort((p, q) => Math.hypot(p.x - before.x, p.z - before.z) - Math.hypot(q.x - before.x, q.z - before.z))[0];
  await pump(270);
  check("nine seconds in, still reading", !!me.combat.casting && Math.hypot(me.x - before.x, me.z - before.z) < 1);
  await pump(45);
  const off = nearest ? Math.hypot(me.x - nearest.x, me.z - nearest.z) : Infinity;
  check("then on the nearest village or town's square", off < 25, `${off.toFixed(1)} m from it`);
  check("and the scroll is gone", slotOf() < 0);
});

console.log(`${checks - failures}/${checks} checks passed`);
if (failures > 0) process.exitCode = 1;
