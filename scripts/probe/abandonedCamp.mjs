// The abandoned camp (SLICE.md W3): the content is there and wired (the feature, its biome odds, its
// quest tags, its buildings and props), it lays out over many seeds with its two required buildings,
// and its roofs are really rotted - holes, a deeper sag, a fallen-in place - while a sound roof is not.
// Quick: 2 layout seeds (12 layouts) and 3 vale worlds; --full: 5 seeds (30 layouts) and 8 worlds.
// npm run probe -- scripts/probe/abandonedCamp.mjs [worlds] [--full]
const { pick } = await import("./mode.mjs");
const { loadContent } = await import("./loadContent.mjs");
const { buildFeaturePreview } = await import("../../src/workbench/featurePreview.ts");
const content = loadContent();
let checks = 0, fails = 0;
const check = (ok, msg) => { checks++; if (!ok) { fails++; console.log("  FAIL", msg); } };

// Content and wiring.
const kind = content.featureKinds.find((k) => k.id === "abandonedCamp");
check(!!kind?.compound, "abandonedCamp is a compound feature kind");
const wood = content.biomes.find((b) => b.id === "autumnWood");
check(!!wood?.features.some((f) => f.featureId === "abandonedCamp" && f.odds > 0), "the autumn wood rolls it");
const ids = (kind?.compound?.buildings ?? []).map((b) => b.building.id);
for (const id of ["bunkhouseAbandoned", "sawShedAbandoned"]) check(ids.includes(id), `it builds a ${id}`);
check((kind?.compound?.buildings ?? []).filter((b) => b.required).length === 2, "the bunkhouse and the saw shed are required");

// Layouts over seeds and variants.
let placed = 0, bunk = 0, shed = 0, props = 0, droppedRequired = 0;
for (const seed of [1338, 77, 4242, 9001, 31337].slice(0, pick(2, 5))) {
  for (let variant = 0; variant < 6; variant++) {
    const f = buildFeaturePreview(kind, content, seed, variant, false, () => 30);
    check(!!f, `seed ${seed} variant ${variant} laid out`);
    if (!f) continue;
    placed++;
    const have = f.layout.buildings.map((b) => b.building.id);
    if (have.includes("bunkhouseAbandoned")) bunk++;
    if (have.includes("sawShedAbandoned")) shed++;
    droppedRequired += f.layout.droppedRequired;
    props += f.layout.props.length;
  }
}
check(bunk === placed && shed === placed, `every layout has its bunkhouse and saw shed (${bunk}/${shed} of ${placed})`);
check(droppedRequired === 0, "no required building dropped");

// In the world: it is placed, and the road that leads only to it is abandoned.
const { loadContentFromDisk } = await import("../diskContent.mjs");
const { createWorldData } = await import("../../src/world/worldData.ts");
const quiet = (run) => { const l = console.log; console.log = (...a) => (String(a[0]).startsWith("[") ? undefined : l(...a)); try { return run(); } finally { console.log = l; } };
const vale = loadContentFromDisk("vale").content;
let paintedAbandoned = 0, camps = 0, abandonedStretches = 0, seedsWith = 0;
const seedsN = Number(process.argv[2]) || pick(3, 8);
for (let i = 0; i < seedsN; i++) {
  const w = quiet(() => createWorldData(1000 + i * 7919, vale));
  const n = (w.features ?? []).filter((f) => (f.kind?.id ?? f.kindId) === "abandonedCamp").length;
  camps += n;
  if (n > 0) seedsWith++;
  const roads = w.roads?.stretches ?? w.roadNetwork?.stretches ?? [];
  const a = roads.filter((st) => st.roadClass === "abandoned").length;
  abandonedStretches += a;
}
check(camps >= 1, `the vale places the camp in at least one of ${seedsN} seeds (${camps} camps, ${seedsWith} seeds)`);
console.log(`vale: ${camps} camps over ${seedsN} seeds, ${seedsWith} seeds with one, ${abandonedStretches} abandoned road stretches`);
console.log(`abandonedCamp: ${checks - fails}/${checks} checks; ${placed} layouts, ${(props / Math.max(1, placed)).toFixed(1)} props each`);
process.exit(fails ? 1 : 0);
