#!/usr/bin/env node
// Writes the per-Actor tables of STORE.md and README.md from each Actor's store-listing.json, .actor/actor.json
// and package.json. The tables are never edited by hand.
//   node scripts/gen-store.mjs           rewrite the tables
//   node scripts/gen-store.mjs --check   fail when a table is out of date (CI)
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, listActors, loadActor } from './lib.mjs';

const check = process.argv.includes('--check');
const actors = listActors().map(loadActor);
const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');

const storeTable = [
  '| Actor name | Kind | Title | SEO title | SEO description | Description | Categories | Version |',
  '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ...actors.map(({ name, listing, actor, mode }) =>
    `| [\`${name}\`](actors/${name}) | ${mode} | ${cell(listing.title)} | ${cell(listing.seoTitle)} (${listing.seoTitle.length}) | ${cell(listing.seoDescription)} (${listing.seoDescription.length}) | ${cell(listing.description)} (${listing.description.length}) | ${listing.categories.map((c) => `\`${c}\``).join(', ')} | ${actor.version} |`),
].join('\n');

const readmeTable = [
  '| Actor | What it does | Changes data in Crossly? |',
  '| --- | --- | --- |',
  ...actors.map(({ name, listing, mode }) =>
    `| [${cell(listing.title)}](actors/${name}) | ${cell(listing.description)} | ${mode === 'write' ? 'Yes, after a dry run and an explicit confirmation' : 'No, read only'} |`),
].join('\n');

const targets = [
  ['STORE.md', storeTable],
  ['README.md', readmeTable],
];
const stale = [];
for (const [file, table] of targets) {
  const path = join(ROOT, file);
  const before = readFileSync(path, 'utf8');
  const block = /(<!-- actors:start[^>]*-->)[\s\S]*?(<!-- actors:end -->)/;
  if (!block.test(before)) throw new Error(`${file} has no <!-- actors:start --> ... <!-- actors:end --> block`);
  const after = before.replace(block, (_, a, b) => `${a}\n${table}\n${b}`);
  if (after === before) continue;
  if (check) stale.push(file);
  else writeFileSync(path, after);
}

if (stale.length) {
  console.error(`${stale.join(' and ')} out of date. Run: npm run gen`);
  process.exit(1);
}
console.log(`${check ? 'tables are current' : 'tables written'}: ${actors.length} Actor(s)`);
