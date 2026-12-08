import type { PropContext, PropGenerator } from "../propGenerator";
import { ORIGIN, between, moved } from "../propShapes";
import type { Vec3 } from "../../buildings/buildingGeometry";
import { campfire } from "./lodge";

/**
 * What a rough camp keeps about it - bandits', soldiers', hunters': a lookout platform on posts, a
 * cooking spit over a fire, a stand of weapons. A little over life size (GEOMETRY.md), so they read
 * from afar.
 */

/** A round pole from `a` to `b`, its ends' grain showing. */
function pole(ctx: PropContext, a: Vec3, b: Vec3, radius: number | [number, number], paint: ReturnType<PropContext["paint"]>, collide = false): void {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  ctx.shape.cylinder(between(ORIGIN, a, b, Math.abs(b[1] - a[1]) > length * 0.9 ? [0, 0, 1] : [0, 1, 0]), length, radius, paint, { ends: paint, collide });
}

/**
 * A lookout: four round posts sunk in the ground, braced across, carrying a plank platform high up
 * with a rail round it, a ladder up its front (+z) - and now and then a roof of hides over it on
 * poles. Its posts are in the way; its platform too, though nobody climbs it.
 */
export const lookout: PropGenerator = {
  doc: "A lookout - a plank platform high on four braced posts, a rail round it, a ladder up its front.",
  params: {
    height: { kind: "range", default: [5, 6], min: 1.5, doc: "the platform's height" },
    size: { kind: "range", default: [3.4, 4], min: 1, doc: "the platform's width (it is square)" },
    roof: { kind: "chance", default: 0.5, doc: "how likely a roof of hides is over it" },
  },
  parts: ["posts", "planks", "rails", "roof"],
  build(ctx) {
    const { shape, rng } = ctx;
    const h = ctx.range("height");
    const half = ctx.range("size") / 2;
    const posts = ctx.paint("posts");
    const planks = ctx.paint("planks");
    const rails = ctx.paint("rails");
    const railH = 1.2;
    const roof = ctx.chance("roof");
    const top = h + railH + (roof ? 1.6 : 0.1);
    // The posts lean in a little toward their tops, standing out from the platform's corners at the foot.
    const foot = half + 0.35;
    const head = half - 0.15;
    const corners: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (const [sx, sz] of corners) pole(ctx, [sx * foot, -0.3, sz * foot], [sx * head, top, sz * head], [0.2, 0.16], posts, true);
    const postAt = (y: number, sx: number, sz: number): Vec3 => {
      const t = (y + 0.3) / (top + 0.3);
      const d = foot + (head - foot) * t;
      return [sx * d, y, sz * d];
    };
    // Bracing: an X across each side between the ground and the platform, a rail round its foot.
    for (let k = 0; k < 4; k++) {
      const [ax, az] = corners[k];
      const [bx, bz] = corners[(k + 1) % 4];
      pole(ctx, postAt(0.5, ax, az), postAt(0.5, bx, bz), 0.1, posts);
      if (ctx.far) continue;
      pole(ctx, postAt(0.8, ax, az), postAt(h - 0.6, bx, bz), 0.09, posts);
      pole(ctx, postAt(0.8, bx, bz), postAt(h - 0.6, ax, az), 0.09, posts);
    }
    // The platform: three bearers front to back, planks across them, in the way.
    const deck = 0.12;
    // (Their tops a hair into the planks, so nothing floats.)
    for (const sx of [-1, 0, 1]) shape.box(moved(ORIGIN, [sx * (head - 0.05), h - deck - 0.14 + 0.02, 0]), [0.12, 0.14, head + 0.25], posts);
    if (ctx.far) shape.box(moved(ORIGIN, [0, h - deck / 2, 0]), [half, deck / 2, half], planks, { collide: true });
    else {
      const n = Math.max(4, Math.round((half * 2) / 0.45));
      for (let i = 0; i < n; i++) {
        const z = -half + ((i + 0.5) * half * 2) / n;
        shape.box(moved(ORIGIN, [(rng() - 0.5) * 0.1, h - deck / 2, z]), [half + 0.05, deck / 2, half / n - 0.015], planks, { grain: "z" });
      }
      shape.solid([[-half, h - deck, -half], [half, h - deck, -half], [-half, h - deck, half], [half, h - deck, half], [-half, h, -half], [half, h, -half], [-half, h, half], [half, h, half]]);
    }
    // The rail round its edge, open at the ladder's head.
    for (let k = 0; k < 4; k++) {
      const [ax, az] = corners[k];
      const [bx, bz] = corners[(k + 1) % 4];
      const front = az === 1 && bz === 1;
      for (const y of ctx.far ? [railH] : [railH, railH * 0.5]) {
        const a = postAt(h + y, ax, az);
        const b = postAt(h + y, bx, bz);
        if (front) {
          // Either side of the gap.
          pole(ctx, a, [a[0] * 0.3, a[1], a[2]], 0.07, rails);
          pole(ctx, [b[0] * 0.3, b[1], b[2]], b, 0.07, rails);
        } else pole(ctx, a, b, 0.07, rails);
      }
    }
    // The ladder: two rails from the ground out in front up to the gap, rungs between them.
    const lw = 0.45;
    const lz = head + 0.15;
    const footZ = lz + h * 0.28;
    if (!ctx.far) {
      for (const sx of [-lw, lw]) pole(ctx, [sx, -0.1, footZ], [sx, h + 0.9, lz], 0.07, posts);
      for (let y = 0.4; y < h; y += 0.45) {
        const z = footZ + (lz - footZ) * ((y + 0.1) / (h + 1));
        pole(ctx, [-lw, y, z], [lw, y, z], 0.045, posts);
      }
    }
    // A roof of hides on the posts' heads: two slopes meeting over the middle, eaves past the posts,
    // its ridge pole on king posts standing on tie beams between the post heads front and back.
    if (roof) {
      const paint = ctx.paint("roof");
      const rise = 0.9;
      const ridge = top + rise;
      const e = head + 0.5;
      const at = (x: number) => top + rise * (1 - Math.abs(x) / head) + 0.01;
      for (const sx of [-1, 1]) {
        const pts: Vec3[] = [[sx * e, at(e), -e], [sx * e, at(e), e], [0, at(0), e], [0, at(0), -e]];
        shape.b.faceToward(sx > 0 ? pts : [...pts].reverse(), [sx, 1.5, 0], paint, [0, 0, 1]);
        const under = pts.map((p) => [p[0], p[1] - 0.04, p[2]] as Vec3);
        shape.b.faceToward(sx > 0 ? [...under].reverse() : under, [-sx, -1.5, 0], paint, [0, 0, 1]);
      }
      for (const sz of [-1, 1]) {
        pole(ctx, [-head - 0.1, top - 0.15, sz * head], [head + 0.1, top - 0.15, sz * head], 0.08, posts);
        pole(ctx, [0, top - 0.2, sz * head], [0, ridge - 0.1, sz * head], 0.07, posts);
      }
      pole(ctx, [0, ridge - 0.14, -e - 0.2], [0, ridge - 0.14, e + 0.2], 0.08, posts);
    }
  },
};

/**
 * A cooking spit: a campfire (the ring, the ash, the burning logs: see campfire), two forked stakes
 * either side of it and a spit across their forks - mostly with a joint of meat on it, browning. Its
 * front is +z; the spit runs along x.
 */
export const spit: PropGenerator = {
  doc: "A cooking spit - a campfire, forked stakes either side, a spit across them with meat on it.",
  params: {
    ...campfire.params,
    height: { kind: "range", default: [1.4, 1.7], min: 0.5, doc: "the forks' height" },
    span: { kind: "range", default: [2.6, 3.0], min: 1, doc: "between the stakes" },
    meat: { kind: "chance", default: 0.8, doc: "how likely meat is on the spit" },
  },
  parts: [...campfire.parts, "wood", "meat"],
  build(ctx) {
    campfire.build(ctx);
    const { shape, rng } = ctx;
    const h = ctx.range("height");
    const half = ctx.range("span") / 2;
    const wood = ctx.paint("wood");
    for (const sx of [-1, 1]) {
      const x = sx * half;
      pole(ctx, [x, -0.2, 0], [x, h - 0.2, 0], 0.08, wood, true);
      if (ctx.far) continue;
      for (const sz of [-1, 1]) shape.beam(ORIGIN, [x, h - 0.32, 0], [x + sx * 0.02, h + 0.1, sz * 0.18], 0.07, 0.07, wood);
    }
    // The spit, its crank bent down at one end.
    pole(ctx, [-half - 0.4, h - 0.12, 0], [half + 0.35, h - 0.12, 0], 0.04, wood);
    if (ctx.far) return;
    shape.beam(ORIGIN, [half + 0.35, h - 0.12, 0], [half + 0.35, h - 0.5, 0.05], 0.05, 0.05, wood);
    if (ctx.chance("meat")) {
      // A joint: a lumpy tube along the spit, browned.
      const meat = ctx.paint("meat");
      const len = 0.9 + rng() * 0.4;
      const y = h - 0.12;
      shape.tube(ORIGIN, [
        { at: [-len / 2, y, 0], radius: 0.12 },
        { at: [-len / 4, y - 0.02, 0.02], radius: 0.24 },
        { at: [len / 6, y - 0.03, -0.01], radius: 0.27 },
        { at: [len / 2.4, y - 0.01, 0.01], radius: 0.18 },
        { at: [len / 2, y, 0], radius: 0.07 },
      ], meat, { sides: 8, ends: meat });
    }
  },
};

/**
 * A weapon stand: a free-standing rack - a crossed pair of legs at each end, a notched top bar and a
 * low bar between them - with spears and axes leaning in it, their heads up. Its front is +z.
 */
export const weaponRack: PropGenerator = {
  doc: "A weapon stand - crossed legs, a notched bar, spears and axes leaning in it.",
  params: {
    length: { kind: "range", default: [2.4, 3.2], min: 0.8, doc: "between its ends" },
    height: { kind: "range", default: [1.6, 1.9], min: 0.5, doc: "its top bar's height" },
    weapons: { kind: "count", default: [3, 6], min: 0, doc: "spears and axes in it" },
  },
  parts: ["wood", "handle", "iron"],
  build(ctx) {
    const { shape, rng } = ctx;
    const half = ctx.range("length") / 2;
    const h = ctx.range("height");
    const wood = ctx.paint("wood");
    for (const sx of [-1, 1]) {
      const x = sx * (half - 0.1);
      for (const sz of [-1, 1]) shape.beam(ORIGIN, [x, 0, sz * 0.55], [x, h + 0.15, -sz * 0.15], 0.11, 0.11, wood, { collide: true });
    }
    shape.beam(ORIGIN, [-half, h, 0], [half, h, 0], 0.12, 0.14, wood);
    shape.beam(ORIGIN, [-half + 0.1, 0.35, 0.35], [half - 0.1, 0.35, 0.35], 0.09, 0.1, wood);
    shape.solid([[-half, 0, -0.5], [half, 0, -0.5], [-half, 0, 0.6], [half, 0, 0.6], [-half, h + 0.2, -0.2], [half, h + 0.2, -0.2], [-half, h + 0.2, 0.2], [half, h + 0.2, 0.2]]);
    if (ctx.far) return;
    const handle = ctx.paint("handle");
    const iron = ctx.paint("iron");
    const n = ctx.count("weapons");
    for (let k = 0; k < n; k++) {
      const x = -half + 0.35 + ((k + 0.5) / n) * (half * 2 - 0.7) + (rng() - 0.5) * 0.15;
      // Butt on the ground before the low bar, leaning back against the top bar.
      const footZ = 0.55 + rng() * 0.15;
      const spear = rng() < 0.6;
      const len = spear ? h * 1.7 + rng() * 0.5 : h * 0.95;
      const dir: Vec3 = [0, h + 0.1, -0.08 - footZ];
      const l = Math.hypot(dir[1], dir[2]);
      const tip: Vec3 = [x, (dir[1] / l) * len, footZ + (dir[2] / l) * len];
      shape.beam(ORIGIN, [x, 0, footZ], tip, 0.06, 0.06, handle);
      const along: Vec3 = [0, dir[1] / l, dir[2] / l];
      if (spear) {
        // A leaf-shaped head on the shaft's end.
        const a: Vec3 = tip;
        const b: Vec3 = [x, tip[1] + along[1] * 0.45, tip[2] + along[2] * 0.45];
        shape.beam(ORIGIN, a, b, 0.12, 0.03, iron, { taper: [0.5, 0.05] });
      } else {
        // An axe's head across the haft's top, its blade toward the front.
        const c: Vec3 = [x, tip[1] - along[1] * 0.12, tip[2] - along[2] * 0.12];
        shape.beam(ORIGIN, [c[0], c[1], c[2] - 0.08], [c[0], c[1] + 0.05, c[2] + 0.32], 0.05, 0.22, iron, { taper: [0.6, 1.3] });
      }
    }
  },
};
