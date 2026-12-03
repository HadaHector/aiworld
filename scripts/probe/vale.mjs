// The autumn vale (SLICE.md, W1 and W9): the `vale` config keeps one dimension, a single autumn
// wood zone of 14 cells, one landmass, with a start village chosen in it, the same every time.
// And its druid groves (SLICE.md W5), on the same worlds: a ring of 5-6 ancient oaks planted through the
// real tree scatter (the wrapper the chunk worker, the main thread and the server's collision use), evenly
// round the middle, none of the scatter's own trees at their feet, the standing stone at the middle.
//   npm run probe -- scripts/probe/vale.mjs [seeds]
import { pick } from "./mode.mjs";
import { loadContentFromDisk, loadCreatureRulesFromDisk } from "../diskContent.mjs";
import { createZones } from "../../src/sim/creatures/zones.ts";
import { createWorldData } from "../../src/world/worldData.ts";
import { chooseStarts } from "../../src/world/settlements/starts.ts";
import { planWorld } from "../../src/world/cells/worldLayout.ts";
import { plantedTrees } from "../../src/world/foliage/featureTrees.ts";
import { createTreeScatter, samplerGround } from "../../src/world/foliage/treeScatter.ts";

let failures = 0;
function check(what, ok, detail = "") {
  if (!ok) {
    failures++;
    console.log(`FAIL ${what}${detail ? `: ${detail}` : ""}`);
  }
}
const log = console.log;
const quiet = (run) => {
  console.log = (...a) => (String(a[0]).startsWith("[") ? undefined : log(...a));
  try { return run(); } finally { console.log = log; }
};

const { content } = loadContentFromDisk("vale");
check("the vale is the start dimension", content.dimension.id === "autumnVale", content.dimension.id);
const creatures = loadCreatureRulesFromDisk("vale");
check("the grove kind exists", content.featureKinds.some((k) => k.id === "druidGrove"));
check("the biome rolls the grove", content.biomes[0].features.some((f) => f.featureId === "druidGrove"));
check("the ancient oak exists", content.treeKinds.some((k) => k.id === "ancientOak"));
let groves = 0;

/** The druid groves of one world (moved here from grove.mjs). */
function checkGroves(seed, world) {
  const mine = world.compoundLayouts.filter((l) => l.kindId === "druidGrove");
  groves += mine.length;
  for (const layout of mine) {
    const planted = plantedTrees([layout], content.treeKinds);
    check(`seed ${seed}: 5-6 oaks planted`, planted.length >= 5 && planted.length <= 6, String(planted.length));
    check(`seed ${seed}: the stone stands at the middle`, layout.props.some((p) => p.prop.generator === "menhir" && Math.hypot(p.x - layout.x, p.z - layout.z) < 2));
    check(`seed ${seed}: no buildings in the grove`, layout.buildings.length === 0);
    const half = 70;
    const scatter = createTreeScatter(seed, content, plantedTrees(world.compoundLayouts, content.treeKinds));
    const got = scatter(layout.x - half, layout.z - half, layout.x + half, layout.z + half, samplerGround(world.sampleTerrain));
    const oaks = got.filter((t) => t.kind === "ancientOak");
    check(`seed ${seed}: the scatter returns the ring`, oaks.length === planted.length, `${oaks.length} of ${planted.length}`);
    const crowded = got.filter((t) => t.kind !== "ancientOak" && planted.some((p) => Math.hypot(t.x - p.x, t.z - p.z) < p.clearance));
    check(`seed ${seed}: none of the scatter's trees at the oaks' feet`, crowded.length === 0, String(crowded.length));
    const inside = got.filter((t) => t.kind !== "ancientOak" && Math.hypot(t.x - layout.x, t.z - layout.z) < layout.yard.radius - 1);
    check(`seed ${seed}: the grove's clearing is clear`, inside.length === 0, `${inside.length} trees in it`);
    const sameAgain = scatter(layout.x - half, layout.z - half, layout.x + half, layout.z + half, samplerGround(world.sampleTerrain));
    check(`seed ${seed}: the grove's trees the same every time`, JSON.stringify(sameAgain) === JSON.stringify(got));
  }
  return mine.length;
}

// 3 seeds give 5 groves (1000, 8919, 16838); the full 8 give 11.
const seeds = Number(process.argv[2]) || pick(3, 8);
for (let s = 0; s < seeds; s++) {
  const seed = 1000 + s * 7919;
  const layout = planWorld(seed, content.world);
  check(`seed ${seed}: one zone`, layout.areaCount === 1, JSON.stringify(layout));
  const t = performance.now();
  const world = quiet(() => createWorldData(seed, content));
  const warnings = [];
  const starts = chooseStarts(world, content.dimension, (m) => warnings.push(m));
  const again = chooseStarts(world, content.dimension);
  check(`seed ${seed}: one start, stable`, starts.length === 1 && JSON.stringify(starts) === JSON.stringify(again));
  // One walkable piece of land: from the start, over ground above the water and not steeper than
  // a climbable slope, 10 m steps, reaching every settlement (BACKLOG: cells cut off by cliffs).
  const STEP = 10;
  const R = 2200;
  const n = (2 * R) / STEP + 1;
  const dry = new Uint8Array(n * n);
  const h = new Float32Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) h[i * n + j] = world.heightAt(-R + i * STEP, -R + j * STEP);
  const water = new Uint8Array(n * n); // 0 none, 1 the sea, 2 water above it
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const w = world.waterAt(-R + i * STEP, -R + j * STEP);
    const k = i * n + j;
    water[k] = w.depth > 0.3 ? (w.surface > 0.5 ? 2 : 1) : 0;
    dry[k] = h[k] > 0.5 && water[k] === 0 ? 1 : 0;
  }
  const seen = new Uint8Array(n * n);
  const from = starts[0];
  const si = Math.round((from.x + R) / STEP), sj = Math.round((from.z + R) / STEP);
  const stack = [si * n + sj];
  seen[si * n + sj] = 1;
  let reached = 0;
  while (stack.length) {
    const c = stack.pop();
    reached++;
    const i = (c / n) | 0, j = c % n;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= n || b >= n) continue;
      const k = a * n + b;
      if (seen[k] || !dry[k] || Math.abs(h[k] - h[c]) > STEP * 1.4) continue;
      seen[k] = 1;
      stack.push(k);
    }
  }
  const dryTotal = dry.reduce((x, y) => x + y, 0);
  const lost = world.settlements.filter((st) => !seen[Math.round((st.x + R) / STEP) * n + Math.round((st.z + R) / STEP)]);
  // Informational: the fill ignores bridges, so a river (W11) cuts the land in two here and the
  // roads' bridges join it again. A start on a small piece is what to look for.
  if (lost.length > 0) log(`  note: not walkable from the start without a bridge: ${lost.map((l) => l.name).join(", ")}`);
  check(`seed ${seed}: the start is on a piece of land of at least 0.2 km2`, reached * STEP * STEP >= 0.2e6, `${(reached * STEP * STEP / 1e6).toFixed(2)} km2`);
  log(`  walkable ${(reached * STEP * STEP / 1e6).toFixed(2)} of ${(dryTotal * STEP * STEP / 1e6).toFixed(2)} km2 dry`);
  // Levels by cell (B2): level 1 by the start, rising with distance, 9-10 at the far side.
  const zones = createZones(world, creatures, starts[0], "cells");
  const bands = [...world.landCellSites].sort((a, b) => Math.hypot(a.x - from.x, a.z - from.z) - Math.hypot(b.x - from.x, b.z - from.z)).map((c) => zones[0].levelsAt(c.x, c.z));
  check(`seed ${seed}: level 1 at the start`, zones[0].levelsAt(from.x, from.z)[0] === 1, JSON.stringify(zones[0].levelsAt(from.x, from.z)));
  check(`seed ${seed}: levels rise with distance`, bands.every((b, i) => i === 0 || b[0] >= bands[i - 1][0]));
  log(`  cell levels by distance: ${bands.map((b) => b.join("-")).join(" ")}; zone ${zones[0].levels.join("-")}`);
  const groveCount = checkGroves(seed, world);
  const sites = world.settlements.length;
  const features = {};
  for (const f of world.features ?? []) features[f.kind ?? f.type ?? "?"] = (features[f.kind ?? f.type ?? "?"] ?? 0) + 1;
  log(`seed ${seed}: land cells ${world.landCellSites.length}, settlements ${sites}, ${groveCount} grove(s), start ${starts[0] ? `(${Math.round(starts[0].x ?? starts[0].at?.x)}, ${Math.round(starts[0].z ?? starts[0].at?.z)})` : "none"}, extent ${Math.round(layout.worldExtent)} m, ${Math.round(performance.now() - t)} ms${warnings.length ? `, warnings: ${warnings.join("; ")}` : ""}`);
}
check("the seeds have a druid grove", groves > 0, `${groves} in ${seeds} seeds`);
log(`${groves} grove(s) in ${seeds} seeds`);
log(failures ? `${failures} failure(s)` : "ok");
process.exit(failures ? 1 : 0);
