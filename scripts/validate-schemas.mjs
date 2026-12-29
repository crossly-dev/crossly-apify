#!/usr/bin/env node
// Runs Apify's own schema validation (apify validate-schema) in every Actor folder, the way CI does.
//   node scripts/validate-schemas.mjs [name...]
import { spawnSync } from 'node:child_process';
import { actorDir, listActors } from './lib.mjs';

const CLI = 'apify-cli@1.15.0';
const only = process.argv.slice(2);
let failed = 0;
for (const name of only.length ? only : listActors()) {
  const run = spawnSync('npx', ['--yes', CLI, 'validate-schema'], {
    cwd: actorDir(name),
    encoding: 'utf8',
    shell: process.platform === 'win32',
    env: { ...process.env, APIFY_CLI_SKIP_UPDATE_CHECK: '1' },
  });
  const out = `${run.stdout ?? ''}${run.stderr ?? ''}`.trim();
  if (run.status === 0) console.log(`ok  ${name}`);
  else {
    failed += 1;
    console.error(`FAIL ${name}\n${out}\n`);
  }
}
process.exit(failed ? 1 : 0);
