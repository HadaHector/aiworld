// Builds every race's body, both sexes, bare and in each outfit (src/character, see CHARACTERS.md):
// each builds, with sound skin weights.
// npm run probe -- scripts/probe/body.mjs [raceId] [detail]
import { packSourcesFromDisk, readConfigFromDisk } from "../diskContent.mjs";
const { resolveRaces, forSex, SEXES } = await import("../../src/character/raceDef.ts");
const { buildBody } = await import("../../src/character/bodyMesh.ts");
const { resolveGear, resolveOutfits } = await import("../../src/character/gearDef.ts");

const [only, detailArg] = process.argv.slice(2);
const packs = packSourcesFromDisk(readConfigFromDisk()).sources;
const races = resolveRaces(packs);
const gear = resolveGear(packs);
const outfits = resolveOutfits(packs, gear);
// And each weapon tier (weapons/<family>.json5, gear "<family>.<tier>") held alone.
const dressings = [["bare", []], ...[...outfits.values()].map((o) => [o.id, o.gear.map((id) => gear.get(id))]), ...[...gear.keys()].filter((id) => id.includes(".")).map((id) => [id, [gear.get(id)]])];

let failures = 0;
for (const base of races.values()) for (const sex of SEXES) for (const [dressing, worn] of dressings) {
  if (only && base.id !== only) continue;
  const name = `${base.id} (${sex}, ${dressing})`;
  const body = buildBody(forSex(base, sex), { detail: Number(detailArg) || 1, gear: worn });
  let badWeights = 0;
  for (let v = 0; v < body.positions.length / 3; v++) {
    const sum = body.weights.slice(v * 4, v * 4 + 4).reduce((s, w) => s + w, 0);
    if (Math.abs(sum - 1) > 1e-4) badWeights++;
  }
  if (body.triangles === 0 || body.positions.some((x) => !Number.isFinite(x)) || badWeights > 0) {
    failures++;
    console.log(`FAIL ${name}: ${body.triangles} triangles, ${badWeights} bad weights`);
  }
}
console.log(failures ? `${failures} failures` : "all good");
process.exit(failures ? 1 : 0);
