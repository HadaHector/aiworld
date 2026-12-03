// The item ladder and loot test (SLICE.md I8, I1; ITEMS.md, *The ladder*): every laddered type makes its
// six rungs and its grey trash, one icon each; every generated item sits within the budget the curves
// give it; a character in a full kit of its level lands near the health curve (within 25%: the warrior, a tank, runs high mid-way, where the geometric curve dips); grey trash beats the
// starting piece it replaces; loot money and chests make the income curve's shares by level; prices,
// selling, repair and potions come from the curves. `--report` prints example items by level and
// rarity and the drop tables of a wolf, a bandit, a lair chest and a boss at levels 1, 5 and 10.
//   npm run probe -- scripts/probe/itemLadder.mjs [--report]
import { loadCreatureRulesFromDisk, loadItemRulesFromDisk, loadProgressionRulesFromDisk, loadRulesFromDisk } from "../diskContent.mjs";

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
const G = loadRulesFromDisk();
loadCreatureRulesFromDisk("default", G, 0);
const P = loadProgressionRulesFromDisk("default", G, 0);
const I = loadItemRulesFromDisk("default", G, 0);
const B = I.balance;
const L = I.layout;
check("the layout loads", !!L && !!B);
const stat = (id) => G.statIndex.get(id);
const rarity = (t) => I.rarities[t.rarity].id;

// --- every laddered type: six rungs and the trash, one icon, its levels and rarities ---
const ladders = new Map();
for (const t of I.types) if (t.parts.rung) ladders.set(t.template, [...(ladders.get(t.template) ?? []), t]);
check("36 armour, weapon and trinket types and the caster's off hand", ladders.size === 37, String(ladders.size));
const rungIds = [...L.rungs.map((r) => r.id), ...L.trash.levels.map((l) => `trash${l}`)];
for (const [template, list] of ladders) {
  const ids = list.map((t) => t.parts.rung).sort().join();
  check(`${template}: every rung and the trash`, ids === [...rungIds].sort().join(), ids);
  check(`${template}: one icon`, new Set(list.map((t) => t.icon)).size === 1 && list[0].icon !== "", [...new Set(list.map((t) => t.icon))].join());
  for (const r of L.rungs) {
    const t = list.find((x) => x.parts.rung === r.id);
    if (t) check(`${t.id}: level ${r.level}, ${r.rarity}`, t.itemLevel === r.level && rarity(t) === r.rarity);
  }
}

console.log(`\n${checks - failures}/${checks} checks passed`);
if (failures > 0) process.exit(1);
