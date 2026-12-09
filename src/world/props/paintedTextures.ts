import { Painter, type Clip } from "../foliage/treeTextures";
import { deriveSeed, mulberry32 } from "../rng";

/*
 * Painted textures (FEATURES.md, *Homestead*): a props-only material's colour and cut-out drawn
 * stroke by stroke, as the trees' and bushes' foliage is (treeTextures.ts's Painter) - a leaf with its
 * veins, a sunflower's face - rather than worked out pixel by pixel from noise. A material names one
 * by its `texture.painted`; it is baked in its pipeline's place (textureGen.ts), its height the
 * paint's own lightness (veins raised, the gaps between florets sunk).
 *
 * A leaf atlas is four cells (2x2), a leaf in each, its stalk at the cell's foot (fill's y 0) and its
 * tip at the top: on a card, v runs from the cell's foot (its stalk) up - see crops.ts's `card`.
 */

export const PAINTED_SIZE = 1024;

export interface PaintedBake {
  /** RGBA, alpha the cut-out (coverage); empty pixels carry the average colour. */
  rgba: Uint8Array;
  /** 0-1 per pixel: the surface's own relief. */
  height: Float32Array;
}

type Rgb = [number, number, number];

/** A smooth value noise, 0-1, `cells` across a unit square - for mottling. */
function noise(seed: number, x: number, y: number, cells: number): number {
  const fx = x * cells;
  const fy = y * cells;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const hash = (a: number, b: number): number => {
    let h = Math.imul(a + seed, 0x27d4eb2d) ^ Math.imul(b - seed, 0x165667b1);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    return ((h ^ (h >>> 13)) >>> 0) / 0x100000000;
  };
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const top = hash(ix, iy) + (hash(ix + 1, iy) - hash(ix, iy)) * sx;
  const bottom = hash(ix, iy + 1) + (hash(ix + 1, iy + 1) - hash(ix, iy + 1)) * sx;
  return top + (bottom - top) * sy;
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const scale = (a: Rgb, k: number): Rgb => [a[0] * k, a[1] * k, a[2] * k];
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

function cellClip(cell: number): Clip {
  const half = PAINTED_SIZE / 2;
  const x0 = (cell % 2) * half;
  const y0 = Math.floor(cell / 2) * half;
  return { x0, y0, x1: x0 + half, y1: y0 + half };
}

/** The painter's pixels, and a height from their lightness. */
function finish(painter: Painter): PaintedBake {
  const rgba = painter.finish();
  const height = new Float32Array(PAINTED_SIZE * PAINTED_SIZE);
  for (let i = 0; i < height.length; i++) {
    const lum = (rgba[i * 4] * 0.3 + rgba[i * 4 + 1] * 0.59 + rgba[i * 4 + 2] * 0.11) / 255;
    height[i] = lum * (rgba[i * 4 + 3] / 255);
  }
  return { rgba, height };
}

/**
 * A sunflower's leaves: broad, heart-shaped, pointed, finely toothed, on a short stalk - a pale midrib
 * and veins arching from it, each half a shade apart, the green mottled; one of the four going yellow
 * at its tip and edges, as the lower leaves do.
 */
function sunflowerLeaf(seed: number): PaintedBake {
  const painter = new Painter(PAINTED_SIZE);
  const rng = mulberry32(deriveSeed(seed, 7311));
  for (let cell = 0; cell < 4; cell++) {
    const clip = cellClip(cell);
    const base: Rgb = mix([0.17, 0.36, 0.08], [0.24, 0.42, 0.1], rng());
    const vein: Rgb = [0.5, 0.64, 0.28];
    const yellowing = cell === 3 ? 0.6 + rng() * 0.3 : rng() * 0.15;
    const width = 0.4 + rng() * 0.06;
    const lean = (rng() - 0.5) * 0.06;
    const n = cell * 97 + 13;
    painter.fill(clip, (x, y) => {
      const stalkEnd = 0.12;
      const t = (y - 0.03) / 0.95;
      if (t < 0 || t > 1) return null;
      const mid = 0.5 + lean * t * t;
      const dx = x - mid;
      const ax = Math.abs(dx);
      const px = PAINTED_SIZE / 2;
      if (t < stalkEnd) {
        const w = 0.016;
        const cover = clamp01((w - ax) * px + 0.5);
        if (cover <= 0) return null;
        const c = scale(base, 0.75 + 0.4 * (1 - ax / w));
        return [cover, c[0], c[1], c[2]];
      }
      const u = (t - stalkEnd) / (1 - stalkEnd);
      // Heart-shaped: wide near its foot (two rounded lobes), narrowing to a long point.
      let half = width * 0.5 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.12 + u * 0.88)), 0.75) * (1 - 0.25 * u);
      half *= 1 + 0.03 * Math.sin(u * 70 + (dx > 0 ? 0 : 1.7)); // teeth
      const edge = (half - ax) * px;
      const cover = clamp01(edge + 0.5);
      if (cover <= 0) return null;
      const side = ax / Math.max(1e-6, half); // 0 at the midrib, 1 at the edge
      // Veins: the midrib, and veins sweeping up and out from it every so often.
      const midrib = ax < 0.006 + 0.008 * (1 - u) ? 1 : 0;
      const phase = (u - ax * 1.1) * 9;
      const lateral = Math.max(0, 1 - Math.abs(phase - Math.round(phase)) * 2 * 9) * (1 - side * 0.7) * (u > 0.04 ? 1 : 0);
      const mottle = noise(n, x, y, 9) * 0.6 + noise(n + 5, x, y, 31) * 0.4;
      let c = scale(base, (dx > 0 ? 1.07 : 0.92) * (0.86 + 0.24 * mottle));
      // Each panel between veins bulging a little: lighter in its middle.
      const between = Math.abs(phase - Math.round(phase)) * 2;
      c = scale(c, 0.93 + 0.1 * between);
      c = mix(c, vein, Math.max(midrib * 0.85, lateral * 0.55));
      const yellow = clamp01((u + side * 0.6 - 1.1 + yellowing) * 2.2) * yellowing;
      c = mix(c, [0.62, 0.55, 0.16], yellow * (0.6 + 0.4 * mottle));
      if (edge < 2.2) c = scale(c, 0.8);
      return [cover, c[0], c[1], c[2]];
    });
  }
  return finish(painter);
}

/**
 * A cabbage's outer leaves: broad and round, waxy blue-green, a thick pale midrib and pale veins
 * fanning from it, the edge waved and a little darker, purple-tinged; two of the four with holes the
 * caterpillars ate.
 */
function cabbageLeaf(seed: number): PaintedBake {
  const painter = new Painter(PAINTED_SIZE);
  const rng = mulberry32(deriveSeed(seed, 5527));
  for (let cell = 0; cell < 4; cell++) {
    const clip = cellClip(cell);
    const base: Rgb = mix([0.3, 0.47, 0.38], [0.38, 0.55, 0.4], rng());
    const rib: Rgb = [0.78, 0.84, 0.66];
    const rim: Rgb = [0.3, 0.33, 0.36];
    const holes = cell === 1 || cell === 2 ? Array.from({ length: 3 + Math.floor(rng() * 4) }, () => ({ x: 0.3 + rng() * 0.4, y: 0.4 + rng() * 0.45, r: 0.012 + rng() * 0.025 })) : [];
    const wave = rng() * 6;
    const n = cell * 61 + 7;
    painter.fill(clip, (x, y) => {
      const px = PAINTED_SIZE / 2;
      // The blade: a round-ended oval, its edge waved; the midrib broad at its foot.
      const cx = 0.5;
      const cy = 0.56;
      const dx = x - cx;
      const dy = y - cy;
      const angle = Math.atan2(dy, dx);
      const radius = 1 + 0.045 * Math.sin(angle * 9 + wave) + 0.025 * Math.sin(angle * 23 + wave * 2);
      const r = Math.hypot(dx / 0.47, dy / 0.42) / radius;
      const blade = (1 - r) * 0.42 * px;
      const ribHalf = y < 0.97 ? 0.045 * (1 - y * 0.75) : 0;
      const ribEdge = y > 0.02 ? (ribHalf - Math.abs(dx)) * px : -1;
      const cover = clamp01(Math.max(blade, ribEdge) + 0.5);
      if (cover <= 0) return null;
      for (const hole of holes) if (Math.hypot(x - hole.x, (y - hole.y) * 1.3) < hole.r * (1 + 0.3 * Math.sin(angle * 5))) return null;
      const mottle = noise(n, x, y, 7) * 0.55 + noise(n + 3, x, y, 27) * 0.45;
      let c = scale(base, (dx > 0 ? 1.05 : 0.94) * (0.85 + 0.25 * mottle));
      // Veins fanning out of the midrib, curving up.
      const fan = Math.atan2(y - 0.05, Math.abs(dx) + 0.02);
      const veinPhase = fan * 5.2 + Math.hypot(dx, y - 0.05) * 3;
      const vein = Math.max(0, 1 - Math.abs(veinPhase - Math.round(veinPhase)) * 2 * 7) * clamp01(1 - r * 0.9);
      const between = Math.abs(veinPhase - Math.round(veinPhase)) * 2;
      c = scale(c, 0.9 + 0.14 * between); // blistered between the veins
      c = mix(c, rib, vein * 0.35);
      if (ribEdge > 0) c = mix(c, rib, clamp01(ribEdge / 3) * 0.6);
      c = mix(c, rim, clamp01((r - 0.8) * 4) * 0.6);
      if (blade > 0 && blade < 2.5 && ribEdge <= 0) c = scale(c, 0.8);
      return [cover, c[0], c[1], c[2]];
    });
  }
  return finish(painter);
}

/** A sunflower's petals, the same for its face and its back (one roll of `seed`): two rings of
 *  pointed petals round its middle, out to the texture's rim. */
function paintPetals(painter: Painter, seed: number, colour: Rgb, back: boolean): void {
  const rng = mulberry32(deriveSeed(seed, 4409));
  const size = PAINTED_SIZE;
  const centre = size / 2;
  const clip: Clip = { x0: 0, y0: 0, x1: size, y1: size };
  for (let ring = 0; ring < 2; ring++) {
    const count = ring === 0 ? 21 : 20;
    const turn = rng() * Math.PI * 2;
    for (let k = 0; k < count; k++) {
      const a = turn + ((k + (rng() - 0.5) * 0.35) / count) * Math.PI * 2;
      const dirX = Math.cos(a);
      const dirY = Math.sin(a);
      const from = size * (0.19 + rng() * 0.02);
      const length = size * (ring === 0 ? 0.27 + rng() * 0.03 : 0.24 + rng() * 0.03);
      const width = size * (0.075 + rng() * 0.02);
      const shade = (ring === 0 ? 0.82 : 1) * (0.88 + rng() * 0.17);
      const tone: Rgb = back ? mix(colour, [0.62, 0.66, 0.22], 0.25 * rng()) : colour;
      painter.leaf(centre + dirX * from, centre + dirY * from, dirX, dirY, length, width, tone, shade, clip);
    }
  }
}

/**
 * A sunflower's face: its petals, and its disc of florets packed in their spirals (the golden angle,
 * as they grow) - dark brown, a yellow ring of open florets at its rim, greenish at its very middle.
 */
function sunflowerHead(seed: number): PaintedBake {
  const painter = new Painter(PAINTED_SIZE);
  paintPetals(painter, seed, [1, 0.8, 0.14], false);
  const discR = 0.22;
  const florets = 1400;
  const golden = Math.PI * (3 - Math.sqrt(5));
  const spacing = discR * Math.sqrt(Math.PI / florets);
  painter.fill({ x0: 0, y0: 0, x1: PAINTED_SIZE, y1: PAINTED_SIZE }, (x, y) => {
    const dx = x - 0.5;
    const dy = y - 0.5;
    const r = Math.hypot(dx, dy);
    const edge = (discR - r) * PAINTED_SIZE;
    if (edge < -0.5) return null;
    const cover = clamp01(edge + 0.5);
    const rr = r / discR;
    // The nearest floret: its number goes as the square of its distance out.
    const n0 = Math.round(florets * rr * rr);
    let best = Infinity;
    for (let k = Math.max(0, n0 - 70); k <= Math.min(florets, n0 + 70); k++) {
      const fr = discR * Math.sqrt(k / florets);
      const fa = k * golden;
      const d = Math.hypot(dx - Math.cos(fa) * fr, dy - Math.sin(fa) * fr);
      if (d < best) best = d;
    }
    const bump = clamp01(1 - best / (spacing * 0.75));
    let c: Rgb = mix([0.09, 0.05, 0.02], [0.34, 0.2, 0.07], bump);
    c = mix(c, [0.24, 0.24, 0.08], clamp01((0.28 - rr) * 4)); // its green middle
    c = mix(c, scale([0.62, 0.4, 0.07], 0.5 + bump * 0.6), clamp01((rr - 0.8) * 5)); // its rim in flower
    // Domed: lighter toward its top left.
    c = scale(c, 1 + 0.25 * (-dx + dy) / discR * (1 - rr * 0.5));
    return [cover, c[0], c[1], c[2]];
  });
  return finish(painter);
}

/** A sunflower's back: its petals' paler undersides, a ring of pointed green bracts over their foot
 *  and the green back of the disc, ribbed out from its stalk. */
function sunflowerBack(seed: number): PaintedBake {
  const painter = new Painter(PAINTED_SIZE);
  paintPetals(painter, seed, [0.92, 0.74, 0.2], true);
  const rng = mulberry32(deriveSeed(seed, 8831));
  const size = PAINTED_SIZE;
  const clip: Clip = { x0: 0, y0: 0, x1: size, y1: size };
  for (let ring = 0; ring < 2; ring++) {
    const count = ring === 0 ? 18 : 16;
    const turn = rng() * Math.PI * 2;
    for (let k = 0; k < count; k++) {
      const a = turn + ((k + (rng() - 0.5) * 0.4) / count) * Math.PI * 2;
      const from = size * 0.1;
      const length = size * (ring === 0 ? 0.2 + rng() * 0.04 : 0.15 + rng() * 0.03);
      painter.leaf(size / 2 + Math.cos(a) * from, size / 2 + Math.sin(a) * from, Math.cos(a), Math.sin(a), length, size * 0.06, [0.22, 0.4, 0.11], ring === 0 ? 0.85 : 1, clip);
    }
  }
  const discR = 0.15;
  painter.fill(clip, (x, y) => {
    const dx = x - 0.5;
    const dy = y - 0.5;
    const r = Math.hypot(dx, dy);
    const edge = (discR - r) * size;
    if (edge < -0.5) return null;
    const a = Math.atan2(dy, dx);
    const rib = 0.5 + 0.5 * Math.cos(a * 40 + r * 30);
    let c: Rgb = scale([0.3, 0.46, 0.15], 0.82 + 0.18 * rib);
    c = mix(c, [0.38, 0.52, 0.2], clamp01((0.04 - r) * 30)); // where its stalk joins
    return [clamp01(edge + 0.5), c[0], c[1], c[2]];
  });
  return finish(painter);
}

/** A hedge's leaves (hawthorn's, or blackthorn's): small, glossy, crowded in sprays. */
const HEDGE_GREENS: Rgb[] = [[0.13, 0.26, 0.07], [0.17, 0.32, 0.09], [0.22, 0.36, 0.1], [0.11, 0.22, 0.07]];
/** Its haws, red, here and there. */
const HAW: Rgb = [0.55, 0.06, 0.04];

/**
 * A hedge's leaf mass, tiling (its body - props/generators/hedges.ts): dark gaps between, and leaf on
 * leaf over them, every way, lighter on top of the pile; a few red haws. Each leaf painted again a
 * texture's width off where it crosses the edge, so the tile repeats without a seam. Opaque.
 */
function hedgeLeaves(seed: number): PaintedBake {
  const painter = new Painter(PAINTED_SIZE);
  const rng = mulberry32(deriveSeed(seed, 6043));
  const size = PAINTED_SIZE;
  const clip: Clip = { x0: 0, y0: 0, x1: size, y1: size };
  painter.fill(clip, (x, y) => {
    const n = noise(31, x, y, 6);
    return [1, 0.04 + 0.03 * n, 0.07 + 0.04 * n, 0.03 + 0.02 * n];
  });
  const wrapped = (paint: (ox: number, oy: number) => void, x: number, y: number, reach: number): void => {
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (x + ox < -reach || x + ox > size + reach || y + oy < -reach || y + oy > size + reach) continue;
        paint(ox, oy);
      }
    }
  };
  const leaves = 3200;
  for (let i = 0; i < leaves; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const a = rng() * Math.PI * 2;
    const length = 34 + rng() * 26;
    const width = length * (0.5 + rng() * 0.15);
    // Later leaves lie on top: lighter, as the outside of the bush catches the light.
    const shade = 0.6 + (i / leaves) * 0.55 + rng() * 0.15;
    const tone = HEDGE_GREENS[Math.floor(rng() * HEDGE_GREENS.length)];
    wrapped((ox, oy) => painter.leaf(x + ox, y + oy, Math.cos(a), Math.sin(a), length, width, tone, shade, clip), x, y, length);
  }
  for (let i = 0; i < 70; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 4 + rng() * 3;
    wrapped((ox, oy) => {
      const cx = x + ox;
      const cy = y + oy;
      painter.fill({ x0: Math.max(0, Math.floor(cx - r - 1)), y0: Math.max(0, Math.floor(cy - r - 1)), x1: Math.min(size, Math.ceil(cx + r + 1)), y1: Math.min(size, Math.ceil(cy + r + 1)) }, (u, v) => {
        // fill's coordinates are its own clip's: back to pixels.
        const w = Math.min(size, Math.ceil(cx + r + 1)) - Math.max(0, Math.floor(cx - r - 1));
        const hgt = Math.min(size, Math.ceil(cy + r + 1)) - Math.max(0, Math.floor(cy - r - 1));
        const px = Math.max(0, Math.floor(cx - r - 1)) + u * w;
        const py = Math.max(0, Math.floor(cy - r - 1)) + (1 - v) * hgt;
        const d = Math.hypot(px - cx, py - cy);
        if (d > r + 0.5) return null;
        const c = scale(HAW, 1.25 - (0.5 * d) / r + (px < cx && py < cy ? 0.25 : 0));
        return [Math.min(1, r + 0.5 - d), c[0], c[1], c[2]];
      });
    }, x, y, r + 2);
  }
  return finish(painter);
}

/** A hedge's sprigs (its outline - hedges.ts): four sprays in a 2x2 atlas, a woody twig forking from
 *  the cell's foot, small leaves crowded along its tips, now and then a haw. Cut out. */
function hedgeSprig(seed: number): PaintedBake {
  const painter = new Painter(PAINTED_SIZE);
  const rng = mulberry32(deriveSeed(seed, 2297));
  const half = PAINTED_SIZE / 2;
  for (let cell = 0; cell < 4; cell++) {
    const clip = cellClip(cell);
    const ox = clip.x0;
    const oy = clip.y0;
    const twig: Rgb = [0.24, 0.17, 0.11];
    // Its twigs: a main one up from the foot, two or three forking off it.
    const branches: { x0: number; y0: number; x1: number; y1: number }[] = [];
    const main = { x0: ox + half * 0.5, y0: oy + half * 0.98, x1: ox + half * (0.45 + rng() * 0.1), y1: oy + half * 0.12 };
    branches.push(main);
    const forks = 2 + Math.floor(rng() * 2);
    for (let k = 0; k < forks; k++) {
      const t = 0.3 + rng() * 0.45;
      const bx = main.x0 + (main.x1 - main.x0) * t;
      const by = main.y0 + (main.y1 - main.y0) * t;
      const side = k % 2 === 0 ? -1 : 1;
      branches.push({ x0: bx, y0: by, x1: bx + side * half * (0.2 + rng() * 0.15), y1: by - half * (0.2 + rng() * 0.15) });
    }
    for (const b of branches) painter.stem(b.x0, b.y0, b.x1, b.y1, b === main ? 7 : 4.5, 2.5, twig, clip);
    // Leaves along each, thicker toward its tip.
    for (const b of branches) {
      const n = b === main ? 44 : 26;
      for (let k = 0; k < n; k++) {
        const t = 0.2 + 0.8 * Math.sqrt(rng());
        const px = b.x0 + (b.x1 - b.x0) * t;
        const py = b.y0 + (b.y1 - b.y0) * t;
        const a = Math.atan2(b.y1 - b.y0, b.x1 - b.x0) + (rng() < 0.5 ? -1 : 1) * (0.5 + rng() * 0.9);
        const length = 30 + rng() * 22;
        const tone = HEDGE_GREENS[Math.floor(rng() * HEDGE_GREENS.length)];
        painter.leaf(px, py, Math.cos(a), Math.sin(a), length, length * 0.55, tone, 0.85 + rng() * 0.45, clip);
      }
    }
    if (rng() < 0.6) {
      const b = branches[Math.floor(rng() * branches.length)];
      const cx = b.x1;
      const cy = b.y1;
      painter.fill({ x0: Math.floor(cx - 8), y0: Math.floor(cy - 8), x1: Math.ceil(cx + 8), y1: Math.ceil(cy + 8) }, (u, v) => {
        const d = Math.hypot((u - 0.5) * 16, (0.5 - v) * 16);
        if (d > 6.5) return null;
        const c = scale(HAW, 1.2 - d / 12);
        return [Math.min(1, 6.5 - d), c[0], c[1], c[2]];
      });
    }
  }
  return finish(painter);
}

/** Hay's colours: sun-bleached gold to a greyer, older straw. */
const HAY: Rgb[] = [[0.78, 0.66, 0.36], [0.7, 0.58, 0.3], [0.62, 0.52, 0.28], [0.84, 0.74, 0.44], [0.55, 0.48, 0.3]];

/** Wisps of hay (a haystack's - props/generators/hay.ts): four in a 2x2 atlas, each a loose fan of
 *  thin stalks from the cell's foot, crossing, some bent over near their tips. Cut out. */
function hayWisp(seed: number): PaintedBake {
  const painter = new Painter(PAINTED_SIZE);
  const rng = mulberry32(deriveSeed(seed, 7351));
  const half = PAINTED_SIZE / 2;
  for (let cell = 0; cell < 4; cell++) {
    const clip = cellClip(cell);
    const footX = clip.x0 + half * 0.5;
    const footY = clip.y0 + half * 0.98;
    for (let k = 0; k < 70; k++) {
      const spread = (rng() - 0.5) * 1.3;
      const length = half * (0.45 + rng() * 0.45);
      const x0 = footX + (rng() - 0.5) * half * 0.25;
      const bendAt = 0.55 + rng() * 0.3;
      const mx = x0 + Math.sin(spread) * length * bendAt;
      const my = footY - Math.cos(spread) * length * bendAt;
      const bend = spread + (rng() - 0.5) * 1.4;
      const ex = mx + Math.sin(bend) * length * (1 - bendAt);
      const ey = my - Math.cos(bend) * length * (1 - bendAt);
      const tone = scale(HAY[Math.floor(rng() * HAY.length)], 0.8 + rng() * 0.4);
      const r = 1.6 + rng() * 1.2;
      painter.stem(x0, footY, mx, my, r, r * 0.85, tone, clip);
      painter.stem(mx, my, ex, ey, r * 0.85, r * 0.5, tone, clip);
    }
  }
  return finish(painter);
}

/** The painted textures by name - a material's `texture.painted`. */
export const PAINTED_TEXTURES: Readonly<Record<string, (seed: number) => PaintedBake>> = {
  sunflowerLeaf,
  sunflowerHead,
  sunflowerBack,
  cabbageLeaf,
  hedgeLeaves,
  hedgeSprig,
  hayWisp,
};
