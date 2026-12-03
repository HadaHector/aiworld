/**
 * A form for a ground (or building) material's file: every field a dropdown, a slider or a colour
 * picker, the texture's graph (noises, steps, outputs) as lists you add to, reorder and remove from.
 * It edits the parsed object in place and calls `onChange` after each edit, so the workbench can
 * write it back to the text and re-preview at once. The text stays the truth; the form is a way in.
 */

type Raw = Record<string, unknown>;
type Tuple = [number, number, number];

export interface FormContext {
  /** Every material's id (for `textureFrom`). */
  materials: string[];
  grassKinds: string[];
  families: string[];
}

export interface MaterialForm {
  /** Shows an object. `problem` is shown instead if the text would not parse. */
  load: (data: Raw | null, context: FormContext, problem?: string) => void;
}

// ---------------------------------------------------------------------------------------------
// What each noise and step takes

interface NumSpec { min: number; max: number; step: number }
const num = (min: number, max: number, step: number): NumSpec => ({ min, max, step });

const NOISE_TYPES = ["fbm", "ridged", "billow", "worley", "wave", "bricks", "scatter"] as const;
const NOISE_DEFAULTS: Record<string, Raw> = {
  fbm: { type: "fbm", tileCycles: 8, amplitude: 1, octaves: 3, persistence: 0.5, lacunarity: 2 },
  ridged: { type: "ridged", tileCycles: 8, amplitude: 1, octaves: 3, persistence: 0.5, lacunarity: 2 },
  billow: { type: "billow", tileCycles: 8, amplitude: 1, octaves: 3, persistence: 0.5, lacunarity: 2 },
  worley: { type: "worley", tileCycles: 10, amplitude: 1, mode: "edge" },
  wave: { type: "wave", tileCycles: [0, 8], amplitude: 1, shape: "sine" },
  bricks: { type: "bricks", tileCycles: [6, 8], stagger: 0.5, amplitude: 1, mode: "edge" },
  scatter: { type: "scatter", tileCycles: 40, amplitude: 1, mode: "height", shape: "chip", count: 2, density: 0.5, size: [0.4, 0.8], aspect: [0.3, 0.6], rotation: [0, 360], height: [0.5, 1] },
};
const MODES: Record<string, string[]> = {
  worley: ["f1", "edge", "cell"],
  bricks: ["edge", "cell", "u", "v"],
  scatter: ["height", "cell", "coverage"],
};
const NOISE_HINT: Record<string, string> = {
  fbm: "soft all-over mottle",
  ridged: "creases and ridges",
  billow: "puffy lumps",
  worley: "cells: stones, cracks, cobbles",
  wave: "parallel bands: grain, ripples",
  bricks: "courses of cells: bricks, boards, tiles",
  scatter: "shapes lying on bare ground: chips, needles, leaves",
};

/** Number sliders of a noise, by type. */
const NOISE_NUMBERS: Record<string, [string, string, NumSpec][]> = {
  fbm: [["amplitude", "Strength", num(0, 4, 0.05)], ["octaves", "Octaves", num(1, 8, 1)], ["persistence", "Persistence", num(0, 1, 0.01)], ["lacunarity", "Lacunarity", num(1, 4, 0.05)]],
  ridged: [["amplitude", "Strength", num(0, 4, 0.05)], ["octaves", "Octaves", num(1, 8, 1)], ["persistence", "Persistence", num(0, 1, 0.01)], ["lacunarity", "Lacunarity", num(1, 4, 0.05)], ["crest", "Crest rounding", num(0, 1, 0.01)]],
  billow: [["amplitude", "Strength", num(0, 4, 0.05)], ["octaves", "Octaves", num(1, 8, 1)], ["persistence", "Persistence", num(0, 1, 0.01)], ["lacunarity", "Lacunarity", num(1, 4, 0.05)]],
  worley: [["amplitude", "Strength", num(0, 4, 0.05)], ["warp", "Warp", num(0, 0.5, 0.01)], ["sizeJitter", "Size jitter", num(0, 0.5, 0.01)], ["round", "Corner rounding", num(0, 0.25, 0.01)]],
  wave: [["amplitude", "Strength", num(0, 4, 0.05)], ["rise", "Rise share", num(0.05, 0.95, 0.01)], ["crest", "Crest rounding", num(0, 0.5, 0.01)], ["trough", "Trough rounding", num(0, 0.5, 0.01)]],
  bricks: [["amplitude", "Strength", num(0, 4, 0.05)]],
  scatter: [["amplitude", "Strength", num(0, 4, 0.05)], ["count", "Per cell", num(1, 8, 1)], ["density", "Density", num(0, 1, 0.01)]],
};
/** Which of these only appear once asked for (a checkbox turns them on). */
const OPTIONAL_NUMBERS = new Set(["warp", "sizeJitter", "round", "crest", "trough", "rise"]);
const NOISE_RANGES: Record<string, [string, string, NumSpec][]> = {
  scatter: [["size", "Size (cells)", num(0.05, 3, 0.05)], ["aspect", "Width / length", num(0.05, 1, 0.01)], ["rotation", "Turn (degrees)", num(0, 360, 1)], ["height", "Height", num(0, 1, 0.01)]],
};

type FieldKind = "ref" | "num" | "color" | "stops" | "noise" | "offset" | "mode";
interface FieldSpec { key: string; label: string; kind: FieldKind; spec?: NumSpec }
const ref = (key: string, label = key): FieldSpec => ({ key, label, kind: "ref" });
const field = (key: string, label: string, min: number, max: number, step: number): FieldSpec => ({ key, label, kind: "num", spec: num(min, max, step) });

const OPS: Record<string, { hint: string; fields: FieldSpec[] }> = {
  sample: { hint: "read a noise", fields: [{ key: "noise", label: "Noise", kind: "noise" }, { key: "mode", label: "Read as", kind: "mode" }, { key: "offset", label: "Warp by", kind: "offset" }] },
  constant: { hint: "a number", fields: [field("value", "Value", -2, 4, 0.01)] },
  color: { hint: "a colour", fields: [{ key: "value", label: "Colour", kind: "color" }] },
  colorRamp: { hint: "a number through a gradient", fields: [ref("input", "From"), { key: "stops", label: "Stops", kind: "stops" }] },
  scale: { hint: "times a number", fields: [ref("input", "Input"), field("factor", "Factor", -4, 4, 0.01)] },
  offset: { hint: "plus a number", fields: [ref("input", "Input"), field("amount", "Amount", -2, 2, 0.01)] },
  power: { hint: "to a power", fields: [ref("input", "Input"), field("exponent", "Exponent", 0.1, 8, 0.05)] },
  abs: { hint: "absolute value", fields: [ref("input", "Input")] },
  invert: { hint: "1 minus", fields: [ref("input", "Input")] },
  luminance: { hint: "colour to brightness", fields: [ref("input", "Input")] },
  sin: { hint: "repeating bands", fields: [ref("input", "Input"), field("cycles", "Bands", 0, 20, 0.1)] },
  clamp: { hint: "keep between two numbers", fields: [ref("input", "Input"), field("min", "Min", -2, 2, 0.01), field("max", "Max", -2, 2, 0.01)] },
  remap: { hint: "linear map of a range", fields: [ref("input", "Input"), field("inMin", "In from", -3, 3, 0.01), field("inMax", "In to", -3, 3, 0.01), field("outMin", "Out from", -3, 3, 0.01), field("outMax", "Out to", -3, 3, 0.01)] },
  mask: { hint: "1 at one value, 0 at another", fields: [ref("input", "Input"), field("at", "1 at", -3, 3, 0.01), field("off", "0 at", -3, 3, 0.01)] },
  terrace: { hint: "steps", fields: [ref("input", "Input"), field("step", "Step", 0.01, 1, 0.01), field("riser", "Riser share", 0, 1, 0.01)] },
  add: { hint: "a + b", fields: [ref("a", "A"), ref("b", "B")] },
  subtract: { hint: "a - b", fields: [ref("a", "A"), ref("b", "B")] },
  multiply: { hint: "a x b", fields: [ref("a", "A"), ref("b", "B")] },
  max: { hint: "the larger", fields: [ref("a", "A"), ref("b", "B")] },
  min: { hint: "the smaller", fields: [ref("a", "A"), ref("b", "B")] },
  smoothMax: { hint: "the larger, corner rounded", fields: [ref("a", "A"), ref("b", "B"), field("k", "Rounding", 0, 1, 0.01)] },
  smoothMin: { hint: "the smaller, corner rounded", fields: [ref("a", "A"), ref("b", "B"), field("k", "Rounding", 0, 1, 0.01)] },
  lerp: { hint: "a to b by a number", fields: [ref("a", "A"), ref("b", "B"), field("t", "Amount", 0, 1, 0.01)] },
  mix: { hint: "a to b by another step", fields: [ref("a", "A"), ref("b", "B"), ref("t", "Amount from")] },
};
const REF_KEYS = ["input", "a", "b"];
const OUTPUT_KEYS = ["diffuse", "roughness", "height"];

// ---------------------------------------------------------------------------------------------
// Little DOM helpers

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === "class") node.className = value;
    else node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}

const isColor = (value: unknown): boolean =>
  (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)) || (Array.isArray(value) && value.length === 3 && value.every((v) => typeof v === "number"));

function toTuple(value: unknown): Tuple {
  if (Array.isArray(value)) return [Number(value[0]) || 0, Number(value[1]) || 0, Number(value[2]) || 0];
  const hex = String(value).replace("#", "");
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Tuple;
}
const toHex = (tuple: Tuple): string => "#" + tuple.map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, "0")).join("");
const round3 = (n: number): number => Math.round(n * 1000) / 1000;

export function createMaterialForm(root: HTMLElement, onChange: () => void): MaterialForm {
  let data: Raw = {};
  let ctx: FormContext = { materials: [], grassKinds: [], families: [] };
  let notice = "";

  const changed = (): void => onChange();
  /** After a change in structure (an add, a removal, a new type): redraw, then tell. */
  const restructure = (): void => {
    render();
    changed();
  };
  const say = (text: string): void => {
    notice = text;
    render();
  };

  // ---- controls ----

  function row(label: string, control: Node, extra?: Node): HTMLElement {
    return h("div", { class: "frow" }, h("span", { class: "flabel" }, label), control, ...(extra ? [extra] : []));
  }

  function slider(get: () => number, set: (n: number) => void, spec: NumSpec): HTMLElement {
    const value = get();
    const lo = Math.min(spec.min, Number.isFinite(value) ? value : spec.min);
    const hi = Math.max(spec.max, Number.isFinite(value) ? value : spec.max);
    const range = h("input", { type: "range", min: String(lo), max: String(hi), step: String(spec.step) });
    const box = h("input", { type: "number", step: String(spec.step), class: "fnum" });
    range.value = box.value = String(value);
    range.addEventListener("input", () => {
      box.value = range.value;
      set(Number(range.value));
      changed();
    });
    box.addEventListener("input", () => {
      if (box.value === "" || !Number.isFinite(Number(box.value))) return;
      range.value = box.value;
      set(Number(box.value));
      changed();
    });
    return h("span", { class: "fctl" }, range, box);
  }

  /** A slider for a number that may be missing (then it shows `fallback`); touching it writes it. `touch` first
   *  runs when it is written - to attach a block that was only made to show defaults. */
  function numberRow(label: string, obj: Raw, key: string, spec: NumSpec, fallback: number, touch?: () => void): HTMLElement {
    return row(label, slider(() => (typeof obj[key] === "number" ? (obj[key] as number) : fallback), (n) => { touch?.(); obj[key] = n; }, spec));
  }

  /** A row whose value is optional: a checkbox turns it on (at `fallback`) or off (the key removed). */
  function optionalRow(label: string, obj: Raw, key: string, build: () => HTMLElement, fallback: unknown): HTMLElement {
    const on = h("input", { type: "checkbox" });
    on.checked = obj[key] !== undefined;
    const holder = h("span", { class: "fopt" });
    const fill = (): void => {
      holder.replaceChildren();
      if (obj[key] !== undefined) holder.append(build());
      else holder.append(h("span", { class: "fmuted" }, "off"));
    };
    on.addEventListener("change", () => {
      if (on.checked) obj[key] = typeof fallback === "object" ? JSON.parse(JSON.stringify(fallback)) : fallback;
      else delete obj[key];
      fill();
      changed();
    });
    fill();
    return h("div", { class: "frow" }, h("label", { class: "flabel" }, on, label), holder);
  }

  function colorPicker(get: () => unknown, set: (value: unknown) => void): HTMLElement {
    const current = get();
    const tuple = toTuple(current);
    const asHex = typeof current === "string";
    const wide = tuple.some((c) => c > 1);
    const holder = h("span", { class: "fctl" });
    if (wide) {
      // Over 1 (a brightening multiplier): a picker cannot say it - three sliders do.
      tuple.forEach((_, i) => {
        holder.append(slider(() => (toTuple(get()))[i], (n) => { const t = toTuple(get()); t[i] = n; set(t); }, num(0, 2, 0.01)));
      });
      return holder;
    }
    const picker = h("input", { type: "color", class: "fcolor" });
    picker.value = toHex(tuple);
    const hex = h("code", { class: "fhex" }, picker.value);
    picker.addEventListener("input", () => {
      hex.textContent = picker.value;
      set(asHex ? picker.value : toTuple(picker.value).map(round3));
      changed();
    });
    holder.append(picker, hex);
    return holder;
  }

  function selectBox(options: [string, string][], value: string, set: (value: string) => void): HTMLSelectElement {
    const select = h("select");
    for (const [v, text] of options) select.append(h("option", { value: v }, text));
    if (!options.some(([v]) => v === value)) select.prepend(h("option", { value }, value === "" ? "(none)" : `${value} (unknown)`));
    select.value = value;
    select.addEventListener("change", () => set(select.value));
    return select;
  }

  /** Two sliders for a [min, max] pair, or for a single number turned into one. */
  function pairRow(label: string, obj: Raw, key: string, spec: NumSpec, fallback: [number, number]): HTMLElement {
    const value = obj[key];
    if (typeof value === "number") obj[key] = [value, value];
    else if (!Array.isArray(value)) obj[key] = [...fallback];
    const pair = obj[key] as number[];
    return h("div", { class: "frow" }, h("span", { class: "flabel" }, label),
      h("span", { class: "fpair" }, slider(() => pair[0], (n) => (pair[0] = n), spec), slider(() => pair[1], (n) => (pair[1] = n), spec)));
  }

  // ---- sections ----

  function details(title: string, ...body: Node[]): HTMLDetailsElement {
    const open = openSections.has(title);
    const d = h("details", { class: "fsec" }, h("summary", {}, title), ...body);
    d.open = open;
    d.addEventListener("toggle", () => (d.open ? openSections.add(title) : openSections.delete(title)));
    return d;
  }
  const openSections = new Set<string>(["Basics", "Texture", "Graph steps"]);

  function basics(): HTMLElement {
    const textInput = (obj: Raw, key: string, listId?: string): HTMLInputElement => {
      const input = h("input", { type: "text", class: "ftext", ...(listId ? { list: listId } : {}) });
      input.value = typeof obj[key] === "string" ? (obj[key] as string) : "";
      input.addEventListener("input", () => {
        if (input.value === "" && key !== "name") delete obj[key];
        else obj[key] = input.value;
        changed();
      });
      return input;
    };
    const list = h("datalist", { id: "familyList" }, ...ctx.families.map((f) => h("option", { value: f })));
    const rows: Node[] = [row("Name", textInput(data, "name")), row("Family", textInput(data, "family", "familyList")), list];
    rows.push(numberRow("Tile scale", data, "uvScale", num(0.25, 8, 0.25), 1));
    rows.push(numberRow("Clears grass", data, "clearsGrass", num(0, 4, 0.1), 0));
    const floats = h("input", { type: "checkbox" });
    floats.checked = data.floats === true;
    floats.addEventListener("change", () => {
      if (floats.checked) data.floats = true;
      else delete data.floats;
      changed();
    });
    rows.push(row("Floats on water", floats));
    return details("Basics", ...rows);
  }

  function adjust(): HTMLElement {
    const adj = (data.adjust ?? {}) as Raw;
    const touch = (): void => { data.adjust = adj; };
    return details("Recolour",
      numberRow("Hue", adj, "hue", num(-180, 180, 1), 0, touch),
      numberRow("Saturation", adj, "saturation", num(0, 4, 0.01), 1, touch),
      numberRow("Brightness", adj, "value", num(0, 4, 0.01), 1, touch),
      row("Tint", colorPicker(() => adj.tint ?? [1, 1, 1], (v) => { touch(); adj.tint = v; })),
    );
  }

  function detail(): HTMLElement {
    const det = (data.detail ?? {}) as Raw;
    const touch = (): void => { data.detail = det; };
    return details("Close-up detail",
      numberRow("Scale", det, "scale", num(1, 16, 0.1), 7.3, touch),
      numberRow("Strength", det, "strength", num(0, 2, 0.01), 1, touch),
    );
  }

  function grass(): HTMLElement {
    const list = (Array.isArray(data.grass) ? data.grass : (data.grass = [])) as Raw[];
    const body: Node[] = list.map((entry, i) => {
      const kind = selectBox(ctx.grassKinds.map((k) => [k, k]), String(entry.kind ?? ""), (v) => { entry.kind = v; changed(); });
      return h("div", { class: "fcard" },
        h("div", { class: "fcardhead" }, kind, button("✕", "Remove", () => { list.splice(i, 1); restructure(); })),
        numberRow("Tufts / m²", entry, "density", num(0, 8, 0.05), 1),
        row("Blade colour", colorPicker(() => entry.color ?? [0.4, 0.6, 0.3], (v) => (entry.color = v))));
    });
    body.push(button("+ Add grass", "Grass grown on this material", () => {
      list.push({ kind: ctx.grassKinds[0] ?? "meadow", density: 1, color: [0.4, 0.6, 0.3] });
      restructure();
    }));
    return details(`Grass (${list.length})`, ...body);
  }

  function button(text: string, title: string, onClick: () => void, cls = ""): HTMLButtonElement {
    const b = h("button", { type: "button", title, ...(cls ? { class: cls } : {}) }, text);
    b.addEventListener("click", onClick);
    return b;
  }

  // ---- the texture ----

  function textureSection(): HTMLElement {
    if (typeof data.textureFrom === "string") {
      const pick = selectBox(ctx.materials.map((m) => [m, m]), data.textureFrom, (v) => { data.textureFrom = v; changed(); });
      return details("Texture", row("Draws the texture of", pick));
    }
    const texture = (data.texture ??= {}) as Raw;
    const body: Node[] = [numberRow("Bump strength", texture, "bumpStrength", num(0, 8, 0.05), 1)];
    if (texture.pipeline && typeof texture.pipeline === "object") {
      return details("Texture", ...body, ...pipelineSections(texture.pipeline as Raw));
    }
    body.push(h("p", { class: "fnote" }, `Made by the "${String(texture.generator ?? "?")}" generator: its settings, below. (A graph gives more control; the generators have none.)`));
    body.push(...genericRows(texture, new Set(["bumpStrength", "generator"])));
    return details("Texture", ...body);
  }

  function noiseNames(pipeline: Raw): string[] {
    return ((pipeline.noises ?? []) as Raw[]).map((n) => String(n.name));
  }

  function freshName(taken: string[], base: string): string {
    for (let n = 1; ; n++) if (!taken.includes(`${base}${n}`)) return `${base}${n}`;
  }

  function pipelineSections(pipeline: Raw): Node[] {
    const noises = (pipeline.noises ??= []) as Raw[];
    const steps = (pipeline.steps ??= []) as Raw[];
    const outputs = (pipeline.outputs ?? (pipeline.outputs = {})) as Record<string, string>;
    const stepNames = (): string[] => steps.map((s) => String(s.output));

    // Noises
    const noiseBody: Node[] = noises.map((noise, i) => noiseCard(pipeline, noises, steps, noise, i));
    const kindPick = selectBox(NOISE_TYPES.map((t) => [t, `${t} - ${NOISE_HINT[t]}`]), "fbm", () => undefined);
    noiseBody.push(h("div", { class: "fadd" }, kindPick, button("+ Add noise", "A new noise", () => {
      noises.push({ name: freshName(noiseNames(pipeline), kindPick.value), ...structuredClone(NOISE_DEFAULTS[kindPick.value]) });
      restructure();
    })));

    // Steps
    const stepBody: Node[] = steps.map((step, i) => stepCard(pipeline, noises, steps, step, i));
    const opPick = selectBox(Object.entries(OPS).map(([op, spec]) => [op, `${op} - ${spec.hint}`]), "multiply", () => undefined);
    stepBody.push(h("div", { class: "fadd" }, opPick, button("+ Add step", "A new step at the end", () => {
      const op = opPick.value;
      const last = stepNames().at(-1) ?? "";
      const step: Raw = { output: freshName(stepNames(), op), op };
      for (const f of OPS[op].fields) {
        if (f.kind === "ref") step[f.key] = last;
        else if (f.kind === "num") step[f.key] = clampInto(f.spec!, f.key === "step" ? 0.1 : f.key === "factor" || f.key === "exponent" ? 1 : f.key === "max" || f.key === "inMax" || f.key === "outMax" || f.key === "at" || f.key === "t" || f.key === "k" ? 1 : 0);
        else if (f.kind === "noise") step.noise = noises[0]?.name ?? "";
        else if (f.kind === "color") step.value = [0.5, 0.5, 0.5];
        else if (f.kind === "stops") step.stops = [{ at: 0, color: [0.2, 0.2, 0.2] }, { at: 1, color: [0.8, 0.8, 0.8] }];
      }
      steps.push(step);
      restructure();
    })));

    // Outputs: which step is the diffuse, the roughness, the height.
    const names = stepNames();
    const outBody = OUTPUT_KEYS.map((key) => {
      const options: [string, string][] = [...(key === "diffuse" ? [] : [["", "(none)"] as [string, string]]), ...names.map((n): [string, string] => [n, n])];
      return row(key[0].toUpperCase() + key.slice(1), selectBox(options, outputs[key] ?? "", (v) => {
        if (v === "") delete outputs[key];
        else outputs[key] = v;
        changed();
      }));
    });
    if (Object.keys(outputs).length === 0 && names.length) outBody.unshift(h("p", { class: "fnote" }, "No outputs set: the last step is the colour."));

    return [details(`Noises (${noises.length})`, ...noiseBody), details("Graph steps", ...stepBody), details("Graph outputs", ...outBody)];
  }

  function clampInto(spec: NumSpec, value: number): number {
    return Math.min(spec.max, Math.max(spec.min, value));
  }

  function moveButtons(list: Raw[], i: number): Node[] {
    return [
      button("↑", "Earlier", () => { if (i > 0) { [list[i - 1], list[i]] = [list[i], list[i - 1]]; restructure(); } }),
      button("↓", "Later", () => { if (i < list.length - 1) { [list[i + 1], list[i]] = [list[i], list[i + 1]]; restructure(); } }),
    ];
  }

  /** A name box: renaming also renames everything that refers to it. */
  function nameBox(current: string, rename: (to: string) => void): HTMLInputElement {
    const input = h("input", { type: "text", class: "fname" });
    input.value = current;
    input.title = "Its name (what other steps refer to it by)";
    input.addEventListener("change", () => {
      const to = input.value.trim();
      if (to === "" || to === current) { input.value = current; return; }
      rename(to);
    });
    return input;
  }

  function noiseCard(pipeline: Raw, noises: Raw[], steps: Raw[], noise: Raw, i: number): HTMLElement {
    const name = String(noise.name);
    const type = String(noise.type);
    const typePick = selectBox(NOISE_TYPES.map((t) => [t, t]), type, (v) => {
      noises[i] = { name, ...structuredClone(NOISE_DEFAULTS[v]) };
      restructure();
    });
    const head = h("div", { class: "fcardhead" },
      nameBox(name, (to) => {
        if (noiseNames(pipeline).includes(to)) return say(`A noise named "${to}" exists.`);
        for (const step of steps) if (step.noise === name) step.noise = to;
        noise.name = to;
        restructure();
      }),
      typePick,
      ...moveButtons(noises, i),
      button("✕", "Remove", () => {
        const user = steps.find((s) => s.op === "sample" && s.noise === name);
        if (user) return say(`"${name}" is read by step "${user.output}" - remove or change that first.`);
        noises.splice(i, 1);
        restructure();
      }));
    const body: Node[] = [];
    // Its scale: tileCycles (a texture's way), one number or two.
    const cycles = noise.tileCycles ?? noise.frequency;
    const cycleKey = noise.tileCycles !== undefined || noise.frequency === undefined ? "tileCycles" : "frequency";
    if (Array.isArray(cycles)) {
      body.push(h("div", { class: "frow" }, h("span", { class: "flabel" }, type === "bricks" ? "Columns, rows" : "Bands across, up"),
        h("span", { class: "fpair" }, slider(() => (noise[cycleKey] as number[])[0], (n) => (noise[cycleKey] as number[])[0] = n, num(0, 64, 1)), slider(() => (noise[cycleKey] as number[])[1], (n) => (noise[cycleKey] as number[])[1] = n, num(0, 64, 1)))));
    } else {
      body.push(numberRow("Cells per tile", noise, cycleKey, num(1, 300, 1), 8));
    }
    if (MODES[type]) body.push(row("Reads as", selectBox(MODES[type].map((m) => [m, m]), String(noise.mode ?? MODES[type][0]), (v) => { noise.mode = v; changed(); })));
    if (type === "wave") body.push(row("Shape", selectBox([["sine", "sine"], ["triangle", "triangle"], ["saw", "saw"]], String(noise.shape ?? "sine"), (v) => { noise.shape = v; changed(); })));
    if (type === "scatter") body.push(row("Shape", selectBox([["ellipse", "ellipse (a dome)"], ["splinter", "splinter (a needle)"], ["chip", "chip (a flake)"]], String(noise.shape ?? "chip"), (v) => { noise.shape = v; changed(); })));
    if (type === "bricks") {
      const rows = Math.max(1, Math.round(Number((noise.tileCycles as number[])?.[1] ?? 8)));
      const options: [string, string][] = Array.from({ length: rows + 1 }, (_, k) => [String(round3(k / rows)), `${round3(k / rows)} (${k} of ${rows})`]);
      body.push(row("Course shift", selectBox(options, String(round3(Number(noise.stagger ?? 0.5))), (v) => { noise.stagger = Number(v); changed(); })));
    }
    for (const [key, label, spec] of NOISE_NUMBERS[type] ?? []) {
      const build = (): HTMLElement => slider(() => noise[key] as number, (n) => (noise[key] = n), spec);
      if (OPTIONAL_NUMBERS.has(key)) body.push(optionalRow(label, noise, key, build, key === "rise" ? 0.5 : key === "round" ? 0.12 : key === "warp" ? 0.2 : 0.1));
      else {
        if (typeof noise[key] !== "number") noise[key] = key === "amplitude" ? 1 : spec.min;
        body.push(row(label, build()));
      }
    }
    for (const [key, label, spec] of NOISE_RANGES[type] ?? []) body.push(pairRow(label, noise, key, spec, [spec.min, spec.max]));
    if (type !== "bricks" && type !== "wave") {
      body.push(optionalRow("Stretch", noise, "stretch", () => h("span", { class: "fpair" }, slider(() => (noise.stretch as number[])[0], (n) => (noise.stretch as number[])[0] = n, num(0.1, 10, 0.1)), slider(() => (noise.stretch as number[])[1], (n) => (noise.stretch as number[])[1] = n, num(0.1, 10, 0.1))), [1, 4]));
    }
    return card(`n:${name}`, `${name} · ${type}`, head, ...body);
  }
  const openCards = new Set<string>();
  /** A collapsible card that remembers whether it is open across redraws. */
  function card(key: string, title: string, ...body: Node[]): HTMLDetailsElement {
    const d = h("details", { class: "fcard" }, h("summary", {}, title), ...body);
    d.open = openCards.has(key);
    d.addEventListener("toggle", () => (d.open ? openCards.add(key) : openCards.delete(key)));
    return d;
  }

  function stepCard(pipeline: Raw, noises: Raw[], steps: Raw[], step: Raw, i: number): HTMLElement {
    const name = String(step.output);
    const op = String(step.op);
    const spec = OPS[op];
    const before = steps.slice(0, i).map((s) => String(s.output));
    const refOptions = (): [string, string][] => before.map((n) => [n, n]);
    const typePick = selectBox(Object.keys(OPS).map((o) => [o, o]), op, (v) => {
      // Keep the references that still fit; fill the rest.
      const next: Raw = { output: name, op: v };
      for (const f of OPS[v].fields) {
        if (f.kind === "ref") next[f.key] = step[f.key] ?? before.at(-1) ?? "";
        else if (step[f.key] !== undefined) next[f.key] = step[f.key];
        else if (f.kind === "num") next[f.key] = clampInto(f.spec!, f.key === "factor" || f.key === "exponent" ? 1 : 0);
        else if (f.kind === "noise") next.noise = noises[0]?.name ?? "";
        else if (f.kind === "color") next.value = [0.5, 0.5, 0.5];
        else if (f.kind === "stops") next.stops = [{ at: 0, color: [0.2, 0.2, 0.2] }, { at: 1, color: [0.8, 0.8, 0.8] }];
      }
      steps[i] = next;
      restructure();
    });
    const head = h("div", { class: "fcardhead" },
      nameBox(name, (to) => {
        if (steps.some((s) => s.output === to)) return say(`A step named "${to}" exists.`);
        for (const later of steps) {
          for (const key of REF_KEYS) if (later[key] === name) later[key] = to;
          if (later.op === "mix" && later.t === name) later.t = to;
          if (Array.isArray(later.offset)) later.offset = (later.offset as string[]).map((o) => (o === name ? to : o));
        }
        const outputs = pipeline.outputs as Record<string, string> | undefined;
        if (outputs) for (const key of Object.keys(outputs)) if (outputs[key] === name) outputs[key] = to;
        step.output = to;
        restructure();
      }),
      typePick,
      ...moveButtons(steps, i),
      button("✕", "Remove", () => {
        const user = steps.slice(i + 1).find((s) => [...REF_KEYS, "t"].some((k) => s[k] === name) || (Array.isArray(s.offset) && (s.offset as string[]).includes(name)));
        const outputs = pipeline.outputs as Record<string, string> | undefined;
        const out = outputs ? Object.entries(outputs).find(([, v]) => v === name) : undefined;
        if (user) return say(`"${name}" is used by step "${user.output}" - change that first.`);
        if (out) return say(`"${name}" is the graph's ${out[0]} - choose another under Graph outputs first.`);
        steps.splice(i, 1);
        restructure();
      }));
    const body: Node[] = [];
    for (const f of spec.fields) {
      if (f.kind === "ref") body.push(row(f.label, selectBox(refOptions(), String(step[f.key] ?? ""), (v) => { step[f.key] = v; changed(); })));
      else if (f.kind === "num") body.push(numberRow(f.label, step, f.key, f.spec!, 0));
      else if (f.kind === "noise") body.push(row(f.label, selectBox(noises.map((n) => [String(n.name), `${n.name} · ${n.type}`]), String(step.noise ?? ""), (v) => { step.noise = v; changed(); })));
      else if (f.kind === "color") body.push(row(f.label, colorPicker(() => step.value, (v) => (step.value = v))));
      else if (f.kind === "mode") {
        const type = String(noises.find((n) => n.name === step.noise)?.type);
        if (MODES[type]) body.push(optionalRow("Read as", step, "mode", () => selectBox(MODES[type].map((m) => [m, m]), String(step.mode), (v) => { step.mode = v; changed(); }), MODES[type][0]));
      } else if (f.kind === "offset") {
        if (before.length >= 2) body.push(optionalRow("Warp by", step, "offset", () => h("span", { class: "fpair" },
          selectBox(refOptions(), String((step.offset as string[])[0]), (v) => { (step.offset as string[])[0] = v; changed(); }),
          selectBox(refOptions(), String((step.offset as string[])[1]), (v) => { (step.offset as string[])[1] = v; changed(); })), [before.at(-2), before.at(-1)]));
      } else if (f.kind === "stops") body.push(stopsEditor(step));
    }
    return card(`s:${name}`, `${name} · ${op}`, head, ...body);
  }

  /** A colour ramp: its stops each a position and a colour, over a gradient bar. */
  function stopsEditor(step: Raw): HTMLElement {
    const stops = (step.stops ??= []) as { at: number; color: unknown }[];
    const bar = h("div", { class: "framp" });
    const paint = (): void => {
      const sorted = [...stops].sort((a, b) => a.at - b.at);
      const lo = sorted[0]?.at ?? 0;
      const hi = sorted.at(-1)?.at ?? 1;
      const css = sorted.map((s) => `${toHex(toTuple(s.color))} ${hi === lo ? 0 : Math.round(((s.at - lo) / (hi - lo)) * 100)}%`);
      bar.style.background = css.length > 1 ? `linear-gradient(90deg, ${css.join(", ")})` : (css[0] ? toHex(toTuple(sorted[0].color)) : "#000");
    };
    paint();
    const wrap = h("div", { class: "fstops" }, bar);
    stops.forEach((stop, i) => {
      wrap.append(h("div", { class: "fstop" },
        slider(() => stop.at, (n) => { stop.at = n; paint(); }, num(0, 1, 0.01)),
        colorPicker(() => stop.color, (v) => { stop.color = v; paint(); }),
        button("✕", "Remove this stop", () => { if (stops.length > 2) { stops.splice(i, 1); restructure(); } })));
    });
    wrap.append(button("+ Stop", "Add a stop", () => {
      const last = stops.at(-1);
      stops.push({ at: Math.min(2, (last?.at ?? 0) + 0.1), color: last?.color ?? [0.5, 0.5, 0.5] });
      restructure();
    }));
    return h("div", { class: "frow col" }, h("span", { class: "flabel" }, "Stops"), wrap);
  }

  /** Whatever the form has no special knowledge of: numbers as sliders, colours as pickers, the rest text. */
  function genericRows(obj: Raw, skip: Set<string>): Node[] {
    const out: Node[] = [];
    for (const [key, value] of Object.entries(obj)) {
      if (skip.has(key)) continue;
      if (typeof value === "number") {
        const spec = value >= 0 && value <= 1 ? num(0, 1, 0.01) : num(0, Math.max(1, value * 3), value >= 10 ? 1 : 0.05);
        out.push(row(key, slider(() => obj[key] as number, (n) => (obj[key] = n), spec)));
      } else if (typeof value === "boolean") {
        const box = h("input", { type: "checkbox" });
        box.checked = value;
        box.addEventListener("change", () => { obj[key] = box.checked; changed(); });
        out.push(row(key, box));
      } else if (isColor(value)) {
        out.push(row(key, colorPicker(() => obj[key], (v) => (obj[key] = v))));
      } else if (typeof value === "string") {
        const input = h("input", { type: "text", class: "ftext" });
        input.value = value;
        input.addEventListener("input", () => { obj[key] = input.value; changed(); });
        out.push(row(key, input));
      } else if (value && typeof value === "object" && !Array.isArray(value)) {
        out.push(h("details", { class: "fcard" }, h("summary", {}, key), ...genericRows(value as Raw, new Set())));
      } else {
        const input = h("input", { type: "text", class: "ftext" });
        input.value = JSON.stringify(value);
        input.addEventListener("change", () => {
          try { obj[key] = JSON.parse(input.value); input.classList.remove("bad"); changed(); } catch { input.classList.add("bad"); }
        });
        out.push(row(key, input));
      }
    }
    return out;
  }

  function render(): void {
    root.replaceChildren();
    if (notice) {
      const note = h("div", { class: "fnotice" }, notice, button("OK", "Dismiss", () => { notice = ""; render(); }));
      root.append(note);
    }
    const known = new Set(["name", "family", "textureFrom", "texture", "adjust", "grass", "clearsGrass", "detail", "uvScale", "floats"]);
    root.append(basics(), textureSection(), adjust(), detail(), grass());
    const other = genericRows(data, known);
    if (other.length) root.append(details("Other settings", ...other));
  }

  return {
    load(next, context, problem) {
      ctx = context;
      notice = "";
      if (!next) {
        root.replaceChildren(h("div", { class: "fnotice" }, problem ?? "Nothing to edit."));
        return;
      }
      data = next;
      render();
    },
  };
}
