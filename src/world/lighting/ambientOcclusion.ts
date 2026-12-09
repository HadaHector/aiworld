import { SSAO2RenderingPipeline, type Camera, type GeometryBufferRenderer, type Material, type Scene } from "@babylonjs/core";

/** The player's ambient-occlusion options (the options window, game/dimensionView.ts). */
export interface AmbientOcclusionSettings {
  enabled: boolean;
  /** The player's choice (SCALABILITY.md): High is 16 samples and the wide blur, Low 8 and the cheap
   *  one - the same look, a little noisier. */
  quality: "low" | "high";
  /** How dark the creases get: 0 none, 1 the pipeline's own default look, up to 3 heavy. */
  strength: number;
  /** How far from a crease the darkening reaches, in metres. */
  radius: number;
}

export const DEFAULT_AMBIENT_OCCLUSION: AmbientOcclusionSettings = { enabled: true, quality: "high", strength: 1.5, radius: 2.5 };

export const AO_STRENGTH_RANGE = { min: 0, max: 3, step: 0.1 };
export const AO_RADIUS_RANGE = { min: 0.5, max: 8, step: 0.5 };

/** Materials whose meshes stay out of the occlusion's geometry pass (see excludeFromAmbientOcclusion). */
const excluded = new WeakSet<Material>();
/** Geometry passes already taught to skip them. */
const skipping = new WeakSet<GeometryBufferRenderer>();

/**
 * Keeps a material's meshes out of the ambient occlusion. For leaves (Graphics #5): a crown or a bush
 * is a thick stack of leaf cards, and screen-space occlusion finds every leaf hemmed in by the others
 * and darkens the whole crown - over the leaf shader's own occlusion. Left out, the leaves are drawn
 * as with occlusion off; trunks, ground and houses keep theirs. (A leaf takes on the occlusion of what
 * is behind it, and the ground under a bush no longer darkens for its leaves - its shadow still does.)
 *
 * The same for props' cut-out cards (a sunflower's head, a hedge's sprigs, hay): a head's face and back
 * a few centimetres apart read as one deep crease, a black blob over the flower. Per material, so a
 * cut-out sub-mesh of a prop's MultiMaterial is left out while the rest of the prop stays in.
 */
export function excludeFromAmbientOcclusion(material: Material): void {
  excluded.add(material);
}

export interface AmbientOcclusion {
  /** Switches it on or off; off, the pipeline and its geometry pass are gone, costing nothing. */
  setEnabled: (on: boolean) => void;
  setQuality: (quality: "low" | "high") => void;
  /** Called after the pipeline is made or taken away - its post-processes change the camera's chain,
   *  which the antialiasing has to follow (antialiasing.ts). */
  onChange: (listener: () => void) => void;
  setStrength: (strength: number) => void;
  setRadius: (radius: number) => void;
  dispose: () => void;
}

/**
 * Screen-space ambient occlusion (Babylon's SSAO2): darkens creases and where things meet the ground,
 * which the sun alone leaves flat. It reads depth and normals from a geometry pass over the scene,
 * so it costs a pass and two post-processes per frame - hence the switch. Built for every camera the
 * view can look through (the player's and the spectator's).
 */
export function createAmbientOcclusion(scene: Scene, cameras: Camera[], initial: AmbientOcclusionSettings): AmbientOcclusion {
  let settings = { ...initial };
  let pipeline: SSAO2RenderingPipeline | null = null;
  const listeners: (() => void)[] = [];

  function apply(): void {
    if (!pipeline) return;
    pipeline.totalStrength = settings.strength;
    pipeline.radius = settings.radius;
    const high = settings.quality === "high";
    if (pipeline.samples !== (high ? 16 : 8)) pipeline.samples = high ? 16 : 8;
    pipeline.expensiveBlur = high;
  }

  function build(): void {
    // Half-size occlusion, blurred at half size too: the blur hides the lost resolution.
    // forceGeometryBuffer: the older geometry pass draws every mesh with a generic depth-and-normal
    // shader. The default prepass only takes standard and PBR materials, leaving out the terrain,
    // trees and grass, whose materials are custom shaders.
    pipeline = new SSAO2RenderingPipeline("ambientOcclusion", scene, { ssaoRatio: 0.5, blurRatio: 0.5 }, cameras, true);
    // The geometry pass skips a sub-mesh it is not ready for - as it does Babylon's own materials
    // that write no depth - so a sub-mesh of an excluded material is "never ready" for it.
    const geometry = scene.geometryBufferRenderer;
    if (geometry && !skipping.has(geometry)) {
      skipping.add(geometry);
      const ready = geometry.isReady.bind(geometry);
      geometry.isReady = (subMesh, useInstances) => {
        const material = subMesh.getMaterial();
        return material && excluded.has(material) ? false : ready(subMesh, useInstances);
      };
    }
    apply();
  }

  function destroy(): void {
    pipeline?.dispose();
    pipeline = null;
  }

  if (settings.enabled) build();

  return {
    setEnabled(on) {
      settings.enabled = on;
      if (on && !pipeline) build();
      else if (!on && pipeline) destroy();
      else return;
      for (const listener of listeners) listener();
    },
    setQuality(quality) {
      settings.quality = quality;
      apply();
    },
    onChange: (listener) => listeners.push(listener),
    setStrength(strength) {
      settings.strength = strength;
      apply();
    },
    setRadius(radius) {
      settings.radius = radius;
      apply();
    },
    dispose: destroy,
  };
}
