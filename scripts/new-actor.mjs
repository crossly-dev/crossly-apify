#!/usr/bin/env node
// Creates actors/<name>/ from scripts/template: a working skeleton (its tests, the prefilled first run and
// Apify's schema validation all pass) whose placeholder text is marked SCAFFOLD-TODO for you to replace.
//   node scripts/new-actor.mjs crossly-returns-exporter                      a read-only Actor
//   node scripts/new-actor.mjs crossly-order-tracking-sync --write           an Actor that changes Crossly data
//   node scripts/new-actor.mjs crossly-returns-exporter --title "Crossly Returns Exporter"
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { LIMITS, ROOT, actorDir, listActors } from './lib.mjs';

const args = process.argv.slice(2);
const name = args.find((a) => !a.startsWith('--'));
const mode = args.includes('--write') ? 'write' : 'read';
const titleAt = args.indexOf('--title');
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};

if (!name) fail('Usage: node scripts/new-actor.mjs <crossly-actor-name> [--write] [--title "Crossly Something"]');
if (!/^crossly-[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) fail('The name must be kebab-case and start with "crossly-", for example crossly-returns-exporter.');
if (listActors().includes(name) || existsSync(actorDir(name))) fail(`actors/${name} already exists.`);

const title = titleAt >= 0 ? args[titleAt + 1] : name.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
if (!title || title.length > LIMITS.title[1]) fail(`The title must be 1 to ${LIMITS.title[1]} characters.`);

// Placeholder listing text that already fits Apify's limits, so only its wording is left to do.
const fit = (text, [lo, hi]) => (text.length > hi ? text.slice(0, hi) : text.padEnd(lo, '.'));
const values = {
  __NAME__: name,
  __TITLE__: title,
  __MODE__: mode,
  __SEO_TITLE__: fit(`${title}: SCAFFOLD-TODO`, LIMITS.seoTitle),
  __SEO_DESCRIPTION__: fit('SCAFFOLD-TODO 140 to 156 characters: what the Actor does for a seller, main keyword first, no marketplace names, ending on the benefit', LIMITS.seoDescription),
  __DESCRIPTION__: 'SCAFFOLD-TODO up to 300 characters: what it does and for whom. No Actor fee, you pay only Apify platform usage.',
};
const fill = (text) => Object.entries(values).reduce((acc, [k, v]) => acc.replaceAll(k, v), text);

const templateDir = join(ROOT, 'scripts', 'template');
const target = actorDir(name);
const walk = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));

for (const file of walk(templateDir)) {
  let rel = file.slice(templateDir.length + 1).replace(/\\/g, '/').replace(/\.tpl$/, '');
  // name.read.ext / name.write.ext: keep the variant for this mode, as name.ext
  const variant = rel.match(/\.(read|write)\.(json|js|test\.js)$/);
  if (variant) {
    if (variant[1] !== mode) continue;
    rel = rel.replace(`.${variant[1]}.`, '.');
  }
  const dest = join(target, rel);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, fill(readFileSync(file, 'utf8')));
}

const sync = spawnSync(process.execPath, [join(ROOT, 'scripts', 'sync-shared.mjs'), name], { stdio: 'inherit' });
if (sync.status !== 0) fail('Could not copy /shared into the new Actor.');

console.log(`
Created actors/${name} (${mode}).

Next:
  1. Replace every SCAFFOLD-TODO (grep -rn SCAFFOLD-TODO actors/${name} --exclude-dir=shared).
  2. Write the logic in src/run.js and its tests in test/. Use only operations that exist in
     https://crossly.net/openapi/seller.json, through src/shared/client.js.
  3. npm install (once, at the repo root), then: npm run gen && npm run check && npm test && npm run smoke
  4. Commit only actors/${name}/, STORE.md and README.md. See CONTRIBUTING.md.
`);
