// The three.js stage for Upfall Isles.
//
// The voxel world is handed in as bytes and cut into 16 x 16 vertical chunks. Each chunk becomes at
// most two merged meshes: one lambert mesh carrying both the block colour and its per-face shading,
// and one unlit mesh for the emissive blocks (skyglass, ember ore, glowmoss, turnpads). Editing a
// block re-meshes only that chunk and any neighbour sharing its border.
//
// Everything else the eye sees is assembled here too: the gradient sky dome with its permanent storm
// bank, the drifting motes, the sky-shard crystals, the hanging glowfruit, the camp beacon, the
// block highlight, the break dust and the lightning bolt. setStorm() is the weather's only dial: it
// eases the sky, fog and three lights from bright daylight toward the storm palette as the 5:00
// clock drains, so the clock can be read straight off the frame.
import { CONFIG } from './config.js';
import { BLOCK, isEmissive, isSolid } from './blocks.js';
import { hash3 } from './random.js';

const THREE = window.THREE;
const CHUNK = CONFIG.chunk;

// One entry per cube face. `dir` is the outward normal, `dim` the baked light falloff for that
// orientation, `tone` names the block colour stop to sample, and `quad` lists the four corners in
// the order that keeps the triangles facing out.
const CUBE_SIDES = [
  { dir: [1, 0, 0], dim: 0.85, tone: 'side', quad: [[1, 0, 1], [1, 1, 1], [1, 0, 0], [1, 1, 0]] },
  { dir: [-1, 0, 0], dim: 0.72, tone: 'side', quad: [[0, 0, 0], [0, 1, 0], [0, 0, 1], [0, 1, 1]] },
  { dir: [0, 1, 0], dim: 1.0, tone: 'top', quad: [[0, 1, 0], [0, 1, 1], [1, 1, 0], [1, 1, 1]] },
  { dir: [0, -1, 0], dim: 0.56, tone: 'bottom', quad: [[1, 0, 1], [0, 0, 1], [1, 0, 0], [0, 0, 0]] },
  { dir: [0, 0, 1], dim: 0.92, tone: 'side', quad: [[0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]] },
  { dir: [0, 0, -1], dim: 0.66, tone: 'side', quad: [[1, 0, 0], [0, 0, 0], [1, 1, 0], [0, 1, 0]] },
];

// The dome shader. The band term puts a permanent dark cloud bank at one edge of the horizon, so
// the threat is already visible on the title screen; `storm` is the separate whole-sky darkening.
const SKY_VERTEX = 'varying vec3 vdir; void main(){ vdir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';

const SKY_FRAGMENT = [
  'varying vec3 vdir; uniform vec3 top; uniform vec3 mid; uniform vec3 low; uniform vec3 stormCol;',
  'uniform float storm; uniform vec3 bankDir;',
  'void main(){',
  '  vec3 d = normalize(vdir);',
  '  float y = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);',
  '  vec3 c = mix(low, mid, smoothstep(0.24, 0.55, y));',
  '  c = mix(c, top, smoothstep(0.52, 0.95, y));',
  '  float az = dot(normalize(vec3(d.x, 0.0, d.z)), bankDir);',
  '  float band = smoothstep(0.46, 0.66, y) * (0.78 + 0.22 * sin(y * 22.0 + az * 6.0));',
  '  float bank = smoothstep(0.48, 0.93, az) * band;',
  '  c = mix(c, stormCol, clamp(bank, 0.0, 1.0) * 0.72);',
  '  c = mix(c, stormCol, storm * 0.74);',
  '  gl_FragColor = vec4(c, 1.0);',
  '}',
].join('\n');

export class Renderer3D {
  constructor(canvas) {
    this.scene = new THREE.Scene();
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene.fog = new THREE.Fog(new THREE.Color(CONFIG.colors.fog), 66, 210);

    this.camera = new THREE.PerspectiveCamera(CONFIG.cameraFov, 1, 0.08, 420);
    this.camera.up.set(0, 1, 0);

    this.freeCam = null;
    this.world = null;
    this.chunks = new Map();
    this.chunkGroup = new THREE.Group();
    this.scene.add(this.chunkGroup);

    this.time = 0;
    this.stormFactor = 0;
    this.stormTarget = 0;
    this.shakeTime = 0;
    this.boltTimer = 0;

    // daylight on one side, storm on the other; setStorm() mixes between the two
    this.dayPalette = {
      top: new THREE.Color(CONFIG.colors.sky),
      mid: new THREE.Color(CONFIG.colors.mid),
      low: new THREE.Color(CONFIG.colors.horizon),
      fog: new THREE.Color(CONFIG.colors.fog),
    };
    this.gloomPalette = {
      top: new THREE.Color(CONFIG.colors.stormSky),
      mid: new THREE.Color('#241b3d'),
      low: new THREE.Color('#4a3558'),
      fog: new THREE.Color(CONFIG.colors.stormFog),
    };

    this.composeSky();
    this.composeLights();
    this.composeHighlight();
    this.composeDust();
    this.composeBeacon();
    this.composeBolt();

    this.shardGroup = new THREE.Group();
    this.scene.add(this.shardGroup);
    this.fruitGroup = new THREE.Group();
    this.scene.add(this.fruitGroup);

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.gl.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- voxel chunks -----------------

  // Rebuild the whole world's meshes. Called once at boot and again on every restart.
  buildWorld(world) {
    for (const key of [...this.chunks.keys()]) this.dropChunk(key);
    this.world = world;

    const across = Math.ceil(world.sx / CHUNK);
    const deep = Math.ceil(world.sz / CHUNK);
    for (let cx = 0; cx < across; cx += 1) {
      for (let cz = 0; cz < deep; cz += 1) this.meshChunk(cx, cz);
    }

    this.syncShards();
    this.syncFruits();
    this.alignBeacon();
  }

  dropChunk(key) {
    const entry = this.chunks.get(key);
    if (!entry) return;
    for (const mesh of entry.meshes) {
      this.chunkGroup.remove(mesh);
      mesh.geometry.dispose();
    }
    this.chunks.delete(key);
  }

  // Turn one chunk of blocks into a lit mesh and, if it needs one, a glowing mesh.
  meshChunk(cx, cz) {
    const key = cx + ',' + cz;
    this.dropChunk(key);

    const world = this.world;
    const x0 = cx * CHUNK;
    const z0 = cz * CHUNK;
    const xEnd = Math.min(x0 + CHUNK, world.sx);
    const zEnd = Math.min(z0 + CHUNK, world.sz);

    const lit = { pos: [], nor: [], col: [], idx: [] };
    const glow = { pos: [], nor: [], col: [], idx: [] };

    for (let x = x0; x < xEnd; x += 1) {
      for (let z = z0; z < zEnd; z += 1) {
        for (let y = 0; y < world.sy; y += 1) {
          const id = world.get(x, y, z);
          if (!id) continue;
          const block = BLOCK(id);
          if (!block) continue;

          const emissive = isEmissive(id);
          const jitter = 0.94 + hash3(x, y, z, 17) * 0.12;

          for (const side of CUBE_SIDES) {
            const [dx, dy, dz] = side.dir;
            const neighbor = world.get(x + dx, y + dy, z + dz);
            if (neighbor && isSolid(neighbor)) continue;
            if (neighbor === id && !isSolid(id)) continue;

            const base = block.colors[side.tone];
            const light = side.dim * jitter;
            const target = emissive ? glow : lit;
            const first = target.pos.length / 3;

            for (const [qx, qy, qz] of side.quad) {
              target.pos.push(x - x0 + qx, y + qy, z - z0 + qz);
              target.nor.push(dx, dy, dz);
              target.col.push(
                Math.min(1, base[0] * light),
                Math.min(1, base[1] * light),
                Math.min(1, base[2] * light),
              );
            }
            target.idx.push(first, first + 1, first + 2, first + 2, first + 1, first + 3);
          }
        }
      }
    }

    const meshes = [];
    if (lit.pos.length) {
      meshes.push(this.placeChunkMesh(this.bufferFrom(lit), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), x0, z0));
    }
    if (glow.pos.length) {
      meshes.push(this.placeChunkMesh(this.bufferFrom(glow), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), x0, z0));
    }
    this.chunks.set(key, { meshes, cx, cz });
  }

  placeChunkMesh(geometry, material, x0, z0) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x0, 0, z0);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    this.chunkGroup.add(mesh);
    return mesh;
  }

  bufferFrom(bucket) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bucket.pos), 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(bucket.nor), 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(bucket.col), 3));
    geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(bucket.idx), 1));
    geometry.computeBoundingSphere();
    return geometry;
  }

  // A block on a chunk border also changes what its neighbour must draw.
  refreshAt(x, z) {
    const across = Math.ceil(this.world.sx / CHUNK);
    const deep = Math.ceil(this.world.sz / CHUNK);
    const baseX = Math.floor(x / CHUNK);
    const baseZ = Math.floor(z / CHUNK);

    const candidates = [[baseX, baseZ]];
    if (x % CHUNK === 0) candidates.push([baseX - 1, baseZ]);
    if (x % CHUNK === CHUNK - 1) candidates.push([baseX + 1, baseZ]);
    if (z % CHUNK === 0) candidates.push([baseX, baseZ - 1]);
    if (z % CHUNK === CHUNK - 1) candidates.push([baseX, baseZ + 1]);

    const rebuilt = new Set();
    for (const [cx, cz] of candidates) {
      if (cx < 0 || cz < 0 || cx >= across || cz >= deep) continue;
      const key = cx + ',' + cz;
      if (rebuilt.has(key)) continue;
      rebuilt.add(key);
      this.meshChunk(cx, cz);
    }
  }

  // ---------------------------------------------------------------- overlays ----------------------

  setTarget(cell) {
    if (!cell) {
      this.highlight.visible = false;
      return;
    }
    this.highlight.visible = true;
    this.highlight.position.set(cell.x + 0.5, cell.y + 0.5, cell.z + 0.5);
  }

  // ---------------------------------------------------------------- sky and light -----------------

  composeSky() {
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(220, 32, 20),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          top: { value: this.dayPalette.top.clone() },
          mid: { value: this.dayPalette.mid.clone() },
          low: { value: this.dayPalette.low.clone() },
          stormCol: { value: new THREE.Color(CONFIG.colors.stormSky) },
          storm: { value: 0 },
          bankDir: { value: new THREE.Vector3(-0.30, 0.0, -0.95).normalize() },
        },
        vertexShader: SKY_VERTEX,
        fragmentShader: SKY_FRAGMENT,
      }),
    );
    dome.frustumCulled = false;
    this.sky = dome;
    this.scene.add(dome);

    // a loose field of pale motes fills the sky gap and gives it depth
    const count = 420;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (Math.random() - 0.5) * 160;
      positions[i * 3 + 1] = Math.random() * 70 - 6;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 160;
    }
    const cloud = new THREE.BufferGeometry();
    cloud.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.motes = new THREE.Points(
      cloud,
      new THREE.PointsMaterial({ color: 0xa9c8ff, size: 0.42, transparent: true, opacity: 0.4, depthWrite: false }),
    );
    this.scene.add(this.motes);
  }

  composeLights() {
    this.hemi = new THREE.HemisphereLight(0xd6e8ff, 0x5a5470, 0.62);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xfff0cc, 1.05);
    this.sun.position.set(46, 74, 30);
    this.scene.add(this.sun);

    // cool bounce from below so the inverted isle's rock reads when the player flips
    const underLight = new THREE.DirectionalLight(0x9cbaff, 1.18);
    underLight.position.set(-30, -46, -24);
    this.scene.add(underLight);

    // warm ember bounce across the belly of the under-isle
    const emberLight = new THREE.DirectionalLight(0xffb073, 0.3);
    emberLight.position.set(22, -40, 18);
    this.scene.add(emberLight);

    this.ambient = new THREE.AmbientLight(0x6a7ba0, 0.72);
    this.scene.add(this.ambient);
  }

  composeHighlight() {
    this.highlight = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1.006, 1.006, 1.006)),
      new THREE.LineBasicMaterial({ color: 0xffe9b0, transparent: true, opacity: 0.95 }),
    );
    this.highlight.visible = false;
    this.scene.add(this.highlight);
  }

  // ---------------------------------------------------------------- break dust --------------------

  composeDust() {
    this.dustBlock = new THREE.BoxGeometry(0.17, 0.17, 0.17);
    this.dust = [];
    for (let i = 0; i < 90; i += 1) {
      const fleck = new THREE.Mesh(this.dustBlock, new THREE.MeshBasicMaterial({ color: 0xffffff }));
      fleck.visible = false;
      this.scene.add(fleck);
      this.dust.push({ mesh: fleck, life: 0, max: 1, vx: 0, vy: 0, vz: 0, spin: 0 });
    }
    this.dustPaints = new Map();
  }

  // One shared material per block colour, so a long session does not leak materials.
  paintFor(hex) {
    let coat = this.dustPaints.get(hex);
    if (!coat) {
      coat = new THREE.MeshBasicMaterial({ color: new THREE.Color(hex) });
      this.dustPaints.set(hex, coat);
    }
    return coat;
  }

  burst(x, y, z, hex, count = 9) {
    const coat = this.paintFor(hex);
    let spawned = 0;

    for (const fleck of this.dust) {
      if (fleck.life > 0) continue;
      fleck.mesh.material = coat;
      fleck.mesh.position.set(
        x + (Math.random() - 0.5) * 0.7,
        y + (Math.random() - 0.5) * 0.7,
        z + (Math.random() - 0.5) * 0.7,
      );
      fleck.vx = (Math.random() - 0.5) * 3.2;
      fleck.vy = Math.random() * 3.4 + 0.6;
      fleck.vz = (Math.random() - 0.5) * 3.2;
      fleck.spin = (Math.random() - 0.5) * 10;
      fleck.max = 0.5 + Math.random() * 0.45;
      fleck.life = fleck.max;
      fleck.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      fleck.mesh.scale.setScalar(0.7 + Math.random() * 0.9);
      fleck.mesh.visible = true;
      spawned += 1;
      if (spawned >= count) break;
    }
  }

  stepDust(dt) {
    for (const fleck of this.dust) {
      if (fleck.life <= 0) continue;
      fleck.life -= dt;
      if (fleck.life <= 0) {
        fleck.mesh.visible = false;
        continue;
      }
      fleck.vy -= 14 * dt;
      fleck.mesh.position.x += fleck.vx * dt;
      fleck.mesh.position.y += fleck.vy * dt;
      fleck.mesh.position.z += fleck.vz * dt;
      fleck.mesh.rotation.x += fleck.spin * dt;
      fleck.mesh.rotation.z += fleck.spin * 0.7 * dt;
      fleck.mesh.scale.setScalar(Math.max(0.15, fleck.life / fleck.max));
    }
  }

  // ---------------------------------------------------------------- beacon ------------------------

  composeBeacon() {
    const group = new THREE.Group();
    const lift = 1.25;

    this.beaconOrb = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.42, 1),
      new THREE.MeshBasicMaterial({ color: 0x6b5aa0 }),
    );
    this.beaconOrb.position.y = lift;
    group.add(this.beaconOrb);

    this.beaconHalo = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.95, 1),
      new THREE.MeshBasicMaterial({ color: 0x7dffe4, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.beaconHalo.position.y = lift;
    group.add(this.beaconHalo);

    this.beaconRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.78, 0.045, 6, 30),
      new THREE.MeshBasicMaterial({ color: 0x8f7dd6, transparent: true, opacity: 0.8, side: THREE.DoubleSide }),
    );
    this.beaconRing.rotation.x = Math.PI / 2;
    this.beaconRing.position.y = lift;
    group.add(this.beaconRing);

    this.beaconBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.95, 58, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xb6ffe8, transparent: true, opacity: 0.26, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.beaconBeam.position.y = 30;
    this.beaconBeam.visible = false;
    group.add(this.beaconBeam);

    // six dark motes circle the plinth, one per shard, waking as the shards come home
    this.beaconMotes = [];
    for (let i = 0; i < 6; i += 1) {
      const spark = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.14, 0),
        new THREE.MeshBasicMaterial({ color: 0x4a3f70 }),
      );
      group.add(spark);
      this.beaconMotes.push(spark);
    }

    group.visible = false;
    this.beaconGroup = group;
    this.scene.add(group);
    this.beaconLit = false;
  }

  alignBeacon() {
    if (!this.world) return;
    const anchor = this.world.beacon;
    this.beaconGroup.position.set(anchor.x, anchor.base + 3, anchor.z);
    this.beaconGroup.visible = true;
  }

  setBeaconLit(lit) {
    this.beaconLit = lit;
    const orb = this.beaconOrb.material;
    const ring = this.beaconRing.material;

    if (lit) {
      orb.color.set(0xc8fff2);
      ring.color.set(0xffe6a8);
      this.beaconBeam.visible = true;
      this.beaconHalo.material.opacity = 0.3;
    } else {
      orb.color.set(0x6b5aa0);
      ring.color.set(0x8f7dd6);
      this.beaconBeam.visible = false;
      this.beaconHalo.material.opacity = 0;
    }

    for (const spark of this.beaconMotes) {
      spark.material.color.set(lit ? 0x7dffe4 : 0x4a3f70);
    }
  }

  // ---------------------------------------------------------------- lightning ---------------------

  composeBolt() {
    this.bolt = new THREE.Group();
    const material = new THREE.MeshBasicMaterial({
      color: 0xf2fbff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const segment = new THREE.BoxGeometry(0.9, 1, 0.9);

    let lastX = 0;
    let lastY = 0;
    for (let i = 0; i < 9; i += 1) {
      const nextX = (Math.random() - 0.5) * 8;
      const nextY = lastY + 3.6 + Math.random() * 1.2;
      const length = Math.hypot(nextX - lastX, nextY - lastY);
      const piece = new THREE.Mesh(segment, material);
      piece.position.set((lastX + nextX) / 2, (lastY + nextY) / 2, 0);
      piece.scale.set(1, length, 1);
      piece.rotation.z = -Math.atan2(nextX - lastX, nextY - lastY);
      this.bolt.add(piece);
      lastX = nextX;
      lastY = nextY;
    }
    this.bolt.visible = false;
    this.bolt.frustumCulled = false;
    this.scene.add(this.bolt);
    this.flashSky = 0;
  }

  // Put a bolt ahead of the camera (or at a staged spot), with a brief white veil.
  lightning(hold = false, at = null) {
    if (at) {
      this.bolt.position.set(at.x, at.y, at.z);
      this.bolt.rotation.y = 0;
    } else {
      const heading = new THREE.Vector3();
      this.camera.getWorldDirection(heading);
      heading.y = 0;
      if (heading.lengthSq() < 1e-6) heading.set(0, 0, -1);
      heading.normalize();
      // biased to one side of the sightline, so it never appears to strike the target itself
      this.bolt.position.set(
        this.camera.position.x + heading.x * 112 - heading.z * 26,
        this.camera.position.y + 17,
        this.camera.position.z + heading.z * 112 + heading.x * 26,
      );
      this.bolt.rotation.y = Math.atan2(heading.x, heading.z);
    }
    this.bolt.visible = true;
    this.boltTimer = hold ? Infinity : 0.55;
    this.flashSky = 1;
  }

  shake(seconds = 0.5) {
    this.shakeTime = Math.max(this.shakeTime, seconds);
  }

  // ---------------------------------------------------------------- shards and fruit --------------

  syncShards() {
    while (this.shardGroup.children.length) {
      const old = this.shardGroup.children.pop();
      old.geometry?.dispose();
      old.material?.dispose();
    }
    this.shardMeshes = [];
    if (!this.world) return;

    for (const shard of this.world.shards) {
      const crystal = new THREE.Group();
      crystal.add(
        new THREE.Mesh(new THREE.OctahedronGeometry(0.44, 0), new THREE.MeshBasicMaterial({ color: 0x9dfff0 })),
        new THREE.Mesh(
          new THREE.OctahedronGeometry(0.72, 0),
          new THREE.MeshBasicMaterial({ color: 0x5ff0dc, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }),
        ),
      );
      crystal.position.set(shard.x, shard.y, shard.z);
      crystal.visible = !shard.taken;
      this.shardGroup.add(crystal);
      this.shardMeshes.push({ group: crystal, shard, spin: Math.random() * Math.PI * 2 });
    }
  }

  // Amber glowfruit: same idea as the shards, but hanging off the trees and rebuilt only with the
  // world. A collected fruit stays in the list, hidden, so nothing regrows mid-run.
  syncFruits() {
    while (this.fruitGroup.children.length) {
      const old = this.fruitGroup.children.pop();
      old.traverse?.((node) => {
        node.geometry?.dispose?.();
        node.material?.dispose?.();
      });
    }
    this.fruitMeshes = [];
    if (!this.world || !this.world.fruits) return;

    for (const fruit of this.world.fruits) {
      const orb = new THREE.Group();
      orb.add(
        new THREE.Mesh(new THREE.IcosahedronGeometry(0.30, 1), new THREE.MeshBasicMaterial({ color: 0xffd15a })),
        new THREE.Mesh(
          new THREE.IcosahedronGeometry(0.56, 1),
          new THREE.MeshBasicMaterial({ color: 0xffb13b, transparent: true, opacity: 0.36, blending: THREE.AdditiveBlending, depthWrite: false }),
        ),
      );
      orb.position.set(fruit.x, fruit.y, fruit.z);
      orb.visible = !fruit.taken;
      this.fruitGroup.add(orb);
      this.fruitMeshes.push({ group: orb, fruit, spin: Math.random() * Math.PI * 2 });
    }
  }

  // ---------------------------------------------------------------- weather -----------------------

  // 0 leaves the daylight palette alone; 1 is the deepest storm. Sky, fog and three lights all move
  // together so the clock is legible in any frame without a second weather system.
  setStorm(factor) {
    const wanted = Math.max(0, Math.min(1, factor || 0));
    this.stormTarget = wanted;
    this.stormFactor += (wanted - this.stormFactor) * 0.08;
    const mix = this.stormFactor;

    const sky = this.sky.material.uniforms;
    sky.top.value.copy(this.dayPalette.top).lerp(this.gloomPalette.top, mix);
    sky.mid.value.copy(this.dayPalette.mid).lerp(this.gloomPalette.mid, mix);
    sky.low.value.copy(this.dayPalette.low).lerp(this.gloomPalette.low, mix);
    sky.storm.value = mix;

    this.scene.fog.color.copy(this.dayPalette.fog).lerp(this.gloomPalette.fog, mix);
    this.hemi.intensity = 0.62 * (1 - 0.42 * mix);
    this.sun.intensity = 1.05 * (1 - 0.62 * mix);
    this.ambient.intensity = 0.72 * (1 - 0.28 * mix);
  }

  // ---------------------------------------------------------------- camera ------------------------

  stageCamera(pos, target, up) {
    this.freeCam = {
      pos: new THREE.Vector3(pos.x, pos.y, pos.z),
      target: new THREE.Vector3(target.x, target.y, target.z),
      up: new THREE.Vector3(up?.x ?? 0, up?.y ?? 1, up?.z ?? 0),
    };
  }

  clearCamera() {
    this.freeCam = null;
  }

  updateCamera(player, dt) {
    if (this.freeCam) {
      this.camera.position.copy(this.freeCam.pos);
      this.camera.up.copy(this.freeCam.up);
      this.camera.lookAt(this.freeCam.target);
      this.jolt(dt);
      return;
    }

    const eye = player.eye();
    const facing = player.forward();
    const bob = player.onGround ? Math.sin(player.bob) * 0.03 : 0;
    this.camera.position.set(eye.x, eye.y + player.upSign * bob, eye.z);
    this.camera.up.set(0, player.upSign, 0);
    this.camera.lookAt(eye.x + facing.x, eye.y + facing.y, eye.z + facing.z);
    this.jolt(dt);
  }

  // A decaying tremor of the viewpoint when the storm lands. The body itself never moves.
  jolt(dt) {
    if (this.shakeTime <= 0) return;
    this.shakeTime = Math.max(0, this.shakeTime - dt);
    const amount = this.shakeTime * 1.6;
    this.camera.position.x += (Math.random() - 0.5) * amount;
    this.camera.position.y += (Math.random() - 0.5) * amount;
    this.camera.position.z += (Math.random() - 0.5) * amount;
  }

  // ---------------------------------------------------------------- frame -------------------------

  update(dt) {
    this.time += dt;

    this.sky.position.copy(this.camera.position);
    this.motes.rotation.y += dt * 0.008;
    this.stepDust(dt);

    if (this.boltTimer && this.boltTimer !== Infinity) {
      this.boltTimer = Math.max(0, this.boltTimer - dt);
      if (this.boltTimer <= 0) this.bolt.visible = false;
    }
    if (this.flashSky > 0) this.flashSky = Math.max(0, this.flashSky - dt * 3.2);

    // ease the weather here as well, so setStorm can be called at any rate
    this.setStorm(this.stormTarget);

    if (this.shardMeshes) {
      for (const crystal of this.shardMeshes) {
        crystal.group.visible = !crystal.shard.taken;
        crystal.group.rotation.y += dt * 0.9 + 0.004;
        crystal.group.position.y = crystal.shard.y + Math.sin(this.time * 1.6 + crystal.spin) * 0.09;
      }
    }

    if (this.fruitMeshes) {
      for (const fruit of this.fruitMeshes) {
        fruit.group.visible = !fruit.fruit.taken;
        fruit.group.rotation.y += dt * 0.55;
        fruit.group.position.y = fruit.fruit.y + Math.sin(this.time * 1.4 + fruit.spin) * 0.06;
      }
    }

    if (this.beaconOrb) {
      this.beaconOrb.rotation.y += dt * (this.beaconLit ? 1.8 : 0.5);
      this.beaconOrb.rotation.x += dt * 0.32;
      this.beaconRing.rotation.z += dt * 0.7;

      this.beaconMotes.forEach((spark, i) => {
        const angle = this.time * 0.9 + (i / 6) * Math.PI * 2;
        spark.position.set(Math.cos(angle) * 1.15, 1.25 + Math.sin(angle * 1.4) * 0.32, Math.sin(angle) * 1.15);
        spark.rotation.y += dt * 1.4;
      });

      const pulse = this.beaconLit ? 0.5 + Math.sin(this.time * 4) * 0.1 : 0.36;
      this.beaconOrb.scale.setScalar(pulse + 0.75);
      this.beaconHalo.scale.setScalar(1 + Math.sin(this.time * 3) * 0.08);
      this.beaconBeam.material.opacity = 0.36 + Math.sin(this.time * 2.2) * 0.08;
    }
  }

  render() {
    this.gl.render(this.scene, this.camera);
  }
}
