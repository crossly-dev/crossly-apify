#!/usr/bin/env node
// Copies /shared/*.js into every actors/<name>/src/shared/, so each Actor folder is complete on its own:
// `apify push` uploads only the Actor's folder, and the Docker build sees nothing outside it.
//   node scripts/sync-shared.mjs            write the copies
//   node scripts/sync-shared.mjs --check    fail when a copy differs from /shared (CI)
//   node scripts/sync-shared.mjs <name>...  only these Actors
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SHARED_DIR, actorDir, listActors, sharedFiles } from './lib.mjs';

const args = process.argv.slice(2);
const check = args.includes('--check');
const only = args.filter((a) => !a.startsWith('--'));
const actors = only.length ? only : listActors();
const files = sharedFiles();
const drift = [];
let written = 0;

for (const name of actors) {
  const target = join(actorDir(name), 'src', 'shared');
  if (!check) mkdirSync(target, { recursive: true });
  for (const file of files) {
    const source = readFileSync(join(SHARED_DIR, file));
    const dest = join(target, file);
    const same = existsSync(dest) && readFileSync(dest).equals(source);
    if (same) continue;
    if (check) drift.push(`actors/${name}/src/shared/${file} differs from shared/${file}`);
    else {
      writeFileSync(dest, source);
      written += 1;
    }
  }
  for (const stale of existsSync(target) ? readdirSync(target).filter((f) => !files.includes(f)) : []) {
    if (check) drift.push(`actors/${name}/src/shared/${stale} does not exist in shared/`);
    else rmSync(join(target, stale), { recursive: true });
  }
}

if (check && drift.length) {
  console.error(drift.join('\n'));
  console.error('\nThe shared copies are stale. Edit /shared, then run: npm run sync');
  process.exit(1);
}
console.log(check ? `shared copies are in sync in ${actors.length} Actor(s)` : `synced ${actors.length} Actor(s), ${written} file(s) written`);
