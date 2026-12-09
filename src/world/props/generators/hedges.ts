import type { Vec3 } from "../../buildings/buildingGeometry";
import type { Paint } from "../../buildings/buildingTypes";
import type { LineRun, PropContext, PropGenerator } from "../propGenerator";
import { walk } from "./walls";

/**
 * A hedge (FEATURES.md, *Field farm*): a line prop, laid along a run of ground as a wall is - a
 * field's boundary. Its body a long rounded mound of leaves (a painted, tiling leaf mass), its foot
 * sunk into the ground, its top and sides wavering in height and girth along it; painted sprigs (cut
 * out cards) sticking out of it all over, so its outline is leaves, not a smooth hull. Where it is
 * broken (a breach) it is a low, straggling remnant. Its far model keeps the body and fewer sprigs.
 */

/** How far its foot is sunk into the ground. */
const SINK = 0.3;
/** Its body's cross-section: across (a share of its width either side) and up (a share of its height). */
const PROFILE: [number, number][] = [[-0.42, 0], [-0.5, 0.4], [-0.36, 0.85], [0, 1], [0.36, 0.85], [0.5, 0.4], [0.42, 0]];

/** The workbench's sample: a straight run on level ground, free at both ends. */
function sampleRun(): LineRun {
  const points: Vec3[] = [];
  for (let x = -5; x <= 5 + 1e-6; x += 1) points.push([x, 0, 0]);
  return { points, ends: ["free", "free"], breach: false };
}

/** A painted sprig on a card (a cut-out 2x2 atlas, `cell` 0-3, its stalk at the cell's foot): from
 *  `base` along `dir`, `length` long, `width` across `side`, bent down by `droop` at its tip. */
export function sprig(ctx: PropContext, base: Vec3, dir: Vec3, side: Vec3, length: number, width: number, droop: number, cell: number, paint: Paint): void {
  const u0 = (cell % 2) * 0.5;
  const v0 = Math.floor(cell / 2) * 0.5;
  const at = (t: number, s: number): Vec3 => [
    base[0] + dir[0] * length * t + side[0] * width * 0.5 * s,
    base[1] + dir[1] * length * t + side[1] * width * 0.5 * s - droop * t * t,
    base[2] + dir[2] * length * t + side[2] * width * 0.5 * s,
  ];
  const corners = [at(0, -1), at(0, 1), at(1, 1), at(1, -1)];
  const e1: Vec3 = [corners[1][0] - corners[0][0], corners[1][1] - corners[0][1], corners[1][2] - corners[0][2]];
  const e2: Vec3 = [corners[3][0] - corners[0][0], corners[3][1] - corners[0][1], corners[3][2] - corners[0][2]];
  const n: Vec3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const l = Math.hypot(n[0], n[1], n[2]) || 1;
  const normal: Vec3 = [n[0] / l, n[1] / l, n[2] / l];
  ctx.shape.b.raw(corners, corners.map(() => normal), corners.map(() => side), [[u0, v0 + 0.5], [u0 + 0.5, v0 + 0.5], [u0 + 0.5, v0], [u0, v0]], paint);
}

export const hedge: PropGenerator = {
  doc: "A hedge - a rounded mound of painted leaves, sprigs sticking out all over - laid along a run of ground.",
  params: {
    height: { kind: "range", default: [1.7, 2.1], min: 0.4, doc: "its top's height" },
    width: { kind: "range", default: [1.2, 1.5], min: 0.3, doc: "how thick it is at its widest" },
    sprigs: { kind: "range", default: [4, 5], min: 0, doc: "sprigs sticking out per metre along it" },
  },
  parts: ["body", "sprigs"],
  build(ctx) {
    hedge.line!(ctx, sampleRun());
  },
  line(ctx, run) {
    const { shape, rng, far } = ctx;
    const body = ctx.paint("body");
    const sprigPaint = ctx.paint("sprigs");
    const path = walk(run.points);
    if (path.length < 0.3) return;
    const h = ctx.range("height") * (run.breach ? 0.35 : 1);
    const w = ctx.range("width") * (run.breach ? 0.7 : 1);
    const stations = path.stations(far ? 2.5 : 1.5);
    // Its height and girth wavering along it - each station's roll eased with its neighbours'.
    const raw = stations.map(() => [0.72 + rng() * 0.5, 0.8 + rng() * 0.4]);
    const sway = raw.map((r, k) => [0, 1].map((c) => (r[c] * 2 + (raw[k - 1] ?? r)[c] + (raw[k + 1] ?? r)[c]) / 4));
    // A free end rounds off, lower and narrower.
    const endShrink = (k: number): number => ((k === 0 && run.ends[0] === "free") || (k === stations.length - 1 && run.ends[1] === "free") ? 0.7 : 1);
    const frames = stations.map((s, k) => {
      const p = path.at(s);
      const a = path.dir(Math.max(0, s - 0.05));
      const b = path.dir(Math.min(path.length, s + 0.05));
      const dl = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1;
      const dx = (a[0] + b[0]) / dl;
      const dz = (a[1] + b[1]) / dl;
      const k2 = endShrink(k);
      const hk = h * sway[k][0] * k2;
      const wk = w * sway[k][1] * k2;
      const ring = PROFILE.map(([u, v]): Vec3 => [p[0] - dz * u * wk, p[1] + v * hk - (v === 0 ? SINK : 0), p[2] + dx * u * wk]);
      return { s, p, dx, dz, hk, wk, ring };
    });
    // The profile's outward normals (across, up), and its arc length round, for the texture's v.
    const normals = PROFILE.map((_, j) => {
      const a = PROFILE[Math.max(0, j - 1)];
      const b = PROFILE[Math.min(PROFILE.length - 1, j + 1)];
      const tu = b[0] - a[0];
      const tv = b[1] - a[1];
      const l = Math.hypot(tu, tv) || 1;
      return [-tv / l, tu / l];
    });
    const arc = [0];
    for (let j = 1; j < PROFILE.length; j++) arc.push(arc[j - 1] + Math.hypot((PROFILE[j][0] - PROFILE[j - 1][0]) * w, (PROFILE[j][1] - PROFILE[j - 1][1]) * h));
    const normalAt = (f: (typeof frames)[number], j: number): Vec3 => {
      const [nu, nv] = normals[j];
      const l = Math.hypot(nu, nv) || 1;
      return [(-f.dz * nu) / l, nv / l, (f.dx * nu) / l];
    };
    for (let k = 0; k + 1 < frames.length; k++) {
      const f0 = frames[k];
      const f1 = frames[k + 1];
      for (let j = 0; j + 1 < PROFILE.length; j++) {
        shape.b.raw(
          [f0.ring[j], f0.ring[j + 1], f1.ring[j + 1], f1.ring[j]],
          [normalAt(f0, j), normalAt(f0, j + 1), normalAt(f1, j + 1), normalAt(f1, j)],
          [[f0.dx, 0, f0.dz], [f0.dx, 0, f0.dz], [f1.dx, 0, f1.dz], [f1.dx, 0, f1.dz]],
          [[f0.s, arc[j]], [f0.s, arc[j + 1]], [f1.s, arc[j + 1]], [f1.s, arc[j]]],
          body,
        );
      }
      // In the way, its whole bay.
      const hull: Vec3[] = [];
      for (const f of [f0, f1]) {
        for (const side of [-1, 1]) {
          for (const y of [f.p[1] - 0.1, f.p[1] + f.hk]) hull.push([f.p[0] - f.dz * (f.wk / 2) * side, y, f.p[2] + f.dx * (f.wk / 2) * side]);
        }
      }
      shape.solid(hull);
    }
    // Its free ends capped.
    for (const k of [0, frames.length - 1]) {
      if (run.ends[k === 0 ? 0 : 1] !== "free") continue;
      const f = frames[k];
      const out = k === 0 ? -1 : 1;
      const n: Vec3 = [f.dx * out, 0, f.dz * out];
      const corners = k === 0 ? [...f.ring].reverse() : f.ring;
      shape.b.raw(corners, corners.map(() => n), corners.map((): Vec3 => [-f.dz, 0, f.dx]), corners.map((_, j): [number, number] => [PROFILE[j][0] * f.wk, PROFILE[j][1] * f.hk]), body);
    }
    // The sprigs, out of its sides and top.
    const perMetre = ctx.range("sprigs") * (far ? 0.4 : 1) * (run.breach ? 1.5 : 1);
    const count = Math.round(path.length * perMetre);
    for (let i = 0; i < count; i++) {
      const s = rng() * path.length;
      const p = path.at(s);
      const [dx, dz] = path.dir(s);
      // A point round its profile (not its sunk foot), pulled in a little, sticking out its normal.
      const t = 0.04 + rng() * 0.92;
      const u = Math.sin((t - 0.5) * Math.PI) * 0.5;
      const v = Math.cos((t - 0.5) * Math.PI);
      const nu = Math.sin((t - 0.5) * Math.PI);
      const nv = Math.cos((t - 0.5) * Math.PI) + 0.3;
      const nl = Math.hypot(nu, nv);
      const out: Vec3 = [(-dz * nu) / nl, nv / nl, (dx * nu) / nl];
      const base: Vec3 = [p[0] - dz * u * w * 0.95, p[1] + v * h * 0.9, p[2] + dx * u * w * 0.95];
      const spin = rng() * Math.PI * 2;
      // A side across the sprig: along the hedge, turned about the sprig a random way.
      const along: Vec3 = [dx, 0, dz];
      const cross: Vec3 = [out[1] * along[2] - out[2] * along[1], out[2] * along[0] - out[0] * along[2], out[0] * along[1] - out[1] * along[0]];
      const side: Vec3 = [along[0] * Math.cos(spin) + cross[0] * Math.sin(spin), along[1] * Math.cos(spin) + cross[1] * Math.sin(spin), along[2] * Math.cos(spin) + cross[2] * Math.sin(spin)];
      const length = 0.9 + rng() * 0.5;
      const from: Vec3 = [base[0] - out[0] * length * 0.35, base[1] - out[1] * length * 0.35, base[2] - out[2] * length * 0.35];
      sprig(ctx, from, out, side, length, length * 0.9, 0.08, Math.floor(rng() * 4), sprigPaint);
    }
  },
};
