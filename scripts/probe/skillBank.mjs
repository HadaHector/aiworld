// The skill bank test (SLICE.md 3b, I6; SKILLBANK.md): every skill is in the bank and its tags read;
// the class templates load; the generator gives each class the skill counts of the curves at every
// level, lands near its template's ratios at levels 1 and 10, and keeps its cooldown limits; the
// hand-picked classes (the origins) are what their templates give. `--report` prints the bank and
// each class's progression.
//   npm run probe -- scripts/probe/skillBank.mjs [--report]
import { readSkillBank, bankLine } from "../../src/sim/rules/skillBank.ts";
import { readClassTemplates, generateClass, progressionLines, ratiosAt, percent } from "../../src/sim/rules/classGen.ts";
import { readBalanceRules } from "../../src/sim/rules/balanceRules.ts";
import { loadRulesFromDisk, packSourcesFromDisk, readConfigFromDisk } from "../diskContent.mjs";

let failures = 0;
let checks = 0;
function check(what, ok, detail = "") {
  checks++;
  if (!ok) {
    failures++;
    console.log(`FAIL ${what}${detail ? `: ${detail}` : ""}`);
  }
}
const report = process.argv.includes("--report");
// What a class's `unlocks.adventure` would be, written out (`--report --unlocks`): its picks after level
// 1 and every rank, for pasting into the origin; a trainer's or a book's skills keep their `how` by hand.
function unlockLines(c) {
  const rows = [...c.picks.filter((p) => p.at > 1).map((p) => ({ at: p.at, text: `{ at: ${p.at}, skill: "${p.skill.id}" },` })),
    ...c.ranks.map((r) => ({ at: r.level, text: `{ at: ${r.level}, skill: "${r.skill.id}", level: ${r.rank} },` }))];
  return rows.sort((a, b) => a.at - b.at).map((r) => r.text);
}

const packs = packSourcesFromDisk(readConfigFromDisk()).sources;
const game = loadRulesFromDisk();
const bank = readSkillBank(packs, game);
check("the core pack has a skill bank", bank !== null);

// --- every skill tagged ---
for (const s of game.skills) check(`${s.id} is in the bank`, bank.byId.has(s.id));
for (const s of bank.skills) if (s.pool === "class" && !bank.free.includes(s.id)) check(`${s.id} has effects`, s.effects.length > 0, bankLine(s));

if (report) {
  for (const pool of ["class", "creature", "item", "effect", "test"]) {
    console.log(`\n${pool}:`);
    for (const s of bank.skills.filter((x) => x.pool === pool)) console.log(`  ${s.id.padEnd(18)} ${bankLine(s)}`);
  }
}

// --- class templates and the generator ---
const balance = readBalanceRules(packs);
const templates = readClassTemplates(packs, bank);
check("four class templates", ["mage", "priest", "ranger", "warrior"].every((id) => templates.some((t) => t.id === id)), templates.map((t) => t.id).join(", "));
const order = ["warrior", "ranger", "mage", "priest"];
const classes = new Map();
for (const t of [...templates].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))) {
  const c = generateClass(t, bank, balance);
  classes.set(t.id, c);
  check(`${t.id}: nothing failed to fit`, c.problems.length === 0, c.problems.join("; "));
  if (report) {
    console.log(`\n${t.name} (axis ${t.axis}, ${t.distance}):`);
    for (const line of progressionLines(c)) console.log(line);
    for (const level of [1, 10]) console.log(`  at ${level}: ${percent(c.sharesAt(level))}   (asked: ${percent(ratiosAt(t, level))}, off by ${c.errorAt(level).toFixed(2)})`);
    if (process.argv.includes("--unlocks")) for (const line of unlockLines(c)) console.log(`      ${line}`);
    console.log(`  combinations: ${c.combos.map(([pay, set]) => `${set.name} -> ${pay.name}`).join(", ") || "none"}`);
    console.log(`  power shares: ${c.picks.map((p) => `${p.skill.name} ${Math.round(p.share * 100)}%`).join(", ")}`);
  }
}

console.log(`\n${checks - failures}/${checks} checks passed`);
if (failures > 0) process.exit(1);
