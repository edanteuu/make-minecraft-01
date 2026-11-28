// Staged scenes for the screenshots: ?shot=start | play | flip | end. Each one sets the game into a
// deterministic pose so a screenshot shows the part of the game it is meant to show. Nothing here is
// used in a real run — a normal load ignores all of it.
import { CONFIG } from './config.js';
import { B } from './blocks.js';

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

// Clear the decorative hangroots out of a camera's view (staging only; they are not mineable).
function clearRoots(game, x0, y0, z0, x1, y1, z1) {
  for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) {
      for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) {
        if (game.world.get(x, y, z) === B.ROOT) game.setBlock(x, y, z, B.AIR);
      }
    }
  }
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

export function applyShot(name, game) {
  const world = game.world;
  const cx = world.sx / 2;
  const cz = world.sz / 2;

  if (name === 'start') {
    game.mode = 'title';
    game.hud.setVisible(false);
    game.hud.clearToast();
    game.hud.showTitle();
    game.renderer.stageCamera(
      { x: cx + 49, y: 30, z: cz + 44 },
      { x: cx - 2, y: 25.5, z: cz - 4 },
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
    const px = camp.x + 1;
    const pz = camp.z - 12;
    const py = world.lowerTop(px, pz) + 1;

    // a plank path laid out from camp toward the viewer; the block under the crosshair is one placed
    for (let i = 0; i < 6; i++) {
      game.setBlock(camp.x, camp.y + 1, camp.z - 3 - i, B.PLANK);
      game.setBlock(camp.x - 1, camp.y + 1, camp.z - 3 - i, B.PLANK);
    }
    // a small arch of ashbrick beside the path, with a glowmoss lamp
    game.setBlock(camp.x - 2, camp.y + 1, camp.z - 4, B.ASHBRICK);
    game.setBlock(camp.x - 2, camp.y + 2, camp.z - 4, B.ASHBRICK);
    game.setBlock(camp.x - 2, camp.y + 3, camp.z - 4, B.GLOW);
    // a block dug out of the grass beside the path
    game.setBlock(px - 3, world.lowerTop(px - 3, pz + 5), pz + 5, B.AIR);

    const eyeY = py + CONFIG.eyeHeight;
    const aim = lookAngles(px + 0.5, eyeY, pz + 0.5, { x: camp.x + 0.5, y: camp.y + 1.35, z: camp.z - 6.5 }, -1);
    stagePlayer(game, px + 0.5, py, pz + 0.5, aim.yaw, aim.pitch, -1);

    game.inventory[B.PLANK] = 9;
    game.inventory[B.ASHBRICK] = 14;
    game.inventory[B.SLATE] = 6;
    game.inventory[B.GLOW] = 4;
    game.hud.setInventory(game.inventory);
    game.elapsed = 24;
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
      if (s.isle === 'lower' && taken < 2) {
        s.taken = true;
        taken++;
      }
    }
    game.shards = taken;

    // stand under the inverted isle with an upper shard ahead and the open gap beyond the rim
    const shard = world.shards.find((s) => s.isle === 'upper' && s.dx === 48) || world.shards[3];
    const px = shard.dx - 1;
    const pz = shard.dz - 6;
    const floor = world.ceilingAt(px, pz);
    carveAir(game, px - 2, floor - 4, pz - 2, px + 2, floor - 1, pz + 1);

    // ember flush in the ceiling around the view, so the rich side is obvious
    for (const [ox, oz] of [[-2, 3], [2, 4], [-3, 6], [1, 7], [3, 2], [-1, 9], [2, 10], [-2, 12]]) {
      game.setBlock(px + ox, floor, pz + oz, B.EMBER);
    }
    game.setBlock(px - 1, floor, pz + 4, B.GLOW);

    const eyeY = floor - CONFIG.eyeHeight;
    const aim = lookAngles(px + 0.5, eyeY, pz + 0.5, { x: shard.x, y: shard.y + 0.4, z: shard.z }, 1);
    stagePlayer(game, px + 0.5, floor, pz + 0.5, aim.yaw, aim.pitch + 0.3, 1);

    game.inventory[B.PLANK] = 11;
    game.inventory[B.ASHBRICK] = 8;
    game.inventory[B.EMBER] = 3;
    game.hud.setInventory(game.inventory);
    game.hud.setGravity(1);
    game.elapsed = 61;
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
    game.hud.showWin({ shards: CONFIG.shardsNeeded, lives: 2, time: '3:42' });

    const b = world.beacon;
    clearRoots(game, b.x - 12, 20, b.z - 3, b.x + 8, 29, b.z + 14);
    game.renderer.stageCamera(
      { x: b.x + 5, y: b.base + 9.5, z: b.z + 11 },
      { x: b.x - 8, y: b.base + 2.5, z: b.z + 1 },
      { x: 0, y: 1, z: 0 },
    );
    return;
  }
}
