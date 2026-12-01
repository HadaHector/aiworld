import { Color3, Vector3, type Mesh, type Scene } from "@babylonjs/core";
import type { Feelable } from "../feedback/feel";
import type { PackSource } from "../world/content/resolveContent";
import { resolveRaces, type RaceDef, type Sex } from "../character/raceDef";
import { resolveGear, resolveOutfits, type GearDef, type OutfitDef } from "../character/gearDef";
import { resolveGearMaterials, type GearMaterialDef } from "../character/gearMaterial";
import { timed } from "../character/bodyTiming";
import { sliceBreak } from "../character/workSlicer";
import { dressCharacter } from "../character/character";
import { createCharacterMesh, type CharacterMesh } from "../character/characterMesh";
import { createAnimator, type Animator } from "../character/animation";
import { resolveAnimations, type AnimationClip } from "../character/animationDef";
import type { EntityMotion, LookChoices } from "../sim/protocol";

/** Who a character is, as far as its body goes - a race, an outfit and its seed, by their ids. */
export interface BodyLook {
  race: string;
  outfit: string;
  sex?: Sex;
  seed: number;
  /** What the player chose over the seed's picks (FRONTEND.md, *Looks*). */
  choices?: LookChoices;
  /** Gear pieces from what it wears (ITEMS.md, *Equipment*), in place of the outfit when given. */
  gear?: BodyGear[];
  /** Drawn this much larger than its height and build say (an enemy, to be seen from further off); 1 if not given. */
  enlarge?: number;
}

/** A gear piece an item puts on the body, and the item's tint over the piece's own ("" for none). */
export interface BodyGear {
  piece: string;
  tint: string;
}

/** A gear piece with a tint over its surfaces' own colours - not over rims or a hilt. */
function tinted(piece: GearDef, tint: string): GearDef {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(tint);
  if (!match) return piece;
  const color: [number, number, number] = [parseInt(match[1], 16) / 255, parseInt(match[2], 16) / 255, parseInt(match[3], 16) / 255];
  return {
    ...piece,
    paint: piece.paint.map((p) => ({ ...p, tint: color })),
    // A piece with a texture of its own is dyed in it, its trims left their own colours.
    collars: piece.collars.map((c) => ({ ...c, tint: color })),
    soles: piece.soles.map((s) => ({ ...s, tint: color })),
    texture: piece.texture && { ...piece.texture, islands: Object.fromEntries(Object.entries(piece.texture.islands).map(([name, island]) => [name, { ...island, tint: color }])) },
    shells: piece.shells.map((s) => ({ ...s, tint: color })),
    skirts: piece.skirts.map((s) => ({ ...s, tint: color })),
    pieces: piece.pieces.map((p) => ({ ...p, tint: color })),
  };
}

/** The gear a body wears: its items' pieces when it has them, else its outfit's. Unknown pieces
 *  are left out. */
function gearOf(kit: BodyKit, look: BodyLook): GearDef[] {
  if (look.gear) return look.gear.flatMap(({ piece, tint }) => (kit.gear.has(piece) ? [tinted(kit.gear.get(piece)!, tint)] : []));
  return (kit.outfits.get(look.outfit)?.gear ?? []).map((id) => kit.gear.get(id)!);
}

/** What bodies are built from, resolved from the packs once and shared by every body. */
export interface BodyKit {
  races: Map<string, RaceDef>;
  gear: Map<string, GearDef>;
  outfits: Map<string, OutfitDef>;
  materials: Map<string, GearMaterialDef>;
  /** The named animations bodies play (animations/<id>.json5). */
  animations: Map<string, AnimationClip>;
}

export function createBodyKit(packs: PackSource[]): BodyKit {
  const gear = resolveGear(packs);
  return { races: resolveRaces(packs), gear, outfits: resolveOutfits(packs, gear), materials: resolveGearMaterials(packs), animations: resolveAnimations(packs) };
}

/** A character's body (CHARACTERS.md) drawn where the server has its entity, and animated from how
 *  it moves between snapshots. */
export interface CharacterBody extends Feelable {
  meshes: Mesh[];
  /** Moves the body to where the server says the entity is, and animates it - each frame. `dead`:
   *  it falls and lies (ABILITIES.md, *The death animation*). */
  show: (state: Pick<EntityMotion, "x" | "y" | "z" | "facing" | "grounded"> & { water?: number } & { dead?: boolean }) => void;
  /** Plays a melee swing: the animation named "swing". */
  swing: () => void;
  /** Plays a named animation (animations/<id>.json5): a skill's, a cast's. */
  play: (name: string) => void;
  /** Ends a looping one, if it is the one playing. */
  stop: (name: string) => void;
  /** Where one of its bones is in the world now, for effects and sounds on it (FEEDBACK.md): the
   *  hands, the weapon's tip, the head, the chest, the feet. */
  place: (bone: BodyPlace, out: Vector3) => void;
  /** How many times a foot has come down since it was made, for footsteps (FEEDBACK.md). */
  steps: () => number;
  dispose: () => void;
}

/** The places on a body cues attach to (FEEDBACK.md, *Cues*). */
export type BodyPlace = "chest" | "head" | "feet" | "mainHand" | "offHand" | "hands" | "weapon";

const UP = new Vector3(0, 1, 0);
const scratch = new Vector3();

/** How fast the body turns to face where the entity faces, per second - the server turns at once. */
const TURN_RATE = 14;
/** A move longer than this between two snapshots is a teleport, not a stride. */
const TELEPORT = 3;

/**
 * Builds a body from the packs - race, outfit and looks as `look` says (an unknown race is the
 * first one's, an unknown outfit none). The animator is fed what the client knows: where the entity
 * is, which way it faces, whether it stands on the ground; speed and vertical speed are worked out
 * from how far it moved since the last snapshot, eased so a frame's jitter does not show in the gait.
 */
export async function createCharacterBody(scene: Scene, name: string, kit: BodyKit, look: BodyLook, worldSeed: number): Promise<CharacterBody> {
  const race = kit.races.get(look.race) ?? kit.races.get("human") ?? [...kit.races.values()][0];
  const dressed = await dressCharacter(
    { race, seed: look.seed, sex: look.sex, choices: look.choices, gear: gearOf(kit, look), smallclothes: true },
    kit.materials,
    worldSeed,
    // In slices sharing a budget a frame, so a crowd coming into view (a bandit camp) does not stop the frames.
    { pause: sliceBreak },
  );
  const character: CharacterMesh = timed("5-10 createCharacterMesh total", () => createCharacterMesh(scene, name, dressed.body, { pixels: dressed.pixels!, size: dressed.layout!.size, uvs: dressed.layout!.uvs, nearest: false }, dressed.baked, dressed.look.skin));
  for (const mesh of character.meshes) mesh.isPickable = false;
  // Its height and build: the one default body of its race, scaled (the gear meshes are its children).
  const [scaleX, scaleY, scaleZ] = dressed.scale;
  const enlarge = look.enlarge ?? 1;
  character.mesh.scaling.set(scaleX * enlarge, scaleY * enlarge, scaleZ * enlarge);
  const animator: Animator = createAnimator(dressed.race.skeleton, kit.animations);
  // What its weapons play in place of an action's animation, the main hand's first (weapons/, CHARACTERS.md).
  const actions: Record<string, string> = {};
  for (const piece of [...gearOf(kit, look)].reverse()) Object.assign(actions, piece.animations);
  const asWielded = (name: string): string => actions[name] ?? name;
  const boneIndex = new Map(character.skeleton.bones.map((b, i) => [b.name, i]));
  const index = (name: string): number => boneIndex.get(name) ?? 0;

  let last: { x: number; y: number; z: number; at: number } | null = null;
  let speed = 0;
  let rise = 0;
  let facing: number | null = null;
  let playing: string | undefined;
  let stopping: string | undefined;
  let wasDead: boolean | null = null;
  // Hit feel (FEEDBACK.md): a flinch for the next frame, a pause until a time, a flash fading out.
  let flinching: { forward: number; side: number; strength: number } | undefined;
  let pausedUntil = 0;
  let steps = 0;
  /** Whether it is stepping back: moving against its facing. */
  let backward = false;
  let flash: { start: number; seconds: number } | null = null;
  const flashColour = new Color3();

  return {
    meshes: character.meshes,
    show(state) {
      const now = performance.now() / 1000;
      const dt = last ? Math.min(0.1, now - last.at) : 0;
      if (last && dt > 0) {
        const moved = Math.hypot(state.x - last.x, state.z - last.z);
        const ease = Math.min(1, dt * 12);
        // The animator works in the default body's metres: a taller one covers more ground per stride.
        const groundSpeed = moved > TELEPORT ? 0 : moved / dt / scaleY;
        speed += (groundSpeed - speed) * ease;
        // Moving against its facing (a step back): the walk in reverse. A little either way of side-on
        // keeps what it was, so a strafe does not flicker between the two.
        if (moved > 1e-4 && moved <= TELEPORT) {
          const along = ((state.x - last.x) * Math.sin(state.facing) + (state.z - last.z) * Math.cos(state.facing)) / moved;
          if (along < -0.3) backward = true;
          else if (along > 0.3) backward = false;
        }
        rise += ((moved > TELEPORT ? 0 : (state.y - last.y) / dt / scaleY) - rise) * ease;
      }
      last = { x: state.x, y: state.y, z: state.z, at: now };
      // Turned toward where the entity faces, the short way round.
      if (facing === null) facing = state.facing;
      const turn = Math.atan2(Math.sin(state.facing - facing), Math.cos(state.facing - facing));
      facing += turn * Math.min(1, dt * TURN_RATE);
      // Seen for the first time already dead, it lies there; back to life somewhere else (a respawn),
      // it stands there. Dying or getting up in view plays out.
      const dead = state.dead ?? false;
      const jumped = last !== null && dt > 0 && Math.hypot(state.x - last.x, state.z - last.z) > TELEPORT;
      const snap = (wasDead === null && dead) || (wasDead === true && !dead && jumped);
      wasDead = dead;
      // A hit pause stops the pose where it is; the body still goes where the entity is.
      if (now >= pausedUntil) {
        const { pose, offset, step } = animator.update({ speed, backward, grounded: state.grounded, verticalSpeed: rise, swimming: (state.water ?? 0) >= 2, play: playing, stop: stopping, flinch: flinching, dead, snap, hold: actions.hold }, dt);
        playing = undefined;
        stopping = undefined;
        flinching = undefined;
        if (step) steps++;
        character.setPose(pose, offset);
      }
      if (flash) {
        const left = 1 - (now - flash.start) / flash.seconds;
        for (const mesh of character.meshes) {
          mesh.renderOverlay = left > 0;
          mesh.overlayAlpha = 0.6 * Math.max(0, left);
          mesh.overlayColor = flashColour;
        }
        if (left <= 0) flash = null;
      }
      character.mesh.position.set(state.x, state.y, state.z);
      character.mesh.rotation.y = facing;
    },
    swing() {
      playing = asWielded("swing");
    },
    play(name) {
      playing = asWielded(name);
    },
    stop(name) {
      stopping = asWielded(name);
    },
    flash(colour, seconds) {
      flashColour.set(colour[0], colour[1], colour[2]);
      flash = { start: performance.now() / 1000, seconds };
    },
    flinch(x, z, strength) {
      // The blow's direction in the body's own frame: its forward is (sin, cos) of its facing, its
      // +x side (cos, -sin).
      const length = Math.hypot(x, z) || 1;
      const f = facing ?? 0;
      flinching = { forward: (x * Math.sin(f) + z * Math.cos(f)) / length, side: (x * Math.cos(f) - z * Math.sin(f)) / length, strength };
    },
    steps: () => steps,
    pause(seconds) {
      pausedUntil = Math.max(pausedUntil, performance.now() / 1000 + seconds);
    },
    place(at, out) {
      const mesh = character.mesh;
      const bone = (name: string): Vector3 => {
        character.skeleton.bones[index(name)].getAbsolutePositionToRef(mesh, scratch);
        return scratch;
      };
      switch (at) {
        case "feet":
          out.copyFrom(mesh.position);
          return;
        case "head":
          // The head bone starts at the neck's top: halfway up the head.
          out.copyFrom(bone("head")).addInPlace(UP.scale(0.12));
          return;
        case "chest":
          // Mid-torso, between the waist and the top of the chest.
          out.copyFrom(bone("spine")).addInPlace(bone("neck")).scaleInPlace(0.5);
          return;
        case "mainHand":
          out.copyFrom(bone("handR"));
          return;
        case "offHand":
          out.copyFrom(bone("handL"));
          return;
        case "hands": {
          // Between the hands, a little in front of the body: where a spell is held.
          out.copyFrom(bone("handR")).addInPlace(bone("handL")).scaleInPlace(0.5);
          const f = facing ?? 0;
          out.x += Math.sin(f) * 0.25;
          out.z += Math.cos(f) * 0.25;
          return;
        }
        case "weapon": {
          // Along the hand from the wrist, about where a held blade's middle is.
          const hand = character.skeleton.bones[index("handR")];
          hand.getAbsolutePositionToRef(mesh, out);
          hand.getDirectionToRef(UP, mesh, scratch);
          out.addInPlace(scratch.normalize().scaleInPlace(0.55));
          return;
        }
      }
    },
    dispose: () => character.dispose(),
  };
}
