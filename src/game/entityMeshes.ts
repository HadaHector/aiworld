import { Color3, MeshBuilder, StandardMaterial, type Mesh, type Scene, type Vector3 } from "@babylonjs/core";
import { FLAG } from "../sim/skills/flags";
import type { Feelable } from "../feedback/feel";
import type { EntityMirror, MirroredEntity } from "./entityMirror";
import { PLAYER_TEMPLATE, type EntityLook, type GameRules } from "../sim/rules/gameRules";
import { createCharacterBody, type BodyKit, type BodyLook, type BodyPlace, type CharacterBody } from "./characterBody";
import type { ItemRules } from "../sim/rules/itemRules";
import { bodyDone } from "../character/bodyTiming";
import { gearOfItems } from "./itemGear";
import { createBeastBody, type BeastKit } from "./beastBody";
import type { PropDef } from "../world/props/propTypes";
import type { BuildingMaterial } from "../world/buildings/buildingMesh";
import { generateProp } from "../world/props/propGenerator";
import { splitModel } from "../world/props/modelMeshes";
import { createPropMesh, propMaterialsFor } from "../world/props/propMesh";
import { splitBeastLook } from "../character/beast/beastDef";

export interface EntityMeshes {
  /** Moves every drawn entity to where the mirror has it, and animates its body - each frame. */
  update: () => void;
  /** The entity a mesh draws, for picking - null for any other mesh. */
  entityOf: (mesh: unknown) => number | null;
  /** Plays a melee swing on an entity's body: the server says when. */
  swing: (id: number) => void;
  /** Plays a named animation on an entity's body (animations/<id>.json5), or ends a looping one. */
  play: (id: number, name: string) => void;
  stop: (id: number, name: string) => void;
  /** How many steps an entity's body has taken, or -1 for one without a body (FEEDBACK.md). */
  steps: (id: number) => number;
  /** An entity's body, or its capsule, for flashes, flinches and pauses (FEEDBACK.md). */
  feelable: (id: number) => Feelable | null;
  /** Where a bone of an entity's body is (FEEDBACK.md); false when it has no body drawn. */
  place: (id: number, bone: BodyPlace, out: Vector3) => boolean;
  /** Rings the selected unit on the ground - red for one that fights players, green otherwise. */
  setTarget: (id: number) => void;
  dispose: () => void;
}

export interface EntityBodies {
  /** Races, gear and outfits, from the page's packs. */
  kit: BodyKit;
  /** The dimension's seed: gear materials are baked from it, as the player's are. */
  worldSeed: number;
  /** Each body's meshes as it is made - for shadows. */
  onBody?: (meshes: Mesh[]) => void;
  /** Item types, so what an entity wears can be put on its body (ITEMS.md, *Equipment*). */
  items?: ItemRules;
  /** Beast body plans (BEASTS.md): a template whose look names one is drawn as that beast. */
  beasts?: BeastKit;
  /** The packs' props and the buildings' material, for a look that names a prop (a lair's chest). */
  props?: { find: (id: string) => PropDef | undefined; building: BuildingMaterial };
}

interface Drawn {
  /** The template's capsule (or box): drawn until the body is ready, or for good when the look
   *  names no race; afterwards unseen but still what a click hits. */
  capsule: Mesh;
  body: CharacterBody | null;
  gone: boolean;
  /** The look it wants a body for, null for none; what its body was last built for; and whether a
   *  build is under way. A body is built in `update`, after the step's gear has arrived, and built
   *  again when what it wears changes. */
  wanted: BodyLook | null;
  built: string;
  building: boolean;
  /** The beast plan its look names ("wolf.frost"), "" for none: drawn as a beast, not a humanoid. */
  beast: string;
  /** How far a capsule has fallen over, 0 standing to 1 lying: a dead creature without a body. */
  fall: number;
  /** A capsule's hit feel (FEEDBACK.md): pushed away from a blow and back, flashing. A body has its own. */
  push: { x: number; z: number; at: number } | null;
  flash: { r: number; g: number; b: number; at: number; seconds: number } | null;
}

/** How much larger a hostile creature is drawn than its body says (SLICE.md playtest: enemies a little
 *  larger, so they are spotted from further off). Only the body drawn: its collision and reach stay. */
const ENEMY_ENLARGE = 1.15;

/** Seconds a capsule's flinch takes, and how far it is pushed at full strength, in metres. */
const PUSH_TIME = 0.22;
const PUSH_DISTANCE = 0.12;

/** Seconds a capsule takes to fall over when its unit dies, or to stand again. */
const CAPSULE_FALL = 0.5;

/**
 * Every entity the client knows, except its own player, drawn in one dimension's scene from its
 * template's `look` and its own (see ENTITIES.md): a body (CHARACTERS.md) when the look names a race,
 * animated from how the mirror has it move, else a capsule of the look's size and colour. Other
 * players use the player template's look under the race, outfit and seed they chose.
 */
export function createEntityMeshes(scene: Scene, mirror: EntityMirror, rules: GameRules, ownId: () => number, bodies: EntityBodies): EntityMeshes {
  const drawn = new Map<number, Drawn>();
  const ids = new Map<unknown, number>();
  const fallback = rules.templates.get(PLAYER_TEMPLATE)!.look;
  // The selection ring: a flat torus at the target's feet.
  const ring = MeshBuilder.CreateTorus("targetRing", { diameter: 1, thickness: 0.06, tessellation: 40 }, scene);
  const ringMaterial = new StandardMaterial("targetRingMaterial", scene);
  ringMaterial.disableLighting = true;
  ring.material = ringMaterial;
  ring.isPickable = false;
  ring.isVisible = false;
  let targetId = 0;
  function placeRing(): void {
    const entity = targetId ? mirror.entities.get(targetId) : undefined;
    const own = targetId === ownId();
    if (!entity) {
      ring.isVisible = false;
      return;
    }
    const look = entity.template?.look ?? fallback;
    ring.isVisible = true;
    ring.position.set(entity.x, entity.y + 0.05, entity.z);
    ring.scaling.setAll(look.radius * 2.6);
    const hostile = !own && entity.template?.hostility === "hostile";
    // Neutral creatures (CREATURES.md) yellow, as in Classic: they fight only when attacked.
    const neutral = !own && entity.template?.hostility === "neutral" && entity.templateId !== PLAYER_TEMPLATE;
    const dead = (entity.flags & (1 << FLAG.dead)) !== 0;
    ringMaterial.emissiveColor = dead ? new Color3(0.4, 0.4, 0.4) : hostile ? new Color3(0.95, 0.2, 0.15) : neutral ? new Color3(0.95, 0.85, 0.2) : new Color3(0.3, 0.9, 0.35);
  }

  function add(entity: MirroredEntity): void {
    if (entity.id === ownId() || drawn.has(entity.id)) return;
    const look: EntityLook = entity.template?.look ?? fallback;
    const capsule =
      look.shape === "box"
        ? MeshBuilder.CreateBox(`entity${entity.id}`, { width: look.radius * 2, depth: look.radius * 1.4, height: look.height }, scene)
        : MeshBuilder.CreateCapsule(`entity${entity.id}`, { height: look.height, radius: look.radius }, scene);
    const material = new StandardMaterial(`entity${entity.id}Material`, scene);
    material.diffuseColor = new Color3(...look.color);
    material.maxSimultaneousLights = 6;
    capsule.material = material;
    capsule.metadata = { entity: entity.id, halfHeight: look.height / 2 };
    // A look that names a prop: the prop drawn on the box, which stays (nearly clear) to be clicked.
    const propDef = look.prop ? bodies.props?.find(look.prop) : undefined;
    if (look.prop && !propDef) console.warn(`Entity #${entity.id} (${entity.templateId}) wants prop "${look.prop}", which these packs lack - its box stays.`);
    if (propDef && bodies.props) {
      const parts = splitModel(generateProp(propDef, entity.look.seed, 0), bodies.props.building, true).props;
      if (parts) {
        const drawnProp = createPropMesh(scene, `entity${entity.id}Prop`, parts, { x: 0, y: 0, z: 0, frontX: 0, frontZ: 1 }, propMaterialsFor(scene, bodies.props.building), null, new Map(), false) as Mesh;
        drawnProp.parent = capsule;
        drawnProp.position.y = -look.height / 2;
        drawnProp.rotation.y = entity.facing ?? 0;
        drawnProp.isPickable = false;
        material.alpha = 0.001;
      }
    }
    // The entity's own choices over its template's - a player's race, outfit and sex.
    const race = entity.look.race || look.race;
    const sex = entity.look.sex || look.sex;
    const enlarge = entity.template?.hostility === "hostile" ? ENEMY_ENLARGE : 1;
    const wanted: BodyLook | null = race ? { race, outfit: entity.look.outfit || look.outfit, sex: sex === "male" || sex === "female" ? sex : undefined, seed: entity.look.seed, choices: entity.look.choices, enlarge } : null;
    if (race && !bodies.kit.races.has(race)) console.warn(`Entity #${entity.id} (${entity.templateId}) wants race "${race}", which these packs lack - a stand-in race is drawn.`);
    const beast = look.beast && bodies.beasts?.plans.has(splitBeastLook(look.beast).plan) ? look.beast : "";
    if (look.beast && !beast) console.warn(`Entity #${entity.id} (${entity.templateId}) wants beast "${look.beast}", which these packs lack - its capsule stays.`);
    const entry: Drawn = { capsule, body: null, gone: false, wanted: beast ? null : wanted, built: "", building: false, beast, fall: (entity.flags & (1 << FLAG.dead)) !== 0 ? 1 : 0, push: null, flash: null };
    drawn.set(entity.id, entry);
    ids.set(capsule, entity.id);
    place(entity, entry);
  }

  /** Builds (or builds again) an entity's body when what it should wear differs from what it has. */
  function dress(entity: MirroredEntity, entry: Drawn): void {
    if (entry.beast) return dressBeast(entity, entry);
    if (!entry.wanted || entry.building) return;
    const gear = entity.gear && bodies.items ? gearOfItems(bodies.items, entity.gear) : undefined;
    const signature = gear ? gear.map((g) => `${g.piece}${g.tint}`).join() : `outfit:${entry.wanted.outfit}`;
    if (signature === entry.built) return;
    entry.building = true;
    const asked = performance.now();
    createCharacterBody(scene, `entity${entity.id}Body`, bodies.kit, { ...entry.wanted, gear }, bodies.worldSeed)
      .then((body) => {
        entry.building = false;
        bodyDone(performance.now() - asked);
        if (entry.gone) return body.dispose();
        entry.body?.dispose();
        entry.body = body;
        entry.built = signature;
        entry.capsule.isVisible = false;
        bodies.onBody?.(body.meshes);
        place(entity, entry);
      })
      .catch((error) => {
        entry.building = false;
        entry.built = signature;
        console.error(`Entity #${entity.id}'s body could not be built - its capsule stays.`, error);
      });
  }

  /** A beast's body (BEASTS.md): built once, from its template's plan and its own seed. */
  function dressBeast(entity: MirroredEntity, entry: Drawn): void {
    if (entry.building || entry.built || !bodies.beasts) return;
    entry.building = true;
    const asked = performance.now();
    const look = entity.template?.look ?? fallback;
    createBeastBody(scene, `entity${entity.id}Beast`, bodies.beasts, { beast: entry.beast, templateId: entity.templateId, seed: entity.look.seed, color: look.color, enlarge: entity.template?.hostility === "hostile" ? ENEMY_ENLARGE : 1 })
      .then((body) => {
        entry.building = false;
        entry.built = entry.beast;
        bodyDone(performance.now() - asked);
        if (entry.gone) return body.dispose();
        entry.body = body;
        entry.capsule.isVisible = false;
        bodies.onBody?.(body.meshes);
        place(entity, entry);
      })
      .catch((error) => {
        entry.building = false;
        entry.built = entry.beast;
        console.error(`Entity #${entity.id}'s beast body could not be built - its capsule stays.`, error);
      });
  }

  function remove(entity: MirroredEntity): void {
    const entry = drawn.get(entity.id);
    if (!entry) return;
    drawn.delete(entity.id);
    ids.delete(entry.capsule);
    entry.gone = true;
    entry.capsule.material?.dispose();
    entry.capsule.dispose();
    entry.body?.dispose();
  }
  function place(entity: MirroredEntity, entry: Drawn): void {
    // A capsule that stands for a unit lies down along its facing when it dies (bodies fall on
    // their own): tipped about its foot, so it ends lying on the ground.
    const { halfHeight } = entry.capsule.metadata as { halfHeight: number };
    const tip = entry.capsule.isVisible && entity.template?.look.shape !== "box" ? (1 - Math.cos(entry.fall * Math.PI)) / 2 : 0;
    const radius = entity.template?.look.radius ?? halfHeight;
    entry.capsule.position.set(entity.x, entity.y + halfHeight + (radius - halfHeight) * tip, entity.z);
    const now = performance.now() / 1000;
    if (entry.push) {
      // Out fast and back eased.
      const t = (now - entry.push.at) / PUSH_TIME;
      const k = t < 0.2 ? t / 0.2 : 1 - (t - 0.2) / 0.8;
      if (t >= 1) entry.push = null;
      else {
        entry.capsule.position.x += entry.push.x * k;
        entry.capsule.position.z += entry.push.z * k;
      }
    }
    if (entry.flash) {
      const left = 1 - (now - entry.flash.at) / entry.flash.seconds;
      entry.capsule.renderOverlay = left > 0;
      entry.capsule.overlayAlpha = 0.6 * Math.max(0, left);
      entry.capsule.overlayColor.set(entry.flash.r, entry.flash.g, entry.flash.b);
      if (left <= 0) entry.flash = null;
    }
    entry.capsule.rotation.y = entity.facing;
    entry.capsule.rotation.x = (tip * Math.PI) / 2;
    entry.body?.show({ ...entity, dead: (entity.flags & (1 << FLAG.dead)) !== 0 });
  }

  let lastUpdate = 0;
  for (const entity of mirror.entities.values()) add(entity);
  const offSpawn = mirror.onSpawn(add);
  const offDespawn = mirror.onDespawn(remove);

  return {
    update: () => {
      const now = performance.now() / 1000;
      const dt = Math.min(0.1, now - (lastUpdate || now));
      lastUpdate = now;
      for (const [id, entry] of drawn) {
        const entity = mirror.entities.get(id);
        if (!entity) continue;
        const dead = (entity.flags & (1 << FLAG.dead)) !== 0;
        entry.fall = Math.min(1, Math.max(0, entry.fall + ((dead ? 1 : -1) * dt) / CAPSULE_FALL));
        dress(entity, entry);
        place(entity, entry);
      }
      placeRing();
    },
    entityOf: (mesh) => ids.get(mesh) ?? null,
    swing: (id) => drawn.get(id)?.body?.swing(),
    play: (id, name) => drawn.get(id)?.body?.play(name),
    stop: (id, name) => drawn.get(id)?.body?.stop(name),
    steps: (id) => drawn.get(id)?.body?.steps() ?? -1,
    feelable(id) {
      const entry = drawn.get(id);
      if (!entry) return null;
      if (entry.body) return entry.body;
      return {
        flash(colour, seconds) {
          entry.flash = { r: colour[0], g: colour[1], b: colour[2], at: performance.now() / 1000, seconds };
        },
        flinch(x, z, strength) {
          const length = Math.hypot(x, z) || 1;
          entry.push = { x: (-x / length) * PUSH_DISTANCE * strength, z: (-z / length) * PUSH_DISTANCE * strength, at: performance.now() / 1000 };
        },
        // A capsule has no animation to stop.
        pause() {},
      };
    },
    place(id, bone, out) {
      const body = drawn.get(id)?.body;
      if (!body) return false;
      body.place(bone, out);
      return true;
    },
    setTarget: (id) => {
      targetId = id;
      placeRing();
    },
    dispose: () => {
      offSpawn();
      offDespawn();
      ring.material?.dispose();
      ring.dispose();
      for (const entity of [...mirror.entities.values()]) remove(entity);
      for (const entry of drawn.values()) {
        entry.gone = true;
        entry.capsule.dispose();
        entry.body?.dispose();
      }
      drawn.clear();
    },
  };
}
