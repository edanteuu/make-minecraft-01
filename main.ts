// Entry point for the make.fun grader (Node 22, standard library only, no network).
//
// The game itself is plain static files: game/index.html and the ES modules beside it, with Three.js
// vendored as one minified file under game/vendor. This program does the hand-in: it copies game/ and
// screenshots/ into the output directory (MAKEFUN_OUTPUT_DIR when run outside the grader, /output
// inside it) and writes dossier.json with buildDossier from the kit's vendor/makefun-game.ts, using the
// scorer's own size limits. Running it twice writes the same bytes both times. v2 also reports each
// screenshot's size against the 256 KiB cap, so an oversized frame is caught before the hand-in. v3
// copies the new game/src/storm.js with the rest of game/, so the dossier lists the storm as source.

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const gameSrc = join(repoRoot, 'game');
const shotsSrc = join(repoRoot, 'screenshots');

mkdirSync(outputDir, { recursive: true });

cpSync(gameSrc, join(outputDir, 'game'), { recursive: true });
mkdirSync(join(outputDir, 'screenshots'), { recursive: true });
if (existsSync(shotsSrc)) {
  cpSync(shotsSrc, join(outputDir, 'screenshots'), { recursive: true });
}

// The caps the sealed scorer checks against: dossier text length, 4 screenshots of at most 256 KiB,
// 993 game files and 48 MiB of them, and 1000 bytes for any path under game/.
const dossier = buildDossier(outputDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
});

const dossierPath = join(outputDir, 'dossier.json');
writeFileSync(dossierPath, dossier);

console.log(`Upfall Isles v3 handed in: ${outputDir}`);
console.log(`  dossier.json ${statSync(dossierPath).size} bytes`);

// The gate's screenshot caps, checked here so a bad frame never reaches the hand-in.
for (const name of readdirSync(join(outputDir, 'screenshots')).sort()) {
  const size = statSync(join(outputDir, 'screenshots', name)).size;
  console.log(`  screenshot ${name} ${size} bytes${size > 262144 ? '  OVER THE 256 KiB CAP' : ''}`);
}
