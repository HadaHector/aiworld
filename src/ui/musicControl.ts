import { volumeRow } from "./optionControls";

// The sound options (the options window's Sound tab, ui/optionsWindow.ts): the music's volume and what is playing, the
// sound effects' volume and how much the screen shakes (FEEDBACK.md). All three are kept between visits.

export interface MusicControl {
  /** The music volume set, 0..1 (already eased: the slider's middle is not half the loudness). */
  volume: number;
  /** The effects volume set, 0..1, eased the same way. */
  effects: number;
  /** The ambience volume set (wind, rain, water, birds), 0..1, eased the same way. */
  ambience: number;
  /** How much the screen shakes in the player's own fights, 0 (never) to 1. */
  shake: number;
  setStatus: (text: string) => void;
  /** Every volume back to its default (the options window's Reset). */
  reset: () => void;
  /** Its element, for a HUD region to take (ui/hud.ts). */
  readonly element: HTMLElement;
}

const MUSIC_KEY = "aiworld.music.volume";
const EFFECTS_KEY = "aiworld.effects.volume";
const AMBIENCE_KEY = "aiworld.ambience.volume";
const SHAKE_KEY = "aiworld.effects.shake";

/** True under browser automation or with `?mute` in the address: the music starts muted. */
function testRun(): boolean {
  try {
    return navigator.webdriver === true || new URLSearchParams(location.search).has("mute");
  } catch {
    return false;
  }
}

const toVolume = (p: number): number => (p / 100) ** 2;

export function createMusicControl(onVolume: (volume: number) => void, onEffects: (volume: number) => void = () => {}, onShake: (shake: number) => void = () => {}, onAmbience: (volume: number) => void = () => {}): MusicControl {
  const container = document.createElement("div");
  container.style.cssText = "display: flex; flex-direction: column;";
  const music = volumeRow({
    label: "Music",
    help: "How loud the music is.",
    key: MUSIC_KEY,
    fallback: 60,
    quiet: testRun(),
    onVolume: (p) => {
      control.volume = toVolume(p);
      onVolume(control.volume);
    },
  });
  const effects = volumeRow({
    label: "Effects",
    help: "How loud blows, spells, footsteps and the interface are.",
    key: EFFECTS_KEY,
    fallback: 70,
    onVolume: (p) => {
      control.effects = toVolume(p);
      onEffects(control.effects);
    },
  });
  const ambience = volumeRow({
    label: "Ambience",
    help: "How loud the world around you is: wind, rain, water and birds.",
    key: AMBIENCE_KEY,
    fallback: 70,
    onVolume: (p) => {
      control.ambience = toVolume(p);
      onAmbience(control.ambience);
    },
  });
  const shake = volumeRow({
    label: "Screen shake",
    help: "How much the screen shakes in your own fights.",
    key: SHAKE_KEY,
    fallback: 100,
    onVolume: (p) => {
      control.shake = toVolume(p);
      onShake(control.shake);
    },
  });
  const rows = [music, effects, ambience, shake];
  for (const [title, members] of [["Volume", [music, effects, ambience]], ["Feel", [shake]]] as const) {
    const group = document.createElement("div");
    group.className = "opt-group";
    const head = document.createElement("div");
    head.className = "opt-group-head";
    head.textContent = title;
    group.appendChild(head);
    for (const row of members) group.appendChild(row.element);
    container.appendChild(group);
  }
  // What is playing, under the music's slider.
  const status = document.createElement("div");
  status.style.cssText = "color: #a89a7c; font-style: italic; font-size: 11px; padding: 0 8px 4px 188px; min-height: 14px;";
  music.element.after(status);

  const control: MusicControl = {
    volume: toVolume(music.percent),
    effects: toVolume(effects.percent),
    ambience: toVolume(ambience.percent),
    shake: toVolume(shake.percent),
    setStatus,
    reset: () => rows.forEach((row) => row.reset()),
    element: container,
  };
  let lastStatus = "";
  function setStatus(text: string): void {
    if (text === lastStatus) return;
    lastStatus = text;
    status.textContent = text ? `♪ ${text}` : "";
  }
  return control;
}
