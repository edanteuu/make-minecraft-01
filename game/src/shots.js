// Staged scenes for the screenshots: ?shot=start | play | flip | end. Each one sets the game into a
// deterministic pose so a screenshot shows the part of the game it is meant to show. Nothing here is
// used in a real run — a normal load ignores all of it.
//
// v2 stages the same four scenes against the decorated world: the cover frames both isles at once, the
// play shot puts a tree, the camp and a distant shard behind a freshly broken block, and the flip shot
// hangs in the sky gap with the gap shard dead ahead and gravity turned over.
import { CONFIG } from './config.js';
import { B, BLOCK } from './blocks.js';

function stagePlayer(game, x, y, z, yaw, pitch, gravDir) {
  const p = game.player;
  p.pos.x = x;
  p.pos.y = y;
  p.pos.z = z;
  p.vel.x = 0;
  p.vel.y = 0;
  p.vel.z = 0;
  p.yaw = yaw;
  p.pitch = pitch;
  p.gravDir = gravDir;
  p.onGround = true;
  p.flipCd = 0;
  game.voidGuard = 999;
  game.renderer.clearCamera();
}

// Look from a standing pose at a world point, in either gravity.
function lookAngles(x, y, z, target, gravDir) {
  const dx = target.x - x;
  const dy = target.y - y;
  const dz = target.z - z;
  const flat = Math.hypot(dx, dz);
  const yaw = Math.atan2(-dx, -dz);
  const upSign = -gravDir;
  const pitch = Math.asin(Math.max(-0.98, Math.min(0.98, (dy / Math.max(0.001, Math.hypot(dx, dy, dz))) * upSign)));
  return { yaw, pitch, flat };
}

function carveAir(game, x0, y0, z0, x1, y1, z1) {
  for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) {
      for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) {
        if (game.world.get(x, y, z) !== B.AIR) game.setBlock(x, y, z, B.AIR);
      }
    }
  }
}

// A burst of block dust that keeps going for as long as the shot page lives: the capture happens well
// after the staged frame, so a one-off burst would be gone before the shutter.
function keepBurst(game, x, y, z, hex, count = 5) {
  game.shotBurst = { x, y, z, hex, count };
  if (game.shotBurstTimer) return;
  game.shotBurstTimer = setInterval(() => {
    const b = game.shotBurst;
    if (b) game.renderer.burst(b.x, b.y, b.z, b.hex, b.count);
  }, 150);
}

// A tree that sits roughly between the camp and the green isle's one remaining nook, so the play shot
// has a canopy behind the deck.
function treeOnSightline(world, camp, shard) {
  const dx = shard.x - camp.x;
  const dz = shard.z - camp.z;
  const len = Math.hypot(dx, dz) || 1;
  let best = null;
  for (const t of world.trees) {
    const dCamp = Math.hypot(t.x - camp.x, t.z - camp.z);
    if (dCamp < 4 || dCamp > 15) continue;
    const off = Math.abs(((t.x - camp.x) * dz - (t.z - camp.z) * dx) / len);
    const score = off + Math.abs(dCamp - 9) * 0.4;
    if (!best || score < best.score) best = { ...t, dCamp, off, score };
  }
  return best;
}

export function applyShot(name, game) {
  const world = game.world;
  const cx = world.sx / 2;
  const cz = world.sz / 2;

  if (name === 'start') {
    game.mode = 'title';
    game.hud.setVisible(false);
    game.hud.clearToast();
    game.hud.showTitle({ best: game.bestMs });
    // wide and level with the gap, so the green isle sits under the sky and the inverted isle over it
    game.renderer.stageCamera(
      { x: cx + 44, y: 22, z: cz + 40 },
      { x: cx - 1, y: 27, z: cz - 1 },
      { x: 0, y: 1, z: 0 },
    );
    return;
  }

  if (name === 'play') {
    game.mode = 'playing';
    game.hud.hideScreen();
    game.hud.clearToast();
    game.hud.setVisible(true);
    game.input.enabled = true;

    const camp = world.camp;
    const nook = world.shards.find((s) => s.isle === 'lower') || world.shards[0];
    const tree = treeOnSightline(world, camp, nook);

    // Stand back from the camp along the bearing of the one green-isle nook, so the frame holds the
    // broken block, the camp and a tree, with the shard's direction beyond. Bearings are tried until
    // one has no tree within reach of the camera, or a trunk would fill the shot.
    const bearing = Math.atan2(nook.z - camp.z, nook.x - camp.x);
    let pose = null;
    for (let k = 0; k < 16 && !pose; k++) {
      const ang = bearing + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.2;
      const cx2 = Math.round(camp.x - Math.cos(ang) * 11.5);
      const cz2 = Math.round(camp.z - Math.sin(ang) * 11.5);
      const py2 = world.lowerTop(cx2, cz2) + 1;
      if (py2 < 10) continue;
      let clear = true;
      for (const t of world.trees) if (Math.hypot(t.x - cx2, t.z - cz2) < 4.5) clear = false;
      if (!clear) continue;
      pose = { px: cx2, pz: cz2, py: py2, ang };
    }
    if (!pose) {
      const px2 = Math.round(camp.x + 11);
      pose = { px: px2, pz: camp.z, py: world.lowerTop(px2, camp.z) + 1, ang: bearing };
    }
    const { px, pz, py, ang } = pose;

    // a plank step just ahead of the player: one block knocked out of it, dust still hanging
    const bx = Math.round(px + Math.cos(ang) * 3);
    const bz = Math.round(pz + Math.sin(ang) * 3);
    const base = world.lowerTop(bx, bz) + 1;
    game.setBlock(bx, base, bz, B.PLANK);
    keepBurst(game, bx + 0.5, base + 1.4, bz + 0.5, BLOCK(B.PLANK).topHex, 6);

    // a low arch of ashbrick beside the deck, with a glowmoss lamp, so the camp reads as built
    game.setBlock(camp.x - 2, camp.y + 1, camp.z - 4, B.ASHBRICK);
    game.setBlock(camp.x - 2, camp.y + 2, camp.z - 4, B.ASHBRICK);
    game.setBlock(camp.x - 2, camp.y + 3, camp.z - 4, B.GLOW);

    const eyeY = py + CONFIG.eyeHeight;
    const aim = lookAngles(px + 0.5, eyeY, pz + 0.5, { x: bx + 0.5, y: base + 1.15, z: bz + 0.5 }, -1);
    stagePlayer(game, px + 0.5, py, pz + 0.5, aim.yaw, aim.pitch, -1);

    game.inventory[B.PLANK] = 9;
    game.inventory[B.ASHBRICK] = 14;
    game.inventory[B.SLATE] = 6;
    game.inventory[B.GLOW] = 4;
    game.inventory[B.MOSS] = 5;
    game.hud.setInventory(game.inventory);
    game.elapsed = 84;
    game.shotTree = tree;
    return;
  }

  if (name === 'flip') {
    game.mode = 'playing';
    game.hud.hideScreen();
    game.hud.clearToast();
    game.hud.setVisible(true);
    game.input.enabled = true;

    // two shards already home, so the HUD shows progress
    let taken = 0;
    for (const s of world.shards) {
      if ((s.isle === 'lower' || s.isle === 'upper') && taken < 2) {
        s.taken = true;
        taken++;
      }
    }
    game.shards = taken;

    // float out past the green rim, in the open gap, with the gap shard dead ahead and gravity up
    const shard = world.shards.find((s) => s.isle === 'gap') || world.shards[3];
    const ux = shard.x - cx;
    const uz = shard.z - cz;
    const ul = Math.hypot(ux, uz) || 1;
    const px = shard.x + (ux / ul) * 6;
    const pz = shard.z + (uz / ul) * 6;
    const py = shard.y - 1.2;

    const eyeY = py - CONFIG.eyeHeight;
    const aim = lookAngles(px, eyeY, pz, { x: shard.x, y: shard.y, z: shard.z }, 1);
    stagePlayer(game, px, py, pz, aim.yaw, aim.pitch, 1);
    game.shotHold = true; // hang in the gap: no gravity, no drift

    game.inventory[B.PLANK] = 11;
    game.inventory[B.ASHBRICK] = 8;
    game.inventory[B.EMBER] = 3;
    game.hud.setInventory(game.inventory);
    game.hud.setGravity(1);
    game.elapsed = 147;
    return;
  }

  if (name === 'end') {
    for (const s of world.shards) s.taken = true;
    game.shards = CONFIG.shardsNeeded;
    game.lives = 2;
    game.elapsed = 222;
    game.renderer.setBeaconLit(true);
    game.renderer.syncShards();
    game.mode = 'won';
    game.hud.clearToast();
    game.hud.setVisible(false);
    game.hud.showWin({
      shards: CONFIG.shardsNeeded,
      lives: 2,
      time: '3:42',
      best: 222000,
      isBest: true,
    });

    const b = world.beacon;
    game.renderer.stageCamera(
      { x: b.x + 7, y: b.base + 5, z: b.z + 12 },
      { x: b.x - 2, y: b.base + 6.5, z: b.z - 1 },
      { x: 0, y: 1, z: 0 },
    );
    return;
  }
}
