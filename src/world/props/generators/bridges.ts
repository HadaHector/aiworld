import type { Vec3 } from "../../buildings/buildingGeometry";
import type { LineRun, PropContext, PropGenerator } from "../propGenerator";
import { ORIGIN, type Frame } from "../propShapes";
import { walk } from "./walls";

/**
 * Bridges, laid along a road's deck over a river (see roads/bridges.ts): line props whose points are
 * the deck's surface, not the ground - LineRun.width how wide, LineRun.base how low their piers
 * reach (under the water, to the river's bed).
 */

/** The workbench's sample: a span this long, humped, over water this far below its ends. */
const SAMPLE_LENGTH = 60;
const SAMPLE_DEPTH = 6;

function sampleRun(): LineRun {
  // (Its hump as a road's bridge's would be over this length.)
  const points: Vec3[] = [];
  for (let k = 0; k <= 10; k++) {
    const t = k / 10;
    points.push([-SAMPLE_LENGTH / 2 + SAMPLE_LENGTH * t, (1 - Math.abs(2 * t - 1) ** 2.5) * SAMPLE_LENGTH * 0.06, 0]);
  }
  return { points, ends: ["free", "free"], breach: false, width: 13, base: -SAMPLE_DEPTH };
}

/** A frame at a point of the run, its x across the deck, its z along it. */
function across(p: Vec3, dx: number, dz: number): Frame {
  return { origin: p, x: [-dz, 0, dx], y: [0, 1, 0], z: [dx, 0, dz] };
}

/**
 * A bridge of stone piers carrying a timber deck: a plank deck on two stringers, a post-and-rail
 * handrail either side; under it, a pier of dressed stone every `span` metres or so - tapering a
 * little, a timber cap across its head - down to the river's bed, and a stone abutment at each bank.
 * The deck and its rails are in the way - walked on, and kept to.
 */
export const pierBridge: PropGenerator = {
  doc: "A bridge - stone piers carrying a timber deck on two stringers, a post-and-rail handrail either side.",
  params: {
    span: { kind: "range", default: [20, 26], min: 3, doc: "between its piers" },
    deck: { kind: "range", default: [0.56, 0.64], min: 0.05, doc: "the deck's thickness" },
    rail: { kind: "range", default: [1.05, 1.15], min: 0.3, doc: "the handrail's height" },
    lumber: { kind: "range", default: [0.24, 0.3], min: 0.03, doc: "how thick its handrail's posts and rails are" },
    pier: { kind: "range", default: [3.4, 4.2], min: 0.3, doc: "a pier's thickness along the bridge" },
    pierReach: { kind: "range", default: [1.4, 1.8], min: 0, doc: "how far a pier reaches past the deck either side" },
  },
  parts: ["stone", "deck", "beams", "rails"],
  build(ctx) {
    pierBridge.line!(ctx, sampleRun());
  },
  line(ctx, run) {
    const { shape } = ctx;
    const path = walk(run.points);
    if (path.length < 0.5) return;
    const w = run.width ?? 6;
    const base = run.base ?? -8;
    const deckT = ctx.range("deck");
    const railH = ctx.range("rail");
    const pierT = ctx.range("pier");
    const pierReach = ctx.range("pierReach");
    const lumber = ctx.range("lumber");
    const spanTarget = ctx.range("span");
    const deckPaint = ctx.paint("deck");
    const beams = ctx.paint("beams");
    const rails = ctx.paint("rails");
    const stone = ctx.paint("stone");
    const pts = run.points;

    // The deck: a plank slab along each segment, its top on the run's points, in the way; two
    // stringers under it.
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
      const dx = (b[0] - a[0]) / l;
      const dz = (b[2] - a[2]) / l;
      const over = 0.04;
      const from: Vec3 = [a[0] - dx * over, a[1] - deckT / 2, a[2] - dz * over];
      const to: Vec3 = [b[0] + dx * over, b[1] - deckT / 2, b[2] + dz * over];
      shape.beam(ORIGIN, from, to, w, deckT, deckPaint, { collide: true });
      if (ctx.far) continue;
      for (const side of [-1, 1]) {
        const off = side * (w / 2 - 0.9);
        const lift = deckT + 0.44;
        shape.beam(ORIGIN, [from[0] - dz * off, a[1] - lift, from[2] + dx * off], [to[0] - dz * off, b[1] - lift, to[2] + dx * off], 0.64, 0.88, beams);
      }
    }

    railings(ctx, run, w, railH, lumber, rails);

    // The piers: evenly along it, one at a join with the next stretch (that stretch's), an abutment
    // at each free end.
    const n = Math.max(1, Math.round(path.length / spanTarget));
    const pierAt = (s: number, abutment: boolean): void => {
      const p = path.at(s);
      const [dx, dz] = path.dir(s);
      // Under the stringers' feet - each piece stopping just short of the one over it, so no two faces
      // share a plane: the cap a hair under the stringers, the stone's head inside the cap.
      const capT = 0.48;
      const top = p[1] - deckT - 0.88 - 0.02;
      const stoneTop = abutment || ctx.far ? top : top - capT + 0.06;
      const height = stoneTop - base;
      if (height <= 0.2) return;
      const frame = across([p[0], base + height / 2, p[2]], dx, dz);
      const half: Vec3 = [w / 2 + pierReach + (abutment ? 0.4 : 0), height / 2, (abutment ? pierT * 1.3 : pierT) / 2];
      // Its courses level, however wide it is.
      shape.box(frame, half, stone, { bottom: false, collide: true, taper: [1, 0.92], grain: "y" });
      // A timber cap across its head, under the stringers.
      if (!ctx.far && !abutment) shape.box(across([p[0], top - capT / 2, p[2]], dx, dz), [w / 2 + 0.6, capT / 2, pierT / 2 + 0.2], beams);
    };
    if (run.ends[0] === "free") pierAt(Math.min(1, path.length / 2), true);
    for (let k = run.ends[0] === "join" ? 0 : 1; k < n; k++) pierAt((path.length * k) / n, false);
    if (run.ends[1] === "free") pierAt(Math.max(0, path.length - 1), true);
  },
};

/** A post-and-rail handrail along each side of a deck: posts every few metres, a top rail and a
 *  middle one between them following the deck - and in the way to its top rail, so nobody walks off. */
function railings(ctx: PropContext, run: LineRun, w: number, railH: number, lumber: number, paint: ReturnType<PropContext["paint"]>): void {
  const { shape } = ctx;
  const path = walk(run.points);
  const stations = path.stations(2.4);
  for (const side of [-1, 1]) {
    const off = side * (w / 2 - lumber);
    const posts = stations.map((s) => {
      const p = path.at(s);
      const [dx, dz] = path.dir(s);
      return { p: [p[0] - dz * off, p[1], p[2] + dx * off] as Vec3, dx, dz };
    });
    posts.forEach(({ p }, k) => {
      // A joined end's post is the next stretch's first.
      if (k === posts.length - 1 && run.ends[1] === "join") return;
      shape.box({ origin: [p[0], p[1] + railH / 2, p[2]], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, [lumber / 2, railH / 2 + lumber / 2, lumber / 2], paint, { bottom: false });
    });
    for (let k = 0; k + 1 < posts.length; k++) {
      const a = posts[k].p;
      const b = posts[k + 1].p;
      for (const y of ctx.far ? [railH] : [railH, railH * 0.5]) shape.beam(ORIGIN, [a[0], a[1] + y, a[2]], [b[0], b[1] + y, b[2]], lumber * 0.8, lumber, paint);
      const t = 0.08;
      const { dx, dz } = posts[k];
      shape.solid([
        [a[0] - dz * t, a[1], a[2] + dx * t], [a[0] + dz * t, a[1], a[2] - dx * t], [a[0] - dz * t, a[1] + railH, a[2] + dx * t], [a[0] + dz * t, a[1] + railH, a[2] - dx * t],
        [b[0] - dz * t, b[1], b[2] + dx * t], [b[0] + dz * t, b[1], b[2] - dx * t], [b[0] - dz * t, b[1] + railH, b[2] + dx * t], [b[0] + dz * t, b[1] + railH, b[2] - dx * t],
      ]);
    }
  }
}

/**
 * A stone arch bridge: as many arches as its length needs, each round where the deck stands high
 * enough over the water and flatter (a segment of a circle, springing from about the water) where it
 * is low; between them piers with a cutwater on each face, solid stone at each end. Over it a level
 * paved top with a ramp up to it from each end (its own profile, not the road's hump: level where
 * the hump is highest, down to the road's height at each end), and a solid parapet with a coping
 * along each side. The arches are ringed with dressed voussoirs a hair proud of the wall.
 * Laid straight from its first point to its last (a road's deck runs straight from bank to bank).
 * In the way: the piers, the spandrels over each arch, the paving and the parapets.
 */
export const archBridge: PropGenerator = {
  doc: "A stone arch bridge - as many arches as it needs on cutwater piers, a level paved top with a ramp at each end, a solid parapet either side.",
  params: {
    span: { kind: "range", default: [12, 16], min: 3, doc: "an arch's span, about - the length sets how many" },
    pier: { kind: "range", default: [3, 3.6], min: 0.5, doc: "a pier's thickness along the bridge" },
    abutment: { kind: "range", default: [3, 4], min: 0, doc: "solid stone at each end before the first arch" },
    ring: { kind: "range", default: [0.9, 1.1], min: 0.2, doc: "the arch ring's depth (its voussoirs)" },
    fill: { kind: "range", default: [0.5, 0.7], min: 0.1, doc: "the stone and paving over an arch's crown" },
    ramp: { kind: "range", default: [0.15, 0.18], min: 0.02, doc: "the ramps' grade, up from each end to the level top" },
    parapet: { kind: "range", default: [0.88, 1.0], min: 0.3, doc: "the parapet's height over the paving" },
    parapetThick: { kind: "range", default: [0.55, 0.65], min: 0.1, doc: "the parapet's thickness" },
  },
  parts: ["stone", "dressed", "paving"],
  build(ctx) {
    archBridge.line!(ctx, sampleRun());
  },
  line(ctx, run) {
    const { shape } = ctx;
    const b = shape.b;
    const pts = run.points;
    if (pts.length < 2) return;
    const A = pts[0];
    const B = pts[pts.length - 1];
    const L = Math.hypot(B[0] - A[0], B[2] - A[2]);
    if (L < 1) return;
    const dx = (B[0] - A[0]) / L;
    const dz = (B[2] - A[2]) / L;
    const along: Vec3 = [dx, 0, dz];
    const perp: Vec3 = [-dz, 0, dx];
    const P = (s: number, x: number, y: number): Vec3 => [A[0] + dx * s - dz * x, y, A[2] + dz * s + dx * x];
    const hw = (run.width ?? 13) / 2;
    const base = run.base ?? -8;
    const stone = ctx.paint("stone");
    const dressed = ctx.paint("dressed");
    const paving = ctx.paint("paving");
    const railH = ctx.range("parapet");
    const pt = ctx.range("parapetThick");
    const grade = ctx.range("ramp");
    const ring = ctx.range("ring");
    const fill = ctx.range("fill");
    const pierT = ctx.range("pier");
    const abut = ctx.range("abutment");
    const spanTarget = ctx.range("span");
    const copeH = 0.24;
    const copeOver = 0.08;

    // The top: level at the road's highest, a ramp down to each end's height.
    const h0 = A[1];
    const h1 = B[1];
    const crest = Math.max(...pts.map((p) => p[1]));
    const top = (s: number): number => Math.min(crest, h0 + s * grade, h1 + (L - s) * grade);
    const clampL = (s: number): number => Math.max(0, Math.min(L, s));
    const r0 = clampL((crest - h0) / grade);
    const r1 = clampL(L - (crest - h1) / grade);
    const breaks = r0 < r1 ? [r0, r1] : [clampL((h1 - h0 + L * grade) / (2 * grade))];
    const pieces = [0, ...breaks.filter((s) => s > 0.01 && s < L - 0.01), L];

    // The water, about: a bridge's ends stand on firm bank, at least 1.5 m over it.
    const water = Math.max(base + 1, Math.min(h0, h1) - 1.8);

    // The arches, evenly along where the top stands high enough over the water to open one (an
    // opening of OPEN at least); the ramps over the banks solid, an abutment at least at each end.
    interface Arch { s0: number; s1: number; sm: number; R: number; cy: number; spring: number; crown: number }
    const arches: Arch[] = [];
    const OPEN = 1.5;
    const need = water + OPEN + fill + ring;
    let za = abut;
    let zb = L - abut;
    while (za < zb && top(za) < need) za += 0.5;
    while (zb > za && top(zb) < need) zb -= 0.5;
    // Too low anywhere for one: still one arch under its highest, if it has room for a small one.
    if (zb - za < 4) {
      const mid = r0 < r1 ? (r0 + r1) / 2 : breaks[0];
      za = Math.max(abut, mid - 3);
      zb = Math.min(L - abut, mid + 3);
    }
    const room = zb - za;
    // A low bridge has smaller arches, more of them, so they stay round: no wider than twice the
    // opening under its crest.
    const spanWanted = Math.min(spanTarget, Math.max(5, 2.2 * (crest - fill - ring - water)));
    const n = room < 2 ? 0 : Math.max(1, Math.round((room + pierT) / (spanWanted + pierT)));
    const span = n ? (room - (n - 1) * pierT) / n : 0;
    const first = za;
    for (let i = 0; i < n; i++) {
      const s0 = first + i * (span + pierT);
      const s1 = s0 + span;
      let low = Infinity;
      for (let k = 0; k <= 8; k++) low = Math.min(low, top(s0 + (span * k) / 8));
      const crown = low - fill - ring;
      if (crown - base < 1) continue;
      // Round if it can spring from over the water; else a flatter segment springing from about it.
      let rise = span / 2;
      if (crown - rise < water) rise = Math.min(span / 2, Math.max(span * 0.2, crown - water));
      const R = (span * span) / 4 / (2 * rise) + rise / 2;
      arches.push({ s0, s1, sm: (s0 + s1) / 2, R, cy: crown - R, spring: crown - rise, crown });
    }
    const intrados = (a: Arch, s: number): number => a.cy + Math.sqrt(Math.max(0, a.R * a.R - (s - a.sm) ** 2));
    const archAt = (s: number): Arch | undefined => arches.find((a) => s > a.s0 + 1e-6 && s < a.s1 - 1e-6);

    // Where the walls are cut: each arch's stations, the top's breaks, the ends.
    const steps = ctx.far ? 6 : 16;
    const cuts = new Set<number>([0, L, ...breaks]);
    for (const a of arches) for (let k = 0; k <= steps; k++) cuts.add(a.s0 + ((a.s1 - a.s0) * k) / steps);
    const stations = [...cuts].filter((s) => s >= 0 && s <= L).sort((p, q) => p - q);

    for (let i = 0; i + 1 < stations.length; i++) {
      const sa = stations[i];
      const sb = stations[i + 1];
      if (sb - sa < 1e-4) continue;
      const arch = archAt((sa + sb) / 2);
      const ba = arch ? Math.max(base, intrados(arch, sa)) : base;
      const bb = arch ? Math.max(base, intrados(arch, sb)) : base;
      const ta = top(sa);
      const tb = top(sb);
      for (const sx of [-1, 1]) {
        const out: Vec3 = [perp[0] * sx, 0, perp[2] * sx];
        // The face of the bridge, from the arch (or the river's bed) up to the parapet's top.
        b.face([P(sa, sx * hw, ba), P(sb, sx * hw, bb), P(sb, sx * hw, tb + railH), P(sa, sx * hw, ta + railH)], out, stone);
        // The parapet's inside, over the paving.
        const xi = sx * (hw - pt);
        b.face([P(sa, xi, ta), P(sb, xi, tb), P(sb, xi, tb + railH), P(sa, xi, ta + railH)], [-out[0], 0, -out[2]], stone);
      }
      // The paving between the parapets.
      b.faceToward([P(sa, -hw + pt, ta), P(sa, hw - pt, ta), P(sb, hw - pt, tb), P(sb, -hw + pt, tb)], [0, 1, 0], paving, along);
      // The arch's underside, the barrel.
      if (arch && (ba > base + 0.01 || bb > base + 0.01)) {
        b.faceToward([P(sa, -hw, ba), P(sa, hw, ba), P(sb, hw, bb), P(sb, -hw, bb)], [0, -1, 0], stone, along);
      }
    }

    // Each end: the bridge's cross-section, mostly in the bank.
    for (const [s, sign] of [[0, -1], [L, 1]] as const) {
      const t = top(s);
      const n3: Vec3 = [dx * sign, 0, dz * sign];
      b.face([P(s, -hw, base), P(s, hw, base), P(s, hw, t), P(s, -hw, t)], n3, stone);
      for (const sx of [-1, 1]) b.face([P(s, sx * (hw - pt), t), P(s, sx * hw, t), P(s, sx * hw, t + railH), P(s, sx * (hw - pt), t + railH)], n3, stone);
    }

    // Each arch: the piers' faces into it, under its springing, and its ring of voussoirs.
    for (const a of arches) {
      const spring = Math.max(base, intrados(a, a.s0));
      if (spring > base + 0.01) {
        for (const [s, sign] of [[a.s0, 1], [a.s1, -1]] as const) {
          b.face([P(s, -hw, base), P(s, hw, base), P(s, hw, spring), P(s, -hw, spring)], [dx * sign, 0, dz * sign], stone);
        }
      }
      if (ctx.far) continue;
      const fa = Math.atan2(a.spring - a.cy, -(a.s1 - a.s0) / 2);
      const fb = Math.atan2(a.spring - a.cy, (a.s1 - a.s0) / 2);
      const arc = (fa - fb) * (a.R + ring / 2);
      let m = Math.max(5, Math.round(arc / 0.9));
      if (m % 2 === 0) m++;
      const gap = 0.025 / a.R;
      const at = (f: number, r: number): [number, number] => [a.sm + r * Math.cos(f), a.cy + r * Math.sin(f)];
      for (let k = 0; k < m; k++) {
        const f0 = fa + ((fb - fa) * k) / m - gap;
        const f1 = fa + ((fb - fa) * (k + 1)) / m + gap;
        const [i0s, i0y] = at(f0, a.R);
        const [i1s, i1y] = at(f1, a.R);
        if (Math.min(i0y, i1y) < base) continue;
        const [o0s, o0y] = at(f0, a.R + ring);
        const [o1s, o1y] = at(f1, a.R + ring);
        for (const sx of [-1, 1]) {
          const x = sx * (hw + 0.05);
          const out: Vec3 = [perp[0] * sx, 0, perp[2] * sx];
          b.face([P(i0s, x, i0y), P(i1s, x, i1y), P(o1s, x, o1y), P(o0s, x, o0y)], out, dressed);
          // Its edges: under it (toward the arch's middle) and over it.
          const xw = sx * hw;
          const mid = (i0s + i1s) / 2;
          const inward: Vec3 = [dx * (a.sm - mid), a.cy - (i0y + i1y) / 2, dz * (a.sm - mid)];
          b.faceToward([P(i0s, xw, i0y), P(i1s, xw, i1y), P(i1s, x, i1y), P(i0s, x, i0y)], inward, dressed);
          b.faceToward([P(o0s, xw, o0y), P(o1s, xw, o1y), P(o1s, x, o1y), P(o0s, x, o0y)], [-inward[0], -inward[1], -inward[2]], dressed);
        }
      }
    }

    // Cutwaters: a pointed nose on each face of every pier, up to the arches' springing, capped.
    for (let i = 0; i + 1 < arches.length; i++) {
      const p0 = arches[i].s1;
      const p1 = arches[i + 1].s0;
      const pm = (p0 + p1) / 2;
      const e = (p1 - p0) * 0.6;
      const cut = Math.min(arches[i].spring, arches[i + 1].spring);
      if (cut - base < 0.3) continue;
      for (const sx of [-1, 1]) {
        const out: Vec3 = [perp[0] * sx, 0, perp[2] * sx];
        const xw = sx * hw;
        const xt = sx * (hw + e);
        b.faceToward([P(p0, xw, base), P(pm, xt, base), P(pm, xt, cut), P(p0, xw, cut)], [out[0] - dx, 0, out[2] - dz], stone);
        b.faceToward([P(pm, xt, base), P(p1, xw, base), P(p1, xw, cut), P(pm, xt, cut)], [out[0] + dx, 0, out[2] + dz], stone);
        const apex = P(pm, xw, cut + e * 0.9);
        b.faceToward([P(p0, xw, cut), P(pm, xt, cut), apex], [out[0] - dx, 1, out[2] - dz], dressed);
        b.faceToward([P(pm, xt, cut), P(p1, xw, cut), apex], [out[0] + dx, 1, out[2] + dz], dressed);
      }
    }

    // The coping along each parapet, a piece per stretch of the top, proud of both its faces.
    for (let k = 0; k + 1 < pieces.length; k++) {
      const sa = pieces[k];
      const sb = pieces[k + 1];
      const y = copeH / 2 - 0.03 + railH;
      for (const sx of [-1, 1]) {
        const x = sx * (hw - pt / 2);
        shape.beam(ORIGIN, P(sa, x, top(sa) + y), P(sb, x, top(sb) + y), pt + copeOver * 2, copeH, dressed);
      }
    }

    // In the way: the paving and the parapets a piece per stretch of the top, each pier and end down
    // to the bed, and over each arch its spandrel in slices.
    const hull = (sa: number, sb: number, x0: number, x1: number, ya0: number, ya1: number, yb0: number, yb1: number): void => {
      shape.solid([P(sa, x0, ya0), P(sa, x1, ya0), P(sa, x0, ya1), P(sa, x1, ya1), P(sb, x0, yb0), P(sb, x1, yb0), P(sb, x0, yb1), P(sb, x1, yb1)]);
    };
    for (let k = 0; k + 1 < pieces.length; k++) {
      const sa = pieces[k];
      const sb = pieces[k + 1];
      const ta = top(sa);
      const tb = top(sb);
      hull(sa, sb, -hw, hw, ta - 1, ta, tb - 1, tb);
      for (const sx of [-1, 1]) hull(sa, sb, sx * (hw - pt), sx * hw, ta, ta + railH + copeH, tb, tb + railH + copeH);
    }
    const solidFrom = [0, ...arches.map((a) => a.s1)];
    const solidTo = [...arches.map((a) => a.s0), L];
    for (let k = 0; k < solidFrom.length; k++) {
      const sa = solidFrom[k];
      const sb = solidTo[k];
      if (sb - sa < 0.05) continue;
      hull(sa, sb, -hw, hw, base, top(sa) - 0.5, base, top(sb) - 0.5);
    }
    for (const a of arches) {
      const slices = 6;
      for (let k = 0; k < slices; k++) {
        const sa = a.s0 + ((a.s1 - a.s0) * k) / slices;
        const sb = a.s0 + ((a.s1 - a.s0) * (k + 1)) / slices;
        hull(sa, sb, -hw, hw, Math.max(base, intrados(a, sa)), top(sa) - 0.5, Math.max(base, intrados(a, sb)), top(sb) - 0.5);
      }
    }
  },
};
