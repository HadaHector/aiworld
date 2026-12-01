/**
 * A formula tree with what is known put in as numbers and every part that is then only numbers
 * worked out: `8 × (1 + 0.2 × (rank − 1))` at rank 3 is 11.2. A part that reads a name nobody knows
 * (the target's armour) stays a formula, with the known parts inside it worked out. Pure, for
 * tooltips that show a player numbers rather than formulas.
 */
export type Known = (name: string) => number | undefined;

const finite = (n: number): number => (Number.isFinite(n) ? n : 0);

/** One operation over numbers, as the compiled formulas run it (formula.ts); undefined for one not known. */
function apply(op: string, n: number[]): number | undefined {
  switch (op) {
    case "add":
      return n.reduce((a, b) => a + b, 0);
    case "mul":
      return n.reduce((a, b) => a * b, 1);
    case "sub":
      return n[0] - n[1];
    case "div":
      return n[1] === 0 ? 0 : n[0] / n[1];
    case "pow":
      return finite(Math.pow(n[0], n[1]));
    case "min":
      return Math.min(...n);
    case "max":
      return Math.max(...n);
    case "neg":
      return -n[0];
    case "abs":
      return Math.abs(n[0]);
    case "sqrt":
      return n[0] > 0 ? Math.sqrt(n[0]) : 0;
    case "floor":
      return Math.floor(n[0]);
    case "ceil":
      return Math.ceil(n[0]);
    case "round":
      return Math.round(n[0]);
    case "clamp":
      return Math.min(Math.max(n[0], n[1]), n[2]);
    case "if":
      return n[0] !== 0 ? n[1] : n[2];
    case "and":
      return n.every((a) => a !== 0) ? 1 : 0;
    case "or":
      return n.some((a) => a !== 0) ? 1 : 0;
    case "not":
      return n[0] === 0 ? 1 : 0;
    case "gt":
      return n[0] > n[1] ? 1 : 0;
    case "lt":
      return n[0] < n[1] ? 1 : 0;
    case "ge":
      return n[0] >= n[1] ? 1 : 0;
    case "le":
      return n[0] <= n[1] ? 1 : 0;
    case "eq":
      return n[0] === n[1] ? 1 : 0;
    default:
      return undefined;
  }
}

/** The tree with known names as numbers and the parts made only of numbers worked out. */
export function foldFormula(node: unknown, known: Known): unknown {
  if (typeof node === "number") return node;
  if (typeof node === "string") return known(node) ?? node;
  if (typeof node !== "object" || node === null || Array.isArray(node)) return node;
  const [op] = Object.keys(node);
  const raw = (node as Record<string, unknown>)[op];
  const many = Array.isArray(raw);
  const args = (many ? raw : [raw]).map((a) => foldFormula(a, known));
  if (args.every((a) => typeof a === "number")) {
    const v = apply(op, args as number[]);
    if (v !== undefined) return finite(v);
  }
  return { [op]: many ? args : args[0] };
}

/** The formula's value when everything it reads is known, else undefined. */
export function formulaValue(node: unknown, known: Known): number | undefined {
  const folded = foldFormula(node, known);
  return typeof folded === "number" ? folded : undefined;
}

/** A number as a player reads it: whole, or to one decimal place where that matters. */
export function plainNumber(n: number): string {
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/**
 * A length of time as a player reads it: "1.5 s", "45 s", "2 min 30 s", "1 h 20 min". Seconds are
 * dropped once it runs to hours, and minutes once it runs to days.
 */
export function durationText(seconds: number): string {
  if (seconds < 60) return `${plainNumber(seconds)} s`;
  const total = Math.round(seconds);
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (d > 0) return h > 0 ? `${d} d ${h} h` : `${d} d`;
  if (h > 0) return m > 0 ? `${h} h ${m} min` : `${h} h`;
  return s > 0 ? `${m} min ${s} s` : `${m} min`;
}
