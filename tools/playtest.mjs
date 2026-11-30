// Headless regression harness for Upfall Isles.
//
// Boots the real dev server, opens a throwaway headless Chrome and drives the live build over the
// Chrome DevTools Protocol: no mocks, no copied game logic. One pass walks the whole loop in order —
// title, start, gravity both ways, mining and placing, a shard, a glowfruit, the storm strike, the
// two twist shards, the void, the win, a restart and a pause — and finally insists the console
// stayed clean the whole time.
//
// Usage: node tools/playtest.mjs   (set CHROME_PATH if Chrome lives somewhere unusual)
import { spawn } from 'node:child_process';

const WEB_PORT = 8098;
const CDP_PORT = 9334;
const ORIGIN = `http://127.0.0.1:${WEB_PORT}`;
const CDP = `http://127.0.0.1:${CDP_PORT}`;
const CHROME_BIN = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const SCRATCH_DIR = `${process.env.TEMP || '/tmp'}/upfall-playtest-profile`;

const rest = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Poll a predicate until it is truthy or the budget runs out. Network and evaluate calls are
// allowed to throw while the server or the page is still coming up.
async function until(predicate, budget = 20000, gap = 120) {
  const deadline = Date.now() + budget;
  while (Date.now() < deadline) {
    try {
      const value = await predicate();
      if (value) return value;
    } catch {
      // not ready yet
    }
    await rest(gap);
  }
  return null;
}

// A tiny tally so the exit status reflects every assertion, not just the last one.
const tally = { passed: 0, failed: 0 };

function assert(label, ok, note = '') {
  if (ok) {
    tally.passed += 1;
    console.log(`PASS ${label}${note ? ' — ' + note : ''}`);
  } else {
    tally.failed += 1;
    console.log(`FAIL ${label}${note ? ' — ' + note : ''}`);
  }
}

// Page-side helpers installed once, so each scenario only names the state it needs. Keeping the
// teleport arithmetic here avoids repeating it (and drifting) across the checks.
const PROBES = `(() => {
  window.__probe = {
    place(x, y, z, grav) {
      const body = __game.player;
      body.gravDir = grav;
      body.pos.x = x;
      body.pos.y = y;
      body.pos.z = z;
      body.vel.x = 0;
      body.vel.y = 0;
      body.vel.z = 0;
      __game.voidGuard = 99;
    },
    onShard(shard) {
      const w = __game.world;
      const overhead = shard.isle === 'upper';
      const px = Math.floor(shard.x);
      const pz = Math.floor(shard.z);
      const feet = overhead ? w.ceilingAt(px, pz) : w.lowerTop(px, pz) + 1;
      this.place(shard.x, feet, shard.z, overhead ? 1 : -1);
    },
  };
  return 'probes ready';
})()`;

// One connection to the page's debug target: request/response plumbing plus the two raw event
// streams we care about (exceptions and console errors).
class Session {
  constructor(socket) {
    this.socket = socket;
    this.counter = 0;
    this.waiting = new Map();
    this.faults = [];

    socket.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.waiting.has(message.id)) {
        const settle = this.waiting.get(message.id);
        this.waiting.delete(message.id);
        settle(message);
        return;
      }
      if (message.method === 'Runtime.exceptionThrown') {
        const details = message.params.exceptionDetails;
        this.faults.push(details?.exception?.description || 'uncaught exception');
      } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        this.faults.push(message.params.args.map((arg) => arg.value ?? arg.description ?? '').join(' '));
      }
    };
  }

  command(method, params = {}) {
    return new Promise((resolve) => {
      const id = ++this.counter;
      this.waiting.set(id, resolve);
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  // Run an expression in the page and bring the primitive result back to Node.
  async evaluate(expression) {
    const reply = await this.command('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    return reply.result?.result?.value;
  }

  // A complete key press, using the same virtual-key derivation the game's input expects.
  async tap(code, keyName) {
    const virtualKey = keyName.toUpperCase().charCodeAt(0);
    await this.command('Input.dispatchKeyEvent', { type: 'keyDown', code, key: keyName, windowsVirtualKeyCode: virtualKey });
    await this.command('Input.dispatchKeyEvent', { type: 'keyUp', code, key: keyName, windowsVirtualKeyCode: virtualKey });
  }
}

async function boot() {
  const server = spawn(process.execPath, ['serve.ts', '--port', String(WEB_PORT)], { stdio: 'ignore' });
  await until(async () => (await fetch(`${ORIGIN}/index.html`)).ok);

  const chrome = spawn(CHROME_BIN, [
    '--headless=new',
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${SCRATCH_DIR}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--window-size=1280,720',
    '--force-device-scale-factor=1',
    'about:blank',
  ], { stdio: 'ignore' });

  await until(async () => (await fetch(`${CDP}/json/version`)).ok, 15000);
  const targets = await (await fetch(`${CDP}/json/list`)).json();
  const target = targets.find((entry) => entry.type === 'page');
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });

  return { server, chrome, socket };
}

// ---------------------------------------------------------------- scenarios ----------------------

async function openingAndClock(page) {
  assert(
    'title screen is up',
    await page.evaluate('!document.getElementById("screen").classList.contains("hidden") && __game.mode === "title"'),
  );

  await page.evaluate('__game.start()');
  await rest(200);
  assert('play begins', await page.evaluate('__game.mode === "playing"'));

  const spawnY = await page.evaluate('__game.player.pos.y');
  assert('spawn is on the green isle', spawnY > 15 && spawnY < 26, `y ${spawnY}`);

  const stormStart = await page.evaluate('__game.storm.time');
  assert('storm opens at 5:00', stormStart > 299, `clock ${stormStart}`);
}

// Read the body state once, as a plain object.
function bodyState(page) {
  return page.evaluate(
    'JSON.stringify({ g: __game.player.gravDir, y: __game.player.pos.y, grounded: __game.player.onGround, lives: __game.lives, flipCd: __game.player.flipCd })',
  ).then((raw) => JSON.parse(raw));
}

async function gravityRoundTrip(page) {
  const startY = await page.evaluate('__game.player.pos.y');

  // The headless GPU can be slow for the first second, so wait for the actual rise instead of
  // assuming a frame budget: flip, then poll until the body is clearly on its way up.
  await page.tap('KeyG', 'g');
  const rising = await until(async () => {
    const state = await bodyState(page);
    return state.g === 1 && state.y > startY + 3 ? state : null;
  }, 12000);
  assert('G turns gravity upward', rising?.g === 1, rising ? `gravDir ${rising.g}` : 'timed out');
  assert('the body rises to the inverted isle', !!rising, rising ? `y ${startY} -> ${rising.y}` : 'timed out');

  // The flip has its own cooldown, counted in game time, so wait it out before the second press.
  await until(async () => (await bodyState(page)).flipCd <= 0, 10000, 100);
  await page.tap('KeyG', 'g');
  const falling = await until(async () => {
    const state = await bodyState(page);
    return state.g === -1 && state.grounded ? state : null;
  }, 15000);
  assert('G turns gravity back down', falling?.g === -1, falling ? `y ${falling.y}` : 'timed out');
  assert('the body finds a floor either way', falling?.grounded === true, falling ? `y ${falling.y}` : 'timed out');
}

async function miningAndBuilding(page) {
  await page.evaluate(
    '__game.player.pos.x = 35.5; __game.player.pos.y = 21; __game.player.pos.z = 45.5; '
    + '__game.player.pitch = -0.7; __game.player.yaw = 0;',
  );
  // Let the body settle out of the deck, then take one zero-length step so the ray is recomputed
  // from the new eye position rather than read from the frame before the teleport.
  await until(async () => (await bodyState(page)).y > 21.5, 8000);
  await page.evaluate('__game.player.pitch = -0.7; __game.player.yaw = 0; __game.step(0);');

  const rawTarget = await page.evaluate('JSON.stringify(__game.target)');
  assert('the view ray finds a block', rawTarget !== 'null', rawTarget);
  const hit = JSON.parse(rawTarget);
  if (!hit) return;

  const hitId = await page.evaluate('__game.target.id');

  await page.evaluate('__game.mineCd = 0; __game.mine();');
  await rest(200);
  const cleared = await page.evaluate(`__game.world.get(${hit.x}, ${hit.y}, ${hit.z})`);
  assert('mining clears the block', cleared === 0, `id ${hitId} became ${cleared}`);

  const carried = await page.evaluate(`__game.inventory[${hitId}] ?? 0`);
  assert('the mined block lands in the pack', carried >= 1, `count ${carried}`);

  await page.evaluate('__game.player.pitch = -0.7; __game.player.yaw = 0; __game.step(0);');
  const slot = await page.evaluate('__game.selected');

  // Give the placement up to three honest tries: the aim can briefly land on the hole's far wall
  // instead of the hole itself while the camera settles.
  let rebuilt = 0;
  for (let attempt = 0; attempt < 3 && rebuilt === 0; attempt += 1) {
    await page.evaluate('__game.select(4); __game.placeCd = 0; __game.place();');
    rebuilt = await until(async () => {
      const value = await page.evaluate(`__game.world.get(${hit.x}, ${hit.y}, ${hit.z})`);
      return value !== 0 ? value : null;
    }, 2500, 100) ?? 0;
    if (rebuilt === 0) await rest(400);
  }
  assert('placing puts a block back', rebuilt !== 0, `id ${rebuilt} from slot ${slot}`);
}

async function shardPickup(page) {
  await page.evaluate(`(() => {
    __game.storm.time = 100;
    const shard = __game.world.shards.find((s) => !s.taken);
    shard.taken = false;
    __probe.onShard(shard);
  })()`);
  await rest(400);

  const collected = await page.evaluate('__game.shards');
  assert('walking into a shard collects it', collected >= 1, `shards ${collected}`);
  const clock = await page.evaluate('__game.storm.time');
  assert('a shard adds 60 seconds', clock > 140, `clock ${clock}`);
}

async function glowfruitPickup(page) {
  const probe = await page.evaluate(`(() => {
    const fruit = __game.world.fruits.find((f) => !f.taken);
    if (!fruit) return 'no fruit left';
    __game.storm.time = 90;
    __probe.place(fruit.x + 1.0, fruit.y - 1.56, fruit.z, -1);
    __game.player.onGround = true;
    // a zero-length frame runs the real pickup path without moving the body first
    __game.step(0);
    return JSON.stringify({ at: [fruit.x, fruit.y, fruit.z], taken: fruit.taken });
  })()`);
  await rest(400);

  assert(
    'a glowfruit is picked up on touch',
    await page.evaluate('__game.world.fruits.some((f) => f.taken)'),
    String(probe),
  );
  const clock = await page.evaluate('__game.storm.time');
  assert('a glowfruit adds 20 seconds', clock > 100, `clock ${clock}`);
}

async function stormStrike(page) {
  const before = JSON.parse(await page.evaluate('JSON.stringify({ lives: __game.lives, mode: __game.mode })'));

  await page.evaluate('__game.voidGuard = 99; __game.storm.time = 0.02;');
  await rest(350);
  const after = JSON.parse(await page.evaluate(
    'JSON.stringify({ lives: __game.lives, time: __game.storm.time, mode: __game.mode })',
  ));

  assert('a 0:00 strike spends a life', after.lives === before.lives - 1, JSON.stringify(after));
  assert('the strike resets the clock to 2:00', after.time > 110 && after.time <= 121, `clock ${after.time}`);
  assert('the run continues after a strike', after.mode === 'playing', after.mode);
}

async function gapShardShape(page) {
  const room = JSON.parse(await page.evaluate(`(() => {
    const shard = __game.world.shards.find((s) => s.isle === 'gap');
    const px = Math.round(shard.x);
    const pz = Math.round(shard.z);
    const around = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]];
    let ground = -1;
    for (const [dx, dz] of around) ground = Math.max(ground, __game.world.lowerTop(px + dx, pz + dz));
    return JSON.stringify({ y: shard.y, ground, clearance: +(shard.y - ground).toFixed(1) });
  })()`));
  assert('the gap shard hangs above walking reach', room.clearance > 3, JSON.stringify(room));
}

async function gapShardFlip(page) {
  const note = await page.evaluate(`(() => {
    const w = __game.world;
    const shard = w.shards.find((s) => s.isle === 'gap');
    const px = Math.round(shard.x);
    const pz = Math.round(shard.z);
    let rim = null;

    for (let r = 0; r <= 4; r += 1) {
      for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, -r]]) {
        const x = px + dx;
        const z = pz + dz;
        const top = w.lowerTop(x, z);
        if (top <= 0) continue;
        const away = Math.hypot(x + 0.5 - shard.x, z + 0.5 - shard.z);
        if (!rim || away < rim.away) rim = { x, z, top, away: +away.toFixed(2) };
      }
    }
    if (!rim) return 'no rim column by the gap shard';

    __probe.place(rim.x + 0.5, rim.top + 1, rim.z + 0.5, -1);
    __game.player.flipCd = 0;
    __game.flipGravity();
    return JSON.stringify({ rim, shard: [shard.x, shard.y, shard.z] });
  })()`);
  await rest(1600);

  assert(
    'a flip from the rim sweeps up through the gap shard',
    await page.evaluate(`__game.world.shards.find((s) => s.isle === 'gap').taken`),
    String(note),
  );
}

async function bridgeShardShape(page) {
  const shape = JSON.parse(await page.evaluate(`(() => {
    const rock = __game.world.bridge;
    const shard = __game.world.shards.find((s) => s.isle === 'bridge');
    const fromMiddle = Math.hypot(rock.x - __game.world.sx / 2, rock.z - __game.world.sz / 2);
    return JSON.stringify({
      rock: [rock.x, rock.y, rock.z],
      shard: [shard.x, shard.y, shard.z],
      rim: rock.rim,
      pastRim: +(fromMiddle - rock.rim).toFixed(1),
    });
  })()`));
  assert('the bridge rock sits clear of the rim', shape.pastRim > 3.5, JSON.stringify(shape));
}

async function voidFall(page) {
  const before = await page.evaluate('__game.lives');
  await page.evaluate('__game.voidGuard = 0; __game.player.pos.y = 200;');
  await rest(400);
  const after = await page.evaluate('__game.lives');
  assert('a fall into the void spends a life', after === before - 1, `${before} -> ${after}`);

  const respawnY = await page.evaluate('__game.player.pos.y');
  assert('the body respawns at camp', respawnY > 15 && respawnY < 26, `y ${respawnY}`);
}

async function winningRun(page) {
  await page.evaluate(`(() => {
    __game.shards = 5;
    __game.world.shards.forEach((s, i) => { if (i !== 5) s.taken = true; });
    const last = __game.world.shards[5];
    last.taken = false;
    __probe.onShard(last);
  })()`);
  await rest(400);
  console.log('  near-win state:', await page.evaluate(
    'JSON.stringify({ shards: __game.shards, winTimer: __game.winTimer, taken: __game.world.shards.map((s) => s.taken), mode: __game.mode, y: __game.player.pos.y })',
  ));
  await rest(2200);

  const mode = await page.evaluate('__game.mode');
  assert('six shards finish the run', mode === 'won', String(mode));
  assert(
    'the win screen reads UPFALL COMPLETE',
    await page.evaluate('!document.getElementById("screen").classList.contains("hidden") && document.body.innerText.includes("UPFALL COMPLETE")'),
  );

  const stored = await page.evaluate(`localStorage.getItem('upfall-best-ms')`);
  assert('the win stores a best time', stored !== null && Number(stored) > 0, `upfall-best-ms ${stored}`);
  assert('the win screen announces a record', await page.evaluate('document.body.innerText.includes("NEW BEST!")'));
}

async function restartAndPause(page) {
  await page.tap('KeyR', 'r');
  await rest(600);
  const fresh = JSON.parse(await page.evaluate(
    'JSON.stringify({ mode: __game.mode, shards: __game.shards, lives: __game.lives, beacon: __game.renderer.beaconLit })',
  ));
  assert(
    'R starts a clean run',
    fresh.mode === 'playing' && fresh.shards === 0 && fresh.lives === 3,
    JSON.stringify(fresh),
  );

  await page.tap('Escape', 'Escape');
  await rest(300);
  const paused = await page.evaluate('__game.mode');
  assert('Esc pauses', paused === 'paused', String(paused));
}

// ---------------------------------------------------------------- run ----------------------------

async function main() {
  const { server, chrome, socket } = await boot();
  const page = new Session(socket);

  await page.command('Page.enable');
  await page.command('Runtime.enable');

  await page.command('Page.navigate', { url: `${ORIGIN}/index.html` });
  await until(async () => page.evaluate('Boolean(window.__game)'), 25000);

  // A record left behind by an earlier run would make the NEW BEST check a coin toss, so start from
  // a browser that has never finished the game and let the game read that clean slate.
  await page.evaluate(`localStorage.removeItem('upfall-best-ms')`);
  await page.command('Page.reload');
  await until(async () => page.evaluate('Boolean(window.__game)'), 25000);
  await page.evaluate(PROBES);

  await openingAndClock(page);
  await gravityRoundTrip(page);
  await miningAndBuilding(page);
  await shardPickup(page);
  await glowfruitPickup(page);
  await stormStrike(page);
  await gapShardShape(page);
  await gapShardFlip(page);
  await bridgeShardShape(page);
  await voidFall(page);
  await winningRun(page);
  await restartAndPause(page);

  assert('the console stayed clean', page.faults.length === 0, page.faults.slice(0, 2).join(' | '));

  console.log(`\n${tally.passed}/${tally.passed + tally.failed} checks passed`);

  socket.close();
  chrome.kill();
  server.kill();
  process.exitCode = tally.failed ? 1 : 0;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
