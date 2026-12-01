import type { EntityMirror, MirroredEntity } from "./entityMirror";
import { BAR_COLOURS, BAR_TEXT, BAR_TRACK, BUTTON_CLASS, GOLD, PANEL, TITLE_FONT, barFill } from "../ui/theme";
import { PLAYER_TEMPLATE, type GameRules } from "../sim/rules/gameRules";
import type { AuraState, CombatEvent } from "../sim/protocol";
import { describeSkill } from "../sim/rules/skillText";
import { durationText } from "../sim/rules/formulaFold";
import { iconFace, iconHtml, skillIcon } from "../ui/icons";
import { describeEvent } from "../sim/skills/combatLog";
import { EVENT_KIND } from "../sim/skills/events";
import { FLAG, FLAG_NAMES } from "../sim/skills/flags";
import { createChatWindow, type ChatWindow, type ChatWindowOptions } from "../ui/chatWindow";

/**
 * The combat HUD of ABILITIES.md's test - minimal, until step 10's real screens: the own unit frame
 * and the target's (name, level, health and the rest, cast bar, buffs and debuffs, flags), the own
 * cast bar, a bar of the spells the player knows on keys 1-9 with their cooldowns, a combat log, and
 * a respawn button when dead. Everything it shows comes from the mirror and the events.
 */
export interface CombatHud {
  /** Redraws from the mirror - each frame. */
  update: (target: number) => void;
  /** Adds the events of a step to the log. */
  log: (events: readonly CombatEvent[]) => void;
  /** Adds a line of plain words to the log: a level gained, why something was refused. */
  say: (line: string) => void;
  /** The chat window the log is part of (CHAT.md). */
  readonly chat: ChatWindow;
  /** Where the action bar goes (ui/actionBar.ts): between the cast bar and the XP bar. */
  readonly barSlot: HTMLElement;
  dispose: () => void;
}

export interface CombatHudOptions {
  rules: GameRules;
  mirror: EntityMirror;
  ownId: () => number;
  onRespawn: () => void;
  /** Where its parts go (ui/hud.ts): the unit frames, the cast, spell and XP bars, the log. */
  regions: { frames: HTMLElement; actions: HTMLElement; log: HTMLElement };
  /** The own level's XP (PROGRESSION.md), as a share of the way to the next level, for a thin bar
   *  under the own frame - null to show none. */
  experience?: () => { label: string; fraction: number } | null;
  /** The chat window's wiring (CHAT.md): what typing does. */
  chat: Omit<ChatWindowOptions, "parent">;
}

const barColour = (id: string): string => BAR_COLOURS[id] ?? "#7a7a7a";

function el(tag: string, css: string, parent?: HTMLElement): HTMLElement {
  const e = document.createElement(tag);
  e.style.cssText = css;
  parent?.appendChild(e);
  return e;
}

/** Sets text only when it changed: the HUD redraws every frame. */
function text(e: HTMLElement, value: string): void {
  if (e.textContent !== value) e.textContent = value;
}

const NAME = `font: 600 13px/1.2 ${TITLE_FONT}; color: ${GOLD}; letter-spacing: 0.02em; text-shadow: 0 1px 2px #000;`;

interface Frame {
  root: HTMLElement;
  name: HTMLElement;
  level: HTMLElement;
  bars: HTMLElement;
  cast: HTMLElement;
  castFill: HTMLElement;
  castText: HTMLElement;
  auras: HTMLElement;
}

function makeFrame(parent: HTMLElement): Frame {
  const root = el("div", `width: 250px; padding: 7px 9px; display: none; box-sizing: border-box; ${PANEL}`, parent);
  const head = el("div", "display: flex; align-items: center; gap: 6px; margin-bottom: 5px;", root);
  const name = el("div", `${NAME} flex: 1 1 auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;`, head);
  // The level in a box of its own, so a long name never pushes it out of sight.
  const level = el("div", `flex: none; min-width: 20px; box-sizing: border-box; padding: 1px 4px; text-align: center; font: 700 12px/1.2 ${TITLE_FONT}; color: ${GOLD}; background: #120f0a; border: 1px solid #8a6d3b; border-radius: 3px; box-shadow: 0 0 0 1px #000;`, head);
  level.title = "Level";
  const bars = el("div", "", root);
  const cast = el("div", `${BAR_TRACK} height: 14px; margin-top: 5px; display: none;`, root);
  const castFill = el("div", barFill(BAR_COLOURS.cast), cast);
  const castText = el("div", `${BAR_TEXT} font-size: 10px; line-height: 14px;`, cast);
  const auras = el("div", "display: flex; flex-wrap: wrap; gap: 3px; margin-top: 5px;", root);
  return { root, name, level, bars, cast, castFill, castText, auras };
}

export function createCombatHud(options: CombatHudOptions): CombatHud {
  const { rules, mirror, ownId } = options;
  const { regions } = options;
  const ownFrame = makeFrame(regions.frames);
  const targetFrame = makeFrame(regions.frames);
  // In combat the own frame glows red and breathes (SLICE.md, I9): a class the server's own in-combat
  // state switches, so it goes off when the fight is over. The animation wins over the frame's inline shadow.
  const style = document.createElement("style");
  style.textContent = `@keyframes aiworld-in-combat { 0%, 100% { box-shadow: 0 0 0 1px #000, 0 0 6px 1px rgba(214, 48, 36, 0.55); } 50% { box-shadow: 0 0 0 1px #000, 0 0 14px 4px rgba(236, 62, 46, 0.85); } }
    .aiworld-in-combat { border-color: #b8342a !important; animation: aiworld-in-combat 1.6s ease-in-out infinite; }
    @media (prefers-reduced-motion: reduce) { .aiworld-in-combat { animation: none; box-shadow: 0 0 0 1px #000, 0 0 10px 2px rgba(226, 55, 40, 0.75) !important; } }`;
  document.head.appendChild(style);

  // The own cast bar, above the spell bar.
  const castBar = el("div", `${BAR_TRACK} width: 280px; height: 18px; display: none; margin-bottom: 6px;`, regions.actions);
  const castFill = el("div", barFill(BAR_COLOURS.cast), castBar);
  const castText = el("div", `${BAR_TEXT} font-size: 11px; line-height: 18px;`, castBar);

  // The action bar's place (ui/actionBar.ts fills it).
  const bar = el("div", "", regions.actions);
  // The XP bar under it (PROGRESSION.md): the character level's progress, as wide as the spell bar.
  const xpBar = el("div", `${BAR_TRACK} width: 280px; height: 12px; display: none;`, regions.actions);
  const xpBarFill = el("div", `${barFill(BAR_COLOURS.xp)} transition: width 0.3s;`, xpBar);
  const xpBarText = el("div", `${BAR_TEXT} font-size: 9px; line-height: 12px; font-weight: 600;`, xpBar);

  // The combat log is the chat window's combat channel (CHAT.md).
  const chat = createChatWindow({ ...options.chat, parent: regions.log });

  // Dead: a button to come back.
  const deadBox = el("div", `position: fixed; left: 50%; top: 35%; transform: translateX(-50%); padding: 14px 24px; z-index: 950; display: none; text-align: center; ${PANEL}`, document.body);
  el("div", `font: 600 20px/1.3 ${TITLE_FONT}; color: #e06a5a; letter-spacing: 0.04em; text-shadow: 0 1px 3px #000; margin-bottom: 10px;`, deadBox).textContent = "You have died.";
  const respawn = el("button", "font-size: 12px; padding: 5px 16px;", deadBox);
  respawn.className = BUTTON_CLASS;
  respawn.textContent = "Respawn";
  respawn.addEventListener("click", () => options.onRespawn());


  function drawBars(frame: Frame, entity: MirroredEntity): void {
    const rows: string[] = [];
    for (const [index, value] of entity.resources) {
      const def = rules.resources[index];
      if (!def || value.max <= 0 || (def.hideWhenFull && value.current >= value.max)) continue;
      rows.push(`${def.id}:${Math.round(value.current)}/${Math.round(value.max)}`);
    }
    const signature = rows.join("|");
    if (frame.bars.dataset.sig === signature) return;
    frame.bars.dataset.sig = signature;
    frame.bars.innerHTML = "";
    for (const [index, value] of entity.resources) {
      const def = rules.resources[index];
      if (!def || value.max <= 0 || (def.hideWhenFull && value.current >= value.max)) continue;
      const row = el("div", `${BAR_TRACK} height: 15px; margin: 3px 0;`, frame.bars);
      el("div", `${barFill(barColour(def.id))} width: ${(100 * value.current) / value.max}%;`, row);
      el("div", `${BAR_TEXT} font-size: 10px; line-height: 15px;`, row).textContent = `${def.name} ${Math.round(value.current)} / ${Math.round(value.max)}`;
    }
  }

  function drawFrame(frame: Frame, entity: MirroredEntity | undefined, now: number, target: boolean): void {
    if (!entity) {
      frame.root.style.display = "none";
      return;
    }
    frame.root.style.display = "block";
    const level = entity.stats.get(rules.statIndex.get("level") ?? -1);
    const flags = FLAG_NAMES.filter((_, i) => entity.flags & (1 << i) && i < 8);
    const hostile = target && entity.template?.hostility === "hostile";
    const neutral = target && entity.template?.hostility === "neutral" && entity.templateId !== PLAYER_TEMPLATE;
    frame.name.style.color = hostile ? "#ff8a7a" : neutral ? "#ffe27a" : GOLD;
    text(frame.name, `${entity.name}${flags.length ? ` · ${flags.join(", ")}` : ""}`);
    frame.name.title = frame.name.textContent ?? "";
    frame.level.style.display = level !== undefined ? "" : "none";
    frame.level.style.color = frame.name.style.color;
    text(frame.level, level !== undefined ? `${level}` : "");
    drawBars(frame, entity);
    // Cast bar.
    if (entity.cast) {
      const done = Math.min(1, Math.max(0, (now - entity.cast.start) / Math.max(entity.cast.length, 1e-6)));
      frame.cast.style.display = "block";
      frame.castFill.style.width = `${(entity.cast.channel ? 1 - done : done) * 100}%`;
      text(frame.castText, `${rules.skills[entity.cast.skill]?.name ?? "?"} ${Math.max(0, entity.cast.start + entity.cast.length - now).toFixed(1)}`);
    } else frame.cast.style.display = "none";
    drawAuras(frame, entity, now);
  }

  // Buffs and debuffs: an icon each, edged blue or red, with its stacks and the time left under it,
  // and a tooltip - its name, what it does, the time left - while the pointer is on it.
  const auraTip = el("div", `position: fixed; z-index: 960; padding: 6px 8px; max-width: 260px; pointer-events: none; display: none; ${PANEL}`, document.body);
  let hovered: { frame: Frame; magic: number; entity: number } | null = null;
  const shortTime = (s: number): string => (s >= 3600 ? `${Math.floor(s / 3600)}h` : s >= 60 ? `${Math.floor(s / 60)}m` : `${Math.ceil(s)}s`);

  function auraTooltip(entity: MirroredEntity, aura: AuraState, now: number): string {
    const skill = rules.skills[aura.skill];
    if (!skill) return "?";
    const debuff = skill.display === "debuff";
    // Its numbers worked out where the own character put it on; as formulas for anyone else's.
    const mine = aura.caster === ownId();
    const view = mine ? { rank: mirror.own.spells.find((sp) => sp.skill === aura.skill)?.level ?? 1, stat: (i: number) => mirror.entities.get(ownId())?.stats.get(i) } : undefined;
    const lines = describeSkill(rules, skill, view).filter((line, i) => i > 0 || !/^(An effect|Cast at|Always on)/.test(line));
    const caster = mine ? "" : mirror.entities.get(aura.caster)?.name ?? "";
    const left = aura.ends > 0 ? `${durationText(Math.max(0, aura.ends - now))} left` : "";
    const escape = (t: string): string => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    return `<div style="display:flex; gap:8px; align-items:center; margin-bottom:4px;">${iconHtml(skillIcon(skill), 28)}<div><b style="color:${debuff ? "#ff8a7a" : "#8cc8ff"};">${escape(skill.name)}</b>${aura.stacks > 1 ? ` ×${aura.stacks}` : ""}<br><span style="color:#aaa; font-size:10px;">${debuff ? "Debuff" : "Buff"}${caster ? ` · from ${escape(caster)}` : ""}${entity.id === ownId() ? "" : ` · on ${escape(entity.name)}`}</span></div></div>${lines.map((l) => `<div>${escape(l)}</div>`).join("")}${left ? `<div style="margin-top:4px; color:${GOLD};">${left}</div>` : ""}`;
  }

  function drawAuras(frame: Frame, entity: MirroredEntity, now: number): void {
    const signature = `${entity.id}:${entity.auras.map((a) => `${a.magic}.${a.stacks}`).join("|")}`;
    if (frame.auras.dataset.sig !== signature) {
      frame.auras.dataset.sig = signature;
      frame.auras.innerHTML = "";
      for (const aura of entity.auras) {
        const skill = rules.skills[aura.skill];
        const debuff = skill?.display === "debuff";
        const box = el("div", `position: relative; width: 26px; flex: none; text-align: center;`, frame.auras);
        const face = el("div", `position: relative; width: 26px; height: 26px; border-radius: 3px; overflow: hidden; border: 1px solid ${debuff ? "#d0503f" : "#4a96d0"}; box-shadow: 0 0 0 1px #000; box-sizing: border-box; background: #120f0a;`, box);
        iconFace(face, skillIcon(skill));
        if (aura.stacks > 1) el("div", "position: absolute; right: 1px; bottom: 0; font: 700 10px/1 system-ui, sans-serif; color: #fff; text-shadow: 0 1px 1px #000, 0 0 2px #000;", face).textContent = String(aura.stacks);
        const time = el("div", "font: 600 9px/1.2 system-ui, sans-serif; color: #ddd; text-shadow: 0 1px 1px #000; height: 11px;", box);
        time.dataset.ends = String(aura.ends);
        box.addEventListener("mouseenter", () => (hovered = { frame, magic: aura.magic, entity: entity.id }));
        box.addEventListener("mousemove", (e) => {
          auraTip.style.left = `${Math.min(window.innerWidth - auraTip.offsetWidth - 8, e.clientX + 14)}px`;
          auraTip.style.top = `${Math.max(8, Math.min(window.innerHeight - auraTip.offsetHeight - 8, e.clientY + 14))}px`;
        });
        box.addEventListener("mouseleave", () => {
          hovered = null;
          auraTip.style.display = "none";
        });
      }
      if (hovered?.frame === frame && !entity.auras.some((a) => a.magic === hovered!.magic)) {
        hovered = null;
        auraTip.style.display = "none";
      }
    }
    // The time left, each frame.
    for (const time of frame.auras.querySelectorAll<HTMLElement>("[data-ends]")) {
      const ends = Number(time.dataset.ends);
      text(time, ends > 0 ? shortTime(Math.max(0, ends - now)) : "");
    }
    if (hovered?.frame === frame) {
      const aura = entity.auras.find((a) => a.magic === hovered!.magic);
      if (aura && hovered.entity === entity.id) {
        const html = auraTooltip(entity, aura, now);
        if (auraTip.dataset.html !== html) auraTip.innerHTML = auraTip.dataset.html = html;
        auraTip.style.display = "";
      }
    }
  }

  return {
    barSlot: bar,
    update(targetId) {
      const now = mirror.serverTime();
      const own = mirror.entities.get(ownId());
      drawFrame(ownFrame, own, now, false);
      ownFrame.root.classList.toggle("aiworld-in-combat", !!own && mirror.own.inCombat);
      const experience = options.experience?.() ?? null;
      if (experience) {
        xpBarFill.style.width = `${Math.round(Math.min(1, experience.fraction) * 1000) / 10}%`;
        text(xpBarText, experience.label);
        const width = `${Math.max(200, bar.offsetWidth)}px`;
        if (xpBar.style.width !== width) xpBar.style.width = width;
      }
      xpBar.style.display = experience ? "block" : "none";
      const target = targetId ? mirror.entities.get(targetId) : undefined;
      drawFrame(targetFrame, target, now, true);
      // A frame that went away takes its tooltip with it.
      if (hovered && ((hovered.frame === targetFrame && !target) || (hovered.frame === ownFrame && !own))) {
        hovered = null;
        auraTip.style.display = "none";
      }
      // The own cast bar.
      if (own?.cast) {
        const done = Math.min(1, Math.max(0, (now - own.cast.start) / Math.max(own.cast.length, 1e-6)));
        castBar.style.display = "block";
        castFill.style.width = `${(own.cast.channel ? 1 - done : done) * 100}%`;
        text(castText, `${rules.skills[own.cast.skill]?.name ?? "?"}  ${Math.max(0, own.cast.start + own.cast.length - now).toFixed(1)}`);
      } else castBar.style.display = "none";
      deadBox.style.display = own && own.flags & (1 << FLAG.dead) ? "block" : "none";
    },
    chat,
    log(events) {
      const nameOf = (id: number) => mirror.entities.get(id)?.name ?? `#${id}`;
      for (const event of events) {
        // Swings and visual effects are seen, not read.
        if (event.kind === EVENT_KIND.animation || event.kind === EVENT_KIND.effect) continue;
        chat.add("combat", describeEvent(rules, event, nameOf));
      }
    },
    say(line) {
      chat.add("system", line);
    },
    dispose() {
      chat.dispose();
      style.remove();
      for (const e of [ownFrame.root, targetFrame.root, castBar, bar, xpBar, deadBox, auraTip]) e.remove();
    },
  };
}
