#!/usr/bin/env node
// Runs every Actor once the way its first run on Apify goes: with the prefilled input of its input schema and
// no token, against local Apify storage in a temp folder. That run must exit 0 and write at least one dataset
// row (Apify requires one successful run before an Actor can be published). With no token the Actors have
// nothing to call Crossly with, so the run is offline.
//   node scripts/smoke.mjs [name...]
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { actorDir, listActors, readJson } from './lib.mjs';

const only = process.argv.slice(2);
const failures = [];

for (const name of only.length ? only : listActors()) {
  const dir = actorDir(name);
  const schema = readJson(join(dir, '.actor', 'input_schema.json'));
  const input = {};
  for (const [key, prop] of Object.entries(schema.properties ?? {})) {
    if (prop.prefill !== undefined) input[key] = prop.prefill;
  }
  const storage = mkdtempSync(join(tmpdir(), `crossly-apify-smoke-${name}-`));
  try {
    mkdirSync(join(storage, 'key_value_stores', 'default'), { recursive: true });
    writeFileSync(join(storage, 'key_value_stores', 'default', 'INPUT.json'), JSON.stringify(input));
    const run = spawnSync(process.execPath, ['src/main.js'], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 60_000,
      env: {
        ...process.env,
        CRAWLEE_STORAGE_DIR: storage,
        APIFY_LOCAL_STORAGE_DIR: storage,
        CRAWLEE_PURGE_ON_START: '0',
      },
    });
    const datasetDir = join(storage, 'datasets', 'default');
    const rows = existsSync(datasetDir) ? readdirSync(datasetDir).filter((f) => /^\d+\.json$/.test(f)).length : 0;
    if (run.status !== 0) failures.push(`${name}: the prefilled run exited ${run.status}\n${(run.stdout + run.stderr).trim().split('\n').slice(-8).join('\n')}`);
    else if (rows === 0) failures.push(`${name}: the prefilled run wrote no dataset rows`);
    else console.log(`ok  ${name}: prefilled run exit 0, ${rows} row(s)`);
  } finally {
    rmSync(storage, { recursive: true, force: true });
  }
}

if (failures.length) {
  console.error(`\n${failures.join('\n\n')}`);
  process.exit(1);
}
