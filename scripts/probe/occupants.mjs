// Feature occupants and waterside mixes (CREATURES.md, *Feature occupants*, *By the water*): on the owner's
// vale (seed 3221015329) and the default world, every feature's occupants as the server makes them - with
// its room, grade and reachability checks - and the kinds round water.
//   npm run probe -- scripts/probe/occupants.mjs
import { loadCreatureRulesFromDisk, loadRulesFromDisk, loadContentFromDisk } from "../diskContent.mjs";
import { createWorldData, WORLD_SEED } from "../../src/world/worldData.ts";
import { createZones } from "../../src/sim/creatures/zones.ts";
import { createSpawnPointField } from "../../src/sim/creatures/spawnPoints.ts";
import { createDimension } from "../../src/sim/dimension.ts";
import { DEFAULT_MOTOR } from "../../src/world/collision/characterMotor.ts";
import { SEA_LEVEL } from "../../src/world/cells/areaField.ts";

let checks = 0, failures = 0;
const check = (what, ok, detail = "") => { checks++; if (!ok) { failures++; console.log(`FAIL ${what}${detail ? `: ${detail}` : ""}`); } };
const log = console.log;
const LIVED_IN = ["settlement", "coachingInn", "huntingLodge", "loggingCamp", "druidGrove"];
const ROOM = DEFAULT_MOTOR.radius + 0.3;

for (const [config, seed] of [["vale", 3221015329], [undefined, WORLD_SEED]]) {
  console.log = (...a) => (String(a[0]).startsWith("[") ? undefined : log(...a));
  const game = loadRulesFromDisk(config);
  const rules = loadCreatureRulesFromDisk(config, game, seed);
  const { content } = loadContentFromDisk(config);
  const world = createWorldData(seed, content);
  const def = content.dimensions.find((d) => d.start);
  const zones = createZones(world, rules, def.spawn);
  const dim = createDimension(def.id, { world });
  console.log = log;
  const make = () => createSpawnPointField(def.id, world, rules, zones, [def.spawn], (x, z) => dim.trunks.clear(x, z, ROOM), { grade: dim.trunks.grade, reachable: (x, z) => dim.trunks.reachable(x, z, 24, 1) });
  const field = make();
  const name = `${config ?? "default"} ${seed}`;
  check(`${name}: lived-in kinds name no occupants`, LIVED_IN.every((k) => !rules.featureOccupants.has(k)), [...rules.featureOccupants.keys()].join());

  // Every feature and cave mouth, and what holds it.
  const sites = [
    ...world.features.map((f, i) => ({ kind: f.kind.id, site: i, x: f.compound ? (world.compoundLayouts.find((l) => l.featureId === f.id)?.yard.x ?? f.x) : f.quarry ? f.quarry.x : f.x, z: f.compound ? (world.compoundLayouts.find((l) => l.featureId === f.id)?.yard.z ?? f.z) : f.quarry ? f.quarry.z : f.z })),
    ...world.caveMouths.filter((m) => !m.style || m.style === "cave").map((m) => ({ kind: "caveMouth", site: world.caveMouths.indexOf(m), x: m.x - m.ux * 14, z: m.z - m.uz * 14 })),
  ];
  const byKind = new Map();
  const points = [];
  for (const s of sites) {
    const here = field.near(s.x, s.z, 60).filter((p) => p.feature && p.feature.kind === s.kind && p.feature.site === s.site);
    const row = byKind.get(s.kind) ?? { sites: 0, held: 0, members: 0, groups: new Map(), levels: [Infinity, -Infinity] };
    row.sites++;
    if (here.length > 0) {
      const p = here[0];
      points.push(p);
      row.held++;
      row.members += p.members.length;
      row.groups.set(p.feature.name, (row.groups.get(p.feature.name) ?? 0) + 1);
      for (const m of p.members) row.levels = [Math.min(row.levels[0], m.level), Math.max(row.levels[1], m.level)];
    }
    byKind.set(s.kind, row);
  }
  for (const [kind, row] of [...byKind].sort()) {
    log(`${name}: ${kind}: ${row.held} of ${row.sites} held, ${row.members} creatures${row.held ? `, L${row.levels[0]}-${row.levels[1]}` : ""}${row.groups.size ? ` (${[...row.groups].map(([g, n]) => `${g} ${n}`).join(", ")})` : ""}`);
    if (LIVED_IN.includes(kind)) check(`${name}: no one at a ${kind}`, row.held === 0);
  }
  for (const kind of ["abandonedCamp", "cemetery", "mine"]) if (byKind.get(kind)?.sites) check(`${name}: every ${kind} held`, byKind.get(kind).held === byKind.get(kind).sites, `${byKind.get(kind).held} of ${byKind.get(kind).sites}`);
  check(`${name}: occupants' points name their feature, group and key`, points.every((p) => p.feature.group.startsWith(`${p.feature.kind}.`) && p.key.startsWith(`${def.id}/f/`) && p.camp));
  check(`${name}: keys unique`, new Set(points.map((p) => p.key)).size === points.length);
  const anchored = points.filter((p) => p.feature.anchor);
  log(`${name}: ${anchored.length} of ${points.length} held features have a spot for someone in trouble`);
  check(`${name}: most held features have a spot for someone in trouble`, anchored.length >= points.length * 0.9, `${anchored.length} of ${points.length}`);
  check(`${name}: their occupants 5 m off it`, anchored.every((p) => p.members.every((m) => Math.hypot(m.homeX - p.feature.anchor.x, m.homeZ - p.feature.anchor.z) >= 4.99)));
  check(`${name}: the spot by the feature`, anchored.every((p) => Math.hypot(p.feature.anchor.x - p.x, p.feature.anchor.z - p.z) <= 40));
  check(`${name}: each member on its own spot, 5 m from the next`, points.every((p) => p.members.every((a, i) => p.members.every((b, j) => i === j || Math.hypot(a.homeX - b.homeX, a.homeZ - b.homeZ) >= 4.99))));
  const grades = points.flatMap((p) => p.members.map((m) => dim.trunks.grade(m.homeX, m.homeZ, 2)));
  check(`${name}: each on ground a creature stands on (grade ${rules.config.maxSlope})`, grades.every((g) => g <= rules.config.maxSlope + 1e-6));
  // A yard or a quarry's floor is level; before a cave mouth the hillside stands, steeper.
  const yards = points.filter((p) => p.feature.kind !== "caveMouth").flatMap((p) => p.members.map((m) => dim.trunks.grade(m.homeX, m.homeZ, 2)));
  check(`${name}: in yards and quarries most on level ground (grade 0.3)`, yards.filter((g) => g <= 0.3 + 1e-6).length >= yards.length * 0.9, `${yards.filter((g) => g <= 0.3 + 1e-6).length} of ${yards.length}`);
  check(`${name}: each on dry land`, points.every((p) => p.members.every((m) => { const s = world.sampleTerrain(m.homeX, m.homeZ); return s.isLand && s.height > SEA_LEVEL + 0.5 && s.lakeFactor <= 0.05; })));
  check(`${name}: members' levels at least 1`, points.every((p) => p.members.every((m) => m.level >= 1)));
  const again = make();
  const sig = (list) => JSON.stringify(list.map((p) => [p.key, p.feature.group, p.members.map((m) => [m.kind.id, m.level, m.homeX.toFixed(2)])]));
  check(`${name}: the same occupants again`, sig(points) === sig(points.map((p) => again.near(p.x, p.z, 1).find((q) => q.key === p.key)).filter(Boolean)));

  // By the water: lattice points beside a river, beside the sea, and away from both - over the vale's
  // whole island, the default world's start.
  const reach = config === "vale" ? world.worldExtent : 1400;
  const lattice = field.near(config === "vale" ? 0 : def.spawn.x, config === "vale" ? 0 : def.spawn.z, reach).filter((p) => !p.feature && !p.camp);
  const besideSea = (p) => { for (let r = 8; r <= 40; r += 8) for (let k = 0; k < 8; k++) { const s = world.sampleTerrain(p.x + Math.sin(k * 0.785) * r, p.z + Math.cos(k * 0.785) * r); if (!s.isLand || s.height < SEA_LEVEL) return true; } return false; };
  const river = lattice.filter((p) => world.sampleTerrain(p.x, p.z).riverGap <= 45);
  const sea = lattice.filter((p) => !river.includes(p) && besideSea(p));
  const far = lattice.filter((p) => !river.includes(p) && !sea.includes(p) && world.sampleTerrain(p.x, p.z).riverGap > 120);
  const share = (list, species) => (list.length ? list.filter((p) => species.includes(p.members[0].kind.species)).length / list.length : 0);
  const kindsOf = (list) => [...list.reduce((m, p) => m.set(p.members[0].kind.species, (m.get(p.members[0].kind.species) ?? 0) + 1), new Map())].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", ");
  log(`${name}: by rivers ${river.length} points (${kindsOf(river)}); by the sea ${sea.length} (${kindsOf(sea)}); away from water ${far.length} (${kindsOf(far)})`);
  if (river.length >= 10) check(`${name}: rats and crocodiles by the rivers`, share(river, ["rat", "crocodile"]) >= 0.25 && share(river, ["rat", "crocodile"]) > share(far, ["rat", "crocodile"]) + 0.15, `${(share(river, ["rat", "crocodile"]) * 100).toFixed(0)}% by them, ${(share(far, ["rat", "crocodile"]) * 100).toFixed(0)}% away`);
}
log(`${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
