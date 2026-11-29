// The debug map's creature layer (src/debug/spawnLayer.ts): the world's spawn points as marks - in
// the region only, a species and a level each, the dead faded - and the density summary over the
// region's land, by zone and species. It also prints the density round the start, which is what the
// layer is for ("there are too few creatures" as a number). Read only: it checks the tool, not the density.
//   npm run probe -- scripts/probe/spawnLayer.mjs
import { loadCreatureRulesFromDisk, loadRulesFromDisk, loadContentFromDisk } from "../diskContent.mjs";
import { createWorldData, WORLD_SEED } from "../../src/world/worldData.ts";
import { createZones } from "../../src/sim/creatures/zones.ts";
import { createSpawnPointField } from "../../src/sim/creatures/spawnPoints.ts";
import { SEA_LEVEL } from "../../src/world/cells/areaField.ts";
import { inRegion, levelColour, levelLabel, regionRadius, spawnMarks, spawnRegion, speciesColour, summarise, SPAWN_REGION_MAX_HALF } from "../../src/debug/spawnLayer.ts";

let checks = 0, failures = 0;
const check = (what, ok, detail = "") => { checks++; if (!ok) { failures++; console.log(`FAIL ${what}${detail ? `: ${detail}` : ""}`); } };
const log = console.log;
console.log = (...a) => (String(a[0]).startsWith("[") ? undefined : log(...a));

const game = loadRulesFromDisk();
const rules = loadCreatureRulesFromDisk(undefined, game, WORLD_SEED);
const { content } = loadContentFromDisk();
const world = createWorldData(WORLD_SEED, content);
const def = content.dimensions.find((d) => d.start);
const zones = createZones(world, rules, def.spawn);
const field = createSpawnPointField(def.id, world, rules, zones, [def.spawn, ...def.links.map((l) => l.at)]);
console.log = log;
const landAt = (x, z) => {
  const s = world.sampleTerrain(x, z);
  return { land: s.isLand && s.height > SEA_LEVEL && s.lakeFactor <= 0.05, zone: s.primaryAreaId };
};

// --- regions: a view that fits is itself; a larger one is the largest square round the player ---
const small = spawnRegion({ x: 100, z: -200, half: 1200 }, { x: 5, z: 5 });
check("a zone-sized view is its own region", !small.clipped && small.region.half === 1200 && small.region.x === 100);
const big = spawnRegion({ x: 0, z: 0, half: 9000 }, { x: 700, z: -300 });
check("a world view is clipped round the player", big.clipped && big.region.half === SPAWN_REGION_MAX_HALF && big.region.x === 700 && big.region.z === -300);
check("the radius holds the square's corners", Math.abs(regionRadius({ x: 0, z: 0, half: 100 }) - 141.42) < 0.01);

// --- marks over the start's square ---
const region = { x: def.spawn.x, z: def.spawn.z, half: 1500 };
const t0 = performance.now();
const points = field.near(region.x, region.z, regionRadius(region));
const made = performance.now() - t0;
const dead = new Set(points.filter((p) => inRegion(region, p.x, p.z)).slice(0, 5).flatMap((p) => p.members.map((m) => m.key)));
const marks = spawnMarks(points, region, (key) => dead.has(key));
check("points round the start", marks.length > 50, `${marks.length}`);
check("marks only in the square", marks.every((m) => inRegion(region, m.x, m.z)) && marks.length < points.length);
check("every point in the square marked", marks.length === points.filter((p) => inRegion(region, p.x, p.z) && p.members.length > 0).length);
check("a species, a kind and levels each", marks.every((m) => m.species && m.kind.startsWith(m.species) && m.levels[0] >= 1 && m.levels[0] <= m.levels[1] && m.count >= 1));
check("levels as the members'", marks.every((m) => { const p = points.find((q) => q.key === m.key); return Math.min(...p.members.map((x) => x.level)) === m.levels[0] && p.members.length === m.count; }));
check("all-dead points faded, the rest not", marks.every((m) => m.dead === points.find((p) => p.key === m.key).members.every((x) => dead.has(x.key))) && marks.some((m) => m.dead) && marks.some((m) => !m.dead));
check("camps told apart", marks.filter((m) => m.camp).every((m) => m.title.includes("camp")));
check("level labels", levelLabel({ levels: [3, 3] }) === "3" && levelLabel({ levels: [3, 5] }) === "3-5");
check("level colours against the player", levelColour(1, 8) !== levelColour(8, 8) && levelColour(14, 8) !== levelColour(8, 8) && levelColour(5, null) === "rgb(255,255,255)");
check("a colour for every species, known or not", [...new Set(marks.map((m) => m.species)), "dragon"].every((s) => /^(rgb|hsl)\(/.test(speciesColour(s))));

// --- the summary ---
const s = summarise(marks, region, landAt);
check("land in the square", s.landKm2 > 0.5 && s.landKm2 <= 9.001, s.landKm2.toFixed(2));
check("counts add up", s.points === marks.length && s.creatures === marks.reduce((n, m) => n + m.count, 0));
check("by zone adds up", s.zones.reduce((n, z) => n + z.creatures, 0) === s.creatures && Math.abs(s.zones.reduce((n, z) => n + z.landKm2, 0) - s.landKm2) < 0.2);
check("by species adds up", s.species.reduce((n, x) => n + x.creatures, 0) === s.creatures);
check("zones thinnest first", s.zones.every((z, i) => i === 0 || s.zones[i - 1].creaturesPerKm2 <= z.creaturesPerKm2));
check("densities finite", [s.pointsPerKm2, s.creaturesPerKm2, ...s.zones.map((z) => z.creaturesPerKm2)].every(Number.isFinite));
check("a square of sea has no land and no density", summarise([], { x: world.worldExtent * 2, z: 0, half: 500 }, landAt).creaturesPerKm2 === 0);

// --- the largest region is quick enough to open ---
const tBig = performance.now();
const far = { x: def.spawn.x, z: def.spawn.z, half: SPAWN_REGION_MAX_HALF };
const bigMarks = spawnMarks(field.near(far.x, far.z, regionRadius(far)), far, () => false);
const bigSummary = summarise(bigMarks, far, landAt);
const bigMs = performance.now() - tBig;
check("the largest region within a second (headless, no tree checks)", bigMs < 1000, `${bigMs.toFixed(0)} ms`);

log(`start's 3 km square: ${s.points} points, ${s.creatures} creatures on ${s.landKm2.toFixed(1)} km² of land: ${s.pointsPerKm2.toFixed(0)} points, ${s.creaturesPerKm2.toFixed(0)} creatures per km² (made in ${made.toFixed(0)} ms)`);
log(`  by zone: ${s.zones.map((z) => `${world.areaNames.get(z.zone) ?? z.zone} ${z.creaturesPerKm2.toFixed(0)}/km²`).join(", ")}`);
log(`  by species: ${s.species.map((x) => `${x.species} ${x.creatures}`).join(", ")}`);
log(`the 6 km square: ${bigSummary.creatures} creatures, ${bigSummary.creaturesPerKm2.toFixed(0)} per km² (${bigMs.toFixed(0)} ms)`);
log(`${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
