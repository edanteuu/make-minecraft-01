// The world of Upfall Isles: one seeded 80 x 64 x 80 voxel volume holding two islands that face each
// other across a sky gap. The lower island is a normal green-topped isle; the upper island is the
// inverted one, its flat underside a walkable ceiling once gravity is turned around. Also placed here:
// the camp and its beacon, the two turnpads, the shard nooks, the cave and the ore veins.
import { CONFIG } from './config.js';
import { B } from './blocks.js';
import { hash3, fbm2 } from './random.js';

export class World {
  constructor(seed) {
    this.seed = seed | 0;
    this.sx = CONFIG.world.x;
    this.sy = CONFIG.world.y;
    this.sz = CONFIG.world.z;
    this.data = new Uint8Array(this.sx * this.sy * this.sz);
    this.shards = [];
    this.pads = [];
    this.camp = { x: 0, y: 0, z: 0 };
    this.beacon = { x: 0, y: 0, z: 0 };
    this.spawn = { x: 0, y: 0, z: 0, yaw: 0 };
    this.generate();
    this.initial = this.data.slice();
  }

  idx(x, y, z) {
    return (y * this.sz + z) * this.sx + x;
  }

  inside(x, y, z) {
    return x >= 0 && y >= 0 && z >= 0 && x < this.sx && y < this.sy && z < this.sz;
  }

  get(x, y, z) {
    if (!this.inside(x, y, z)) return 0;
    return this.data[this.idx(x, y, z)];
  }

  set(x, y, z, id) {
    if (!this.inside(x, y, z)) return;
    this.data[this.idx(x, y, z)] = id;
  }

  solidAt(x, y, z) {
    const id = this.get(x, y, z);
    if (!id) return false;
    return id !== B.SKYGLASS;
  }

  // Highest solid block of a column, or -1.
  columnTop(x, z) {
    for (let y = this.sy - 1; y >= 0; y--) {
      if (this.solidAt(x, y, z)) return y;
    }
    return -1;
  }

  // Highest solid block below the sky gap: the surface of the green lower isle, not the crown of the
  // inverted one overhead. Everything built at ground level uses this probe.
  lowerTop(x, z) {
    for (let y = CONFIG.upperUndersideY - 6; y >= 0; y--) {
      if (this.solidAt(x, y, z)) return y;
    }
    return -1;
  }

  generate() {
    this.buildLowerIsland();
    this.buildUpperIsland();
    this.carveCave();
    this.seedOres();
    this.buildCamp();
    this.placeShards();
    this.placePads();
  }

  // ---- the island you start on: green top, deep underside tapering to a point --------------------
  buildLowerIsland() {
    const { sx, sz } = this;
    const cx = sx / 2;
    const cz = sz / 2;
    const R = CONFIG.lowerRadius;
    for (let x = 0; x < sx; x++) {
      for (let z = 0; z < sz; z++) {
        const dx = x + 0.5 - cx;
        const dz = z + 0.5 - cz;
        const d = Math.hypot(dx, dz);
        const ang = Math.atan2(dz, dx);
        const wobble = 1 + 0.15 * Math.sin(ang * 3 + 1.7) + 0.09 * Math.sin(ang * 5 - 0.6) + 0.055 * Math.sin(ang * 8 + 2.1);
        const r = R * wobble * (0.93 + 0.1 * fbm2(x * 0.055, z * 0.055, this.seed + 11, 2));
        if (d > r) continue;
        const t = Math.min(1, d / r);
        const hills = fbm2(x * 0.062, z * 0.062, this.seed + 1, 4);
        const ridge = Math.pow(1 - t, 1.4);
        const surface = Math.round(CONFIG.lowerSurfaceY + (hills - 0.5) * 5.4 + ridge * 1.8);
        const bottom = Math.round(surface - (4 + CONFIG.lowerDepth * (1 - t * t)));
        for (let y = Math.max(1, bottom); y <= surface; y++) {
          let id = B.SLATE;
          if (y === surface) id = B.MOSS;
          else if (y > surface - 3) id = B.SOIL;
          if (y < bottom + 2) id = B.CHALK;
          this.set(x, y, z, id);
        }
      }
    }
  }

  // ---- the inverted island overhead: flat walkable underside, thick green crown above ------------
  buildUpperIsland() {
    const { sx, sz } = this;
    const cx = sx / 2;
    const cz = sz / 2;
    const R = CONFIG.upperRadius;
    for (let x = 0; x < sx; x++) {
      for (let z = 0; z < sz; z++) {
        const dx = x + 0.5 - cx;
        const dz = z + 0.5 - cz;
        const d = Math.hypot(dx, dz);
        const ang = Math.atan2(dz, dx);
        const wobble = 1 + 0.13 * Math.sin(ang * 4 - 1.1) + 0.08 * Math.sin(ang * 6 + 2.6) + 0.05 * Math.sin(ang * 9 - 0.4);
        const r = R * wobble * (0.94 + 0.09 * fbm2(x * 0.05, z * 0.05, this.seed + 57, 2));
        if (d > r) continue;
        const t = Math.min(1, d / r);
        const ripple = fbm2(x * 0.13, z * 0.13, this.seed + 31, 2);
        const floor = Math.round(CONFIG.upperUndersideY + (ripple - 0.5) * 1.9);
        const crown = Math.round(4 + CONFIG.upperThickness * (1 - t * t) + (fbm2(x * 0.07, z * 0.07, this.seed + 41, 3) - 0.5) * 4);
        const top = floor + crown;
        for (let y = floor; y <= top; y++) {
          let id = B.SLATE;
          if (y === top) id = B.MOSS;
          else if (y > top - 3) id = B.SOIL;
          this.set(x, y, z, id);
        }
      }
    }
    // hanging roots under the ceiling: a little silhouette, kept away from the walk lines
    for (let i = 0; i < 18; i++) {
      const a = i * 2.39996;
      const rad = 11 + (i % 7) * 2.1;
      const x = Math.round(cx + Math.cos(a) * rad);
      const z = Math.round(cz + Math.sin(a) * rad);
      const floor = this.ceilingAt(x, z);
      if (floor < 0) continue;
      const len = 2;
      for (let k = 1; k <= len; k++) this.set(x, floor - k, z, B.ROOT);
    }
  }

  // Lowest solid block of the upper island over a column, or -1.
  ceilingAt(x, z) {
    const start = CONFIG.upperUndersideY - 4;
    for (let y = start; y < this.sy; y++) {
      if (this.solidAt(x, y, z)) return y;
    }
    return -1;
  }

  // ---- the cave: a shaft near camp, a tunnel and one lit chamber with ore in its walls -----------
  carveCave() {
    const cx = this.sx / 2;
    const cz = this.sz / 2;
    const ex = Math.round(cx - 12);
    const ez = Math.round(cz + 11);
    const mouthY = this.lowerTop(ex, ez);

    const carve = (x, y, z, rx, ry, rz) => {
      for (let ix = Math.floor(x - rx); ix <= Math.ceil(x + rx); ix++) {
        for (let iy = Math.floor(y - ry); iy <= Math.ceil(y + ry); iy++) {
          for (let iz = Math.floor(z - rz); iz <= Math.ceil(z + rz); iz++) {
            const nx = (ix - x) / rx;
            const ny = (iy - y) / ry;
            const nz = (iz - z) / rz;
            if (nx * nx + ny * ny + nz * nz <= 1) this.set(ix, iy, iz, B.AIR);
          }
        }
      }
    };

    // mouth and shaft
    for (let y = mouthY; y >= mouthY - 7; y--) {
      carve(ex, y, ez, 2.1, 0.9, 2.1);
    }
    // tunnel swinging west under the camp
    for (let s = 0; s <= 1; s += 0.06) {
      const x = ex - s * 11;
      const z = ez - s * 9;
      const y = mouthY - 7 - Math.sin(s * Math.PI) * 0.8;
      carve(x, y, z, 2.2, 1.8, 2.2);
    }
    // chamber
    carve(ex - 12, mouthY - 9, ez - 10, 6.2, 3.4, 5.4);
    this.cave = { x: ex - 12, y: mouthY - 9, z: ez - 10 };
  }

  // ---- ore: veins in the deep rock, and ember flush in the ceiling of the upper island ----------
  seedOres() {
    const { sx, sy, sz } = this;
    for (let x = 2; x < sx - 2; x++) {
      for (let z = 2; z < sz - 2; z++) {
        for (let y = 2; y < sy - 2; y++) {
          if (this.get(x, y, z) !== B.SLATE) continue;
          const h = hash3(x, y, z, this.seed);
          const deep = y < 15;
          if (h < (deep ? 0.045 : 0.012)) {
            // a short vein rather than a lone pixel
            this.set(x, y, z, B.EMBER);
            if (hash3(x, y, z, this.seed + 1) < 0.55) this.set(x + 1, y, z, B.EMBER);
            if (hash3(x, y, z, this.seed + 2) < 0.45) this.set(x, y + 1, z, B.EMBER);
          } else if (h > 0.994) {
            this.set(x, y, z, B.GLOW);
          }
        }
      }
    }
    // ember set into the ceiling, so the underside reads as the rich side from below
    const fl = CONFIG.upperUndersideY;
    for (let x = 8; x < sx - 8; x++) {
      for (let z = 8; z < sz - 8; z++) {
        const floor = this.ceilingAt(x, z);
        if (floor < 0 || floor > fl + 2) continue;
        const h = hash3(x, z, floor, this.seed + 91);
        if (h < 0.05) {
          this.set(x, floor, z, B.EMBER);
          if (hash3(x, z, floor, this.seed + 92) < 0.4) this.set(x, floor + 1, z, B.EMBER);
        } else if (h > 0.988) {
          this.set(x, floor, z, B.GLOW);
        }
      }
    }
  }

  // ---- camp: a plank deck, a lantern post, a tool rack and the beacon plinth --------------------
  buildCamp() {
    const cx = this.sx / 2;
    const cz = this.sz / 2;
    const campX = Math.round(cx - 5);
    const campZ = Math.round(cz + 5);

    let base = 0;
    for (let dx = -3; dx <= 3; dx++) {
      for (let dz = -3; dz <= 3; dz++) {
        base = Math.max(base, this.lowerTop(campX + dx, campZ + dz));
      }
    }
    const deckY = base;

    for (let dx = -3; dx <= 3; dx++) {
      for (let dz = -3; dz <= 3; dz++) {
        const edge = Math.abs(dx) === 3 || Math.abs(dz) === 3;
        this.set(campX + dx, deckY, campZ + dz, edge ? B.ASHBRICK : B.PLANK);
        for (let y = deckY + 1; y <= deckY + 4; y++) this.set(campX + dx, y, campZ + dz, B.AIR);
      }
    }
    // posts and a butterfly canopy
    for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) {
      for (let y = 1; y <= 3; y++) this.set(campX + dx, deckY + y, campZ + dz, B.ROOT);
    }
    for (let dx = -3; dx <= 3; dx++) {
      this.set(campX + dx, deckY + 4, campZ + 3, B.PLANK);
    }
    // a short banner at the front, so the camp reads from a distance
    this.set(campX + 3, deckY + 1, campZ - 3, B.ROOT);
    this.set(campX + 3, deckY + 2, campZ - 3, B.ROOT);
    this.set(campX + 2, deckY + 3, campZ - 3, B.PLANK);
    this.set(campX + 1, deckY + 3, campZ - 3, B.PLANK);
    // lantern on a post by the deck's north corner
    this.set(campX - 2, deckY + 1, campZ - 4, B.ROOT);
    this.set(campX - 2, deckY + 2, campZ - 4, B.ROOT);
    this.set(campX - 2, deckY + 3, campZ - 4, B.GLOW);

    // beacon plinth: a squat altar with room for the six shards to come home
    const bx = campX + 4;
    const bz = campZ - 1;
    const bBase = Math.max(this.lowerTop(bx, bz), this.lowerTop(bx + 1, bz), this.lowerTop(bx, bz + 1), this.lowerTop(bx + 1, bz + 1));
    for (let dx = 0; dx <= 1; dx++) {
      for (let dz = 0; dz <= 1; dz++) {
        for (let y = 0; y <= 2; y++) this.set(bx + dx, bBase + y, bz + dz, B.ASHBRICK);
        for (let y = bBase + 3; y <= bBase + 6; y++) this.set(bx + dx, y, bz + dz, B.AIR);
      }
    }
    this.beacon = { x: bx + 0.5, y: bBase + 4, z: bz + 0.5, base: bBase };
    this.camp = { x: campX, y: deckY, z: campZ };
    this.spawn = { x: campX + 0.5, y: deckY + 1, z: campZ + 0.5, yaw: 2.3 };
  }

  // ---- six shards: three out on the green isle, three under the inverted isle's ceiling ---------
  placeShards() {
    const cx = this.sx / 2;
    const cz = this.sz / 2;

    const groundAngles = [0.55, 3.7, 5.25];
    groundAngles.forEach((a, i) => {
      const rad = 16 + i * 1.6;
      const x = Math.round(cx + Math.cos(a) * rad);
      const z = Math.round(cz + Math.sin(a) * rad);
      const top = this.lowerTop(x, z);
      if (top <= 0) return;
      this.set(x, top + 1, z, B.SKYGLASS);
      this.set(x, top + 2, z, B.SKYGLASS);
      this.shards.push({ x: x + 0.5, y: top + 1.6, z: z + 0.5, isle: 'lower', taken: false, dx: x, dy: top + 1, dz: z });
    });

    const ceilingAngles = [0.95, 2.35, 4.85];
    ceilingAngles.forEach((a, i) => {
      const rad = 11.5 + i * 1.8;
      const x = Math.round(cx + Math.cos(a) * rad);
      const z = Math.round(cz + Math.sin(a) * rad);
      const floor = this.ceilingAt(x, z);
      if (floor < 0) return;
      this.set(x, floor - 1, z, B.SKYGLASS);
      this.set(x, floor - 2, z, B.SKYGLASS);
      this.shards.push({ x: x + 0.5, y: floor - 1.6, z: z + 0.5, isle: 'upper', taken: false, dx: x, dy: floor - 1, dz: z });
      // ember crown around the nook so the ceiling shards sit in visible ore
      for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1]]) {
        if (hash3(x + ox, floor, z + oz, this.seed + 7) < 0.75) this.set(x + ox, floor, z + oz, B.EMBER);
      }
    });
  }

  placePads() {
    // one on the camp deck, one on the inverted ceiling: step on either and the isles change sides
    const cx = this.sx / 2;
    const cz = this.sz / 2;
    const camp = this.camp;
    const groundX = camp.x + 2;
    const groundZ = camp.z - 1;
    for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const x = groundX + dx;
      const z = groundZ + dz;
      const top = this.lowerTop(x, z);
      this.set(x, top, z, B.PAD);
      this.pads.push({ x, y: top, z, isle: 'lower' });
    }

    const ceilX = Math.round(cx + 3);
    const ceilZ = Math.round(cz - 7);
    const floor = this.ceilingAt(ceilX, ceilZ);
    if (floor > 0) {
      for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        this.set(ceilX + dx, floor, ceilZ + dz, B.PAD);
        this.pads.push({ x: ceilX + dx, y: floor, z: ceilZ + dz, isle: 'upper' });
      }
    }
  }

  reset() {
    this.data.set(this.initial);
    for (const s of this.shards) s.taken = false;
  }
}
