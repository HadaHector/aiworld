import type { PropContext, PropGenerator } from "../propGenerator";
import { ORIGIN, between, moved, turned } from "../propShapes";
import type { Vec3 } from "../../buildings/buildingGeometry";
import type { Paint } from "../../buildings/buildingTypes";

/**
 * A charcoal burners' and lime burners' works in the wood (FEATURES.md, *Charcoal burners and lime
 * kiln*): the charcoal kiln - a beehive of rough stone, burning for days with smoke seeping from its
 * vents, or empty and cold - and the lime kiln - a squat stone tower, a ramp of earth up its back to
 * tip the stone in at the top, a fire in the arched eye at its foot. A little
 * over life size (GEOMETRY.md), so they read from afar.
 */

const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/**
 * A charcoal kiln: a beehive of rough stone, near upright at its foot and rounding over to a small
 * flue at its top, its arched door at its front (+z) through the thick wall, a ring of square vent
 * holes low round it. `active`: charging and burning - a fire glowing in the door (its `door` mount and
 * light), smoke from its flue and its vents (`vent` mounts); else empty and cold, its door dark. In the
 * way whole, door and all.
 */
export const charcoalKiln: PropGenerator = {
  doc: "A charcoal kiln - a beehive of rough stone, an arched door, vents round its foot; burning and smoking, or empty and cold.",
  params: {
    radius: { kind: "range", default: [3.3, 3.8], min: 1, doc: "its radius at the foot" },
    height: { kind: "range", default: [6.2, 7.2], min: 1, doc: "its height to the flue" },
    door: { kind: "range", default: [1.7, 1.9], min: 0.6, doc: "the door's width" },
    vents: { kind: "count", default: [7, 9], min: 0, doc: "vent holes round its foot" },
    active: { kind: "chance", default: 1, doc: "how likely it is burning (smoke, a fire in the door) - else empty and cold" },
  },
  parts: ["stone", "dressed", "dark"],
  build(ctx) {
    const { shape, rng } = ctx;
    const b = shape.b;
    const R = ctx.range("radius");
    const H = ctx.range("height");
    const dw = ctx.range("door") / 2;
    const stone = ctx.paint("stone");
    const dressed = ctx.paint("dressed");
    const dark = ctx.paint("dark");
    const active = ctx.chance("active");
    const wall = 0.6;
    // Its outline: near upright low down, rounding over to the flue.
    const flueR = 0.45;
    const rad = (y: number): number => {
      const t = Math.min(1, Math.max(0, y / H));
      return Math.max(flueR, R * Math.pow(1 - Math.pow(t, 2.1), 0.55));
    };
    const top = H * Math.pow(1 - Math.pow(flueR / R, 1 / 0.55), 1 / 2.1);
    const slopeAt = (y: number): number => (rad(y - 0.05) - rad(y + 0.05)) / 0.1;
    const at = (a: number, y: number, inset = 0): Vec3 => [Math.sin(a) * (rad(y) - inset), y, Math.cos(a) * (rad(y) - inset)];
    const normal = (a: number, y: number): Vec3 => unit([Math.sin(a), slopeAt(y), Math.cos(a)]);
    const tan = (a: number): Vec3 => [Math.cos(a), 0, -Math.sin(a)];
    // The door: an arch on two jambs; the band of wall round it up to `band`, built apart.
    const spring = 1.7;
    const band = spring + dw + 0.6;
    const halfDoor = Math.asin(Math.min(0.9, (dw + 0.7) / rad(band)));
    const n = ctx.far ? 10 : 22;
    const edges: number[] = [-halfDoor];
    for (let k = 1; k <= n; k++) edges.push(halfDoor + ((Math.PI * 2 - halfDoor * 2) * (k - 1)) / n);
    const ys: number[] = [-0.1, band / 2, band];
    const rings = ctx.far ? 4 : 9;
    for (let i = 1; i <= rings; i++) ys.push(band + ((top - band) * i) / rings);
    const quad = (a0: number, a1: number, y0: number, y1: number): void => {
      b.raw([at(a0, y0), at(a0, y1), at(a1, y1), at(a1, y0)], [normal(a0, y0), normal(a0, y1), normal(a1, y1), normal(a1, y0)], [tan(a0), tan(a0), tan(a1), tan(a1)], [[a0 * R, y0], [a0 * R, y1], [a1 * R, y1], [a1 * R, y0]], stone);
    };
    for (let k = 0; k <= n; k++) {
      const a0 = edges[k];
      const a1 = k === n ? edges[0] + Math.PI * 2 : edges[k + 1];
      for (let i = 0; i + 1 < ys.length; i++) {
        // The door's patch is built below; above it the wall carries on.
        if (k === 0 && ys[i + 1] <= band) continue;
        // (The door's way is wide: split as its patch's top edge is, so they meet with no crack.)
        const split = k === 0 ? (ctx.far ? 5 : 10) : 1;
        for (let j = 0; j < split; j++) quad(a0 + ((a1 - a0) * j) / split, a0 + ((a1 - a0) * (j + 1)) / split, ys[i], ys[i + 1]);
      }
    }
    // Round the door: a strip between the door's outline (up a jamb, over the arch, down the other) and
    // the patch's (up its side, across its top, down the other), point for point, on the curved wall.
    const archSegs = ctx.far ? 5 : 10;
    const onWall = (x: number, y: number, inset = 0): Vec3 => at(Math.asin(Math.max(-0.99, Math.min(0.99, x / rad(y)))), y, inset);
    const inner: [number, number][] = [];
    const outer: [number, number][] = [];
    const jamb = ctx.far ? 1 : 3;
    for (let i = 0; i <= jamb; i++) {
      const y = -0.1 + ((spring + 0.1) * i) / jamb;
      inner.push([-dw, y]);
      outer.push([-halfDoor, -0.1 + ((band + 0.1) * i) / jamb]);
    }
    for (let i = 1; i < archSegs; i++) {
      const a = Math.PI - (i / archSegs) * Math.PI;
      inner.push([Math.cos(a) * dw, spring + Math.sin(a) * dw]);
      outer.push([-halfDoor + (2 * halfDoor * i) / archSegs, band]);
    }
    for (let i = jamb; i >= 0; i--) {
      inner.push([dw, -0.1 + ((spring + 0.1) * i) / jamb]);
      outer.push([halfDoor, -0.1 + ((band + 0.1) * i) / jamb]);
    }
    for (let i = 0; i + 1 < inner.length; i++) {
      const p = onWall(...inner[i]);
      const q = onWall(...inner[i + 1]);
      const r = at(outer[i + 1][0], outer[i + 1][1]);
      const s = at(outer[i][0], outer[i][1]);
      const out = normal(outer[i][0], outer[i][1]);
      b.faceToward([p, s, r], out, stone);
      b.faceToward([p, r, q], out, stone);
    }
    // The door's way through the wall: jambs and the arch's soffit, back to the dark inside.
    const back = (x: number, y: number): Vec3 => {
      const p = onWall(x, y);
      return [p[0], p[1], p[2] - wall];
    };
    for (let i = 0; i + 1 < inner.length; i++) {
      const [x0, y0] = inner[i];
      const [x1, y1] = inner[i + 1];
      const mx = (x0 + x1) / 2;
      const my = (y0 + y1) / 2;
      const inward: Vec3 = my <= spring + 0.01 && Math.abs(Math.abs(mx) - dw) < 0.01 ? [-Math.sign(mx), 0, 0] : [-mx, -(my - spring), 0];
      b.faceToward([onWall(x0, y0), onWall(x1, y1), back(x1, y1), back(x0, y0)], inward, stone);
    }
    // The inside, seen through the door: dark - but for the fire, when it burns.
    const z = Math.min(...inner.map(([x, y]) => back(x, y)[2])) - 0.05;
    b.faceToward([[-dw, -0.1, z], [dw, -0.1, z], ...Array.from({ length: archSegs + 1 }, (_, i) => {
      const a = (i / archSegs) * Math.PI;
      return [Math.cos(a) * dw, spring + Math.sin(a) * dw, z] as Vec3;
    })], [0, 0, 1], dark);
    if (active) {
      ctx.mount("door", [0, 0.1, z + 0.4], 0.5, 0.7);
      ctx.light([0, 0.5, z + 0.6]);
    }
    // The flue: a dressed ring at the top, dark within, smoking.
    shape.cylinder(between(ORIGIN, [0, top - 0.3, 0], [0, top + 0.12, 0], [0, 0, 1]), 0.42, flueR + 0.12, dressed, { ends: null, sides: ctx.far ? 8 : 12 });
    b.faceToward(Array.from({ length: 10 }, (_, k) => [Math.sin((k / 10) * Math.PI * 2) * flueR, top + 0.05, Math.cos((k / 10) * Math.PI * 2) * flueR] as Vec3), [0, 1, 0], dark);
    if (active) ctx.mount("vent", [0, top + 0.2, 0], 0.4, 1.4);
    // In the way: its body whole.
    const hull: Vec3[] = [];
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      for (const y of [0, H * 0.35, H * 0.65, top]) hull.push(at(a, y));
    }
    shape.solid(hull);
    if (ctx.far) return;
    // Its door's arch in dressed stone, proud of the wall.
    const ringW = 0.4;
    for (let i = 0; i < 7; i++) {
      const a0 = (i / 7) * Math.PI + 0.02;
      const a1 = ((i + 1) / 7) * Math.PI - 0.02;
      const pts: Vec3[] = [[a0, dw - 0.03], [a0, dw + ringW], [a1, dw + ringW], [a1, dw - 0.03]].map(([a, r]) => onWall(Math.cos(a) * r, spring + Math.sin(a) * r, -0.06));
      b.faceToward(pts, normal(0, spring + dw), dressed);
      const c: Vec3 = [(pts[0][0] + pts[2][0]) / 2, (pts[0][1] + pts[2][1]) / 2, (pts[0][2] + pts[2][2]) / 2];
      for (let j = 0; j < 4; j++) {
        const p = pts[j];
        const q = pts[(j + 1) % 4];
        const sink = (v: Vec3): Vec3 => [v[0], v[1], v[2] - 0.1];
        b.faceToward([p, q, sink(q), sink(p)], [(p[0] + q[0]) / 2 - c[0], (p[1] + q[1]) / 2 - c[1], (p[2] + q[2]) / 2 - c[2]], dressed);
      }
    }
    // The vents: square holes round its foot (and a few higher), dark, some smoking.
    const vents = ctx.count("vents");
    const off = rng() * 0.5;
    let smoking = 0;
    for (let i = 0; i < vents; i++) {
      const a = halfDoor + 0.25 + ((Math.PI * 2 - halfDoor * 2 - 0.5) * (i + off)) / vents;
      for (const y of i % 3 === 1 ? [0.55, 2.4] : [0.55]) {
        const s = 0.16;
        const ap = s / rad(y);
        const corners: Vec3[] = [at(a - ap, y - s, -0.02), at(a + ap, y - s, -0.02), at(a + ap, y + s, -0.02), at(a - ap, y + s, -0.02)].map((p) => {
          const nn = normal(a, y);
          return [p[0] + nn[0] * 0.03, p[1] + nn[1] * 0.03, p[2] + nn[2] * 0.03] as Vec3;
        });
        b.faceToward(corners, normal(a, y), dark);
        if (active && y > 1 && smoking < 2) {
          smoking++;
          const p = at(a, y);
          const nn = normal(a, y);
          ctx.mount("vent", [p[0] + nn[0] * 0.15, p[1], p[2] + nn[2] * 0.15], 0.15, 0.6);
        }
      }
    }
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
