import { wearRefusal, type WearRights } from "../sim/items/wear";
import { ACTION_DRAG_TYPE, takenByBar } from "./actionBar";
import { iconFace, iconHtml, itemIcon } from "./icons";
import { lookedIcon, questItemLook } from "./questItemLook";
import { BUTTON_CLASS, DIM, GOLD, HEADING, PANEL, SLOT, SLOT_CLASS, windowHead } from "./theme";
import type { GameRules } from "../sim/rules/gameRules";
import { formatMoney, itemStats, type ItemRules, type ItemTypeDef } from "../sim/rules/itemRules";
import { requirementLines } from "../sim/rules/requirements";
import type { ClientMessage, ItemState } from "../sim/protocol";
import type { BelongingsMirror } from "../game/belongingsMirror";

/** Containers, as the messages number them. */
const BAG = 0;
const BANK = 1;
const EQUIPMENT = 2;
/** `lootTake`'s slot for everything. */
const TAKE_ALL = 0xffff;

export interface InventoryOptions {
  game: GameRules;
  items: ItemRules;
  mirror: BelongingsMirror;
  send: (message: ClientMessage) => void;
  /** The vendor whose shop is open, 0 for none: a right-click on a bag item sells it there. */
  shop?: () => number;
}

export interface InventoryScreen {
  /** Its element, for a HUD region to take (ui/hud.ts). */
  readonly element: HTMLElement;
  readonly visible: boolean;
  toggle: () => void;
  setVisible: (on: boolean) => void;
  dispose: () => void;
}

/** An empty cell: the slot's dark inset square, a little smaller. */
const CELL_STYLE = `${SLOT} border-color: #4d3f26;`;
const CELL = 38;

const REFUSAL_TEXT: Record<string, string> = {
  cannot: "That cannot be done.",
  empty: "There is nothing there.",
  slot: "That does not go there.",
  requires: "You cannot wear that yet.",
  untrained: "You do not know how to use that.",
  bagFull: "Your bag is full.",
  range: "That is too far away.",
  quest: "Quest items cannot be dropped.",
  unique: "You already have one of those.",
  bank: "The bank is only reached at a strongbox.",
  dead: "Not while dead.",
  money: "You cannot afford that.",
  nothing: "Nothing needs doing.",
};

/** What the server's refusal means, in words: for an item that asks too much, what it asks that the character lacks. */
export function refusalText(game: GameRules, items: ItemRules, refused: { reason: string; item?: string }): string {
  const type = refused.item === undefined ? undefined : items.types[items.typeIndex.get(refused.item) ?? -1];
  if (refused.reason === "requires" && type) {
    const missing = itemRequirements(game, type).filter((r) => !r.met).map((r) => r.text);
    return `You cannot wear ${type.name} yet${missing.length > 0 ? `: it needs ${missing.join(" and ")}` : ""}.`;
  }
  return REFUSAL_TEXT[refused.reason] ?? refused.reason;
}

function el(tag: string, css: string, parent?: HTMLElement): HTMLElement {
  const e = document.createElement(tag);
  e.style.cssText = css;
  parent?.appendChild(e);
  return e;
}

/** What the game knows of the own character that a tooltip shows against an item's requirements (set by the session). */
export interface TooltipContext {
  /** A stat of the own character by its id, or undefined. */
  stat: (id: string) => number | undefined;
  /** For a book's skill id: who may read it, and whether the own character may now. Null for none. */
  book: (skill: string) => { text: string; met: boolean } | null;
  /** What the own character wears in an equipment slot, for comparing an item with it. */
  worn?: (slot: number) => ItemState | null;
  /** What the own character may equip (ITEMS.md, *Who may wear what*), or null before it is known. */
  wear?: () => WearRights | null;
}
let tooltipContext: TooltipContext | null = null;
export function setTooltipContext(context: TooltipContext | null): void {
  tooltipContext = context;
}

/** What an item asks of whoever wears it, line by line, with whether the own character has it. */
export function itemRequirements(game: GameRules, type: ItemTypeDef): { text: string; met: boolean }[] {
  if (!type.requires) return [];
  const names = Object.fromEntries(game.stats.map((s) => [s.id, s.name]));
  return requirementLines(type.requires.source, { itemLevel: type.itemLevel }, (id) => tooltipContext?.stat(id), names);
}

/** An item's tooltip: its name in its rarity's colour, what it is, its rolled stats and how well
 *  they rolled, its durability and value - all worked out from its type and roll. `unrolled` is for
 *  an item not yet made (a shop's stock): stats show as their ranges, with no roll. `price` is a line
 *  that replaces the value - what a shop would charge or pay. */
/** The armour types a ladder line may be (ITEMS.md, *The ladder*): shown in an armour piece's tooltip. */

/** An item's armour type ("Leather"), or "" for none (ITEMS.md, *Who may wear what*). */
export function armourType(type: ItemTypeDef): string {
  return type.armourType ? type.armourType.charAt(0).toUpperCase() + type.armourType.slice(1) : "";
}

export interface ItemTooltipOptions {
  /** An item not yet made (a shop's stock, a reward): stats as their ranges. */
  unrolled?: boolean;
  /** A line in place of its value: what a shop charges or pays. */
  price?: string;
  /** Beside it, what the own character wears where it would go, and what changes if it is worn. */
  compare?: boolean;
}

/** The stats an item gives, by stat and modifier kind; an unrolled one at the middle of its ranges. */
function statTotals(items: ItemRules, state: ItemState | null, unrolled: boolean, into = new Map<string, number>(), sign = 1): Map<string, number> {
  const type = state && items.types[items.typeIndex.get(state.type) ?? -1];
  if (!type || (type.durability > 0 && state.durability === 0 && !unrolled)) return into;
  const values = itemStats(type, state.roll);
  type.stats.forEach((s, i) => {
    const v = unrolled ? (s.whole ? Math.round((s.min + s.max) / 2) : (s.min + s.max) / 2) : values[i];
    const key = `${s.stat}:${s.kind}`;
    into.set(key, (into.get(key) ?? 0) + sign * v);
  });
  return into;
}

/** What the own character wears that an item would take the place of: the slot it would go in (an
 *  empty one of its slots first) and the slots it would fill besides. */
function replaced(items: ItemRules, type: ItemTypeDef): ItemState[] {
  const worn = tooltipContext?.worn;
  if (!worn || type.slots.length === 0) return [];
  const slot = type.slots.find((s) => !worn(s)) ?? type.slots[0];
  const out: ItemState[] = [];
  for (const s of [slot, ...type.fills]) {
    const state = worn(s);
    if (state && !out.includes(state)) out.push(state);
  }
  // What it goes in may be filled by a two-handed weapon worn in another slot.
  for (const s of items.slots) {
    const state = worn(s.index);
    const other = state && items.types[items.typeIndex.get(state.type) ?? -1];
    if (state && other && other.fills.includes(slot) && !out.includes(state)) out.push(state);
  }
  return out;
}

/** The stat changes of wearing an item in place of what is worn, as coloured lines - "+3 Stamina" in green. */
function differenceLines(game: GameRules, items: ItemRules, state: ItemState, worn: ItemState[], unrolled: boolean): string[] {
  const totals = statTotals(items, state, unrolled);
  for (const w of worn) statTotals(items, w, false, totals, -1);
  const lines: string[] = [];
  for (const stat of game.stats) {
    for (const kind of game.modifierKinds) {
      const v = totals.get(`${stat.index}:${kind.index}`);
      if (!v || Math.abs(v) < 0.05) continue;
      const shown = Number.isInteger(v) ? String(v) : v.toFixed(1);
      const unit = kind.id === "percent" ? "%" : kind.id === "multiplier" ? "×" : "";
      lines.push(`<span style="color:${v > 0 ? "#5d5" : "#f66"}">${v > 0 ? "+" : ""}${shown}${unit} ${stat.name}</span>`);
    }
  }
  return lines;
}

/** An item's tooltip, and beside it - with `compare`, for an item that is worn - what the own
 *  character wears where it would go, with the changes wearing it would make. */
export function itemTooltip(game: GameRules, items: ItemRules, state: ItemState, options: ItemTooltipOptions = {}): string {
  const own = itemTooltipAlone(game, items, state, options);
  const type = items.types[items.typeIndex.get(state.type) ?? -1];
  if (!options.compare || !type || type.slots.length === 0 || !tooltipContext?.worn) return own;
  const worn = replaced(items, type);
  const changes = differenceLines(game, items, state, worn, !!options.unrolled);
  const change = `<div style="margin-top:6px; padding-top:4px; border-top:1px solid #4d3f26;"><span style="color:#aaa">If you wear it:</span><br>${changes.length ? changes.join("<br>") : `<span style="color:#888">No change in stats.</span>`}</div>`;
  const column = (html: string): string => `<div style="width:230px; flex:none;">${html}</div>`;
  const equipped = worn.map((w) => `<div style="color:#888; font-size:10px; margin-bottom:2px;">Equipped</div>${itemTooltipAlone(game, items, w, {})}`).join(`<div style="height:8px;"></div>`);
  return `<div style="display:flex; gap:10px; align-items:flex-start;">${column(own + change)}${equipped ? `<div style="width:230px; flex:none; padding-left:10px; border-left:1px solid #4d3f26;">${equipped}</div>` : ""}</div>`;
}

function itemTooltipAlone(game: GameRules, items: ItemRules, state: ItemState, { unrolled = false, price = "" }: ItemTooltipOptions = {}): string {
  const index = items.typeIndex.get(state.type);
  if (index === undefined) return `<b>${state.type}</b><br><i>not in these packs</i>`;
  const type = items.types[index];
  const rarity = items.rarities[type.rarity];
  // A quest item is named for its quest line ("Letter for Thilsell"), and drawn with its own icon or tint.
  const look = type.quest ? questItemLook(state) : null;
  const head = [`<b style="color:${rarity.color}">${look?.name ?? type.name}</b>${state.count > 1 ? ` x${state.count}` : ""}`];
  const armour = armourType(type);
  const family = type.family ? type.family.charAt(0).toUpperCase() + type.family.slice(1) : "";
  head.push(`<span style="color:#aaa">${rarity.name} ${armour ? `${armour} armour` : family || type.kind}${type.slots.length ? ` · ${type.slots.map((s) => items.slots[s].name).join(" or ")}` : ""}${type.fills.length ? " · two-handed" : ""}</span>`);
  // What the own character may not equip is marked, and still shown (a shop's, a loot's).
  const rights = type.slots.length > 0 ? tooltipContext?.wear?.() : null;
  const cannot = rights ? wearRefusal(items, type, rights) : "";
  if (cannot) head.push(`<span style="color:#ff6a5a">${cannot === "armour" ? `Cannot wear ${armour} armour` : `Cannot use: ${family}`}</span>`);
  const lines = [`<div style="display:flex; gap:8px; align-items:center;">${iconHtml(lookedIcon(itemIcon(type, rarity.color), look), 36)}<div>${head.join("<br>")}</div></div>`];
  const values = itemStats(type, state.roll);
  // Its stats as they are: never the ranges a roll is drawn from, nor how well it rolled (owner,
  // 2026-12-01). One not yet made (a quest's reward) shows the middle of each range.
  type.stats.forEach((s, i) => {
    const v = unrolled ? (s.whole ? Math.round((s.min + s.max) / 2) : Math.round(((s.min + s.max) / 2) * 10) / 10) : values[i];
    if (v === 0) return;
    const kind = game.modifierKinds[s.kind].id;
    lines.push(`${v > 0 ? "+" : ""}${v}${kind === "percent" ? "%" : ""} ${game.stats[s.stat].name}`);
  });
  // Durability only when it matters: an item that is worn down, never one not yet made.
  if (type.durability > 0 && !unrolled && state.durability < type.durability) lines.push(`<span style="color:${state.durability === 0 ? "#e55" : "#ccc"}">Durability ${state.durability} / ${type.durability}${state.durability === 0 ? " - broken" : ""}</span>`);
  if (type.itemLevel > 1) lines.push(`<span style="color:#aaa">Item level ${type.itemLevel}</span>`);
  if (type.requires) for (const r of itemRequirements(game, type)) lines.push(`<span style="color:${r.met ? "#aaa" : "#ff6a5a"}">Requires ${r.text}</span>`);
  if (type.use) {
    const skill = game.skills[game.skillIndex.get(type.use.skill) ?? -1];
    lines.push(`<span style="color:#6c6">Use: ${skill?.name ?? type.use.skill}</span>`);
    const book = type.kind === "book" ? tooltipContext?.book(type.use.skill) : null;
    if (book) lines.push(`<span style="color:${book.met ? "#aaa" : "#ff6a5a"}">Can be learned by: ${book.text}</span>`);
  }
  if (type.equip) lines.push(`<span style="color:#6c6">Equip: ${type.equip.skill}</span>`);
  if (look?.text) lines.push(`<span style="color:#d8ceb6; font-style:italic;">"${look.text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>")}"</span>`);
  if (type.quest) lines.push(`<span style="color:#fd6">Quest item${look ? ` · ${look.quest}` : ""}</span>`);
  if (price) lines.push(`<span style="color:#cb8">${price}</span>`);
  else if (type.value > 0) lines.push(`<span style="color:#cb8">${formatMoney(items.currencies[items.main], type.value)}</span>`);
  return lines.join("<br>");
}

/** Puts a tooltip by the pointer, kept on screen: to its right and above it where there is room. */
export function placeTip(tip: HTMLElement, x: number, y: number): void {
  tip.style.display = "";
  const w = tip.offsetWidth;
  const h = tip.offsetHeight;
  const left = x + 14 + w > window.innerWidth - 8 ? x - 14 - w : x + 14;
  tip.style.left = `${Math.max(8, left)}px`;
  tip.style.top = `${Math.max(8, Math.min(window.innerHeight - h - 8, y - h - 8))}px`;
}

/** A slot's face: the item's icon (or a placeholder for its kind) on a square tinted in the rarity's colour, and a count. */
export function drawItem(cell: HTMLElement, items: ItemRules, state: ItemState | null, label = ""): void {
  cell.innerHTML = "";
  if (!state) {
    if (label) el("div", `position:absolute; inset:0; display:flex; align-items:center; justify-content:center; color:${DIM}; opacity: 0.55; font-size:9px; text-align:center;`, cell).textContent = label;
    cell.style.borderColor = "#4d3f26";
    return;
  }
  const index = items.typeIndex.get(state.type);
  const type = index === undefined ? null : items.types[index];
  const color = type ? items.rarities[type.rarity].color : "#f0f";
  cell.style.borderColor = color;
  const face = el("div", `position:absolute; inset:3px; border-radius:3px; background:${color}22;`, cell);
  iconFace(face, lookedIcon(itemIcon(type, color), type?.quest ? questItemLook(state) : null));
  if (type && type.durability > 0 && state.durability === 0) face.style.background = "#a0202066";
  if (state.count > 1) el("div", "position:absolute; right:3px; bottom:1px; font-size:11px; color:#fff; text-shadow:0 1px 1px #000;", cell).textContent = String(state.count);
}

/**
 * The inventory screen (see ITEMS.md, *The client*), toggled with B: the equipment slots, the bag,
 * the bank beside them at a strongbox, and the wallet. Drag an item onto a slot to move it there;
 * double-click to put it on, take it off or use it; drag it out of the screen to drop it.
 */
export function createInventoryScreen({ game, items, mirror, send, shop }: InventoryOptions): InventoryScreen {
  const root = el("div", `position: fixed; right: 16px; bottom: 120px; z-index: 950; padding: 10px; display: none; ${PANEL} user-select: none;`, document.body);
  root.addEventListener("contextmenu", (e) => e.preventDefault());
  windowHead(root, "Inventory", () => setVisible(false));
  const columns = el("div", "display: flex; gap: 12px; align-items: flex-start;", root);
  const equipment = el("div", "display: grid; grid-template-columns: repeat(2, auto); gap: 4px;", columns);
  const right = el("div", "display:flex; flex-direction:column; gap:8px;", columns);
  const bag = el("div", `display: grid; grid-template-columns: repeat(5, ${CELL}px); gap: 4px;`, right);
  const bankBox = el("div", "display:none;", right);
  el("div", HEADING, bankBox).textContent = "Bank";
  const bank = el("div", `display: grid; grid-template-columns: repeat(8, ${CELL}px); gap: 4px;`, bankBox);
  const repair = el("button", "margin-top: 6px;", bankBox) as HTMLButtonElement;
  repair.className = BUTTON_CLASS;
  repair.textContent = "Repair all";
  repair.addEventListener("click", () => send({ type: "itemRepair" }));
  const money = el("div", `margin-top: 8px; padding-top: 6px; border-top: 1px solid #4d3f26; color: ${GOLD}; font-weight: 600;`, root);
  const message = el("div", "margin-top: 4px; min-height: 16px; color: #e88;", root);
  const tip = el("div", `position: fixed; z-index: 960; padding: 6px 8px; max-width: 500px; pointer-events: none; display: none; ${PANEL}`, document.body);

  let dragging: { container: number; slot: number } | null = null;
  let dropped = false;

  function cellFor(parent: HTMLElement, container: number, slot: number, label = ""): HTMLElement {
    const cell = el("div", `position: relative; width: ${CELL}px; height: ${CELL}px; ${CELL_STYLE} cursor: pointer;`, parent);
    cell.className = SLOT_CLASS;
    cell.draggable = true;
    cell.dataset.label = label;
    cell.addEventListener("dragstart", (e) => {
      if (!mirror.containers[container]?.[slot]) return e.preventDefault();
      dragging = { container, slot };
      dropped = false;
      e.dataTransfer?.setData("text/plain", "item");
      // An item that is used (food) can go on the action bar too.
      const state = mirror.containers[container]?.[slot];
      const type = state ? items.types[items.typeIndex.get(state.type) ?? -1] : undefined;
      if (state && type?.use) e.dataTransfer?.setData(ACTION_DRAG_TYPE, JSON.stringify({ kind: "item", item: state.type }));
    });
    cell.addEventListener("dragover", (e) => e.preventDefault());
    cell.addEventListener("drop", (e) => {
      e.preventDefault();
      dropped = true;
      if (dragging && (dragging.container !== container || dragging.slot !== slot)) {
        // Shift splits a stack in half.
        const from = mirror.containers[dragging.container]?.[dragging.slot];
        const count = e.shiftKey && from && from.count > 1 ? Math.floor(from.count / 2) : 0;
        send({ type: "itemMove", from: dragging, to: { container, slot }, count });
      }
      dragging = null;
    });
    cell.addEventListener("dragend", (e) => {
      // Let go outside the screen: dropped on the ground.
      const r = root.getBoundingClientRect();
      const outside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      // Not if something else took it - the action bar takes an item to use, and keeps it in the bag.
      const taken = takenByBar();
      if (!dropped && dragging && outside && !taken) send({ type: "itemDrop", from: dragging, count: 0 });
      dragging = null;
    });
    // Double-click or right-click: put it on, take it off, use it - or move it to and from the bank;
    // with a shop open, a right-click sells.
    const activate = (sell: boolean): void => {
      const state = mirror.containers[container]?.[slot];
      if (!state) return;
      const type = items.types[items.typeIndex.get(state.type) ?? -1];
      const vendor = sell && container === BAG ? (shop?.() ?? 0) : 0;
      // A shop open: a right-click sells what is in the bag (not a quest item, which no one buys).
      if (vendor && !type?.quest) send({ type: "shopSell", npc: vendor, from: { container, slot } });
      else if (container === EQUIPMENT) send({ type: "itemUnequip", slot });
      else if (container === BANK) {
        const free = mirror.containers[BAG].indexOf(null);
        if (free >= 0) send({ type: "itemMove", from: { container, slot }, to: { container: BAG, slot: free }, count: 0 });
      } else if (type?.slots.length) send({ type: "itemEquip", from: { container, slot } });
      else if (type?.use) send({ type: "itemUse", from: { container, slot } });
      else if (mirror.bankOpen) {
        const free = mirror.containers[BANK].indexOf(null);
        if (free >= 0) send({ type: "itemMove", from: { container, slot }, to: { container: BANK, slot: free }, count: 0 });
      }
    };
    cell.addEventListener("dblclick", () => activate(false));
    cell.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      activate(true);
    });
    cell.addEventListener("mousemove", (e) => {
      hover = { container, slot, x: e.clientX, y: e.clientY };
      showHover();
    });
    cell.addEventListener("mouseleave", () => {
      hover = null;
      tip.style.display = "none";
    });
    return cell;
  }

  /** The slot under the pointer, and where the pointer is: its tooltip follows what is in the slot
   *  now - an item swapped in by a right click shows at once, under a still cursor. */
  let hover: { container: number; slot: number; x: number; y: number } | null = null;
  let shown = "";
  function showHover(): void {
    const state = hover ? mirror.containers[hover.container]?.[hover.slot] : null;
    if (!hover || !state || root.style.display === "none") {
      tip.style.display = "none";
      shown = "";
      return;
    }
    const html = itemTooltip(game, items, state, { compare: hover.container !== EQUIPMENT });
    if (html !== shown) tip.innerHTML = shown = html;
    placeTip(tip, hover.x, hover.y);
  }

  const equipCells = items.slots.map((s) => {
    const wrap = el("div", "display:flex; align-items:center; gap:4px;", equipment);
    const cell = cellFor(wrap, EQUIPMENT, s.index, s.name);
    el("div", "width: 62px; color:#999; font-size: 11px;", wrap).textContent = s.name;
    return cell;
  });
  let bagCells: HTMLElement[] = [];
  let bankCells: HTMLElement[] = [];

  function refresh(): void {
    const bagItems = mirror.containers[BAG];
    if (bagCells.length !== bagItems.length) {
      bag.innerHTML = "";
      bagCells = bagItems.map((_, i) => cellFor(bag, BAG, i));
    }
    const bankItems = mirror.containers[BANK];
    if (bankCells.length !== bankItems.length) {
      bank.innerHTML = "";
      bankCells = bankItems.map((_, i) => cellFor(bank, BANK, i));
    }
    bagCells.forEach((cell, i) => drawItem(cell, items, bagItems[i]));
    bankCells.forEach((cell, i) => drawItem(cell, items, bankItems[i]));
    // A slot filled by what is worn in another - the off hand under a two-handed weapon - shows it, faded.
    const filledBy = new Map<number, ItemState>();
    for (const state of mirror.containers[EQUIPMENT]) {
      const type = state && items.types[items.typeIndex.get(state.type) ?? -1];
      for (const slot of type?.fills ?? []) filledBy.set(slot, state!);
    }
    equipCells.forEach((cell, i) => {
      const own = mirror.containers[EQUIPMENT][i] ?? null;
      drawItem(cell, items, own ?? filledBy.get(i) ?? null, items.slots[i].name);
      cell.style.opacity = !own && filledBy.has(i) ? "0.4" : "";
    });
    bankBox.style.display = mirror.bankOpen ? "" : "none";
    money.textContent = items.currencies.map((c) => `${c.name}: ${formatMoney(c, mirror.wallet[c.index] ?? 0)}`).join("   ");
    if (hover) showHover();
    const refused = mirror.refused;
    message.textContent = refused && performance.now() - refused.at < 4000 ? refusalText(game, items, refused) : "";
  }
  const offChange = mirror.onChange(() => {
    if (root.style.display !== "none") refresh();
  });
  const timer = setInterval(() => {
    if (root.style.display !== "none") refresh();
  }, 500);

  function setVisible(on: boolean): void {
    root.style.display = on ? "" : "none";
    if (!on) tip.style.display = "none";
    else refresh();
  }
  const onKey = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.key.toLowerCase() === "b") setVisible(root.style.display === "none");
  };
  window.addEventListener("keydown", onKey);

  return {
    element: root,
    get visible() {
      return root.style.display !== "none";
    },
    toggle: () => setVisible(root.style.display === "none"),
    setVisible,
    dispose() {
      offChange();
      clearInterval(timer);
      window.removeEventListener("keydown", onKey);
      root.remove();
      tip.remove();
    },
  };
}

/**
 * The loot window: what the open corpse, chest or ground item holds, shown while the server says
 * it is open. Click an item to take it, or take everything.
 */
export function createLootWindow({ game, items, mirror, send }: InventoryOptions): { element: HTMLElement; dispose: () => void } {
  const root = el("div", `position: fixed; left: 16px; top: 330px; width: 230px; z-index: 950; padding: 8px; display: none; ${PANEL}`, document.body);
  const { title } = windowHead(root, "Loot", () => send({ type: "lootClose" }));
  const list = el("div", "display:flex; flex-direction:column; gap:4px;", root);
  const all = el("button", "margin-top:6px; width:100%;", root) as HTMLButtonElement;
  all.className = BUTTON_CLASS;
  all.textContent = "Take all";
  all.addEventListener("click", () => send({ type: "lootTake", slot: TAKE_ALL }));
  const tip = el("div", `position: fixed; z-index: 960; padding: 6px 8px; max-width: 500px; pointer-events: none; display: none; ${PANEL}`, document.body);

  function refresh(): void {
    const loot = mirror.loot;
    root.style.display = loot ? "" : "none";
    if (!loot) {
      tip.style.display = "none";
      return;
    }
    title.textContent = "Loot";
    // The rows are made anew: the one under the pointer may be gone.
    tip.style.display = "none";
    list.innerHTML = "";
    const coins = loot.money.map((n, c) => (n > 0 ? formatMoney(items.currencies[c], n) + (c === items.main ? "" : ` ${items.currencies[c].name}`) : "")).filter(Boolean);
    if (coins.length > 0) el("div", `color:${GOLD}; font-weight: 600; padding: 2px 0;`, list).textContent = coins.join(", ");
    loot.items.forEach((state, slot) => {
      if (!state) return;
      const row = el("div", "display:flex; align-items:center; gap:6px; cursor:pointer;", list);
      const cell = el("div", `position: relative; width: ${CELL - 6}px; height: ${CELL - 6}px; ${CELL_STYLE} flex: none;`, row);
      drawItem(cell, items, state);
      const type = items.types[items.typeIndex.get(state.type) ?? -1];
      const name = el("div", `color:${type ? items.rarities[type.rarity].color : "#f0f"};`, row);
      name.textContent = `${type?.name ?? state.type}${state.count > 1 ? ` x${state.count}` : ""}`;
      row.addEventListener("click", () => send({ type: "lootTake", slot }));
      row.addEventListener("mousemove", (e) => {
        tip.innerHTML = itemTooltip(game, items, state, { compare: true });
        placeTip(tip, e.clientX, e.clientY);
      });
      row.addEventListener("mouseleave", () => (tip.style.display = "none"));
    });
    if (coins.length === 0 && !loot.items.some(Boolean)) el("div", "color:#888;", list).textContent = "Empty.";
  }
  const off = mirror.onChange(refresh);
  return {
    element: root,
    dispose() {
      off();
      root.remove();
      tip.remove();
    },
  };
}
