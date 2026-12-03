import type { Action } from "../skills/actions";
import { FLAG_NAMES } from "../skills/flags";
import type { CompiledFormula } from "./formula";
import { durationText, foldFormula, plainNumber } from "./formulaFold";
import { formulaText } from "./formulaText";
import type { GameRules } from "./gameRules";
import { changeText, skillNames } from "./ruleIndex";
import type { SkillDef } from "./skillRules";

/**
 * A skill in words (the rule book, PROGRESSION.md): what casting it asks and costs, then what each of
 * its states does - read from its actions, so it is right for any skill in any pack. Plain and a
 * little mechanical; a skill's own description, if packs give one later, would go first.
 */
export function describeSkill(game: GameRules, skill: SkillDef, view?: SkillView): string[] {
  const names = skillNames(game);
  const known = view ? viewKnown(game, skill, view) : null;
  /** A formula as text: worked out to a number (or a range, where it rolls) for a character's view, else as written. */
  const f = (formula: CompiledFormula | null | undefined, whole = false): string => {
    if (!formula) return "";
    const show = (n: number): string => (whole ? String(Math.round(n)) : plainNumber(n));
    if (formula.constant !== null) return show(formula.constant);
    if (!known) return formulaText(formula.source, names);
    const folded = foldFormula(formula.source, (name) => known(name));
    if (typeof folded === "number") return show(folded);
    const lo = foldFormula(folded, (name) => (name === "random" ? 0 : undefined));
    const hi = foldFormula(folded, (name) => (name === "random" ? 1 : undefined));
    if (typeof lo === "number" && typeof hi === "number") {
      const [a, b] = [show(Math.min(lo, hi)), show(Math.max(lo, hi))];
      return a === b ? a : `${a}-${b}`;
    }
    return formulaText(folded, names);
  };
  /** A length of time: "1 h 20 min" where it is a number, else the formula and "s". */
  const secs = (formula: CompiledFormula | null | undefined): string => {
    if (!formula) return "";
    const n = formula.constant ?? (known ? foldFormula(formula.source, known) : null);
    return typeof n === "number" ? durationText(n) : `${f(formula)} s`;
  };
  const lines: string[] = [];
  const facts: string[] = [];
  // An effect other skills put on their targets (a burn, a stun) is not cast by anyone itself.
  const appliedBy = game.skills.filter((other) => other !== skill && other.states.some((st) => [...st.enter, ...st.tick, ...st.exit].some((a) => a.kind === "cast" && (a.data as { skill: number }).skill === skill.index)));
  const applied = appliedBy.length > 0 && skill.cost.length === 0 && skill.cooldown.constant === 0;
  if (applied) facts.push(`An effect ${appliedBy.map((s) => s.name).join(" and ")} ${appliedBy.length > 1 ? "apply" : "applies"}`);
  else if (skill.passive) facts.push("Always on while known");
  else if (skill.target !== "none") facts.push(`Cast at ${{ enemy: "an enemy", ally: "an ally", self: "yourself", point: "a spot on the ground" }[skill.target] ?? skill.target}`);
  if (skill.range) facts.push(`range ${f(skill.range)} m`);
  if (skill.cost.length) facts.push(`costs ${skill.cost.map((c) => `${f(c.amount, true)} ${game.resources[c.resource].name}`).join(" and ")}`);
  if (skill.cooldown.constant !== 0) facts.push(`cooldown ${secs(skill.cooldown)}`);
  const cast = skill.states.find((s) => s.bar === "cast" && s.length.kind === "fixed");
  if (cast && cast.length.kind === "fixed") facts.push(`${secs(cast.length.length)} to cast${cast.breakOnMove ? ", standing still" : ""}`);
  else if (!skill.passive && skill.target !== "self" && skill.cost.length) facts.push("instant");
  if (facts.length) lines.push(`${facts.join(", ")}.`);

  const group = (index: number): string => {
    const g = skill.groups[index];
    if (!g) return "the target";
    if (g.id === "host") return skill.display !== "hidden" || skill.hostOn === "target" ? "whoever has it" : "you";
    if (g.id === "caster") return "you";
    if (g.id === "target") return "the target";
    const who = g.filter.relation === "enemy" ? "enemies" : g.filter.relation === "ally" ? "allies" : "units";
    const max = g.max ? ` (up to ${f(g.max)})` : "";
    switch (g.from.kind) {
      case "area": {
        const area = skill.areas[g.from.area] as { radius?: CompiledFormula } | undefined;
        return `${who} within ${area?.radius ? f(area.radius) : "?"} m${max}`;
      }
      case "threat":
        return "whoever it hates most";
      case "attacking":
        return "what you are attacking";
      default:
        return `${who}${max}`;
    }
  };

  /** A modifier's change: as the rule book words it, or worked out to a number for a view. */
  const modifierText = (d: Record<string, unknown>): string => {
    const value = d.value as CompiledFormula;
    const worked = known && value.constant === null ? f(value) : "";
    if (!/^-?[\d.]+$/.test(worked)) return changeText(d as never, game, names);
    const kind = game.modifierKinds[d.kind as number]?.id ?? "";
    const n = Number(worked);
    return kind === "percent" ? `${n > 0 ? "+" : ""}${worked}%` : kind === "multiplier" ? `×${worked}` : `${n > 0 ? "+" : ""}${worked}`;
  };

  const describe = (actions: readonly Action[]): string[] =>
    actions.flatMap((action): string[] => {
      const d = action.data as Record<string, unknown>;
      const amount = (key = "amount", whole = true): string => f(d[key] as CompiledFormula, whole);
      const to = group(action.group);
      switch (action.kind) {
        case "damage":
          return [`deals ${amount()} damage to ${to}`];
        case "heal":
          return [`heals ${to} for ${amount()}`];
        case "resource": {
          const r = game.resources[d.resource as number]?.name ?? "?";
          return [`gives ${to} ${amount()} ${r}`];
        }
        case "modifier":
          return [`${modifierText(d)} ${game.stats[d.stat as number]?.name ?? "?"}${d.perStack ? " a stack" : ""} on ${to}`];
        case "flag":
          return [`${to === "you" ? "you are" : `${to} ${to.endsWith("s") ? "are" : "is"}`} ${(d.flags as number[]).map((i) => FLAG_NAMES[i]).join(" and ")}`];
        case "absorb":
          return [`shields ${to}, absorbing ${amount()} damage`];
        case "cast": {
          const other = game.skills[d.skill as number];
          return [`${d.mode === "cast" ? "casts" : "applies"} ${other?.name ?? "?"} on ${to}`];
        }
        case "stacks":
          return [`adds ${amount()} stacks`];
        case "remove":
          return [`removes ${d.skill as number >= 0 ? game.skills[d.skill as number]?.name : d.dispel || d.tag || "effects"} from ${to}`];
        case "interrupt":
          return [`interrupts ${to}'s cast, locking its school out for ${secs(d.lockout as CompiledFormula)}`];
        case "move":
          return [{ dash: "dashes to the target", leap: "leaps", knockback: `knocks ${to} back`, pull: `pulls ${to} in`, teleport: "teleports" }[d.kind as string] ?? "moves"];
        case "escape":
          return ["takes you to the nearest village or town"];
        case "summon":
          return [`summons ${game.templates.get(d.template as string)?.name ?? d.template} for ${secs(d.duration as CompiledFormula)}`];
        case "threat":
          return [d.taunt ? `taunts ${to}` : `adds ${amount()} threat`];
        case "learn":
          return [`teaches ${game.skills[d.skill as number]?.name ?? "?"}`];
        case "xp":
          return [`gives ${amount()} ${String(d.discipline)} XP`];
        case "chance": {
          const then = describe(d.then as Action[]);
          return then.length ? [`with a chance of ${amount("p", false)}: ${then.join(", ")}`] : [];
        }
        case "if": {
          const then = describe(d.then as Action[]);
          return then.length ? [`sometimes: ${then.join(", ")}`] : [];
        }
        default:
          return [];
      }
    });

  for (const state of skill.states) {
    const fixed = state.length.kind === "fixed" ? state.length.length : null;
    const length = fixed ? f(fixed) : "";
    const lasting = fixed ? secs(fixed) : "";
    const parts: string[] = [];
    const enter = describe(state.enter);
    if (enter.length) parts.push(enter.join(", "));
    const hold = describe(state.hold);
    if (hold.length) parts.push(`${hold.join(", ")}${length && length !== "0" ? ` for ${lasting}` : ""}`);
    const tick = describe(state.tick);
    if (tick.length) parts.push(`every ${secs(state.period)}${length && length !== "0" ? ` for ${lasting}` : ""}: ${tick.join(", ")}`);
    if (state.length.kind === "travel") parts.unshift(`flies to the target at ${f(state.length.speed)} m/s`);
    if (parts.length) lines.push(`${capital(parts.join("; "))}.`);
  }
  if (skill.stacking.max.constant !== 1 && skill.stacking.add === "stack") lines.push(`Stacks up to ${f(skill.stacking.max)} times.`);
  return lines;
}

/** Whose numbers a skill's text is worked out for: the rank the character knows it at and its own stats by index. */
export interface SkillView {
  rank: number;
  stat: (index: number) => number | undefined;
}

/** What a skill's formulas may read, as known for a view: the rank, the caster's stats, the vars'
 *  plain defaults - and, for a skill cast on oneself, the target's and host's stats as one's own. */
function viewKnown(game: GameRules, skill: SkillDef, view: SkillView): (name: string) => number | undefined {
  const own = (id: string): number | undefined => {
    const index = game.statIndex.get(id);
    return index === undefined ? undefined : view.stat(index);
  };
  const selfCast = skill.target === "self" || skill.target === "none";
  return (name) => {
    if (name === "level") return view.rank;
    if (name.startsWith("caster.")) return own(name.slice(7));
    if (selfCast && (name.startsWith("target.") || name.startsWith("host."))) return own(name.slice(name.indexOf(".") + 1));
    if (name.startsWith("var.")) {
      const i = skill.vars.indexOf(name.slice(4));
      return i >= 0 ? skill.varDefaults[i]?.constant ?? undefined : undefined;
    }
    return undefined;
  };
}

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
