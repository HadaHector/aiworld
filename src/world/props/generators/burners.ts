import type { PropContext, PropGenerator } from "../propGenerator";
import { ORIGIN, between, moved, turned } from "../propShapes";
import type { Vec3 } from "../../buildings/buildingGeometry";
import type { Paint } from "../../buildings/buildingTypes";

/**
 * A charcoal burners' and lime burners' works in the wood (FEATURES.md, *Charcoal burners and lime
 * kiln*): the clamp - wood stacked round a stake and turfed over, burning slow for days, smoke seeping
 * from its vents - a clamp still being stacked, and the lime kiln - a squat stone tower, a ramp of
 * earth up its back to tip the stone in at the top, a fire in the arched eye at its foot. A little
 * over life size (GEOMETRY.md), so they read from afar.
 */

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** A round pole from `a` to `b`. */
function pole(ctx: PropContext, a: Vec3, b: Vec3, radius: number, paint: Paint, collide = false): void {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  ctx.shape.cylinder(between(ORIGIN, a, b, Math.abs(b[1] - a[1]) > length * 0.9 ? [0, 0, 1] : [0, 1, 0]), length, radius, paint, { ends: paint, collide });
}

/** A ladder leaning from `foot` to `head`: two rails, rungs between them. */
function ladder(ctx: PropContext, foot: Vec3, head: Vec3, width: number, paint: Paint): void {
  const along = unit(sub(head, foot));
  const side = unit(cross([0, 1, 0], along));
  const w = width / 2;
  for (const s of [-w, w]) pole(ctx, [foot[0] + side[0] * s, foot[1], foot[2] + side[2] * s], [head[0] + side[0] * s, head[1], head[2] + side[2] * s], 0.06, paint);
  const length = Math.hypot(head[0] - foot[0], head[1] - foot[1], head[2] - foot[2]);
  for (let t = 0.4; t < length - 0.2; t += 0.5) {
    const c: Vec3 = [foot[0] + along[0] * t, foot[1] + along[1] * t, foot[2] + along[2] * t];
    pole(ctx, [c[0] - side[0] * w, c[1], c[2] - side[2] * w], [c[0] + side[0] * w, c[1], c[2] + side[2] * w], 0.04, paint);
  }
}

/**
 * A charcoal clamp: a low dome of turf over the stacked wood, its outline wandering a little, a few
 * charred vents round its shoulder and a flue at its top where the smoke seeps out (its `vent`
 * mounts, for the prop's smoke) - or, now and then, gone cold. A ladder leans on it for the burner to
 * climb up and stop or open a vent. In the way as a hull of its dome.
 */
export const charcoalClamp: PropGenerator = {
  doc: "A charcoal clamp - a dome of turf over stacked wood, smoking from vents round it and its top.",
  params: {
    radius: { kind: "range", default: [3.4, 4.2], min: 0.5, doc: "its radius at the foot" },
    height: { kind: "range", default: [2.6, 3.2], min: 0.3, doc: "its height" },
    vents: { kind: "count", default: [3, 5], min: 0, doc: "charred vents round its shoulder" },
    burning: { kind: "chance", default: 0.85, doc: "how likely it is burning (smoking) - else gone cold" },
    ladder: { kind: "chance", default: 0.6, doc: "how likely a ladder leans on it" },
  },
  parts: ["turf", "char", "wood"],
  build(ctx) {
    const { shape, rng } = ctx;
    const R = ctx.range("radius");
    const h = ctx.range("height");
    const turf = ctx.paint("turf");
    const char = ctx.paint("char");
    const around = ctx.far ? 9 : 18;
    const rings = ctx.far ? 3 : 8;
    // Its outline's lumps: a few slow waves round it, which every ring follows.
    const waves = [2, 3, 5].map((n) => ({ n, phase: rng() * Math.PI * 2, size: (0.06 * rng()) / (n / 2) }));
    const wobble = (a: number): number => 1 + waves.reduce((s, w) => s + Math.sin(a * w.n + w.phase) * w.size, 0);
    /** On the dome: round it at angle a, t from its foot (0) to its top (1). */
    const on = (a: number, t: number): Vec3 => {
      const out = 1 - t;
      const y = t === 0 ? -0.1 : h * (1 - out * out);
      return [Math.sin(a) * R * wobble(a) * out, y, Math.cos(a) * R * wobble(a) * out];
    };
    const normalOn = (a: number, t: number): Vec3 => {
      // Its slope there: dy/dr of h(1 - (r/R)^2) is -2h r / R^2.
      const out = 1 - t;
      const slope = (2 * h * out) / R;
      return unit([Math.sin(a) * slope, 1, Math.cos(a) * slope]);
    };
    const ts = Array.from({ length: rings + 1 }, (_, i) => i / rings);
    // Its turf: quads ring to ring (the top's a fan), u round it and v up it - the sods' courses level.
    for (let i = 0; i < rings; i++) {
      const t0 = ts[i];
      const t1 = ts[i + 1];
      const v0 = t0 * (R + h);
      const v1 = t1 * (R + h);
      for (let k = 0; k < around; k++) {
        const a0 = (k / around) * Math.PI * 2;
        const a1 = ((k + 1) / around) * Math.PI * 2;
        // (One girth for every ring - the foot's, a whole number of the turf's 6 m repeats, so it meets
        // itself round the back - the sods narrowing towards the top as they would, not sheared.)
        const girth0 = Math.max(6, Math.round((R * Math.PI * 2) / 6) * 6);
        const girth1 = girth0;
        const tan = (a: number): Vec3 => [Math.cos(a), 0, -Math.sin(a)];
        const corners: Vec3[] = [on(a0, t0), on(a0, t1), on(a1, t1), on(a1, t0)];
        const uvs: [number, number][] = [[(k / around) * girth0, v0], [(k / around) * girth1, v1], [((k + 1) / around) * girth1, v1], [((k + 1) / around) * girth0, v0]];
        if (i === rings - 1) {
          // The last ring meets at the top: a triangle.
          ctx.shape.b.raw([corners[0], corners[1], corners[3], corners[3]], [normalOn(a0, t0), normalOn(a0, t1), normalOn(a1, t0), normalOn(a1, t0)], [tan(a0), tan(a0), tan(a1), tan(a1)], [uvs[0], uvs[1], uvs[3], uvs[3]], turf);
        } else {
          ctx.shape.b.raw(corners, [normalOn(a0, t0), normalOn(a0, t1), normalOn(a1, t1), normalOn(a1, t0)], [tan(a0), tan(a0), tan(a1), tan(a1)], uvs, turf);
        }
      }
    }
    // In the way: its dome as a hull.
    const hull: Vec3[] = [];
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      hull.push(on(a, 0), on(a, 0.45));
    }
    hull.push([0, h, 0]);
    shape.solid(hull);
    const burning = ctx.chance("burning");
    // The flue at its top: a charred ring, smoking.
    const flue: Vec3 = [0, h, 0];
    shape.cylinder(between(ORIGIN, [0, h - 0.25, 0], [0, h + 0.06, 0], [0, 0, 1]), 0.31, 0.32, char, { ends: char });
    if (burning) ctx.mount("vent", [flue[0], flue[1] + 0.1, flue[2]], 0.3, 1.2);
    if (ctx.far) return;
    // Vents round its shoulder: charred holes poked through the turf, the smoke seeping out of them.
    const vents = ctx.count("vents");
    const start = rng() * Math.PI * 2;
    for (let i = 0; i < vents; i++) {
      const a = start + (i / vents) * Math.PI * 2 + (rng() - 0.5) * 0.5;
      const t = 0.22 + rng() * 0.2;
      const p = on(a, t);
      const n = normalOn(a, t);
      // Half sunk in the turf, along its normal there.
      const from: Vec3 = [p[0] - n[0] * 0.12, p[1] - n[1] * 0.12, p[2] - n[2] * 0.12];
      const to: Vec3 = [p[0] + n[0] * 0.05, p[1] + n[1] * 0.05, p[2] + n[2] * 0.05];
      shape.cylinder(between(ORIGIN, from, to), 0.17, 0.16 + rng() * 0.06, char, { ends: char, sides: 7 });
      if (burning && i < 2) ctx.mount("vent", to, 0.15, 0.6);
    }
    // A ladder leaning on it, its head on the shoulder.
    if (ctx.chance("ladder")) {
      const a = start + Math.PI / vents + rng() * 0.3;
      const t = 0.42;
      const head = on(a, t);
      const n = normalOn(a, t);
      const out = R * wobble(a) + 1.6;
      ladder(ctx, [Math.sin(a) * out, -0.1, Math.cos(a) * out], [head[0] + n[0] * 0.15, head[1] + n[1] * 0.15, head[2] + n[2] * 0.15], 0.7, ctx.paint("wood"));
    }
  },
};

/**
 * A clamp being stacked: billets stood on end round a tall stake, leaning in a little, in two tiers -
 * the lower wide, the upper set in on it - their cut tops showing between; the turf not on it yet.
 */
export const clampStack: PropGenerator = {
  doc: "A charcoal clamp being stacked - billets on end round a stake, in two tiers, not yet turfed.",
  params: {
    radius: { kind: "range", default: [2.8, 3.4], min: 0.5, doc: "its radius at the foot" },
    billet: { kind: "range", default: [1.5, 1.8], min: 0.3, doc: "a billet's length (a tier's height)" },
  },
  parts: ["bark", "ends", "stake"],
  build(ctx) {
    const { shape, rng } = ctx;
    const R = ctx.range("radius");
    const L = ctx.range("billet");
    const bark = ctx.paint("bark");
    const ends = ctx.paint("ends");
    const tiers: { r: number; y: number; l: number }[] = [
      { r: R, y: 0, l: L },
      { r: R * 0.62, y: L - 0.12, l: L * 0.85 },
    ];
    for (const tier of tiers) {
      const top = tier.y + tier.l;
      if (ctx.far) {
        shape.cylinder(between(ORIGIN, [0, tier.y - 0.05, 0], [0, top, 0], [0, 0, 1]), top - tier.y + 0.05, [tier.r, tier.r - 0.2], bark, { ends, sides: 10 });
        continue;
      }
      // The outer ring of billets, leaning in; the rest of the tier behind them only shows its tops.
      const br = 0.13;
      const n = Math.floor((Math.PI * 2 * (tier.r - br)) / (br * 2.05));
      const off = rng() * Math.PI * 2;
      for (let k = 0; k < n; k++) {
        const a = off + (k / n) * Math.PI * 2;
        const r = tier.r - br;
        const lean = 0.18 + rng() * 0.06;
        const l = tier.l * (0.95 + rng() * 0.08);
        shape.cylinder(between(ORIGIN, [Math.sin(a) * r, tier.y - 0.05, Math.cos(a) * r], [Math.sin(a) * (r - lean), tier.y + l, Math.cos(a) * (r - lean)], [0, 1, 0]), l, br * (0.85 + rng() * 0.3), bark, { ends, sides: 6, caps: "end" });
      }
      // The tops of the billets inside the ring: a disc of end grain, a little under the ring's tops.
      // (Bark-painted: a mass of wood seen end-on, not one great log's rings.)
      shape.cylinder(between(ORIGIN, [0, tier.y, 0], [0, top - 0.06, 0], [0, 0, 1]), top - 0.06 - tier.y, tier.r - br * 2 - 0.15, bark, { ends: bark, caps: "end", sides: 14 });
    }
    // The stake up its middle, standing proud of the top.
    pole(ctx, [0, 0, 0], [0, tiers[1].y + tiers[1].l + 1.2, 0], 0.12, ctx.paint("stake"));
    // In the way: a hull of it.
    const hull: Vec3[] = [];
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      hull.push([Math.sin(a) * R, 0, Math.cos(a) * R], [Math.sin(a) * (R - 0.2), L, Math.cos(a) * (R - 0.2)], [Math.sin(a) * tiers[1].r * 0.9, tiers[1].y + tiers[1].l, Math.cos(a) * tiers[1].r * 0.9]);
    }
    shape.solid(hull);
  },
};

/**
 * A lime kiln: a squat, battered stone tower, square, its corners dressed in quoins; in its front
 * (+z) the draw-eye - an arched recess with the fire in it (its `eye` mount and light), where the burnt
 * lime is drawn out - and in its top the pot, charged to the brim with stone, smoking (its `top`
 * mount). Up its back a ramp of earth between stone side walls, to tip the stone in from above: walked
 * up, the kiln's top walked on.
 */
export const limeKiln: PropGenerator = {
  doc: "A lime kiln - a squat battered stone tower, a fire in the arched eye at its foot, a ramp up its back to the charged pot in its top.",
  params: {
    width: { kind: "range", default: [6.4, 7.4], min: 2, doc: "across its foot (it is square)" },
    height: { kind: "range", default: [4.8, 5.4], min: 1.5, doc: "its height" },
    batter: { kind: "range", default: [0.1, 0.13], min: 0, doc: "how far its walls lean in per metre up" },
    eye: { kind: "range", default: [1.9, 2.3], min: 0.6, doc: "the draw-eye's width" },
    ramp: { kind: "range", default: [3.2, 3.8], min: 1, doc: "the ramp's width" },
    rampSlope: { kind: "range", default: [0.5, 0.55], min: 0.1, doc: "the ramp's rise over run (29 degrees at most: walked up, and short enough to fit at a yard's edge)" },
  },
  parts: ["stone", "dressed", "earth", "charge", "dark"],
  build(ctx) {
    const { shape, rng } = ctx;
    const b = shape.b;
    const B = ctx.range("width") / 2;
    const H = ctx.range("height");
    const T = B - ctx.range("batter") * H;
    const w = ctx.range("eye") / 2;
    const stone = ctx.paint("stone");
    const dressed = ctx.paint("dressed");
    const earth = ctx.paint("earth");
    const charge = ctx.paint("charge");
    const dark = ctx.paint("dark");
    /** Half its width at height y. */
    const hx = (y: number): number => B - ((B - T) * y) / H;
    /** On its front face (plane), x across, y up. */
    const front = (x: number, y: number): Vec3 => [x, y, hx(y)];
    const frontNormal = unit([0, B - T, H]);
    const foot = -0.1;

    // Its sides and back: battered quads.
    const corner = (sx: number, sz: number, y: number): Vec3 => [sx * hx(y), y, sz * hx(y)];
    for (const [ax, az, bx, bz, out] of [
      [-1, -1, -1, 1, [-H, B - T, 0]],
      [1, 1, 1, -1, [H, B - T, 0]],
      [1, -1, -1, -1, [0, B - T, -H]],
    ] as [number, number, number, number, Vec3][]) {
      b.faceToward([corner(ax, az, foot), corner(bx, bz, foot), corner(bx, bz, H), corner(ax, az, H)], out, stone);
    }

    // Its front, round the draw-eye: a strip between the eye's outline (up a jamb, over the arch, down
    // the other) and the face's (up its side, across its top, down the other) - piece for piece.
    const spring = Math.min(H * 0.32, 1.9);
    const archSegs = ctx.far ? 6 : 12;
    const jambSegs = ctx.far ? 1 : 3;
    const inner: Vec3[] = [];
    const outer: Vec3[] = [];
    for (let i = 0; i <= jambSegs; i++) {
      const t = i / jambSegs;
      inner.push(front(-w, foot + (spring - foot) * t));
      outer.push(front(-hx(foot + (H - foot) * t), foot + (H - foot) * t));
    }
    for (let i = 1; i < archSegs; i++) {
      const a = Math.PI - (i / archSegs) * Math.PI;
      inner.push(front(Math.cos(a) * w, spring + Math.sin(a) * w));
      outer.push(front(-T + (2 * T * i) / archSegs, H));
    }
    for (let i = 0; i <= jambSegs; i++) {
      const t = 1 - i / jambSegs;
      inner.push(front(w, foot + (spring - foot) * t));
      outer.push(front(hx(foot + (H - foot) * t), foot + (H - foot) * t));
    }
    for (let i = 0; i + 1 < inner.length; i++) {
      b.faceToward([inner[i], outer[i], outer[i + 1], inner[i + 1]], frontNormal, stone);
    }

    // The eye's recess: its jambs and arch running straight back, the fire's dark back wall, ash on its floor.
    const depth = Math.min(1.5, B * 0.4);
    const back = hx(0) - depth;
    for (const s of [-1, 1]) {
      b.faceToward([front(s * w, foot), [s * w, foot, back], [s * w, spring, back], front(s * w, spring)], [-s, 0, 0], stone);
    }
    const arch = (a: number): [number, number] => [Math.cos(a) * w, spring + Math.sin(a) * w];
    for (let i = 0; i < archSegs; i++) {
      const [x0, y0] = arch((i / archSegs) * Math.PI);
      const [x1, y1] = arch(((i + 1) / archSegs) * Math.PI);
      const am = ((i + 0.5) / archSegs) * Math.PI;
      b.faceToward([front(x0, y0), [x0, y0, back], [x1, y1, back], front(x1, y1)], [-Math.cos(am), -Math.sin(am), 0], stone);
    }
    const backWall: Vec3[] = [[-w, foot, back], [w, foot, back]];
    for (let i = 0; i <= archSegs; i++) {
      const [x, y] = arch((i / archSegs) * Math.PI);
      backWall.push([x, y, back]);
    }
    b.faceToward(backWall, [0, 0, 1], dark);
    b.faceToward([[-w, 0.03, back], [w, 0.03, back], [w, 0.03, hx(0.03)], [-w, 0.03, hx(0.03)]], [0, 1, 0], dark);
    // The fire in the eye, and its glow.
    ctx.mount("eye", [0, 0.1, back + 0.5], 0.5, 0.9);
    ctx.light([0, 0.6, back + 0.6]);

    // Its top: a square ring round the pot, charged to near the brim with stone, smoking.
    const pr = T * 0.58;
    const sides = ctx.far ? 12 : 24;
    const ring = (k: number): { sq: Vec3; ci: Vec3 } => {
      const a = (k / sides) * Math.PI * 2;
      const dx = Math.sin(a);
      const dz = Math.cos(a);
      const m = T / Math.max(Math.abs(dx), Math.abs(dz));
      return { sq: [dx * m, H, dz * m], ci: [dx * pr, H, dz * pr] };
    };
    for (let k = 0; k < sides; k++) {
      const p = ring(k);
      const q = ring(k + 1);
      b.faceToward([p.ci, p.sq, q.sq, q.ci], [0, 1, 0], stone);
    }
    // (The square's corners: the ring's points meet them only where a step lands on one.)
    for (const [sx, sz] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
      const a = Math.atan2(sx, sz);
      const k0 = Math.floor((((a / (Math.PI * 2)) * sides) % sides + sides) % sides);
      const p = ring(k0).sq;
      const q = ring(k0 + 1).sq;
      if (Math.hypot(p[0] - sx * T, p[2] - sz * T) < 1e-3 || Math.hypot(q[0] - sx * T, q[2] - sz * T) < 1e-3) continue;
      b.faceToward([p, [sx * T, H, sz * T], q], [0, 1, 0], stone);
    }
    const chargeY = H - 0.35;
    // (Its inside face: drawn from within, so wound the other way - a lathe turned inside out.)
    for (let k = 0; k < sides; k++) {
      const a0 = (k / sides) * Math.PI * 2;
      const a1 = ((k + 1) / sides) * Math.PI * 2;
      const p0: Vec3 = [Math.sin(a0) * pr, chargeY, Math.cos(a0) * pr];
      const p1: Vec3 = [Math.sin(a1) * pr, chargeY, Math.cos(a1) * pr];
      b.faceToward([p0, p1, [p1[0], H, p1[2]], [p0[0], H, p0[2]]], [-Math.sin((a0 + a1) / 2), 0, -Math.cos((a0 + a1) / 2)], stone);
    }
    b.faceToward(Array.from({ length: sides }, (_, k) => [Math.sin((k / sides) * Math.PI * 2) * pr, chargeY, Math.cos((k / sides) * Math.PI * 2) * pr] as Vec3), [0, 1, 0], charge);
    ctx.mount("top", [0, chargeY + 0.2, 0], pr * 0.6, 2);
    if (!ctx.far) {
      // Lumps of stone heaped on the charge.
      for (let i = 0; i < 14; i++) {
        const a = rng() * Math.PI * 2;
        const d = Math.sqrt(rng()) * (pr - 0.35);
        const s = 0.16 + rng() * 0.12;
        const f = turned(turned(moved(ORIGIN, [Math.sin(a) * d, chargeY + s * 0.4, Math.cos(a) * d]), "y", rng() * Math.PI * 2), "x", (rng() - 0.5) * 0.8);
        shape.box(f, [s, s * 0.7, s * 0.9], charge, { bevel: s * 0.3 });
      }
      // Quoins up its corners: dressed blocks, long and short by turns, proud of the walls.
      for (const [sx, sz] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
        let y = foot;
        let long = rng() < 0.5;
        while (y < H - 0.3) {
          const bh = Math.min(0.55 + rng() * 0.1, H - y);
          const yc = y + bh / 2;
          const c = hx(yc) + 0.04;
          const la = long ? 0.55 : 0.35;
          const lb = long ? 0.35 : 0.55;
          shape.box(moved(ORIGIN, [sx * (c - la / 2 + 0.04), yc, sz * (c - lb / 2 + 0.04)]), [la / 2, bh / 2 - 0.015, lb / 2], dressed, { bevel: 0.03 });
          y += bh;
          long = !long;
        }
      }
      // The eye's voussoirs: dressed blocks round its arch and down its jambs, proud of the face.
      const ringW = 0.42;
      const proud = 0.05;
      const n = 9;
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI + 0.02;
        const a1 = ((i + 1) / n) * Math.PI - 0.02;
        const pts: Vec3[] = [];
        for (const [a, r] of [[a0, w - 0.03], [a0, w + ringW], [a1, w + ringW], [a1, w - 0.03]] as [number, number][]) {
          const p = front(Math.cos(a) * r, spring + Math.sin(a) * r);
          pts.push([p[0] + frontNormal[0] * proud, p[1] + frontNormal[1] * proud, p[2] + frontNormal[2] * proud]);
        }
        voussoir(ctx, pts, frontNormal, proud, dressed);
      }
      for (const s of [-1, 1]) {
        let y = foot;
        while (y < spring - 0.1) {
          const bh = Math.min(0.6, spring - y);
          const pts: Vec3[] = [];
          for (const [x, yy] of [[w - 0.03, y + 0.02], [w + ringW, y + 0.02], [w + ringW, y + bh - 0.02], [w - 0.03, y + bh - 0.02]] as [number, number][]) {
            const p = front(s * x, yy);
            pts.push([p[0] + frontNormal[0] * proud, p[1] + frontNormal[1] * proud, p[2] + frontNormal[2] * proud]);
          }
          voussoir(ctx, s > 0 ? pts : [pts[1], pts[0], pts[3], pts[2]], frontNormal, proud, dressed);
          y += bh;
        }
      }
    }
    // In the way: the tower whole (its top walked on).
    shape.solid([corner(-1, -1, 0), corner(1, -1, 0), corner(1, 1, 0), corner(-1, 1, 0), corner(-1, -1, H), corner(1, -1, H), corner(1, 1, H), corner(-1, 1, H)]);

    // The ramp up its back: earth between two stone walls, from the ground up to the top's back edge.
    const rw = ctx.range("ramp") / 2;
    const L = H / ctx.range("rampSlope");
    const z0 = -T;
    const z1 = -T - L;
    const top = (x: number, z: number): Vec3 => [x, H * ((z - z1) / (z0 - z1)), z];
    const wallT = 0.45;
    // Its surface, a hair under the walls' tops.
    b.surface([top(-rw, z1), top(rw, z1), [rw, H - 0.02, z0], [-rw, H - 0.02, z0]].map((p) => [p[0], Math.max(p[1] - 0.02, -0.05), p[2]] as Vec3), Array(4).fill(unit([0, L, H])), unit([0, L, H]), earth, [0, H, -L]);
    // Its walls: each a wedge of stone, its top a coping stone's width, standing a little over the earth.
    for (const s of [-1, 1]) {
      const xi = s * rw;
      const xo = s * (rw + wallT);
      const lip = 0.25;
      const p = (x: number, y: number, z: number): Vec3 => [x, y, z];
      // Out and in faces (the in face only its lip shows over the earth).
      b.faceToward([p(xo, foot, z1 + 0.6), p(xo, foot, hx(0) > T ? -hx(0) + 0.05 : z0), p(xo, H + lip, z0), p(xo, lip, z1 + 0.6)], [s, 0, 0], stone);
      b.faceToward([p(xi, -0.05, z1 + 0.6), p(xi, H, z0), p(xi, H + lip, z0), p(xi, lip, z1 + 0.6)], [-s, 0, 0], stone);
      // The coping along its top, and its low end.
      b.faceToward([p(xi, lip, z1 + 0.6), p(xo, lip, z1 + 0.6), p(xo, H + lip, z0), p(xi, H + lip, z0)], [0, L, H], dressed);
      b.faceToward([p(xi, foot, z1 + 0.6), p(xo, foot, z1 + 0.6), p(xo, lip, z1 + 0.6), p(xi, lip, z1 + 0.6)], [0, 0, -1], stone);
      // Its top end, where it stands over the kiln's top.
      b.faceToward([p(xi, H - 0.05, z0), p(xo, H - 0.05, z0), p(xo, H + lip, z0), p(xi, H + lip, z0)], [0, 0, 1], stone);
      shape.solid([p(xi, 0, z1 + 0.6), p(xo, 0, z1 + 0.6), p(xi, 0, z0), p(xo, 0, z0), p(xi, lip, z1 + 0.6), p(xo, lip, z1 + 0.6), p(xi, H + lip, z0), p(xo, H + lip, z0)]);
    }
    // In the way: the earth whole.
    shape.solid([[-rw, 0, z1], [rw, 0, z1], [-rw, 0, z0], [rw, 0, z0], [-rw, H, z0], [rw, H, z0]]);
  },
};

/** A dressed block laid on a face: its front (the four points, already proud), and its sides back to
 *  the face. */
function voussoir(ctx: PropContext, pts: Vec3[], normal: Vec3, proud: number, paint: Paint): void {
  const b = ctx.shape.b;
  b.faceToward(pts, normal, paint);
  const backOf = (p: Vec3): Vec3 => [p[0] - normal[0] * (proud + 0.02), p[1] - normal[1] * (proud + 0.02), p[2] - normal[2] * (proud + 0.02)];
  const c: Vec3 = [(pts[0][0] + pts[2][0]) / 2, (pts[0][1] + pts[2][1]) / 2, (pts[0][2] + pts[2][2]) / 2];
  for (let i = 0; i < 4; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % 4];
    const mid: Vec3 = [(p[0] + q[0]) / 2 - c[0], (p[1] + q[1]) / 2 - c[1], (p[2] + q[2]) / 2 - c[2]];
    b.faceToward([p, q, backOf(q), backOf(p)], mid, paint);
  }
}
