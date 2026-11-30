// A census of a world's quests (QUESTS.md): how many each settlement offers, by level band, how often a
// story repeats, and whether the quests on offer at each level pay their share of levelling.
//   node --experimental-strip-types --import ./scripts/probe/hook.mjs scripts/questCensus.mjs vale 3221015329 1338
import { loadContentFromDisk, loadCreatureRulesFromDisk, loadItemRulesFromDisk, loadProgressionRulesFromDisk, loadRulesFromDisk } from "./diskContent.mjs";
import { createWorldData } from "../src/world/worldData.ts";
import { createServer } from "../src/sim/server.ts";
import { createLocalChannel } from "../src/sim/channel.ts";
import { PROTOCOL_VERSION } from "../src/sim/protocol.ts";

const [config = "vale", ...seedArgs] = process.argv.slice(2);
const seeds = seedArgs.length > 0 ? seedArgs.map(Number) : [1338];
const quiet = (fn) => {
  const log = console.log;
  console.log = () => {};
  try { return fn(); } finally { console.log = log; }
};

for (const seed of seeds) {
  const { content, packs } = loadContentFromDisk(config);
  const rules = loadRulesFromDisk(config);
  const creatures = loadCreatureRulesFromDisk(config, rules, seed);
  const progression = loadProgressionRulesFromDisk(config, rules, seed);
  const items = loadItemRulesFromDisk(config, rules, seed);
  const started = Date.now();
  // As the game builds it: each dimension from its own seed (the world's, derived for it).
  const server = createServer({ seed, config, packs, dimensions: content.dimensions, rules, creatures, items, progression, loadDimension: (definition, dimensionSeed) => ({ world: quiet(() => createWorldData(dimensionSeed, definition.start ? content : loadContentFromDisk(config, definition.id).content)) }) });
  const channel = createLocalChannel();
  server.connect(channel.server);
  channel.client.send({ type: "hello", protocol: PROTOCOL_VERSION, name: "Census", dimension: "" });
  for (let i = 0; i < 8; i++) {
    await new Promise((resolve) => setImmediate(resolve));
    server.step(1 / 30);
    for (const m of channel.client.receive()) if (m.type === "transfer") channel.client.send({ type: "arrived" });
  }
  const dim = (content.dimensions.find((d) => d.start) ?? content.dimensions[0]).id;
  for (let i = 0; i < 600 && !server.debug.dimensions.get(dim); i++) {
    await new Promise((resolve) => setImmediate(resolve));
    server.step(1 / 30);
  }
  const worldData = server.debug.dimensions.get(dim).world;
  const q = rules.quests;
  // Which segment or plot a quest was drawn from: by its title's line, which each one has its own of.
  const sourceOf = new Map();
  for (const s of q.segments.values()) for (const l of s.quest.title.lines) sourceOf.set(l.text, `segment:${s.id}`);
  for (const p of q.plots) for (const pq of p.quests) for (const l of pq.title.lines) if (!sourceOf.has(l.text)) sourceOf.set(l.text, `plot:${p.id}`);
  const zones = server.debug.creatures.debug.zones(dim);
  const rows = [];
  for (const l of worldData.settlementLayouts) {
    const site = worldData.settlements.find((s) => s.id === l.siteId);
    const zone = zones[site?.areaId ?? -1];
    const band = zone?.levelsAt?.(l.x, l.z) ?? null;
    const quests = [];
    for (let n = 0; ; n++) {
      const def = server.debug.quests.def(`q:${dim}/${l.siteId}/${n}`);
      if (!def) break;
      quests.push(def);
    }
    rows.push({ site: l.siteId, tier: site?.tier ?? "?", band, quests });
  }
  const all = rows.flatMap((r) => r.quests);
  const kindOf = (x) => { const k = x.objectives.map((o) => o.kind); return k.some((c) => c === "kill" || c === "loot" || c === "drop" || c === "use") ? "hunt" : k.includes("gather") ? "gather" : "errand"; };
  console.log(`\n=== ${config} seed ${seed} (${dim}): ${rows.length} settlements, ${all.length} quests (world made in ${((Date.now() - started) / 1000).toFixed(0)} s)`);
  // Per settlement.
  const byTier = {};
  for (const r of rows) (byTier[r.tier] ??= []).push(r.quests.length);
  console.log(`quests per settlement: ${Object.entries(byTier).map(([t, list]) => `${t} ${list.length} x avg ${(list.reduce((a, b) => a + b, 0) / list.length).toFixed(1)} (min ${Math.min(...list)}, max ${Math.max(...list)})`).join("; ")}`);
  console.log(`settlements with no quest: ${rows.filter((r) => r.quests.length === 0).length}`);
  // Quests from givers out at features: a giver standing well away from its settlement.
  const fromFeatures = rows.flatMap((r) => {
    const cast = server.debug.npcs.debug.cast(dim, r.site);
    const layout = worldData.settlementLayouts.find((l) => l.siteId === r.site);
    return r.quests.filter((x) => {
      const giver = cast?.npcs.find((n) => n.id === x.giver);
      return giver?.spot && Math.hypot(giver.spot.x - layout.x, giver.spot.z - layout.z) > layout.radius + 60;
    }).map((x) => ({ x, role: cast.npcs.find((n) => n.id === x.giver).role }));
  });
  console.log(`quests from givers out at features: ${fromFeatures.length} (${Object.entries(fromFeatures.reduce((m, f) => ((m[f.role] = (m[f.role] ?? 0) + 1), m), {})).map(([k, v]) => `${k} ${v}`).join(", ")})`);
  // Per level: quests at the level, their XP, against what the level costs and the quests' share of it.
  const split = items.balance?.xpSplit?.quests ?? 0.45;
  console.log(`level  quests  hunt/gather/errand  settlements  quest XP   needed (${Math.round(split * 100)}% of xpToNext)  ratio`);
  for (let lvl = 1; lvl <= 10; lvl++) {
    const at = all.filter((x) => x.level === lvl);
    const xp = at.reduce((sum, x) => sum + x.rewards.xp, 0);
    const need = Math.round((items.balance?.curve("xpToNext", lvl) ?? 0) * split);
    const sites = new Set(rows.filter((r) => r.quests.some((x) => x.level === lvl)).map((r) => r.site)).size;
    const kinds = ["hunt", "gather", "errand"].map((k) => at.filter((x) => kindOf(x) === k).length).join("/");
    console.log(`${String(lvl).padStart(5)}  ${String(at.length).padStart(6)}  ${kinds.padStart(18)}  ${String(sites).padStart(11)}  ${String(xp).padStart(8)}   ${String(need).padStart(8)}${" ".repeat(24)}${need ? (xp / need).toFixed(2) : "-"}`);
  }
  const over = all.filter((x) => x.level > 10).length;
  if (over) console.log(`(and ${over} quests over level 10)`);
  // Stories: how often each segment or plot is used over the map.
  const uses = new Map();
  for (const x of all) {
    const source = sourceOf.get(x.text.title.text) ?? "unknown";
    uses.set(source, (uses.get(source) ?? 0) + 1);
  }
  const sorted = [...uses].sort((a, b) => b[1] - a[1]);
  console.log(`stories used: ${sorted.length} of ${q.segments.size} segments + ${q.plots.length} plots; per source: ${sorted.map(([s, n]) => `${s.split(":")[1]} ${n}`).join(", ")}`);
  const unused = [...q.segments.keys()].filter((id) => !uses.has(`segment:${id}`));
  if (unused.length) console.log(`segments never drawn: ${unused.join(", ")}`);
  // A player levelling 1 to 10, doing every quest at its own level or one either way as it goes: how many
  // of them repeat a story already done (by segment), and the chains' openers seen twice.
  const path = [...all].sort((a, b) => a.level - b.level);
  const seen = new Set();
  let repeats = 0;
  for (const x of path) {
    const source = sourceOf.get(x.text.title.text) ?? x.id;
    if (seen.has(source)) repeats++;
    seen.add(source);
  }
  const openers = all.filter((x) => x.chain && x.chain.index === 1);
  const openerSources = openers.map((x) => sourceOf.get(x.text.title.text));
  console.log(`a player doing all ${path.length}: ${repeats} (${((100 * repeats) / path.length).toFixed(0)}%) repeat a story already done; ${openers.length} chains from ${new Set(openerSources).size} different openers`);
  // A player doing half of what is on offer, at its level: the distinct stories in a 1-10 run.
  const perLevel = Array.from({ length: 10 }, (_, i) => all.filter((x) => x.level === i + 1));
  const half = perLevel.flatMap((list) => list.filter((_, i) => i % 2 === 0));
  const halfSeen = new Map();
  for (const x of half) { const s = sourceOf.get(x.text.title.text) ?? x.id; halfSeen.set(s, (halfSeen.get(s) ?? 0) + 1); }
  console.log(`a player doing about half (${half.length} quests): ${halfSeen.size} different stories, the most-met ${[...halfSeen].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([s, n]) => `${s.split(":")[1]} x${n}`).join(", ")}`);
  server.dispose?.();
}
process.exit(0);
