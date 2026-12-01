import { areaPixels, type PlacedMarker } from "../map/markers";
import { iconCell } from "./icons";
import { TITLE_FONT } from "./theme";

/** Atlases by URL, loading or loaded; `onLoad` asks for a redraw when one arrives. */
const atlases = new Map<string, HTMLImageElement>();
function atlas(url: string, onLoad: () => void): HTMLImageElement | null {
  let image = atlases.get(url);
  if (!image) {
    image = new Image();
    image.src = url;
    image.addEventListener("load", onLoad, { once: true });
    atlases.set(url, image);
  }
  return image.complete && image.naturalWidth > 0 ? image : null;
}

/**
 * Draws placed markers (map/markers.ts) into a map view's canvas: areas as soft circles, dots, icons
 * from their atlas or their glyph in their colour, names, a count on a cluster, and those pinned to
 * the ring as a small arrow pointing out.
 */
export function drawMarkers(ctx: CanvasRenderingContext2D, placed: readonly PlacedMarker[], toScreen: (x: number, z: number) => { x: number; y: number }, onLoad: () => void): void {
  for (const p of placed) {
    const { kind } = p;
    ctx.save();
    if (p.edge !== null) {
      ctx.translate(p.x, p.y);
      ctx.rotate(p.edge);
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(5, 3);
      ctx.lineTo(-5, 3);
      ctx.closePath();
      ctx.fillStyle = kind.colour;
      ctx.strokeStyle = "#000";
      ctx.lineWidth = 1.5;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      continue;
    }
    if (kind.shape === "area") {
      const r = Math.max(kind.size / 2, areaPixels(p.marker, toScreen));
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = kind.colour;
      ctx.globalAlpha = 0.18;
      ctx.fill();
      ctx.globalAlpha = 0.75;
      ctx.strokeStyle = kind.colour;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    } else if (kind.shape === "dot") {
      ctx.beginPath();
      ctx.arc(p.x, p.y, kind.size / 2, 0, Math.PI * 2);
      ctx.fillStyle = kind.colour;
      ctx.strokeStyle = "rgba(0, 0, 0, 0.85)";
      ctx.lineWidth = 1;
      ctx.fill();
      ctx.stroke();
    } else if (kind.shape === "label") {
      ctx.font = `600 ${kind.size}px ${TITLE_FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(0, 0, 0, 0.85)";
      // Over its point rather than on it, so it does not hide what stands there.
      const y = p.y - kind.size * 1.6;
      ctx.strokeText(p.marker.title, p.x, y);
      ctx.fillStyle = kind.colour;
      ctx.fillText(p.marker.title, p.x, y);
    } else {
      const cell = kind.icon ? iconCell(kind.icon) : null;
      const image = cell ? atlas(cell.url, onLoad) : null;
      if (cell && image) {
        const w = image.naturalWidth / cell.columns;
        const h = image.naturalHeight / cell.rows;
        ctx.drawImage(image, cell.column * w, cell.row * h, w, h, p.x - kind.size / 2, p.y - kind.size / 2, kind.size, kind.size);
      } else {
        ctx.font = `700 ${kind.size}px ${TITLE_FONT}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#000";
        ctx.strokeText(kind.glyph, p.x, p.y);
        ctx.fillStyle = kind.colour;
        ctx.fillText(kind.glyph, p.x, p.y);
      }
    }
    if (p.count > 1) {
      ctx.font = `700 9px sans-serif`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#000";
      ctx.strokeText(String(p.count), p.x + kind.size / 3, p.y);
      ctx.fillStyle = "#fff";
      ctx.fillText(String(p.count), p.x + kind.size / 3, p.y);
    }
    ctx.restore();
  }
}

/** Every marker under a CSS pixel, topmost first - an area counts anywhere inside it. */
export function markersAt(placed: readonly PlacedMarker[], x: number, y: number, toScreen: (x: number, z: number) => { x: number; y: number }): PlacedMarker[] {
  const out: PlacedMarker[] = [];
  for (let i = placed.length - 1; i >= 0; i--) {
    const p = placed[i];
    const reach = p.kind.shape === "area" && p.edge === null ? Math.max(p.kind.size / 2, areaPixels(p.marker, toScreen)) : Math.max(6, p.kind.size / 2);
    if (Math.hypot(p.x - x, p.y - y) <= reach) out.push(p);
  }
  // Points before the areas they stand in: the "!" under the pointer matters more than the circle round it.
  return out.sort((a, b) => Number(a.kind.shape === "area") - Number(b.kind.shape === "area"));
}

const escape = (t: string): string => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const MARK_COLOURS: Record<string, string> = { "!": "#f2d64b", "?": "#f2d64b", "!grey": "#9a9a9a", "?grey": "#9a9a9a" };

/** The tooltip of what is under the pointer on a map: each marker's title and its detail lines - a
 *  quest giver's quests with their objectives, a quest area's objectives - at once, not the browser's
 *  slow title. */
export function markerTooltip(hits: readonly PlacedMarker[]): string {
  const seen = new Set<string>();
  const blocks: string[] = [];
  for (const hit of hits.slice(0, 4)) {
    const title = hit.marker.title || hit.kind.name;
    const key = `${title}|${(hit.marker.detail ?? []).map((l) => l.text).join("|")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const lines = [`<b style="color:${hit.kind.colour};">${escape(title)}</b>${hit.count > 1 ? ` <span style="color:#aaa">(+${hit.count - 1})</span>` : ""}`];
    if (hit.kind.shape === "area" && !hit.marker.detail?.length) lines.push(`<span style="color:#aaa">${escape(hit.kind.name)}</span>`);
    for (const line of hit.marker.detail ?? []) {
      if (line.kind === "quest") lines.push(`<span style="color:${MARK_COLOURS[line.mark ?? ""] ?? "#f2d64b"}; font-weight:700;">${escape(line.mark?.[0] ?? "")}</span> <span style="color:#f0e6cc;">${escape(line.text)}</span>`);
      else lines.push(`<span style="color:${line.kind === "done" ? "#888" : "#d8ceb6"}; ${line.kind === "done" ? "text-decoration: line-through;" : ""} padding-left: 10px; display: inline-block;">- ${escape(line.text)}</span>`);
    }
    blocks.push(lines.join("<br>"));
  }
  return blocks.join(`<div style="height:1px; background:#4d3f26; margin:4px 0;"></div>`);
}

/** A tooltip element for a map view: shown by the pointer with what is under it, hidden off markers.
 *  It hangs off the page's body, not the map: `position: fixed` inside a transformed parent (the
 *  world map window is centred with a transform) is placed against that parent, not the screen. */
export function createMarkerTip(panel: string): { show: (hits: readonly PlacedMarker[], x: number, y: number) => void; hide: () => void; dispose: () => void } {
  const tip = document.createElement("div");
  tip.style.cssText = `position: fixed; z-index: 1200; padding: 6px 8px; max-width: 300px; pointer-events: none; display: none; font-size: 12px; line-height: 1.35; ${panel}`;
  document.body.appendChild(tip);
  let shown = "";
  return {
    show(hits, x, y) {
      if (hits.length === 0) {
        tip.style.display = "none";
        shown = "";
        return;
      }
      const html = markerTooltip(hits);
      if (html !== shown) tip.innerHTML = shown = html;
      tip.style.display = "";
      const w = tip.offsetWidth;
      const h = tip.offsetHeight;
      tip.style.left = `${Math.max(8, x + 16 + w > window.innerWidth - 8 ? x - 16 - w : x + 16)}px`;
      tip.style.top = `${Math.max(8, Math.min(window.innerHeight - h - 8, y + 12))}px`;
    },
    hide() {
      tip.style.display = "none";
      shown = "";
    },
    dispose() {
      tip.remove();
    },
  };
}

