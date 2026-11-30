/**
 * Hand-in program for "Upfall Isles".
 *
 * The game is a plain static site (one HTML page plus ES modules, with Three.js vendored),
 * so handing it in means staging those files next to a generated dossier:
 *
 *   1. pick the output directory (MAKEFUN_OUTPUT_DIR, or /output),
 *   2. copy game/ and screenshots/ there,
 *   3. build dossier.json with buildDossier from the kit's vendor helper,
 *   4. print a short report, including every screenshot and its size.
 *
 * Everything here is clock-, randomness- and network-free: a second run writes the same bytes.
 * Standard library only, runnable with Node 22.
 */

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildDossier } from './vendor/makefun-game.ts';

// The dossier limits this hand-in is held to.
const DOSSIER_TEXT_MAX_BYTES = 163_840;
const SCREENSHOT_MAX_COUNT = 4;
const SCREENSHOT_MAX_BYTES = 262_144;
const GAME_MAX_FILES = 993;
const GAME_MAX_BYTES = 50_331_648;
const GAME_PATH_MAX_BYTES = 1_000;

const GAME_NAME = 'Upfall Isles';

/** The repository root: this file sits at the top of the repo, whatever the working directory is. */
const repoRoot = dirname(fileURLToPath(import.meta.url));

const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

/** Fails loudly (with Node's own error) if a tree cannot be copied. */
function copyTree(from: string, to: string): void {
  mkdirSync(to, { recursive: true });
  cpSync(from, to, { recursive: true });
}

function main(): void {
  // 1. Stage the output directory itself.
  mkdirSync(outputDir, { recursive: true });

  // 2. The game: the whole folder, so new sources are picked up without touching this script.
  copyTree(join(repoRoot, 'game'), join(outputDir, 'game'));

  // 3. The screenshots: optional, since a checkout may not carry them.
  const shotsIn = join(repoRoot, 'screenshots');
  const shotsOut = join(outputDir, 'screenshots');
  const hasShots = existsSync(shotsIn);
  if (hasShots) {
    copyTree(shotsIn, shotsOut);
  }

  // 4. The dossier, built from what was just staged.
  const dossier = buildDossier(outputDir, {
    text_max_bytes: DOSSIER_TEXT_MAX_BYTES,
    screenshots: { max: SCREENSHOT_MAX_COUNT, max_bytes: SCREENSHOT_MAX_BYTES },
    game_max_files: GAME_MAX_FILES,
    game_max_bytes: GAME_MAX_BYTES,
    game_path_max_bytes: GAME_PATH_MAX_BYTES,
  });
  writeFileSync(join(outputDir, 'dossier.json'), dossier);

  // 5. Report.
  console.log(`${GAME_NAME} hand-in written to ${outputDir}`);
  console.log(`dossier.json: ${dossier.length} bytes`);

  if (!hasShots) {
    console.log('screenshots: none in the repository, skipped');
    return;
  }

  const names = readdirSync(shotsOut).sort();
  for (const name of names) {
    const full = join(shotsOut, name);
    if (!statSync(full).isFile()) continue;
    const bytes = statSync(full).size;
    const flag = bytes > SCREENSHOT_MAX_BYTES ? `  <-- over the ${SCREENSHOT_MAX_BYTES}-byte cap` : '';
    console.log(`screenshots/${name}: ${bytes} bytes${flag}`);
  }
}

main();
