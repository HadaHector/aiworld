import { BRONZE, DIM, GOLD, TEXT, TITLE_FONT } from "./theme";

/**
 * The options window's controls (SCALABILITY.md, *What the panel should show*): rows of a label, a
 * control and its value, in the game's look. A row is described, not built by hand: what it sets, its
 * default, when a change takes effect and a line of help. A row with no `onChange` is not built yet:
 * it shows greyed out with a "not yet" tag, so the whole panel can be laid out before every setter
 * exists, and lights up once someone gives it one.
 */

export type OptionValue = number | string | boolean;

/** When a change shows (SCALABILITY.md): at once, with a short hitch while things nearby are rebuilt,
 *  or on the next load of the world. */
export type OptionEffect = "live" | "rebuild" | "restart";

interface OptionBase<T extends OptionValue> {
  label: string;
  /** One sentence on what it does, shown at the foot of the window under the pointer. */
  help: string;
  effect?: OptionEffect;
  value: T;
  /** What Reset puts back. */
  default: T;
  /** Left out: not built yet, and the row is greyed. */
  onChange?: (value: T) => void;
}

export interface SliderOption extends OptionBase<number> {
  kind: "slider";
  min: number;
  max: number;
  step: number;
  format?: (value: number) => string;
}

export interface ChoiceOption extends OptionBase<string> {
  kind: "choice";
  choices: { value: string; label: string }[];
  /** The choices that work today; left out, all of them. The rest are greyed. */
  available?: string[];
}

export interface ToggleOption extends OptionBase<boolean> {
  kind: "toggle";
}

export type OptionSpec = SliderOption | ChoiceOption | ToggleOption;

export interface OptionControl {
  readonly element: HTMLElement;
  /** Shows a value without calling `onChange`: for a preset or a save setting it from outside. */
  show: (value: OptionValue) => void;
  /** Back to the default, calling `onChange`. Nothing for a row not built yet. */
  reset: () => void;
}

const CSS = `
  .opt-row { display: grid; grid-template-columns: 170px 1fr 58px; align-items: center; gap: 10px;
    padding: 5px 8px; border-radius: 3px; min-height: 26px; }
  .opt-row:hover { background: rgba(240, 201, 121, 0.06); }
  .opt-row.opt-pending { opacity: 0.42; }
  .opt-row.opt-pending .opt-control { pointer-events: none; }
  .opt-label { display: flex; align-items: center; gap: 6px; color: ${TEXT}; white-space: nowrap; overflow: hidden; }
  .opt-label.opt-mute { cursor: pointer; }
  .opt-label.opt-mute:hover { color: #fff; }
  .opt-tag { font-size: 9.5px; line-height: 1; padding: 2px 5px; border-radius: 8px; letter-spacing: 0.03em;
    border: 1px solid rgba(122, 98, 53, 0.7); color: ${DIM}; text-transform: lowercase; }
  .opt-tag.opt-soon { font-style: italic; border-style: dashed; }
  .opt-value { text-align: right; color: ${GOLD}; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .opt-control { display: flex; align-items: center; min-width: 0; }

  .opt-range { -webkit-appearance: none; appearance: none; width: 100%; height: 18px; margin: 0; background: none; cursor: pointer; }
  .opt-range:focus { outline: none; }
  .opt-range::-webkit-slider-runnable-track { height: 6px; border-radius: 3px; border: 1px solid #000;
    box-shadow: 0 0 0 1px rgba(122, 98, 53, 0.6), inset 0 1px 2px rgba(0, 0, 0, 0.8);
    background: linear-gradient(90deg, #8a6420, #d8a948) 0 / var(--fill, 50%) 100% no-repeat, linear-gradient(180deg, #080706, #18150f); }
  .opt-range::-webkit-slider-thumb { -webkit-appearance: none; width: 14px; height: 14px; margin-top: -5px; border-radius: 50%;
    background: radial-gradient(circle at 40% 35%, #ffe6a8, #c9973c 55%, #6e5020); border: 1px solid #000;
    box-shadow: 0 0 0 1px ${BRONZE}, 0 1px 3px rgba(0, 0, 0, 0.7); }
  .opt-range:hover::-webkit-slider-thumb, .opt-range:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 1px ${GOLD}, 0 0 6px rgba(240, 201, 121, 0.6); }
  .opt-range::-moz-range-track { height: 6px; border-radius: 3px; border: 1px solid #000; background: linear-gradient(180deg, #080706, #18150f); }
  .opt-range::-moz-range-progress { height: 6px; border-radius: 3px; background: linear-gradient(90deg, #8a6420, #d8a948); }
  .opt-range::-moz-range-thumb { width: 13px; height: 13px; border-radius: 50%; border: 1px solid #000;
    background: radial-gradient(circle at 40% 35%, #ffe6a8, #c9973c 55%, #6e5020); }

  .opt-seg { display: inline-flex; border: 1px solid #000; border-radius: 3px; box-shadow: 0 0 0 1px rgba(122, 98, 53, 0.7); overflow: hidden; }
  .opt-seg button { font: 600 11px/1 "Segoe UI", system-ui, sans-serif; color: ${DIM}; cursor: pointer; padding: 5px 10px; border: none;
    border-left: 1px solid rgba(0, 0, 0, 0.9); background: linear-gradient(180deg, #2a2318, #16120c); text-shadow: 0 1px 1px #000; }
  .opt-seg button:first-child { border-left: none; }
  .opt-seg button:hover:not(:disabled) { color: ${TEXT}; background: linear-gradient(180deg, #3d321f, #1f1910); }
  .opt-seg button.opt-on { color: #1a1208; text-shadow: 0 1px 0 rgba(255, 240, 200, 0.4);
    background: linear-gradient(180deg, #f3d48a, #c9973c 60%, #a07428); }
  .opt-seg button:disabled { cursor: default; opacity: 0.38; text-decoration: line-through rgba(168, 154, 124, 0.5); }
  .opt-seg.opt-big button { font: 600 13px/1 ${TITLE_FONT}; padding: 7px 16px; letter-spacing: 0.03em; }

  .opt-switch { position: relative; width: 34px; height: 18px; border-radius: 9px; cursor: pointer; border: 1px solid #000;
    box-shadow: 0 0 0 1px rgba(122, 98, 53, 0.7), inset 0 1px 3px rgba(0, 0, 0, 0.8); background: #14110c; transition: background 0.12s; }
  .opt-switch::after { content: ""; position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%;
    background: radial-gradient(circle at 40% 35%, #8f8571, #4a4436); transition: left 0.12s, background 0.12s; }
  .opt-switch.opt-on { background: linear-gradient(180deg, #8a6420, #c9973c); }
  .opt-switch.opt-on::after { left: 18px; background: radial-gradient(circle at 40% 35%, #fff2cc, #e0b058); }

  .opt-group { display: flex; flex-direction: column; }
  .opt-group-head { display: flex; align-items: center; gap: 10px; margin: 12px 0 4px; font: 600 13px/1.3 ${TITLE_FONT};
    color: ${GOLD}; letter-spacing: 0.04em; text-shadow: 0 1px 2px #000; }
  .opt-group-head::after { content: ""; flex: 1; height: 1px; background: linear-gradient(90deg, ${BRONZE}, transparent); }
  .opt-group:first-child .opt-group-head { margin-top: 2px; }
`;

let installed = false;
function installCss(): void {
  if (installed) return;
  installed = true;
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);
}

const EFFECT_TAG: Record<OptionEffect, string | null> = { live: null, rebuild: "hitch", restart: "on reload" };
const EFFECT_HELP: Record<OptionEffect, string> = {
  live: "",
  rebuild: " Things nearby are rebuilt: a short hitch.",
  restart: " Takes effect when the world is next loaded.",
};

function tag(text: string, extra = ""): HTMLElement {
  const t = document.createElement("span");
  t.className = `opt-tag ${extra}`;
  t.textContent = text;
  return t;
}

/** Keys pressed on a control are the control's, not the player's - but Escape still closes the window. */
function keepKeys(element: HTMLElement): void {
  element.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") e.stopPropagation();
  });
}

/** One option's row. */
export function optionRow(spec: OptionSpec): OptionControl {
  installCss();
  const pending = !spec.onChange;
  const row = document.createElement("div");
  row.className = `opt-row${pending ? " opt-pending" : ""}`;
  const effect = spec.effect ?? "live";
  row.dataset.help = `${spec.help}${EFFECT_HELP[effect]}${pending ? " Not built yet." : ""}`;

  const label = document.createElement("div");
  label.className = "opt-label";
  const name = document.createElement("span");
  name.textContent = spec.label;
  label.appendChild(name);
  const effectTag = EFFECT_TAG[effect];
  if (pending) label.appendChild(tag("not yet", "opt-soon"));
  else if (effectTag) label.appendChild(tag(effectTag));

  const control = document.createElement("div");
  control.className = "opt-control";
  const value = document.createElement("div");
  value.className = "opt-value";
  row.append(label, control, value);

  let show: (v: OptionValue) => void;
  if (spec.kind === "slider") {
    const input = document.createElement("input");
    input.type = "range";
    input.className = "opt-range";
    input.min = String(spec.min);
    input.max = String(spec.max);
    input.step = String(spec.step);
    const format = spec.format ?? String;
    show = (v) => {
      input.value = String(v);
      input.style.setProperty("--fill", `${((Number(v) - spec.min) / (spec.max - spec.min)) * 100}%`);
      value.textContent = format(Number(v));
    };
    input.addEventListener("input", () => {
      show(Number(input.value));
      spec.onChange?.(Number(input.value));
    });
    // Off the slider once let go, so the movement keys move the player again.
    input.addEventListener("pointerup", () => input.blur());
    keepKeys(input);
    control.appendChild(input);
  } else if (spec.kind === "choice") {
    const seg = document.createElement("div");
    seg.className = "opt-seg";
    const buttons = spec.choices.map((choice) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = choice.label;
      b.dataset.value = choice.value;
      if (spec.available && !spec.available.includes(choice.value)) {
        b.disabled = true;
        b.title = "Not built yet";
        b.setAttribute("aria-label", `${choice.label} (not built yet)`);
      }
      b.addEventListener("click", () => {
        show(choice.value);
        b.blur();
        spec.onChange?.(choice.value);
      });
      seg.appendChild(b);
      return b;
    });
    show = (v) => {
      for (const b of buttons) b.classList.toggle("opt-on", b.dataset.value === v);
    };
    control.appendChild(seg);
    // The choice is read off the buttons; the value column stays for sliders.
    row.style.gridTemplateColumns = "170px 1fr";
    value.remove();
  } else {
    const sw = document.createElement("div");
    sw.className = "opt-switch";
    sw.setAttribute("role", "switch");
    let on = spec.value;
    show = (v) => {
      on = Boolean(v);
      sw.classList.toggle("opt-on", on);
      sw.setAttribute("aria-checked", String(on));
      value.textContent = on ? "On" : "Off";
    };
    sw.addEventListener("click", () => {
      show(!on);
      spec.onChange?.(on);
    });
    control.appendChild(sw);
  }
  show(spec.value);

  return {
    element: row,
    show,
    reset() {
      if (!spec.onChange) return;
      show(spec.default);
      (spec.onChange as (v: OptionValue) => void)(spec.default);
    },
  };
}

/** A titled group of rows: Display, World... */
export function optionGroup(parent: HTMLElement, title: string, specs: OptionSpec[]): OptionControl[] {
  installCss();
  const group = document.createElement("div");
  group.className = "opt-group";
  const head = document.createElement("div");
  head.className = "opt-group-head";
  head.textContent = title;
  group.appendChild(head);
  const controls = specs.map((spec) => optionRow(spec));
  for (const c of controls) group.appendChild(c.element);
  parent.appendChild(group);
  return controls;
}

/** The big segmented bar a preset is picked on. */
export function presetBar(spec: Omit<ChoiceOption, "kind">): OptionControl {
  const control = optionRow({ ...spec, kind: "choice" });
  control.element.querySelector(".opt-seg")?.classList.add("opt-big");
  control.element.style.cssText += `grid-template-columns: 170px 1fr; padding: 8px; margin-bottom: 4px;
    background: linear-gradient(180deg, rgba(58, 47, 29, 0.55), rgba(33, 26, 16, 0.55)); border: 1px solid rgba(122, 98, 53, 0.6);`;
  const name = control.element.querySelector(".opt-label > span") as HTMLElement | null;
  if (name) name.style.cssText = `font: 600 14px/1.2 ${TITLE_FONT}; color: ${GOLD}; letter-spacing: 0.04em;`;
  return control;
}

/** A name that mutes on a click and a volume slider, kept under `key` between visits (the Sound tab). */
export function volumeRow(options: { label: string; help: string; key: string; fallback: number; quiet?: boolean; onVolume: (percent: number) => void }): OptionControl & { percent: number } {
  const { label, key, fallback } = options;
  let percent = fallback;
  try {
    const kept = Number(localStorage.getItem(key));
    if (localStorage.getItem(key) !== null && Number.isFinite(kept)) percent = Math.min(100, Math.max(0, kept));
  } catch {
    // No storage: the default.
  }
  // Quiet (an automated test run): starts muted without touching the kept setting.
  let beforeMute = percent || fallback;
  if (options.quiet) percent = 0;
  const set = (p: number): void => {
    percent = p;
    result.percent = p;
    name.style.opacity = p === 0 ? "0.45" : "1";
    options.onVolume(p);
    try {
      localStorage.setItem(key, String(p));
    } catch {
      // No storage: kept for this visit.
    }
  };
  const control = optionRow({
    kind: "slider",
    label,
    help: `${options.help} Click the name to mute.`,
    min: 0,
    max: 100,
    step: 1,
    value: percent,
    default: fallback,
    format: (v) => (v === 0 ? "Muted" : `${v}%`),
    onChange: set,
  });
  const labelBox = control.element.querySelector(".opt-label") as HTMLElement;
  const name = labelBox.firstElementChild as HTMLElement;
  labelBox.classList.add("opt-mute");
  name.style.opacity = percent === 0 ? "0.45" : "1";
  labelBox.addEventListener("click", () => {
    if (percent > 0) {
      beforeMute = percent;
      set(0);
    } else {
      set(beforeMute);
    }
    control.show(percent);
  });
  const result = { ...control, percent };
  return result;
}
