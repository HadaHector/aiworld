import { deriveSeed, mulberry32 } from "../rng";
import type { BoxesSpec, BuildingDef, BuildingModel, MouthSpec, Rgb } from "./buildingTypes";
import { FOUNDATION_DEPTH, ModelBuilder, pick, plain, roll } from "./buildingGeometry";
import { ColliderBuilder } from "./buildingColliders";
import { buildHouse } from "./houseGenerator";
import { buildTent } from "./tent";

/** The placeholder: a main box, a door-sized dark patch in the middle of its front, and smaller
 *  boxes against its sides and back. */
function buildBoxes(spec: BoxesSpec, rng: () => number): BuildingModel {
  const b = new ModelBuilder();
  // Every box solid, as it is drawn.
  const colliders = new ColliderBuilder();
  const box: ModelBuilder["box"] = (x0, y0, z0, x1, y1, z1, paint, top) => {
    b.box(x0, y0, z0, x1, y1, z1, paint, top);
    colliders.box(x0, y0, z0, x1, y1, z1);
  };
  const hw = roll(spec.width, rng) / 2;
  const hd = roll(spec.depth, rng) / 2;
  const height = roll(spec.height, rng);
  box(-hw, -FOUNDATION_DEPTH, -hd, hw, height, hd, plain(pick(spec.walls, rng)), plain(pick(spec.tops, rng)));

  // The door: just proud of the front, so it is never lost in the wall.
  const door: Rgb = [0.18, 0.13, 0.1];
  const doorHalf = Math.min(0.55, hw * 0.3);
  const doorTop = Math.min(2.2, height - 0.3);
  b.face([[-doorHalf, 0, hd + 0.03], [doorHalf, 0, hd + 0.03], [doorHalf, doorTop, hd + 0.03], [-doorHalf, doorTop, hd + 0.03]], [0, 0, 1], plain(door));

  // Annexes on the left, right and back - never the front, which the door and the street have.
  const count = Math.round(roll(spec.annexes, rng));
  const sides = [0, 1, 2];
  for (let i = sides.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [sides[i], sides[j]] = [sides[j], sides[i]];
  }
  sides.length = Math.min(3, count);
  for (const side of sides) {
    const share = roll(spec.annexSize, rng);
    const annexHeight = height * roll([0.45, 0.8], rng);
    const wall = plain(pick(spec.walls, rng));
    const top = plain(pick(spec.tops, rng));
    if (side === 2) {
      // Back: as wide as a share of the main box, sliding along it.
      const w = hw * share;
      const d = hd * share;
      const at = (rng() * 2 - 1) * (hw - w);
      box(at - w, -FOUNDATION_DEPTH, -hd - d * 2, at + w, annexHeight, -hd, wall, top);
    } else {
      const sign = side === 0 ? -1 : 1;
      const w = hw * share;
      const d = hd * share;
      const at = (rng() * 2 - 1) * (hd - d);
      const inner = sign * hw;
      const outer = sign * (hw + w * 2);
      box(Math.min(inner, outer), -FOUNDATION_DEPTH, at - d, Math.max(inner, outer), annexHeight, at + d, wall, top);
    }
  }
  const model = b.finish({ x: 0, z: hd });
  model.colliders = colliders.finish();
  return model;
}

/** A dungeon's mouth (see MouthSpec): nothing drawn - its walls in the way, its door left open in
 *  its front (+z), the ground under it taken out. */
function buildMouth(spec: MouthSpec): BuildingModel {
  const b = new ModelBuilder();
  const colliders = new ColliderBuilder();
  const hw = spec.width / 2, hd = spec.depth / 2, t = spec.wall, h = spec.height;
  const [at, w] = spec.door;
  colliders.box(-hw, -FOUNDATION_DEPTH, -hd, -hw + t, h, hd);
  colliders.box(hw - t, -FOUNDATION_DEPTH, -hd, hw, h, hd);
  colliders.box(-hw, -FOUNDATION_DEPTH, -hd, hw, h, -hd + t);
  colliders.box(-hw, -FOUNDATION_DEPTH, hd - t, at - w / 2, h, hd);
  colliders.box(at + w / 2, -FOUNDATION_DEPTH, hd - t, hw, h, hd);
  const model = b.finish({ x: at, z: hd });
  // (Nothing drawn: still as big as its walls, for a feature fitting it to a plot.)
  model.halfWidth = hw;
  model.halfDepth = hd;
  model.height = h;
  model.colliders = colliders.finish();
  model.holes = [[-hw + t, -hd + t, hw - t, hd - t]];
  return model;
}

/**
 * Builds one variant of a building. The same building, seed and variant always give the same
 * model, wherever it is asked for - the workbench and the world agree. `far` builds it to be seen
 * from afar: the same building, with its small details left out.
 */
export function generateBuilding(def: BuildingDef, seed: number, variant: number, far = false): BuildingModel {
  return generate(def, seed, variant, far, false);
}

/**
 * How far a building reaches either side of its middle, along x and z - its model's halfWidth and
 * halfDepth - worked out the way the model is, every roll the same, but with no geometry kept: what
 * a settlement needs to fit it to a plot, at a fraction of the cost of building it.
 */
export function measureBuilding(def: BuildingDef, seed: number, variant: number): { halfWidth: number; halfDepth: number; door: { x: number; z: number }; doors: BuildingDoor[] } {
  const { halfWidth, halfDepth, door, interior } = generate(def, seed, variant, false, true);
  // Its front door (out toward +z), and every other way out its interior has.
  const doors: BuildingDoor[] = [{ x: door.x, z: door.z, nx: 0, nz: 1 }];
  if (interior) {
    const { X0, Z0, tile } = interior;
    for (const exit of interior.exits) {
      const out =
        exit.dir === "px" ? { x: X0 + (exit.i + 1) * tile, z: exit.along, nx: 1, nz: 0 }
        : exit.dir === "nx" ? { x: X0 + exit.i * tile, z: exit.along, nx: -1, nz: 0 }
        : exit.dir === "pz" ? { x: exit.along, z: Z0 + (exit.j + 1) * tile, nx: 0, nz: 1 }
        : { x: exit.along, z: Z0 + exit.j * tile, nx: 0, nz: -1 };
      if (!doors.some((d) => Math.hypot(d.x - out.x, d.z - out.z) < 0.5)) doors.push(out);
    }
  }
  return { halfWidth, halfDepth, door, doors };
}

/** A way out of a building, in its own space: where on its wall, and which way it opens (out). */
export interface BuildingDoor {
  x: number;
  z: number;
  nx: number;
  nz: number;
}

function generate(def: BuildingDef, seed: number, variant: number, far: boolean, measure: boolean): BuildingModel {
  let hash = 0;
  for (let i = 0; i < def.id.length; i++) hash = (Math.imul(hash, 31) + def.id.charCodeAt(i)) | 0;
  const rng = mulberry32(deriveSeed(deriveSeed(seed, hash), variant));
  switch (def.generator) {
    case "boxes":
      return buildBoxes(def.boxes!, rng);
    case "house":
      return buildHouse(def.house!, rng, far, measure);
    case "mouth":
      return buildMouth(def.mouth!);
    case "tent":
      return buildTent(def.tent!, rng, far, measure);
  }
}
