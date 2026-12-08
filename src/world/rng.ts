/** Small deterministic PRNG so a numeric seed reproduces the same output every time. */
export function mulberry32(seed: number): () => number {
  let a = seed;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Derives an independent-looking but fully deterministic sub-seed from a root seed and a salt. */
export function deriveSeed(rootSeed: number, salt: number): number {
  return (Math.imul(rootSeed ^ salt, 0x9e3779b9) ^ (rootSeed + salt)) >>> 0;
}

/** A copy of `list` in a random order drawn from `rng` (Fisher-Yates). Never `sort(() => rng() - 0.5)`:
 *  how often and in what order a sort calls its comparator is the engine's own, so the same seed gave
 *  a different order in Node than in Chrome (and the server a different world from the page's). */
export function shuffled<T>(list: readonly T[], rng: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
