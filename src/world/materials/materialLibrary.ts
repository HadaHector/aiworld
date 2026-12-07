import { Color3, Constants, Effect, RawTexture, RawTexture2DArray, ShaderMaterial, StandardMaterial, Texture, type Material, type Scene } from "@babylonjs/core";
import type { TerrainCut } from "../buildings/buildingCollision";
import type { AreaWeight } from "../cells/areaField";
import type { SunLighting } from "../lighting/sunLighting";
import { LIT_SHADING_GLSL, LIT_SHADING_SAMPLERS, LIT_SHADING_UNIFORMS, createLitShading, type LitShading } from "./litShading";
import { MATERIALS_PER_TRIANGLE, createMaterialBlender, type MaterialBlender } from "./materialBlend";
import type { WorldContent } from "../content/worldContent";
import type { BiomeDefinition } from "../biomes/biomeTypes";
import type { MaterialDef } from "./materialTypes";
import { TEXTURE_RESOLUTION, type TextureDef } from "./textureGen";
import { applyColorMatrix, materialMatrix } from "./colorAdjust";
import { WATER_ALPHA, WATER_DEEP_COLOR, WATER_SHALLOW_COLOR, WATER_TINT_FULL_DEPTH } from "../terrain/ocean";
import { bakeMaterialTextures } from "./textureBakePool";
import { filteredTexture, forUpload } from "./textureQuality";

// World units per texture repeat. The terrain shader derives texture coordinates straight from
// world-space position (see VERTEX_SHADER's vUV) rather than each chunk's own 0..1 mesh UV, so
// this has no divisibility constraint against CHUNK_SIZE any more and no per-chunk UV to keep in
// phase - two chunks agree on a shared boundary vertex's texture coordinate because they compute
// it from the literal same world position, not from two independently-built 0..1 UV spaces that
// merely *should* line up. That was the actual fix for the chunk-border seams this replaced: the
// old per-chunk-UV scheme was tileable in theory (integer uScale) but still exposed real seams in
// practice. 25 spreads each material's baked detail - cracks, ripples, leaf clusters - across a
// bigger stretch of ground before it repeats, so the pattern reads as a large-scale surface
// feature instead of an obviously-tiled close-up texture.
//
// 50 rather than 25 now that textures bake at 1024 instead of 256: at 25/256 a tile was 0.098 world
// units per texel, and 50/1024 is 0.049 - so this spends the extra resolution on BOTH a 2x sharper
// surface and a repeat that comes round half as often. Tiling repetition is the main artifact left
// on large flat ground (the seam itself is gone), and it is purely a function of this number, so
// this is the dial to turn if the pattern still reads as a grid.
const TEXTURE_WORLD_TILE_SIZE = 50;

// The close-up pass samples each material again a material's own `detail.scale` times smaller, and
// turned by this much so its repeat does not line up with the main one's; the broad pass samples it
// this many times larger, heavily blurred, so the main texture's 50 m repeat is shaded by a pattern
// that repeats every few hundred metres instead. Neither costs memory: both are the same texture.
const DETAIL_ROTATION = 0.61;
const BROAD_SCALE = 0.137;
const BROAD_ROTATION = -0.93;
const BROAD_STRENGTH = 0.35;

// Height-based blending between a triangle's materials (see the shader's heightShare): how much a
// material's own surface height (0-1, baked into its normal map's alpha) adds to its weight, and
// how far below the strongest a material may be and still show at all. The depth is the softness:
// smaller makes sharper edges where two materials meet.
const HEIGHT_BLEND = 0.8;
const HEIGHT_BLEND_DEPTH = 0.4;

export { MATERIALS_PER_TRIANGLE } from "./materialBlend";

export interface MaterialLibrary {
  /** The single shader material every terrain chunk uses - blends MATERIALS_PER_TRIANGLE materials
   *  per triangle (see terrainMesh.ts), so no MultiMaterial/SubMesh split is needed any more. */
  terrainMaterial: ShaderMaterial;
  /** What a chunk's floating sheet is drawn with (see terrainMesh.ts), and which material indices
   *  float - a chunk needs a sheet only where one of them has a say under the water. */
  floatingMaterial: ShaderMaterial;
  floatingMaterials: ReadonlySet<number>;
  /** Every material's weight at one point, keyed by material index and summing to 1. Every area
   *  with a say there contributes its own base and layers, scaled by that area's share. */
  buildMaterialBlend: (worldX: number, worldZ: number, context: Record<string, number>, areaWeights: AreaWeight[]) => Map<number, number>;
  /** Legacy single-winner resolution (highest-weight layer overall, thresholded) - kept only for
   *  the debug map, which renders one flat color per sample point and has no use for a blend. */
  resolveMaterialIndex: (worldX: number, worldZ: number, context: Record<string, number>, biome: BiomeDefinition) => number;
  /** A representative swatch (the midpoint of its procedural texture's two colors) for a resolved
   *  material index - used by the debug map, which draws to a 2D canvas and has no Babylon
   *  Material/Texture of its own to sample from. */
  getMaterialColor: (materialIndex: number) => Color3;
  /** Every material's average baked colour, by index - what grass roots fade from. */
  averageColors: [number, number, number][];
  /** A biome's own base material's swatch, with no overlay layers evaluated - what the debug
   *  map's coarse World view shows, since resolving overlays isn't worth it at that zoom level. */
  getBiomeBaseColor: (biome: BiomeDefinition) => Color3;
  /** Every material's baked color+roughness and normal-map pixels (RGBA, TEXTURE_RESOLUTION² each),
   *  for the texture browser dev tool - baked again on demand (from the texture cache, usually):
   *  the library keeps no CPU copy of what it uploaded. */
  listMaterialTextures: () => MaterialTexturePreview[];
  /** Stops the terrain fragment shader from sampling the shadow map at all - the companion half of
   *  SunLighting.setShadowsEnabled, which stops the map being rendered into in the first place. */
  setShadowsEnabled: (enabled: boolean) => void;
  /** The material on terrain's shadow-only meshes (see terrainMesh.ts). Never drawn: the shadow
   *  generator uses its own depth shader and only reads render state from it - face culling, and
   *  fill mode, which is why it is not terrainMaterial: switching that to wireframe would otherwise
   *  turn the terrain's shadows into wireframe too. */
  shadowCasterMaterial: Material;
  /** Draws the terrain as wireframe - a debug view for judging mesh density and level of detail. */
  setWireframe: (enabled: boolean) => void;
  /** The holes taken out of the ground - over cellars near the camera - the first MAX_TERRAIN_CUTS
   *  of them. */
  setTerrainCuts: (cuts: TerrainCut[]) => void;
  /** The shared light/shadow/fog feed - other world shaders (grass) register with it to be lit
   *  exactly like the terrain. */
  litShading: LitShading;
  /** Which materials the ground is made of where - also what chunk builds read. */
  blender: MaterialBlender;
}

export interface MaterialTexturePreview {
  id: string;
  name: string;
  bake: () => Promise<{ colorPixels: Uint8Array; normalPixels: Uint8Array }>;
}

// The shininess a material's roughness (0 smooth - 1 matte) maps into, geometrically - so the
// glossy end, a wet stone, is a tight bright glint and the matte end a broad faint sheen - and the
// strength of the lot. The highlight is energy-normalised Blinn-Phong with a Schlick Fresnel term
// (see the fragment shader), so how bright a highlight is follows from how tight it is, and
// looking towards the sun across a glossy surface brings up a sheen. Roughness is a material's
// own business (its texture's `roughness` output): rock faces, wet stone, sand and grass blades
// are glossy, soil and grit matte.
const SPECULAR_MIN_SHININESS = 6.0;
const SPECULAR_MAX_SHININESS = 400.0;
const SPECULAR_INTENSITY = 1.3;
// How much a fully glossy surface's reflectance rises above a plain dielectric's 4%.
const SPECULAR_GLOSS_REFLECTANCE = 0.35;

/** How far above the water plane a floating sheet lies (see vertexShader) - enough that the plane,
 *  drawn after it, never covers it. */
const FLOAT_LIFT = 0.03;

/** The terrain's vertex shader - or, `floating`, a floating sheet's: the same chunk raised flat to
 *  the water's surface, with how deep the water is over the ground beneath. */
function vertexShader(floating: boolean): string {
  return `#version 300 es
precision highp float;

in vec3 position;
in vec3 normal;
in vec4 matIndices;
in vec4 matWeights;

uniform mat4 world;
uniform mat4 view;
uniform mat4 projection;
uniform float tileScale;
uniform float waterLevel;

out vec2 vUV;
out float vDepth;
out vec3 vNormal;
out vec3 vWorldPosition;
// The fragment's position in camera space. Its .z is what picks a shadow cascade (the same
// forward-depth Babylon's own shadow-receiving shaders key cascade selection on, not radial
// distance from the camera) and its length is distance-from-camera for fog - one varying serving
// both, rather than computing either separately in the fragment from vWorldPosition/cameraPosition.
out vec3 vPositionFromCamera;
// Material layer indices for this triangle. Every vertex of a triangle carries the same indices in
// the same order (they are its owner vertex's - see terrainMesh.ts), so flat is not correcting a
// disagreement here; it just avoids interpolating integers that are already identical.
flat out vec4 vMatIndices;
out vec4 vMatWeights;

void main() {
  vec4 worldPosition = world * vec4(position, 1.0);
  vDepth = waterLevel - worldPosition.y;
  ${floating ? `worldPosition.y = waterLevel + ${FLOAT_LIFT.toFixed(3)};` : ""}
  gl_Position = projection * view * worldPosition;
  vNormal = ${floating ? "vec3(0.0, 1.0, 0.0)" : "normalize((world * vec4(normal, 0.0)).xyz)"};
  vWorldPosition = worldPosition.xyz;
  vPositionFromCamera = (view * worldPosition).xyz;
  // Texture coordinates come straight from world-space position, not the mesh's own 0..1 UV - see
  // TEXTURE_WORLD_TILE_SIZE's comment for why (this is what makes chunk boundaries seamless).
  vUV = worldPosition.xz * tileScale;
  vMatIndices = matIndices;
  vMatWeights = matWeights;
}
`;
}

// The vec4 components the fragment shader actually samples - one per blended material.
const materialSlots = ["x", "y", "z", "w"].slice(0, MATERIALS_PER_TRIANGLE);

/**
 * Texels per material in the material table (see materialTable): its texture layer and detail, its
 * texture's average colour, and the three columns of its colour matrix.
 */
const TABLE_WIDTH = 5;

/** How many holes the ground can have taken out of it at once (see setTerrainCuts). */
export const MAX_TERRAIN_CUTS = 8;

// What a cut is lives with the buildings' collision, which the simulation needs without Babylon.
export type { TerrainCut };

/** Takes holes out of the ground drawn with these materials - the first MAX_TERRAIN_CUTS of them. */
export function applyTerrainCuts(materials: ShaderMaterial[], cuts: TerrainCut[]): void {
  const a = new Array<number>(MAX_TERRAIN_CUTS * 4).fill(0);
  const b = new Array<number>(MAX_TERRAIN_CUTS * 4).fill(0);
  const used = cuts.slice(0, MAX_TERRAIN_CUTS);
  used.forEach((cut, i) => {
    a.splice(i * 4, 4, cut.x, cut.z, cut.ux, cut.uz);
    b.splice(i * 4, 4, cut.halfWidth, cut.halfDepth, 0, 0);
  });
  for (const material of materials) {
    material.setArray4("cutA", a);
    material.setArray4("cutB", b);
    material.setInt("cutCount", used.length);
  }
}

const FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp sampler2DArray;
${LIT_SHADING_GLSL}

in vec2 vUV;
in vec3 vNormal;
in vec3 vWorldPosition;
in vec3 vPositionFromCamera;
in float vDepth;
flat in vec4 vMatIndices;
in vec4 vMatWeights;

uniform sampler2DArray materialAtlas;
uniform sampler2DArray normalAtlas;
uniform float waterLevel;
// Holes in the ground over buildings' cellars, so they can be seen into and walked in: each a
// rectangle - its middle (x, z) and the direction its width runs (x, z) in cutA, half its width and
// depth in cutB - taken out of the ground.
uniform vec4 cutA[${MAX_TERRAIN_CUTS}];
uniform vec4 cutB[${MAX_TERRAIN_CUTS}];
uniform int cutCount;
uniform float specularMinShininess;
uniform float specularMaxShininess;
uniform float specularIntensity;
// One row per material, ${TABLE_WIDTH} texels: (texture layer, detail scale, detail strength, uv
// scale), the texture's own average colour and whether it floats, then the colour matrix's three columns. A texture rather than
// uniform arrays so the number of materials is not capped by how many uniforms a GPU has.
uniform highp sampler2D materialTable;

out vec4 outColor;

const mat2 DETAIL_TURN = mat2(${Math.cos(DETAIL_ROTATION).toFixed(5)}, ${Math.sin(DETAIL_ROTATION).toFixed(5)}, ${(-Math.sin(DETAIL_ROTATION)).toFixed(5)}, ${Math.cos(DETAIL_ROTATION).toFixed(5)});
const mat2 BROAD_TURN = mat2(${Math.cos(BROAD_ROTATION).toFixed(5)}, ${Math.sin(BROAD_ROTATION).toFixed(5)}, ${(-Math.sin(BROAD_ROTATION)).toFixed(5)}, ${Math.cos(BROAD_ROTATION).toFixed(5)});

float luma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

/**
 * One material at this pixel. Its texture three times over: as authored; again at the material's
 * detail scale, whose light and dark (relative to the material's average) deepen the authored
 * colour and whose bumps add to the authored ones - so a 1 m feature of the texture turns up again
 * as 14 cm grain; and once more hugely enlarged and blurred, for slow patches of lighter and darker
 * ground that do not repeat with the 50 m tile. Far off, the close-up sample reaches its smallest
 * mip, which is the average colour, and so fades out by itself.
 *
 * Then recoloured by the material's colour matrix (colorAdjust.ts) - the last step, so the detail
 * passes compare the texture with its own average as baked, whatever the material makes of it.
 */
void sampleMaterial(float material, out vec4 color, out vec3 tilt, out float height, out float floats) {
  int index = int(material + 0.5);
  vec4 entry = texelFetch(materialTable, ivec2(0, index), 0);
  float layer = entry.x;
  vec2 detail = entry.yz;
  // Laid uvScale times smaller than the usual tile (MaterialDef.uvScale).
  vec2 uv = vUV * entry.w;
  vec4 average = texelFetch(materialTable, ivec2(1, index), 0);
  float mean = max(luma(average.rgb), 0.03);
  floats = average.w;
  mat3 adjust = mat3(
    texelFetch(materialTable, ivec2(2, index), 0).rgb,
    texelFetch(materialTable, ivec2(3, index), 0).rgb,
    texelFetch(materialTable, ivec2(4, index), 0).rgb
  );

  vec4 base = texture(materialAtlas, vec3(uv, layer));
  vec4 baseNormal = texture(normalAtlas, vec3(uv, layer));

  vec2 fineUV = DETAIL_TURN * uv * detail.x;
  vec3 fine = texture(materialAtlas, vec3(fineUV, layer)).rgb;
  vec3 fineNormal = texture(normalAtlas, vec3(fineUV, layer)).rgb * 2.0 - 1.0;
  float fineShade = mix(1.0, clamp(luma(fine) / mean, 0.35, 1.9), detail.y);

  vec3 broad = texture(materialAtlas, vec3(BROAD_TURN * vUV * ${BROAD_SCALE.toFixed(4)}, layer), 4.0).rgb;
  float broadShade = mix(1.0, clamp(luma(broad) / mean, 0.5, 1.6), ${BROAD_STRENGTH.toFixed(3)});

  color = vec4(max(adjust * (base.rgb * fineShade * broadShade), 0.0), base.a);
  // The close-up normal is in its own turned texture space; turned back, its tilt adds to the
  // authored one's.
  vec3 authored = baseNormal.rgb * 2.0 - 1.0;
  tilt = vec3(authored.xy + (transpose(DETAIL_TURN) * fineNormal.xy) * detail.y, authored.z);
  height = baseNormal.a;
}

/**
 * How much of the pixel a material gets: its weight, raised by how high its own surface stands
 * here, and only materials within HEIGHT_BLEND_DEPTH of the highest take part. So where two meet,
 * the one standing proud wins its high points first - pebbles come through the sand before the
 * sand gives way, leaves lie on the grass rather than fading into it, snow fills the rock's
 * hollows first - instead of the two cross-fading into a smear. A material's height counts for
 * less as its weight falls to nothing, so one that is not really here never shows through.
 */
float heightShare(float weight, float height) {
  return weight + height * ${HEIGHT_BLEND.toFixed(3)} * min(1.0, weight * 6.0);
}

void main() {
  for (int i = 0; i < ${MAX_TERRAIN_CUTS}; i++) {
    if (i >= cutCount) break;
    vec2 d = vWorldPosition.xz - cutA[i].xy;
    vec2 u = cutA[i].zw;
    if (abs(dot(d, u)) < cutB[i].x && abs(d.x * -u.y + d.y * u.x) < cutB[i].y) discard;
  }
  vec3 n = normalize(vNormal);

  // A floating material is not part of the bed: it is drawn on the water's surface instead.
  ${materialSlots.map((c, i) => `vec4 color${i}; vec3 tilt${i}; float height${i}; float floats${i};
  sampleMaterial(vMatIndices.${c}, color${i}, tilt${i}, height${i}, floats${i});
  float share${i} = heightShare(vMatWeights.${c} * (1.0 - floats${i}), height${i});`).join("\n  ")}
  float lowest = max(${materialSlots.map((_, i) => `share${i}`).reduce((a, b) => `max(${a}, ${b})`)}, 0.0) - ${HEIGHT_BLEND_DEPTH.toFixed(3)};
  ${materialSlots.map((_, i) => `float blend${i} = max(share${i} - lowest, 0.0);`).join("\n  ")}
  // Never nothing - a floating mat with no bed under it in the blend still divides by something.
  float total = max(${materialSlots.map((_, i) => `blend${i}`).join(" + ")}, 1e-4);
  vec4 albedo = (${materialSlots.map((_, i) => `color${i} * blend${i}`).join(" + ")}) / total;
  vec3 tangentNormal = normalize(${materialSlots.map((_, i) => `tilt${i} * blend${i}`).join(" + ")});

  // The texture's axes on the surface: vUV is world x and z scaled (see the vertex shader), so u runs
  // along world x and v along world z, each laid onto the surface. Not the usual screen-space
  // derivative frame (dFdx of the world position): tens of kilometres out a float holds a position
  // only to millimetres, as fine as the step between two pixels up close, so that frame came out
  // of rounding - a different tilt for every 2x2 block of pixels, a crawling dither wherever the
  // bumps lean far over (the side of a cobble).
  vec3 tangent = normalize(vec3(1.0, 0.0, 0.0) - n * n.x);
  vec3 bitangent = normalize(vec3(0.0, 0.0, 1.0) - n * n.z);
  mat3 tbn = mat3(tangent, bitangent, n);
  vec3 worldNormal = normalize(tbn * tangentNormal);

  vec3 lightDir = normalize(lightDirection);
  // Plain Lambert: a face turned from the sun gets none of it, and the ambient below fills it - not
  // a wrapped half-Lambert, which halved every difference in light between two slopes.
  float ndl = max(dot(worldNormal, lightDir), 0.0);
  float diffuse = ndl * lightIntensity;

  float roughness = albedo.a;
  float gloss = 1.0 - roughness;
  vec3 viewDir = normalize(cameraPosition - vWorldPosition);
  vec3 halfVec = normalize(viewDir + lightDir);
  float ndh = max(dot(worldNormal, halfVec), 0.0);
  float shininess = exp2(mix(log2(specularMaxShininess), log2(specularMinShininess), roughness));
  // Normalised, so a tighter highlight is a brighter one rather than the same light in less area.
  float normalisation = (shininess + 8.0) / 25.13;
  // Schlick Fresnel, rising towards grazing - scaled by gloss, because a matte surface's own
  // roughness shadows the grazing light a glossy one reflects. The base reflectance is not a plain
  // dielectric's 4% but rises with gloss, to about a third on a wet stone: artistic, a sheen of
  // wax on a leaf or of water on a pebble, since at 4% nothing at this scale would ever glint.
  float reflectance = 0.04 + ${SPECULAR_GLOSS_REFLECTANCE.toFixed(3)} * gloss * gloss;
  float fresnel = reflectance + (1.0 - reflectance) * pow(1.0 - max(dot(viewDir, halfVec), 0.0), 5.0) * gloss * gloss;
  float facing = max(dot(worldNormal, lightDir), 0.0);
  float specular = normalisation * pow(ndh, shininess) * fresnel * facing * specularIntensity;

  // Shadow darkens the light itself, not the surface it lands on - a shadowed patch of sand is
  // still sand, just lit by the sky rather than the sun, which is what SHADOW_DARKNESS's floor is
  // standing in for (see computeShadow).
  // Biased along the mesh's own normal, not the bumped one: a bump tilted far over (the side of a
  // domed cobble) pushed the lookup sideways into the ground, into its own shadow - a dither like
  // z-fighting that crawled as the cascades followed the camera.
  float shadow = computeShadow(vWorldPosition, n, vPositionFromCamera.z);
  // Ambient is not shadowed - it is sky-fill, not a beam the sun caster could block, and reaches a
  // shadowed patch exactly as it reaches a lit one. Without this, night terrain (a dim moon,
  // frequently in the 0-intensity instant right at moonrise/moonset) would read as pure black,
  // since - unlike trees and ocean's StandardMaterial, which pick up the scene's HemisphericLight
  // automatically - this shader has no light of its own besides lightColor/lightIntensity.
  vec3 ambient = albedo.rgb * (ambientColor * ambientIntensity + dynamicLight(vWorldPosition, n, 0.0, false));
  vec3 lit = albedo.rgb * diffuse * lightColor * shadow + vec3(specular) * lightColor * lightIntensity * shadow + ambient;

  // The water's body colour, painted onto ground below the waterline rather than by the water plane
  // (which can't know how deep the water under a pixel is - see ocean.ts's WATER_ALPHA). Ramps from
  // nothing at the shoreline to full strength at WATER_TINT_FULL_DEPTH, so the edge of the water
  // fades out instead of ending in a hard line.
  float waterDepth = waterLevel - vWorldPosition.y;
  if (waterDepth > 0.0) {
    float sunUp = max(normalize(lightDirection).y, 0.0);
    vec3 waterBody = mix(vec3(${WATER_DEEP_COLOR.map((c) => c.toFixed(3)).join(", ")}), vec3(${WATER_SHALLOW_COLOR.map((c) => c.toFixed(3)).join(", ")}), 0.4 + 0.3 * sunUp);
    vec3 waterLit = waterBody * (ambientColor * ambientIntensity + lightColor * lightIntensity * sunUp * 0.7);
    lit = mix(lit, waterLit, ${WATER_ALPHA.toFixed(3)} * clamp(waterDepth / ${WATER_TINT_FULL_DEPTH.toFixed(3)}, 0.0, 1.0));
  }

  vec3 finalColor = applyFog(lit, length(vPositionFromCamera));
  outColor = vec4(finalColor, 1.0);
}
`;

/** How ragged a floating mat's edge is: its texture's own height pushes its cover up or down by up
 *  to half this, so a mat thins out through its own gaps rather than fading. */
const FLOAT_RAGGEDNESS = 0.9;

/**
 * A floating sheet's fragment shader: the terrain's, down to its main - only the floating materials
 * of the blend drawn, their weight how much of the surface they cover, cut out (not blended, so the
 * sheet sorts and shadows as an opaque surface) where the cover, raised or lowered by the texture's
 * own height, falls short of half. Lit flat, facing up, a matte surface with a little sheen; nothing
 * where the ground stands above the water.
 */
const FLOATING_FRAGMENT_SHADER =
  FRAGMENT_SHADER.slice(0, FRAGMENT_SHADER.indexOf("void main() {")) +
  `void main() {
  if (vDepth <= 0.0) discard;
  ${materialSlots.map((c, i) => `vec4 color${i}; vec3 tilt${i}; float height${i}; float floats${i};
  sampleMaterial(vMatIndices.${c}, color${i}, tilt${i}, height${i}, floats${i});
  float cover${i} = vMatWeights.${c} * floats${i};`).join("\n  ")}
  float cover = ${materialSlots.map((_, i) => `cover${i}`).join(" + ")};
  if (cover < 0.001) discard;
  float height = (${materialSlots.map((_, i) => `height${i} * cover${i}`).join(" + ")}) / cover;
  if (cover + (height - 0.5) * ${FLOAT_RAGGEDNESS.toFixed(3)} < 0.5) discard;
  vec4 albedo = (${materialSlots.map((_, i) => `color${i} * cover${i}`).join(" + ")}) / cover;
  vec3 tangentNormal = normalize(${materialSlots.map((_, i) => `tilt${i} * cover${i}`).join(" + ")});
  vec3 n = vec3(0.0, 1.0, 0.0);
  // The texture's u runs along world x and v along world z, its z up.
  vec3 worldNormal = normalize(vec3(tangentNormal.x, tangentNormal.z, tangentNormal.y));

  vec3 lightDir = normalize(lightDirection);
  float diffuse = max(dot(worldNormal, lightDir), 0.0) * lightIntensity;
  vec3 viewDir = normalize(cameraPosition - vWorldPosition);
  float gloss = 1.0 - albedo.a;
  float specular = pow(max(dot(worldNormal, normalize(viewDir + lightDir)), 0.0), 60.0) * gloss * 0.6 * max(lightDir.y, 0.0);
  float shadow = computeShadow(vWorldPosition, n, vPositionFromCamera.z);
  vec3 lit = albedo.rgb * diffuse * lightColor * shadow + vec3(specular) * lightColor * lightIntensity * shadow + albedo.rgb * (ambientColor * ambientIntensity + dynamicLight(vWorldPosition, n, 0.0, false));
  outColor = vec4(applyFog(lit, length(vPositionFromCamera)), 1.0);
}
`;

/** Baked terrain textures: colour+roughness and normal+height pixels, TEXTURE_RESOLUTION² RGBA a
 *  layer, and each layer's own average colour - one layer per distinct texture (terrainTextureLayers). */
export interface TerrainTextures {
  colorBuffer: Uint8Array;
  normalBuffer: Uint8Array;
  layerAverages: [number, number, number][];
}

/** A terrain shader for a list of materials, their textures baked and packed - what the world's
 *  material library is built on, and what the workbench draws a single material with. */
export interface TerrainMaterial {
  terrainMaterial: ShaderMaterial;
  /** The same materials drawn as a floating sheet - only those that float (MaterialDef.floats). */
  floatingMaterial: ShaderMaterial;
  litShading: LitShading;
  /** Every material's average colour as drawn - its texture's average through its colour
   *  adjustment - by material index. */
  averageColors: [number, number, number][];
  textures: TerrainTextures;
  /** Every material's layer in `textures`, by material index. */
  layerOf: number[];
}

/**
 * The textures `materialDefs` draw, one per distinct textureId in first-use order, and which of
 * them each material draws - materials that borrow a texture (textureFrom) share its layer, so a
 * texture is baked, cached and uploaded once however many materials recolour it.
 */
export function terrainTextureLayers(materialDefs: MaterialDef[]): { layerOf: number[]; layers: { id: string; texture: TextureDef }[] } {
  const layerById = new Map<string, number>();
  const layers: { id: string; texture: TextureDef }[] = [];
  const layerOf = materialDefs.map((def) => {
    let layer = layerById.get(def.textureId);
    if (layer === undefined) {
      layer = layers.length;
      layerById.set(def.textureId, layer);
      layers.push({ id: def.textureId, texture: def.texture });
    }
    return layer;
  });
  return { layerOf, layers };
}

/** The textures `materialDefs` draw (terrainTextureLayers), as createTerrainMaterial uploads them. */
export async function bakeTerrainTextures(
  seed: number,
  materialDefs: MaterialDef[],
  onProgress?: (done: number, total: number) => void,
): Promise<TerrainTextures> {
  const { layers } = terrainTextureLayers(materialDefs);
  const colorBuffer = new Uint8Array(TEXTURE_RESOLUTION * TEXTURE_RESOLUTION * 4 * layers.length);
  const normalBuffer = new Uint8Array(TEXTURE_RESOLUTION * TEXTURE_RESOLUTION * 4 * layers.length);

  // Baked across a worker pool - this is by far the most expensive part of starting a world, and
  // textures are fully independent of one another, so it parallelises exactly (see
  // textureBakePool.ts). The averaged swatch colors come back with each result: they are averaged
  // from the actual baked pixels rather than re-derived from a texture's declared colors, since how
  // much of the bake each part of a pipeline covers is not knowable from the definition alone.
  const { averageColors } = await bakeMaterialTextures(layers, seed, colorBuffer, normalBuffer, onProgress);
  return { colorBuffer, normalBuffer, layerAverages: averageColors };
}

/**
 * Bakes `materialDefs`' procedural textures (packed as layers of one array texture each for colour
 * and normals, so the terrain shader can blend any of them through a single sampler) and builds
 * the terrain shader over them, lit by `sunLighting`. A mesh drawn with it names its materials by
 * index into `materialDefs` (its matIndices/matWeights attributes - see terrainMesh.ts); the
 * material table maps each index to its layer, detail and colour adjustment.
 *
 * `prebaked` skips the bake with textures already baked from exactly these definitions and seed -
 * the workbench keeps its bakes, so previewing again does not bake an unchanged material again.
 */
export async function createTerrainMaterial(
  scene: Scene,
  seed: number,
  materialDefs: MaterialDef[],
  sunLighting: SunLighting,
  onProgress?: (done: number, total: number) => void,
  prebaked?: TerrainTextures,
): Promise<TerrainMaterial> {
  const { layerOf, layers } = terrainTextureLayers(materialDefs);
  const textures = prebaked ?? (await bakeTerrainTextures(seed, materialDefs, onProgress));

  // At the player's texture quality (textureQuality.ts): halved as it goes up, at Low.
  const colorUpload = forUpload(textures.colorBuffer, TEXTURE_RESOLUTION, layers.length, false);
  const normalUpload = forUpload(textures.normalBuffer, TEXTURE_RESOLUTION, layers.length, true);
  const materialAtlas = filteredTexture(RawTexture2DArray.CreateRGBATexture(colorUpload.texels, colorUpload.size, colorUpload.size, layers.length, scene, true, false));
  materialAtlas.name = "terrainColors";
  materialAtlas.wrapU = Texture.WRAP_ADDRESSMODE;
  materialAtlas.wrapV = Texture.WRAP_ADDRESSMODE;

  const normalAtlas = filteredTexture(RawTexture2DArray.CreateRGBATexture(normalUpload.texels, normalUpload.size, normalUpload.size, layers.length, scene, true, false));
  normalAtlas.name = "terrainNormals";
  normalAtlas.wrapU = Texture.WRAP_ADDRESSMODE;
  normalAtlas.wrapV = Texture.WRAP_ADDRESSMODE;

  const matrices = materialDefs.map(materialMatrix);
  const averageColors = materialDefs.map((_, i) => applyColorMatrix(matrices[i], textures.layerAverages[layerOf[i]]));

  const table = new Float32Array(materialDefs.length * TABLE_WIDTH * 4);
  materialDefs.forEach((def, i) => {
    const row = i * TABLE_WIDTH * 4;
    table.set([layerOf[i], def.detail.scale, def.detail.strength, def.uvScale], row);
    table.set([...textures.layerAverages[layerOf[i]], def.floats ? 1 : 0], row + 4);
    const m = matrices[i];
    for (let column = 0; column < 3; column++) table.set([m[column], m[3 + column], m[6 + column], 0], row + 8 + column * 4);
  });
  const materialTable = new RawTexture(
    table,
    TABLE_WIDTH,
    materialDefs.length,
    Constants.TEXTUREFORMAT_RGBA,
    scene,
    false,
    false,
    Constants.TEXTURE_NEAREST_SAMPLINGMODE,
    Constants.TEXTURETYPE_FLOAT,
  );
  materialTable.name = "terrainMaterialTable";

  Effect.ShadersStore["terrainBlendVertexShader"] = vertexShader(false);
  Effect.ShadersStore["terrainBlendFragmentShader"] = FRAGMENT_SHADER;
  Effect.ShadersStore["terrainFloatingVertexShader"] = vertexShader(true);
  Effect.ShadersStore["terrainFloatingFragmentShader"] = FLOATING_FRAGMENT_SHADER;

  const litShading = createLitShading(scene, sunLighting);
  const make = (name: string): ShaderMaterial => {
    const material = new ShaderMaterial(name, scene, name, {
      attributes: ["position", "normal", "matIndices", "matWeights"],
      uniforms: [
        "world",
        "view",
        "projection",
        "tileScale",
        "waterLevel",
        "cutA",
        "cutB",
        "cutCount",
        "specularMinShininess",
        "specularMaxShininess",
        "specularIntensity",
        ...LIT_SHADING_UNIFORMS,
      ],
      samplers: ["materialAtlas", "normalAtlas", "materialTable", ...LIT_SHADING_SAMPLERS],
    });
    material.setTexture("materialAtlas", materialAtlas);
    material.setTexture("normalAtlas", normalAtlas);
    material.setTexture("materialTable", materialTable);
    material.setFloat("tileScale", 1 / TEXTURE_WORLD_TILE_SIZE);
    // Set by ocean.ts once the water exists; until then, nothing is underwater.
    material.setFloat("waterLevel", -1e6);
    material.setFloat("specularMinShininess", SPECULAR_MIN_SHININESS);
    material.setFloat("specularMaxShininess", SPECULAR_MAX_SHININESS);
    material.setFloat("specularIntensity", SPECULAR_INTENSITY);
    material.setInt("cutCount", 0);
    material.setArray4("cutA", new Array(MAX_TERRAIN_CUTS * 4).fill(0));
    material.setArray4("cutB", new Array(MAX_TERRAIN_CUTS * 4).fill(0));
    material.backFaceCulling = true;
    litShading.register(material);
    return material;
  };
  const terrainMaterial = make("terrainBlend");
  const floatingMaterial = make("terrainFloating");

  return { terrainMaterial, floatingMaterial, litShading, averageColors, textures, layerOf };
}

/** Builds every ground material's procedural texture once per world (see createTerrainMaterial),
 *  and compiles every material layer's weight pipeline once (reusing the exact same pipeline engine
 *  height pipelines use - see pipeline/pipelineCompiler.ts). Several layers - or a layer and a
 *  biome's own base - may resolve to the same MaterialDef (e.g. the two snow layers), so materials
 *  are deduplicated by id before building texture layers. */
export async function createMaterialLibrary(
  scene: Scene,
  seed: number,
  content: WorldContent,
  /** The world's areas' own rolls of their biomes (TerrainWorld.areaBiomes) - each gets its ground. */
  areaBiomes: readonly BiomeDefinition[],
  sunLighting: SunLighting,
  onProgress?: (done: number, total: number) => void,
): Promise<MaterialLibrary> {
  const blender = createMaterialBlender(seed, content, areaBiomes);
  const { materialDefs, defaultIndex, buildMaterialBlend, resolveMaterialIndex } = blender;
  const { terrainMaterial, floatingMaterial, litShading, averageColors } = await createTerrainMaterial(scene, seed, materialDefs, sunLighting, onProgress);
  const materialColors: Color3[] = averageColors.map(([r, g, b]) => new Color3(r, g, b));

  function getMaterialColor(materialIndex: number): Color3 {
    return materialColors[materialIndex] ?? materialColors[defaultIndex];
  }

  function getBiomeBaseColor(biome: BiomeDefinition): Color3 {
    return getMaterialColor(blender.biomeBaseIndex(biome));
  }

  // The texture as baked - a material that borrows another's shows that one, unadjusted. Its
  // pixels are not kept once uploaded (several hundred MB for the full world), so a preview bakes
  // its one texture again, which the texture cache usually answers.
  const texturePreviews: MaterialTexturePreview[] = materialDefs.map((def) => ({
    id: def.id,
    name: def.textureId === def.id ? def.name : `${def.name} (${def.textureId}'s texture)`,
    bake: async () => {
      const { colorBuffer, normalBuffer } = await bakeTerrainTextures(seed, [def]);
      return { colorPixels: colorBuffer, normalPixels: normalBuffer };
    },
  }));

  function listMaterialTextures(): MaterialTexturePreview[] {
    return texturePreviews;
  }

  function setShadowsEnabled(enabled: boolean): void {
    litShading.setShadowsEnabled(enabled);
  }

  const shadowCasterMaterial = new StandardMaterial("terrainShadowCaster", scene);

  function setTerrainCuts(cuts: TerrainCut[]): void {
    applyTerrainCuts([terrainMaterial, floatingMaterial], cuts);
  }

  function setWireframe(enabled: boolean): void {
    terrainMaterial.wireframe = enabled;
    floatingMaterial.wireframe = enabled;
  }

  const floatingMaterials = new Set(materialDefs.flatMap((def, i) => (def.floats ? [i] : [])));

  return {
    terrainMaterial,
    floatingMaterial,
    floatingMaterials,
    litShading,
    blender,
    buildMaterialBlend,
    resolveMaterialIndex,
    getMaterialColor,
    averageColors,
    getBiomeBaseColor,
    listMaterialTextures,
    setShadowsEnabled,
    shadowCasterMaterial,
    setWireframe,
    setTerrainCuts,
  };
}
