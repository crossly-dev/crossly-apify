#!/usr/bin/env node
// Make Actors public on the Apify Store, a few a day.
//
// Apify allows five Actor publications a day per account ("daily-publication-limit-exceeded"), so the daily
// workflow (.github/workflows/publish-pending.yml) runs this once a day until every Actor is public.
//
// For each Actor folder that is on the account and not public yet, in PRIORITY order then by name:
//   1. it needs a finished build (the "Publish to Apify" workflow makes one on every push);
//   2. it needs one successful run: an earlier one counts, else it is run once with the prefilled input of its
//      input schema (a demo or an offline dry run that needs no Crossly token);
//   3. its listing text (store-listing.json), the account's shared logo and isPublic are set.
// It stops at the first "daily limit" answer. It never unpublishes anything and never prints the token.
//
//   APIFY_TOKEN=... node scripts/publish-pending.mjs [--dry] [--max 5]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DRY = process.argv.includes('--dry');
const maxAt = process.argv.indexOf('--max');
const MAX = maxAt > -1 ? Number(process.argv[maxAt + 1]) : 5;
const token = process.env.APIFY_TOKEN;
if (!token) {
  console.log('::warning::APIFY_TOKEN is not set: nothing to do.');
  process.exit(0);
}

// Published first: the ones most sellers want on day one. Everything else follows in name order.
const PRIORITY = [
  'crossly-importer',
  'crossly-inventory-exporter',
  'crossly-listings-exporter',
  'crossly-orders-sales-exporter',
  'crossly-sales-report',
  'crossly-stock-price-sync',
  'crossly-inbox-monitor',
  'crossly-listing-health-monitor',
  'crossly-tracking-uploader',
  'crossly-low-stock-monitor',
];

// A write Actor changes a seller's real data, so it goes public only after its request bodies were checked against
// Crossly's own route code (not just the OpenAPI text). Add a name here when that check is done. Read Actors and
// anything already public are not affected.
// crossly-offer-auto-responder is held: it finds a marketplace offer's conversation by matching listing and amount,
// because /v1/offers/received has no conversation id yet. Accepting an offer completes a sale, so it waits for the id.
const VERIFIED_WRITES = new Set(['crossly-importer', 'crossly-stock-price-sync', 'crossly-crossposter', 'crossly-delister', 'crossly-relister', 'crossly-price-dropper', 'crossly-listing-scheduler', 'crossly-listing-bulk-editor', 'crossly-publish-retrier', 'crossly-inventory-archiver', 'crossly-inventory-labels-sync', 'crossly-inventory-csv-importer', 'crossly-offers-to-likers', 'crossly-listing-sharer', 'crossly-canned-reply-sender', 'crossly-webhook-manager', 'crossly-templates-sync', 'crossly-import-runner', 'crossly-tracking-uploader', 'crossly-order-status-updater']);
const modeOf = (name) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'actors', name, 'package.json'), 'utf8')).crossly?.mode ?? 'read';
  } catch {
    return 'read';
  }
};

const api = async (method, p, body) => {
  const res = await fetch(`https://api.apify.com/v2${p}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, data: json.data, error: json.error };
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const me = (await api('GET', '/users/me')).data?.username;
if (!me) {
  console.log('::error::The Apify token was refused.');
  process.exit(1);
}
const mine = (await api('GET', '/acts?my=1&limit=500')).data?.items ?? [];
const folders = fs
  .readdirSync(path.join(ROOT, 'actors'))
  .filter((d) => fs.existsSync(path.join(ROOT, 'actors', d, '.actor', 'actor.json')))
  .sort((a, b) => {
    const ia = PRIORITY.indexOf(a);
    const ib = PRIORITY.indexOf(b);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || a.localeCompare(b);
  });

// The logo is uploaded once in Apify Console (on any Actor); its hosted URL is reused for the others.
let logo = null;
for (const row of mine) {
  const act = (await api('GET', `/acts/${row.id}`)).data;
  row.act = act;
  if (act?.pictureUrl && !logo) logo = act.pictureUrl;
}

let published = 0;
let alreadyPublic = 0;
const waiting = [];
const failed = [];
for (const name of folders) {
  const row = mine.find((a) => a.name === name);
  if (!row) {
    waiting.push(`${name} (not on Apify yet)`);
    continue;
  }
  const act = row.act;
  if (act.isPublic) {
    alreadyPublic++;
    continue;
  }
  if (published >= MAX) {
    waiting.push(name);
    continue;
  }
  if (modeOf(name) === 'write' && !VERIFIED_WRITES.has(name)) {
    waiting.push(`${name} (write Actor, not verified yet)`);
    continue;
  }
  if (!act.taggedBuilds?.latest) {
    waiting.push(`${name} (no finished build)`);
    continue;
  }
  const dir = path.join(ROOT, 'actors', name);
  const listing = JSON.parse(fs.readFileSync(path.join(dir, 'store-listing.json'), 'utf8'));
  if (DRY) {
    console.log(`${name}: would be run once and published`);
    published++;
    continue;
  }
  const runs = (await api('GET', `/acts/${row.id}/runs?limit=5&desc=1`)).data?.items ?? [];
  let ok = runs.some((r) => r.status === 'SUCCEEDED');
  if (!ok) {
    const schema = JSON.parse(fs.readFileSync(path.join(dir, '.actor', 'input_schema.json'), 'utf8'));
    const input = {};
    for (const [key, prop] of Object.entries(schema.properties ?? {})) if ('prefill' in prop) input[key] = prop.prefill;
    const run = await api('POST', `/acts/${row.id}/runs?waitForFinish=120`, input);
    let status = run.data?.status;
    for (let i = 0; i < 12 && run.data?.id && (status === 'RUNNING' || status === 'READY'); i++) {
      await sleep(5000);
      status = (await api('GET', `/actor-runs/${run.data.id}`)).data?.status;
    }
    ok = status === 'SUCCEEDED';
    if (!ok) {
      failed.push(`${name}: first run ${status ?? 'did not start'}`);
      continue;
    }
  }
  let put = await api('PUT', `/acts/${row.id}`, {
    ...listing,
    ...(logo && !act.pictureUrl ? { pictureUrl: logo } : {}),
    isPublic: true,
  });
  if (put.error?.type === 'invalid-picture-url') put = await api('PUT', `/acts/${row.id}`, { ...listing, isPublic: true });
  if (put.error?.type === 'daily-publication-limit-exceeded') {
    console.log(`Apify's daily limit is reached: ${name} and the rest wait for tomorrow's run.`);
    waiting.push(name, ...folders.slice(folders.indexOf(name) + 1).filter((n) => !mine.find((a) => a.name === n)?.act?.isPublic));
    break;
  }
  if (put.data?.isPublic) {
    console.log(`${name}: public${put.data.pictureUrl ? '' : ' (no logo set)'}`);
    published++;
  } else {
    failed.push(`${name}: ${put.error?.type ?? put.status} ${put.error?.message ?? ''}`.trim());
  }
}

const left = [...new Set(waiting)];
console.log(`\n${folders.length} Actors | made public now: ${published} | already public: ${alreadyPublic} | waiting: ${left.length} | failed: ${failed.length}`);
if (left.length) console.log(`waiting: ${left.join(', ')}`);
for (const line of failed) console.log(`::warning::${line}`);
