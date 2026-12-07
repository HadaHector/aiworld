import type { BaseTexture } from "@babylonjs/core";

/**
 * The player's texture options (SCALABILITY.md): quality and filtering.
 *
 * Quality: every material is still baked at TEXTURE_RESOLUTION (so the bake cache stays one set of
 * keys), and at Low each texture is halved as it goes to the GPU - a quarter of the graphics memory.
 * Read when a texture is made, so it takes effect when a world is next built.
 *
 * Filtering: the anisotropy of every texture seen at a slant (ground, buildings, bark, leaves), which
 * the textures register here as they are made; changing it changes them all at once.
 */

/** 1 uploads textures at their baked size, 2 at half. */
let divisor = 1;
let anisotropy = 8;
const filtered = new Set<BaseTexture>();

export function setTextureQuality(quality: "low" | "medium" | "high"): void {
  divisor = quality === "low" ? 2 : 1;
}

/** The size a texture baked at `baked` px goes to the GPU at. */
export function uploadSize(baked: number): number {
  return Math.max(1, Math.floor(baked / divisor));
}

/**
 * The texels of `layers` square RGBA layers of `from` px, laid one after another, at the upload size;
 * the same array when it is the baked size. Normal maps are averaged as vectors and renormalised.
 */
export function forUpload(texels: Uint8Array, from: number, layers: number, normal: boolean): { texels: Uint8Array; size: number } {
  const size = uploadSize(from);
  if (size === from) return { texels, size };
  const layerBytes = from * from * 4;
  const out = new Uint8Array(size * size * 4 * layers);
  for (let layer = 0; layer < layers; layer++) {
    out.set(shrinkTexels(texels.subarray(layer * layerBytes, (layer + 1) * layerBytes), from, size, normal), layer * size * size * 4);
  }
  return { texels: out, size };
}

/** Registers a texture for the filtering option, setting it now; dropped when it is disposed. */
export function filteredTexture<T extends BaseTexture>(texture: T): T {
  texture.anisotropicFilteringLevel = anisotropy;
  filtered.add(texture);
  texture.onDisposeObservable.addOnce(() => filtered.delete(texture));
  return texture;
}

/** 1 is plain trilinear filtering; 4, 8 or 16 anisotropic. */
export function setTextureFiltering(level: number): void {
  anisotropy = level;
  for (const texture of filtered) texture.anisotropicFilteringLevel = level;
}

/** Box-filters a square RGBA texture down to `to` px (a whole fraction of `from`). */
export function shrinkTexels(texels: Uint8Array, from: number, to: number, normal: boolean): Uint8Array {
  if (to >= from) return texels.slice();
  const step = from / to;
  const out = new Uint8Array(to * to * 4);
  for (let y = 0; y < to; y++) {
    for (let x = 0; x < to; x++) {
      let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
      let v0 = 0, v1 = 0, v2 = 0;
      for (let dy = 0; dy < step; dy++) {
        const row = (y * step + dy) * from;
        for (let dx = 0; dx < step; dx++) {
          const i = (row + x * step + dx) * 4;
          s0 += texels[i];
          s1 += texels[i + 1];
          s2 += texels[i + 2];
          s3 += texels[i + 3];
          if (normal) {
            const nx = texels[i] / 127.5 - 1;
            const ny = texels[i + 1] / 127.5 - 1;
            v0 += nx;
            v1 += ny;
            v2 += Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
          }
        }
      }
      const n = step * step;
      const o = (y * to + x) * 4;
      if (normal) {
        const length = Math.hypot(v0, v1, v2) || 1;
        out[o] = Math.round((v0 / length + 1) * 127.5);
        out[o + 1] = Math.round((v1 / length + 1) * 127.5);
        out[o + 2] = Math.round(s2 / n);
      } else {
        out[o] = Math.round(s0 / n);
        out[o + 1] = Math.round(s1 / n);
        out[o + 2] = Math.round(s2 / n);
      }
      out[o + 3] = Math.round(s3 / n);
    }
  }
  return out;
}
