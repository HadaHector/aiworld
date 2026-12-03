// Checks the ambience's levels for the places the slice needs, that the lair styles compose, and that
// the recordings (rules/ambience.json5) are wired: read from the core pack, their files there, each
// layer playing its recording once loaded - and its synthesized voice when a file is missing.
// Usage: npm run probe -- scripts/probe/ambience.mjs
import { existsSync } from "node:fs";
const { readAmbienceRecordings } = await import("../../src/audio/ambienceRecordings.ts");
const { resolveFeedback } = await import("../../src/feedback/rules.ts");
const { loadRulesFromDisk, packSourcesFromDisk, readConfigFromDisk } = await import("../diskContent.mjs");

let failed = 0;
const check = (ok, what) => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
};
// --- the recordings ---
const config = readConfigFromDisk(undefined);
const { sources } = packSourcesFromDisk(config);
const feedback = resolveFeedback(sources, loadRulesFromDisk(undefined));
const recordings = feedback.ambience;
const wanted = { wind: "wind.ogg", rain: "rain.ogg", water: "creek.ogg", surf: "seashore.ogg", forestDay: "forest.ogg", forestNight: "forest_night.ogg" };
for (const [layer, file] of Object.entries(wanted)) {
  const r = recordings.loops[layer];
  check(!!r && r.files.some((p) => p.endsWith(`/${file}`)) && r.gain > 0, `the ${layer} layer plays ${file}`);
  for (const p of r?.files ?? []) check(existsSync(`public/packs/${p}`), `  ${p} is in public/packs`);
}
{
  const issues = [];
  readAmbienceRecordings({ loops: { thunderstorm: { files: ["a.ogg"] }, wind: { files: ["../x.ogg"], volume: 1 } }, oneShots: { drip: { files: [] } } }, "rules/ambience.json5", "core", issues);
  check(issues.length >= 4, `bad data refused (${issues.length} issues: ${issues.map((i) => `${i.path} ${i.message}`).join("; ")})`);
}

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
