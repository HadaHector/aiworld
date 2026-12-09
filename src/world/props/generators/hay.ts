import type { Vec3 } from "../../buildings/buildingGeometry";
import type { PropGenerator } from "../propGenerator";
import { ORIGIN, between } from "../propShapes";
import { sprig } from "./hedges";

/**
 * A haystack (FEATURES.md, *Field farm*): hay built up round a pole into a rick - a domed stack a
 * little taller than it is wide, bulging out at its shoulder above the reach of the cattle, drawn in
 * to its top where the pole sticks out. Its sides lumpy and leaning; wisps of hay (painted, cut-out
 * cards) sticking out of it and hanging down all over, so its outline is loose hay, not a smooth
 * hull; a skirt of fallen hay round its foot.
 */

/** Its profile up from its foot: (a share of its radius, a share of its height). */
const PROFILE: [number, number][] = [[0.82, 0], [0.95, 0.18], [1, 0.38], [0.94, 0.56], [0.76, 0.74], [0.48, 0.88], [0.18, 0.97], [0, 1]];

export const haystack: PropGenerator = {
  doc: "A haystack - a domed rick of hay round a pole, wisps sticking out all over, fallen hay round its foot.",
  params: {
    radius: { kind: "range", default: [1.5, 1.9], min: 0.3, doc: "its radius at its shoulder" },
    height: { kind: "range", default: [3.2, 4], min: 0.5, doc: "how high it stands, to its top (not its pole)" },
    lean: { kind: "range", default: [0, 0.25], min: 0, doc: "how far its top leans off its middle" },
    wisps: { kind: "range", default: [130, 160], min: 0, doc: "how many wisps stick out of it" },
  },
  parts: ["hay", "wisps", "pole"],
  build(ctx) {
    const { shape, rng, far } = ctx;
    const hay = ctx.paint("hay");
    const wispPaint = ctx.paint("wisps");
    const pole = ctx.paint("pole");
    const r = ctx.range("radius");
    const h = ctx.range("height");
    const leanBy = ctx.range("lean");
    const leanA = rng() * Math.PI * 2;
    const around = far ? 9 : 18;
    // Its outline's lumps, a few slow waves round it which every ring follows, a little different
    // ring to ring; and its lean, more the higher.
    const waves = [2, 3, 5].map((n) => ({ n, phase: rng() * Math.PI * 2, size: (0.09 * rng()) / Math.sqrt(n) }));
    const wobble = (a: number, j: number): number => 1 + waves.reduce((sum, w) => sum + Math.sin(a * w.n + w.phase + j * 0.3) * w.size, 0);
    const pointAt = (j: number, a: number): Vec3 => {
      const [u, v] = PROFILE[j];
      const reach = r * u * (j === PROFILE.length - 1 ? 1 : wobble(a, j));
      const lean = leanBy * v * v;
      return [Math.cos(a) * reach + Math.cos(leanA) * lean, v * h - (j === 0 ? 0.15 : 0), Math.sin(a) * reach + Math.sin(leanA) * lean];
    };
    const rings: Vec3[][] = PROFILE.map((_, j) => Array.from({ length: around + 1 }, (_, k) => pointAt(j, (k / around) * Math.PI * 2)));
    // Smooth normals: each point's the mean of the faces round it, by finite differences.
    const normalAt = (j: number, k: number): Vec3 => {
      const a = (k / around) * Math.PI * 2;
      const da = (Math.PI * 2) / around;
      const p0 = pointAt(j, a - da);
      const p1 = pointAt(j, a + da);
      const q0 = pointAt(Math.max(0, j - 1), a);
      const q1 = pointAt(Math.min(PROFILE.length - 1, j + 1), a);
      const t: Vec3 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
      const b: Vec3 = [q1[0] - q0[0], q1[1] - q0[1], q1[2] - q0[2]];
      let n: Vec3 = [b[1] * t[2] - b[2] * t[1], b[2] * t[0] - b[0] * t[2], b[0] * t[1] - b[1] * t[0]];
      if (j === PROFILE.length - 1) n = [0, 1, 0];
      const l = Math.hypot(n[0], n[1], n[2]) || 1;
      return [n[0] / l, n[1] / l, n[2] / l];
    };
    // Its hay's stalks running down its sides (the texture's long way, v, up it), u round it a metre a unit.
    const arc = [0];
    for (let j = 1; j < PROFILE.length; j++) arc.push(arc[j - 1] + Math.hypot((PROFILE[j][0] - PROFILE[j - 1][0]) * r, (PROFILE[j][1] - PROFILE[j - 1][1]) * h));
    const roundU = 2 * Math.PI * r;
    for (let j = 0; j + 1 < PROFILE.length; j++) {
      for (let k = 0; k < around; k++) {
        const ks = [k, k + 1, k + 1, k];
        const js = [j, j, j + 1, j + 1];
        shape.b.raw(
          ks.map((kk, i) => rings[js[i]][kk]),
          ks.map((kk, i) => normalAt(js[i], kk)),
          ks.map((kk): Vec3 => [-Math.sin((kk / around) * Math.PI * 2), 0, Math.cos((kk / around) * Math.PI * 2)]),
          ks.map((kk, i): [number, number] => [(kk / around) * roundU, arc[js[i]]]),
          hay,
        );
      }
    }
    shape.solid([...rings[0], ...rings[2], ...rings[PROFILE.length - 1]]);
    // The pole it was built round, out of its top.
    const top = rings[PROFILE.length - 1][0];
    const poleLength = 1.1 + rng() * 0.5;
    const foot: Vec3 = [top[0], top[1] - 0.6, top[2]];
    const tip: Vec3 = [top[0] + (rng() - 0.5) * 0.15, foot[1] + poleLength, top[2] + (rng() - 0.5) * 0.15];
    shape.cylinder(between(ORIGIN, foot, tip, [1, 0, 0]), poleLength, [0.06, 0.04], pole, { sides: far ? 5 : 7 });
    // Wisps: out of its sides, hanging down more than standing out - fewer up its dome, where it is
    // combed and pressed, more about its shoulder and foot.
    const count = Math.round(ctx.range("wisps") * (far ? 0.35 : 1));
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const v = Math.pow(rng(), 1.15) * 0.93;
      let j = 0;
      while (j + 2 < PROFILE.length && PROFILE[j + 1][1] < v) j++;
      const t = (v - PROFILE[j][1]) / (PROFILE[j + 1][1] - PROFILE[j][1]);
      const p0 = pointAt(j, a);
      const p1 = pointAt(j + 1, a);
      const base: Vec3 = [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, p0[2] + (p1[2] - p0[2]) * t];
      const k = Math.round((a / (Math.PI * 2)) * around);
      const n = normalAt(j, k);
      // Out its normal and down.
      const down = 1.4 + rng() * 1.2;
      const dirRaw: Vec3 = [n[0], n[1] - down, n[2]];
      const dl = Math.hypot(dirRaw[0], dirRaw[1], dirRaw[2]) || 1;
      const dir: Vec3 = [dirRaw[0] / dl, dirRaw[1] / dl, dirRaw[2] / dl];
      const tilt = (rng() - 0.5) * 0.9;
      const side: Vec3 = [-Math.sin(a) * Math.cos(tilt), Math.sin(tilt), Math.cos(a) * Math.cos(tilt)];
      const length = 0.45 + rng() * 0.35;
      const from: Vec3 = [base[0] - dir[0] * length * 0.4, base[1] - dir[1] * length * 0.4, base[2] - dir[2] * length * 0.4];
      sprig(ctx, from, dir, side, length, length * 0.9, 0.05, Math.floor(rng() * 4), wispPaint);
    }
    // Fallen hay round its foot: wisps lying out on the ground, every way.
    const fallen = far ? 6 : 22;
    for (let i = 0; i < fallen; i++) {
      const a = rng() * Math.PI * 2;
      const out = r * (0.8 + rng() * 0.35);
      const base: Vec3 = [Math.cos(a) * out, 0.03, Math.sin(a) * out];
      const turn = a + (rng() - 0.5) * 1.6;
      const dir: Vec3 = [Math.cos(turn), 0.08, Math.sin(turn)];
      const side: Vec3 = [-Math.sin(turn) * 0.96, 0.28, Math.cos(turn) * 0.96];
      const length = 0.5 + rng() * 0.5;
      sprig(ctx, base, dir, side, length, length, -0.02, Math.floor(rng() * 4), wispPaint);
    }
  },
};
