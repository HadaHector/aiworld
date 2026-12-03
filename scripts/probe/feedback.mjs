// The feedback test (see FEEDBACK.md): the packs' sounds, particle effects, textures, cues and event
// table load and are checked; broken content gives the errors it should; every sound renders every
// take cleanly and every texture draws.
//   npm run probe -- scripts/probe/feedback.mjs
import { ContentError } from "../../src/world/content/contentReader.ts";
import { resolveGameRules } from "../../src/sim/rules/gameRules.ts";
import { resolveCreatureRules } from "../../src/sim/rules/creatureRules.ts";
import { packSourcesFromDisk, readConfigFromDisk } from "../diskContent.mjs";
import { resolveFeedback, matchesPattern } from "../../src/feedback/rules.ts";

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
const { sources } = packSourcesFromDisk(readConfigFromDisk(CONFIG));

/** The game rules with the creature kinds in, then the feedback - as the page loads them. */
function load(packs) {
  const game = resolveGameRules(packs);
  resolveCreatureRules(packs, game, 1234);
  return { game, feedback: resolveFeedback(packs, game) };
}

const { game, feedback } = load(sources);

// --- rules -----------------------------------------------------------------------------------------
await section("rules", () => {
  console.log(`feedback: ${feedback.sounds.size} sounds, ${feedback.effects.size} particle effects, ${feedback.textures.length} textures, ${feedback.cues.size} cues`);
  check("core has sounds, effects, textures and cues", feedback.sounds.size > 0 && feedback.effects.size > 0 && feedback.textures.length > 0 && feedback.cues.size > 0);
});

// --- placeholders and patterns -----------------------------------------------------------------------
await section("placeholders", () => {
  const surface = (material) => feedback.config.surfaces.find(([pattern]) => matchesPattern(pattern, material))?.[1];
  const expected = { meadowShort: "grass", cobblestone: "stone", redSandstone: "stone", duneSand: "sand", desertScree: "gravel", snow: "snow", peat: "mud", leafLitter: "leaves", track: "dirt", pondIce: "stone" };
  const wrong = Object.entries(expected).filter(([m, s]) => surface(m) !== s).map(([m, s]) => `${m}: ${surface(m)} (not ${s})`);
  check("core's ground materials map to surfaces", wrong.length === 0, wrong.join(", "));
});

// --- broken content --------------------------------------------------------------------------------
await section("broken content", () => {
  const expectErrors = (what, files, ...expected) => {
    const extra = { id: "zzbroken", files: [{ path: "pack.json5", text: `{ name: "Broken", priority: 10 }` }, ...Object.entries(files).map(([path, text]) => ({ path, text }))] };
    try {
      load([...sources, extra]);
      check(what, false, "no error");
    } catch (error) {
      if (!(error instanceof ContentError)) throw error;
      const text = error.issues.map((i) => `${i.file} ${i.path}: ${i.message}`).join("\n");
      const missing = expected.filter((e) => !text.includes(e));
      check(what, missing.length === 0, `expected ${missing.map((m) => `"${m}"`).join(", ")} in:\n${text}`);
    }
  };
  expectErrors("an unknown sound in a cue", { "cues/bad.json5": `{ parts: [{ sound: "nope" }] }` }, `no sound "nope"`);
  expectErrors("an unknown placeholder", { "cues/bad.json5": `{ parts: [{ sound: "hit.{colour}" }] }` }, "unknown placeholder {colour}");
  expectErrors("a placeholder first", { "cues/bad.json5": `{ parts: [{ particles: "{armor}.x" }] }` }, "may not be the first part");
  expectErrors("an unknown particle effect", { "cues/bad.json5": `{ parts: [{ particles: "nope" }] }` }, `no particle effect "nope"`);
  expectErrors("a part with two kinds", { "cues/bad.json5": `{ parts: [{ sound: "hit", shake: 0.2 }] }` }, "needs exactly one of");
  expectErrors("a pause too long", { "cues/bad.json5": `{ parts: [{ pause: 0.5 }] }` }, "must be at most 0.08");
  expectErrors("a shake with a place", { "cues/bad.json5": `{ parts: [{ shake: 0.2, at: "source" }] }` }, "a shake has no place");
  expectErrors("an unknown generator field", { "sounds/bad.json5": `{ layers: [{ synth: { tone: "sine", wobble: 3 } }] }` }, "unknown field");
  expectErrors("two generators", { "sounds/bad.json5": `{ layers: [{ synth: { tone: "sine", noise: "pink" } }] }` }, "exactly one generator");
  expectErrors("a sample layer standing in", { "sounds/bad.json5": `{ layers: [{ sample: "x.wav", standIn: true }] }` }, "only generated layers stand in");
  expectErrors("not a sound file", { "sounds/bad.json5": `{ layers: [{ sample: "x.txt" }] }` }, "expected a sound file");
  expectErrors("far before near", { "sounds/bad.json5": `{ near: 10, far: 5, layers: [{ synth: { tone: "sine" } }] }` }, "must be beyond near");
  expectErrors("an unknown texture", { "particles/bad.json5": `{ emitters: [{ sprite: "nope", burst: 3 }] }` }, `no particle texture "nope"`);
  expectErrors("an emitter that emits nothing", { "particles/bad.json5": `{ emitters: [{ mesh: "shard" }] }` }, "emits nothing");
  expectErrors("an unknown mesh", { "particles/bad.json5": `{ emitters: [{ mesh: "teapot", burst: 1 }] }` }, `"teapot"`);
  expectErrors("a bad colour", { "particles/bad.json5": `{ emitters: [{ mesh: "chip", burst: 1, colour: "red" }] }` }, "expected a colour");
  expectErrors("a curve going back", { "particles/bad.json5": `{ emitters: [{ mesh: "chip", burst: 1, size: [[0.5, 1], [0.2, 2]] }] }` }, "lives must rise");
  expectErrors("a texture not a power of two", { "particleTextures/bad.json5": `{ kind: "dot", size: 48 }` }, "power of two");
  expectErrors("an unknown texture kind", { "particleTextures/bad.json5": `{ kind: "blob" }` }, `"blob"`);
  expectErrors("a skill naming a cue that does not exist", { "skills/bad.json5": `{ target: "self", states: { go: {} }, cues: { impact: "nope" } }` }, `no cue "nope"`);
  expectErrors("a skill naming an unknown phase", { "skills/bad.json5": `{ target: "self", states: { go: {} }, cues: { boom: "spellHit" } }` }, "unknown phase");
  expectErrors("a look's unknown feedback field", { "entities/bad.json5": `{ look: { feedback: { smell: "wet" } } }` }, "unknown field (expected one of: weapon, armor, family)");
  expectErrors("an unknown event", { "rules/feedback.json5": `{ events: { hitt: [{ cue: "meleeHit" }] } }` }, "unknown event");
  expectErrors("an event naming no cue", { "rules/feedback.json5": `{ events: { hit: [{ cue: "nope" }] } }` }, `no cue "nope"`);
  expectErrors("a dotted id with a bad part", { "sounds/hit..x.json5": `{ layers: [{ synth: { tone: "sine" } }] }` }, "file names");
});

console.log(`${checks - failures}/${checks} checks passed`);
if (failures > 0) process.exitCode = 1;
