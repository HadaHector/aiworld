import type { BuildingModel, Paint, TentSpec } from "./buildingTypes";
import { ModelBuilder, pick, plain, roll, rollInt, type Vec3 } from "./buildingGeometry";
import { ColliderBuilder } from "./buildingColliders";
import { ORIGIN, Shaper } from "../props/propShapes";
import { generateProp, measureProp } from "../props/propGenerator";
import { mulberry32 } from "../rng";

/**
 * Tents (TentSpec): canvas on poles, staked down by guy ropes - a `ridge` tent (a low A over a ridge
 * pole, shut), a `wall` tent (short walls under a ridge roof, walked into at its front end) and a
 * `bell` tent (a round wall under a cone on one centre pole). Built in the tent's own space as every
 * building is: the ground at y 0, the footprint round the origin, the door toward +z.
 *
 * The canvas is a sheet of triangles sagging between what holds it up - the poles, the ridge, the
 * seams where the guy ropes pull - and is drawn both sides where it can be seen from within (an open
 * tent), its inside a little in from its outside so the two never fight. An open tent's floor is the
 * bare ground; its walls are in the way up to their tops, its doorway free, and its furniture
 * (TentSpec.furnish) is laid in as a house's is - apart, drawn by the props' shader.
 */

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** How far the canvas's inside is set in from its outside. */
const INSET = 0.04;
/** How far the roof reaches past the walls at the eaves. */
const OVERHANG = 0.3;

interface Canvas {
  b: ModelBuilder;
  outer: Paint;
  /** The inside's paint, or null where it is never seen (a shut tent, the far model). */
  inner: Paint | null;
}

/** A flat polygon, wound to face `towards`, and - where the canvas has an inside - the same set in
 *  from it the other way. */
function sheet(c: Canvas, corners: Vec3[], towards: Vec3, inside = true): void {
  const n = unit(cross(sub(corners[1], corners[0]), sub(corners[2], corners[0])));
  const pts = dot(n, towards) < 0 ? [...corners].reverse() : corners;
  const out = dot(n, towards) < 0 ? ([-n[0], -n[1], -n[2]] as Vec3) : n;
  c.b.face(pts, out, c.outer, [0, 1, 0]);
  if (c.inner && inside) {
    const set = pts.map((p) => [p[0] - out[0] * INSET, p[1] - out[1] * INSET, p[2] - out[2] * INSET] as Vec3).reverse();
    c.b.face(set, [-out[0], -out[1], -out[2]], c.inner, [0, 1, 0]);
  }
}

/** A thin rope from a to b, and a peg at its foot. */
function guy(shape: Shaper, a: Vec3, peg: Vec3, rope: Paint, wood: Paint): void {
  shape.beam(ORIGIN, a, peg, 0.05, 0.05, rope);
  const back = unit(sub(a, peg));
  shape.beam(ORIGIN, [peg[0], peg[1] - 0.15, peg[2]], [peg[0] + back[0] * 0.3, peg[1] + 0.25, peg[2] + back[2] * 0.3], 0.08, 0.08, wood);
}

/** A round pole from a to b. */
function pole(shape: Shaper, a: Vec3, b: Vec3, r: number, paint: Paint): void {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  shape.cylinder(between3(a, b), length, r, paint, { ends: paint, caps: "end" });
}

function between3(a: Vec3, b: Vec3) {
  const z = unit(sub(b, a));
  const up: Vec3 = Math.abs(z[1]) > 0.95 ? [0, 0, 1] : [0, 1, 0];
  const x = unit(cross(up, z));
  const y = cross(z, x);
  return { origin: a, x, y, z };
}

/** A piece of furniture: where it stands, which way it faces, and the circle it fills. */
interface Piece {
  x: number;
  z: number;
  fx: number;
  fz: number;
  r: number;
}

export function buildTent(spec: TentSpec, rng: () => number, far = false, measure = false): BuildingModel {
  const b = new ModelBuilder(measure);
  const colliders = far || measure ? null : new ColliderBuilder();
  const shape = new Shaper(b, null, far);
  const paint = (p: TentSpec["parts"]["canvas"]): Paint => ({ material: p.material, tint: pick(p.tints, rng) });
  const outer = paint(spec.parts.canvas);
  const innerPaint = paint(spec.parts.inside);
  const wood = paint(spec.parts.poles);
  const rope = paint(spec.parts.rope);
  const c: Canvas = { b, outer, inner: spec.open && !far ? innerPaint : null };
  const H = roll(spec.height, rng);
  const wh = roll(spec.wall, rng);
  const dw = roll(spec.door, rng);
  const sag = roll(spec.sag, rng);
  let door: { x: number; z: number };
  const pieces: Piece[] = [];
  /** Slots for furniture, by spot: where and facing, and how far from the wall its back may lie. */
  let place: (at: TentSpec["furnish"][number]["at"], bounds: [number, number, number, number]) => Piece | null;

  if (spec.style === "hut") {
    // A cone of poles leaned together from the ground, covered all over (turf on it, bark within), its
    // tips crossing out of its top, lashed. Its doorway is a gap between two of them - `door` wide at
    // the foot, narrowing up the slope to a lintel `wall` high - the covering carrying on above it.
    const R = roll(spec.width, rng) / 2;
    const lintel = Math.min(wh, H * 0.62);
    const n = far ? 9 : 15;
    const halfDoor = Math.asin(Math.min(0.9, dw / 2 / R));
    // The seams: either side of the door, the rest evenly round the back.
    const edges: number[] = [-halfDoor];
    for (let k = 1; k <= n; k++) edges.push(halfDoor + ((Math.PI * 2 - halfDoor * 2) * (k - 1)) / n);
    const pt = (a: number, r: number, y: number): Vec3 => [Math.sin(a) * r, y, Math.cos(a) * r];
    /** On the cone at angle a, height y (it meets the ground a little under 0, so it never floats). */
    const on = (a: number, y: number): Vec3 => pt(a, R * (1 - (y + 0.1) / (H + 0.1)), y);
    const apex: Vec3 = [0, H, 0];
    for (let k = 0; k <= n; k++) {
      const a0 = edges[k];
      const a1 = k === n ? edges[0] + Math.PI * 2 : edges[k + 1];
      const am = (a0 + a1) / 2;
      const nrm = unit([Math.sin(am) * (H + 0.1), R, Math.cos(am) * (H + 0.1)]);
      const dip = (p: Vec3, amount: number): Vec3 => [p[0] - nrm[0] * amount, p[1] - nrm[1] * amount, p[2] - nrm[2] * amount];
      const out = (p: Vec3): Vec3 => [p[0] + nrm[0], p[1] + nrm[1], p[2] + nrm[2]];
      if (k === 0) {
        // The doorway: open to the lintel, covered above it.
        const l0 = on(a0, lintel), l1 = on(a1, lintel);
        sheet(c, [l0, l1, apex], out(on(am, (lintel + H) / 2)));
        continue;
      }
      const e0 = on(a0, -0.1), e1 = on(a1, -0.1);
      const m0 = on(a0, H * 0.45), m1 = on(a1, H * 0.45);
      if (far) {
        sheet(c, [e0, e1, m1, m0], out(on(am, H * 0.2)));
        sheet(c, [m0, m1, apex], out(on(am, H * 0.7)));
      } else {
        // Sagging a little between the poles, the turf's weight on it.
        const lowMid = dip(on(am, H * 0.22), sag);
        const highMid = dip(on(am, H * 0.7), sag * 0.6);
        for (const [p, q] of [[e0, e1], [e1, m1], [m1, m0], [m0, e0]] as [Vec3, Vec3][]) sheet(c, [p, q, lowMid], out(lowMid));
        for (const [p, q] of [[m0, m1], [m1, apex], [apex, m0]] as [Vec3, Vec3][]) sheet(c, [p, q, highMid], out(highMid));
      }
      // In the way up to well over a head, leaning in as it does.
      const top = Math.min(H * 0.6, 3.2);
      const inner = (a: number, y: number, d: number): Vec3 => pt(a, R * (1 - (y + 0.1) / (H + 0.1)) + d, y);
      colliders?.hull([inner(a0, 0, -0.15), inner(a1, 0, -0.15), inner(a0, 0, 0.15), inner(a1, 0, 0.15), inner(a0, top, -0.15), inner(a1, top, -0.15), inner(a0, top, 0.15), inner(a1, top, 0.15)]);
    }
    // The poles: one up each seam, under the covering (seen from within), crossing out of its top -
    // their tips splayed - lashed where they cross.
    if (!far) {
      for (const a of edges) {
        const foot = pt(a, R - 0.15, -0.2);
        const tip: Vec3 = [-Math.sin(a) * 0.55, H + 0.9 + rng() * 0.5, -Math.cos(a) * 0.55];
        pole(shape, foot, tip, 0.07 + rng() * 0.03, wood);
      }
      // The lintel across the doorway's head, on the two door poles' outside.
      const l0 = pt(edges[0], R * (1 - (lintel + 0.1) / (H + 0.1)) + 0.12, lintel + 0.05);
      const l1 = pt(edges[1], R * (1 - (lintel + 0.1) / (H + 0.1)) + 0.12, lintel + 0.05);
      const sx = (l1[0] - l0[0]) * 0.12;
      pole(shape, [l0[0] - sx, l0[1], l0[2]], [l1[0] + sx, l1[1], l1[2]], 0.09, wood);
      // A lashing round the crossing, under the tips.
      shape.cylinder(between3([0, H - 0.45, 0], [0, H + 0.15, 0]), 0.6, 0.2, rope, { ends: rope });
    }
    door = { x: 0, z: R };
    place = (at, [minX, maxX, minZ, maxZ]) => {
      const r = Math.max(-minX, maxX, -minZ, maxZ);
      const back = -minZ;
      if (at === "centre") {
        const p = { x: 0, z: -0.2, fx: 0, fz: 1, r };
        return fits(p) ? p : null;
      }
      // Well in from the foot, where the cone is high enough over it.
      const dist = R - 1 - back;
      if (dist < 0.5) return null;
      const angles: number[] = [];
      for (let a = 0; a <= Math.PI - halfDoor - 0.35; a += 0.3) angles.push(Math.PI - a, Math.PI + a);
      for (const a of at === "back" ? angles.slice(0, 4) : angles.slice(3)) {
        const p = { x: Math.sin(a) * dist, z: Math.cos(a) * dist, fx: -Math.sin(a), fz: -Math.cos(a), r };
        if (fits(p)) return p;
      }
      return null;
    };
    // The way in, kept clear.
    pieces.push({ x: 0, z: R - 1, fx: 0, fz: 1, r: 0.9 });
  } else if (spec.style === "bell") {
    const R = roll(spec.width, rng) / 2;
    const n = far ? 10 : 18;
    const step = (Math.PI * 2) / n;
    const s = (H - wh) / R;
    const Re = R + OVERHANG;
    const eaveY = Math.max(0.05, wh - OVERHANG * s);
    const pt = (a: number, r: number, y: number): Vec3 => [Math.sin(a) * r, y, Math.cos(a) * r];
    // The door: an odd number of the wall's segments, centred on +z.
    const halfDoor = Math.asin(Math.min(0.95, dw / 2 / R));
    const doorSegs = spec.open ? Math.max(1, 2 * Math.round(halfDoor / step - 0.5) + 1) : 0;
    const isDoor = (k: number): boolean => {
      const m = ((k % n) + n) % n;
      const off = m > n / 2 ? m - n : m;
      return Math.abs(off) <= (doorSegs - 1) / 2 && doorSegs > 0;
    };
    const edge = (k: number): number => (k - 0.5) * step;
    // The cone: per segment between two seams, sagging in between them.
    const apex: Vec3 = [0, H, 0];
    for (let k = 0; k < n; k++) {
      const a0 = edge(k);
      const a1 = edge(k + 1);
      const am = k * step;
      const ring = (t: number, a: number): Vec3 => pt(a, Re * (1 - t), eaveY + (H - eaveY) * t);
      const dip = (p: Vec3, amount: number): Vec3 => {
        // In along the cone's inward normal there.
        const nrm = unit([Math.sin(am) * (H - eaveY), Re, Math.cos(am) * (H - eaveY)]);
        return [p[0] - nrm[0] * amount, p[1] - nrm[1] * amount, p[2] - nrm[2] * amount];
      };
      const e0 = ring(0, a0), e1 = ring(0, a1), r0 = ring(0.5, a0), r1 = ring(0.5, a1);
      const lowMid = dip(ring(0.25, am), sag);
      const highMid = dip(ring(0.72, am), sag * 0.6);
      const out = (p: Vec3): Vec3 => [p[0], (p[1] - eaveY) * 0.3 + Re * 0.5, p[2]];
      if (far) {
        sheet(c, [e0, e1, r1, r0], out(lowMid));
        sheet(c, [r0, r1, apex], out(highMid));
      } else {
        for (const [p, q] of [[e0, e1], [e1, r1], [r1, r0], [r0, e0]] as [Vec3, Vec3][]) sheet(c, [p, q, lowMid], out(lowMid));
        for (const [p, q] of [[r0, r1], [r1, apex], [apex, r0]] as [Vec3, Vec3][]) sheet(c, [p, q, highMid], out(highMid));
      }
      // The wall, but at the door.
      if (!isDoor(k)) {
        const w: Vec3[] = [pt(a0, R, -0.1), pt(a1, R, -0.1), pt(a1, R, wh), pt(a0, R, wh)];
        sheet(c, w, pt(am, 1, 0));
        colliders?.hull([pt(a0, R - 0.12, 0), pt(a1, R - 0.12, 0), pt(a0, R + 0.12, 0), pt(a1, R + 0.12, 0), pt(a0, R - 0.12, wh), pt(a1, R - 0.12, wh), pt(a0, R + 0.12, wh), pt(a1, R + 0.12, wh)]);
      }
    }
    // A shut one: its door flap laced down the front, a shade darker; in the way whole.
    if (!spec.open) {
      const a0 = -step * 0.5;
      const a1 = step * 0.5;
      sheet({ b, outer: { ...outer, tint: [outer.tint[0] * 0.8, outer.tint[1] * 0.8, outer.tint[2] * 0.8] }, inner: null }, [pt(a0, R + 0.03, 0), pt(a1, R + 0.03, 0), pt(0, R + 0.03, wh * 0.95)], [0, 0, 1]);
      colliders?.hull([pt(0, 0, -0.1), ...Array.from({ length: n }, (_, k) => pt(edge(k), R, 0)), ...Array.from({ length: n }, (_, k) => pt(edge(k), R, wh)), [0, H, 0]]);
    }
    // The centre pole, through the peak.
    pole(shape, [0, -0.2, 0], [0, H + 0.4, 0], 0.11, wood);
    colliders?.box(-0.15, 0, -0.15, 0.15, H, 0.15);
    if (!far) {
      // Door flaps tied back either side of an open door; guy ropes from every other seam.
      if (spec.open) {
        for (const side of [-1, 1]) {
          const a = side * (doorSegs / 2) * step;
          const flap: Vec3[] = [pt(a, R + 0.06, 0.05), pt(a + side * step * 0.9, R + 0.08, 0.35), pt(a, R + 0.06, wh)];
          sheet({ b, outer, inner: innerPaint }, flap, pt(a, 1, 0));
        }
      }
      const g = Math.max(1, eaveY * 0.9 + 0.6);
      for (let k = 0; k < n; k += 2) {
        const a = edge(k);
        if (isDoor(k) || isDoor(k - 1)) continue;
        guy(shape, pt(a, Re, eaveY), pt(a, Re + g, 0.05), rope, wood);
      }
    }
    door = { x: 0, z: R };
    const clearDoor = halfDoor + 0.45;
    place = (at, [minX, maxX, minZ, maxZ]) => {
      const r = Math.max(-minX, maxX, -minZ, maxZ);
      const back = -minZ;
      if (at === "centre") {
        const p = { x: 0, z: -(0.4 + r), fx: 0, fz: 1, r };
        return fits(p) ? p : null;
      }
      const dist = R - 0.3 - back;
      const angles: number[] = [];
      for (let a = 0; a <= Math.PI - clearDoor + 1e-6; a += 0.25) angles.push(Math.PI - a, Math.PI + a);
      for (const a of at === "back" ? angles.slice(0, 6) : angles.slice(4)) {
        const p = { x: Math.sin(a) * dist, z: Math.cos(a) * dist, fx: -Math.sin(a), fz: -Math.cos(a), r };
        if (fits(p) && Math.hypot(p.x, p.z) - 0 > 0.4 + r) return p;
      }
      return null;
    };
    pieces.push({ x: 0, z: 0, fx: 0, fz: 1, r: 0.35 });
  } else {
    // A ridge or a wall tent: its ridge along z, its door at its front end.
    const hw = roll(spec.width, rng) / 2;
    const hl = roll(spec.length, rng) / 2;
    const ov = spec.style === "ridge" ? 0.15 : OVERHANG;
    const s = (H - wh) / hw;
    const eaveY = Math.max(0.05, wh - ov * s);
    const ex = hw + ov;
    const zEnd = hl + 0.12;
    // The poles along it: one at each end, one in the middle of a long one.
    const stations = hl * 2 > 9 ? [-hl, 0, hl] : [-hl, hl];
    const bay = (z: number): number => {
      const zc = Math.max(-hl, Math.min(hl, z));
      for (let i = 0; i + 1 < stations.length; i++) {
        if (zc <= stations[i + 1]) return Math.sin((Math.PI * (zc - stations[i])) / (stations[i + 1] - stations[i]));
      }
      return 0;
    };
    const segs = far ? 2 * (stations.length - 1) : Math.max(4, Math.round((zEnd * 2) / 0.9));
    const zs = Array.from({ length: segs + 1 }, (_, i) => -zEnd + (2 * zEnd * i) / segs);
    // The roof: each side eave to ridge, its middle sagging between the poles.
    for (const side of [-1, 1]) {
      const nrm = unit([side * (H - eaveY), ex, 0]);
      const at = (t: number, z: number): Vec3 => {
        const dip = sag * Math.sin(Math.PI * t) * (0.35 + 0.65 * bay(z));
        return [side * ex * (1 - t) - nrm[0] * dip, eaveY + (H - eaveY) * t - nrm[1] * dip, z];
      };
      const ts = far ? [0, 1] : [0, 0.5, 1];
      // Its underside is seen from outside too, under the eaves and the ends' overhang.
      const roof: Canvas = { b, outer, inner: far ? null : innerPaint };
      for (let i = 0; i + 1 < zs.length; i++) {
        for (let j = 0; j + 1 < ts.length; j++) {
          const p00 = at(ts[j], zs[i]), p01 = at(ts[j], zs[i + 1]), p11 = at(ts[j + 1], zs[i + 1]), p10 = at(ts[j + 1], zs[i]);
          sheet(roof, [p00, p01, p11], nrm);
          sheet(roof, [p00, p11, p10], nrm);
        }
      }
    }
    // The side walls (a ridge tent's, the little it stands before it slopes in).
    for (const side of [-1, 1]) {
      sheet(c, [[side * hw, -0.1, -hl], [side * hw, -0.1, hl], [side * hw, wh, hl], [side * hw, wh, -hl]], [side, 0, 0]);
    }
    // The back end, whole; the front, whole or with its door.
    const gable = (z: number, xs: [number, number]): Vec3[] => [[xs[0], -0.1, z], [xs[1], -0.1, z], [xs[1], wh, z], [0, H, z], [xs[0], wh, z]];
    sheet(c, gable(-hl, [-hw, hw]), [0, 0, -1]);
    const Hd = H * 0.9;
    if (spec.open) {
      // A wall tent's doorway: its full width up to the walls' top, closing to a slit above.
      const top = spec.style === "ridge" ? 0 : wh;
      for (const side of [-1, 1]) {
        if (top > 0) sheet(c, [[side * hw, -0.1, hl], [side * dw / 2, -0.1, hl], [side * dw / 2, top, hl], [side * hw, top, hl]], [0, 0, 1]);
        const upper: Vec3[] = top > 0 ? [[side * hw, top, hl], [side * dw / 2, top, hl], [0, Hd, hl], [0, H, hl]] : [[side * hw, -0.1, hl], [side * dw / 2, -0.1, hl], [0, Hd, hl], [0, H, hl], [side * hw, wh, hl]];
        sheet(c, upper, [0, 0, 1]);
        // Its flap, rolled aside and tied back against the front beside the doorway.
        if (!far) {
          const fw = Math.min(hw - dw / 2 - 0.1, 1.1);
          const flapTop = top > 0 ? top + (Hd - top) * 0.35 : Hd * 0.9;
          const inAt = top > 0 ? dw / 2 * (1 - 0.35) : 0.08;
          sheet({ b, outer, inner: innerPaint }, [[side * dw / 2, 0.02, hl + 0.1], [side * (dw / 2 + fw), 0.45, hl + 0.16], [side * inAt, flapTop, hl + 0.1]], [0, 0, 1]);
        }
      }
    } else {
      sheet(c, gable(hl, [-hw, hw]), [0, 0, 1]);
      if (!far) {
        // The door's slit, its flap's corner turned back on the dark inside.
        const dh = Math.min(H * 0.6, 1.6);
        b.face([[-0.05, 0, hl + 0.04], [dw * 0.35, 0, hl + 0.04], [0, dh, hl + 0.04]], [0, 0, 1], plain([0.06, 0.05, 0.05]));
        sheet({ b, outer: innerPaint, inner: null }, [[dw * 0.35, 0, hl + 0.09], [dw * 0.62, 0.12, hl + 0.11], [0.02, dh, hl + 0.09]], [0, 0, 1]);
      }
    }
    // Poles: an upright at the back (and the middle); at the front an A of two either side of an
    // open door - an upright there would stand in the way in; a ridge pole along the top.
    const r = spec.style === "ridge" ? 0.06 : 0.09;
    for (const z of stations) {
      if (z === hl && spec.open) {
        for (const side of [-1, 1]) pole(shape, [side * (dw / 2 + 0.12), -0.2, hl - 0.12], [side * 0.05, H + 0.35, hl - 0.12], r, wood);
      } else {
        const zz = z === hl ? hl - 0.12 : z === -hl ? -hl + 0.12 : z;
        pole(shape, [0, -0.2, zz], [0, H + 0.35, zz], r, wood);
        colliders?.box(-0.14, 0, zz - 0.14, 0.14, H, zz + 0.14);
      }
    }
    // (Stopping just inside the ends, so its caps never lie in their planes.)
    if (!far) shape.cylinder(between3([0, H - r - INSET - 0.01, -hl + 0.06], [0, H - r - INSET - 0.01, hl - 0.06]), hl * 2 - 0.12, r * 0.9, wood, { ends: wood });
    // Colliders: a shut one whole; an open one its walls and ends, its doorway free.
    if (colliders) {
      if (!spec.open) {
        colliders.hull([[-hw, 0, -hl], [hw, 0, -hl], [-hw, 0, hl], [hw, 0, hl], [-hw, wh, -hl], [hw, wh, -hl], [-hw, wh, hl], [hw, wh, hl], [0, H, -hl], [0, H, hl]]);
      } else {
        const t = 0.12;
        const top = Math.max(wh, 0.5);
        colliders.box(-hw - t, 0, -hl, -hw + t, top, hl);
        colliders.box(hw - t, 0, -hl, hw + t, top, hl);
        colliders.box(-hw, 0, -hl - t, hw, top, -hl + t);
        colliders.hull([[-hw, top, -hl - t], [hw, top, -hl - t], [-hw, top, -hl + t], [hw, top, -hl + t], [0, H, -hl - t], [0, H, -hl + t]]);
        for (const side of [-1, 1]) colliders.box(side * hw, 0, hl - t, side * (dw / 2), top, hl + t);
        colliders.hull([[-hw, top, hl - t], [hw, top, hl - t], [-hw, top, hl + t], [hw, top, hl + t], [0, H, hl - t], [0, H, hl + t]]);
      }
    }
    // Guy ropes: along each side from the eave, and two from each end pole's head out to the corners.
    if (!far) {
      const g = Math.max(0.6, eaveY * 0.9 + 0.5);
      const n = Math.max(2, Math.round((hl * 2) / 2.2));
      for (const side of [-1, 1]) {
        for (let i = 0; i <= n; i++) {
          const z = -hl + (2 * hl * i) / n;
          // A low tent's edge is pegged straight down, not guyed out.
          if (eaveY < 0.6) shape.beam(ORIGIN, [side * (ex + 0.08), -0.15, z], [side * (ex + 0.02), 0.3, z], 0.08, 0.08, wood);
          else guy(shape, [side * ex, eaveY, z], [side * (ex + g), 0.05, z], rope, wood);
        }
      }
      for (const end of [-1, 1]) {
        for (const side of [-1, 1]) guy(shape, [side * 0.07, H + 0.25, end * (hl - 0.12)], [side * Math.min(hw, 1.6), 0.05, end * (hl + H * 0.6)], rope, wood);
      }
    }
    door = { x: 0, z: hl };
    const inX = hw - 0.25;
    const inZ = hl - 0.25;
    place = (at, [minX, maxX, minZ, maxZ]) => {
      const r = Math.max(-minX, maxX, -minZ, maxZ);
      const back = -minZ;
      const wide = Math.max(-minX, maxX);
      if (at === "centre") {
        const p = { x: 0, z: -hl * 0.1, fx: 0, fz: 1, r };
        return fits(p) ? p : null;
      }
      if (at === "back") {
        const z = -inZ + back;
        for (const x of [0, -1.4, 1.4, -2.8, 2.8, -4.2, 4.2]) {
          if (Math.abs(x) + wide > inX) continue;
          const p = { x, z, fx: 0, fz: 1, r };
          if (fits(p)) return p;
        }
        return null;
      }
      // Along a side, from the back forward, short of the front.
      for (let z = -inZ + wide; z + wide < hl - 1.4; z += 0.5) {
        for (const side of [-1, 1]) {
          const p = { x: side * (inX - back), z, fx: -side, fz: 0, r };
          if (fits(p)) return p;
        }
      }
      return null;
    };
    for (const z of stations) if (!(z === hl && spec.open)) pieces.push({ x: 0, z: z === hl ? hl - 0.12 : z === -hl ? -hl + 0.12 : z, fx: 0, fz: 1, r: 0.3 });
    // The way in, kept clear.
    if (spec.open) pieces.push({ x: 0, z: hl - 0.9, fx: 0, fz: 1, r: 1.1 });
  }

  function fits(p: Piece): boolean {
    return pieces.every((q) => Math.hypot(q.x - p.x, q.z - p.z) >= q.r + p.r + 0.12);
  }

  // Its furniture, from a seed of its own, laid in apart (drawn by the props' shader).
  const furnishSeed = Math.floor(rng() * 2 ** 31);
  if (spec.open && !far && !measure && spec.furnish.length > 0) {
    const frng = mulberry32(furnishSeed);
    for (const entry of spec.furnish) {
      const count = rollInt(entry.count, frng);
      for (let k = 0; k < count; k++) {
        if (frng() >= entry.chance) continue;
        const variant = Math.floor(frng() * entry.prop.variants);
        const p = place(entry.at, measureProp(entry.prop, furnishSeed, variant).bounds);
        if (!p) continue;
        pieces.push(p);
        const model = generateProp(entry.prop, furnishSeed, variant);
        b.appendFurniture(model, p.x, 0, p.z, p.fx, p.fz);
        if (colliders && model.colliders) colliders.append(model.colliders, p.x, 0, p.z, p.fx, p.fz);
      }
    }
  }

  const model = b.finish(door);
  if (colliders) model.colliders = colliders.finish();
  return model;
}
