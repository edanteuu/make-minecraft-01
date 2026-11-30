// Development tool: plays the real game in headless Chrome over the DevTools protocol and asserts the
// core loop (start, flip gravity, mine, place, collect a shard, fall into the void, win, restart).
// v2 also checks what makes the twist the goal: the gap shard floats out of walking reach, the bridge
// shard stands on a rock clear of the rim, and a win writes the best time to localStorage.
// v3 adds the storm checks: the clock starts at 5:00, a shard buys 60 s, a glowfruit buys 20 s, and a
// 0:00 strike takes one life and restarts the clock at 2:00 without ending the run.
import { spawn } from 'node:child_process';

const PORT = 8098;
const DEBUG_PORT = 9334;
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PROFILE = `${process.env.TEMP || '/tmp'}/upfall-playtest-profile`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, timeout = 20000, step = 120) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try {
      const v = await fn();
      if (v) return v;
    } catch {}
    await sleep(step);
  }
  return null;
}

const results = [];
function check(name, pass, detail) {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

async function main() {
  const server = spawn(process.execPath, ['serve.ts', '--port', String(PORT)], { stdio: 'ignore' });
  await waitFor(async () => (await fetch(`http://127.0.0.1:${PORT}/index.html`)).ok);

  const chrome = spawn(CHROME, [
    '--headless=new',
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${PROFILE}`,
    '--no-first-run', '--no-default-browser-check',
    '--hide-scrollbars', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--window-size=1280,720', '--force-device-scale-factor=1',
    'about:blank',
  ], { stdio: 'ignore' });

  const base = `http://127.0.0.1:${DEBUG_PORT}`;
  await waitFor(async () => (await fetch(base + '/json/version')).ok, 15000);
  const list = await (await fetch(base + '/json/list')).json();
  const page = list.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  let seq = 0;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    else if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails?.exception?.description || 'exception');
    else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
  };
  const send = (method, params = {}) => new Promise((resolve) => {
    const id = ++seq;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });

  await send('Page.enable');
  await send('Runtime.enable');
  const ev = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    return r.result?.result?.value;
  };
  const key = async (code, keyName) => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key: keyName, windowsVirtualKeyCode: keyName.toUpperCase().charCodeAt(0) });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: keyName, windowsVirtualKeyCode: keyName.toUpperCase().charCodeAt(0) });
  };

  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/index.html` });
  await waitFor(async () => ev('Boolean(window.__game)'), 25000);

  check('title shown', (await ev('!document.getElementById("screen").classList.contains("hidden") && __game.mode === "title"')), '');
  await ev('__game.start()');
  await sleep(200);
  check('start enters play', (await ev('__game.mode === "playing"')), '');
  check('spawn on the green isle', (await ev('__game.player.pos.y > 15 && __game.player.pos.y < 26')), String(await ev('__game.player.pos.y')));
  check('storm starts at 5:00', (await ev('__game.storm.time')) > 299, String(await ev('__game.storm.time')));

  const y0 = await ev('__game.player.pos.y');
  await key('KeyG', 'g');
  await sleep(1500);
  const upState = await ev('JSON.stringify({g: __game.player.gravDir, y: __game.player.pos.y, onGround: __game.player.onGround})');
  const up = JSON.parse(upState);
  check('G flips gravity up', up.g === 1, upState);
  check('falls up to the inverted isle', up.y > y0 + 3, `y ${y0} -> ${up.y}`);

  await key('KeyG', 'g');
  await sleep(2600);
  const downState = JSON.parse(await ev('JSON.stringify({g: __game.player.gravDir, y: __game.player.pos.y, onGround: __game.player.onGround, lives: __game.lives})'));
  check('G flips back down', downState.g === -1, `y ${downState.y}, grounded ${downState.onGround}`);
  check('lands on a surface both ways', downState.onGround, '');

  // aim at a deck block a step ahead and mine it through the real raycast
  await ev('__game.player.pos.x = 35.5; __game.player.pos.y = 21; __game.player.pos.z = 45.5; __game.player.pitch = -0.7; __game.player.yaw = 0;');
  await sleep(150);
  const target = await ev('JSON.stringify(__game.target)');
  check('raycast finds a target block', target !== 'null', target);
  const before = JSON.parse(await ev('JSON.stringify({inv: __game.inventory, target: __game.target})'));

  if (before.target) {
    const minedId = await ev('__game.target.id');
    await ev('__game.mineCd = 0; __game.mine();');
    await sleep(200);
    const gone = await ev(`__game.world.get(${before.target.x}, ${before.target.y}, ${before.target.z})`);
    check('mining removes the block', gone === 0, `id ${minedId} -> ${gone}`);
    const invAfter = await ev(`__game.inventory[${minedId}] ?? 0`);
    check('mined block goes into inventory', invAfter >= 1, `count ${invAfter}`);

    // place it back with the same hotbar slot: re-aim so the ray finds the block now under the hole
    await ev('__game.player.pitch = -0.7; __game.player.yaw = 0;');
    await sleep(250);
    const slot = await ev('__game.selected');
    await ev('__game.select(4); __game.placeCd = 0; __game.place();');
    await sleep(200);
    const back = await ev(`__game.world.get(${before.target.x}, ${before.target.y}, ${before.target.z})`);
    check('placing restores a block', back !== 0, `id ${back} (slot ${slot})`);
  }

  // shard pickup
  await ev(`(() => { __game.storm.time = 100; const s = __game.world.shards.find(s => !s.taken); s.taken = false; const px = Math.floor(s.x), pz = Math.floor(s.z); const up = s.isle === 'upper'; const feet = up ? __game.world.ceilingAt(px, pz) : __game.world.lowerTop(px, pz) + 1; __game.player.gravDir = up ? 1 : -1; __game.player.pos.x = s.x; __game.player.pos.y = feet; __game.player.pos.z = s.z; __game.player.vel.y = 0; __game.voidGuard = 99; })()`);
  await sleep(400);
  check('shard is collected on touch', (await ev('__game.shards')) >= 1, `shards ${await ev('__game.shards')}`);
  check('a shard pushes the storm back 60s', (await ev('__game.storm.time')) > 140, `clock ${await ev('__game.storm.time')}`);

  // glowfruit: walk into one and the finite fuel buys 20 s
  const fruitProbe = await ev(`(() => {
    const f = __game.world.fruits.find((f) => !f.taken);
    if (!f) return 'no fruit';
    __game.storm.time = 90;
    __game.player.gravDir = -1;
    __game.player.pos.x = f.x + 1.0; __game.player.pos.y = f.y - 1.56; __game.player.pos.z = f.z;
    __game.player.vel.x = 0; __game.player.vel.y = 0; __game.player.vel.z = 0;
    __game.player.onGround = true; __game.voidGuard = 99;
    // one zero-length frame runs the real pickup path (and the +20 s event) without moving the body
    __game.step(0);
    return JSON.stringify({ at: [f.x, f.y, f.z], taken: f.taken });
  })()`);
  await sleep(400);
  check('walking into a glowfruit collects it', await ev('__game.world.fruits.some((f) => f.taken)'), fruitProbe);
  check('a glowfruit pushes the storm back 20s', (await ev('__game.storm.time')) > 100, `clock ${await ev('__game.storm.time')}`);

  // the storm strike: one life, clock back to 2:00, run still live
  const preStrike = JSON.parse(await ev('JSON.stringify({ lives: __game.lives, mode: __game.mode })'));
  await ev('__game.voidGuard = 99; __game.storm.time = 0.02;');
  await sleep(350);
  const postStrike = JSON.parse(await ev('JSON.stringify({ lives: __game.lives, time: __game.storm.time, mode: __game.mode })'));
  check('a 0:00 strike costs a life', postStrike.lives === preStrike.lives - 1, JSON.stringify(postStrike));
  check('the strike clock restarts at 2:00', postStrike.time > 110 && postStrike.time <= 121, `clock ${postStrike.time}`);
  check('the run survives a strike', postStrike.mode === 'playing', postStrike.mode);

  // the two moved shards ask for the twist
  const gapInfo = JSON.parse(await ev(`(() => {
    const s = __game.world.shards.find((s) => s.isle === 'gap');
    const px = Math.round(s.x), pz = Math.round(s.z);
    let ground = -1;
    for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]]) {
      ground = Math.max(ground, __game.world.lowerTop(px + dx, pz + dz));
    }
    return JSON.stringify({ y: s.y, ground, clearance: +(s.y - ground).toFixed(1) });
  })()`));
  check('gap shard floats out of walking reach', gapInfo.clearance > 3, JSON.stringify(gapInfo));

  // the skill move the twist exists for: stand on the rim under the gap shard, press G, rise through it
  const grab = await ev(`(() => {
    const w = __game.world;
    const s = w.shards.find((s) => s.isle === 'gap');
    const px = Math.round(s.x), pz = Math.round(s.z);
    let best = null;
    for (let r = 0; r <= 4; r++) {
      for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, -r]]) {
        const x = px + dx, z = pz + dz;
        const t = w.lowerTop(x, z);
        if (t <= 0) continue;
        const d = Math.hypot(x + 0.5 - s.x, z + 0.5 - s.z);
        if (!best || d < best.d) best = { x, z, t, d: +d.toFixed(2) };
      }
    }
    if (!best) return 'no rim column near the gap shard';
    const p = __game.player;
    p.gravDir = -1;
    p.pos.x = best.x + 0.5;
    p.pos.y = best.t + 1;
    p.pos.z = best.z + 0.5;
    p.vel.x = 0; p.vel.y = 0; p.vel.z = 0;
    p.flipCd = 0;
    __game.voidGuard = 99;
    __game.flipGravity();
    return JSON.stringify({ rim: best, shard: [s.x, s.y, s.z] });
  })()`);
  await sleep(1600);
  check('flipping up from the rim takes the gap shard', await ev(`__game.world.shards.find((s) => s.isle === 'gap').taken`), String(grab));

  const bridgeInfo = JSON.parse(await ev(`(() => {
    const b = __game.world.bridge;
    const s = __game.world.shards.find((s) => s.isle === 'bridge');
    const dist = Math.hypot(b.x - __game.world.sx / 2, b.z - __game.world.sz / 2);
    return JSON.stringify({ rock: [b.x, b.y, b.z], shard: [s.x, s.y, s.z], rim: b.rim, pastRim: +(dist - b.rim).toFixed(1) });
  })()`));
  check('bridge rock stands clear of the rim', bridgeInfo.pastRim > 3.5, JSON.stringify(bridgeInfo));

  // void fall costs a life
  const livesBefore = await ev('__game.lives');
  await ev('__game.voidGuard = 0; __game.player.pos.y = 200;');
  await sleep(400);
  const livesAfter = await ev('__game.lives');
  check('falling into the void costs a life', livesAfter === livesBefore - 1, `${livesBefore} -> ${livesAfter}`);
  check('respawn at camp', (await ev('__game.player.pos.y > 15 && __game.player.pos.y < 26')), String(await ev('__game.player.pos.y')));

  // win: five home, collect the last one
  await ev(`(() => { __game.shards = 5; __game.world.shards.forEach((s, i) => { if (i !== 5) s.taken = true; }); const last = __game.world.shards[5]; last.taken = false; const px = Math.floor(last.x), pz = Math.floor(last.z); const up = last.isle === 'upper'; const feet = up ? __game.world.ceilingAt(px, pz) : __game.world.lowerTop(px, pz) + 1; __game.player.gravDir = up ? 1 : -1; __game.player.pos.x = last.x; __game.player.pos.y = feet; __game.player.pos.z = last.z; __game.player.vel.y = 0; __game.voidGuard = 99; })()`);
  await sleep(400);
  console.log('  win probe:', await ev('JSON.stringify({shards: __game.shards, winTimer: __game.winTimer, taken: __game.world.shards.map(s=>s.taken), mode: __game.mode, y: __game.player.pos.y})'));
  await sleep(2200);
  check('six shards wins the run', (await ev('__game.mode')) === 'won', String(await ev('__game.mode')));
  check('win screen shows', await ev('!document.getElementById("screen").classList.contains("hidden") && document.body.innerText.includes("UPFALL COMPLETE")'), '');
  const best = await ev(`localStorage.getItem('upfall-best-ms')`);
  check('a win writes the best time', best !== null && Number(best) > 0, `upfall-best-ms ${best}`);
  check('win screen reports the record', await ev('document.body.innerText.includes("NEW BEST!")'), '');

  await key('KeyR', 'r');
  await sleep(600);
  const reset = JSON.parse(await ev('JSON.stringify({mode: __game.mode, shards: __game.shards, lives: __game.lives, beacon: __game.renderer.beaconLit})'));
  check('R restarts the run', reset.mode === 'playing' && reset.shards === 0 && reset.lives === 3, JSON.stringify(reset));

  // pause
  await key('Escape', 'Escape');
  await sleep(300);
  check('Esc pauses', (await ev('__game.mode')) === 'paused', String(await ev('__game.mode')));

  check('no uncaught js errors', errors.length === 0, errors.slice(0, 2).join(' | '));

  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);

  ws.close();
  chrome.kill();
  server.kill();
  process.exitCode = failed ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
