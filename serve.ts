// Development static server for game/ (Node 22, standard library only). It is not part of the entry:
// the game is static files and plays from any static file host. `node serve.ts` puts it on
// http://localhost:8080, or on another port with `node serve.ts --port 8081`. v2 names the path it
// could not find in the 404 body, so a mistyped module in index.html is obvious in the console.
// v3 serves the new storm.js module unchanged — the game is still plain static files with no build step.
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const gameRoot = resolve(fileURLToPath(new URL('./game', import.meta.url)));
const argv = process.argv.slice(2);
const portArg = argv.indexOf('--port');
const requested = portArg >= 0 ? Number(argv[portArg + 1]) : 8080;
const port = Number.isInteger(requested) && requested > 0 && requested < 65536 ? requested : 8080;

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

const server = createServer((req, res) => {
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  } catch {
    res.writeHead(400).end('bad path');
    return;
  }
  if (pathname.endsWith('/')) pathname += 'index.html';

  const file = resolve(join(gameRoot, normalize(pathname)));
  const insideGame = file === gameRoot || file.startsWith(gameRoot + sep);
  if (!insideGame) {
    res.writeHead(403).end('outside game/');
    return;
  }

  let size: number;
  try {
    const info = statSync(file);
    if (!info.isFile()) throw new Error('not a file');
    size = info.size;
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end(`not found: ${pathname}`);
    return;
  }

  res.writeHead(200, {
    'content-type': types[extname(file).toLowerCase()] ?? 'application/octet-stream',
    'content-length': size,
    'cache-control': 'no-store',
  });
  createReadStream(file).pipe(res);
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Upfall Isles is served at http://localhost:${port}`);
});
