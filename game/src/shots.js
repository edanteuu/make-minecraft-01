// Staged scenes for the screenshots: ?shot=start | play | flip | end. Each one sets the game into a
// deterministic pose so a screenshot shows the part of the game it is meant to show. Nothing here is
// used in a real run — a normal load ignores all of it.
//
// v2 stages the same four scenes against the decorated world: the cover frames both isles at once, the
// play shot puts a tree, the camp and a distant shard behind a freshly broken block, and the flip shot
// hangs in the sky gap with the gap shard dead ahead and gravity turned over.
// v3 stages the storm and the glowfruit: the cover stands wide and low under a bright sky with the
// storm bank at the edge, the play shot shows the HUD storm clock and a fruit on the nearest tree, the
// flip shot holds a lightning bolt under a darkening sky with the clock in its red warning, and the win
// screen is staged with the storm pushed back to a bright 5:00.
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

// Put the nearest tree's first glowfruit on the side of its trunk the camera will see, so the play shot
// always shows the v3 fuel rather than a fruit hidden behind a trunk.
function showFruitToCamera(game, tree) {
  if (!tree) return;
  const key = tree.x + ',' + tree.z;
  const f = game.world.fruits.find((fr) => fr.tree === key && !fr.taken);
  if (!f) return;
  const p = game.player.pos;
  const a = Math.atan2(p.z - (tree.z + 0.5), p.x - (tree.x + 0.5));
  f.x = tree.x + 0.5 + Math.cos(a) * 0.95;
  f.z = tree.z + 0.5 + Math.sin(a) * 0.95;
  // sit it on the canopy, above the foreground crest, where a camera at eye level can see it
  f.y = tree.top + (tree.h || 4) + 0.4;
  // a small air pocket so a bush or leaf beside the trunk cannot swallow the glowing orb
  for (const dy of [0, 1]) {
    const cx = Math.floor(f.x);
    const cy = Math.floor(f.y) + dy;
    const cz = Math.floor(f.z);
    if (game.world.get(cx, cy, cz) !== B.AIR) game.setBlock(cx, cy, cz, B.AIR);
  }
  game.renderer.syncFruits();
}

// The most centred tree in front of the staged camera, so the glowfruit it carries lands in the play
// shot instead of behind the camera or clipped at an edge.
function frameTree(game) {
  const eye = game.player.eye();
  const f = game.player.forward();
  const up = { x: 0, y: game.player.upSign, z: 0 };
  // camera basis and the projection of a point into the frame, so the chosen fruit is not clipped
  const rx = f.y * up.z - f.z * up.y;
  const ry = f.z * up.x - f.x * up.z;
  const rz = f.x * up.y - f.y * up.x;
  const rl = Math.hypot(rx, ry, rz) || 1;
  const right = { x: rx / rl, y: ry / rl, z: rz / rl };
  const ux = right.y * f.z - right.z * f.y;
  const uy = right.z * f.x - right.x * f.z;
  const uz = right.x * f.y - right.y * f.x;
  const tanV = Math.tan((CONFIG.cameraFov * Math.PI) / 360);
  const tanH = tanV * (16 / 9);
  let best = null;
  for (const t of game.world.trees) {
    const a = Math.atan2(eye.z - (t.z + 0.5), eye.x - (t.x + 0.5));
    const fruit = { x: t.x + 0.5 + Math.cos(a) * 0.95, y: t.top + (t.h || 4) + 0.4, z: t.z + 0.5 + Math.sin(a) * 0.95 };
    const vx = fruit.x - eye.x;
    const vy = fruit.y - eye.y;
    const vz = fruit.z - eye.z;
    const z = vx * f.x + vy * f.y + vz * f.z;
    if (z < 3 || z > 34) continue;
    const ndcX = (vx * right.x + vy * right.y + vz * right.z) / (z * tanH);
    const ndcY = (vx * ux + vy * uy + vz * uz) / (z * tanV);
    if (Math.abs(ndcX) > 0.5 || Math.abs(ndcY) > 0.55) continue;
    const score = Math.abs(ndcX) * 2 + Math.abs(ndcY) * 1.5 + z * 0.03;
    if (!best || score < best.score) best = { t, score };
  }
  return best ? best.t : null;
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
    // a cover never advertises an empty feature: the best line only exists when there is a record
    try { localStorage.removeItem('upfall-best-ms'); } catch { /* storage off */ }
    game.bestMs = 0;
    game.storm.reset();
    game.hud.setStorm(game.storm.time, false);
    game.renderer.setStorm(0);
    game.hud.showTitle({ best: 0 });
    // wide and low, close enough that both isles fill the frame: green isle below, inverted isle above
    game.renderer.stageCamera(
      { x: cx + 33, y: 23, z: cz + 30 },
      { x: cx - 1, y: 27.5, z: cz - 1 },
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
    game.storm.time = 252;
    game.storm.warned = false;
    game.hud.setStorm(game.storm.time, game.storm.warn);
    game.renderer.setStorm(game.storm.stormSkyFactor());
    const framed = frameTree(game);
    showFruitToCamera(game, framed || tree);
    game.shotTree = framed || tree;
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

    // hang inside the rim looking OUT at the gap shard, so the shard and its lightning stand against the
    // open storm sky instead of the upper isle's rock; the over-island ceiling still cuts the top edge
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
    // 0:52 on the clock: red, pulsing, and the sky darker — with a held bolt so the twist and the storm
    // are both unmistakable in one small frame
    game.storm.time = 52;
    game.storm.warned = true;
    game.hud.setStorm(game.storm.time, game.storm.warn);
    game.renderer.setStorm(game.storm.stormSkyFactor());
    // anchor the bolt beside the shard in the open gap, clear of the inverted isle's rock
    // a bolt in the open gap under the isles: on an upside-down camera its lower half reads as the
    // jagged flash above the island, with the rest of the stroke lost behind the rock
    game.shotBoltAt = { x: cx, y: shard.y - 9, z: cz };
    game.shotLightning = true;
    return;
  }

  if (name === 'end') {
    for (const s of world.shards) s.taken = true;
    game.shards = CONFIG.shardsNeeded;
    game.lives = 2;
    game.elapsed = 222;
    game.storm.reset();
    game.hud.setStorm(game.storm.time, false);
    game.renderer.setStorm(0);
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
