// Movement and physics for the player. The important trick: the body's up is always opposite gravity,
// so the same collision code walks the green isle's floor and the inverted isle's ceiling without a
// special case. Also here: the void check, step-up, turnpads and shard pickup — and a 'land' event
// carrying the impact speed, so a hard arrival gets its own thud.
// v3 adds glowfruit pickup on the same walking-into-it path as a shard, reported as a 'fruit' event.
import { CONFIG } from './config.js';
import { B } from './blocks.js';

const EPS = 1e-3;

export class Player {
  constructor(world) {
    this.world = world;
    this.pos = { x: 0, y: 0, z: 0 };
    this.vel = { x: 0, y: 0, z: 0 };
    this.yaw = 0;
    this.pitch = 0;
    this.gravDir = -1; // -1: pulled toward the lower isle, +1: pulled up to the inverted one
    this.onGround = false;
    this.flipCd = 0;
    this.bob = 0;
    this.reset();
  }

  reset() {
    const s = this.world.spawn;
    this.pos.x = s.x;
    this.pos.y = s.y;
    this.pos.z = s.z;
    this.vel.x = 0;
    this.vel.y = 0;
    this.vel.z = 0;
    this.yaw = s.yaw;
    this.pitch = -0.1;
    this.gravDir = -1;
    this.onGround = false;
    this.flipCd = 0;
    this.bob = 0;
  }

  get upSign() {
    return -this.gravDir;
  }

  eye() {
    const u = this.upSign;
    return {
      x: this.pos.x,
      y: this.pos.y + u * CONFIG.eyeHeight,
      z: this.pos.z,
    };
  }

  forward() {
    const cp = Math.cos(this.pitch);
    const u = this.upSign;
    return {
      x: -Math.sin(this.yaw) * cp,
      y: Math.sin(this.pitch) * u,
      z: -Math.cos(this.yaw) * cp,
    };
  }

  bodyBox(px = this.pos.x, py = this.pos.y, pz = this.pos.z) {
    const u = this.upSign;
    const minY = u > 0 ? py : py - CONFIG.bodyHeight;
    const maxY = u > 0 ? py + CONFIG.bodyHeight : py;
    return {
      minX: px - CONFIG.bodyRadius,
      maxX: px + CONFIG.bodyRadius,
      minY,
      maxY,
      minZ: pz - CONFIG.bodyRadius,
      maxZ: pz + CONFIG.bodyRadius,
    };
  }

  solidCells(px = this.pos.x, py = this.pos.y, pz = this.pos.z) {
    const b = this.bodyBox(px, py, pz);
    const cells = [];
    const x0 = Math.floor(b.minX + 1e-4);
    const x1 = Math.floor(b.maxX - 1e-4);
    const y0 = Math.floor(b.minY + 1e-4);
    const y1 = Math.floor(b.maxY - 1e-4);
    const z0 = Math.floor(b.minZ + 1e-4);
    const z1 = Math.floor(b.maxZ - 1e-4);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        for (let z = z0; z <= z1; z++) {
          if (this.world.solidAt(x, y, z)) cells.push({ x, y, z });
        }
      }
    }
    return cells;
  }

  collides(px, py, pz) {
    const b = this.bodyBox(px, py, pz);
    const x0 = Math.floor(b.minX + 1e-4);
    const x1 = Math.floor(b.maxX - 1e-4);
    const y0 = Math.floor(b.minY + 1e-4);
    const y1 = Math.floor(b.maxY - 1e-4);
    const z0 = Math.floor(b.minZ + 1e-4);
    const z1 = Math.floor(b.maxZ - 1e-4);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        for (let z = z0; z <= z1; z++) {
          if (this.world.solidAt(x, y, z)) return true;
        }
      }
    }
    return false;
  }

  // Move along one axis and resolve the contact by snapping to the blocking face.
  moveAxis(axis, delta) {
    if (Math.abs(delta) < 1e-7) return false;
    const before = this.pos[axis];
    this.pos[axis] = before + delta;
    const cells = this.solidCells();
    if (!cells.length) return false;

    if (axis === 'y') {
      const u = this.upSign;
      // u > 0: the body stands above its feet. u < 0: it hangs below them, so the same block face
      // is met by the head instead of the feet.
      if (delta > 0) {
        const lowest = Math.min(...cells.map((c) => c.y));
        this.pos.y = u > 0 ? lowest - CONFIG.bodyHeight - EPS : lowest - EPS;
      } else {
        const highest = Math.max(...cells.map((c) => c.y));
        this.pos.y = u > 0 ? highest + 1 + EPS : highest + 1 + CONFIG.bodyHeight + EPS;
      }
      if (delta * this.gravDir > 0) this.onGround = true;
      this.vel.y = 0;
    } else {
      if (delta > 0) {
        const nearest = Math.min(...cells.map((c) => c[axis]));
        this.pos[axis] = nearest - CONFIG.bodyRadius - EPS;
      } else {
        const nearest = Math.max(...cells.map((c) => c[axis]));
        this.pos[axis] = nearest + 1 + CONFIG.bodyRadius + EPS;
      }
      this.vel[axis] = 0;
    }
    return true;
  }

  // Try a horizontal move; if a one-block lip blocks it, step over it like a small cliff.
  moveHorizontal(axis, delta) {
    if (Math.abs(delta) < 1e-7) return;
    if (!this.moveAxis(axis, delta)) return;
    if (!this.onGround) return;
    const raised = this.pos.y - this.gravDir * CONFIG.stepHeight;
    if (this.collides(this.pos.x, raised, this.pos.z)) return;
    const targetX = axis === 'x' ? this.pos.x + delta : this.pos.x;
    const targetZ = axis === 'z' ? this.pos.z + delta : this.pos.z;
    if (this.collides(targetX, raised, targetZ)) return;
    this.pos.y = raised;
    if (axis === 'x') this.pos.x = targetX;
    else this.pos.z = targetZ;
  }

  flip() {
    if (this.flipCd > 0) return false;
    this.gravDir *= -1;
    this.flipCd = CONFIG.flipCooldown;
    this.onGround = false;
    // the body turns over about the feet, so lift it clear of whatever was the floor (or ceiling)
    let guard = 0;
    while (this.collides(this.pos.x, this.pos.y, this.pos.z) && guard < 48) {
      this.pos.y += this.gravDir * 0.05;
      guard++;
    }
    this.vel.y = this.gravDir * 1.1;
    return true;
  }

  contactCell() {
    // the block the feet rest against, on either side of the world
    const x = Math.floor(this.pos.x + 0.5);
    const z = Math.floor(this.pos.z + 0.5);
    const y = this.gravDir < 0 ? Math.floor(this.pos.y - 0.06) : Math.floor(this.pos.y + 0.06);
    return { x, y, z };
  }

  update(dt, input, events) {
    const g = this.gravDir;
    const u = this.upSign;
    this.flipCd = Math.max(0, this.flipCd - dt);

    // --- look -----------------------------------------------------------------------------------
    const yawSign = g > 0 ? -1 : 1;
    this.yaw -= input.lookDx * 0.0023 * yawSign;
    this.pitch -= input.lookDy * 0.0023;
    const lim = Math.PI / 2 - 0.04;
    if (this.pitch > lim) this.pitch = lim;
    if (this.pitch < -lim) this.pitch = -lim;

    // --- intended horizontal motion -------------------------------------------------------------
    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    const rightSign = g > 0 ? -1 : 1;
    const rightX = Math.cos(this.yaw) * rightSign;
    const rightZ = -Math.sin(this.yaw) * rightSign;

    let wx = fwdX * input.moveZ + rightX * input.moveX;
    let wz = fwdZ * input.moveZ + rightZ * input.moveX;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) {
      wx /= wl;
      wz /= wl;
    }
    const speed = input.sprint ? CONFIG.sprintSpeed : CONFIG.walkSpeed;
    const tx = wx * speed;
    const tz = wz * speed;
    const accel = (this.onGround ? CONFIG.groundAccel : CONFIG.airAccel) * dt;
    const step = (v, t) => {
      const d = t - v;
      if (Math.abs(d) <= accel) return t;
      return v + Math.sign(d) * accel;
    };
    this.vel.x = step(this.vel.x, tx);
    this.vel.z = step(this.vel.z, tz);
    if (wl < 0.01 && this.onGround) {
      const f = Math.max(0, 1 - CONFIG.friction * dt);
      this.vel.x *= f;
      this.vel.z *= f;
    }

    // --- jump and gravity ------------------------------------------------------------------------
    if (input.jumpHeld && this.onGround) {
      this.vel.y = -g * CONFIG.jump;
      this.onGround = false;
      events.push({ type: 'jump' });
    }
    this.vel.y += g * CONFIG.gravity * dt;
    if (this.vel.y > CONFIG.terminal) this.vel.y = CONFIG.terminal;
    if (this.vel.y < -CONFIG.terminal) this.vel.y = -CONFIG.terminal;

    // --- integrate with small substeps so a fast fall never tunnels through a block ---------------
    const wasGround = this.onGround;
    const impact = Math.abs(this.vel.y);
    this.onGround = false;
    const dist = Math.max(Math.abs(this.vel.x), Math.abs(this.vel.y), Math.abs(this.vel.z)) * dt;
    const steps = Math.max(1, Math.ceil(dist / 0.24));
    const sub = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.moveAxis('y', this.vel.y * sub);
      this.moveHorizontal('x', this.vel.x * sub);
      this.moveHorizontal('z', this.vel.z * sub);
    }

    // --- probe for ground so standing still still counts ------------------------------------------
    if (!this.onGround) {
      const probeY = this.pos.y + this.gravDir * 0.06;
      if (this.collides(this.pos.x, probeY, this.pos.z)) {
        this.onGround = true;
        if (this.vel.y * this.gravDir < 0) this.vel.y = 0;
      }
    }

    if (this.onGround) {
      const hspeed = Math.hypot(this.vel.x, this.vel.z);
      this.bob += hspeed * dt * 2.1;
      if (!wasGround) events.push({ type: 'land', speed: impact });
    }

    // --- turnpads --------------------------------------------------------------------------------
    const c = this.contactCell();
    const under = this.world.get(c.x, c.y, c.z);
    if (under === B.PAD && this.flipCd <= 0 && this.onGround) {
      if (this.flip()) events.push({ type: 'flip', by: 'pad' });
    }

    // --- shards ----------------------------------------------------------------------------------
    const eye = this.eye();
    for (const shard of this.world.shards) {
      if (shard.taken) continue;
      const d = Math.hypot(shard.x - eye.x, shard.y - eye.y, shard.z - eye.z);
      if (d < CONFIG.pickupRange) {
        shard.taken = true;
        events.push({ type: 'shard', shard });
      }
    }

    // --- glowfruit: walked into, never mined; finite fuel for the storm clock ----------------------
    for (const fruit of this.world.fruits) {
      if (fruit.taken) continue;
      const d = Math.hypot(fruit.x - eye.x, fruit.y - eye.y, fruit.z - eye.z);
      if (d < CONFIG.pickupRange) {
        fruit.taken = true;
        events.push({ type: 'fruit', fruit });
      }
    }

    // --- the void ---------------------------------------------------------------------------------
    if (this.pos.y < CONFIG.voidLow || this.pos.y > CONFIG.voidHigh) {
      events.push({ type: 'void' });
    }

    // consume look deltas so they are not applied twice
    input.lookDx = 0;
    input.lookDy = 0;
  }
}
