// Seeded randomness. Everything the world is made of comes from these functions, so the same seed
// always builds the same two isles, the same shard nooks and the same ore veins.
// v2 adds randRange, the helper the prop scatterers use so their radii and heights read as ranges.
// v3's glowfruit uses the same generators, so the same seed hangs the same fruit on the same trees.

export function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Stable [0,1) hash of three integers plus a salt, used for block tints and prop placement.
export function hash3(x, y, z, salt = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647) ^ Math.imul(salt | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function lattice(x, z, seed) {
  const n = Math.imul(x | 0, 1619) ^ Math.imul(z | 0, 31337) ^ Math.imul(seed | 0, 6971);
  let h = Math.imul(n ^ (n >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const fade = (t) => t * t * (3 - 2 * t);

// Smooth value noise in the unit square, 0..1.
export function noise2(x, z, seed = 0) {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = fade(x - xi);
  const zf = fade(z - zi);
  const a = lattice(xi, zi, seed);
  const b = lattice(xi + 1, zi, seed);
  const c = lattice(xi, zi + 1, seed);
  const d = lattice(xi + 1, zi + 1, seed);
  const top = a + (b - a) * xf;
  const bot = c + (d - c) * xf;
  return top + (bot - top) * zf;
}

// Fractal (layered) noise, 0..1, for hills and island outlines.
export function fbm2(x, z, seed = 0, octaves = 3) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let fx = x;
  let fz = z;
  for (let i = 0; i < octaves; i++) {
    sum += noise2(fx, fz, seed + i * 7919) * amp;
    norm += amp;
    amp *= 0.5;
    fx *= 2.03;
    fz *= 1.97;
  }
  return sum / norm;
}

// A uniform value in [lo, hi) from a generator this module made.
export function randRange(rng, lo, hi) {
  return lo + rng() * (hi - lo);
}

export function pick(rng, list) {
  return list[Math.floor(rng() * list.length) % list.length];
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}
