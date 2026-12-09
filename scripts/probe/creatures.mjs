// The creatures test (see CREATURES.md): creature rules and kinds, zones and spawn points, the
// spawner's lifecycle and the delta, and the brain - on a real `tiny` server where it matters.
//   npm run probe -- scripts/probe/creatures.mjs
import { ContentError } from "../../src/world/content/contentReader.ts";
import { loadCreatureRulesFromDisk, loadRulesFromDisk, packSourcesFromDisk, readConfigFromDisk } from "../diskContent.mjs";
import { resolveCreatureRules } from "../../src/sim/rules/creatureRules.ts";
import { resolveGameRules } from "../../src/sim/rules/gameRules.ts";
import { loadContentFromDisk, loadItemRulesFromDisk } from "../diskContent.mjs";
import { createWorldData, WORLD_SEED } from "../../src/world/worldData.ts";
import { createZones } from "../../src/sim/creatures/zones.ts";
import { createSpawnPointField } from "../../src/sim/creatures/spawnPoints.ts";
import { createServer } from "../../src/sim/server.ts";
import { createLocalChannel } from "../../src/sim/channel.ts";
import { PROTOCOL_VERSION } from "../../src/sim/protocol.ts";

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
// The core pack puts creatures down alone for now; the probe turns groups back on to test them.
const WITH_GROUPS = { single: 0.6, pair: 0.28, group: 0.12 };

const SEED = 1234;
const sources = packSourcesFromDisk(readConfigFromDisk(CONFIG)).sources;
const game = loadRulesFromDisk(CONFIG);
const creatures = loadCreatureRulesFromDisk(CONFIG, game, SEED);

/** Fresh game and creature rules from the packs plus one probe pack of extra files. */
function withProbePack(files, seed = SEED) {
  const probe = { id: "probe", files: [{ path: "pack.json5", text: "{ name: 'Probe', priority: 100 }" }, ...Object.entries(files).map(([path, text]) => ({ path, text }))] };
  const all = [...sources, probe];
  const rules = resolveGameRules(all);
  return { rules, creatures: resolveCreatureRules(all, rules, seed) };
}
function refused(files, what, pattern) {
  try {
    withProbePack(files);
    check(`${what} refused`, false, "it loaded");
  } catch (error) {
    check(`${what} refused`, error instanceof ContentError && error.issues.some((i) => pattern.test(i.message)), error.message);
  }
}

// --- the rules ---
await section("rules", () => {
  const ids = creatures.kindList.map((k) => k.id);
  check("kinds join the templates", ids.every((id) => game.templates.get(id) === creatures.kinds.get(id).template));
  const timber = creatures.kinds.get("wolf.timber");
  check("the loot table reaches the template", timber.template.items?.loot === "wolf");
  // Traits come from the seed: the same seed the same, other seeds differ somewhere.
  const again = withProbePack({}).creatures;
  check("the same seed, the same traits", creatures.kindList.every((k) => again.kinds.get(k.id).traits.join() === k.traits.join()));
  check("the same seed, the same hash", again.hash === creatures.hash);
  let differs = false;
  for (let seed = 1; seed < 20 && !differs; seed++) {
    const other = withProbePack({}, seed).creatures;
    differs = creatures.kindList.some((k) => other.kinds.get(k.id).traits.join() !== k.traits.join());
  }
  check("other seeds, other traits", differs);

  refused({ "creatures/zz.json5": "{ entity: 'nope' }" }, "an unknown entity template", /no entity template "nope"/);
  refused({ "creatures/zz.json5": "{ entity: 'beast', spells: [{ skill: 'nope' }] }" }, "an unknown skill", /no skill "nope"/);
  refused({ "creatures/zz.json5": "{ entity: 'beast', habitat: { atlantis: 1 } }" }, "an unknown biome", /no biome "atlantis"/);
  refused({ "creatures/zz.json5": "{ entity: 'beast', traits: { pick: 1, pool: ['nope'] } }" }, "an unknown trait", /no trait "nope"/);
  refused({ "creatures/zz.json5": "{ entity: 'beast', tactics: [{ skill: 'fireball' }] }" }, "a tactic the kind does not know", /not one of the kind's spells/);
  refused({ "creatures/zz.json5": "{ entity: 'beast', perLevel: { grit: 1 } }" }, "an unknown stat per level", /no stat "grit"/);
  refused({ "camps/zz.json5": "{ members: [{ kind: 'dragon' }] }" }, "a camp member of no kind", /no creature kind or species "dragon"/);
  refused({ "rules/creatures.json5": "{ evadeSkill: 'nope' }" }, "an unknown evade skill", /no skill "nope"/);
  const off = withProbePack({ "rules/creatures.json5": "{ never: ['spider', 'wolf.frost'] }" }).creatures;
  check("`never` turns off species and kinds", !off.kinds.has("spider.giant") && !off.kinds.has("wolf.frost") && off.kinds.has("wolf.timber"));
});

// --- zones and spawn points, on the small config's four zones ---
await section("zones and points", () => {
  const small = loadRulesFromDisk("small");
  const rules = loadCreatureRulesFromDisk("small", small, WORLD_SEED);
  rules.config.groups = WITH_GROUPS;
  const { content } = loadContentFromDisk("small");
  const world = createWorldData(WORLD_SEED, content);
  const def = content.dimensions.find((d) => d.start);
  const zones = createZones(world, rules, def.spawn);
  const start = world.sampleTerrain(def.spawn.x, def.spawn.z).primaryAreaId;
  check("the start's zone is ring 0", zones[start].ring === 0 && zones[start].levels.join() === "1,4");
  check("every zone reached, each a ring from a neighbour", zones.every((z) => z.ring >= 0 && (z.ring === 0 || (world.areaNeighbours.get(z.id) ?? []).some((n) => zones[n].ring === z.ring - 1))));
  check("levels rise with the ring", zones.every((z) => z.levels[0] === 1 + 3 * z.ring));
  check("rosters from the zone's biome", zones.every((z) => z.roster.length > 0 && z.roster.every((r) => r.kind.habitat.has(z.biome) && r.kind.roster)));
  check("one variant per species in a roster", zones.every((z) => new Set(z.roster.map((r) => r.kind.species)).size === z.roster.length));
  const again = createZones(world, rules, def.spawn);
  check("rosters stable for a seed", JSON.stringify(again.map((z) => z.roster.map((r) => r.kind.id))) === JSON.stringify(zones.map((z) => z.roster.map((r) => r.kind.id))));
  const keepOut = [def.spawn, ...def.links.map((l) => l.at)];
  const field = createSpawnPointField(def.id, world, rules, zones, keepOut);
  const points = field.near(0, 0, 700);
  const area = Math.PI * 0.7 * 0.7;
  check("density: a point per 60-120 m square or so", points.length / area > 40 && points.length / area < 280, `${(points.length / area).toFixed(0)} per km²`);
  const other = createSpawnPointField(def.id, world, rules, zones, keepOut).near(0, 0, 700);
  const sig = (list) => JSON.stringify(list.map((p) => [p.key, p.x, p.z, p.members.map((m) => m.kind.id + m.level)]));
  check("the same points and keys again", sig(other) === sig(points));
  check("keys are the dimension's and unique", new Set(points.map((p) => p.key)).size === points.length && points.every((p) => p.key.startsWith(`${def.id}/s/`)));
  check("none near the spawn", points.every((p) => Math.hypot(p.x - def.spawn.x, p.z - def.spawn.z) >= rules.config.safeRadius));
  const ground = points.map((p) => world.sampleTerrain(p.x, p.z));
  check("none in water or on roads", ground.every((g) => g.isLand && g.height > 0.5 && g.roadGap >= 8 && g.riverGap >= 10));
  check("none in settlements", points.every((p) => world.settlementLayouts.every((l) => Math.hypot(p.x - l.x, p.z - l.z) >= l.radius + 8)));
  // (Or a feature's occupants, or a waterside mix's kind: CREATURES.md, *Feature occupants*, *By the water*.)
  const watersideKinds = new Set(Object.values(rules.config.waterside).flatMap((m) => (m ? m.kinds.flatMap((k) => k.kinds) : [])));
  check("members are of the zone's roster or its camp", points.every((p) => (p.feature ? true : p.camp ? p.members.every((m) => m.kind.species === "bandit") : p.members.every((m) => zones[p.zone].roster.some((r) => r.kind === m.kind) || watersideKinds.has(m.kind.id)))));
  check("levels in the zone's band (camps' captains above)", points.every((p) => p.members.every((m) => m.level >= zones[p.zone].levels[0] - 1 && m.level <= zones[p.zone].levels[1] + 3)));
  check("groups, pairs and singles all occur", [1, 2].every((n) => points.some((p) => !p.camp && p.members.length === n)) && points.some((p) => !p.camp && p.members.length > 2));
  check("a camp occurs", points.some((p) => p.camp));
  const camp = points.find((p) => p.camp);
  check("a camp's members stand within 10 m past its radius", !camp || camp.members.every((m) => Math.hypot(m.homeX - camp.x, m.homeZ - camp.z) <= camp.camp.radius + 10.01));
  check("camps' members stand loose, 5 m apart or more", points.filter((p) => p.camp && !p.feature).every((p) => p.members.every((a, i) => p.members.every((b, j) => i === j || Math.hypot(a.homeX - b.homeX, a.homeZ - b.homeZ) >= 4.99))));
});

// --- a real tiny server, one client ---
const { content: tinyContent, packs: tinyPacks } = loadContentFromDisk(CONFIG);
function startServer(extra = {}) {
  const rules = loadRulesFromDisk(CONFIG);
  const kinds = loadCreatureRulesFromDisk(CONFIG, rules, WORLD_SEED);
  kinds.config.groups = WITH_GROUPS;
  const kills = [];
  const server = createServer({
    seed: WORLD_SEED,
    config: CONFIG,
    packs: tinyPacks,
    dimensions: tinyContent.dimensions,
    rules,
    creatures: kinds,
    items: loadItemRulesFromDisk(CONFIG, rules, WORLD_SEED),
    onKill: (k) => kills.push(k),
    loadDimension: () => ({ world: createWorldData(WORLD_SEED, tinyContent) }),
    ...extra,
  });
  const channel = createLocalChannel();
  server.connect(channel.server);
  channel.client.send({ type: "hello", protocol: PROTOCOL_VERSION, name: "probe", dimension: "" });
  const client = { id: 0, inbox: [] };
  const pump = async (steps = 1, dt = 1 / 30) => {
    for (let i = 0; i < steps; i++) {
      await new Promise((resolve) => setImmediate(resolve));
      server.step(dt);
      for (const m of channel.client.receive()) {
        if (m.type === "welcome") client.id = m.playerId;
        if (m.type === "transfer") channel.client.send({ type: "arrived" });
        client.inbox.push(m);
      }
    }
  };
  const send = (message) => channel.client.send(message);
  const dim = () => server.debug.dimensions.get("mainland");
  const creaturesNow = () => server.debug.creatures.debug.creatures("mainland");
  const me = () => server.debug.entity(client.id);
  return { server, rules, kinds, kills, client, pump, send, dim, creaturesNow, me };
}

await section("lifecycle", async () => {
  const t = startServer();
  await t.pump(20);
  const points = t.server.debug.creatures.debug.points("mainland", 0, 0, 400).filter((p) => !p.camp).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
  const point = points[0];
  // Stand 100 m off it: in range to fill it, out of the creatures' aggro.
  const away = { x: point.x + 100, z: point.z };
  t.send({ type: "teleport", ...away });
  await t.pump(30);
  const mine = () => t.creaturesNow().filter((e) => e.creature.point?.key === point.key);
  check("a point near the player fills", mine().length === point.members.length, `${mine().length} of ${point.members.length}`);
  const first = mine()[0];
  check("a creature has its kind's template, level and a body", first && first.template.id === point.members[0].kind.id && first.creature.level === point.members[0].level && !!first.body);
  const hp = first.resources.max[t.rules.health];
  check("its health grows with level (full at spawn)", first.resources.current[t.rules.health] === hp && hp > 20, String(hp));
  check("its key is its member's", first.key === point.members[0].key);

  // A kill: a corpse with loot, the delta's entry, a kill record.
  t.server.debug.skills.kill(first);
  await t.pump(5);
  const until = t.server.debug.delta.get(first.key);
  const now = t.server.time;
  check("the dead member is in the delta for its respawn time", until !== undefined && until - now >= point.members[0].respawn[0] - 1 && until - now <= point.members[0].respawn[1], String(until - now));
  check("a kill record", t.kills.some((k) => k.creature === first.id && k.kind === first.template.id && k.level === first.creature.level));
  check("the corpse lies, lootable", t.dim().entities.has(first.id) && first.combat.dead && t.server.debug.items.lootable(first));
  await t.pump(Math.ceil(t.kinds.config.corpse.time) + 2, 1);
  check("the corpse goes after its time", !t.dim().entities.has(first.id));
  check("not made again before its time", !mine().some((e) => e.key === first.key));
  await t.pump(Math.ceil(until - t.server.time) + 2, 1);
  const back = mine().find((e) => e.key === first.key);
  check("made again once its time passes", !!back && back.id !== first.id);
  check("...somewhere within its spread", back && Math.hypot(back.creature.home.x - point.x, back.creature.home.z - point.z) <= point.members[0].spread + 0.01);
  check("...and the delta entry dropped", t.server.debug.delta.get(first.key) === undefined);

  // Away: released after a while, and nothing about the living kept.
  const ids = mine().map((e) => e.id);
  t.send({ type: "teleport", x: point.x + 1500, z: point.z });
  await t.pump(Math.ceil(t.kinds.config.releaseAfter) + 4, 1);
  check("released when nobody is near", ids.every((id) => !t.dim().entities.has(id)));
  t.send({ type: "teleport", ...away });
  await t.pump(10, 0.5);
  check("made fresh on coming back", mine().length === point.members.length && mine().every((e) => !ids.includes(e.id)));
});

console.log(`${checks - failures}/${checks} checks passed`);
if (failures > 0) process.exitCode = 1;
