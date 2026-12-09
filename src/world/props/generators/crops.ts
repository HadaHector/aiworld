import type { PropContext, PropGenerator } from "../propGenerator";
import type { PropParam } from "../propTypes";
import { ORIGIN, moved } from "../propShapes";
import type { Vec3 } from "../../buildings/buildingGeometry";
import type { Paint } from "../../buildings/buildingTypes";

/**
 * A farm's field and what stands in it (FEATURES.md, *Homestead*): the crop - the whole field in one
 * prop, its plants in rows running front to back (+z, the front, toward the farm's lane), its soil
 * painted by its spill - and the scarecrow. Most of a crop is cut already (the owner, 2026-12-09: a
 * fifth as many plants, on a field three times the size): a few ragged patches of it left standing
 * inside the field (not a whole row along its edge - the owner, the same day), a plant left behind
 * here and there in the rest. Leaves and heads are painted cards (props/paintedTextures.ts),
 * as the foliage is. A little over life size (GEOMETRY.md), so they read from the lane.
 */

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const plus = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

/** A flat quad laid by hand: its texture coordinates (`uvs`, 0-1 over a material one unit across)
 *  one per corner, u running along its first edge. One-sided: a cut-out is drawn from both. */
function quad(ctx: PropContext, corners: Vec3[], uvs: [number, number][], paint: Paint): void {
  const n = unit(cross(sub(corners[1], corners[0]), sub(corners[3], corners[0])));
  const t = unit(sub(corners[1], corners[0]));
  ctx.shape.b.raw(corners, corners.map(() => n), corners.map(() => t), uvs, paint);
}

/**
 * A painted leaf on a card (a cut-out material's 2x2 atlas, `cell` 0-3, its stalk at the cell's
 * foot): from `base` out along `dir` (level), `length` long and `width` across, its spine rising (or
 * falling) as `lift` says at each point along it (0-1), its edges cupped up by `cup`, bent in
 * `segments` pieces.
 */
function card(ctx: PropContext, base: Vec3, dir: Vec3, length: number, width: number, lift: (t: number) => number, cup: number, segments: number, cell: number, paint: Paint): void {
  const side: Vec3 = unit([-dir[2], 0, dir[0]]);
  const u0 = (cell % 2) * 0.5;
  const v0 = Math.floor(cell / 2) * 0.5;
  const at = (t: number, s: number): Vec3 => {
    const spine: Vec3 = [base[0] + dir[0] * length * t, base[1] + lift(t), base[2] + dir[2] * length * t];
    return plus(plus(spine, side, s * width * 0.5), [0, 1, 0], cup * Math.abs(s));
  };
  // Its texture's v runs down the cell: its foot (the stalk) at the bottom.
  const v = (t: number): number => v0 + (1 - t) * 0.5;
  for (let i = 0; i < segments; i++) {
    const t0 = i / segments;
    const t1 = (i + 1) / segments;
    quad(ctx, [at(t0, -1), at(t0, 1), at(t1, 1), at(t1, -1)], [[u0, v(t0)], [u0 + 0.5, v(t0)], [u0 + 0.5, v(t1)], [u0, v(t1)]], paint);
  }
}

/** The rows' x across a field `hw` either side of its middle, `gap` apart, centred. */
function rowsAcross(hw: number, gap: number): number[] {
  const n = Math.max(1, Math.floor((hw * 2) / gap));
  return Array.from({ length: n }, (_, i) => -((n - 1) * gap) / 2 + i * gap);
}

/**
 * Which of a field's plants still stand (row `i` of `rows`, plant `j` of `along` in it): the crop is
 * cut, but here and there inside the field a ragged patch was left - `patches` of them, each across
 * a few rows (`patchRows`) and some plants along (`patchLength`), its ends uneven, never on the
 * field's edge rows - and elsewhere only a `straggler` now and then; in a patch a plant `missing`
 * (cut, or never came) now and then.
 */
function standing(ctx: PropContext, rows: number, along: number): (i: number, j: number) => boolean {
  const { rng } = ctx;
  const patches = Array.from({ length: ctx.count("patches") }, () => {
    const width = Math.min(Math.max(1, rows - 2), ctx.count("patchRows"));
    const length = Math.min(Math.max(1, along - 2), ctx.count("patchLength"));
    const row = 1 + Math.floor(rng() * Math.max(1, rows - 1 - width));
    const at = 1 + Math.floor(rng() * Math.max(1, along - 1 - length));
    // Each of its rows starts and ends a plant or so off the others.
    const ends = Array.from({ length: width }, () => [at + Math.floor(rng() * 2.5) - 1, at + length - 1 + Math.floor(rng() * 2.5) - 1]);
    return { row, ends };
  });
  return (i, j) => {
    for (const patch of patches) {
      const e = patch.ends[i - patch.row];
      if (e && j >= e[0] && j <= e[1]) return !ctx.chance("missing");
    }
    return ctx.chance("straggler");
  };
}

/** The params every crop of rows shares. */
const FIELD_PARAMS: Record<"width" | "depth" | "patches" | "patchRows" | "patchLength" | "straggler" | "missing", PropParam> = {
  width: { kind: "range", default: [46, 64], min: 4, doc: "the field across its front" },
  depth: { kind: "range", default: [32, 46], min: 4, doc: "the field front to back" },
  patches: { kind: "count", default: [1, 3], min: 0, doc: "how many patches of it are left standing" },
  patchRows: { kind: "count", default: [2, 3], min: 1, doc: "how many rows a patch is across" },
  patchLength: { kind: "count", default: [3, 6], min: 1, doc: "how many plants a patch runs along its rows" },
  straggler: { kind: "chance", default: 0.03, doc: "how likely a plant outside the patches was left" },
  missing: { kind: "chance", default: 0.15, doc: "how likely a plant in a patch is gone" },
};

/**
 * A field of cabbages: in rows front to back, each a round head nested in a rosette of broad outer
 * leaves curling up - most of them cut. Walked through.
 */
export const cabbageField: PropGenerator = {
  doc: "A field of cabbages in rows, mostly cut - round heads in rosettes of painted, curling outer leaves.",
  params: {
    ...FIELD_PARAMS,
    rowGap: { kind: "range", default: [3.1, 3.6], min: 0.5, doc: "between its rows" },
    plantGap: { kind: "range", default: [2.2, 2.6], min: 0.4, doc: "between the plants along a row" },
    head: { kind: "range", default: [0.42, 0.5], min: 0.05, doc: "a head's radius" },
  },
  parts: ["leaf", "head"],
  build(ctx) {
    const { rng, far } = ctx;
    const hw = ctx.range("width") / 2;
    const hd = ctx.range("depth") / 2;
    const rowGap = ctx.range("rowGap");
    const plantGap = ctx.range("plantGap");
    const headR = ctx.range("head");
    const leafPaint = ctx.paint("leaf");
    const headPaint = ctx.paint("head");
    const xs = rowsAcross(hw, rowGap);
    const along = Math.max(1, Math.floor((hd * 2) / plantGap));
    const stands = standing(ctx, xs.length, along);
    ctx.shape.b.reach([[-hw, 0, -hd], [hw, 0, hd]]);
    xs.forEach((x, i) => {
      for (let j = 0; j < along; j++) {
        if (!stands(i, j)) continue;
        const z = -((along - 1) * plantGap) / 2 + j * plantGap + (rng() - 0.5) * 0.15;
        const r = headR * (0.85 + rng() * 0.3);
        const at: Vec3 = [x + (rng() - 0.5) * 0.25, 0.1, z];
        // The head: a ball a little flattened, its foot sunk among the leaves.
        ctx.shape.lathe(moved(ORIGIN, at), [[r * 0.55, 0], [r * 0.95, r * 0.4], [r, r * 0.75], [r * 0.7, r * 1.25], [0, r * 1.45]], headPaint, { sides: far ? 5 : 8 });
        // The outer leaves round it, spreading low and curling up at their ends; and (near) a few
        // more cupped up close round the head.
        const spin = rng() * Math.PI * 2;
        const ring = (count: number, from: number, length: number, rise: number, flat: number, offset: number): void => {
          for (let k = 0; k < count; k++) {
            const a = spin + ((k + offset) / count) * Math.PI * 2 + (rng() - 0.5) * 0.4;
            const dir: Vec3 = [Math.cos(a), 0, Math.sin(a)];
            const l = length * (0.9 + rng() * 0.25);
            const up = rise * (0.8 + rng() * 0.4);
            card(ctx, plus(at, dir, from), dir, l, l * 0.95, (t) => -0.06 + t * flat + t * t * up, r * 0.12, far ? 1 : 2, Math.floor(rng() * 4), leafPaint);
          }
        };
        ring(far ? 5 : 7, r * 0.2, r * 2.9, r * 0.6, r * 0.25, 0);
        if (!far) ring(3, r * 0.1, r * 1.7, r * 1.1, r * 0.5, 0.5);
      }
    });
  },
};

/**
 * A field of sunflowers: tall stems in rows front to back, a few broad leaves down each, and a heavy
 * head nodding - every one of them facing the same way, as a field of them does, toward its front
 * and a little aside - most of them cut. Walked through.
 */
export const sunflowerField: PropGenerator = {
  doc: "A field of sunflowers in rows, mostly cut - tall stems, painted leaves, heavy painted heads all facing one way.",
  params: {
    ...FIELD_PARAMS,
    // More of them scattered, fewer in patches (the owner, 2026-12-09) - a tall plant left standing
    // alone reads; a cabbage on its own is lost.
    patchLength: { kind: "count", default: [2, 4], min: 1, doc: "how many plants a patch runs along its rows" },
    straggler: { kind: "chance", default: 0.08, doc: "how likely a plant outside the patches was left" },
    rowGap: { kind: "range", default: [3.0, 3.5], min: 0.5, doc: "between its rows" },
    plantGap: { kind: "range", default: [2.2, 2.6], min: 0.3, doc: "between the plants along a row" },
    height: { kind: "range", default: [2.8, 3.4], min: 0.5, doc: "a plant's height" },
    head: { kind: "range", default: [0.42, 0.52], min: 0.05, doc: "a head's radius to its petals' tips" },
    facing: { kind: "range", default: [-0.5, 0.5], doc: "which way the heads face, radians off its front" },
  },
  parts: ["stem", "leaf", "face", "back"],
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
    const facePaint = ctx.paint("face");
    const backPaint = ctx.paint("back");
    const xs = rowsAcross(hw, rowGap);
    const along = Math.max(1, Math.floor((hd * 2) / plantGap));
    const stands = standing(ctx, xs.length, along);
    ctx.shape.b.reach([[-hw, 0, -hd], [hw, 0, hd]]);
    xs.forEach((x, i) => {
      for (let j = 0; j < along; j++) {
        if (!stands(i, j)) continue;
        const z = -((along - 1) * plantGap) / 2 + j * plantGap + (rng() - 0.5) * 0.15;
        const h = tall * (0.82 + rng() * 0.28);
        const r = headR * 2 * (0.85 + rng() * 0.3);
        const foot: Vec3 = [x + (rng() - 0.5) * 0.15, 0, z];
        // The stem leans a little, bending over at its top toward the way it faces.
        const a = facing + (rng() - 0.5) * 0.5;
        const face: Vec3 = unit([Math.sin(a), -0.05 - rng() * 0.25, Math.cos(a)]);
        const top: Vec3 = [foot[0] + face[0] * 0.3, h, foot[2] + face[2] * 0.3];
        ctx.shape.beam(ORIGIN, foot, top, 0.1, 0.1, stem, { taper: [1, 0.7] });
        // Its leaves down the stem, broad, drooping.
        const count = far ? 2 : 4 + Math.floor(rng() * 2);
        for (let k = 0; k < count; k++) {
          const t = 0.25 + (k / count) * 0.55;
          const at: Vec3 = [foot[0] + (top[0] - foot[0]) * t, foot[1] + (top[1] - foot[1]) * t, foot[2] + (top[2] - foot[2]) * t];
          const b = rng() * Math.PI * 2;
          const dir: Vec3 = [Math.cos(b), 0, Math.sin(b)];
          const length = 1.05 + rng() * 0.3 - t * 0.3;
          card(ctx, at, dir, length, length * 0.85, (u) => u * 0.25 - u * u * 0.55, 0.06, far ? 1 : 2, Math.floor(rng() * 4), leafPaint);
        }
        // The head: its face and its back, two cards a little apart, facing `face` - on a short neck
        // bent over from the stem's top.
        const centre = plus(top, face, 0.1);
        ctx.shape.beam(ORIGIN, top, plus(centre, face, -0.04), 0.08, 0.08, stem);
        const side = unit(cross(face, [0, 1, 0]));
        const up = unit(cross(side, face));
        const corner = (s: number, t: number, ahead: number): Vec3 => plus(plus(plus(centre, side, s * r), up, t * r), face, ahead);
        const uvs: [number, number][] = [[1, 1], [0, 1], [0, 0], [1, 0]];
        quad(ctx, [corner(-1, -1, 0.02), corner(1, -1, 0.02), corner(1, 1, 0.02), corner(-1, 1, 0.02)], uvs, facePaint);
        quad(ctx, [corner(-1, -1, -0.02), corner(1, -1, -0.02), corner(1, 1, -0.02), corner(-1, 1, -0.02)], uvs, backPaint);
      }
    });
  },
};

/**
 * A field of grain: the standing crop is its soil's own (its spill's material grows it as grass); the
 * prop draws nothing - it only gives the field its size, for its spill and the farm's plan. Walked
 * through.
 */
export const grainField: PropGenerator = {
  doc: "A field of grain - the crop is its soil's grass; the prop draws nothing, only gives the field its size.",
  params: {
    width: FIELD_PARAMS.width,
    depth: FIELD_PARAMS.depth,
  },
  parts: [],
  build(ctx) {
    const hw = ctx.range("width") / 2;
    const hd = ctx.range("depth") / 2;
    ctx.shape.b.reach([[-hw, 0, -hd], [hw, 0, hd]]);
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
