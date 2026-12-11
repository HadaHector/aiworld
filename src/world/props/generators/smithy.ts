import type { Vec3 } from "../../buildings/buildingGeometry";
import type { Paint } from "../../buildings/buildingTypes";
import type { PropContext, PropGenerator } from "../propGenerator";
import { ORIGIN, between, moved } from "../propShapes";

/**
 * A smithy's fittings (FEATURES.md, *Smithy*): the forge against its chimney, the anvil on its stump
 * before it, the quench tub, the rack of tongs and hammers on the wall, the coal bin. Authored at the
 * world's twice-life scale, as the furniture is: the anvil's face at the height of a table's top. Each
 * stands on y 0, its front toward +z; one for a wall has its back toward -z.
 */

/** A box with its centre at `c`, `half` its half extents. */
function slab(ctx: PropContext, c: Vec3, half: Vec3, paint: Paint, options: { collide?: boolean; bottom?: boolean; taper?: [number, number]; bevel?: number } = {}): void {
  ctx.shape.box(moved(ORIGIN, c), half, paint, options);
}

/** A flat four-cornered face, its normal by its winding (corners counter-clockwise seen from in
 *  front), its texture laid flat on it a metre a unit, u along its first edge. */
function face(ctx: PropContext, corners: Vec3[], paint: Paint): void {
  const e1: Vec3 = [corners[1][0] - corners[0][0], corners[1][1] - corners[0][1], corners[1][2] - corners[0][2]];
  const e2: Vec3 = [corners[3][0] - corners[0][0], corners[3][1] - corners[0][1], corners[3][2] - corners[0][2]];
  const n: Vec3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const nl = Math.hypot(n[0], n[1], n[2]) || 1;
  const normal: Vec3 = [n[0] / nl, n[1] / nl, n[2] / nl];
  const tl = Math.hypot(e1[0], e1[1], e1[2]) || 1;
  const tangent: Vec3 = [e1[0] / tl, e1[1] / tl, e1[2] / tl];
  // v along the face, square to u.
  const bitangent: Vec3 = [normal[1] * tangent[2] - normal[2] * tangent[1], normal[2] * tangent[0] - normal[0] * tangent[2], normal[0] * tangent[1] - normal[1] * tangent[0]];
  const uvs = corners.map((p): [number, number] => {
    const d: Vec3 = [p[0] - corners[0][0], p[1] - corners[0][1], p[2] - corners[0][2]];
    return [d[0] * tangent[0] + d[1] * tangent[1] + d[2] * tangent[2], d[0] * bitangent[0] + d[1] * bitangent[1] + d[2] * bitangent[2]];
  });
  ctx.shape.b.raw(corners, corners.map(() => normal), corners.map(() => tangent), uvs, paint);
}

/** A pair of tongs, `length` long from its jaws at `from` along `dir` (flat), lying at height `y`. */
function tongs(ctx: PropContext, from: Vec3, dir: [number, number], length: number, iron: Paint): void {
  const [dx, dz] = dir;
  const sx = -dz;
  const sz = dx;
  // Two reins, crossing at the rivet a fifth of the way from the jaws, spreading to the handles.
  const pivot: Vec3 = [from[0] + dx * length * 0.2, from[1], from[2] + dz * length * 0.2];
  for (const side of [-1, 1]) {
    const jaw: Vec3 = [from[0] + sx * side * 0.05, from[1], from[2] + sz * side * 0.05];
    const end: Vec3 = [from[0] + dx * length - sx * side * 0.1, from[1], from[2] + dz * length - sz * side * 0.1];
    ctx.shape.beam(ORIGIN, jaw, pivot, 0.05, 0.04, iron);
    ctx.shape.beam(ORIGIN, pivot, end, 0.045, 0.035, iron, { taper: [1, 0.7] });
  }
}

/** A hammer, its head at `head`, its handle back along `dir` (flat), lying at `head`'s height. */
function hammer(ctx: PropContext, head: Vec3, dir: [number, number], handle: Paint, iron: Paint): void {
  const [dx, dz] = dir;
  const length = 0.85;
  ctx.shape.beam(ORIGIN, head, [head[0] + dx * length, head[1], head[2] + dz * length], 0.07, 0.06, handle, { taper: [1, 0.85] });
  ctx.shape.beam(ORIGIN, [head[0] + dz * 0.16, head[1] + 0.02, head[2] - dx * 0.16], [head[0] - dz * 0.16, head[1] + 0.02, head[2] + dx * 0.16], 0.12, 0.12, iron, { bevel: 0.02 });
}

/**
 * A forge: a raised hearth of stone, waist high, a rim round its bed of glowing coals; a hood over it
 * against the wall, drawing the smoke up into the chimney, narrowing as it rises; and a great leather
 * bellows on a stand at its side, its nozzle into the hearth, its lever up over it. Tongs and a poker
 * on the hearth's rim.
 */
export const forge: PropGenerator = {
  doc: "A forge: a stone hearth with a rim round its coals, a hood up to the chimney, bellows at its side.",
  params: {
    width: { kind: "range", default: [2.8, 3.2], min: 1, doc: "the hearth across" },
    depth: { kind: "range", default: [1.8, 2.1], min: 0.6, doc: "the hearth out from the wall" },
    height: { kind: "range", default: [1.35, 1.5], min: 0.4, doc: "the hearth's rim" },
    hood: { kind: "range", default: [4.4, 5], min: 1.5, doc: "how high its hood and flue reach" },
    fire: { kind: "chance", default: 0.85, doc: "how likely its coals are glowing" },
  },
  parts: ["stone", "soot", "coals", "timber", "leather", "iron"],
  build(ctx) {
    const { rng } = ctx;
    const w = ctx.range("width") / 2;
    const d = ctx.range("depth") / 2;
    const h = ctx.range("height");
    const top = ctx.range("hood");
    const stone = ctx.paint("stone");
    const soot = ctx.paint("soot");
    const iron = ctx.paint("iron");
    const timber = ctx.paint("timber");
    // The hearth: a block of stone up to the bed, a rim round the bed above it.
    const rim = 0.22;
    const bed = h - 0.18;
    slab(ctx, [0, bed / 2, 0], [w, bed / 2, d], stone, { collide: true, bevel: 0.05 });
    slab(ctx, [0, h - 0.09, -d + rim / 2], [w, 0.09, rim / 2], stone, { bottom: false, collide: true, bevel: 0.03 });
    slab(ctx, [0, h - 0.09, d - rim / 2], [w, 0.09, rim / 2], stone, { bottom: false, collide: true, bevel: 0.03 });
    for (const sx of [-1, 1]) slab(ctx, [sx * (w - rim / 2), h - 0.09, 0], [rim / 2, 0.09, d - rim], stone, { bottom: false, collide: true, bevel: 0.03 });
    // Its bed: sooted stone, a mound of coals in its middle.
    slab(ctx, [0, bed + 0.01, 0], [w - rim, 0.01, d - rim], soot, { bottom: false });
    const lit = ctx.chance("fire");
    const coals = ctx.paint(lit ? "coals" : "soot");
    ctx.shape.lathe(moved(ORIGIN, [0, bed, 0]), [[0.75, 0], [0.62, 0.1], [0.35, 0.17], [0, 0.2]], coals, { sides: ctx.far ? 6 : 10 });
    // The hood: from a little over the hearth's front to the wall, narrowing up to its throat, then a
    // flue straight up the wall to the chimney. Open beneath, sooted inside.
    const hoodFoot = h + 1.15;
    const throat = Math.min(top - 0.6, hoodFoot + 1.4);
    const back = -d;
    const fw = w + 0.1;
    const ff = d + 0.1;
    const tw = Math.max(0.5, w * 0.35);
    const tf = back + 0.75;
    const a: Vec3 = [-fw, hoodFoot, ff];
    const b: Vec3 = [fw, hoodFoot, ff];
    const c: Vec3 = [tw, throat, tf];
    const e: Vec3 = [-tw, throat, tf];
    // Front, its two sides (each to the wall), and its foot's lip.
    face(ctx, [a, b, c, e], stone);
    face(ctx, [b, [fw, hoodFoot, back], [tw, throat, back], c], stone);
    face(ctx, [[-fw, hoodFoot, back], a, e, [-tw, throat, back]], stone);
    slab(ctx, [0, hoodFoot - 0.1, ff - 0.08], [fw + 0.04, 0.1, 0.1], stone, { bevel: 0.03 });
    // Its sooted inside, seen from below: the underside of each face, a little in.
    face(ctx, [[fw - 0.05, hoodFoot + 0.02, ff - 0.05], [-fw + 0.05, hoodFoot + 0.02, ff - 0.05], [-tw, throat - 0.05, tf - 0.05], [tw, throat - 0.05, tf - 0.05]], soot);
    face(ctx, [[fw - 0.05, hoodFoot + 0.02, back], [fw - 0.05, hoodFoot + 0.02, ff - 0.05], [tw - 0.05, throat - 0.05, tf - 0.05], [tw - 0.05, throat - 0.05, back]], soot);
    face(ctx, [[-fw + 0.05, hoodFoot + 0.02, ff - 0.05], [-fw + 0.05, hoodFoot + 0.02, back], [-tw + 0.05, throat - 0.05, back], [-tw + 0.05, throat - 0.05, tf - 0.05]], soot);
    // The flue up the wall from the throat.
    slab(ctx, [0, (throat + top) / 2, (back + tf) / 2], [tw, (top - throat) / 2, (tf - back) / 2], stone, { bottom: false });
    ctx.shape.solid([[-fw, hoodFoot, back], [fw, hoodFoot, back], [-fw, hoodFoot, ff], [fw, hoodFoot, ff], [-tw, top, back], [tw, top, back], [-tw, top, tf], [tw, top, tf]]);
    if (ctx.far) return;
    // The bellows at one side, on a low stand along the hearth, its nozzle into the hearth's side:
    // two pear-shaped boards with the leather between, pleated, wide at its back, drawn in to the
    // nozzle; a lever up from its top board to work it.
    const side = rng() < 0.5 ? -1 : 1;
    const nozzleX = side * w;
    const length = 1.7;
    const backX = side * (w + length);
    const stand = 0.75;
    for (const along of [0.3, 0.8]) for (const sz of [-1, 1]) slab(ctx, [side * (w + length * along), stand / 2, sz * 0.35], [0.07, stand / 2, 0.07], timber, { collide: true, taper: [0.85, 1] });
    for (const sz of [-1, 1]) slab(ctx, [side * (w + length * 0.55), stand - 0.05, sz * 0.35], [length * 0.33, 0.05, 0.06], timber);
    const leather = ctx.paint("leather");
    const mid = (nozzleX + side * 0.3 + backX) / 2;
    const half = Math.abs(backX - nozzleX - side * 0.3) / 2;
    const y0 = stand + 0.05;
    const bodyH = 0.42;
    // (Each framed at its middle, its z toward its back - a box stands centred on its frame - and
    // tapered toward the nozzle.)
    const along = (y: number): ReturnType<typeof between> => between(ORIGIN, [mid, y, 0], [backX, y, 0], [0, 1, 0]);
    ctx.shape.box(along(y0 + 0.03), [0.5, 0.03, half], timber, { taper: [0.3, 1], taperAxis: "z" });
    ctx.shape.box(along(y0 + bodyH / 2), [0.44, bodyH / 2 - 0.03, half * 0.96], leather, { taper: [0.25, 1], taperAxis: "z" });
    // A pleat round it, half-way up.
    ctx.shape.box(along(y0 + bodyH / 2), [0.47, 0.03, half * 0.9], leather, { taper: [0.28, 1], taperAxis: "z" });
    ctx.shape.box(along(y0 + bodyH - 0.03), [0.5, 0.03, half], timber, { taper: [0.3, 1], taperAxis: "z" });
    ctx.shape.cylinder(between(ORIGIN, [nozzleX + side * 0.4, y0 + bodyH / 2, 0], [nozzleX - side * 0.05, y0 + bodyH / 2 - 0.05, 0], [0, 1, 0]), 0.46, [0.08, 0.05], iron, { sides: 6 });
    // Its lever: a pole up from the top board's back, leaning out over its back.
    ctx.shape.beam(ORIGIN, [backX - side * 0.25, y0 + bodyH, 0], [backX + side * 0.2, y0 + bodyH + 1.4, 0.1], 0.07, 0.07, timber, { taper: [1, 0.8] });
    // Tongs and a poker on the rim.
    tongs(ctx, [-w * 0.3, h + 0.02, d - rim / 2], [1, 0], w * 0.9, iron);
    ctx.shape.beam(ORIGIN, [w * 0.2, h + 0.02, -d + rim / 2], [w * 0.95, h + 0.02, -d + rim / 2 + 0.05], 0.05, 0.05, iron);
    if (!lit) return;
    // A low fire over its coals, its light just over them.
    ctx.mount("flame", [0, bed + 0.2, 0], 0.5, 0.45);
    ctx.light([0, h + 0.5, d * 0.3]);
  },
};

/**
 * An anvil on its stump: a squat block of a stump, bark on, end grain up; on it the anvil - its foot
 * spread, its waist drawn in, its face a long flat block, its horn tapering out of one end, its heel
 * square at the other. A hammer laid on it now and then.
 */
export const anvil: PropGenerator = {
  doc: "An anvil on a stump: face, horn, heel, waist and foot; now and then a hammer on it.",
  params: {
    stump: { kind: "range", default: [0.9, 1.05], min: 0.2, doc: "the stump's height" },
    length: { kind: "range", default: [1.2, 1.45], min: 0.3, doc: "the face, end to end" },
    hammer: { kind: "chance", default: 0.6, doc: "how likely a hammer lies on it" },
  },
  parts: ["bark", "end", "iron", "handle"],
  build(ctx) {
    const { rng } = ctx;
    const s = ctx.range("stump");
    const l = ctx.range("length") / 2;
    const iron = ctx.paint("iron");
    const r = 0.5 + rng() * 0.08;
    ctx.shape.cylinder(between(ORIGIN, [0, 0, 0], [0, s, 0], [0, 0, 1]), s, [r * 1.08, r], ctx.paint("bark"), { ends: ctx.paint("end"), caps: "end", collide: true, sides: ctx.far ? 7 : 11 });
    // The anvil: foot, waist, face - its long way along x.
    const foot = 0.14;
    const waist = 0.22;
    const faceH = 0.22;
    slab(ctx, [0, s + foot / 2, 0], [l * 0.55, foot / 2, 0.3], iron, { collide: true, bevel: 0.03, taper: [1, 0.85] });
    slab(ctx, [0, s + foot + waist / 2, 0], [l * 0.42, waist / 2, 0.17], iron, { collide: true, taper: [1.2, 1] });
    const faceY = s + foot + waist;
    slab(ctx, [-l * 0.12, faceY + faceH / 2, 0], [l * 0.6, faceH / 2, 0.22], iron, { collide: true, bevel: 0.025 });
    // The horn out of the face's one end, round and tapering to a point, its top a little under the face.
    const hornFrom = l * 0.48;
    const hornLen = l * 0.62;
    ctx.shape.cylinder(between(ORIGIN, [hornFrom, faceY + faceH * 0.55, 0], [hornFrom + hornLen, faceY + faceH * 0.78, 0], [0, 1, 0]), hornLen, [faceH * 0.5, 0.025], iron, { sides: ctx.far ? 6 : 10 });
    if (ctx.far || !ctx.chance("hammer")) return;
    hammer(ctx, [-l * 0.35, faceY + faceH + 0.06, 0.05], [Math.cos(0.4 + rng() * 0.6), Math.sin(0.4 + rng() * 0.6)], ctx.paint("handle"), iron);
  },
};

/** A quench tub: half a barrel, its staves hooped with iron, full of dark water. */
export const quenchTub: PropGenerator = {
  doc: "A quench tub: half a barrel, iron-hooped, full of dark water.",
  params: {
    radius: { kind: "range", default: [0.6, 0.72], min: 0.2, doc: "its radius" },
    height: { kind: "range", default: [0.95, 1.1], min: 0.2, doc: "its rim's height" },
  },
  parts: ["staves", "iron", "water"],
  build(ctx) {
    const r = ctx.range("radius");
    const h = ctx.range("height");
    const staves = ctx.paint("staves");
    const iron = ctx.paint("iron");
    const sides = ctx.far ? 8 : 14;
    // Its staves, swelling a little to the rim; its rim's inside, down to the water.
    ctx.shape.lathe(ORIGIN, [[r * 0.92, 0], [r, h * 0.6], [r * 1.02, h], [r * 0.94, h], [r * 0.93, h - 0.12]], staves, { sides, bottom: staves });
    ctx.shape.solid([[-r, 0, -r], [r, 0, -r], [-r, 0, r], [r, 0, r], [-r, h, -r], [r, h, -r], [-r, h, r], [r, h, r]]);
    // The water, near the rim.
    ctx.shape.lathe(moved(ORIGIN, [0, h - 0.13, 0]), [[r * 0.93, 0], [0, 0.001]], ctx.paint("water"), { sides });
    if (ctx.far) return;
    // Two iron hoops.
    for (const y of [h * 0.18, h * 0.82]) ctx.shape.lathe(moved(ORIGIN, [0, y - 0.04, 0]), [[r * (y > h / 2 ? 1.025 : 0.97), 0], [r * (y > h / 2 ? 1.03 : 0.975), 0.08]], iron, { sides });
  },
};

/** A smith's rack on the wall: a board, pegs out of it, tongs and hammers and a file or two hung on
 *  them, heads down. */
export const smithRack: PropGenerator = {
  doc: "A wall board of pegs, a smith's tongs and hammers hung on it.",
  params: {
    width: { kind: "range", default: [2.2, 3], min: 0.5, doc: "along the wall" },
    tools: { kind: "count", default: [4, 6], min: 0, doc: "tools hung on it" },
  },
  parts: ["board", "handle", "iron"],
  build(ctx) {
    const { rng } = ctx;
    const w = ctx.range("width") / 2;
    const board = ctx.paint("board");
    const handle = ctx.paint("handle");
    const iron = ctx.paint("iron");
    const back = -0.3;
    const top = 2.5;
    slab(ctx, [0, top, back + 0.05], [w, 0.2, 0.05], board);
    if (ctx.far) return;
    const tools = ctx.count("tools");
    for (let n = 0; n < tools; n++) {
      const x = tools === 1 ? 0 : -w + 0.3 + ((2 * w - 0.6) * n) / (tools - 1);
      const z = back + 0.2;
      ctx.shape.beam(ORIGIN, [x, top - 0.05, back + 0.08], [x, top - 0.02, back + 0.3], 0.05, 0.05, handle);
      const kind = Math.floor(rng() * 3);
      if (kind === 0) {
        // Tongs, hanging by their handles.
        for (const side of [-1, 1]) {
          ctx.shape.beam(ORIGIN, [x + side * 0.06, top - 0.08, z], [x + side * 0.02, top - 1.1, z], 0.04, 0.035, iron);
          ctx.shape.beam(ORIGIN, [x + side * 0.02, top - 1.1, z], [x - side * 0.03, top - 1.45, z], 0.05, 0.04, iron);
        }
      } else if (kind === 1) {
        // A hammer, head down.
        ctx.shape.beam(ORIGIN, [x, top - 0.06, z], [x, top - 0.9, z], 0.07, 0.06, handle, { taper: [1, 0.85] });
        slab(ctx, [x, top - 0.97, z], [0.17, 0.07, 0.06], iron, { bevel: 0.02 });
      } else {
        // A file or a chisel, hung by its tang.
        slab(ctx, [x, top - 0.25, z], [0.035, 0.18, 0.035], handle);
        slab(ctx, [x, top - 0.7, z], [0.03, 0.28, 0.012], iron);
      }
    }
  },
};

/** A coal bin: a box of planks, open on top, heaped with coal; a shovel in it now and then. */
export const coalBin: PropGenerator = {
  doc: "A plank box heaped with coal, a shovel stuck in it.",
  params: {
    width: { kind: "range", default: [1.5, 1.9], min: 0.4, doc: "across it" },
    depth: { kind: "range", default: [1.1, 1.3], min: 0.4, doc: "front to back" },
    height: { kind: "range", default: [0.8, 0.95], min: 0.2, doc: "its sides' height" },
    shovel: { kind: "chance", default: 0.6, doc: "how likely a shovel stands in it" },
  },
  parts: ["planks", "coal", "handle", "iron"],
  build(ctx) {
    const { rng } = ctx;
    const w = ctx.range("width") / 2;
    const d = ctx.range("depth") / 2;
    const h = ctx.range("height");
    const planks = ctx.paint("planks");
    const t = 0.06;
    // Its four sides, the front lower, so the coal can be got at.
    slab(ctx, [0, h / 2, -d + t / 2], [w, h / 2, t / 2], planks, { collide: true });
    slab(ctx, [0, h * 0.35, d - t / 2], [w, h * 0.35, t / 2], planks, { collide: true });
    for (const sx of [-1, 1]) slab(ctx, [sx * (w - t / 2), h / 2, 0], [t / 2, h / 2, d - t], planks, { collide: true });
    // The coal: a heap in it, highest at its back.
    const coal = ctx.paint("coal");
    ctx.shape.lathe(moved(ORIGIN, [0, h * 0.5, -d * 0.15]), [[Math.min(w, d) * 1.05, 0], [Math.min(w, d) * 0.7, h * 0.3], [0, h * 0.42]], coal, { sides: ctx.far ? 6 : 9 });
    if (ctx.far) return;
    // Lumps on top, every way.
    for (let n = 0; n < 9; n++) {
      const x = (rng() - 0.5) * w * 1.4;
      const z = (rng() - 0.5) * d * 1.2;
      const s = 0.07 + rng() * 0.06;
      ctx.shape.box(moved(ORIGIN, [x, h * 0.62 + rng() * h * 0.2, z]), [s, s * 0.8, s * 1.1], coal, { bevel: s * 0.3 });
    }
    if (!ctx.chance("shovel")) return;
    const lean = rng() < 0.5 ? -1 : 1;
    ctx.shape.beam(ORIGIN, [lean * w * 0.3, h * 0.6, 0], [lean * w * 0.55, h + 1.3, -d * 0.4], 0.07, 0.07, ctx.paint("handle"), { taper: [1, 0.85] });
    ctx.shape.box(between(ORIGIN, [lean * w * 0.28, h * 0.55, 0.02], [lean * w * 0.3, h * 0.6, 0]), [0.2, 0.02, 0.24], ctx.paint("iron"));
  },
};
