#!/usr/bin/env node
// The repo-level check CI runs: every Actor folder is complete, valid, within Apify's listing limits, worded
// neutrally and uniquely named. Prints every problem and exits 1 when there is one.
//   node scripts/check-actors.mjs [name...]
import { existsSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import {
  CATEGORIES, LIMITS, ROOT, actorDir, listActors, readJson, readText, withoutCodeBlocks, wordingProblems,
} from './lib.mjs';

// --allow-scaffold: accept the SCAFFOLD-TODO placeholders of a fresh skeleton (CI uses it to prove that
// scripts/new-actor.mjs still produces an otherwise valid Actor). Never use it for a real Actor.
const allowScaffold = process.argv.includes('--allow-scaffold');
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const names = only.length ? only : listActors();
const problems = [];
const seen = { title: new Map(), seoTitle: new Map() };

const REQUIRED_FILES = [
  '.actor/actor.json', '.actor/input_schema.json', '.actor/dataset_schema.json', '.actor/output_schema.json',
  'Dockerfile', 'README.md', 'CHANGELOG.md', 'store-listing.json', 'package.json', 'src/main.js',
];
const ALLOWED_LISTING_KEYS = ['title', 'seoTitle', 'seoDescription', 'description', 'categories'];
const MAX_DEPENDENCIES = 3;
const MAX_SOURCE_LINES = 450;

function checkActor(name) {
  const dir = actorDir(name);
  const bad = (msg) => problems.push(`${name}: ${msg}`);
  const tryJson = (rel) => {
    try {
      return readJson(join(dir, rel));
    } catch (err) {
      bad(`${rel} is not valid JSON (${err.message})`);
      return null;
    }
  };

  if (!/^crossly-[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) bad('the folder name must be kebab-case and start with "crossly-"');
  const missing = REQUIRED_FILES.filter((f) => !existsSync(join(dir, f)));
  for (const f of missing) bad(`missing ${f}`);
  if (missing.length) return;
  const tests = existsSync(join(dir, 'test')) ? readdirSync(join(dir, 'test')).filter((f) => f.endsWith('.test.js')) : [];
  if (tests.length === 0) bad('has no test/*.test.js');

  const actor = tryJson('.actor/actor.json');
  const input = tryJson('.actor/input_schema.json');
  const dataset = tryJson('.actor/dataset_schema.json');
  const output = tryJson('.actor/output_schema.json');
  const listing = tryJson('store-listing.json');
  const pkg = tryJson('package.json');
  if (!actor || !input || !dataset || !output || !listing || !pkg) return;

  // actor.json
  if (actor.actorSpecification !== 1) bad('actor.json actorSpecification must be 1');
  if (actor.name !== name) bad(`actor.json name "${actor.name}" must equal the folder name`);
  if (!/^\d+\.\d+$/.test(String(actor.version))) bad('actor.json version must be Number.Number, for example 1.0');
  for (const [key, value] of [
    ['dockerfile', actor.dockerfile], ['readme', actor.readme], ['changelog', actor.changelog], ['input', actor.input],
    ['output', actor.output], ['storages.dataset', actor.storages?.dataset],
  ]) {
    if (typeof value !== 'string') bad(`actor.json ${key} must be a file path`);
    else {
      const target = resolve(dir, '.actor', value);
      if (relative(dir, target).startsWith('..')) bad(`actor.json ${key} points outside the Actor folder (apify push uploads only this folder)`);
      else if (!existsSync(target)) bad(`actor.json ${key} points at a missing file: ${value}`);
    }
  }
  if (actor.dockerContextDir) bad('actor.json must not set dockerContextDir: the Actor folder is the whole build context');
  const [min, def, max] = [actor.minMemoryMbytes, actor.defaultMemoryMbytes, actor.maxMemoryMbytes];
  if (![min, def, max].every(Number.isInteger) || min > def || def > max || max > 1024) {
    bad('actor.json needs minMemoryMbytes <= defaultMemoryMbytes <= maxMemoryMbytes <= 1024 (these Actors only call an API)');
  }

  // store-listing.json: sent as is to PUT /v2/acts/<user>~<name>, so nothing else may be in it.
  for (const key of Object.keys(listing)) if (!ALLOWED_LISTING_KEYS.includes(key)) bad(`store-listing.json has an unknown key "${key}"`);
  for (const [key, [lo, hi]] of Object.entries(LIMITS)) {
    const value = listing[key];
    if (typeof value !== 'string') bad(`store-listing.json ${key} is missing`);
    else if (value.length < lo || value.length > hi) bad(`store-listing.json ${key} is ${value.length} characters, must be ${lo}-${hi}`);
    for (const p of wordingProblems(value)) bad(`store-listing.json ${key} ${p}`);
  }
  if (!Array.isArray(listing.categories) || listing.categories.length < 1 || listing.categories.length > 3) {
    bad('store-listing.json categories must list 1 to 3 Apify category keys');
  } else {
    for (const c of listing.categories) if (!CATEGORIES.includes(c)) bad(`store-listing.json category "${c}" is not an Apify category key`);
  }
  if (actor.title !== listing.title) bad('actor.json title must equal store-listing.json title');
  if (actor.description !== listing.description) bad('actor.json description must equal store-listing.json description');
  for (const key of ['title', 'seoTitle']) {
    const other = seen[key].get(listing[key]);
    if (other) bad(`store-listing.json ${key} is the same as ${other}'s`);
    else seen[key].set(listing[key], name);
  }

  // package.json
  if (pkg.name !== name) bad(`package.json name "${pkg.name}" must equal the folder name`);
  if (pkg.type !== 'module') bad('package.json must set "type": "module"');
  if (pkg.scripts?.start !== 'node src/main.js') bad('package.json scripts.start must be "node src/main.js"');
  const deps = Object.keys(pkg.dependencies ?? {});
  if (!deps.includes('apify')) bad('package.json must depend on apify');
  if (deps.length > MAX_DEPENDENCIES) bad(`package.json has ${deps.length} dependencies, at most ${MAX_DEPENDENCIES} (apify plus one or two small ones)`);
  const mode = pkg.crossly?.mode;
  if (mode !== 'read' && mode !== 'write') bad('package.json needs "crossly": { "mode": "read" } or { "mode": "write" }');

  // input schema
  const props = input.properties ?? {};
  if (input.schemaVersion !== 1) bad('input_schema.json schemaVersion must be 1');
  for (const p of [...wordingProblems(input.title), ...wordingProblems(input.description)]) bad(`input_schema.json title/description ${p}`);
  const token = props.crosslyToken;
  if (!token) bad('input_schema.json needs the "crosslyToken" field');
  else if (token.isSecret !== true || token.type !== 'string') bad('input_schema.json crosslyToken must be a string with "isSecret": true');
  if ((input.required ?? []).includes('crosslyToken')) bad('crosslyToken must not be required: the first run on Apify has no token and must still succeed');
  for (const [key, prop] of Object.entries(props)) {
    if (!prop.title || !prop.description) bad(`input_schema.json "${key}" needs a title and a description`);
    for (const p of [...wordingProblems(prop.title, { names: true }), ...wordingProblems(prop.description, { names: false })]) {
      bad(`input_schema.json "${key}" ${p}`);
    }
  }

  // source
  const sources = readdirSync(join(dir, 'src')).filter((f) => f.endsWith('.js'));
  const code = sources.map((f) => readText(join(dir, 'src', f))).join('\n');
  for (const f of sources) {
    const lines = readText(join(dir, 'src', f)).split('\n').length;
    if (lines > MAX_SOURCE_LINES) bad(`src/${f} is ${lines} lines: split it (limit ${MAX_SOURCE_LINES})`);
  }
  if (!existsSync(join(dir, 'src', 'shared', 'client.js'))) bad('src/shared is missing: run npm run sync');
  if (/\bfetch\(/.test(code)) bad('src/*.js calls fetch directly: use the shared client (src/shared/client.js) or src/shared/notify.js');
  if (mode === 'read' && /\.write\(|method:\s*['"](POST|PUT|PATCH|DELETE)/.test(code)) {
    bad('is marked "mode": "read" but its source sends a write');
  }
  if (mode === 'write') {
    // The safety rails: dry run by default, an explicit confirmation, a cap with a low default.
    const dryDefault = props.dryRun ? props.dryRun.type === 'boolean' && props.dryRun.default === true : props.mode?.default === 'dryRun';
    if (!dryDefault) bad('a write Actor needs "dryRun" (boolean, default true)');
    if (props.confirmChanges?.type !== 'boolean' || props.confirmChanges.default !== false) bad('a write Actor needs "confirmChanges" (boolean, default false)');
    const cap = props.maxChanges ?? props.maxItems;
    if (!cap || !Number.isInteger(cap.default) || cap.default < 1 || cap.default > 100) bad('a write Actor needs "maxChanges" (integer) with a default between 1 and 100');
    if (/DELETE/.test(code) && props.allowDelete?.default !== false) bad('this Actor sends DELETE, so it needs "allowDelete" (boolean, default false)');
    if (!/confirmChanges/.test(code)) bad('a write Actor must read confirmChanges (use readWriteOptions from src/shared/writes.js)');
  }

  // dataset and output schema
  if (dataset.actorSpecification !== 1 || !dataset.fields?.properties) bad('dataset_schema.json needs actorSpecification 1 and fields.properties');
  if (!dataset.views || Object.keys(dataset.views).length === 0) bad('dataset_schema.json needs at least one view');
  if (output.actorOutputSchemaVersion !== 1 || !output.properties) bad('output_schema.json needs actorOutputSchemaVersion 1 and properties');

  // README, CHANGELOG, Dockerfile
  const readme = readText(join(dir, 'README.md'));
  if (readme.length < 2000 && !allowScaffold) bad('README.md is too short to be a Store page (under 2000 characters)');
  for (const heading of ['## Input', '## Output', '## FAQ']) if (!readme.includes(heading)) bad(`README.md needs a "${heading}" section`);
  if (!/^## .*(cost|price|pricing)/im.test(readme)) bad('README.md needs a section about cost (no Actor fee)');
  if (!/schedul/i.test(readme)) bad('README.md must say how to schedule the Actor');
  for (const p of wordingProblems(withoutCodeBlocks(readme))) bad(`README.md ${p} (names may appear only inside code examples)`);
  if (!new RegExp(`^## ${String(pkg.version).replace(/\./g, '\\.')}\\b`, 'm').test(readText(join(dir, 'CHANGELOG.md')))) {
    bad(`CHANGELOG.md has no "## ${pkg.version}" entry for the package.json version`);
  }
  if (!String(pkg.version).startsWith(`${actor.version}.`)) bad(`package.json version ${pkg.version} must start with the actor.json version ${actor.version}`);
  if (!/^FROM apify\/actor-node:22\b/m.test(readText(join(dir, 'Dockerfile')))) bad('Dockerfile must build FROM apify/actor-node:22');

  // Text the scaffold wrote and nobody replaced.
  for (const rel of [...REQUIRED_FILES, ...sources.map((f) => `src/${f}`)]) {
    if (!allowScaffold && readText(join(dir, rel)).includes('SCAFFOLD-TODO')) bad(`${rel} still has SCAFFOLD-TODO text from the scaffold`);
  }
}

for (const name of names) {
  if (!existsSync(join(actorDir(name), '.actor', 'actor.json'))) problems.push(`${name}: no such Actor folder`);
  else checkActor(name);
}

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} problem(s) in ${relative(process.cwd(), ROOT) || '.'}/actors. See CONTRIBUTING.md.`);
  process.exit(1);
}
console.log(`${names.length} Actor(s) checked: all good`);
