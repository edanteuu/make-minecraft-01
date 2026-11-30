// Three.js scene, built from the world's voxel data. Each 16 x 16 column is merged into two meshes: one
// lit mesh with flat per-face shading, one unlit mesh for the blocks that glow (skyglass, ember, glowmoss,
// turnpads). Breaking a block rebuilds only that chunk. Also drawn here: the sky, the drifting motes,
// the shard crystals, the glowfruit, the camp beacon, the block highlight and the dust of a broken block.
// v3 owns the weather's look: setStorm() lerps a bright daylight sky, fog and lights toward a dark
// storm-purple bank as the 5:00 clock runs down, and lightning() + shake() stage the hit.
import { CONFIG } from './config.js';
import { BLOCK, isEmissive, isSolid } from './blocks.js';
import { hash3 } from './random.js';

const THREE = window.THREE;

const FACES = [
  { n: [1, 0, 0], sh: 0.85, kind: 'side', c: [[1, 0, 1], [1, 1, 1], [1, 0, 0], [1, 1, 0]] },
  { n: [-1, 0, 0], sh: 0.72, kind: 'side', c: [[0, 0, 0], [0, 1, 0], [0, 0, 1], [0, 1, 1]] },
  { n: [0, 1, 0], sh: 1.0, kind: 'top', c: [[0, 1, 0], [0, 1, 1], [1, 1, 0], [1, 1, 1]] },
  { n: [0, -1, 0], sh: 0.56, kind: 'bottom', c: [[1, 0, 1], [0, 0, 1], [1, 0, 0], [0, 0, 0]] },
  { n: [0, 0, 1], sh: 0.92, kind: 'side', c: [[0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]] },
  { n: [0, 0, -1], sh: 0.66, kind: 'side', c: [[1, 0, 0], [0, 0, 0], [1, 1, 0], [0, 1, 0]] },
];

export class Renderer3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene = new THREE.Scene();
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

    // the bright base palette the storm lerps away from, and the dark palette it lerps toward
    this.baseSky = {
      top: new THREE.Color(CONFIG.colors.sky),
      mid: new THREE.Color(CONFIG.colors.mid),
      low: new THREE.Color(CONFIG.colors.horizon),
      fog: new THREE.Color(CONFIG.colors.fog),
    };
    this.stormSky = {
      top: new THREE.Color(CONFIG.colors.stormSky),
      mid: new THREE.Color('#241b3d'),
      low: new THREE.Color('#4a3558'),
      fog: new THREE.Color(CONFIG.colors.stormFog),
    };

    this.buildSky();
    this.buildLights();
    this.buildHighlight();
    this.buildDust();
    this.buildBeacon();
    this.buildLightning();
    this.shardGroup = new THREE.Group();
    this.scene.add(this.shardGroup);
    this.fruitGroup = new THREE.Group();
    this.scene.add(this.fruitGroup);
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  // ---- scenery ------------------------------------------------------------------------------------
  buildSky() {
    const geo = new THREE.SphereGeometry(220, 32, 20);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: this.baseSky.top.clone() },
        mid: { value: this.baseSky.mid.clone() },
        low: { value: this.baseSky.low.clone() },
        stormCol: { value: new THREE.Color(CONFIG.colors.stormSky) },
        storm: { value: 0 },
        bankDir: { value: new THREE.Vector3(-0.30, 0.0, -0.95).normalize() },
      },
      vertexShader: 'varying vec3 vdir; void main(){ vdir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      // a dark storm-cloud bank always gathers at one edge of the sky (so the threat reads even on the
      // bright title screen), and `storm` darkens the whole dome as the 5:00 clock runs down
      fragmentShader: [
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
      ].join('\n'),
    });
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    // drifting motes in the sky gap, a depth cue between the two isles
    const count = 420;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 160;
      pos[i * 3 + 1] = Math.random() * 70 - 6;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 160;
    }
    const pgeo = new THREE.BufferGeometry();
    pgeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pmat = new THREE.PointsMaterial({ color: 0xa9c8ff, size: 0.42, transparent: true, opacity: 0.4, depthWrite: false });
    this.motes = new THREE.Points(pgeo, pmat);
    this.scene.add(this.motes);
  }

  buildLights() {
    this.hemi = new THREE.HemisphereLight(0xd6e8ff, 0x5a5470, 0.62);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff0cc, 1.05);
    this.sun.position.set(46, 74, 30);
    this.scene.add(this.sun);
    // a cool fill from underneath, so the inverted isle's ceiling is readable rock rather than a void
    // (v2 lifts it: when you flip, the underside has to read as the rich side, not a dark floor)
    const fill = new THREE.DirectionalLight(0x9cbaff, 1.18);
    fill.position.set(-30, -46, -24);
    this.scene.add(fill);
    // a warm low bounce from the ember ore, which keeps the belly of the inverted isle from going flat
    const emberBounce = new THREE.DirectionalLight(0xffb073, 0.3);
    emberBounce.position.set(22, -40, 18);
    this.scene.add(emberBounce);
    this.ambient = new THREE.AmbientLight(0x6a7ba0, 0.72);
    this.scene.add(this.ambient);
  }

  buildHighlight() {
    const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.006, 1.006, 1.006));
    const mat = new THREE.LineBasicMaterial({ color: 0xffe9b0, transparent: true, opacity: 0.95 });
    this.highlight = new THREE.LineSegments(geo, mat);
    this.highlight.visible = false;
    this.scene.add(this.highlight);
  }

  buildBeacon() {
    this.beaconGroup = new THREE.Group();
    const orbMat = new THREE.MeshBasicMaterial({ color: 0x6b5aa0 });
    this.beaconOrb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 1), orbMat);
    this.beaconOrb.position.y = 1.25;
    this.beaconGroup.add(this.beaconOrb);

    this.beaconHalo = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.95, 1),
      new THREE.MeshBasicMaterial({ color: 0x7dffe4, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.beaconHalo.position.y = 1.25;
    this.beaconGroup.add(this.beaconHalo);

    const ringMat = new THREE.MeshBasicMaterial({ color: 0x8f7dd6, transparent: true, opacity: 0.8, side: THREE.DoubleSide });
    this.beaconRing = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.045, 6, 30), ringMat);
    this.beaconRing.rotation.x = Math.PI / 2;
    this.beaconRing.position.y = 1.25;
    this.beaconGroup.add(this.beaconRing);

    const beamMat = new THREE.MeshBasicMaterial({ color: 0xb6ffe8, transparent: true, opacity: 0.26, depthWrite: false, blending: THREE.AdditiveBlending });
    this.beaconBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.95, 58, 16, 1, true), beamMat);
    this.beaconBeam.position.y = 30;
    this.beaconBeam.visible = false;
    this.beaconGroup.add(this.beaconBeam);

    // six motes circling the beacon, one for each shard, dark until the shards come home
    this.beaconMotes = [];
    for (let i = 0; i < 6; i++) {
      const mote = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.14, 0),
        new THREE.MeshBasicMaterial({ color: 0x4a3f70 }),
      );
      this.beaconGroup.add(mote);
      this.beaconMotes.push(mote);
    }

    this.beaconGroup.visible = false;
    this.scene.add(this.beaconGroup);
    this.beaconLit = false;
  }

  buildDust() {
    this.dustGeo = new THREE.BoxGeometry(0.17, 0.17, 0.17);
    this.dustMats = new Map();
    this.dust = [];
    for (let i = 0; i < 90; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const mesh = new THREE.Mesh(this.dustGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.dust.push({ mesh, life: 0, max: 1, vx: 0, vy: 0, vz: 0, spin: 0 });
    }
    this.dustMatCache = new Map();
  }

  dustMaterial(hex) {
    let m = this.dustMatCache.get(hex);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color: new THREE.Color(hex) });
      this.dustMatCache.set(hex, m);
    }
    return m;
  }

  burst(x, y, z, hex, count = 9) {
    const mat = this.dustMaterial(hex);
    let made = 0;
    for (const p of this.dust) {
      if (p.life > 0) continue;
      p.mesh.material = mat;
      p.mesh.position.set(x + (Math.random() - 0.5) * 0.7, y + (Math.random() - 0.5) * 0.7, z + (Math.random() - 0.5) * 0.7);
      p.vx = (Math.random() - 0.5) * 3.2;
      p.vy = Math.random() * 3.4 + 0.6;
      p.vz = (Math.random() - 0.5) * 3.2;
      p.spin = (Math.random() - 0.5) * 10;
      p.max = 0.5 + Math.random() * 0.45;
      p.life = p.max;
      p.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      p.mesh.scale.setScalar(0.7 + Math.random() * 0.9);
      p.mesh.visible = true;
      made++;
      if (made >= count) break;
    }
  }

  updateDust(dt) {
    for (const p of this.dust) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        continue;
      }
      p.vy -= 14 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.rotation.x += p.spin * dt;
      p.mesh.rotation.z += p.spin * 0.7 * dt;
      const k = p.life / p.max;
      p.mesh.scale.setScalar(Math.max(0.15, k));
    }
  }

  // ---- the storm's look ---------------------------------------------------------------------------
  // 0 = bright daylight, 1 = the darkest the storm gets. Drives the sky dome, the fog and the lights so the
  // clock is visible in every frame without a second weather system.
  setStorm(factor) {
    const f = Math.max(0, Math.min(1, factor || 0));
    this.stormTarget = f;
    this.stormFactor += (f - this.stormFactor) * 0.08;
    const s = this.stormFactor;
    const u = this.sky.material.uniforms;
    u.top.value.copy(this.baseSky.top).lerp(this.stormSky.top, s);
    u.mid.value.copy(this.baseSky.mid).lerp(this.stormSky.mid, s);
    u.low.value.copy(this.baseSky.low).lerp(this.stormSky.low, s);
    u.storm.value = s;
    this.scene.fog.color.copy(this.baseSky.fog).lerp(this.stormSky.fog, s);
    this.hemi.intensity = 0.62 * (1 - 0.42 * s);
    this.sun.intensity = 1.05 * (1 - 0.62 * s);
    this.ambient.intensity = 0.72 * (1 - 0.28 * s);
  }

  // A jagged bolt ahead of the camera, plus a short white flash, for the 1:00 warning and the strike.
  // `hold` keeps it up for a staged screenshot.
  lightning(hold = false, at = null) {
    if (at) {
      this.bolt.position.set(at.x, at.y, at.z);
      this.bolt.rotation.y = 0;
    } else {
      const dir = new THREE.Vector3();
      this.camera.getWorldDirection(dir);
      dir.y = 0;
      if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
      dir.normalize();
      // off to one side of the sightline, so the bolt never looks like it is striking the shard
      this.bolt.position.set(
        this.camera.position.x + dir.x * 112 - dir.z * 26,
        this.camera.position.y + 17,
        this.camera.position.z + dir.z * 112 + dir.x * 26,
      );
      this.bolt.rotation.y = Math.atan2(dir.x, dir.z);
    }
    this.bolt.visible = true;
    this.boltTimer = hold ? Infinity : 0.55;
    this.flashSky = 1;
  }

  buildLightning() {
    this.bolt = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: 0xf2fbff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const seg = new THREE.BoxGeometry(0.9, 1, 0.9);
    let x = 0;
    let y = 0;
    for (let i = 0; i < 9; i++) {
      const nx = (Math.random() - 0.5) * 8;
      const ny = y + 3.6 + Math.random() * 1.2;
      const len = Math.hypot(nx - x, ny - y);
      const m = new THREE.Mesh(seg, mat);
      m.position.set((x + nx) / 2, (y + ny) / 2, 0);
      m.scale.set(1, len, 1);
      m.rotation.z = -Math.atan2(nx - x, ny - y);
      this.bolt.add(m);
      x = nx;
      y = ny;
    }
    this.bolt.visible = false;
    this.bolt.frustumCulled = false;
    this.scene.add(this.bolt);
    this.flashSky = 0;
  }

  shake(seconds = 0.5) {
    this.shakeTime = Math.max(this.shakeTime, seconds);
  }

  // ---- the voxel world ---------------------------------------------------------------------------
  buildWorld(world) {
    for (const key of [...this.chunks.keys()]) this.killChunk(key);
    this.world = world;
    const n = Math.ceil(world.sx / CONFIG.chunk);
    const m = Math.ceil(world.sz / CONFIG.chunk);
    for (let cx = 0; cx < n; cx++) {
      for (let cz = 0; cz < m; cz++) this.makeChunk(cx, cz);
    }
    this.syncShards();
    this.syncFruits();
    this.syncBeacon();
  }

  killChunk(key) {
    const c = this.chunks.get(key);
    if (!c) return;
    for (const mesh of c.meshes) {
      this.chunkGroup.remove(mesh);
      mesh.geometry.dispose();
    }
    this.chunks.delete(key);
  }

  makeChunk(cx, cz) {
    const key = cx + ',' + cz;
    this.killChunk(key);
    const world = this.world;
    const cs = CONFIG.chunk;
    const x0 = cx * cs;
    const z0 = cz * cs;
    const pos = [];
    const nor = [];
    const col = [];
    const idx = [];
    const gpos = [];
    const gnor = [];
    const gcol = [];
    const gidx = [];

    for (let x = x0; x < Math.min(x0 + cs, world.sx); x++) {
      for (let z = z0; z < Math.min(z0 + cs, world.sz); z++) {
        for (let y = 0; y < world.sy; y++) {
          const id = world.get(x, y, z);
          if (!id) continue;
          const block = BLOCK(id);
          if (!block) continue;
          const emissive = isEmissive(id);
          const tint = 0.94 + hash3(x, y, z, 17) * 0.12;
          for (const f of FACES) {
            const nx = x + f.n[0];
            const ny = y + f.n[1];
            const nz = z + f.n[2];
            const neighbor = world.get(nx, ny, nz);
            if (neighbor && isSolid(neighbor)) continue;
            if (neighbor === id && !isSolid(id)) continue;
            const base = block.colors[f.kind];
            const shade = f.sh * tint;
            const P = emissive ? gpos : pos;
            const N = emissive ? gnor : nor;
            const C = emissive ? gcol : col;
            const I = emissive ? gidx : idx;
            const vbase = P.length / 3;
            for (const corner of f.c) {
              P.push(x - x0 + corner[0], y + corner[1], z - z0 + corner[2]);
              N.push(f.n[0], f.n[1], f.n[2]);
              C.push(
                Math.min(1, base[0] * shade),
                Math.min(1, base[1] * shade),
                Math.min(1, base[2] * shade),
              );
            }
            I.push(vbase, vbase + 1, vbase + 2, vbase + 2, vbase + 1, vbase + 3);
          }
        }
      }
    }

    const meshes = [];
    if (pos.length) {
      const geo = this.makeGeometry(pos, nor, col, idx);
      const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x0, 0, z0);
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.chunkGroup.add(mesh);
      meshes.push(mesh);
    }
    if (gpos.length) {
      const geo = this.makeGeometry(gpos, gnor, gcol, gidx);
      const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x0, 0, z0);
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.chunkGroup.add(mesh);
      meshes.push(mesh);
    }
    this.chunks.set(key, { meshes, cx, cz });
  }

  makeGeometry(p, n, c, i) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(c), 3));
    geo.setIndex(new THREE.BufferAttribute(new Uint32Array(i), 1));
    geo.computeBoundingSphere();
    return geo;
  }

  // Rebuild every chunk that touches a world column (a block on a chunk border changes its neighbour).
  refreshAt(x, z) {
    const cs = CONFIG.chunk;
    const seen = new Set();
    for (const [dx, dz] of [[0, 0], [x % cs === 0 ? -1 : 0, 0], [x % cs === cs - 1 ? 1 : 0, 0], [0, z % cs === 0 ? -1 : 0], [0, z % cs === cs - 1 ? 1 : 0]]) {
      const cx = Math.floor(x / cs) + dx;
      const cz = Math.floor(z / cs) + dz;
      if (cx < 0 || cz < 0 || cx >= Math.ceil(this.world.sx / cs) || cz >= Math.ceil(this.world.sz / cs)) continue;
      const key = cx + ',' + cz;
      if (seen.has(key)) continue;
      seen.add(key);
      this.makeChunk(cx, cz);
    }
  }

  setTarget(cell) {
    if (!cell) {
      this.highlight.visible = false;
      return;
    }
    this.highlight.visible = true;
    this.highlight.position.set(cell.x + 0.5, cell.y + 0.5, cell.z + 0.5);
  }

  // ---- shards and beacon -------------------------------------------------------------------------
  syncShards() {
    while (this.shardGroup.children.length) {
      const c = this.shardGroup.children.pop();
      c.geometry?.dispose();
      c.material?.dispose();
    }
    this.shardMeshes = [];
    if (!this.world) return;
    for (const s of this.world.shards) {
      const g = new THREE.Group();
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.44, 0),
        new THREE.MeshBasicMaterial({ color: 0x9dfff0 }),
      );
      const halo = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.72, 0),
        new THREE.MeshBasicMaterial({ color: 0x5ff0dc, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      g.add(core, halo);
      g.position.set(s.x, s.y, s.z);
      g.visible = !s.taken;
      this.shardGroup.add(g);
      this.shardMeshes.push({ group: g, shard: s, spin: Math.random() * Math.PI * 2 });
    }
  }

  // Glowfruit: amber orbs hanging from each tree's trunk, rebuilt only when the world does. A taken
  // fruit stays in the list but is hidden, so the finite fuel never respawns inside a run.
  syncFruits() {
    while (this.fruitGroup.children.length) {
      const c = this.fruitGroup.children.pop();
      c.traverse?.((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
    }
    this.fruitMeshes = [];
    if (!this.world || !this.world.fruits) return;
    for (const f of this.world.fruits) {
      const g = new THREE.Group();
      const core = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.30, 1),
        new THREE.MeshBasicMaterial({ color: 0xffd15a }),
      );
      const halo = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.56, 1),
        new THREE.MeshBasicMaterial({ color: 0xffb13b, transparent: true, opacity: 0.36, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      g.add(core, halo);
      g.position.set(f.x, f.y, f.z);
      g.visible = !f.taken;
      this.fruitGroup.add(g);
      this.fruitMeshes.push({ group: g, fruit: f, spin: Math.random() * Math.PI * 2 });
    }
  }

  syncBeacon() {
    if (!this.world) return;
    const b = this.world.beacon;
    this.beaconGroup.position.set(b.x, b.base + 3, b.z);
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
    for (const mote of this.beaconMotes) {
      mote.material.color.set(lit ? 0x7dffe4 : 0x4a3f70);
    }
  }

  // ---- camera ------------------------------------------------------------------------------------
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
      this.applyShake(dt);
      return;
    }
    const eye = player.eye();
    const f = player.forward();
    const bob = player.onGround ? Math.sin(player.bob) * 0.03 : 0;
    this.camera.position.set(eye.x, eye.y + player.upSign * bob, eye.z);
    this.camera.up.set(0, player.upSign, 0);
    this.camera.lookAt(eye.x + f.x, eye.y + f.y, eye.z + f.z);
    this.applyShake(dt);
  }

  // A short, decaying jolt of the view when the storm lands a hit. Never moves the body.
  applyShake(dt) {
    if (this.shakeTime <= 0) return;
    this.shakeTime = Math.max(0, this.shakeTime - dt);
    const k = this.shakeTime * 1.6;
    this.camera.position.x += (Math.random() - 0.5) * k;
    this.camera.position.y += (Math.random() - 0.5) * k;
    this.camera.position.z += (Math.random() - 0.5) * k;
  }

  update(dt) {
    this.time += dt;
    this.sky.position.copy(this.camera.position);
    this.motes.rotation.y += dt * 0.008;
    this.updateDust(dt);
    if (this.boltTimer && this.boltTimer !== Infinity) {
      this.boltTimer = Math.max(0, this.boltTimer - dt);
      if (this.boltTimer <= 0) this.bolt.visible = false;
    }
    if (this.flashSky > 0) this.flashSky = Math.max(0, this.flashSky - dt * 3.2);
    // the storm colours ease toward their target here too, so setStorm can be called at any rate
    this.setStorm(this.stormTarget);
    if (this.shardMeshes) {
      for (const s of this.shardMeshes) {
        s.group.visible = !s.shard.taken;
        s.group.rotation.y += dt * 0.9 + 0.004;
        s.group.position.y = s.shard.y + Math.sin(this.time * 1.6 + s.spin) * 0.09;
      }
    }
    if (this.fruitMeshes) {
      for (const f of this.fruitMeshes) {
        f.group.visible = !f.fruit.taken;
        f.group.rotation.y += dt * 0.55;
        f.group.position.y = f.fruit.y + Math.sin(this.time * 1.4 + f.spin) * 0.06;
      }
    }
    if (this.beaconOrb) {
      this.beaconOrb.rotation.y += dt * (this.beaconLit ? 1.8 : 0.5);
      this.beaconOrb.rotation.x += dt * 0.32;
      this.beaconRing.rotation.z += dt * 0.7;
      if (this.beaconMotes) {
        this.beaconMotes.forEach((mote, i) => {
          const a = this.time * 0.9 + (i / 6) * Math.PI * 2;
          mote.position.set(Math.cos(a) * 1.15, 1.25 + Math.sin(a * 1.4) * 0.32, Math.sin(a) * 1.15);
          mote.rotation.y += dt * 1.4;
        });
      }
      const pulse = this.beaconLit ? 0.5 + Math.sin(this.time * 4) * 0.1 : 0.36;
      this.beaconOrb.scale.setScalar(pulse + 0.75);
      this.beaconHalo.scale.setScalar(1 + Math.sin(this.time * 3) * 0.08);
      this.beaconBeam.material.opacity = 0.36 + Math.sin(this.time * 2.2) * 0.08;
    }
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
