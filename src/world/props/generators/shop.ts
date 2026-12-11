import type { Vec3 } from "../../buildings/buildingGeometry";
import type { Paint, Rgb } from "../../buildings/buildingTypes";
import type { PropContext, PropGenerator } from "../propGenerator";
import { ORIGIN, between, moved, turned } from "../propShapes";

/**
 * A general store's fittings (FEATURES.md, *General store*): the counter with its shelves behind it,
 * shelves for the walls stocked full, open crates of produce, bottles. Authored at the world's
 * twice-life scale, as the furniture is: a counter's top at 2 m, a bottle 0.6 m tall. Each stands on
 * y 0, its front toward +z; one for a wall has its back toward -z.
 */

/** A box with its centre at `c`, `half` its half extents. */
function slab(ctx: PropContext, c: Vec3, half: Vec3, paint: Paint, options: { collide?: boolean; bottom?: boolean; taper?: [number, number]; bevel?: number } = {}): void {
  ctx.shape.box(moved(ORIGIN, c), half, paint, options);
}

/** A part's paint with its tint times `by` - a colour of the part's own per item (each jar its glaze). */
function tinted(paint: Paint, by: Rgb): Paint {
  return { material: paint.material, tint: [paint.tint[0] * by[0], paint.tint[1] * by[1], paint.tint[2] * by[2]] };
}

function pickOf<T>(rng: () => number, list: T[]): T {
  return list[Math.floor(rng() * list.length) % list.length];
}

/** Colours the goods come in, each times its part's tint. */
const GLASS: Rgb[] = [[0.42, 0.62, 0.38], [0.6, 0.4, 0.22], [0.85, 0.9, 0.88], [0.36, 0.45, 0.72], [0.5, 0.55, 0.3]];
const GLAZE: Rgb[] = [[0.72, 0.46, 0.3], [0.88, 0.84, 0.74], [0.45, 0.52, 0.58], [0.62, 0.56, 0.34], [0.5, 0.3, 0.22]];
const BOLTS: Rgb[] = [[0.72, 0.24, 0.2], [0.26, 0.36, 0.62], [0.78, 0.68, 0.42], [0.32, 0.52, 0.3], [0.86, 0.84, 0.78], [0.5, 0.3, 0.5]];
const BOXES: Rgb[] = [[1, 1, 1], [0.85, 0.78, 0.7], [0.72, 0.64, 0.56]];

/** A bottle standing at `base`, `h` tall: a body, its shoulder, a neck, a lip and a cork. */
function bottle(ctx: PropContext, base: Vec3, r: number, h: number, glass: Paint, cork: Paint, kind: number): void {
  const sides = ctx.far ? 5 : 7;
  // A tall wine bottle, a squat flask, or a square-shouldered spirit bottle.
  const profile: [number, number][] =
    kind === 0
      ? [[r * 0.9, 0], [r, h * 0.05], [r, h * 0.55], [r * 0.6, h * 0.7], [r * 0.32, h * 0.78], [r * 0.32, h * 0.95], [r * 0.4, h * 0.97], [r * 0.36, h]]
      : kind === 1
        ? [[r * 0.85, 0], [r * 1.15, h * 0.18], [r * 1.15, h * 0.42], [r * 0.7, h * 0.6], [r * 0.34, h * 0.68], [r * 0.34, h * 0.92], [r * 0.42, h * 0.95], [r * 0.38, h]]
        : [[r * 0.95, 0], [r, h * 0.04], [r, h * 0.68], [r * 0.85, h * 0.74], [r * 0.32, h * 0.8], [r * 0.32, h * 0.96], [r * 0.38, h]];
  ctx.shape.lathe(moved(ORIGIN, base), profile, glass, { sides, bottom: glass });
  if (ctx.far) return;
  const top = profile[profile.length - 1];
  ctx.shape.cylinder(between(ORIGIN, [base[0], base[1] + top[1] - 0.02, base[2]], [base[0], base[1] + top[1] + 0.05, base[2]], [0, 0, 1]), 0.07, top[0] * 0.9, cork, { sides: 6 });
}

/** A lidded jar standing at `base`. */
function jar(ctx: PropContext, base: Vec3, r: number, h: number, glaze: Paint, lid: Paint): void {
  const sides = ctx.far ? 5 : 8;
  ctx.shape.lathe(moved(ORIGIN, base), [[r * 0.75, 0], [r, h * 0.3], [r * 0.95, h * 0.75], [r * 0.7, h * 0.9], [r * 0.72, h]], glaze, { sides, bottom: glaze });
  if (ctx.far) return;
  ctx.shape.lathe(moved(ORIGIN, [base[0], base[1] + h, base[2]]), [[r * 0.8, 0], [r * 0.8, 0.04], [r * 0.5, 0.08], [r * 0.15, 0.12], [0, 0.13]], lid, { sides });
}

/** A ball-like thing (an apple, an onion, a potato) round `c`, `r` across, squashed by `squash`
 *  up and down, a point on its top by `point`. */
function ball(ctx: PropContext, c: Vec3, r: number, paint: Paint, squash = 1, point = 0, spin = 0): void {
  const s = r * squash;
  const frame = turned(moved(ORIGIN, c), "y", spin);
  ctx.shape.lathe(
    frame,
    [[0.001, -s], [r * 0.62, -s * 0.8], [r, -s * 0.15], [r * 0.9, s * 0.45], [r * 0.5, s * 0.85], [0.001, s + point]],
    paint,
    { sides: ctx.far ? 5 : 7 },
  );
}

/**
 * A shelf's goods along it, from x0 to x1 at height `y`, between z `back` and `back + depth`, no
 * taller than `room` - jars, bottles, boxes, bolts of cloth, cheeses - `fill` of it full.
 */
function stockShelf(ctx: PropContext, x0: number, x1: number, y: number, back: number, depth: number, room: number, fill: number): void {
  const { rng } = ctx;
  const glass = ctx.paint("glass");
  const cork = ctx.paint("cork");
  const glaze = ctx.paint("jars");
  const cloth = ctx.paint("cloth");
  const box = ctx.paint("boxes");
  const cheese = ctx.paint("cheese");
  let x = x0 + 0.04;
  const front = back + depth;
  while (x < x1 - 0.15) {
    // A gap now and then, more on an emptier shelf.
    if (rng() > fill) {
      x += 0.3 + rng() * 0.5;
      continue;
    }
    const kind = rng();
    if (kind < 0.3) {
      // A row of bottles, front to back.
      const r = 0.075 + rng() * 0.03;
      const h = Math.min(room - 0.05, 0.5 + rng() * 0.2);
      if (h < 0.3) break;
      const g = tinted(glass, pickOf(rng, GLASS));
      const shape = Math.floor(rng() * 3);
      const n = 1 + Math.floor(rng() * 3);
      for (let i = 0; i < n && x + r * 2 < x1; i++) {
        // One row, at the front: the ones behind would hardly show.
        bottle(ctx, [x + r, y, front - r * 1.3], r, h, g, cork, shape);
        x += r * 2.2;
      }
      x += 0.04;
    } else if (kind < 0.55) {
      // Jars, one glaze, two or three.
      const r = 0.12 + rng() * 0.05;
      const h = Math.min(room - 0.18, 0.28 + rng() * 0.16);
      if (h < 0.15) break;
      const g = tinted(glaze, pickOf(rng, GLAZE));
      const n = 1 + Math.floor(rng() * 3);
      for (let i = 0; i < n && x + r * 2 < x1; i++) {
        jar(ctx, [x + r, y, back + depth * 0.55], r, h, g, cork);
        x += r * 2.1;
      }
      x += 0.04;
    } else if (kind < 0.72) {
      // A stack of boxes.
      const w = 0.35 + rng() * 0.25;
      if (x + w > x1) break;
      const b = tinted(box, pickOf(rng, BOXES));
      let top = y;
      const n = 1 + Math.floor(rng() * 3);
      for (let i = 0; i < n; i++) {
        const bh = 0.18 + rng() * 0.15;
        if (top + bh > y + room - 0.04) break;
        const bw = w * (1 - i * 0.08);
        const bd = depth * (0.7 - i * 0.06);
        slab(ctx, [x + w / 2 + (rng() - 0.5) * 0.04, top + bh / 2, back + depth * 0.5], [bw / 2, bh / 2, bd / 2], b, { bottom: false, bevel: 0.01 });
        top += bh;
      }
      x += w + 0.05;
    } else if (kind < 0.9) {
      // Bolts of cloth lying front to back, a pile of them.
      const r = 0.1 + rng() * 0.04;
      const c = tinted(cloth, pickOf(rng, BOLTS));
      const across = Math.min(3, Math.max(1, Math.floor((x1 - x) / (r * 2.05))));
      const layers = Math.max(1, Math.min(across, Math.floor((room - 0.04) / (r * 1.75))));
      for (let layer = 0; layer < layers; layer++) {
        for (let i = 0; i < across - layer; i++) {
          const bx = x + r + layer * r + i * r * 2.05;
          const by = y + r + layer * r * 1.73;
          ctx.shape.cylinder(between(ORIGIN, [bx, by, back + 0.03], [bx, by, front - 0.02]), depth - 0.05, r, layer === 0 && i === 0 ? c : tinted(cloth, pickOf(rng, BOLTS)), { sides: ctx.far ? 5 : 6 });
        }
      }
      x += across * r * 2.05 + 0.05;
    } else {
      // Cheeses, a stack of wheels.
      const r = 0.2 + rng() * 0.06;
      const t = 0.12 + rng() * 0.04;
      if (x + r * 2 > x1 || room < t + 0.05) break;
      const n = Math.max(1, Math.min(1 + Math.floor(rng() * 3), Math.floor((room - 0.04) / t)));
      for (let i = 0; i < n; i++) ctx.shape.cylinder(between(ORIGIN, [x + r, y + i * t, back + depth / 2], [x + r, y + (i + 1) * t, back + depth / 2], [0, 0, 1]), t, r * (1 - i * 0.04), cheese, { sides: ctx.far ? 6 : 8 });
      x += r * 2 + 0.05;
    }
  }
}

/** A run of shelving against the wall at z `back`, `w` half its width: sides, a back of boards,
 *  `boards` shelves, a cornice - each shelf stocked. */
function shelving(ctx: PropContext, w: number, back: number, depth: number, height: number, boards: number, fill: number): void {
  const frame = ctx.paint("frame");
  const shelf = ctx.paint("shelves");
  const t = 0.07;
  const cz = back + depth / 2;
  for (const sx of [-1, 1]) slab(ctx, [sx * (w - t / 2), height / 2, cz], [t / 2, height / 2, depth / 2], frame, { collide: true, bevel: 0.01 });
  slab(ctx, [0, height / 2, back + 0.02], [w - t, height / 2, 0.02], shelf, { collide: true });
  slab(ctx, [0, height + 0.06, cz + 0.03], [w + 0.05, 0.06, depth / 2 + 0.05], frame, { bevel: 0.02 });
  slab(ctx, [0, 0.1, back + depth - 0.04], [w - t, 0.1, 0.03], frame, { bottom: false });
  const foot = 0.22;
  const step = (height - foot - 0.1) / boards;
  for (let i = 0; i < boards; i++) {
    const y = foot + i * step;
    slab(ctx, [0, y - 0.025, cz + 0.01], [w - t, 0.025, depth / 2 - 0.01], shelf, { bevel: 0.005 });
    if (!ctx.far) stockShelf(ctx, -w + t, w - t, y, back + 0.05, depth - 0.08, step - 0.06, fill);
  }
}

/** Shelves for a shop's wall, floor to above head height, stocked full. */
export const wallShelves: PropGenerator = {
  doc: "A shop's wall shelves, stocked full: jars, bottles, boxes, bolts of cloth, cheeses.",
  params: {
    width: { kind: "range", default: [2.4, 3.6], min: 0.6, doc: "across its front" },
    depth: { kind: "range", default: [0.75, 0.9], min: 0.3, doc: "out from the wall" },
    height: { kind: "range", default: [3.6, 4.2], min: 1, doc: "how tall" },
    boards: { kind: "count", default: [4, 5], min: 1, doc: "how many shelves" },
    fill: { kind: "range", default: [0.45, 0.6], min: 0, doc: "how full its shelves are (the owner: sparse enough that three in a room stay cheap)" },
  },
  parts: ["frame", "shelves", "glass", "cork", "jars", "cloth", "boxes", "cheese"],
  build(ctx) {
    const w = ctx.range("width") / 2;
    const d = ctx.range("depth");
    shelving(ctx, w, -d / 2, d, ctx.range("height"), ctx.count("boards"), ctx.range("fill"));
  },
};

/**
 * A shop's counter with its keeper's place behind it: shelves against the wall, stocked; a strip of
 * boards to stand on before them; the counter across the front - a panelled front, an overhanging
 * top, short of the shelves at one end to let the keeper in - with a balance, a ledger and a jar or
 * two on it. One piece, so the keeper always has the room to stand.
 */
export const shopCounter: PropGenerator = {
  doc: "A shop counter: shelves on the wall behind, the keeper's boards before them, the counter in front with a balance and a ledger.",
  params: {
    length: { kind: "range", default: [4.6, 6], min: 2, doc: "along it" },
    depth: { kind: "range", default: [1.1, 1.3], min: 0.4, doc: "the counter, front to back" },
    height: { kind: "range", default: [1.9, 2.1], min: 0.6, doc: "its top's height" },
    aisle: { kind: "range", default: [1.5, 1.8], min: 0.5, doc: "the keeper's room behind it" },
    shelves: { kind: "range", default: [3.8, 4.4], min: 1, doc: "how tall the shelves behind are" },
    scales: { kind: "chance", default: 0.8, doc: "how likely a balance on it" },
  },
  parts: ["front", "top", "posts", "floor", "frame", "shelves", "glass", "cork", "jars", "cloth", "boxes", "cheese", "brass", "book"],
  build(ctx) {
    const { rng } = ctx;
    const l = ctx.range("length") / 2;
    const d = ctx.range("depth");
    const h = ctx.range("height");
    const aisle = ctx.range("aisle");
    const shelfDepth = 0.85;
    const total = shelfDepth + aisle + d;
    const back = -total / 2;
    shelving(ctx, l, back, shelfDepth, ctx.range("shelves"), 5, 0.6);
    // The keeper's boards.
    slab(ctx, [0, 0.04, back + shelfDepth + aisle / 2 + 0.05], [l - 0.05, 0.04, aisle / 2 + 0.05], ctx.paint("floor"), { bottom: false });
    // The counter: short of one end, the way in.
    const gap = 1.3;
    const side = rng() < 0.5 ? -1 : 1;
    const c0 = side < 0 ? -l + gap : -l;
    const c1 = side < 0 ? l : l - gap;
    const cx = (c0 + c1) / 2;
    const cl = (c1 - c0) / 2;
    const cz = total / 2 - d / 2;
    const t = 0.16;
    slab(ctx, [cx, (h - t) / 2, cz], [cl, (h - t) / 2, d / 2 - 0.08], ctx.paint("front"), { bottom: false, collide: true });
    slab(ctx, [cx, h - t / 2, cz + 0.05], [cl + 0.1, t / 2, d / 2 + 0.05], ctx.paint("top"), { collide: true, bevel: 0.04 });
    // An under-shelf for the keeper, seen through the way in.
    slab(ctx, [cx, 0.7, cz - d / 2 + 0.1], [cl - 0.05, 0.03, 0.12], ctx.paint("shelves"));
    if (ctx.far) return;
    // Its front panelled: posts between panels, a rail at its foot and under its top.
    const posts = ctx.paint("posts");
    const count = Math.max(2, Math.round(cl / 1.1) + 1);
    for (let n = 0; n < count; n++) {
      const x = c0 + 0.12 + ((2 * cl - 0.24) * n) / (count - 1);
      slab(ctx, [x, (h - t) / 2, cz + d / 2 - 0.04], [0.1, (h - t) / 2 - 0.01, 0.05], posts, { bottom: false });
    }
    slab(ctx, [cx, 0.14, cz + d / 2 - 0.03], [cl - 0.01, 0.14, 0.05], posts, { bottom: false });
    slab(ctx, [cx, h - t - 0.1, cz + d / 2 - 0.03], [cl - 0.01, 0.08, 0.05], posts, { bottom: false });
    // On the counter.
    const top = h;
    let x = c0 + 0.5;
    if (ctx.chance("scales")) {
      // A balance: a foot, a post, a beam across it, a pan hung from each end.
      const brass = ctx.paint("brass");
      const bx = x + 0.5;
      const bz = cz;
      ctx.shape.lathe(moved(ORIGIN, [bx, top, bz]), [[0.2, 0], [0.2, 0.05], [0.08, 0.09], [0.05, 0.12]], brass, { sides: 10 });
      ctx.shape.cylinder(between(ORIGIN, [bx, top + 0.1, bz], [bx, top + 0.85, bz], [0, 0, 1]), 0.75, 0.03, brass, { sides: 6 });
      const tilt = (rng() - 0.5) * 0.12;
      const arm = 0.45;
      ctx.shape.beam(ORIGIN, [bx - arm, top + 0.82 - tilt, bz], [bx + arm, top + 0.82 + tilt, bz], 0.04, 0.05, brass);
      for (const s of [-1, 1]) {
        const ay = top + 0.82 + s * tilt;
        const pan = ay - 0.5;
        for (const k of [0, 1, 2]) {
          const a = (k / 3) * Math.PI * 2;
          ctx.shape.beam(ORIGIN, [bx + s * arm, ay, bz], [bx + s * arm + Math.cos(a) * 0.15, pan + 0.04, bz + Math.sin(a) * 0.15], 0.012, 0.012, brass);
        }
        ctx.shape.lathe(moved(ORIGIN, [bx + s * arm, pan, bz]), [[0.02, 0], [0.13, 0.02], [0.19, 0.06]], brass, { sides: 10, bottom: brass });
      }
      x += 1.3;
    }
    // A ledger, open or shut.
    const book = ctx.paint("book");
    slab(ctx, [x + 0.3, top + 0.04, cz + 0.1], [0.32, 0.04, 0.24], book, { bottom: false, bevel: 0.01 });
    slab(ctx, [x + 0.3, top + 0.085, cz + 0.1], [0.3, 0.008, 0.22], ctx.paint("cloth"), { bottom: false });
    x += 0.9;
    // A jar or two, a bottle.
    const glaze = ctx.paint("jars");
    const cork = ctx.paint("cork");
    for (let i = 0, n = 1 + Math.floor(rng() * 2); i < n && x < c1 - 0.4; i++) {
      jar(ctx, [x + 0.15, top, cz - 0.15 + rng() * 0.3], 0.13 + rng() * 0.04, 0.32 + rng() * 0.12, tinted(glaze, pickOf(rng, GLAZE)), cork);
      x += 0.45;
    }
    if (x < c1 - 0.3) bottle(ctx, [x + 0.1, top, cz], 0.08, 0.6, tinted(ctx.paint("glass"), pickOf(rng, GLASS)), cork, Math.floor(rng() * 3));
  },
};

/** Produce a crate may be heaped with: how big each is, how squashed, pointed, and its part. */
const PRODUCE: Record<string, { r: [number, number]; squash: number; point: number; part: string }> = {
  apples: { r: [0.09, 0.11], squash: 0.9, point: 0, part: "apples" },
  potatoes: { r: [0.09, 0.13], squash: 0.7, point: 0, part: "potatoes" },
  onions: { r: [0.09, 0.12], squash: 0.85, point: 0.03, part: "onions" },
  turnips: { r: [0.11, 0.14], squash: 0.85, point: 0.035, part: "turnips" },
  cabbages: { r: [0.22, 0.27], squash: 0.85, point: 0, part: "cabbages" },
};

/** An open crate of produce: low board sides, battens at its corners, heaped above its rim with
 *  apples, potatoes, onions, turnips or cabbages. */
export const produceCrate: PropGenerator = {
  doc: "An open crate heaped with produce: apples, potatoes, onions, turnips or cabbages.",
  params: {
    width: { kind: "range", default: [1.0, 1.3], min: 0.3, doc: "across" },
    depth: { kind: "range", default: [0.8, 1.0], min: 0.3, doc: "front to back" },
    height: { kind: "range", default: [0.6, 0.8], min: 0.2, doc: "its rim" },
    produce: { kind: "choice", options: ["apples", "potatoes", "onions", "turnips", "cabbages"], default: ["apples", "potatoes", "onions", "turnips", "cabbages"], doc: "what it holds" },
  },
  parts: ["boards", "battens", "apples", "potatoes", "onions", "turnips", "cabbages"],
  build(ctx) {
    const { rng } = ctx;
    const w = ctx.range("width") / 2;
    const d = ctx.range("depth") / 2;
    const h = ctx.range("height");
    const boards = ctx.paint("boards");
    const battens = ctx.paint("battens");
    const t = 0.04;
    // Its sides, each two boards with a gap between, and its bottom.
    const boardH = h * 0.44;
    for (const y of [boardH / 2 + 0.02, h - boardH / 2]) {
      for (const sz of [-1, 1]) slab(ctx, [0, y, sz * (d - t / 2)], [w, boardH / 2, t / 2], boards, { collide: true });
      for (const sx of [-1, 1]) slab(ctx, [sx * (w - t / 2), y, 0], [t / 2, boardH / 2, d - t], boards, { collide: true });
    }
    slab(ctx, [0, 0.03, 0], [w - t, 0.03, d - t], boards, { bottom: false });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) slab(ctx, [sx * (w - 0.04), h / 2, sz * (d - 0.04)], [0.06, h / 2 + 0.01, 0.06], battens, { collide: true });
    const kind = PRODUCE[ctx.choice("produce")] ?? PRODUCE.apples;
    const paint = ctx.paint(kind.part);
    // A bed of it inside, under the heap (all the far model has), then the heap on it.
    const bed = h - kind.r[1] * 0.9;
    ctx.shape.lathe(
      { origin: [0, bed, 0], x: [w - t, 0, 0], y: [0, 1, 0], z: [0, 0, d - t] },
      [[1, 0], [0.8, kind.r[1] * 1.2], [0.4, kind.r[1] * 1.9], [0, kind.r[1] * 2.1]],
      tinted(paint, [0.7, 0.7, 0.7]),
      { sides: 8 },
    );
    if (ctx.far) return;
    const r0 = (kind.r[0] + kind.r[1]) / 2;
    const step = r0 * 1.9;
    const iw = w - t - r0 * 0.9;
    const id = d - t - r0 * 0.9;
    for (let layer = 0; layer < 3; layer++) {
      // Each layer smaller - a mound - and set into the hollows of the one below.
      const shrink = 1 - layer * 0.32;
      const off = layer % 2 === 1 ? step / 2 : 0;
      for (let z = -id * shrink + off; z <= id * shrink; z += step * 0.87) {
        for (let x = -iw * shrink + off; x <= iw * shrink; x += step) {
          const fx = x / iw;
          const fz = z / id;
          if (layer > 0 && fx * fx + fz * fz > shrink * shrink * 1.1) continue;
          if (rng() < 0.08) continue;
          const r = kind.r[0] + rng() * (kind.r[1] - kind.r[0]);
          const shade = 0.85 + rng() * 0.3;
          ball(ctx, [x + (rng() - 0.5) * r * 0.3, bed + kind.r[1] * (0.9 + layer * 1.25) + (rng() - 0.5) * 0.03, z + (rng() - 0.5) * r * 0.3], r, tinted(paint, [shade, shade, shade]), kind.squash, kind.point, rng() * 6.3);
        }
      }
    }
  },
};

/** Bottles: a low crate of them in rows, some gone, or a few standing loose, and now and then a big
 *  wicker-bound jug among them. */
export const bottles: PropGenerator = {
  doc: "Bottles: a low crate of them in rows, or a few loose, now and then a wicker-bound jug.",
  params: {
    count: { kind: "count", default: [4, 8], min: 1, doc: "how many loose" },
    crate: { kind: "chance", default: 0.6, doc: "how likely in a crate" },
    jug: { kind: "chance", default: 0.4, doc: "how likely a wicker jug" },
  },
  parts: ["glass", "cork", "boards", "wicker"],
  build(ctx) {
    const { rng } = ctx;
    const glass = ctx.paint("glass");
    const cork = ctx.paint("cork");
    const r = 0.085;
    const h = 0.62;
    if (ctx.chance("crate")) {
      // A low crate with a divider between each row; one colour, a few gone.
      const cols = 4 + Math.floor(rng() * 2);
      const rows = 3;
      const cell = r * 2.5;
      const w = (cols * cell) / 2 + 0.04;
      const d = (rows * cell) / 2 + 0.04;
      const ch = 0.32;
      const boards = ctx.paint("boards");
      for (const sz of [-1, 1]) slab(ctx, [0, ch / 2, sz * (d - 0.02)], [w, ch / 2, 0.02], boards, { collide: true });
      for (const sx of [-1, 1]) slab(ctx, [sx * (w - 0.02), ch / 2, 0], [0.02, ch / 2, d - 0.04], boards, { collide: true });
      slab(ctx, [0, 0.02, 0], [w - 0.04, 0.02, d - 0.04], boards, { bottom: false });
      for (let k = 1; k < rows; k++) slab(ctx, [0, ch * 0.4, -d + 0.04 + k * cell], [w - 0.04, ch * 0.4, 0.01], boards, { bottom: false });
      const g = tinted(glass, pickOf(rng, GLASS));
      const shape = Math.floor(rng() * 3);
      for (let i = 0; i < cols; i++) for (let k = 0; k < rows; k++) {
        if (rng() < 0.15) continue;
        bottle(ctx, [-w + 0.04 + (i + 0.5) * cell, 0.04, -d + 0.04 + (k + 0.5) * cell], r, h, g, cork, shape);
      }
    } else {
      // Loose, standing close, mixed.
      const n = ctx.count("count");
      for (let i = 0; i < n; i++) {
        const a = i * 2.4 + rng() * 0.5;
        const dist = 0.12 + Math.sqrt(i) * 0.17;
        bottle(ctx, [Math.cos(a) * dist, 0, Math.sin(a) * dist], r * (0.85 + rng() * 0.35), h * (0.8 + rng() * 0.3), tinted(glass, pickOf(rng, GLASS)), cork, Math.floor(rng() * 3));
      }
    }
    if (!ctx.chance("jug")) return;
    // A demijohn bound in wicker, to one side.
    const jx = 0.75 + rng() * 0.2;
    const jz = (rng() - 0.5) * 0.4;
    const jr = 0.32;
    ctx.shape.lathe(moved(ORIGIN, [jx, 0, jz]), [[jr * 0.8, 0], [jr, jr * 0.4], [jr * 1.02, jr * 1.1], [jr * 0.7, jr * 1.7], [jr * 0.3, jr * 1.95]], ctx.paint("wicker"), { sides: 12, bottom: ctx.paint("wicker") });
    if (ctx.far) return;
    const g = tinted(glass, GLASS[0]);
    ctx.shape.lathe(moved(ORIGIN, [jx, jr * 1.9, jz]), [[jr * 0.32, 0], [jr * 0.18, jr * 0.25], [jr * 0.17, jr * 0.6], [jr * 0.22, jr * 0.65]], g, { sides: 8 });
    ctx.shape.cylinder(between(ORIGIN, [jx, jr * 2.5, jz], [jx, jr * 2.5 + 0.08, jz], [0, 0, 1]), 0.08, jr * 0.17, cork, { sides: 6 });
  },
};
