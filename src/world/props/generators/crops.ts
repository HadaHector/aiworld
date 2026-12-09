import type { PropContext, PropGenerator } from "../propGenerator";
import { ORIGIN, moved } from "../propShapes";
import type { Vec3 } from "../../buildings/buildingGeometry";
import type { Paint } from "../../buildings/buildingTypes";

/**
 * A farm's field and what stands in it (FEATURES.md, *Homestead*): the crop - the whole field in one
 * prop, its plants in rows running front to back (+z, the front, toward the farm's lane) on ridges of
 * earth, its soil painted by its spill - and the scarecrow. A little over life size (GEOMETRY.md), so
 * the rows read from the lane.
 */

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const plus = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const flip = (a: Vec3): Vec3 => [-a[0], -a[1], -a[2]];

/** A flat quad (or triangle) with its own normal - both faces when `twoSided`: a leaf seen from
 *  under. Its texture laid from its first corner, u along `tangent`, in metres. */
function sheet(ctx: PropContext, corners: Vec3[], paint: Paint, twoSided: boolean): void {
  const n = unit(cross(sub(corners[1], corners[0]), sub(corners[2], corners[0])));
  const t = unit(sub(corners[1], corners[0]));
  const bi = cross(n, t);
  const uvs = corners.map((p): [number, number] => {
    const d = sub(p, corners[0]);
    return [d[0] * t[0] + d[1] * t[1] + d[2] * t[2], d[0] * bi[0] + d[1] * bi[1] + d[2] * bi[2]];
  });
  ctx.shape.b.raw(corners, corners.map(() => n), corners.map(() => t), uvs, paint);
  if (twoSided) ctx.shape.b.raw([...corners].reverse(), corners.map(() => flip(n)), corners.map(() => t), [...uvs].reverse(), paint);
}

/**
 * A leaf from `base` out along `dir` (level), `length` long and `width` across at its widest: its
 * spine rising (or falling) as `lift` says at each point along it (0-1), its edges cupped up by
 * `cup`, in `segments` pieces - pointed at its tip, narrowing to its stalk; or, `round`, broad to its
 * end (a cabbage's outer leaf).
 */
function leaf(ctx: PropContext, base: Vec3, dir: Vec3, length: number, width: number, lift: (t: number) => number, cup: number, segments: number, paint: Paint, twoSided = true, round = false): void {
  const side: Vec3 = unit([-dir[2], 0, dir[0]]);
  const spine = (t: number): Vec3 => [base[0] + dir[0] * length * t, base[1] + lift(t), base[2] + dir[2] * length * t];
  const half = (t: number): number => (round ? width * 0.5 * Math.sqrt(Math.max(0, 1 - (2 * t - 1) * (2 * t - 1) * 0.8)) : width * 0.5 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.08 + t * 0.92)), 0.7));
  const edge = (t: number, s: number): Vec3 => plus(plus(spine(t), side, s * half(t)), [0, 1, 0], cup * half(t) / Math.max(1e-6, width * 0.5));
  for (let i = 0; i < segments; i++) {
    const t0 = i / segments;
    const t1 = (i + 1) / segments;
    if (i === segments - 1 && !round) sheet(ctx, [edge(t0, -1), edge(t0, 1), spine(t1)], paint, twoSided);
    else sheet(ctx, [edge(t0, -1), edge(t0, 1), edge(t1, 1), edge(t1, -1)], paint, twoSided);
  }
}

/** Earth ridges, one under each row, running front to back (z) from -hd to hd - `rows` of them at
 *  these x - `rise` high and `half` across at their foot. */
function ridges(ctx: PropContext, xs: number[], hd: number, rise: number, half: number, soil: Paint): void {
  for (const x of xs) {
    sheet(ctx, [[x - half, 0, -hd], [x - half, 0, hd], [x, rise, hd], [x, rise, -hd]], soil, false);
    sheet(ctx, [[x, rise, -hd], [x, rise, hd], [x + half, 0, hd], [x + half, 0, -hd]], soil, false);
  }
}

/** The rows' x across a field `hw` either side of its middle, `gap` apart, centred. */
function rowsAcross(hw: number, gap: number): number[] {
  const n = Math.max(1, Math.floor((hw * 2) / gap));
  return Array.from({ length: n }, (_, i) => -((n - 1) * gap) / 2 + i * gap);
}

/**
 * A field of cabbages: in rows front to back on low ridges, each a round head nested in a rosette of
 * broad outer leaves curling up - now and then one gone. Walked through.
 */
export const cabbageField: PropGenerator = {
  doc: "A field of cabbages in rows on low ridges - round heads in rosettes of curling outer leaves.",
  params: {
    width: { kind: "range", default: [20, 28], min: 4, doc: "the field across its front" },
    depth: { kind: "range", default: [14, 20], min: 4, doc: "the field front to back" },
    rowGap: { kind: "range", default: [1.9, 2.1], min: 0.5, doc: "between its rows" },
    plantGap: { kind: "range", default: [1.8, 2.0], min: 0.4, doc: "between the plants along a row" },
    head: { kind: "range", default: [0.42, 0.5], min: 0.05, doc: "a head's radius" },
    missing: { kind: "chance", default: 0.06, doc: "how likely a plant is gone (cut, or never came)" },
  },
  parts: ["leaf", "head", "soil"],
  build(ctx) {
    const { rng, far } = ctx;
    const hw = ctx.range("width") / 2;
    const hd = ctx.range("depth") / 2;
    const rowGap = ctx.range("rowGap");
    const plantGap = ctx.range("plantGap");
    const headR = ctx.range("head");
    const leafPaint = ctx.paint("leaf");
    const headPaint = ctx.paint("head");
    const soil = ctx.paint("soil");
    const xs = rowsAcross(hw, rowGap);
    ridges(ctx, xs, hd, 0.2, rowGap * 0.4, soil);
    const along = Math.max(1, Math.floor((hd * 2) / plantGap));
    for (const x of xs) {
      for (let j = 0; j < along; j++) {
        if (ctx.chance("missing")) continue;
        const z = -((along - 1) * plantGap) / 2 + j * plantGap + (rng() - 0.5) * 0.1;
        const size = 0.85 + rng() * 0.3;
        const r = headR * size;
        const at: Vec3 = [x + (rng() - 0.5) * 0.2, 0.16, z];
        // The head: a ball a little flattened, its foot sunk among the leaves.
        ctx.shape.lathe(moved(ORIGIN, at), [[r * 0.55, 0], [r * 0.95, r * 0.4], [r, r * 0.75], [r * 0.7, r * 1.25], [0, r * 1.45]], headPaint, { sides: far ? 5 : 8 });
        // The outer leaves round it, curling up.
        const leaves = far ? 3 : 5;
        const spin = rng() * Math.PI * 2;
        for (let k = 0; k < leaves; k++) {
          const a = spin + (k / leaves) * Math.PI * 2 + (rng() - 0.5) * 0.4;
          const dir: Vec3 = [Math.cos(a), 0, Math.sin(a)];
          const length = r * (2.0 + rng() * 0.5);
          const rise = r * (0.9 + rng() * 0.6);
          leaf(ctx, plus(at, dir, r * 0.2), dir, length, length * 0.9, (t) => t * r * 0.15 + t * t * rise, r * 0.35, far ? 1 : 3, leafPaint, !far, true);
        }
      }
    }
  },
};

/**
 * A field of sunflowers: tall stems in rows front to back, a few broad leaves down each, and a heavy
 * head nodding - every one of them facing the same way, as a field of them does, toward its front
 * and a little aside. Walked through.
 */
export const sunflowerField: PropGenerator = {
  doc: "A field of sunflowers in rows - tall stems, broad leaves, heavy heads all facing one way.",
  params: {
    width: { kind: "range", default: [20, 28], min: 4, doc: "the field across its front" },
    depth: { kind: "range", default: [14, 20], min: 4, doc: "the field front to back" },
    rowGap: { kind: "range", default: [1.9, 2.2], min: 0.5, doc: "between its rows" },
    plantGap: { kind: "range", default: [1.6, 1.9], min: 0.3, doc: "between the plants along a row" },
    height: { kind: "range", default: [2.8, 3.4], min: 0.5, doc: "a plant's height" },
    head: { kind: "range", default: [0.42, 0.52], min: 0.05, doc: "a head's radius, its seeds" },
    facing: { kind: "range", default: [-0.5, 0.5], doc: "which way the heads face, radians off its front" },
    missing: { kind: "chance", default: 0.05, doc: "how likely a plant is gone" },
  },
  parts: ["stem", "leaf", "seeds", "petals", "soil"],
  build(ctx) {
    const { rng, far } = ctx;
    const hw = ctx.range("width") / 2;
    const hd = ctx.range("depth") / 2;
    const rowGap = ctx.range("rowGap");
    const plantGap = ctx.range("plantGap");
    const tall = ctx.range("height");
    const headR = ctx.range("head");
    const facing = ctx.range("facing");
    const stem = ctx.paint("stem");
    const leafPaint = ctx.paint("leaf");
    const seeds = ctx.paint("seeds");
    const petals = ctx.paint("petals");
    const soil = ctx.paint("soil");
    const xs = rowsAcross(hw, rowGap);
    ridges(ctx, xs, hd, 0.18, rowGap * 0.35, soil);
    const along = Math.max(1, Math.floor((hd * 2) / plantGap));
    for (const x of xs) {
      for (let j = 0; j < along; j++) {
        if (ctx.chance("missing")) continue;
        const z = -((along - 1) * plantGap) / 2 + j * plantGap + (rng() - 0.5) * 0.12;
        const h = tall * (0.82 + rng() * 0.28);
        const r = headR * (0.85 + rng() * 0.3);
        const foot: Vec3 = [x + (rng() - 0.5) * 0.12, 0.05, z];
        // The stem leans a little, bending over at its top toward the way it faces.
        const a = facing + (rng() - 0.5) * 0.5;
        const face: Vec3 = unit([Math.sin(a), -0.05 - rng() * 0.3, Math.cos(a)]);
        const top: Vec3 = [foot[0] + face[0] * 0.3, h, foot[2] + face[2] * 0.3];
        ctx.shape.beam(ORIGIN, foot, top, 0.1, 0.1, stem, { taper: [1, 0.7] });
        // Its leaves down the stem, broad, drooping.
        if (!far) {
          const count = 3 + Math.floor(rng() * 2);
          for (let k = 0; k < count; k++) {
            const t = 0.3 + (k / count) * 0.5;
            const at: Vec3 = [foot[0] + (top[0] - foot[0]) * t, foot[1] + (top[1] - foot[1]) * t, foot[2] + (top[2] - foot[2]) * t];
            const b = rng() * Math.PI * 2;
            const dir: Vec3 = [Math.cos(b), 0, Math.sin(b)];
            const length = 0.65 + rng() * 0.2;
            leaf(ctx, at, dir, length, length * 0.8, (u) => u * 0.2 - u * u * 0.5, 0.05, 2, leafPaint);
          }
        }
        // The head: its back, its disc of seeds, its ring of petals - facing `face`.
        const centre = plus(top, face, 0.06);
        const side = unit(cross(face, [0, 1, 0]));
        const up = unit(cross(side, face));
        const ring = (radius: number, k: number, n: number, ahead = 0): Vec3 => {
          const t = (k / n) * Math.PI * 2;
          return plus(plus(plus(centre, side, Math.cos(t) * radius), up, Math.sin(t) * radius), face, ahead);
        };
        const n = far ? 6 : 10;
        sheet(ctx, Array.from({ length: n }, (_, k) => ring(r, k, n, 0.02)), seeds, false);
        sheet(ctx, Array.from({ length: n }, (_, k) => ring(r * 1.05, n - k, n, -0.06)), leafPaint, false);
        const petalCount = far ? 8 : 16;
        for (let k = 0; k < petalCount; k++) {
          const t0 = k - 0.45;
          const t1 = k + 0.45;
          const tip = ring(r * (1.85 + rng() * 0.25), k, petalCount, 0.07);
          sheet(ctx, [ring(r * 0.92, t0, petalCount), ring(r * 0.92, t1, petalCount), tip], petals, !far);
        }
      }
    }
  },
};

/**
 * A field of grain: the standing crop is its soil's own (its spill's material grows it as grass); the
 * prop is only its headland - a low bank of earth round its edge, where the plough turned. Walked over.
 */
export const grainField: PropGenerator = {
  doc: "A field of grain - the crop is its soil's grass; this is its headland, a low bank round its edge.",
  params: {
    width: { kind: "range", default: [20, 28], min: 4, doc: "the field across its front" },
    depth: { kind: "range", default: [14, 20], min: 4, doc: "the field front to back" },
  },
  parts: ["soil"],
  build(ctx) {
    const hw = ctx.range("width") / 2;
    const hd = ctx.range("depth") / 2;
    const soil = ctx.paint("soil");
    const rise = 0.18;
    const out = 0.5;
    const corners: [number, number][] = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
    for (let i = 0; i < 4; i++) {
      const [ax, az] = corners[i];
      const [bx, bz] = corners[(i + 1) % 4];
      // Out from the middle on this side, and in.
      const ox = Math.sign(ax + bx) * out;
      const oz = Math.sign(az + bz) * out;
      sheet(ctx, [[ax, rise, az], [bx, rise, bz], [bx + ox, 0, bz + oz], [ax + ox, 0, az + oz]], soil, false);
      sheet(ctx, [[ax - ox, 0, az - oz], [bx - ox, 0, bz - oz], [bx, rise, bz], [ax, rise, az]], soil, false);
    }
  },
};

/**
 * A scarecrow: an old coat on a cross of poles in the field, its arms out, straw sticking from its
 * cuffs and hem, a sacking head with two dark eyes, a battered hat. Facing +z.
 */
export const scarecrow: PropGenerator = {
  doc: "A scarecrow - an old coat on a cross of poles, straw at its cuffs, a sacking head, a battered hat.",
  params: {
    height: { kind: "range", default: [2.5, 2.8], min: 1, doc: "its pole's height" },
    span: { kind: "range", default: [1.6, 1.9], min: 0.5, doc: "its arms' span" },
    hat: { kind: "chance", default: 0.85, doc: "how likely it has a hat" },
  },
  parts: ["pole", "coat", "sacking", "straw", "hat", "dark"],
  build(ctx) {
    const { shape, rng, far } = ctx;
    const H = ctx.range("height");
    const span = ctx.range("span") / 2;
    const pole = ctx.paint("pole");
    const coat = ctx.paint("coat");
    const sacking = ctx.paint("sacking");
    const straw = ctx.paint("straw");
    const hatPaint = ctx.paint("hat");
    const dark = ctx.paint("dark");
    const shoulder = H - 0.75;
    // The cross.
    shape.beam(ORIGIN, [0, -0.1, -0.05], [0, H - 0.3, -0.05], 0.1, 0.1, pole, { collide: true });
    shape.beam(ORIGIN, [-span, shoulder, -0.05], [span, shoulder + 0.03, -0.05], 0.07, 0.07, pole);
    // The coat: its body hung from the shoulders, a little wider at the hem; its sleeves along the arms.
    const droop = (rng() - 0.5) * 0.08;
    shape.box(moved(ORIGIN, [0, shoulder - 0.42, 0]), [0.3, 0.45, 0.15], coat, { taper: [1.18, 0.95] });
    for (const s of [-1, 1]) {
      shape.beam(ORIGIN, [s * 0.26, shoulder, 0], [s * (span - 0.12), shoulder - 0.06 + droop * s, 0], 0.22, 0.2, coat, { taper: [1, 0.85] });
      // Straw out of the cuff.
      if (!far) {
        for (let k = 0; k < 4; k++) {
          const a = (k / 4) * Math.PI * 2 + rng();
          shape.beam(ORIGIN, [s * (span - 0.14), shoulder - 0.06 + droop * s, 0], [s * (span + 0.12 + rng() * 0.08), shoulder - 0.06 + Math.sin(a) * 0.12, Math.cos(a) * 0.12], 0.025, 0.025, straw);
        }
      }
    }
    // Straw out of the hem.
    if (!far) {
      for (let k = 0; k < 9; k++) {
        const x = -0.3 + (k / 8) * 0.6;
        shape.beam(ORIGIN, [x, shoulder - 0.82, (rng() - 0.5) * 0.2], [x * 1.2 + (rng() - 0.5) * 0.1, shoulder - 1.05 - rng() * 0.1, (rng() - 0.5) * 0.3], 0.03, 0.03, straw);
      }
    }
    // The head: a stuffed sack, tied at the neck; two dark eyes.
    const neck = shoulder + 0.08;
    shape.lathe(moved(ORIGIN, [0, neck, 0]), [[0.06, 0], [0.17, 0.08], [0.21, 0.22], [0.18, 0.38], [0.08, 0.46], [0, 0.48]], sacking, { sides: far ? 6 : 10 });
    if (!far) for (const s of [-1, 1]) shape.box(moved(ORIGIN, [s * 0.07, neck + 0.27, 0.2]), [0.03, 0.03, 0.015], dark);
    // The hat: a brim and a battered crown, set a little askew.
    if (ctx.chance("hat")) {
      const at: Vec3 = [0, neck + 0.38, 0];
      shape.lathe(moved(ORIGIN, at), [[0.34, 0], [0.33, 0.025], [0.16, 0.04], [0.15, 0.2], [0.12, 0.24], [0, 0.25]], hatPaint, { sides: far ? 8 : 14, bottom: hatPaint });
    }
  },
};
