// Boot and the round loop: title, play, pause, win, lose. This file owns the rules — shards, lives, the
// beacon, mining and placing — while world.js, player.js, render.js, hud.js and audio.js own the parts.
// v2 also owns the record: the fastest win is kept in localStorage (upfall-best-ms) and shown on the
// title screen and the win screen, so a finished run leaves a number to chase.
// v3 runs the storm (storm.js): each shard buys 60 s, each glowfruit 20 s, and at 0:00 the storm takes a
// life and restarts its clock at 2:00 — pressure that can never soft-lock the run.
import { CONFIG } from './config.js';
import { World } from './world.js';
import { Player } from './player.js';
import { Renderer3D } from './render.js';
import { Hud } from './hud.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { Storm, SHARD_PUSH_SECONDS, FRUIT_PUSH_SECONDS } from './storm.js';
import { B, BLOCK, HOTBAR, STARTING_KIT, isMineable } from './blocks.js';
import { applyShot } from './shots.js';

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const SHOT_SEED = Number(params.get('seed') || CONFIG.seed);

const BEST_KEY = 'upfall-best-ms';

// Fastest win so far, in milliseconds; 0 when this browser has never finished a run.
function readBestMs() {
  try {
    const v = Number(localStorage.getItem(BEST_KEY));
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch {
    return 0;
  }
}

function saveBestMs(ms) {
  try {
    localStorage.setItem(BEST_KEY, String(Math.round(ms)));
  } catch {
    // a browser with storage blocked still plays; the record just does not stick
  }
}

function formatMs(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Walk a ray through the voxel grid and stop at the first block the eye can see. Returns the block and
// the face it was entered through, so placing can put a block against that face.
function pickBlock(world, origin, dir, maxDist) {
  let x = Math.floor(origin.x);
  let y = Math.floor(origin.y);
  let z = Math.floor(origin.z);
  const sx = dir.x > 0 ? 1 : -1;
  const sy = dir.y > 0 ? 1 : -1;
  const sz = dir.z > 0 ? 1 : -1;
  const ddx = Math.abs(dir.x) < 1e-9 ? Infinity : Math.abs(1 / dir.x);
  const ddy = Math.abs(dir.y) < 1e-9 ? Infinity : Math.abs(1 / dir.y);
  const ddz = Math.abs(dir.z) < 1e-9 ? Infinity : Math.abs(1 / dir.z);
  let tx = dir.x === 0 ? Infinity : ((sx > 0 ? x + 1 - origin.x : origin.x - x) * ddx);
  let ty = dir.y === 0 ? Infinity : ((sy > 0 ? y + 1 - origin.y : origin.y - y) * ddy);
  let tz = dir.z === 0 ? Infinity : ((sz > 0 ? z + 1 - origin.z : origin.z - z) * ddz);
  let nx = 0;
  let ny = 0;
  let nz = 0;
  let dist = 0;
  for (let i = 0; i < 220 && dist <= maxDist; i++) {
    const id = world.get(x, y, z);
    if (id && id !== B.SKYGLASS) {
      return { x, y, z, id, nx, ny, nz, dist };
    }
    if (tx < ty && tx < tz) {
      x += sx;
      dist = tx;
      tx += ddx;
      nx = -sx;
      ny = 0;
      nz = 0;
    } else if (ty < tz) {
      y += sy;
      dist = ty;
      ty += ddy;
      nx = 0;
      ny = -sy;
      nz = 0;
    } else {
      z += sz;
      dist = tz;
      tz += ddz;
      nx = 0;
      ny = 0;
      nz = -sz;
    }
  }
  return null;
}

class Game {
  constructor() {
    this.canvas = document.getElementById('view');
    this.world = new World(SHOT ? SHOT_SEED : CONFIG.seed);
    this.player = new Player(this.world);
    this.renderer = new Renderer3D(this.canvas);
    this.audio = new Sound();
    this.hud = new Hud(document.getElementById('hud'), document.getElementById('screen'), {
      onPlay: () => this.start(),
      onResume: () => this.resume(),
      onRestart: () => this.restart(),
      onHover: () => this.audio.ui(),
    });
    this.input = new Input(this.canvas, {
      onFlip: () => this.flipGravity(),
      onPause: () => this.togglePause(),
      onRestart: () => this.restart(),
      onHotbar: (i) => this.select(i),
      onHotbarCycle: (d) => this.select((this.selected + d + HOTBAR.length) % HOTBAR.length),
      onMine: () => this.mine(),
      onPlace: () => this.place(),
      onLockChange: (locked) => {
        this.input.mouseLeft = false;
        this.input.mouseRight = false;
        if (!locked && this.mode === 'playing') this.pause();
      },
    });

    this.renderer.buildWorld(this.world);
    this.mode = 'title';
    this.shards = 0;
    this.lives = CONFIG.lives;
    this.storm = new Storm();
    this.bestMs = readBestMs();
    this.elapsed = 0;
    this.selected = 3;
    this.inventory = { ...STARTING_KIT };
    this.mineCd = 0;
    this.placeCd = 0;
    this.voidGuard = 1;
    this.target = null;
    this.winTimer = -1;
    this.titleT = 0;
    this.frames = 0;
    this.shotReadySent = false;

    this.hud.setVisible(false);
    this.hud.showTitle({ best: this.bestMs });
    this.loop = this.loop.bind(this);
    this.last = performance.now();

    if (SHOT) {
      window.__shotMode = SHOT;
      applyShot(SHOT, this);
    } else {
      this.titleOrbit(0);
    }
    requestAnimationFrame(this.loop);
  }

  // ---- run control -------------------------------------------------------------------------------
  start() {
    this.audio.unlock();
    if (this.mode === 'won' || this.mode === 'lost') {
      this.restart();
      return;
    }
    this.mode = 'playing';
    this.hud.hideScreen();
    this.hud.setVisible(true);
    this.input.enabled = true;
    this.renderer.clearCamera();
    this.input.requestLock();
    this.hud.setStorm(this.storm.time, this.storm.warn);
    this.hud.toast('G falls up · shards and glowfruit push the storm back', 2800);
  }

  pause() {
    if (this.mode !== 'playing') return;
    this.mode = 'paused';
    this.input.enabled = false;
    this.input.releaseLock();
    this.hud.showPause();
  }

  resume() {
    if (this.mode !== 'paused') return;
    this.mode = 'playing';
    this.hud.hideScreen();
    this.input.enabled = true;
    this.audio.unlock();
    this.input.requestLock();
  }

  togglePause() {
    if (this.mode === 'playing') this.pause();
    else if (this.mode === 'paused') this.resume();
  }

  restart() {
    this.resetRun();
    this.mode = 'playing';
    this.hud.hideScreen();
    this.hud.setVisible(true);
    this.input.enabled = true;
    this.renderer.clearCamera();
    this.input.requestLock();
    this.audio.unlock();
  }

  resetRun() {
    this.world.reset();
    this.renderer.buildWorld(this.world);
    this.player.reset();
    this.shards = 0;
    this.lives = CONFIG.lives;
    this.storm.reset();
    this.hud.setStorm(this.storm.time, this.storm.warn);
    this.elapsed = 0;
    this.selected = 3;
    this.inventory = { ...STARTING_KIT };
    this.voidGuard = 1;
    this.winTimer = -1;
    this.target = null;
    this.renderer.setBeaconLit(false);
    this.renderer.setTarget(null);
    this.hud.setShards(0, CONFIG.shardsNeeded);
    this.hud.setLives(this.lives, CONFIG.lives);
    this.hud.setInventory(this.inventory);
    this.hud.setSelected(this.selected);
  }

  // ---- actions -----------------------------------------------------------------------------------
  select(i) {
    this.selected = ((i % HOTBAR.length) + HOTBAR.length) % HOTBAR.length;
    this.hud.setSelected(this.selected);
    this.audio.ui();
  }

  flipGravity() {
    if (this.mode !== 'playing') return;
    if (this.player.flip()) {
      this.audio.flip();
      this.hud.flash();
      const up = this.player.gravDir > 0;
      this.hud.toast(up ? 'GRAVITY UP — the inverted isle has you' : 'GRAVITY DOWN — back to the green', 1800);
    }
  }

  mine() {
    if (this.mode !== 'playing' || this.mineCd > 0) return;
    const hit = this.target;
    if (!hit) return;
    this.mineCd = CONFIG.mineCooldown;
    const block = BLOCK(hit.id);
    if (!block || !isMineable(hit.id)) {
      this.audio.deny();
      return;
    }
    this.setBlock(hit.x, hit.y, hit.z, B.AIR);
    this.renderer.burst(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, block.topHex, 10);
    this.audio.breakBlock();
    if (HOTBAR.includes(hit.id)) {
      this.inventory[hit.id] = (this.inventory[hit.id] | 0) + 1;
      this.hud.setInventory(this.inventory);
    }
    this.hud.toast(`${block.name} +1`, 850);
  }

  place() {
    if (this.mode !== 'playing' || this.placeCd > 0) return;
    const hit = this.target;
    if (!hit) return;
    this.placeCd = CONFIG.placeCooldown;
    const id = HOTBAR[this.selected];
    const block = BLOCK(id);
    if ((this.inventory[id] | 0) <= 0) {
      this.audio.deny();
      this.hud.toast(`No ${block.name} left — mine some`, 1300);
      return;
    }
    const px = hit.x + hit.nx;
    const py = hit.y + hit.ny;
    const pz = hit.z + hit.nz;
    if (this.world.get(px, py, pz) !== B.AIR) return;
    if (this.blockHitsPlayer(px, py, pz)) {
      this.audio.deny();
      return;
    }
    this.setBlock(px, py, pz, id);
    this.inventory[id] -= 1;
    this.hud.setInventory(this.inventory);
    this.audio.placeBlock();
    this.renderer.burst(px + 0.5, py + 0.5, pz + 0.5, block.sideHex, 4);
  }

  setBlock(x, y, z, id) {
    this.world.set(x, y, z, id);
    this.renderer.refreshAt(x, z);
    if (id === B.SKYGLASS || this.world.get(x, y, z) === B.SKYGLASS) this.renderer.syncShards();
  }

  blockHitsPlayer(x, y, z) {
    const p = this.player;
    const b = p.bodyBox();
    const bx0 = x;
    const bx1 = x + 1;
    const by0 = y;
    const by1 = y + 1;
    const bz0 = z;
    const bz1 = z + 1;
    return b.minX < bx1 && b.maxX > bx0 && b.minY < by1 && b.maxY > by0 && b.minZ < bz1 && b.maxZ > bz0;
  }

  // ---- events ------------------------------------------------------------------------------------
  // `cause` is 'void' (a fall) or 'storm' (the 0:00 strike). A storm hit never moves the body: the
  // clock restarts at 2:00, the sky partly clears, and only a heart is spent.
  loseLife(cause = 'void') {
    if (this.lives <= 0) return;
    this.lives -= 1;
    if (cause !== 'storm') this.audio.fall();
    this.hud.setLives(this.lives, CONFIG.lives);
    this.hud.flash();
    if (this.lives <= 0) {
      this.mode = 'lost';
      this.input.enabled = false;
      this.input.releaseLock();
      this.hud.setVisible(false);
      this.hud.showLose({ shards: this.shards, time: this.timeText() });
      this.audio.lose();
      return;
    }
    if (cause === 'storm') {
      this.hud.toast(`THE STORM TOOK A LIFE — ${this.lives} left`, 2200);
      this.voidGuard = Math.max(this.voidGuard, 0.6);
      this.renderer.setBeaconLit(this.shards >= CONFIG.shardsNeeded);
      return;
    }
    this.hud.toast(`THE VOID TOOK A LIFE — ${this.lives} left`, 2200);
    this.player.reset();
    this.voidGuard = 1.2;
    this.renderer.clearCamera();
    this.renderer.setBeaconLit(this.shards >= CONFIG.shardsNeeded);
  }

  timeText() {
    const s = Math.floor(this.elapsed);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  // ---- frame -------------------------------------------------------------------------------------
  titleOrbit(dt) {
    if (SHOT === 'start') return;
    this.titleT += dt;
    const cx = this.world.sx / 2;
    const cz = this.world.sz / 2;
    const r = 58;
    const a = this.titleT * 0.09 + 0.6;
    this.renderer.stageCamera(
      { x: cx + Math.cos(a) * r, y: 33 + Math.sin(this.titleT * 0.35) * 3, z: cz + Math.sin(a) * r },
      { x: cx, y: 26, z: cz },
      { x: 0, y: 1, z: 0 },
    );
  }

  compassText() {
    const eye = this.player.eye();
    let best = null;
    let bestD = Infinity;
    for (const s of this.world.shards) {
      if (s.taken) continue;
      const d = Math.hypot(s.x - eye.x, s.y - eye.y, s.z - eye.z);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    if (!best) return { text: 'beacon <span>ready</span>', angle: 0 };
    const dx = best.x - eye.x;
    const dz = best.z - eye.z;
    const yaw = this.player.yaw;
    const rightSign = this.player.gravDir > 0 ? -1 : 1;
    const rightX = Math.cos(yaw) * rightSign;
    const rightZ = -Math.sin(yaw) * rightSign;
    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    const sx = dx * rightX + dz * rightZ;
    const fz = dx * fwdX + dz * fwdZ;
    const angle = Math.atan2(sx, fz);
    const deg = (Math.atan2(dx, -dz) * 180) / Math.PI;
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const dir = dirs[Math.round(((deg + 360) % 360) / 45) % 8];
    // the two moved shards get a one-word hint, so the compass teaches the twist as well as pointing
    const hint = best.isle === 'gap' ? ' · flip up' : best.isle === 'bridge' ? ' · bridge out' : '';
    return { text: `nearest shard <span>${Math.round(bestD)}m ${dir}</span>${hint ? `<i>${hint}</i>` : ''}`, angle };
  }

  loop(now) {
    requestAnimationFrame(this.loop);
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (!Number.isFinite(dt) || dt < 0) dt = 0.016;
    dt = Math.min(dt, 0.05);
    this.step(dt);
    this.renderer.render();
    this.frames += 1;
    if (SHOT && this.frames > 6 && !this.shotReadySent) {
      this.shotReadySent = true;
      window.__shotReady = true;
    }
  }

  step(dt) {
    this.mineCd = Math.max(0, this.mineCd - dt);
    this.placeCd = Math.max(0, this.placeCd - dt);

    if (this.mode === 'playing') {
      this.elapsed += dt;
      this.voidGuard = Math.max(0, this.voidGuard - dt);

      // v3: the storm clock. A warning at 1:00, a strike at 0:00; the run itself only ever loses a heart.
      const stormEv = this.storm.stormTick(dt);
      if (stormEv && stormEv.type === 'warning') {
        this.audio.thunder();
        this.renderer.lightning();
        this.hud.flash();
        this.hud.toast('THE STORM IS CLOSE — 1:00', 2400);
      } else if (stormEv && stormEv.type === 'strike') {
        this.storm.stormStrike();
        this.audio.thunder();
        this.renderer.lightning();
        this.renderer.shake(0.6);
        this.hud.flash();
        this.loseLife('storm');
      }
      this.hud.setStorm(this.storm.time, this.storm.warn);
      const events = [];
      this.input.sample();
      // a staged screenshot can hold the body still (the flip shot hangs in the open gap, where
      // gravity would otherwise carry it up out of frame before the shutter)
      if (!this.shotHold) this.player.update(dt, this.input, events);

      for (const ev of events) {
        if (ev.type === 'flip') {
          this.audio.flip();
          this.hud.flash();
        } else if (ev.type === 'shard') {
          this.shards += 1;
          const gained = this.storm.pushStormBack(SHARD_PUSH_SECONDS);
          this.hud.setStorm(this.storm.time, this.storm.warn);
          this.audio.shard();
          this.hud.toast(`SKY-SHARD ${this.shards} / ${CONFIG.shardsNeeded}${gained > 1 ? ` — STORM +${Math.round(gained)}s` : ''}`, 2200);
          if (this.shards >= CONFIG.shardsNeeded) {
            this.renderer.setBeaconLit(true);
            this.audio.win();
            this.winTimer = 1.35;
          }
        } else if (ev.type === 'fruit') {
          const gained = this.storm.pushStormBack(FRUIT_PUSH_SECONDS);
          this.hud.setStorm(this.storm.time, this.storm.warn);
          this.audio.fruit();
          this.hud.toast(gained > 1 ? `GLOWFRUIT +${Math.round(gained)}s — STORM PUSHED BACK` : 'GLOWFRUIT — the clock is already full', 2000);
        } else if (ev.type === 'void') {
          if (this.voidGuard <= 0) this.loseLife('void');
        } else if (ev.type === 'jump') {
          this.audio.jump();
        } else if (ev.type === 'land') {
          if (ev.speed > 5) {
            this.audio.land();
            if (ev.speed > 15) this.hud.flash();
          }
        }
      }

      if (this.input.mouseLeft) this.mine();
      if (this.input.mouseRight) this.place();

      const eye = this.player.eye();
      const dir = this.player.forward();
      this.target = pickBlock(this.world, eye, dir, CONFIG.reach);
      this.renderer.setTarget(this.target);
      this.hud.setTarget(this.target ? BLOCK(this.target.id)?.name ?? '' : '');
      this.hud.setCrosshairHot(!!this.target);
      this.hud.setShards(this.shards, CONFIG.shardsNeeded);
      this.hud.setLives(this.lives, CONFIG.lives);
      this.hud.setGravity(this.player.gravDir);
      this.hud.setInventory(this.inventory);
      this.hud.setSelected(this.selected);
      const c = this.compassText();
      this.hud.setCompass(c.text, c.angle);
      if (this.elapsed > 14) this.hud.hideHint();

      if (this.winTimer > 0) {
        this.winTimer -= dt;
        if (this.winTimer <= 0) {
          this.mode = 'won';
          this.input.enabled = false;
          this.input.releaseLock();
          this.hud.setVisible(false);
          const ms = Math.round(this.elapsed * 1000);
          const isBest = this.bestMs <= 0 || ms < this.bestMs;
          if (isBest) {
            this.bestMs = ms;
            saveBestMs(ms);
          }
          this.hud.showWin({ shards: this.shards, lives: this.lives, time: this.timeText(), best: this.bestMs, isBest });
          if (isBest) this.audio.best();
        }
      }
    } else if (this.mode === 'title') {
      this.titleOrbit(dt);
      this.hud.setGravity(this.player.gravDir);
    }

    this.renderer.setStorm(this.storm.stormSkyFactor());
    this.renderer.updateCamera(this.player, dt);
    // a staged screenshot can hold a lightning bolt in the sky after the camera is posed
    if (this.shotLightning) this.renderer.lightning(true, this.shotBoltAt);
    this.renderer.update(dt);
  }
}

window.addEventListener('load', () => {
  window.__game = new Game();
});
