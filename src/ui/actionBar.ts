import type { GameRules } from "../sim/rules/gameRules";
import type { ItemRules } from "../sim/rules/itemRules";
import { describeSkill, type SkillView } from "../sim/rules/skillText";
import { durationText, formulaValue } from "../sim/rules/formulaFold";
import type { EntityMirror } from "../game/entityMirror";
import type { BelongingsMirror } from "../game/belongingsMirror";
import { TELEPORT_ICON, attackIcon, hasIcon, iconFace, iconHtml, itemIcon, skillIcon, type IconSpec } from "./icons";
import { itemTooltip } from "./inventoryScreen";
import { LOCAL, type SkillDef } from "../sim/rules/skillRules";
import { BAR_COLOURS, GOLD, PANEL, SLOT, SLOT_CLASS } from "./theme";

/**
 * The action bar: twelve slots on keys 1-9, 0, - and =, each holding a spell, the attack toggle or
 * an item to use (bread). The player arranges it: drag from the spell book or the bag onto a slot,
 * drag a slot onto another to swap them, off the bar to clear it. Spells learned later go into the
 * first free slot. A saved character's layout is kept in its record (FRONTEND.md, *Saves*: the
 * `interface`); a quick game's in this browser.
 */
export type BarAction = { kind: "skill"; skill: string } | { kind: "item"; item: string } | { kind: "attack" } | { kind: "teleport" };

export interface ActionBar {
  readonly element: HTMLElement;
  /** Uses slot n (0-based): the key handler's (`byKey`), or a click on the slot. */
  press: (slot: number, byKey?: boolean) => void;
  /** The key that uses slot n, as shown on it. */
  readonly keys: readonly string[];
  /** Puts a layout kept elsewhere on the bar - a saved character's, once the server has sent it -
   *  as JSON text from `onSave`; text that is not a layout leaves the bar as it is. */
  setLayout: (json: string) => void;
  /** Fits the slots into a width (the HUD's layout pass). */
  fitWidth: (width: number) => void;
  /** Redraws cooldowns and counts - each frame. */
  update: () => void;
  dispose: () => void;
}

export interface ActionBarOptions {
  game: GameRules;
  items: ItemRules;
  mirror: EntityMirror;
  belongings: BelongingsMirror;
  ownId: () => number;
  /** Who the layout belongs to: one is kept per key, in this browser - unless `onSave` keeps it. */
  character: string;
  /** Keeps the layout somewhere else (a saved character's record), as JSON text, whenever it changes. */
  onSave?: (json: string) => void;
  cast: (skill: number) => void;
  setAttacking: (on: boolean) => void;
  /** Uses an item from a bag slot. */
  useItem: (bagSlot: number) => void;
  /** The debug teleport: to the pointer at once from a key, or aimed by the next click from the bar. */
  teleport: (byKey: boolean) => void;
  /** The selected target's id, 0 for none: a slot shows when it is out of a skill's range. */
  target?: () => number;
}

/** What a drag carries onto the bar, as JSON under this type: a BarAction. */
export const ACTION_DRAG_TYPE = "application/x-aiworld-action";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "="];

/** When the bar last took a drop: a drag that ends then was put on the bar, not let go of - the bag
 *  reads it so an item dragged onto the bar is not dropped on the ground. */
let lastTaken = -Infinity;
export const takenByBar = (): boolean => performance.now() - lastTaken < 1000;
const STORAGE = "aiworld.actionBar.";
/** Marks, in `seen`, that the bar was given the teleport. */
const TELEPORT_SEEN = "@teleport";
export const TELEPORT_TEXT = "Puts you where the pointer is: its key teleports at once, a click on the slot waits for a click on the world (Escape to cancel).";
const BAG = 0;
const EQUIPMENT = 2;

interface Saved {
  slots: (BarAction | null)[];
  /** Spells the bar has been given already: one taken off it is not put back. */
  seen: string[];
}

function el(tag: string, css: string, parent?: HTMLElement): HTMLElement {
  const e = document.createElement(tag);
  e.style.cssText = css;
  parent?.appendChild(e);
  return e;
}

const same = (a: BarAction | null, b: BarAction | null): boolean => JSON.stringify(a) === JSON.stringify(b);

export function createActionBar(parent: HTMLElement, options: ActionBarOptions): ActionBar {
  const { game, items, mirror, belongings } = options;
  const key = STORAGE + options.character;
  let saved: Saved = { slots: [{ kind: "attack" }, ...new Array(KEYS.length - 1).fill(null)], seen: [] };
  const read = (raw: string | null): boolean => {
    try {
      const parsed = raw ? (JSON.parse(raw) as Saved) : null;
      if (!parsed || !Array.isArray(parsed.slots) || !Array.isArray(parsed.seen)) return false;
      saved = { slots: KEYS.map((_, i) => parsed.slots[i] ?? null), seen: parsed.seen };
      return true;
    } catch {
      return false;
    }
  };
  if (!options.onSave) {
    try {
      read(localStorage.getItem(key));
    } catch {
      // Nothing kept, or storage closed: the default bar.
    }
  }
  const save = (): void => {
    if (options.onSave) return options.onSave(JSON.stringify(saved));
    try {
      localStorage.setItem(key, JSON.stringify(saved));
    } catch {
      // Kept for this visit only.
    }
  };

  const root = el("div", "display: flex; gap: 4px;", parent);
  let slotWidth = 56;
  const cells = KEYS.map((label, i) => {
    const cell = el("div", `position: relative; width: ${slotWidth}px; height: ${slotWidth}px; ${SLOT} cursor: pointer; overflow: hidden; text-align: center; font: 11px/1.2 system-ui, sans-serif; user-select: none;`, root);
    cell.className = SLOT_CLASS;
    cell.draggable = true;
    const icon = el("div", "position: absolute; inset: 2px;", cell);
    el("div", `position: absolute; left: 4px; top: 2px; font: 700 10px/1 system-ui, sans-serif; color: ${GOLD}; text-shadow: 0 1px 1px #000; z-index: 2;`, cell).textContent = label;
    const name = el("div", "position: absolute; left: 3px; right: 3px; top: 15px; font-size: 10px; line-height: 1.15; text-shadow: 0 1px 2px #000;", cell);
    const count = el("div", "position: absolute; right: 3px; bottom: 2px; font: 700 10px/1 system-ui, sans-serif; color: #fff; text-shadow: 0 1px 1px #000; z-index: 2;", cell);
    // Tinted red while the target is out of range, blue while the cost cannot be paid.
    const tint = el("div", "position: absolute; inset: 0; pointer-events: none; display: none; z-index: 1;", cell);
    const cool = el("div", `position: absolute; left: 0; right: 0; bottom: 0; height: 0; background: rgba(0, 0, 0, 0.66); display: flex; align-items: center; justify-content: center; font: 700 15px system-ui, sans-serif; color: ${GOLD}; text-shadow: 0 1px 2px #000;`, cell);
    cell.addEventListener("mouseenter", () => showTip(i));
    cell.addEventListener("mouseleave", () => (tip.style.display = "none"));
    cell.addEventListener("dragstart", () => (tip.style.display = "none"));
    cell.addEventListener("click", () => press(i, false));
    // Dragging: a slot onto another swaps them; off the bar clears it.
    cell.addEventListener("dragstart", (e) => {
      const action = saved.slots[i];
      if (!action) return e.preventDefault();
      e.dataTransfer?.setData(ACTION_DRAG_TYPE, JSON.stringify(action));
      e.dataTransfer?.setData("text/x-aiworld-bar-slot", String(i));
      dragFrom = i;
      dropped = false;
    });
    cell.addEventListener("dragend", () => {
      if (dragFrom === i && !dropped) set(i, null);
      dragFrom = -1;
    });
    cell.addEventListener("dragover", (e) => {
      if (!e.dataTransfer?.types.includes(ACTION_DRAG_TYPE)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    });
    cell.addEventListener("drop", (e) => {
      const raw = e.dataTransfer?.getData(ACTION_DRAG_TYPE);
      if (!raw) return;
      e.preventDefault();
      lastTaken = performance.now();
      const action = JSON.parse(raw) as BarAction;
      if (dragFrom >= 0) {
        // From another slot of the bar: swap.
        dropped = true;
        const other = saved.slots[i];
        saved.slots[dragFrom] = other;
        saved.slots[i] = action;
        save();
        draw();
      } else set(i, action);
    });
    return { cell, icon, name, count, cool, tint };
  });
  let dragFrom = -1;
  let dropped = false;

  function set(i: number, action: BarAction | null): void {
    // An action is on the bar once: dropping it elsewhere moves it.
    if (action) saved.slots = saved.slots.map((a, k) => (k !== i && same(a, action) ? null : a));
    saved.slots[i] = action;
    if (action?.kind === "skill" && !saved.seen.includes(action.skill)) saved.seen.push(action.skill);
    save();
    draw();
  }

  /** The bag slot holding an item type, or -1. */
  const bagSlotOf = (type: string): number => belongings.containers[BAG]?.findIndex((s) => s?.type === type) ?? -1;
  const bagCount = (type: string): number => (belongings.containers[BAG] ?? []).reduce((n, s) => n + (s?.type === type ? s.count : 0), 0);

  function press(i: number, byKey = false): void {
    const action = saved.slots[i];
    if (!action) return;
    if (action.kind === "teleport") options.teleport(byKey);
    else if (action.kind === "attack") options.setAttacking(!mirror.own.attacking);
    else if (action.kind === "skill") {
      const skill = game.skillIndex.get(action.skill);
      if (skill !== undefined && mirror.own.spells.some((s) => s.skill === skill)) options.cast(skill);
    } else {
      const slot = bagSlotOf(action.item);
      if (slot >= 0) options.useItem(slot);
    }
  }

  const escape = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  /** A tooltip for something that is not an item: its icon and name, then what it says. */
  function describe(spec: IconSpec, name: string, color: string, lines: string[], cost = "", cooldown = ""): string {
    const corner = [cost, cooldown ? `<span style="color:#ccc;">${escape(cooldown)}</span>` : ""].filter(Boolean).join("<br>");
    const head = `<div style="display:flex; gap:8px; align-items:center; margin-bottom:4px;">${iconHtml(spec, 36)}<b style="color:${color}; font-size:13px;">${escape(name)}</b>${corner ? `<span style="margin-left:auto; align-self:flex-start; padding-left:10px; text-align:right;">${corner}</span>` : ""}</div>`;
    return head + lines.map((line) => `<div>${escape(line)}</div>`).join("");
  }

  /** What casting a skill costs, as coloured text for the tooltip's corner: each cost at the rank the character knows it. */
  function costText(skill: SkillDef): string {
    const rank = mirror.own.spells.find((s) => s.skill === skill.index)?.level ?? 1;
    return skill.cost
      .map((c) => {
        const resource = game.resources[c.resource];
        // A cost that reads only the rank is worked out; one that reads stats stays out of the corner (the text has it).
        const amount = c.amount.constant ?? (c.amount.reads.every((r) => r === LOCAL.level) ? c.amount.run(Float64Array.of(rank)) : null);
        return amount === null ? "" : `<b style="color:${BAR_COLOURS[resource.id] ?? "#9cf"};">${Math.round(amount)} ${escape(resource.name)}</b>`;
      })
      .filter(Boolean)
      .join(", ");
  }

  /** A skill's cooldown for the tooltip's corner, "8 s cooldown" - worked out for the character; "" for none. */
  function cooldownText(skill: SkillDef, view: SkillView): string {
    const n = skill.cooldown.constant ?? formulaValue(skill.cooldown.source, (name) => (name === "level" ? view.rank : name.startsWith("caster.") ? view.stat(game.statIndex.get(name.slice(7)) ?? -1) : undefined));
    return n !== undefined && n > 0 ? `${durationText(n)} cooldown` : "";
  }

  /** What a slot says about its action, on hover: an item's own tooltip, or a skill's icon, name and description. */
  function tooltip(action: BarAction): string {
    if (action.kind === "attack") return describe(iconOf(action), "Attack", GOLD, ["Swing at your target with your weapon until you stop or it dies. Press again to stop."]);
    if (action.kind === "teleport") return describe(iconOf(action), "Teleport (debug)", GOLD, [TELEPORT_TEXT]);
    if (action.kind === "skill") {
      const skill = game.skills[game.skillIndex.get(action.skill) ?? -1];
      if (!skill) return escape(action.skill);
      const rank = mirror.own.spells.find((s) => s.skill === skill.index)?.level ?? 1;
      const view = { rank, stat: (index: number) => mirror.entities.get(options.ownId())?.stats.get(index) };
      return describe(iconOf(action), skill.name, GOLD, describeSkill(game, skill, view), costText(skill), cooldownText(skill, view));
    }
    const type = items.types[items.typeIndex.get(action.item) ?? -1];
    if (!type) return escape(action.item);
    const slot = bagSlotOf(action.item);
    const held = slot >= 0 ? belongings.containers[BAG]?.[slot] : null;
    return itemTooltip(game, items, held ?? { id: 0, type: action.item, roll: 0, count: 1, durability: type.durability }, { unrolled: !held }) + `<br><span style="color:#6c6">Use it from your bag.</span>`;
  }

  const tip = el("div", `position: fixed; z-index: 960; padding: 6px 8px; max-width: 280px; pointer-events: none; display: none; ${PANEL}`, document.body);
  const HINT = `<div style="margin-top:6px; color:#8a8070; font-size:10px;">Drag to move it, or off the bar to clear the slot.</div>`;
  const EMPTY = `Empty: drag a spell from the spell book (L) or an item from your bag here.`;
  function showTip(i: number): void {
    const action = saved.slots[i];
    tip.innerHTML = action ? tooltip(action) + HINT : EMPTY;
    tip.style.display = "";
    const r = cells[i].cell.getBoundingClientRect();
    tip.style.left = `${Math.max(8, Math.min(window.innerWidth - tip.offsetWidth - 8, r.left + r.width / 2 - tip.offsetWidth / 2))}px`;
    tip.style.top = `${Math.max(8, r.top - tip.offsetHeight - 8)}px`;
  }

  /** What to draw on a slot. */
  function iconOf(action: BarAction): IconSpec {
    if (action.kind === "attack") return attackIcon(game.skills[game.skillIndex.get("autoAttack") ?? -1], items, belongings.containers[EQUIPMENT]);
    if (action.kind === "teleport") return TELEPORT_ICON;
    if (action.kind === "skill") return skillIcon(game.skills[game.skillIndex.get(action.skill) ?? -1]);
    const type = items.types[items.typeIndex.get(action.item) ?? -1];
    return itemIcon(type, type ? items.rarities[type.rarity].color : "#f0f");
  }

  function draw(): void {
    saved.slots.forEach((action, i) => {
      const c = cells[i];
      // The icon, and - over a placeholder, drawn faint - the name.
      c.icon.innerHTML = "";
      const spec = action ? iconOf(action) : null;
      if (spec) iconFace(c.icon, spec, hasIcon(spec.name) ? "" : "opacity: 0.4;");
      if (!action) c.name.textContent = "";
      else if (action.kind === "attack") c.name.textContent = "Attack";
      else if (action.kind === "teleport") c.name.textContent = "Teleport";
      else if (action.kind === "skill") c.name.textContent = game.skills[game.skillIndex.get(action.skill) ?? -1]?.name ?? "?";
      else {
        const type = items.types[items.typeIndex.get(action.item) ?? -1];
        c.name.textContent = type?.name ?? "?";
        c.name.style.color = type ? items.rarities[type.rarity].color : "";
      }
      if (action?.kind !== "item") c.name.style.color = "";
      // A real icon says what it is; the tooltip has the name.
      if (spec && hasIcon(spec.name)) c.name.textContent = "";
      c.cell.style.opacity = action ? "1" : "0.55";
    });
  }

  /** Spells learned since the bar last looked go into the first free slots. */
  let lastSpells = "";
  function placeNew(): void {
    // The debug teleport is given once, in the last free slot.
    if (!saved.seen.includes(TELEPORT_SEEN)) {
      saved.seen.push(TELEPORT_SEEN);
      const free = saved.slots.lastIndexOf(null);
      if (free >= 0 && !saved.slots.some((a) => a?.kind === "teleport")) saved.slots[free] = { kind: "teleport" };
      save();
      draw();
    }
    const known = mirror.own.spells.filter((s) => !game.skills[s.skill]?.passive).map((s) => game.skills[s.skill].id);
    const signature = known.join(",");
    if (signature === lastSpells) return;
    lastSpells = signature;
    let changed = false;
    for (const id of known) {
      if (saved.seen.includes(id)) continue;
      saved.seen.push(id);
      changed = true;
      if (saved.slots.some((a) => a?.kind === "skill" && a.skill === id)) continue;
      const free = saved.slots.indexOf(null);
      if (free >= 0) saved.slots[free] = { kind: "skill", skill: id };
    }
    if (changed) {
      save();
      draw();
    }
  }

  /** What a skill's formulas read, as the own character has it: the rank and its own stats. */
  function knownFor(rank: number): (name: string) => number | undefined {
    const own = mirror.entities.get(options.ownId());
    return (name) => (name === "level" ? rank : name.startsWith("caster.") ? own?.stats.get(game.statIndex.get(name.slice(7)) ?? -1) : undefined);
  }

  /** Whether the selected target is beyond a skill's range, measured as the server does: centre to
   *  centre less both radii, with the rules' leeway. False with no target, or one the skill is not cast at. */
  function outOfRange(skill: SkillDef, known: (name: string) => number | undefined): boolean {
    if (skill.target !== "enemy" && skill.target !== "ally") return false;
    const id = options.target?.() ?? 0;
    const own = mirror.entities.get(options.ownId());
    const target = id && id !== options.ownId() ? mirror.entities.get(id) : undefined;
    if (!own || !target || !skill.range) return false;
    const hostile = target.template?.hostility === "hostile" || target.template?.hostility === "neutral";
    if ((skill.target === "enemy") !== hostile) return false;
    const range = skill.range.constant ?? formulaValue(skill.range.source, known);
    if (range === undefined) return false;
    const radius = (e: typeof own): number => e.template?.look.radius ?? 0.5;
    const gap = Math.hypot(own.x - target.x, own.y - target.y, own.z - target.z) - radius(own) - radius(target);
    return gap > range + game.combat.rangeLeeway;
  }

  function update(): void {
    placeNew();
    const now = mirror.serverTime();
    const own = mirror.own;
    const ownEntity = mirror.entities.get(options.ownId());
    saved.slots.forEach((action, i) => {
      const c = cells[i];
      let left = 0;
      let usable = true;
      let lit = false;
      let count = "";
      let far = false;
      let poor = false;
      if (action?.kind === "skill") {
        const skill = game.skillIndex.get(action.skill) ?? -1;
        const def = game.skills[skill];
        const spell = own.spells.find((s) => s.skill === skill);
        if (!spell || !def) usable = false;
        else {
          const gcd = def.gcd !== "none" ? own.gcdUntil : 0;
          left = Math.max(spell.ready, gcd) - now;
          const known = knownFor(spell.level);
          // Blue when the cost cannot be paid - from what the mirror has of the own resources.
          poor = def.cost.some((cost) => {
            const amount = cost.amount.constant ?? formulaValue(cost.amount.source, known);
            return amount !== undefined && (ownEntity?.resources.get(cost.resource)?.current ?? 0) < amount;
          });
          far = outOfRange(def, known);
        }
      } else if (action?.kind === "attack") {
        lit = own.attacking;
        const attack = game.skills[game.skillIndex.get("autoAttack") ?? -1];
        far = !!attack && outOfRange(attack, knownFor(1));
      }
      else if (action?.kind === "item") {
        const n = bagCount(action.item);
        usable = n > 0;
        count = String(n);
      }
      if (action) c.cell.style.opacity = usable ? "1" : "0.5";
      const tint = !action ? "" : far ? "rgba(200, 30, 20, 0.45)" : poor ? "rgba(30, 60, 200, 0.5)" : "";
      if (c.tint.style.background !== tint) {
        c.tint.style.background = tint;
        c.tint.style.display = tint ? "" : "none";
      }
      c.cell.style.boxShadow = lit ? "0 0 0 1px #000, 0 0 10px rgba(240, 201, 121, 0.7), inset 0 0 12px rgba(240, 201, 121, 0.35)" : "";
      c.cell.style.borderColor = lit ? GOLD : "";
      if (c.count.textContent !== count) c.count.textContent = count;
      if (left > 0.05) {
        c.cool.style.height = "100%";
        const label = left > 1.6 ? left.toFixed(0) : "";
        if (c.cool.textContent !== label) c.cool.textContent = label;
      } else if (c.cool.style.height !== "0px") {
        c.cool.style.height = "0";
        c.cool.textContent = "";
      }
    });
  }

  draw();
  // The attack slot shows the weapon in hand: redrawn when that changes.
  let weapon = "";
  const stopWeapon = belongings.onChange(() => {
    const main = items.slotIndex.get("mainHand");
    const now = main === undefined ? "" : (belongings.containers[EQUIPMENT]?.[main]?.type ?? "");
    if (now === weapon) return;
    weapon = now;
    draw();
  });
  return {
    element: root,
    keys: KEYS,
    press,
    setLayout(json) {
      if (read(json)) draw();
    },
    fitWidth(width) {
      // Twelve slots and their gaps within the width, from 56 px down to 34.
      const fit = Math.max(34, Math.min(56, Math.floor((width - (KEYS.length - 1) * 4) / KEYS.length)));
      if (fit === slotWidth) return;
      slotWidth = fit;
      for (const c of cells) {
        c.cell.style.width = `${fit}px`;
        c.cell.style.height = `${fit}px`;
      }
    },
    update,
    dispose: () => {
      stopWeapon();
      tip.remove();
      root.remove();
    },
  };
}
