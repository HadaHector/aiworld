import type { Engine } from "@babylonjs/core";
import { QUIET_PANEL } from "./theme";

/**
 * The Show FPS option (SCALABILITY.md): a small frame counter in the top right corner, updated twice
 * a second. One for the page; shown and hidden by the option. A plain first look - UI's to restyle.
 */
export interface FpsCounter {
  setVisible: (visible: boolean) => void;
}

let counter: FpsCounter | null = null;

export function fpsCounter(engine: Engine): FpsCounter {
  if (counter) return counter;
  const element = document.createElement("div");
  element.style.cssText = `${QUIET_PANEL} position: fixed; top: 8px; right: 8px; z-index: 950; padding: 2px 7px;
    pointer-events: none; font-variant-numeric: tabular-nums; display: none;`;
  document.body.appendChild(element);
  let timer = 0;
  counter = {
    setVisible(visible) {
      element.style.display = visible ? "block" : "none";
      clearInterval(timer);
      if (!visible) return;
      const show = (): void => {
        element.textContent = `${Math.round(engine.getFps())} FPS`;
      };
      show();
      timer = window.setInterval(show, 500);
    },
  };
  return counter;
}
