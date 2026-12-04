// A whole world as one picture, without loading the game: land and heights, sea and rivers, zone
// borders, roads, bridges and places, north (+z) up, with a grid in world coordinates.
//   npm run probe -- scripts/tools/worldMap.mjs [config] [seeds] [options]
//   config   a name in public/configs, or "default" (the full game)
//   seeds    one, or several split by commas
//   size=N   the picture's longer side, pixels (1200)
//   at=x,z,m only the square m metres across round x,z
//   dim=id   another of the config's dimensions
//   out=dir  where the pictures go (maps/)
// Writes <out>/<config>-<seed>.png, and a .txt beside it listing the numbered places.
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { loadContentFromDisk } from "../diskContent.mjs";
import { createTerrainSampler } from "../../src/world/terrain/terrainSampler.ts";
import { SEA_LEVEL } from "../../src/world/cells/areaField.ts";

const options = {};
const plain = [];
for (const arg of process.argv.slice(2)) {
  const eq = arg.indexOf("=");
  if (eq > 0) options[arg.slice(0, eq)] = arg.slice(eq + 1);
  else plain.push(arg);
}
const config = plain[0] ?? "default";
const seeds = (plain[1] ?? "1338").split(",").map(Number);
const SIZE = Number(options.size ?? 1200);
const outDir = options.out ?? "maps";

console.info = () => {};
const log = console.log;
const quiet = (run) => {
  console.log = (...a) => (String(a[0]).startsWith("[") ? undefined : log(...a));
  try { return run(); } finally { console.log = log; }
};

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * Math.max(0, Math.min(1, t)));
/** A zone's own tint, steady for its biome's id. */
function biomeTint(id) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return [80 + (h % 90), 100 + ((h >> 8) % 70), 50 + ((h >> 16) % 60)];
}

/** Digits and a minus sign, 3 x 5. */
const GLYPHS = { 0: "75557", 1: "262227", 2: "71747", 3: "71717", 4: "55711", 5: "74717", 6: "74757", 7: "71111", 8: "75757", 9: "75717", "-": "00700" };

const { content } = quiet(() => loadContentFromDisk(config, options.dim ?? null));
mkdirSync(outDir, { recursive: true });

for (const seed of seeds) {
  const started = performance.now();
  const world = quiet(() => createTerrainSampler(seed, content));
  const { sampleTerrain } = world;

  // The square or rectangle to draw: asked for, or round all the land.
  let minX, maxX, minZ, maxZ;
  if (options.at) {
    const [x, z, span] = options.at.split(",").map(Number);
    [minX, maxX, minZ, maxZ] = [x - span / 2, x + span / 2, z - span / 2, z + span / 2];
  } else {
    const reach = world.worldExtent;
    const step = reach / 100;
    [minX, maxX, minZ, maxZ] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let z = -reach; z <= reach; z += step) {
      for (let x = -reach; x <= reach; x += step) {
        if (!sampleTerrain(x, z).isLand) continue;
        minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
      }
    }
    const margin = step * 4;
    minX -= margin; maxX += margin; minZ -= margin; maxZ += margin;
  }
  const scale = Math.max(maxX - minX, maxZ - minZ) / SIZE; // metres a pixel
  const width = Math.round((maxX - minX) / scale);
  const height = Math.round((maxZ - minZ) / scale);
  const rgb = new Uint8Array(width * height * 3);
  const heights = new Float64Array(width * height);
  const samples = new Array(width * height);
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const s = sampleTerrain(minX + (i + 0.5) * scale, maxZ - (j + 0.5) * scale);
      const k = j * width + i;
      heights[k] = s.height;
      samples[k] = [s.waterSurface, s.primaryBiome.id, s.primaryAreaId, s.isLand];
    }
  }
  const set = (i, j, c) => {
    if (i < 0 || j < 0 || i >= width || j >= height) return;
    const k = (j * width + i) * 3;
    rgb[k] = c[0]; rgb[k + 1] = c[1]; rgb[k + 2] = c[2];
  };
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const k = j * width + i;
      const [water, biome, area, isLand] = samples[k];
      const h = heights[k];
      let c;
      if (h < water) {
        // Rivers at their own level above the sea are a lighter blue than the sea and sunk beds.
        const shallow = water > SEA_LEVEL + 0.5 ? [90, 175, 225] : [60, 130, 185];
        c = mix(shallow, [20, 55, 100], (water - h) / 14);
      } else {
        c = mix(biomeTint(biome), [235, 232, 225], (h - 20) / 110);
        if (h < water + 1.5) c = mix(c, [205, 190, 135], 0.7);
        // Lit from the north-west.
        const dx = heights[k] - heights[i > 0 ? k - 1 : k];
        const dz = heights[k] - heights[j > 0 ? k - width : k];
        const shade = 1 + Math.max(-0.45, Math.min(0.35, ((dx + dz) / scale) * 0.7));
        c = c.map((v) => Math.min(255, v * shade));
        if (isLand && i > 0 && j > 0 && (samples[k - 1][2] !== area || samples[k - width][2] !== area)) c = mix(c, [255, 255, 255], 0.45);
      }
      set(i, j, c);
    }
  }

  const px = (x) => Math.round((x - minX) / scale);
  const py = (z) => Math.round((maxZ - z) / scale);
  const dot = (i, j, r, c, shape = "square") => {
    for (let y = -r; y <= r; y++) {
      for (let x = -r; x <= r; x++) {
        if (shape === "round" && x * x + y * y > r * r + 1) continue;
        if (shape === "diamond" && Math.abs(x) + Math.abs(y) > r) continue;
        set(i + x, j + y, c);
      }
    }
  };
  const line = (a, b, r, c) => {
    const n = Math.max(1, Math.ceil(Math.hypot(px(b.x) - px(a.x), py(b.z) - py(a.z))));
    for (let k = 0; k <= n; k++) dot(px(a.x + ((b.x - a.x) * k) / n), py(a.z + ((b.z - a.z) * k) / n), r, c);
  };
  const text = (str, i, j, c, size = 2) => {
    [...str].forEach((ch, n) => {
      const rows = GLYPHS[ch];
      for (let y = 0; y < 5; y++) {
        for (let x = 0; x < 3; x++) {
          if (!(Number(rows[y]) & (4 >> x))) continue;
          for (let a = 0; a < size; a++) for (let b = 0; b < size; b++) set(i + (n * 4 + x) * size + a, j + y * size + b, c);
        }
      }
    });
  };
  const label = (str, i, j) => {
    for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1], [-1, -1]]) text(str, i + ox, j + oy, [0, 0, 0]);
    text(str, i, j, [255, 255, 255]);
  };

  // The grid: a round step giving some eight lines across.
  const gridStep = [100, 200, 250, 500, 1000, 2000, 5000].find((s) => (Math.max(maxX - minX, maxZ - minZ)) / s <= 10) ?? 10000;
  const faint = (i, j) => {
    if (i < 0 || j < 0 || i >= width || j >= height) return;
    const k = (j * width + i) * 3;
    for (let n = 0; n < 3; n++) rgb[k + n] = rgb[k + n] * 0.75;
  };
  for (let x = Math.ceil(minX / gridStep) * gridStep; x < maxX; x += gridStep) {
    for (let j = 0; j < height; j += 2) faint(px(x), j);
    text(String(x), px(x) + 3, 3, [255, 255, 255]);
  }
  for (let z = Math.ceil(minZ / gridStep) * gridStep; z < maxZ; z += gridStep) {
    for (let i = 0; i < width; i += 2) faint(i, py(z));
    text(String(z), 3, py(z) + 3, [255, 255, 255]);
  }

  for (const road of world.roads.stretches) {
    for (let i = 1; i < road.points.length; i++) line(road.points[i - 1], road.points[i], road.roadClass === "road" ? 1 : 0, [90, 55, 30]);
  }
  for (const bridge of world.bridges) {
    for (let i = 1; i < bridge.points.length; i++) line(bridge.points[i - 1], bridge.points[i], 2, [255, 120, 0]);
  }

  const places = [];
  const place = (x, z, name, r, color, shape) => {
    if (x < minX || x > maxX || z < minZ || z > maxZ) return;
    places.push({ x, z, name });
    dot(px(x), py(z), r + 1, [0, 0, 0], shape);
    dot(px(x), py(z), r, color, shape);
    label(String(places.length), px(x) + r + 3, py(z) - 5);
  };
  for (const s of world.settlements) place(s.x, s.z, `settlement: ${s.name}`, 5, [255, 220, 40], "square");
  // A settlement is a feature too, listed already.
  for (const f of world.features) if (f.kind.type !== "settlement") place(f.x, f.z, f.kind.name, 4, [230, 50, 50], "round");
  for (const m of world.caveMouths) place(m.x, m.z, "cave mouth", 5, [200, 90, 255], "diamond");

  const name = `${config}-${seed}${options.dim ? `-${options.dim}` : ""}${options.at ? `-at${options.at.replace(/,/g, "_")}` : ""}`;
  writeFileSync(`${outDir}/${name}.png`, png(rgb, width, height));
  const list = places.map((p, i) => `${String(i + 1).padStart(3)}  ${Math.round(p.x)}, ${Math.round(p.z)}  ${p.name}`);
  const head = `${config}, seed ${seed}: ${scale.toFixed(1)} m a pixel, grid ${gridStep} m; ${world.settlements.length} settlements, ${world.riverProfiles.length} rivers at their own level, ${world.bridges.length} bridges, ${world.caveMouths.length} cave mouths`;
  writeFileSync(`${outDir}/${name}.txt`, `${head}\n${list.join("\n")}\n`);
  log(`${outDir}/${name}.png  ${width} x ${height}, ${((performance.now() - started) / 1000).toFixed(1)} s\n  ${head}`);
}

function png(pixels, w, h) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(pixels.buffer, y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    let crc = ~0;
    for (const b of td) {
      crc ^= b;
      for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
    const c = Buffer.alloc(4);
    c.writeUInt32BE(~crc >>> 0);
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
