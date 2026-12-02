import type { ItemRules, ItemTypeDef } from "../rules/itemRules";

/**
 * Who may wear what (ITEMS.md, *Who may wear what*): a character may equip armour of a type it may
 * wear or any lighter one (the rules' `armourTypes`, lightest first: mail allows leather and cloth),
 * and a weapon (a shield, an orb) of a family it knows. A ring or an amulet (no type) anyone may. What a
 * character may wear is data on it (its progress's `wear`), set from its origins and grown in play.
 */
export interface WearRights {
  armour: Iterable<string>;
  weapons: Iterable<string>;
}

/** Why a character may not equip an item of a type: "armour" (too heavy), "weapon" (a family it does
 *  not know), or "" when it may. */
export function wearRefusal(items: ItemRules, type: ItemTypeDef, wear: WearRights): "" | "armour" | "weapon" {
  if (type.armourType) {
    const order = items.config.armourTypes;
    const rank = order.indexOf(type.armourType);
    let best = -1;
    for (const a of wear.armour) best = Math.max(best, order.indexOf(a));
    if (rank > best) return "armour";
  }
  if (type.family && ![...wear.weapons].includes(type.family)) return "weapon";
  return "";
}
