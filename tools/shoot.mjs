// Development tool: takes the entry's screenshots from the running game. It starts serve.ts, launches a
// dedicated headless Chrome profile, drives the page over the DevTools protocol, waits for the staged
// scene's window.__shotReady, and writes each frame as a JPEG into screenshots/. Not part of the entry.
// v2 prints the staged camera and the shard list beside each frame, and warns when a frame is over the
// gate's 256 KiB limit, so a re-staged shot can be checked without opening the image. v3 also prints the
// storm clock and fruit count, so the cover/play/flip scenes can be confirmed without opening them.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const PORT = 8099;
const DEBUG_PORT = 9333;
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PROFILE = join(process.env.TEMP || '/tmp', 'upfall-shot-profile');

const SHOTS = [
  { name: '1-cover.jpg', query: '?shot=start&seed=20261128' },
  { name: '2-play.jpg', query: '?shot=play&seed=20261128' },
  { name: '3-flip.jpg', query: '?shot=flip&seed=20261128' },
  { name: '4-win.jpg', query: '?shot=end&seed=20261128' },
];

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

function startServer() {
  const p = spawn(process.execPath, ['serve.ts', '--port', String(PORT)], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  p.stdout.on('data', () => {});
  p.stderr.on('data', (d) => process.stderr.write('[serve] ' + d));
  return p;
}

async function main() {
  mkdirSync(join(ROOT, 'screenshots'), { recursive: true });
  const server = startServer();
  const ready = await waitFor(async () => (await fetch(`http://127.0.0.1:${PORT}/index.html`)).ok);
  if (!ready) throw new Error('serve.ts did not come up');
  console.log('server up on', PORT);

  const chrome = spawn(CHROME, [
    '--headless=new',
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${PROFILE}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--hide-scrollbars',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--window-size=1280,720',
    '--force-device-scale-factor=1',
    'about:blank',
  ], { stdio: 'ignore' });

  const base = `http://127.0.0.1:${DEBUG_PORT}`;
  const up = await waitFor(async () => (await fetch(base + '/json/version')).ok, 15000);
  if (!up) throw new Error('chrome debug port did not open');

  const list = await (await fetch(base + '/json/list')).json();
  const page = list.find((t) => t.type === 'page');
  if (!page) throw new Error('no page target');

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });

  let seq = 0;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || 'exception');
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++seq;
      pending.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

  const only = process.argv[2];
  const wanted = only ? SHOTS.filter((s) => s.name.startsWith(only)) : SHOTS;
  for (const shot of wanted) {
    errors.length = 0;
    const url = `http://127.0.0.1:${PORT}/index.html${shot.query}`;
    await send('Page.navigate', { url });
    const ok = await waitFor(async () => {
      const r = await send('Runtime.evaluate', { expression: 'Boolean(window.__shotReady)', returnByValue: true });
      return r.result?.result?.value === true;
    }, 25000);
    if (!ok) {
      console.error(`${shot.name}: shot never became ready`, errors);
      continue;
    }
    await sleep(700);
    const shotRes = await send('Page.captureScreenshot', { format: 'jpeg', quality: 92, captureBeyondViewport: false });
    if (!shotRes.result?.data) {
      console.error(`${shot.name}: no image data`, shotRes, errors);
      continue;
    }
    const buf = Buffer.from(shotRes.result.data, 'base64');
    writeFileSync(join(ROOT, 'screenshots', shot.name), buf);
    console.log(`${shot.name}: ${buf.length} bytes, ${errors.length ? 'errors: ' + errors.join(' | ') : 'no js errors'}`);
    const info = await send('Runtime.evaluate', {
      expression: `JSON.stringify({w: innerWidth, h: innerHeight, shot: window.__shotMode, mode: window.__game?.mode,
        cam: window.__game ? [__game.renderer.camera.position.x.toFixed(1), __game.renderer.camera.position.y.toFixed(1), __game.renderer.camera.position.z.toFixed(1)] : null,
        player: window.__game ? [__game.player.pos.x.toFixed(1), __game.player.pos.y.toFixed(1), __game.player.pos.z.toFixed(1)] : null,
        shards: window.__game ? __game.world.shards.map((s) => s.isle + (s.taken ? '(t)' : '') + '@' + s.x.toFixed(0) + ',' + s.y.toFixed(0) + ',' + s.z.toFixed(0)) : null,
        storm: window.__game ? +__game.storm.time.toFixed(1) : null,
        fruits: window.__game ? __game.world.fruits.length : null,
        tree: window.__game?.shotTree || null,
        shownFruit: window.__game?.shotTree ? __game.world.fruits.filter((f) => f.tree === __game.shotTree.x + ',' + __game.shotTree.z).map((f) => [f.x.toFixed(1), f.y.toFixed(1), f.z.toFixed(1), f.taken]) : null,
        fruitMeshes: window.__game?.renderer?.fruitMeshes?.length ?? null,
        fruitNdc: window.__game?.shotTree ? (() => { const f = __game.world.fruits.find((f) => f.tree === __game.shotTree.x + ',' + __game.shotTree.z); if (!f) return null; const v = new THREE.Vector3(f.x, f.y, f.z).project(__game.renderer.camera); return [v.x.toFixed(2), v.y.toFixed(2), v.z.toFixed(3)]; })() : null,
        err: window.__lastError || null})`,
      returnByValue: true,
    });
    console.log('  page:', info.result?.result?.value);
    if (buf.length > 262144) console.error(`  ${shot.name}: over the 256 KiB screenshot limit (${buf.length} bytes)`);
  }

  ws.close();
  chrome.kill();
  server.kill();
  await sleep(300);
  if (!existsSync(join(ROOT, 'screenshots', SHOTS[0].name))) {
    console.error('first screenshot missing');
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
