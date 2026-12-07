import { BRONZE, BUTTON_CLASS, DIM, GOLD, PANEL, TEXT, TITLE_FONT, installTheme, windowHead } from "./theme";

/**
 * The options window: in the middle of the screen, tabs down the left (Graphics, Sound, Interface),
 * the open tab's rows on the right, and a foot with a line of help for the row under the pointer and
 * a Reset button for the open tab. Changes apply at once; each tab's content is built by whoever owns
 * it (game/dimensionView.ts the Graphics, ui/musicControl.ts the Sound), with the controls of
 * ui/optionControls.ts.
 */

export type OptionsTab = "graphics" | "sound" | "interface";

export interface OptionsTabs {
  readonly root: HTMLElement;
  readonly graphics: HTMLElement;
  readonly sound: HTMLElement;
  readonly interface: HTMLElement;
  /** What the Reset button does on a tab, for one part of it. Returns what takes it off again. */
  addReset: (tab: OptionsTab, reset: () => void) => () => void;
  /** Opens a tab. */
  show: (tab: OptionsTab) => void;
}

/** Each tab, and what it says while nothing is in it. */
const TABS: { id: OptionsTab; label: string; empty: string }[] = [
  { id: "graphics", label: "Graphics", empty: "The graphics options show once a world is loaded." },
  { id: "sound", label: "Sound", empty: "" },
  { id: "interface", label: "Interface", empty: "Interface options will come here: the size of the interface, nameplates and more." },
];

const CSS = `
  .opt-window { width: min(720px, calc(100vw - 24px)); height: min(620px, calc(100vh - 24px)); padding: 8px 10px;
    box-sizing: border-box; flex-direction: column; }
  .opt-body { flex: 1; display: flex; min-height: 0; margin: 0 -10px; }
  .opt-rail { width: 136px; flex: none; display: flex; flex-direction: column; gap: 2px; padding: 6px 0;
    border-right: 1px solid rgba(122, 98, 53, 0.6); background: linear-gradient(90deg, rgba(0, 0, 0, 0.35), rgba(0, 0, 0, 0.15)); }
  .opt-tab { position: relative; padding: 9px 14px 9px 18px; cursor: pointer; font: 600 14px/1.2 ${TITLE_FONT};
    color: ${DIM}; letter-spacing: 0.04em; text-shadow: 0 1px 2px #000; }
  .opt-tab:hover { color: ${TEXT}; background: rgba(240, 201, 121, 0.05); }
  .opt-tab.opt-active { color: ${GOLD}; background: linear-gradient(90deg, rgba(240, 201, 121, 0.14), rgba(240, 201, 121, 0.02)); }
  .opt-tab.opt-active::before { content: ""; position: absolute; left: 0; top: 4px; bottom: 4px; width: 3px; border-radius: 0 2px 2px 0;
    background: linear-gradient(180deg, #f3d48a, #a07428); box-shadow: 0 0 6px rgba(240, 201, 121, 0.5); }
  .opt-pane { flex: 1; overflow-y: auto; padding: 8px 14px 12px; }
  .opt-foot { display: flex; align-items: center; gap: 12px; margin: 0 -10px -8px; padding: 8px 10px; min-height: 30px;
    border-top: 1px solid ${BRONZE}; background: rgba(0, 0, 0, 0.3); border-radius: 0 0 4px 4px; }
  .opt-help { flex: 1; color: ${DIM}; font-style: italic; line-height: 1.35; }
  .opt-page:empty::before { content: attr(data-empty); color: ${DIM}; font-style: italic; padding: 14px 8px; }
`;

export function createOptionsWindow(onClose: () => void): { root: HTMLElement; tabs: OptionsTabs } {
  installTheme();
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement("div");
  root.className = "opt-window";
  root.style.cssText = `${PANEL} display: none;`;
  windowHead(root, "Options", onClose);

  const body = document.createElement("div");
  body.className = "opt-body";
  const rail = document.createElement("div");
  rail.className = "opt-rail";
  const pane = document.createElement("div");
  pane.className = "opt-pane game-scroll";
  body.append(rail, pane);

  const foot = document.createElement("div");
  foot.className = "opt-foot";
  const help = document.createElement("div");
  help.className = "opt-help";
  const resetButton = document.createElement("button");
  resetButton.type = "button";
  resetButton.className = BUTTON_CLASS;
  resetButton.textContent = "Reset to defaults";
  foot.append(help, resetButton);
  root.append(body, foot);

  const pages = {} as Record<OptionsTab, HTMLElement>;
  const tabButtons = {} as Record<OptionsTab, HTMLElement>;
  const resets: Record<OptionsTab, (() => void)[]> = { graphics: [], sound: [], interface: [] };
  let current: OptionsTab = "graphics";
  const idleHelp = (): string => "Changes apply at once. Point at an option to read what it does.";

  for (const { id, label, empty } of TABS) {
    const page = document.createElement("div");
    page.className = "opt-page";
    page.dataset.empty = empty;
    page.style.cssText = "display: none; flex-direction: column;";
    pane.appendChild(page);
    pages[id] = page;
    const tab = document.createElement("div");
    tab.className = "opt-tab";
    tab.textContent = label;
    tab.addEventListener("click", () => show(id));
    rail.appendChild(tab);
    tabButtons[id] = tab;
  }

  function show(tab: OptionsTab): void {
    current = tab;
    unarm();
    for (const { id } of TABS) {
      pages[id].style.display = id === tab ? "flex" : "none";
      tabButtons[id].classList.toggle("opt-active", id === tab);
    }
    pane.scrollTop = 0;
    resetButton.style.visibility = resets[tab].length > 0 ? "" : "hidden";
    help.textContent = idleHelp();
  }

  // The help line follows the pointer over the rows.
  pane.addEventListener("mouseover", (e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>("[data-help]");
    help.textContent = row?.dataset.help ?? idleHelp();
  });
  pane.addEventListener("mouseleave", () => (help.textContent = idleHelp()));

  // A second click within a few seconds, so one slip does not undo a whole tab.
  let disarm = 0;
  const unarm = (): void => {
    clearTimeout(disarm);
    disarm = 0;
    resetButton.textContent = "Reset to defaults";
  };
  resetButton.addEventListener("click", () => {
    if (!disarm) {
      resetButton.textContent = "Click again to reset";
      disarm = window.setTimeout(unarm, 3000);
      return;
    }
    unarm();
    for (const reset of resets[current]) reset();
  });

  const tabs: OptionsTabs = {
    root,
    graphics: pages.graphics,
    sound: pages.sound,
    interface: pages.interface,
    addReset(tab, reset) {
      resets[tab].push(reset);
      if (tab === current) resetButton.style.visibility = "";
      return () => {
        const i = resets[tab].indexOf(reset);
        if (i >= 0) resets[tab].splice(i, 1);
        if (tab === current && resets[tab].length === 0) resetButton.style.visibility = "hidden";
      };
    },
    show,
  };
  show("graphics");
  return { root, tabs };
}
