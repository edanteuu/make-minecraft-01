// The world of Upfall Isles: one seeded 80 x 64 x 80 voxel volume holding two islands that face each
// other across a sky gap. The lower island is a normal green-topped isle; the upper island is the
// inverted one, its flat underside a walkable ceiling once gravity is turned around. Also placed here:
// the camp and its beacon, the two turnpads, the shard nooks, the cave and the ore veins.
//
// v2 decorates the isles so they read as places rather than a plain: groves of trees with darker leaf
// canopies, bushes and glowflowers, a pale pond, boulders and rock outcrops, and a far livelier
// underside of hanging roots, stalactites and ember clusters. Two shards moved out of the ordinary
// nooks: one floats in the open sky gap (a flip is the only way to it) and one stands on a rock over
// the void (a bridge is the only way to it).
// v3 makes those trees load-bearing: plantFruits() hangs 1–2 glowing amber glowfruit from every trunk,
// finite storm fuel the player collects on foot (+20 s each), so the v2 scenery now feeds the new clock.
import { CONFIG } from './config.js';
import { B } from './blocks.js';
import { hash3, fbm2, makeRng, randRange } from './random.js';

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
    this.caveMouth = null;
    this.trees = [];
    this.fruits = [];
    this.pond = null;
    this.bridge = null;
    this.keepClear = [];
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

  // Write only over open air, so a prop can never cut into terrain that is already there.
  setAir(x, y, z, id) {
    if (this.get(x, y, z) !== B.AIR) return false;
    this.set(x, y, z, id);
    return true;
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
  // inverted one overhead. Everything built at ground level uses this probe. The scan starts just
  // under the inverted isle's underside so the taller hills of v2 are still found whole, and it steps
  // past the props (roots, leaves) so a tree overhead never reads as ground.
  lowerTop(x, z) {
    for (let y = CONFIG.upperUndersideY - 3; y >= 0; y--) {
      const id = this.get(x, y, z);
      if (id && id !== B.ROOT && id !== B.LEAF) return y;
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
    this.decorate();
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
        // v2 hills: roughly twice the old swing, so the green isle has slopes you can see from camp
        const surface = Math.round(CONFIG.lowerSurfaceY + (hills - 0.5) * CONFIG.hillAmp + ridge * CONFIG.hillLift);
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
  }

  // Lowest solid block of the upper island over a column, or -1. Hanging roots and leaves are skipped:
  // only the rock of the ceiling counts, so the props grown under it never move the probe.
  ceilingAt(x, z) {
    const start = CONFIG.upperUndersideY - 4;
    for (let y = start; y < this.sy; y++) {
      const id = this.get(x, y, z);
      if (id && id !== B.ROOT && id !== B.LEAF) return y;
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
    this.caveMouth = { x: ex, y: mouthY, z: ez };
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
    // ember set into the ceiling, so the underside reads as the rich side from below (v2: denser
    // clusters, and a wider band of the ceiling carrying them)
    const fl = CONFIG.upperUndersideY;
    for (let x = 6; x < sx - 6; x++) {
      for (let z = 6; z < sz - 6; z++) {
        const floor = this.ceilingAt(x, z);
        if (floor < 0 || floor > fl + 2) continue;
        const h = hash3(x, z, floor, this.seed + 91);
        if (h < 0.085) {
          this.set(x, floor, z, B.EMBER);
          if (hash3(x, z, floor, this.seed + 92) < 0.5) this.set(x, floor + 1, z, B.EMBER);
          if (hash3(x, z, floor, this.seed + 93) < 0.35) this.set(x + 1, floor, z, B.EMBER);
        } else if (h > 0.982) {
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

  // ---- six shards: one on the green isle, three under the inverted isle, and two that ask for the
  // twist — one floating in the sky gap, one on a rock out past the rim --------------------------
  placeShards() {
    const cx = this.sx / 2;
    const cz = this.sz / 2;

    const groundAngles = [0.55];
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

    this.placeGapShard();
    this.placeBridgeShard();
  }

  // One shard floats in the open sky between the two isles, just past the green rim. Walking off the
  // edge and flipping sends you up through it; a bridge out and a flip underneath does the same.
  placeGapShard() {
    const cx = this.sx / 2;
    const cz = this.sz / 2;
    let found = null;
    for (let i = 0; i < 40 && !found; i++) {
      const a = 1.95 + (i % 16) * 0.052;
      for (let r = 24; r <= 36; r++) {
        const x = Math.round(cx + Math.cos(a) * r);
        const z = Math.round(cz + Math.sin(a) * r);
        if (!this.inside(x, 1, z)) continue;
        if (this.lowerTop(x, z) > 0) continue; // still over the green isle
        if (this.ceilingAt(x, z) >= 0) continue; // the inverted isle is overhead
        found = { x, z, r, a, top: this.lowerTop(Math.round(cx + Math.cos(a) * (r - 2)), Math.round(cz + Math.sin(a) * (r - 2))) };
        break;
      }
    }
    if (!found) return;
    const rimTop = found.top > 0 ? found.top : CONFIG.lowerSurfaceY;
    const y = Math.round((rimTop + CONFIG.upperUndersideY) / 2);
    this.gapShard = { x: found.x + 0.5, y, z: found.z + 0.5 };
    this.shards.push({ x: found.x + 0.5, y, z: found.z + 0.5, isle: 'gap', taken: false, dx: found.x, dy: y - 1, dz: found.z });
  }

  // One shard stands on a small blueslate rock five blocks out over the void, in sight of the camp.
  // The only way across is to place blocks: a bridge you build works in either gravity.
  placeBridgeShard() {
    const cx = this.sx / 2;
    const cz = this.sz / 2;
    const a = 2.62;
    let rim = null;
    for (let r = 34; r >= 16; r--) {
      const x = Math.round(cx + Math.cos(a) * r);
      const z = Math.round(cz + Math.sin(a) * r);
      const top = this.lowerTop(x, z);
      if (top > 0) {
        rim = { x, z, r, top };
        break;
      }
    }
    if (!rim) return;
    const gx = Math.round(cx + Math.cos(a) * (rim.r + 5.5));
    const gz = Math.round(cz + Math.sin(a) * (rim.r + 5.5));
    const y = rim.top;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        this.set(gx + dx, y, gz + dz, B.SLATE);
        this.set(gx + dx, y - 1, gz + dz, B.SLATE);
      }
    }
    // a warm note under the slab and a lamp on the far corner, so the rock reads from the camp
    this.set(gx, y - 2, gz, B.EMBER);
    this.set(gx - 1, y + 1, gz - 1, B.GLOW);
    this.set(gx, y + 1, gz, B.SKYGLASS);
    this.bridge = { x: gx + 0.5, y: y + 1, z: gz + 0.5, rim: rim.r };
    this.shards.push({ x: gx + 0.5, y: y + 2.6, z: gz + 0.5, isle: 'bridge', taken: false, dx: gx, dy: y + 1, dz: gz });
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

  // ---- decoration: everything that makes the two isles feel inhabited ---------------------------
  decorate() {
    this.keepClear = [
      { x: this.camp.x + 0.5, z: this.camp.z + 0.5, r: 5.5 },
      { x: this.beacon.x, z: this.beacon.z, r: 3.5 },
      { x: this.spawn.x, z: this.spawn.z, r: 4 },
    ];
    for (const p of this.pads) this.keepClear.push({ x: p.x + 0.5, z: p.z + 0.5, r: 2.6 });
    for (const s of this.shards) this.keepClear.push({ x: s.x, z: s.z, r: 3.2 });
    if (this.caveMouth) this.keepClear.push({ x: this.caveMouth.x + 0.5, z: this.caveMouth.z + 0.5, r: 3 });

    this.plantPond();
    this.growTrees();
    this.plantFruits();
    this.scatterShrubs();
    this.raiseBoulders();
    this.dressCeiling();
  }

  clearOfSpots(x, z, extra = 0) {
    for (const s of this.keepClear) {
      if (Math.hypot(x + 0.5 - s.x, z + 0.5 - s.z) < s.r + extra) return false;
    }
    return true;
  }

  // A shallow pale pond: three by five, one block down, its bed of Palewater read from the rim. The
  // site is searched across the green isle so the pond never lands on the camp, a pad or a nook.
  plantPond() {
    const cx = this.sx / 2;
    const cz = this.sz / 2;
    let px = 0;
    let pz = 0;
    let top = -1;
    let site = null;
    for (let i = 0; i < 60 && !site; i++) {
      const a = i * 0.71;
      const rad = 10 + (i % 7) * 1.6;
      px = Math.round(cx + Math.cos(a) * rad);
      pz = Math.round(cz + Math.sin(a) * rad);
      top = -1;
      let ok = true;
      for (let dx = 0; dx < 3 && ok; dx++) {
        for (let dz = 0; dz < 5; dz++) {
          if (!this.clearOfSpots(px + dx, pz + dz, 0.4)) { ok = false; break; }
          const t = this.lowerTop(px + dx, pz + dz);
          if (t < 8) { ok = false; break; }
          top = Math.max(top, t);
        }
      }
      if (ok) site = { px, pz, top };
    }
    if (!site) return;
    for (let dx = 0; dx < 3; dx++) {
      for (let dz = 0; dz < 5; dz++) {
        for (let y = top + 1; y <= top + 3; y++) this.set(px + dx, y, pz + dz, B.AIR);
        this.set(px + dx, top, pz + dz, B.AIR);
        this.set(px + dx, top - 1, pz + dz, B.CHALK);
        if (this.get(px + dx, top - 2, pz + dz) === B.AIR) this.set(px + dx, top - 2, pz + dz, B.CHALK);
      }
    }
    this.pond = { x: px + 1.5, y: top, z: pz + 2.5 };
  }

  // Ten to fourteen trees: a hangroot trunk under a canopy of darker leaf blocks.
  growTrees() {
    const cx = this.sx / 2;
    const cz = this.sz / 2;
    const rng = makeRng(this.seed ^ 0x51f3a7);
    let planted = 0;
    for (let tries = 0; tries < 240 && planted < CONFIG.treeCount; tries++) {
      const a = randRange(rng, 0, Math.PI * 2);
      const rad = randRange(rng, 7.5, 21.5);
      const x = Math.round(cx + Math.cos(a) * rad);
      const z = Math.round(cz + Math.sin(a) * rad);
      if (!this.inside(x, 1, z)) continue;
      const top = this.lowerTop(x, z);
      if (top < 8 || top > 21) continue;
      if (!this.clearOfSpots(x, z, 1.2)) continue;

      let level = true;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (Math.abs(this.lowerTop(x + dx, z + dz) - top) > 1) level = false;
      }
      if (!level) continue;

      const h = 3 + Math.floor(rng() * 3);
      const ceil = this.ceilingAt(x, z);
      if (ceil > 0 && ceil - (top + h + 2) < 1) continue;

      for (let k = 1; k <= h; k++) this.setAir(x, top + k, z, B.ROOT);
      for (let k = h - 1; k <= h + 1; k++) {
        const ring = k === h + 1 ? 0 : 1;
        for (let dx = -ring; dx <= ring; dx++) {
          for (let dz = -ring; dz <= ring; dz++) {
            if (dx === 0 && dz === 0) continue;
            if (ring === 1 && dx !== 0 && dz !== 0 && hash3(x + dx, k, z + dz, this.seed + 5) < 0.55) continue;
            this.setAir(x + dx, top + k, z + dz, B.LEAF);
          }
        }
      }
      this.setAir(x, top + h + 2, z, B.LEAF);
      this.trees.push({ x, z, top, h });
      planted++;
    }
    this.treeCount = planted;
  }

  // v3: one or two glowfruit hang off each tree trunk, low enough to walk into. Finite — nothing here
  // respawns inside a run, so shards stay the main fuel and the player has to keep moving.
  plantFruits() {
    const rng = makeRng(this.seed ^ 0x3f9a21);
    for (const t of this.trees) {
      const n = 1 + (rng() < 0.45 ? 1 : 0);
      for (let k = 0; k < n; k++) {
        const a = randRange(rng, 0, Math.PI * 2);
        this.fruits.push({
          x: t.x + 0.5 + Math.cos(a) * 0.88,
          y: t.top + 1.45 + k * 0.34,
          z: t.z + 0.5 + Math.sin(a) * 0.88,
          tree: t.x + ',' + t.z,
          taken: false,
        });
      }
    }
    this.fruitCount = this.fruits.length;
  }

  // Low bushes and the odd glowflower, scattered over the green isle's slopes.
  scatterShrubs() {
    const cx = this.sx / 2;
    const cz = this.sz / 2;
    const rng = makeRng(this.seed ^ 0x2bd91c);
    let bushes = 0;
    let flowers = 0;
    for (let tries = 0; tries < 700 && (bushes < 26 || flowers < 9); tries++) {
      const a = randRange(rng, 0, Math.PI * 2);
      const rad = randRange(rng, 5, 26);
      const x = Math.round(cx + Math.cos(a) * rad);
      const z = Math.round(cz + Math.sin(a) * rad);
      if (!this.inside(x, 1, z) || !this.clearOfSpots(x, z, 0.5)) continue;
      const top = this.lowerTop(x, z);
      if (top < 6 || top > 23) continue;
      if (this.get(x, top + 1, z) !== B.AIR) continue;
      if (rng() < 0.75) {
        if (bushes >= 26) continue;
        this.set(x, top + 1, z, B.LEAF);
        if (rng() < 0.35) this.setAir(x + 1, top + 1, z, B.LEAF);
        bushes++;
      } else {
        if (flowers >= 9) continue;
        const tall = rng() < 0.45 ? 2 : 1;
        for (let k = 1; k < tall; k++) this.setAir(x, top + k, z, B.ROOT);
        this.set(x, top + tall, z, B.GLOW);
        flowers++;
      }
    }
    this.shrubCount = bushes;
    this.flowerCount = flowers;
  }

  // Three or four boulders of blueslate, dropped where the ground is open.
  raiseBoulders() {
    const cx = this.sx / 2;
    const cz = this.sz / 2;
    const rng = makeRng(this.seed ^ 0x6f10b3);
    let made = 0;
    for (let tries = 0; tries < 260 && made < 4; tries++) {
      const a = randRange(rng, 0, Math.PI * 2);
      const rad = randRange(rng, 8, 23);
      const x = Math.round(cx + Math.cos(a) * rad);
      const z = Math.round(cz + Math.sin(a) * rad);
      if (!this.inside(x, 1, z) || !this.clearOfSpots(x, z, 1.5)) continue;
      const top = this.lowerTop(x, z);
      if (top < 8) continue;
      const tall = 2 + Math.floor(rng() * 2);
      for (let dx = 0; dx <= 1; dx++) {
        for (let dz = 0; dz <= 1; dz++) {
          if (dx === 1 && dz === 1 && rng() < 0.5) continue;
          for (let k = 1; k <= tall; k++) this.setAir(x + dx, top + k, z + dz, B.SLATE);
        }
      }
      made++;
    }
    this.boulderCount = made;
  }

  // The underside from below: twice the hanging roots, short stalactites, glowing flowers flush in the
  // rock and a scatter of gloom patches so the ceiling stops reading as flat dark slate.
  dressCeiling() {
    const cx = this.sx / 2;
    const cz = this.sz / 2;
    const rng = makeRng(this.seed ^ 0x77c31d);

    // hanging roots, kept off the shard nooks and the ceiling turnpad
    let roots = 0;
    for (let i = 0; i < 90 && roots < 36; i++) {
      const a = i * 2.39996 + rng() * 0.2;
      const rad = 5 + (i % 11) * 1.9;
      const x = Math.round(cx + Math.cos(a) * rad);
      const z = Math.round(cz + Math.sin(a) * rad);
      const floor = this.ceilingAt(x, z);
      if (floor < 0 || !this.clearOfSpots(x, z, -0.6)) continue;
      const len = 2 + (i % 3 === 0 ? 1 : 0);
      for (let k = 1; k <= len; k++) this.setAir(x, floor - k, z, B.ROOT);
      roots++;
    }

    // short stalactites of blueslate, jagged enough to break the flat roof line
    let spikes = 0;
    for (let i = 0; i < 120 && spikes < 14; i++) {
      const a = randRange(rng, 0, Math.PI * 2);
      const rad = randRange(rng, 6, 22);
      const x = Math.round(cx + Math.cos(a) * rad);
      const z = Math.round(cz + Math.sin(a) * rad);
      const floor = this.ceilingAt(x, z);
      if (floor < 0 || !this.clearOfSpots(x, z, 0.4)) continue;
      const len = 2 + Math.floor(rng() * 2);
      for (let k = 1; k <= len; k++) this.setAir(x, floor - k, z, B.SLATE);
      spikes++;
    }

    // glowmoss flush in the underside, so the rich side is visible from the green isle too
    let glowPatches = 0;
    for (let i = 0; i < 220 && glowPatches < 26; i++) {
      const a = randRange(rng, 0, Math.PI * 2);
      const rad = randRange(rng, 4, 23);
      const x = Math.round(cx + Math.cos(a) * rad);
      const z = Math.round(cz + Math.sin(a) * rad);
      const floor = this.ceilingAt(x, z);
      if (floor < 0 || !this.clearOfSpots(x, z, 0.2)) continue;
      if (this.get(x, floor, z) !== B.SLATE) continue;
      this.set(x, floor, z, B.GLOW);
      glowPatches++;
    }
    this.ceilingCounts = { roots, spikes, glowPatches };
  }

  reset() {
    this.data.set(this.initial);
    for (const s of this.shards) s.taken = false;
    for (const f of this.fruits) f.taken = false;
  }
}
