import type { PropContext, PropGenerator } from "../propGenerator";
import { ORIGIN, PROUD, between, moved, type Frame } from "../propShapes";
import type { Vec3 } from "../../buildings/buildingGeometry";
import type { Paint } from "../../buildings/buildingTypes";

/**
 * What a fishing place keeps by the water: a jetty out over it, rowing boats (afloat, drawn up, or
 * turned over on the beach), racks for drying nets or fish, lobster pots, a mooring post. Sizes are
 * a little over life (GEOMETRY.md), so they read from afar.
 *
 * A jetty's model stands with its land end at the origin and runs out along +z (its front, toward
 * the sea): its deck at y 0 - the height of the shore it starts from - and its piles reaching down
 * to `depth` below, into the bed. Whatever sets it down puts its origin on the shore's edge, facing
 * the water.
 */

/** A round pile or post from `a` up to `b`, its top's grain showing. */
function post(ctx: PropContext, a: Vec3, b: Vec3, radius: number | [number, number], paint: Paint, collide = false): void {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  ctx.shape.cylinder(between(ORIGIN, a, b, [0, 0, 1]), length, radius, paint, { ends: paint, caps: "end", collide });
}

/** A rope coiled flat: a few rings of tube, one on the other. */
function coil(ctx: PropContext, f: Frame, radius: number, turns: number, thick: number, paint: Paint): void {
  for (let k = 0; k < turns; k++) {
    const r = radius - k * thick * 0.6;
    const y = thick / 2 + k * thick * 0.75;
    const path = Array.from({ length: 11 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2;
      return { at: [Math.cos(a) * r, y, Math.sin(a) * r] as Vec3, radius: thick / 2 };
    });
    ctx.shape.tube(f, path, paint, { sides: 5 });
  }
}

/**
 * A jetty: a plank deck on stringers, carried on pairs of round piles driven into the bed - a
 * crosshead across each pair, a diagonal brace now and then - with a pile standing up past the deck
 * at each corner of its sea end for mooring, a ladder down into the water there, and a coil of rope
 * on it. In the way: its deck (walked on) and its piles.
 */
export const jetty: PropGenerator = {
  doc: "A jetty - a plank deck on pairs of piles, out over the water, mooring posts and a ladder at its end.",
  params: {
    length: { kind: "range", default: [24, 36], min: 3, doc: "how far out it runs" },
    width: { kind: "range", default: [5.4, 6.6], min: 1, doc: "the deck's width" },
    bay: { kind: "range", default: [4.8, 5.7], min: 1, doc: "between its pairs of piles" },
    depth: { kind: "range", default: [8, 10], min: 0.5, doc: "how far its piles reach below the deck" },
    plank: { kind: "range", default: [0.63, 0.75], min: 0.1, doc: "a deck plank's width" },
    ladder: { kind: "chance", default: 0.8, doc: "how likely a ladder goes down at its end" },
    rope: { kind: "chance", default: 0.6, doc: "how likely a coil of rope lies on it" },
  },
  parts: ["deck", "piles", "beams", "rope"],
  build(ctx) {
    const { shape, rng } = ctx;
    const length = ctx.range("length");
    const w = ctx.range("width");
    const bayTarget = ctx.range("bay");
    const depth = ctx.range("depth");
    const plankW = ctx.range("plank");
    const deck = ctx.paint("deck");
    const piles = ctx.paint("piles");
    const beams = ctx.paint("beams");
    // Heavy timber, half again a small jetty's: it reads as massive from afar, and stands in deep water.
    const deckT = 0.21;
    const stringerH = 0.54;
    const headH = 0.6;
    const pileR = 0.33;
    const pileX = w / 2 - 0.15;

    // The deck: planks across it, laid end to end along it, each a hair apart; in the way as one
    // slab. Its far model one slab.
    if (ctx.far) {
      shape.box(moved(ORIGIN, [0, -deckT / 2, length / 2]), [w / 2, deckT / 2, length / 2], deck);
    } else {
      const n = Math.max(1, Math.round(length / plankW));
      const step = length / n;
      for (let k = 0; k < n; k++) {
        // (Its grain told across it: deckBoards' boards run along the texture's u, square to the grain.)
        // Each plank a little off true and a little long or short, as laid by hand.
        const z = (k + 0.5) * step;
        const over = (rng() - 0.5) * 0.12;
        const drop = rng() < 0.08 ? -0.02 : 0;
        shape.box(moved(ORIGIN, [over, -deckT / 2 + drop, z]), [w / 2 + 0.06, deckT / 2, step / 2 - 0.02], deck, { bottom: false, grain: "z" });
      }
    }
    shape.solid([[-w / 2, -deckT, 0], [w / 2, -deckT, 0], [-w / 2, 0, 0], [w / 2, 0, 0], [-w / 2, -deckT, length], [w / 2, -deckT, length], [-w / 2, 0, length], [w / 2, 0, length]]);

    // Three stringers under it, its length.
    // Each piece set a hair into the one over it, narrower than it, so nothing floats and no faces share a plane.
    const stringerY = -deckT - stringerH / 2 + PROUD;
    for (const x of ctx.far ? [-pileX + 0.38, pileX - 0.38] : [-pileX + 0.38, 0, pileX - 0.38]) {
      shape.box(moved(ORIGIN, [x, stringerY, length / 2]), [0.21, stringerH / 2, length / 2 - 0.05], beams);
    }

    // The bents: a pair of piles every bay or so, the first a little out from the shore, the last
    // at its end; a crosshead across each pair under the stringers.
    const bays = Math.max(1, Math.round((length - 0.9) / bayTarget));
    const headY = stringerY - stringerH / 2 - headH / 2 + PROUD;
    for (let k = 0; k <= bays; k++) {
      const z = 0.9 + ((length - 1.35) * k) / bays;
      const last = k === bays;
      for (const side of [-1, 1]) {
        // The piles at its sea end stand up past the deck: its mooring posts.
        const top = last ? 1.3 + rng() * 0.3 : headY + headH / 2;
        const lean = (rng() - 0.5) * 0.08;
        post(ctx, [side * pileX + lean, -depth, z + lean], [side * pileX, top, z], [pileR * 1.05, pileR], piles, true);
      }
      shape.box(moved(ORIGIN, [0, headY, z]), [pileX + pileR + 0.18, headH / 2, 0.24], beams);
      // A brace now and then, from one pile's head down to the other's foot in the water.
      if (!ctx.far && k > 0 && k % 2 === 0) {
        const side = rng() < 0.5 ? -1 : 1;
        shape.beam(ORIGIN, [side * pileX, headY - headH / 2, z - pileR - 0.12], [-side * pileX, -depth * 0.75, z - pileR - 0.12], 0.21, 0.3, beams);
      }
    }
    if (ctx.far) return;

    // A ladder down from the end, beside a mooring post, into the water.
    const endZ = length + 0.06;
    if (ctx.chance("ladder")) {
      const x = (rng() < 0.5 ? -1 : 1) * (w / 2 - 0.9);
      const bottom = -Math.min(depth * 0.7, 4);
      for (const s of [-0.32, 0.32]) shape.beam(ORIGIN, [x + s, bottom, endZ + 0.08], [x + s, 0.5, endZ + 0.08], 0.09, 0.12, beams);
      for (let y = bottom + 0.3; y < -0.1; y += 0.4) shape.beam(ORIGIN, [x - 0.36, y, endZ + 0.08], [x + 0.36, y, endZ + 0.08], 0.06, 0.06, beams);
    }
    // A coil of rope on the deck near the end.
    if (ctx.chance("rope")) {
      const x = (rng() - 0.5) * (w - 1.6);
      coil(ctx, moved(ORIGIN, [x, 0, length - 1 - rng() * 2]), 0.38, 3, 0.09, ctx.paint("rope"));
    }
  },
};

/**
 * A rowing boat, clinker-built: a lofted hull - a square transom at its stern, its bow drawn to a
 * stem - its sheer rising toward both ends, a rubbing strake round its gunwale, two or three thwarts
 * across it and a pair of oars laid in. Or, `upturned`, the same boat turned over on the beach, its
 * gunwale on the ground and its keel up, nothing inside showing. Its front (the bow) is +z.
 */
export const rowBoat: PropGenerator = {
  doc: "A rowing boat - a lofted hull with a transom, thwarts and oars; or turned over on the beach.",
  params: {
    length: { kind: "range", default: [5, 6.4], min: 1.5, doc: "from stern to stem" },
    beam: { kind: "range", default: [1.7, 2.1], min: 0.5, doc: "its widest" },
    depth: { kind: "range", default: [0.8, 0.95], min: 0.2, doc: "from keel to gunwale amidships" },
    thwarts: { kind: "count", default: [2, 3], min: 0, doc: "seats across it" },
    oars: { kind: "chance", default: 0.75, doc: "how likely its oars lie in it" },
    upturned: { kind: "chance", default: 0, doc: "how likely it lies turned over" },
  },
  parts: ["hull", "inside", "trim", "oars"],
  build(ctx) {
    const { shape, rng } = ctx;
    const L = ctx.range("length");
    const B = ctx.range("beam") / 2;
    const D = ctx.range("depth");
    const flip = ctx.chance("upturned");
    const hull = ctx.paint("hull");
    const inside = ctx.paint("inside");
    const trim = ctx.paint("trim");

    // Stations from the stern (t 0) to the stem (t 1): half-beam, keel height, sheer height.
    const stations = ctx.far ? 7 : 13;
    const keelRise = 0.18 * D;
    const sheerRise = 0.32 * D;
    const half = (t: number): number => {
      // Full a little aft of middle, the bow drawn fine, the stern cut square at a transom.
      const fore = Math.max(0, t - 0.42) / 0.58;
      const aft = Math.max(0, 0.42 - t) / 0.42;
      return B * Math.min(Math.sqrt(Math.max(0, 1 - fore * fore)), 1 - 0.38 * aft * aft);
    };
    const keel = (t: number): number => keelRise * Math.max(0, (t - 0.65) / 0.35) ** 2 + 0.05 * Math.max(0, 0.25 - t) / 0.25;
    const sheer = (t: number): number => D + sheerRise * (2 * t - 1) ** 2 * (t > 0.5 ? 1 : 0.6);
    // The section at a station: from the keel out round the bilge to the gunwale (one side; x >= 0).
    const section = (t: number): [number, number][] => {
      const w = half(t);
      const k = keel(t);
      const s = sheer(t);
      const h = s - k;
      return [[0, k], [w * 0.55, k + h * 0.08], [w * 0.88, k + h * 0.3], [w, s]];
    };
    // The whole boat turned over: lying on its gunwales, its keel up, at the height of its own sheer.
    const top = D + sheerRise;
    const P = (x: number, y: number, t: number): Vec3 => (flip ? [x, top - y, (t - 0.5) * L] : [x, y, (t - 0.5) * L]);

    // A point of the hull set in by the planking's thickness, toward the boat's middle at its station
    // - the same for every face that shares it, so the inside has no cracks.
    const plank = 0.06;
    const inner = (x: number, y: number, t: number): Vec3 => {
      const dy = (D + keel(t)) * 0.6 - y;
      const d = Math.hypot(x, dy) || 1;
      return P(x - (x / d) * plank, y + (dy / d) * plank, t);
    };
    const sections = Array.from({ length: stations + 1 }, (_, i) => i / stations).map((t) => ({ t, ring: section(t) }));
    const hullPoints: Vec3[] = [];
    for (let i = 0; i + 1 < sections.length; i++) {
      const a = sections[i];
      const b = sections[i + 1];
      const mid = (a.t + b.t) / 2;
      for (const side of [-1, 1]) {
        for (let j = 0; j + 1 < a.ring.length; j++) {
          const corners: Vec3[] = [
            P(side * a.ring[j][0], a.ring[j][1], a.t),
            P(side * b.ring[j][0], b.ring[j][1], b.t),
            P(side * b.ring[j + 1][0], b.ring[j + 1][1], b.t),
            P(side * a.ring[j + 1][0], a.ring[j + 1][1], a.t),
          ];
          // Outward from the boat's centre line at this station, and the inside the other way,
          // set in by the planking's thickness.
          const axis = P(0, (D + keel(mid)) * 0.6, mid);
          const c = corners.reduce((s, p) => [s[0] + p[0] / 4, s[1] + p[1] / 4, s[2] + p[2] / 4] as Vec3, [0, 0, 0]);
          const out: Vec3 = [c[0] - axis[0], c[1] - axis[1], c[2] - axis[2]];
          shape.b.faceToward(side > 0 ? corners : [...corners].reverse(), out, hull, [0, 0, 1]);
          if (!flip && !ctx.far) {
            const inset = [inner(side * a.ring[j][0], a.ring[j][1], a.t), inner(side * b.ring[j][0], b.ring[j][1], b.t), inner(side * b.ring[j + 1][0], b.ring[j + 1][1], b.t), inner(side * a.ring[j + 1][0], a.ring[j + 1][1], a.t)];
            shape.b.faceToward(inset, [-out[0], -out[1], -out[2]], inside, [0, 0, 1]);
          }
          hullPoints.push(...corners);
        }
      }
    }
    // The transom: the stern's section closed, both faces.
    const stern = sections[0].ring;
    const transom: Vec3[] = [...stern.map(([x, y]) => P(x, y, 0)).reverse(), ...stern.slice(1).map(([x, y]) => P(-x, y, 0))];
    shape.b.faceToward(transom, [0, 0, -1], hull, [1, 0, 0]);
    if (!flip && !ctx.far) shape.b.faceToward(stern.map(([x, y]) => inner(x, y, 0)).reverse().concat(stern.slice(1).map(([x, y]) => inner(-x, y, 0))).map((p) => [p[0], p[1], p[2] + plank] as Vec3), [0, 0, 1], inside, [1, 0, 0]);
    shape.solid(hullPoints);
    // The transom's top, capped across like the gunwale.
    if (!flip) shape.beam(ORIGIN, P(stern[3][0], stern[3][1] + 0.03, plank / 2 / L), P(-stern[3][0], stern[3][1] + 0.03, plank / 2 / L), plank + 0.08, 0.07, trim);

    // The rubbing strake round its gunwale on both sides, the stem post at its bow, the keel under it.
    for (const side of [-1, 1]) {
      for (let i = 0; i + 1 < sections.length; i++) {
        const a = sections[i];
        const b = sections[i + 1];
        const pa = a.ring[3];
        const pb = b.ring[3];
        shape.beam(ORIGIN, P(side * (pa[0] + 0.03), pa[1] - 0.06, a.t - 0.004), P(side * (pb[0] + 0.03), pb[1] - 0.06, b.t + 0.004), 0.1, 0.14, trim, flip ? { up: [0, -1, 0] } : {});
        // The gunwale's cap over the planking's edge, inside and out.
        if (!flip) shape.beam(ORIGIN, P(side * (pa[0] - plank / 2), pa[1] + 0.03, a.t - 0.004), P(side * (pb[0] - plank / 2), pb[1] + 0.03, b.t + 0.004), plank + 0.08, 0.07, trim);
      }
    }
    const stem: Vec3[] = [P(0, keel(1) - 0.04, 1.005), P(0, sheer(1) + 0.12, 1.012)];
    shape.beam(ORIGIN, stem[0], stem[1], 0.13, 0.16, trim);
    if (!ctx.far) {
      for (let i = 0; i + 1 < sections.length; i++) {
        const a = sections[i];
        const b = sections[i + 1];
        shape.beam(ORIGIN, P(0, keel(a.t) - 0.06, a.t), P(0, keel(b.t) - 0.06, b.t), 0.14, 0.12, trim, flip ? { up: [0, -1, 0] } : {});
      }
    }
    if (flip || ctx.far) return;

    // The thwarts: boards across it, at about two thirds of its depth, between its sides.
    const thwarts = ctx.count("thwarts");
    const seatAt = (t: number): number => keel(t) + (sheer(t) - keel(t)) * 0.62;
    const seats: number[] = [];
    for (let k = 0; k < thwarts; k++) seats.push(0.22 + ((k + 0.5) / thwarts) * 0.5);
    for (const t of seats) {
      const y = seatAt(t);
      // As wide as the hull at the seat's height there.
      const w = half(t) * 0.92 - 0.04;
      shape.box(moved(ORIGIN, [0, y, (t - 0.5) * L]), [w, 0.05, 0.2], trim);
    }
    // The oars laid in along it, their blades toward the stern, resting on the thwarts.
    if (ctx.chance("oars") && seats.length > 0) {
      const oars = ctx.paint("oars");
      const y = Math.max(...seats.map(seatAt)) + 0.12;
      for (const side of [-1, 1]) {
        const x = side * (0.25 + rng() * 0.1);
        const from: Vec3 = [x, y, -L * 0.42];
        const to: Vec3 = [x + side * 0.05, y + 0.06, L * 0.3];
        shape.beam(ORIGIN, from, to, 0.08, 0.08, oars);
        // The blade: a flat paddle at the loom's stern end.
        shape.box(moved(between(ORIGIN, from, to), [0, 0, 0.45]), [0.13, 0.025, 0.5], oars);
      }
    }
  },
};

/**
 * A rack for drying nets or fish: round posts in a row, a top rail and a lower one along them, and
 * hung over the top rail either nets - sagging sheets between the posts, cork floats along their
 * heads - or split fish in pairs, tails up, as stockfish dries in the wind. Its front is +z.
 */
export const dryingRack: PropGenerator = {
  doc: "A drying rack - posts and rails, hung with nets (cork floats along them) or split fish.",
  params: {
    bays: { kind: "count", default: [2, 4], min: 1, doc: "spans between its posts" },
    bay: { kind: "range", default: [2.6, 3.2], min: 0.5, doc: "between two posts" },
    height: { kind: "range", default: [2.6, 3], min: 0.8, doc: "its top rail's height" },
    hang: { kind: "choice", options: ["net", "fish"], default: ["net"], doc: "what hangs on it (one picked)" },
    fill: { kind: "chance", default: 0.8, doc: "how likely each span is hung" },
  },
  parts: ["wood", "net", "floats", "fish"],
  build(ctx) {
    const { shape, rng } = ctx;
    const bays = ctx.count("bays");
    const bay = ctx.range("bay");
    const h = ctx.range("height");
    const wood = ctx.paint("wood");
    const width = bays * bay;
    const xs = Array.from({ length: bays + 1 }, (_, k) => -width / 2 + k * bay);
    for (const x of xs) post(ctx, [x, -0.2, 0], [x + (rng() - 0.5) * 0.06, h + 0.2, 0], [0.11, 0.09], wood, true);
    const front = 0.11 + 0.06;
    const rail = (y: number, r: number): void => {
      const a: Vec3 = [-width / 2 - 0.3, y, front];
      const b: Vec3 = [width / 2 + 0.3, y + (rng() - 0.5) * 0.06, front];
      ctx.shape.cylinder(between(ORIGIN, a, b), width + 0.6, r, wood, { ends: wood, sides: ctx.far ? 5 : 7 });
    };
    rail(h, 0.08);
    rail(h * 0.42, 0.065);
    // In the way as one slab, end post to end post and up to its top rail, as thick as what hangs on
    // it: the posts alone leave the nets and fish between them to be walked through.
    const x0 = -width / 2 - 0.3;
    const x1 = width / 2 + 0.3;
    const z0 = -0.35;
    const z1 = front + 0.45;
    shape.solid([[x0, 0, z0], [x1, 0, z0], [x0, 0, z1], [x1, 0, z1], [x0, h + 0.1, z0], [x1, h + 0.1, z0], [x0, h + 0.1, z1], [x1, h + 0.1, z1]]);
    if (ctx.far) return;
    const hang = ctx.choice("hang");
    for (let k = 0; k < bays; k++) {
      if (!ctx.chance("fill")) continue;
      const x0 = xs[k] + 0.2;
      const x1 = xs[k + 1] - 0.2;
      if (hang === "net") net(ctx, x0, x1, h, front + 0.09);
      else fishes(ctx, x0, x1, h, front);
    }
  },
};

/** A net hung over a rail from x0 to x1: down the front and the back, sagging between its ends and
 *  ragged at its foot, cork floats along its head on the rail. */
function net(ctx: PropContext, x0: number, x1: number, rail: number, z: number): void {
  const { shape, rng } = ctx;
  const paint = ctx.paint("net");
  const cols = 6;
  const drop = (0.55 + rng() * 0.25) * rail;
  for (const side of [1, -1]) {
    const dz = side * 0.06;
    const lengths = Array.from({ length: cols + 1 }, () => drop * (side > 0 ? 1 : 0.7) * (0.85 + rng() * 0.2));
    for (let c = 0; c < cols; c++) {
      const xa = x0 + ((x1 - x0) * c) / cols;
      const xb = x0 + ((x1 - x0) * (c + 1)) / cols;
      // A little belly outward where it hangs heavy.
      const belly = (t: number): number => side * 0.08 * Math.sin(Math.PI * t);
      const quad: Vec3[] = [
        [xa, rail + 0.06, z - 0.09 + dz],
        [xb, rail + 0.06, z - 0.09 + dz],
        [xb, rail - lengths[c + 1], z - 0.09 + dz + belly((c + 1) / cols)],
        [xa, rail - lengths[c], z - 0.09 + dz + belly(c / cols)],
      ];
      // Its two faces a little apart, so they never fight in the depth buffer.
      shape.b.faceToward(quad, [0, 0, side], paint, [1, 0, 0]);
      shape.b.faceToward(quad.map((p) => [p[0], p[1], p[2] - side * 0.025] as Vec3).reverse(), [0, 0, -side], paint, [1, 0, 0]);
    }
  }
  const floats = ctx.paint("floats");
  for (let x = x0 + 0.25; x < x1 - 0.1; x += 0.5 + rng() * 0.15) {
    shape.cylinder(between(ORIGIN, [x - 0.09, rail + 0.13, z - 0.09], [x + 0.09, rail + 0.13, z - 0.09]), 0.18, 0.09, floats, { ends: floats, sides: 6 });
  }
}

/** Split fish hung in pairs over a rail from x0 to x1, tied at the tails, one each side. */
function fishes(ctx: PropContext, x0: number, x1: number, rail: number, z: number): void {
  const { shape, rng } = ctx;
  const paint = ctx.paint("fish");
  for (let x = x0 + 0.15; x < x1; x += 0.3 + rng() * 0.1) {
    const len = 0.9 + rng() * 0.3;
    for (const side of [-1, 1]) {
      const zz = z + side * 0.12;
      const sway = (rng() - 0.5) * 0.08;
      shape.tube(ORIGIN, [
        { at: [x, rail + 0.05, z], radius: 0.025 },
        { at: [x, rail - 0.1, zz], radius: 0.05 },
        { at: [x + sway * 0.5, rail - len * 0.45, zz + side * 0.03], radius: 0.13 },
        { at: [x + sway, rail - len * 0.85, zz + side * 0.02], radius: 0.1 },
        { at: [x + sway, rail - len, zz], radius: 0.04 },
      ], paint, { sides: 6, ends: paint });
    }
  }
}

/**
 * A lobster pot (a creel): a flat board base, three bent hoops over it, slats along their tops, and
 * netting stretched over the hoops' sides; a mouth at each end. Its front is +z.
 */
export const lobsterPot: PropGenerator = {
  doc: "A lobster pot - a board base, bent hoops, netting over them.",
  params: {
    length: { kind: "range", default: [1.1, 1.4], min: 0.3, doc: "along it" },
    width: { kind: "range", default: [0.8, 0.95], min: 0.2, doc: "across it" },
  },
  parts: ["base", "hoops", "net"],
  build(ctx) {
    const { shape } = ctx;
    const l = ctx.range("length") / 2;
    const w = ctx.range("width") / 2;
    const r = w;
    const base = ctx.paint("base");
    const hoops = ctx.paint("hoops");
    shape.box(moved(ORIGIN, [0, 0.04, 0]), [w + 0.02, 0.04, l], base, { bottom: false, collide: true });
    const arc = (z: number, k = 7): Vec3[] => Array.from({ length: k + 1 }, (_, i) => {
      const a = (i / k) * Math.PI;
      return [Math.cos(a) * r, 0.08 + Math.sin(a) * r * 0.9, z] as Vec3;
    });
    const zs = [-l + 0.05, 0, l - 0.05];
    for (const z of zs) shape.tube(ORIGIN, arc(z).map((p) => ({ at: p, radius: 0.025 })), hoops, { sides: 5 });
    shape.solid([...arc(-l), ...arc(l)]);
    if (ctx.far) return;
    // Slats along the tops of the hoops; netting between them over each side (faces both ways).
    for (const a of [Math.PI * 0.25, Math.PI * 0.5, Math.PI * 0.75]) {
      const x = Math.cos(a) * r;
      const y = 0.08 + Math.sin(a) * r * 0.9 + 0.03;
      shape.beam(ORIGIN, [x, y, -l], [x, y, l], 0.05, 0.03, hoops);
    }
    const net = ctx.paint("net");
    const ring = arc(0, 7);
    for (let i = 0; i + 1 < ring.length; i++) {
      const a = ring[i];
      const b = ring[i + 1];
      const quad: Vec3[] = [[a[0], a[1], -l + 0.05], [b[0], b[1], -l + 0.05], [b[0], b[1], l - 0.05], [a[0], a[1], l - 0.05]];
      const out: Vec3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 0.08, 0];
      shape.b.faceToward(quad, out, net, [0, 0, 1]);
      // The inside face a little in from the outside, so they never fight in the depth buffer.
      const inward = quad.map((p) => [p[0] * 0.97, 0.08 + (p[1] - 0.08) * 0.97, p[2]] as Vec3);
      shape.b.faceToward(inward.reverse(), [-out[0], -out[1], 0], net, [0, 0, 1]);
    }
  },
};

/** A mooring post: a squat round timber post, sunk deep, a rope's few turns round its neck below
 *  its head. Its front is +z. */
export const mooringPost: PropGenerator = {
  doc: "A mooring post - a thick timber post with rope turned round its neck.",
  params: {
    height: { kind: "range", default: [1, 1.4], min: 0.3, doc: "how high it stands" },
    radius: { kind: "range", default: [0.24, 0.3], min: 0.05, doc: "its radius" },
    rope: { kind: "chance", default: 0.6, doc: "how likely rope is turned round it" },
  },
  parts: ["wood", "rope"],
  build(ctx) {
    const h = ctx.range("height");
    const r = ctx.range("radius");
    const wood = ctx.paint("wood");
    post(ctx, [0, -0.3, 0], [0, h, 0], [r, r * 0.92], wood, true);
    if (ctx.far || !ctx.chance("rope")) return;
    const rope = ctx.paint("rope");
    for (let k = 0; k < 3; k++) {
      const y = h - 0.3 - k * 0.09;
      const rr = r * 0.95 + 0.045;
      ctx.shape.tube(ORIGIN, Array.from({ length: 11 }, (_, i) => {
        const a = (i / 10) * Math.PI * 2;
        return { at: [Math.cos(a) * rr, y + (i / 10) * 0.04, Math.sin(a) * rr] as Vec3, radius: 0.045 };
      }), rope, { sides: 5 });
    }
  },
};
