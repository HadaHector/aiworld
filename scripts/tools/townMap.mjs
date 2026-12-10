// A world's settlements as 2D plans, without loading the game: each town on its ground (shaded
// heights, 1 m contours, water), its outline, square, gates, streets and the country roads near it,
// every house's footprint coloured by its building, its plot in the same colour (open ground grey),
// each plot border once (along a street brown, between plots dark, else dashed) and the plots'
// entrances (white onto their own street, yellow a corner plot's onto the other), and the plots'
// fences (stone grey and wide, wood orange) with their gates (white in front, yellow at the back), and
// each plot's front yard - between street and house, graded - lighter, and its yard props dark.
// North (+z) up.
//   npm run probe -- scripts/tools/townMap.mjs [config] [seed] [options]
//   config    a name in public/configs, or "default" (the full game)
//   seed      the world seed (1338)
//   towns=a,b only these settlements, by id or name
//   max=N     at most this many (12), the biggest first
//   scale=N   pixels per metre (2.5)
//   cols=N    plans per row (3)
//   out=dir   where the pictures go (maps/)
//   png=0     the SVG only, no PNG (the PNG is drawn by headless Chrome)
// Writes <out>/towns-<config>-<seed>.svg and .png.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { deflateSync } from "node:zlib";
import { loadContentFromDisk } from "../diskContent.mjs";
import { createTerrainSampler } from "../../src/world/terrain/terrainSampler.ts";
import { ROAD_HALF_WIDTH } from "../../src/world/roads/roadConfig.ts";

const options = {};
const plain = [];
for (const arg of process.argv.slice(2)) {
  const eq = arg.indexOf("=");
  if (eq > 0) options[arg.slice(0, eq)] = arg.slice(eq + 1);
  else plain.push(arg);
}
const config = plain[0] ?? "default";
const seed = Number(plain[1] ?? 1338);
const SCALE = Number(options.scale ?? 2.5);
const COLS = Number(options.cols ?? 3);
const MAX = Number(options.max ?? 12);
const outDir = options.out ?? "maps";
/** Metres of ground shown past a town's circle. */
const MARGIN = 25;
/** The painted road, as a share of its level ground (roadLayer paints to about 5.5 of 8 units). */
const PAINTED = 5.5 / 8;

console.info = () => {};
const log = console.log;
console.log = (...a) => (String(a[0]).startsWith("[") ? undefined : log(...a));
const started = performance.now();
const { content } = loadContentFromDisk(config);
const world = createTerrainSampler(seed, content);
console.log = log;
const built = performance.now();

const wanted = options.towns ? options.towns.split(",") : null;
let layouts = world.settlementLayouts
  .map((layout) => ({ layout, site: world.settlements[layout.siteId] }))
  .filter(({ layout, site }) => !wanted || wanted.includes(String(layout.siteId)) || wanted.includes(site.name));
layouts.sort((a, b) => b.layout.radius - a.layout.radius || a.layout.siteId - b.layout.siteId);
layouts = layouts.slice(0, MAX);
if (layouts.length === 0) {
  log(`no settlements${wanted ? ` named ${wanted.join(", ")}` : ""} in ${config} ${seed}`);
  process.exit(1);
}

// --- Colours ------------------------------------------------------------------------------------

// One colour per building drawn, far apart: the buildings in order of their ids round a palette.
const PALETTE = ["#e6194b", "#3cb44b", "#ffe119", "#4363d8", "#f58231", "#911eb4", "#42d4f4", "#f032e6", "#bfef45", "#fabed4", "#469990", "#dcbeff", "#9a6324", "#fffac8", "#800000", "#aaffc3", "#808000", "#ffd8b1", "#000075", "#a9a9a9"];
const buildingIds = [...new Set(layouts.flatMap(({ layout }) => layout.houses.map((house) => house.building.id)))].sort();
const buildingColour = (id) => PALETTE[buildingIds.indexOf(id) % PALETTE.length];
const yardColour = (id) => `${PALETTE[buildingIds.indexOf(id) % PALETTE.length]}66`;

// --- The ground under one plan, as an embedded PNG ------------------------------------------------

function png(pixels, w, h) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    pixels.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([length, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0);
  header.writeUInt32BE(h, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/** The ground of the square `size` metres across round (cx, cz), a pixel every `step` metres:
 *  green by height, shaded from the north-west, a line every metre of height, water blue. */
function groundImage(cx, cz, size, step) {
  const n = Math.ceil(size / step) + 1;
  const heights = new Float32Array(n * n);
  const water = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = cx - size / 2 + i * step;
      const z = cz + size / 2 - j * step;
      const sample = world.sampleTerrain(x, z);
      heights[j * n + i] = sample.height;
      water[j * n + i] = !sample.isLand || sample.lakeFactor > 0.5 || sample.waterGap < 0 ? 1 : 0;
    }
  }
  let low = Infinity;
  let high = -Infinity;
  for (const h of heights) {
    low = Math.min(low, h);
    high = Math.max(high, h);
  }
  const pixels = Buffer.alloc(n * n * 3);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      let rgb;
      if (water[k]) rgb = [120, 160, 205];
      else {
        const t = high > low ? (heights[k] - low) / (high - low) : 0.5;
        rgb = [150 + 60 * t, 175 + 45 * t, 120 + 60 * t];
        // Shade: the slope down toward the south-east darker.
        const right = heights[j * n + Math.min(n - 1, i + 1)];
        const below = heights[Math.min(n - 1, j + 1) * n + i];
        const shade = Math.max(-0.35, Math.min(0.35, ((heights[k] - right) + (heights[k] - below)) / step * 0.6));
        rgb = rgb.map((v) => v * (1 + shade));
        // A contour line wherever a whole metre lies between this pixel and the next.
        if (Math.floor(heights[k]) !== Math.floor(right) || Math.floor(heights[k]) !== Math.floor(below)) {
          const major = Math.floor(Math.max(heights[k], right, below)) % 5 === 0;
          rgb = rgb.map((v) => v * (major ? 0.72 : 0.86));
        }
      }
      for (let c = 0; c < 3; c++) pixels[k * 3 + c] = Math.max(0, Math.min(255, Math.round(rgb[c])));
    }
  }
  return { href: `data:image/png;base64,${png(pixels, n, n).toString("base64")}`, low, high };
}

// --- The plans ------------------------------------------------------------------------------------

const f = (v) => Math.round(v * 10) / 10;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const cellMetres = Math.max(...layouts.map(({ layout }) => layout.radius)) * 2 + MARGIN * 2;
const cell = cellMetres * SCALE;
const TITLE = 46;
const rows = Math.ceil(layouts.length / COLS);
const panels = [];

for (const [index, { layout, site }] of layouts.entries()) {
  const ox = (index % COLS) * cell;
  const oy = Math.floor(index / COLS) * (cell + TITLE);
  const half = cellMetres / 2;
  // World to panel pixels: +x right, +z up.
  const px = (x) => f((x - layout.x + half) * SCALE);
  const py = (z) => f((layout.z + half - z) * SCALE);
  const line = (points) => points.map((p) => `${px(p.x)},${py(p.z)}`).join(" ");
  const ground = groundImage(layout.x, layout.z, cellMetres, 2);
  const parts = [];
  parts.push(`<image href="${ground.href}" x="0" y="0" width="${f(cell)}" height="${f(cell)}" preserveAspectRatio="none"/>`);
  // The country roads near it: level ground, then the painted road.
  const near = world.roads.stretches.filter((stretch) => stretch.points.some((p) => Math.abs(p.x - layout.x) < half + 40 && Math.abs(p.z - layout.z) < half + 40));
  for (const road of near) parts.push(`<polyline points="${line(road.points)}" fill="none" stroke="#b8a888" stroke-opacity="0.45" stroke-width="${f(ROAD_HALF_WIDTH * 2 * road.widthScale * SCALE)}" stroke-linejoin="round" stroke-linecap="round"/>`);
  for (const road of near) parts.push(`<polyline points="${line(road.points)}" fill="none" stroke="#8a7656" stroke-width="${f(ROAD_HALF_WIDTH * 2 * PAINTED * road.widthScale * SCALE)}" stroke-linejoin="round" stroke-linecap="round"/>`);
  // The town's circle and its square.
  if (layout.outline) parts.push(`<polygon points="${line(layout.outline)}" fill="none" stroke="#333" stroke-opacity="0.5" stroke-dasharray="6 5"/>`);
  else parts.push(`<circle cx="${px(layout.x)}" cy="${py(layout.z)}" r="${f(layout.radius * SCALE)}" fill="none" stroke="#333" stroke-opacity="0.5" stroke-dasharray="6 5"/>`);
  // Plots, under the streets: each filled with its building's colour (open ground grey), then every
  // border once - along a street brown, between two plots dark, round the edge dashed.
  for (const plot of layout.plots ?? []) {
    const house = plot.house !== null ? layout.houses[plot.house] : null;
    if (plot.outline.length >= 3) parts.push(`<polygon points="${line(plot.outline)}" fill="${house ? yardColour(house.building.id) : "#99999955"}" stroke="none"/>`);
  }
  // Front yards (graded from the street up to the house): hatched lighter over their plot.
  for (const yard of layout.frontYards ?? []) parts.push(`<polygon points="${line(yard.outline)}" fill="#ffffff55" stroke="#ffffff99" stroke-width="1" stroke-dasharray="2 2"/>`);
  for (const edge of layout.plotEdges ?? []) {
    const [a, b] = edge.sides;
    const street = a <= -10 || b <= -10;
    const shared = a >= 0 && b >= 0;
    parts.push(`<polyline points="${line(edge.points)}" fill="none" stroke="${street ? "#6b4f2a" : "#2b2b2b"}" stroke-width="${shared ? 1.6 : 1.2}"${!street && !shared ? ' stroke-dasharray="4 3"' : ""}/>`);
  }
  // Streets: level ground, then the painted street.
  for (const street of layout.streets) parts.push(`<polyline points="${line(street.points)}" fill="none" stroke="#c9b48e" stroke-opacity="0.5" stroke-width="${f(ROAD_HALF_WIDTH * 2 * street.widthScale * SCALE)}" stroke-linejoin="round" stroke-linecap="round"/>`);
  for (const street of layout.streets) parts.push(`<polyline points="${line(street.points)}" fill="none" stroke="${street.kind === "main" ? "#7d6441" : "#9a8058"}" stroke-width="${f(ROAD_HALF_WIDTH * 2 * PAINTED * street.widthScale * SCALE)}" stroke-linejoin="round" stroke-linecap="round"/>`);
  parts.push(`<circle cx="${px(layout.square.x)}" cy="${py(layout.square.z)}" r="${f(layout.square.radius * SCALE)}" fill="#d9c7a0" stroke="#7d6441" stroke-width="1.5"/>`);
  // Houses: the footprint, its front marked.
  for (const house of layout.houses) {
    // Along the street (the front's normal turned a quarter) and back from it.
    const ax = -house.frontZ;
    const az = house.frontX;
    const corner = (a, b) => ({ x: house.x + ax * (house.width / 2) * a + house.frontX * (house.depth / 2) * b, z: house.z + az * (house.width / 2) * a + house.frontZ * (house.depth / 2) * b });
    const corners = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
    parts.push(`<polygon points="${line(corners)}" fill="${buildingColour(house.building.id)}" stroke="#222" stroke-width="1"><title>${esc(house.building.id)}</title></polygon>`);
    parts.push(`<polyline points="${line([corner(-0.8, 1), corner(0.8, 1)])}" fill="none" stroke="#fff" stroke-width="2"/>`);
  }
  // Fences (a stone wall grey and wide, a wooden fence brown), and the gates in them - a bar across
  // the gap, white in front, yellow at the back.
  for (const run of layout.fences ?? []) {
    const stone = /stone|wall/i.test(run.prop.id);
    parts.push(`<polyline points="${line(run.points)}" fill="none" stroke="${stone ? "#55554f" : "#e07b1a"}" stroke-width="${f(stone ? Math.max(4, 0.8 * SCALE) : Math.max(3, 0.35 * SCALE))}" stroke-linecap="butt"><title>${esc(run.prop.id)}</title></polyline>`);
  }
  for (const gate of layout.fenceGates ?? []) {
    const ax = gate.frontZ;
    const az = -gate.frontX;
    const w = gate.halfWidth;
    const rear = gate.prop.id !== "gardenGate";
    parts.push(`<polyline points="${line([{ x: gate.x - ax * w, z: gate.z - az * w }, { x: gate.x + ax * w, z: gate.z + az * w }])}" fill="none" stroke="${rear ? "#ffd24a" : "#ffffff"}" stroke-width="3"><title>${esc(gate.prop.id)}</title></polyline>`);
  }
  // Yard props: each one's footprint, dark.
  for (const prop of layout.yardProps ?? []) {
    const ax = prop.frontZ;
    const az = -prop.frontX;
    const c = (a, b) => ({ x: prop.x + ax * prop.halfWidth * a + prop.frontX * prop.halfDepth * b, z: prop.z + az * prop.halfWidth * a + prop.frontZ * prop.halfDepth * b });
    parts.push(`<polygon points="${line([c(-1, -1), c(1, -1), c(1, 1), c(-1, 1)])}" fill="#3a2a1a" fill-opacity="0.75" stroke="#000" stroke-width="0.5"><title>${esc(prop.prop.id)}</title></polygon>`);
  }
  for (const plot of layout.plots ?? []) {
    for (const [e, entrance] of plot.entrances.entries()) parts.push(`<circle cx="${f(px(entrance.x))}" cy="${f(py(entrance.z))}" r="2" fill="${e === 0 ? "#ffffff" : "#ffd24a"}" stroke="#222" stroke-width="0.5"/>`);
  }
  for (const gate of layout.gates) parts.push(`<circle cx="${px(gate.x)}" cy="${py(gate.z)}" r="5" fill="#c0392b" stroke="#fff" stroke-width="1.5"/>`);
  // A 10 m scale bar.
  parts.push(`<g transform="translate(10, ${f(cell - 14)})"><rect width="${f(10 * SCALE)}" height="5" fill="#222"/><text x="${f(10 * SCALE + 6)}" y="6" font-size="12" fill="#222">10 m</text></g>`);
  const plotted = (layout.plots ?? []).filter((p) => p.house !== null);
  const indoor = plotted.reduce((sum, p) => sum + layout.houses[p.house].width * layout.houses[p.house].depth, 0);
  const outdoor = plotted.reduce((sum, p) => sum + p.area, 0) - indoor;
  const onPlots = plotted.length;
  const title = `${site.name} - ${site.style.id} ${site.tier}`;
  const detail = `id ${layout.siteId} at (${Math.round(layout.x)}, ${Math.round(layout.z)}) - r ${Math.round(layout.radius)} m - ${layout.houses.length} houses${onPlots ? ` (${onPlots} on plots, yard:house ${(outdoor / Math.max(1, indoor)).toFixed(1)})` : ""}, ${layout.streets.length} streets - ground ${Math.round(ground.low)}..${Math.round(ground.high)} m`;
  panels.push(`<g transform="translate(${f(ox)}, ${f(oy)})"><text x="8" y="19" font-size="16" font-weight="600" fill="#222">${esc(title)}</text><text x="8" y="38" font-size="12" fill="#444">${esc(detail)}</text><g transform="translate(0, ${TITLE})"><clipPath id="clip${index}"><rect width="${f(cell)}" height="${f(cell)}"/></clipPath><g clip-path="url(#clip${index})">${parts.join("")}</g><rect width="${f(cell)}" height="${f(cell)}" fill="none" stroke="#999"/></g></g>`);
}

// The key: every building drawn, by colour.
const ids = buildingIds;
const keyTop = rows * (cell + TITLE) + 10;
const keyCols = 6;
const keyRowHeight = 24;
const key = ids.map((id, i) => `<g transform="translate(${f(10 + (i % keyCols) * 210)}, ${f(keyTop + Math.floor(i / keyCols) * keyRowHeight)})"><rect width="16" height="16" fill="${buildingColour(id)}" stroke="#222"/><text x="22" y="13" font-size="14" fill="#222">${esc(id)}</text></g>`).join("");
const width = Math.ceil(Math.min(COLS, layouts.length) * cell);
const height = Math.ceil(keyTop + Math.ceil(ids.length / keyCols) * keyRowHeight + 10);
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Segoe UI, Arial, sans-serif"><rect width="100%" height="100%" fill="#f4f1ea"/>${panels.join("")}${key}</svg>`;

mkdirSync(outDir, { recursive: true });
const base = `${outDir}/towns-${config}-${seed}`;
writeFileSync(`${base}.svg`, svg);
log(`${layouts.length} of ${world.settlementLayouts.length} settlements, world ${((built - started) / 1000).toFixed(1)} s`);
for (const { layout, site } of layouts) log(`  ${layout.siteId} ${site.name}: ${site.style.id} ${site.tier}, ${layout.houses.length} houses, ${layout.streets.length} streets`);
log(`wrote ${base}.svg`);

if (options.png !== "0") {
  const { launchChrome } = await import("../shot/cdp.mjs");
  const chrome = await launchChrome(width, height);
  try {
    await chrome.goto(pathToFileURL(resolve(`${base}.svg`)).href);
    for (let i = 0; i < 100 && (await chrome.eval("document.readyState")) !== "complete"; i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 300));
    writeFileSync(`${base}.png`, await chrome.screenshot());
    log(`wrote ${base}.png`);
  } finally {
    chrome.close();
  }
}
