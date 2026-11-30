// Upfall Isles: the terrain workshop.
//
// One 80 x 64 x 80 voxel volume, filled by a fixed recipe from a single seed. Two islands share it:
// the grassy "over" isle you wake on, and the inverted "under" isle hanging overhead whose underside
// is a second walkable floor once gravity is turned around. Between them sits the sky gap the player
// crosses with a flip or a bridge.
//
// The build runs in passes, in this order, because later passes probe what earlier ones laid down:
//   1. both island shells (height profile and island outline)
//   2. the camp cave, then the ore that studs the deep rock and the underside
//   3. the camp deck, its beacon and the spawn point
//   4. the six sky-shards, the two turnpads, and the props (pond, grove, glowfruit, shrubs, boulders)
//   5. the ceiling dressing of roots, stone teeth and glow patches
//
// Every pass is deterministic: the same seed always yields the same isles, the same trees and the
// same fruit hanging from them, which is why the storm clock can be balanced against this world.
import { CONFIG } from './config.js';
import { B } from './blocks.js';
import { hash3, fbm2, makeRng, randRange } from './random.js';

const FULL_TURN = Math.PI * 2;

// Trunks and canopies are props, not ground: the probes below must look through them when they ask
// "where does the terrain start?".
const IS_PROP = new Set([B.ROOT, B.LEAF]);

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

    this.sculpt();
    this.initial = this.data.slice();
  }

  // ---------------------------------------------------------------- raw volume access ------------

  // Flat index into the byte volume. Callers always bounds-check first.
  slot(x, y, z) {
    return (y * this.sz + z) * this.sx + x;
  }

  within(x, y, z) {
    return x >= 0 && y >= 0 && z >= 0 && x < this.sx && y < this.sy && z < this.sz;
  }

  get(x, y, z) {
    if (!this.within(x, y, z)) return 0;
    return this.data[this.slot(x, y, z)];
  }

  set(x, y, z, id) {
    if (!this.within(x, y, z)) return;
    this.data[this.slot(x, y, z)] = id;
  }

  // Fill a cell only when it is still empty, so a prop can never punch through real terrain.
  fillAir(x, y, z, id) {
    if (this.get(x, y, z) !== B.AIR) return false;
    this.set(x, y, z, id);
    return true;
  }

  // Skyglass reads as a shard casing rather than a wall; every other non-air block blocks.
  solidAt(x, y, z) {
    const id = this.get(x, y, z);
    if (!id) return false;
    return id !== B.SKYGLASS;
  }

  // Top-most solid cell of a whole column, or -1 for open sky.
  columnTop(x, z) {
    for (let y = this.sy - 1; y >= 0; y -= 1) {
      if (this.solidAt(x, y, z)) return y;
    }
    return -1;
  }

  // Surface of the green island. The scan begins just below the under-isle so tall v2 hills are
  // still found whole, and it ignores roots/leaves so an overhead tree never counts as ground.
  lowerTop(x, z) {
    for (let y = CONFIG.upperUndersideY - 3; y >= 0; y -= 1) {
      const id = this.get(x, y, z);
      if (id !== B.AIR && !IS_PROP.has(id)) return y;
    }
    return -1;
  }

  // Lowest cell of the under-isle over a column: its walkable ceiling. Props are skipped again.
  ceilingAt(x, z) {
    for (let y = CONFIG.upperUndersideY - 4; y < this.sy; y += 1) {
      const id = this.get(x, y, z);
      if (id !== B.AIR && !IS_PROP.has(id)) return y;
    }
    return -1;
  }

  // ---------------------------------------------------------------- pass driver ------------------

  sculpt() {
    this.shapeOverIsle();
    this.shapeUnderIsle();
    this.hollowCave();
    this.studOre();
    this.raiseCamp();
    this.hangShards();
    this.layTurnpads();
    this.dress();
  }

  // ---------------------------------------------------------------- the green island -------------

  // Rolling grass over layered soil and slate, tapering to a chalk point underneath.
  shapeOverIsle() {
    const midX = this.sx / 2;
    const midZ = this.sz / 2;
    const baseRadius = CONFIG.lowerRadius;

    for (let x = 0; x < this.sx; x += 1) {
      for (let z = 0; z < this.sz; z += 1) {
        const awayX = x + 0.5 - midX;
        const awayZ = z + 0.5 - midZ;
        const distance = Math.hypot(awayX, awayZ);
        const bearing = Math.atan2(awayZ, awayX);

        // three slow waves give the coastline its bays and headlands
        const coastline = 1
          + 0.15 * Math.sin(bearing * 3 + 1.7)
          + 0.09 * Math.sin(bearing * 5 - 0.6)
          + 0.055 * Math.sin(bearing * 8 + 2.1);
        const edge = baseRadius * coastline * (0.93 + 0.1 * fbm2(x * 0.055, z * 0.055, this.seed + 11, 2));
        if (distance > edge) continue;

        const inland = Math.min(1, distance / edge);
        const swell = fbm2(x * 0.062, z * 0.062, this.seed + 1, 4);
        const lift = Math.pow(1 - inland, 1.4);
        const surfaceY = Math.round(
          CONFIG.lowerSurfaceY + (swell - 0.5) * CONFIG.hillAmp + lift * CONFIG.hillLift,
        );
        const undersideY = Math.round(surfaceY - (4 + CONFIG.lowerDepth * (1 - inland * inland)));

        for (let y = Math.max(1, undersideY); y <= surfaceY; y += 1) {
          let kind = B.SLATE;
          if (y === surfaceY) kind = B.MOSS;
          else if (y > surfaceY - 3) kind = B.SOIL;
          if (y < undersideY + 2) kind = B.CHALK;
          this.set(x, y, z, kind);
        }
      }
    }
  }

  // ---------------------------------------------------------------- the inverted island ---------

  // A flat, rippled underside overhead and a thick grassy crown on top of it.
  shapeUnderIsle() {
    const midX = this.sx / 2;
    const midZ = this.sz / 2;
    const baseRadius = CONFIG.upperRadius;

    for (let x = 0; x < this.sx; x += 1) {
      for (let z = 0; z < this.sz; z += 1) {
        const awayX = x + 0.5 - midX;
        const awayZ = z + 0.5 - midZ;
        const distance = Math.hypot(awayX, awayZ);
        const bearing = Math.atan2(awayZ, awayX);

        const coastline = 1
          + 0.13 * Math.sin(bearing * 4 - 1.1)
          + 0.08 * Math.sin(bearing * 6 + 2.6)
          + 0.05 * Math.sin(bearing * 9 - 0.4);
        const edge = baseRadius * coastline * (0.94 + 0.09 * fbm2(x * 0.05, z * 0.05, this.seed + 57, 2));
        if (distance > edge) continue;

        const inland = Math.min(1, distance / edge);
        const ripple = fbm2(x * 0.13, z * 0.13, this.seed + 31, 2);
        const floorY = Math.round(CONFIG.upperUndersideY + (ripple - 0.5) * 1.9);
        const thickness = Math.round(
          4
          + CONFIG.upperThickness * (1 - inland * inland)
          + (fbm2(x * 0.07, z * 0.07, this.seed + 41, 3) - 0.5) * 4,
        );
        const crownY = floorY + thickness;

        for (let y = floorY; y <= crownY; y += 1) {
          let kind = B.SLATE;
          if (y === crownY) kind = B.MOSS;
          else if (y > crownY - 3) kind = B.SOIL;
          this.set(x, y, z, kind);
        }
      }
    }
  }

  // ---------------------------------------------------------------- cave -------------------------

  // Remove one ellipsoid worth of blocks. Bounds are padded to whole cells before testing.
  digEllipsoid(cx, cy, cz, rx, ry, rz) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x += 1) {
      for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y += 1) {
        for (let z = Math.floor(cz - rz); z <= Math.ceil(cz + rz); z += 1) {
          const nx = (x - cx) / rx;
          const ny = (y - cy) / ry;
          const nz = (z - cz) / rz;
          if (nx * nx + ny * ny + nz * nz <= 1) this.set(x, y, z, B.AIR);
        }
      }
    }
  }

  // A mouth by camp, a tunnel swinging west and a lit chamber with ore in its walls.
  hollowCave() {
    const mouthX = Math.round(this.sx / 2 - 12);
    const mouthZ = Math.round(this.sz / 2 + 11);
    const mouthY = this.lowerTop(mouthX, mouthZ);

    for (let y = mouthY; y >= mouthY - 7; y -= 1) {
      this.digEllipsoid(mouthX, y, mouthZ, 2.1, 0.9, 2.1);
    }

    for (let step = 0; step <= 1; step += 0.06) {
      this.digEllipsoid(
        mouthX - step * 11,
        mouthY - 7 - Math.sin(step * Math.PI) * 0.8,
        mouthZ - step * 9,
        2.2,
        1.8,
        2.2,
      );
    }

    this.digEllipsoid(mouthX - 12, mouthY - 9, mouthZ - 10, 6.2, 3.4, 5.4);
    this.cave = { x: mouthX - 12, y: mouthY - 9, z: mouthZ - 10 };
    this.caveMouth = { x: mouthX, y: mouthY, z: mouthZ };
  }

  // ---------------------------------------------------------------- ore --------------------------

  // Ember veins through the deep slate, rare glow pockets, and an ember-flecked underside.
  studOre() {
    const { sx, sy, sz } = this;

    for (let x = 2; x < sx - 2; x += 1) {
      for (let z = 2; z < sz - 2; z += 1) {
        for (let y = 2; y < sy - 2; y += 1) {
          if (this.get(x, y, z) !== B.SLATE) continue;
          const roll = hash3(x, y, z, this.seed);
          const deep = y < 15;
          if (roll < (deep ? 0.045 : 0.012)) {
            // grow a short vein instead of a single speck
            this.set(x, y, z, B.EMBER);
            if (hash3(x, y, z, this.seed + 1) < 0.55) this.set(x + 1, y, z, B.EMBER);
            if (hash3(x, y, z, this.seed + 2) < 0.45) this.set(x, y + 1, z, B.EMBER);
          } else if (roll > 0.994) {
            this.set(x, y, z, B.GLOW);
          }
        }
      }
    }

    // the under-isle's floor seen from below: two rows of ember and a few glow pockets
    const band = CONFIG.upperUndersideY;
    for (let x = 6; x < sx - 6; x += 1) {
      for (let z = 6; z < sz - 6; z += 1) {
        const floorY = this.ceilingAt(x, z);
        if (floorY < 0 || floorY > band + 2) continue;
        const roll = hash3(x, z, floorY, this.seed + 91);
        if (roll < 0.085) {
          this.set(x, floorY, z, B.EMBER);
          if (hash3(x, z, floorY, this.seed + 92) < 0.5) this.set(x, floorY + 1, z, B.EMBER);
          if (hash3(x, z, floorY, this.seed + 93) < 0.35) this.set(x + 1, floorY, z, B.EMBER);
        } else if (roll > 0.982) {
          this.set(x, floorY, z, B.GLOW);
        }
      }
    }
  }

  // ---------------------------------------------------------------- camp -------------------------

  // A plank deck with corner posts and a canopy, a lantern, a banner and the beacon plinth.
  raiseCamp() {
    const campX = Math.round(this.sx / 2 - 5);
    const campZ = Math.round(this.sz / 2 + 5);

    // sit the deck on the highest ground under its footprint
    let deckY = 0;
    for (let dx = -3; dx <= 3; dx += 1) {
      for (let dz = -3; dz <= 3; dz += 1) {
        deckY = Math.max(deckY, this.lowerTop(campX + dx, campZ + dz));
      }
    }

    for (let dx = -3; dx <= 3; dx += 1) {
      for (let dz = -3; dz <= 3; dz += 1) {
        const rim = Math.abs(dx) === 3 || Math.abs(dz) === 3;
        this.set(campX + dx, deckY, campZ + dz, rim ? B.ASHBRICK : B.PLANK);
        for (let y = deckY + 1; y <= deckY + 4; y += 1) {
          this.set(campX + dx, y, campZ + dz, B.AIR);
        }
      }
    }

    const corners = [[-3, -3], [3, -3], [-3, 3], [3, 3]];
    for (const [dx, dz] of corners) {
      for (let y = 1; y <= 3; y += 1) this.set(campX + dx, deckY + y, campZ + dz, B.ROOT);
    }
    for (let dx = -3; dx <= 3; dx += 1) {
      this.set(campX + dx, deckY + 4, campZ + 3, B.PLANK);
    }

    // banner on the front edge, readable from across the clearing
    this.set(campX + 3, deckY + 1, campZ - 3, B.ROOT);
    this.set(campX + 3, deckY + 2, campZ - 3, B.ROOT);
    this.set(campX + 2, deckY + 3, campZ - 3, B.PLANK);
    this.set(campX + 1, deckY + 3, campZ - 3, B.PLANK);

    // lantern post at the north corner
    this.set(campX - 2, deckY + 1, campZ - 4, B.ROOT);
    this.set(campX - 2, deckY + 2, campZ - 4, B.ROOT);
    this.set(campX - 2, deckY + 3, campZ - 4, B.GLOW);

    // beacon plinth: a squat altar with headroom for all six shards
    const bx = campX + 4;
    const bz = campZ - 1;
    let baseY = 0;
    for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      baseY = Math.max(baseY, this.lowerTop(bx + dx, bz + dz));
    }
    for (let dx = 0; dx <= 1; dx += 1) {
      for (let dz = 0; dz <= 1; dz += 1) {
        for (let y = 0; y <= 2; y += 1) this.set(bx + dx, baseY + y, bz + dz, B.ASHBRICK);
        for (let y = baseY + 3; y <= baseY + 6; y += 1) this.set(bx + dx, y, bz + dz, B.AIR);
      }
    }

    this.beacon = { x: bx + 0.5, y: baseY + 4, z: bz + 0.5, base: baseY };
    this.camp = { x: campX, y: deckY, z: campZ };
    this.spawn = { x: campX + 0.5, y: deckY + 1, z: campZ + 0.5, yaw: 2.3 };
  }

  // ---------------------------------------------------------------- shards -----------------------

  // Six shards in total: one on the grass, three tucked into the ceiling, one floating in the gap
  // and one on a rock that is only reachable on a bridge you build.
  hangShards() {
    const midX = this.sx / 2;
    const midZ = this.sz / 2;

    [0.55].forEach((bearing, i) => {
      const reach = 16 + i * 1.6;
      const x = Math.round(midX + Math.cos(bearing) * reach);
      const z = Math.round(midZ + Math.sin(bearing) * reach);
      const top = this.lowerTop(x, z);
      if (top <= 0) return;
      this.set(x, top + 1, z, B.SKYGLASS);
      this.set(x, top + 2, z, B.SKYGLASS);
      this.shards.push({
        x: x + 0.5, y: top + 1.6, z: z + 0.5,
        isle: 'lower', taken: false, dx: x, dy: top + 1, dz: z,
      });
    });

    [0.95, 2.35, 4.85].forEach((bearing, i) => {
      const reach = 11.5 + i * 1.8;
      const x = Math.round(midX + Math.cos(bearing) * reach);
      const z = Math.round(midZ + Math.sin(bearing) * reach);
      const floorY = this.ceilingAt(x, z);
      if (floorY < 0) return;
      this.set(x, floorY - 1, z, B.SKYGLASS);
      this.set(x, floorY - 2, z, B.SKYGLASS);
      this.shards.push({
        x: x + 0.5, y: floorY - 1.6, z: z + 0.5,
        isle: 'upper', taken: false, dx: x, dy: floorY - 1, dz: z,
      });

      // ring the nook with ember so it shows up in the dark ceiling
      const ring = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1]];
      for (const [ox, oz] of ring) {
        if (hash3(x + ox, floorY, z + oz, this.seed + 7) < 0.75) {
          this.set(x + ox, floorY, z + oz, B.EMBER);
        }
      }
    });

    this.floatGapShard();
    this.outcropShard();
  }

  // A shard suspended in the open sky past the green rim. Only a flip (or a bridge and a flip)
  // can bring the body through it.
  floatGapShard() {
    const midX = this.sx / 2;
    const midZ = this.sz / 2;
    let site = null;

    for (let i = 0; i < 40 && !site; i += 1) {
      const bearing = 1.95 + (i % 16) * 0.052;
      for (let reach = 24; reach <= 36; reach += 1) {
        const x = Math.round(midX + Math.cos(bearing) * reach);
        const z = Math.round(midZ + Math.sin(bearing) * reach);
        if (!this.within(x, 1, z)) continue;        // outside the volume: widen the sweep
        if (this.lowerTop(x, z) > 0) continue;      // still over the green island
        if (this.ceilingAt(x, z) >= 0) continue;    // under the inverted island
        const innerX = Math.round(midX + Math.cos(bearing) * (reach - 2));
        const innerZ = Math.round(midZ + Math.sin(bearing) * (reach - 2));
        site = { x, z, rimTop: this.lowerTop(innerX, innerZ) };
        break;
      }
    }
    if (!site) return;

    const rimY = site.rimTop > 0 ? site.rimTop : CONFIG.lowerSurfaceY;
    const y = Math.round((rimY + CONFIG.upperUndersideY) / 2);
    this.gapShard = { x: site.x + 0.5, y, z: site.z + 0.5 };
    this.shards.push({
      x: site.x + 0.5, y, z: site.z + 0.5,
      isle: 'gap', taken: false, dx: site.x, dy: y - 1, dz: site.z,
    });
  }

  // A blueslate slab five blocks out over the void, in sight of camp. Place blocks to reach it.
  outcropShard() {
    const midX = this.sx / 2;
    const midZ = this.sz / 2;
    const bearing = 2.62;
    let rim = null;

    for (let reach = 34; reach >= 16; reach -= 1) {
      const x = Math.round(midX + Math.cos(bearing) * reach);
      const z = Math.round(midZ + Math.sin(bearing) * reach);
      const top = this.lowerTop(x, z);
      if (top > 0) {
        rim = { x, z, reach, top };
        break;
      }
    }
    if (!rim) return;

    const gx = Math.round(midX + Math.cos(bearing) * (rim.reach + 5.5));
    const gz = Math.round(midZ + Math.sin(bearing) * (rim.reach + 5.5));
    const y = rim.top;

    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dz = -1; dz <= 1; dz += 1) {
        this.set(gx + dx, y, gz + dz, B.SLATE);
        this.set(gx + dx, y - 1, gz + dz, B.SLATE);
      }
    }

    // warm note beneath and a lamp on the far corner so the slab reads from camp
    this.set(gx, y - 2, gz, B.EMBER);
    this.set(gx - 1, y + 1, gz - 1, B.GLOW);
    this.set(gx, y + 1, gz, B.SKYGLASS);

    this.bridge = { x: gx + 0.5, y: y + 1, z: gz + 0.5, rim: rim.reach };
    this.shards.push({
      x: gx + 0.5, y: y + 2.6, z: gz + 0.5,
      isle: 'bridge', taken: false, dx: gx, dy: y + 1, dz: gz,
    });
  }

  // Two 2x2 turnpads: one on the camp deck, one on the inverted ceiling.
  layTurnpads() {
    const midX = this.sx / 2;
    const midZ = this.sz / 2;
    const squares = [[0, 0], [1, 0], [0, 1], [1, 1]];

    const groundX = this.camp.x + 2;
    const groundZ = this.camp.z - 1;
    for (const [dx, dz] of squares) {
      const x = groundX + dx;
      const z = groundZ + dz;
      const top = this.lowerTop(x, z);
      this.set(x, top, z, B.PAD);
      this.pads.push({ x, y: top, z, isle: 'lower' });
    }

    const ceilX = Math.round(midX + 3);
    const ceilZ = Math.round(midZ - 7);
    const floorY = this.ceilingAt(ceilX, ceilZ);
    if (floorY <= 0) return;
    for (const [dx, dz] of squares) {
      this.set(ceilX + dx, floorY, ceilZ + dz, B.PAD);
      this.pads.push({ x: ceilX + dx, y: floorY, z: ceilZ + dz, isle: 'upper' });
    }
  }

  // ---------------------------------------------------------------- decoration -------------------

  // Collect the places props must leave alone, then dress the island in the same fixed order the
  // seed was balanced against.
  dress() {
    this.keepClear = [
      { x: this.camp.x + 0.5, z: this.camp.z + 0.5, r: 5.5 },
      { x: this.beacon.x, z: this.beacon.z, r: 3.5 },
      { x: this.spawn.x, z: this.spawn.z, r: 4 },
    ];
    for (const pad of this.pads) {
      this.keepClear.push({ x: pad.x + 0.5, z: pad.z + 0.5, r: 2.6 });
    }
    for (const shard of this.shards) {
      this.keepClear.push({ x: shard.x, z: shard.z, r: 3.2 });
    }
    if (this.caveMouth) {
      this.keepClear.push({ x: this.caveMouth.x + 0.5, z: this.caveMouth.z + 0.5, r: 3 });
    }

    this.digPond();
    this.plantGrove();
    this.hangFruit();
    this.sowShrubs();
    this.setBoulders();
    this.deckUnderside();
  }

  // True when a cell is a safe distance from every reserved spot.
  farFromUses(x, z, extra = 0) {
    for (const spot of this.keepClear) {
      if (Math.hypot(x + 0.5 - spot.x, z + 0.5 - spot.z) < spot.r + extra) return false;
    }
    return true;
  }

  // Search a spiral of candidate shelves for a 3x5 patch the pond can sink into.
  findPondSite() {
    const midX = this.sx / 2;
    const midZ = this.sz / 2;

    for (let i = 0; i < 60; i += 1) {
      const bearing = i * 0.71;
      const reach = 10 + (i % 7) * 1.6;
      const px = Math.round(midX + Math.cos(bearing) * reach);
      const pz = Math.round(midZ + Math.sin(bearing) * reach);
      let crest = -1;
      let fits = true;

      for (let dx = 0; dx < 3 && fits; dx += 1) {
        for (let dz = 0; dz < 5; dz += 1) {
          if (!this.farFromUses(px + dx, pz + dz, 0.4)) {
            fits = false;
            break;
          }
          const top = this.lowerTop(px + dx, pz + dz);
          if (top < 8) {
            fits = false;
            break;
          }
          crest = Math.max(crest, top);
        }
      }
      if (fits) return { x: px, z: pz, top: crest };
    }
    return null;
  }

  // A shallow pale pond, its bed of Palewater one block down.
  digPond() {
    const site = this.findPondSite();
    if (!site) return;

    for (let dx = 0; dx < 3; dx += 1) {
      for (let dz = 0; dz < 5; dz += 1) {
        const x = site.x + dx;
        const z = site.z + dz;
        for (let y = site.top + 1; y <= site.top + 3; y += 1) this.set(x, y, z, B.AIR);
        this.set(x, site.top, z, B.AIR);
        this.set(x, site.top - 1, z, B.CHALK);
        if (this.get(x, site.top - 2, z) === B.AIR) this.set(x, site.top - 2, z, B.CHALK);
      }
    }
    this.pond = { x: site.x + 1.5, y: site.top, z: site.z + 2.5 };
  }

  // Scatter trees across the open grass. Each needs flat-enough ground and headroom below the
  // underside, and each is planted in the same order so the seed hangs the same fruit later.
  plantGrove() {
    const midX = this.sx / 2;
    const midZ = this.sz / 2;
    const rng = makeRng(this.seed ^ 0x51f3a7);
    let grown = 0;

    for (let tries = 0; tries < 240 && grown < CONFIG.treeCount; tries += 1) {
      const bearing = randRange(rng, 0, FULL_TURN);
      const reach = randRange(rng, 7.5, 21.5);
      const x = Math.round(midX + Math.cos(bearing) * reach);
      const z = Math.round(midZ + Math.sin(bearing) * reach);
      if (!this.within(x, 1, z)) continue;

      const top = this.lowerTop(x, z);
      if (top < 8 || top > 21) continue;
      if (!this.farFromUses(x, z, 1.2)) continue;

      // a tree on a cliff edge looks planted in mid-air, so require a level shelf
      let level = true;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (Math.abs(this.lowerTop(x + dx, z + dz) - top) > 1) level = false;
      }
      if (!level) continue;

      const trunkH = 3 + Math.floor(rng() * 3);
      const roof = this.ceilingAt(x, z);
      if (roof > 0 && roof - (top + trunkH + 2) < 1) continue;

      for (let k = 1; k <= trunkH; k += 1) this.fillAir(x, top + k, z, B.ROOT);

      for (let k = trunkH - 1; k <= trunkH + 1; k += 1) {
        const ring = k === trunkH + 1 ? 0 : 1;
        for (let dx = -ring; dx <= ring; dx += 1) {
          for (let dz = -ring; dz <= ring; dz += 1) {
            if (dx === 0 && dz === 0) continue;
            // the wide lower ring is deliberately sparse, so canopies do not fuse
            if (ring === 1 && dx !== 0 && dz !== 0 && hash3(x + dx, k, z + dz, this.seed + 5) < 0.55) continue;
            this.fillAir(x + dx, top + k, z + dz, B.LEAF);
          }
        }
      }
      this.fillAir(x, top + trunkH + 2, z, B.LEAF);

      this.trees.push({ x, z, top, h: trunkH });
      grown += 1;
    }
    this.treeCount = grown;
  }

  // One or two amber glowfruit per tree, low enough to walk into. They are finite: nothing here
  // regrows, so a fruit spent is fuel the player cannot farm.
  hangFruit() {
    const rng = makeRng(this.seed ^ 0x3f9a21);

    for (const tree of this.trees) {
      const count = 1 + (rng() < 0.45 ? 1 : 0);
      for (let k = 0; k < count; k += 1) {
        const bearing = randRange(rng, 0, FULL_TURN);
        this.fruits.push({
          x: tree.x + 0.5 + Math.cos(bearing) * 0.88,
          y: tree.top + 1.45 + k * 0.34,
          z: tree.z + 0.5 + Math.sin(bearing) * 0.88,
          tree: tree.x + ',' + tree.z,
          taken: false,
        });
      }
    }
    this.fruitCount = this.fruits.length;
  }

  // Low bushes and a handful of glowflowers over the grass.
  sowShrubs() {
    const midX = this.sx / 2;
    const midZ = this.sz / 2;
    const rng = makeRng(this.seed ^ 0x2bd91c);
    let bushes = 0;
    let flowers = 0;

    for (let tries = 0; tries < 700 && (bushes < 26 || flowers < 9); tries += 1) {
      const bearing = randRange(rng, 0, FULL_TURN);
      const reach = randRange(rng, 5, 26);
      const x = Math.round(midX + Math.cos(bearing) * reach);
      const z = Math.round(midZ + Math.sin(bearing) * reach);
      if (!this.within(x, 1, z) || !this.farFromUses(x, z, 0.5)) continue;

      const top = this.lowerTop(x, z);
      if (top < 6 || top > 23) continue;
      if (this.get(x, top + 1, z) !== B.AIR) continue;

      if (rng() < 0.75) {
        if (bushes >= 26) continue;
        this.set(x, top + 1, z, B.LEAF);
        if (rng() < 0.35) this.fillAir(x + 1, top + 1, z, B.LEAF);
        bushes += 1;
      } else {
        if (flowers >= 9) continue;
        const stalk = rng() < 0.45 ? 2 : 1;
        for (let k = 1; k < stalk; k += 1) this.fillAir(x, top + k, z, B.ROOT);
        this.set(x, top + stalk, z, B.GLOW);
        flowers += 1;
      }
    }
    this.shrubCount = bushes;
    this.flowerCount = flowers;
  }

  // A few blueslate boulders dropped where the grass is open.
  setBoulders() {
    const midX = this.sx / 2;
    const midZ = this.sz / 2;
    const rng = makeRng(this.seed ^ 0x6f10b3);
    let made = 0;

    for (let tries = 0; tries < 260 && made < 4; tries += 1) {
      const bearing = randRange(rng, 0, FULL_TURN);
      const reach = randRange(rng, 8, 23);
      const x = Math.round(midX + Math.cos(bearing) * reach);
      const z = Math.round(midZ + Math.sin(bearing) * reach);
      if (!this.within(x, 1, z) || !this.farFromUses(x, z, 1.5)) continue;

      const top = this.lowerTop(x, z);
      if (top < 8) continue;
      const tall = 2 + Math.floor(rng() * 2);

      for (let dx = 0; dx <= 1; dx += 1) {
        for (let dz = 0; dz <= 1; dz += 1) {
          // sometimes a three-cell boulder reads better than a full block
          if (dx === 1 && dz === 1 && rng() < 0.5) continue;
          for (let k = 1; k <= tall; k += 1) this.fillAir(x + dx, top + k, z + dz, B.SLATE);
        }
      }
      made += 1;
    }
    this.boulderCount = made;
  }

  // The underside seen from below: hanging roots, short stone teeth and glowmoss in the rock.
  deckUnderside() {
    const midX = this.sx / 2;
    const midZ = this.sz / 2;
    const rng = makeRng(this.seed ^ 0x77c31d);

    let roots = 0;
    for (let i = 0; i < 90 && roots < 36; i += 1) {
      const bearing = i * 2.39996 + rng() * 0.2;
      const reach = 5 + (i % 11) * 1.9;
      const x = Math.round(midX + Math.cos(bearing) * reach);
      const z = Math.round(midZ + Math.sin(bearing) * reach);
      const floorY = this.ceilingAt(x, z);
      if (floorY < 0 || !this.farFromUses(x, z, -0.6)) continue;

      const length = 2 + (i % 3 === 0 ? 1 : 0);
      for (let k = 1; k <= length; k += 1) this.fillAir(x, floorY - k, z, B.ROOT);
      roots += 1;
    }

    let spikes = 0;
    for (let i = 0; i < 120 && spikes < 14; i += 1) {
      const bearing = randRange(rng, 0, FULL_TURN);
      const reach = randRange(rng, 6, 22);
      const x = Math.round(midX + Math.cos(bearing) * reach);
      const z = Math.round(midZ + Math.sin(bearing) * reach);
      const floorY = this.ceilingAt(x, z);
      if (floorY < 0 || !this.farFromUses(x, z, 0.4)) continue;

      const length = 2 + Math.floor(rng() * 2);
      for (let k = 1; k <= length; k += 1) this.fillAir(x, floorY - k, z, B.SLATE);
      spikes += 1;
    }

    let glowPatches = 0;
    for (let i = 0; i < 220 && glowPatches < 26; i += 1) {
      const bearing = randRange(rng, 0, FULL_TURN);
      const reach = randRange(rng, 4, 23);
      const x = Math.round(midX + Math.cos(bearing) * reach);
      const z = Math.round(midZ + Math.sin(bearing) * reach);
      const floorY = this.ceilingAt(x, z);
      if (floorY < 0 || !this.farFromUses(x, z, 0.2)) continue;
      if (this.get(x, floorY, z) !== B.SLATE) continue;
      this.set(x, floorY, z, B.GLOW);
      glowPatches += 1;
    }

    this.ceilingCounts = { roots, spikes, glowPatches };
  }

  // ---------------------------------------------------------------- replay -----------------------

  // Put the terrain back and re-arm every pickup, for a fresh run on the same seed.
  reset() {
    this.data.set(this.initial);
    for (const shard of this.shards) shard.taken = false;
    for (const fruit of this.fruits) fruit.taken = false;
  }
}
