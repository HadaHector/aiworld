// Every item type, quest item look and story item (a quest part's itemIcon) whose icon names nothing in the
// loaded icon sets (icons-generated, icons-craftpix): what still wants a prompt in assets_work/comfyUI/icons.json
// (ICONS.md). Run: node --experimental-strip-types --import ./scripts/probe/hook.mjs scripts/icons/missingIcons.mjs
import { readFileSync } from "node:fs";
import JSON5 from "json5";
import { loadItemRulesFromDisk, loadRulesFromDisk } from "../diskContent.mjs";

const known = new Set();
for (const f of ["public/packs/icons-generated/icons/generated.json5", "public/packs/icons-craftpix/icons/craftpix.json5"]) {
  for (const name of Object.keys(JSON5.parse(readFileSync(f, "utf8")).icons)) known.add(name);
}
const out = new Map();
for (const config of ["vale", "default"]) {
  const rules = loadRulesFromDisk(config);
  const items = loadItemRulesFromDisk(config, rules, 1338);
  for (const t of items.types) {
    if (t.icon && known.has(t.icon)) continue;
    out.set(t.id, { id: t.id, name: t.name, icon: t.icon, kind: t.kind, rarity: items.rarities[t.rarity].id, template: t.template, quest: !!t.quest });
  }
  for (const [type, look] of Object.entries(rules.quests.itemLooks)) for (const icon of look.icons) if (!known.has(icon)) out.set(`look:${type}:${icon}`, { id: `look:${type}`, icon });
  const owners = [...rules.quests.plots.flatMap((p) => p.quests.map((q) => ({ id: `plot:${p.id}`, q }))), ...[...rules.quests.segments.values()].map((s) => ({ id: `segment:${s.id}`, q: s.quest }))];
  for (const { id, q } of owners) for (const ref of q.parts) if (ref.itemIcon && !known.has(ref.itemIcon)) out.set(`ref:${ref.itemIcon}`, { id, icon: ref.itemIcon });
}
for (const v of out.values()) console.log(JSON.stringify(v));
console.log(out.size, "missing;", known.size, "icons known");
