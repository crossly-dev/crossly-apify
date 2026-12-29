// Crossly Importer: turns an Apify dataset (or an inline list of items) into Crossly inventory items.
import { readFileSync } from 'node:fs';
import { Actor, log } from 'apify';
import { createCrosslyClient } from './crossly.js';
import { FatalRunError, describeError, normalizeInput, preflight, runImport, summarize } from './run.js';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const PAGE_SIZE = 500;

/** Pages through a dataset; stops reading as soon as the consumer stops iterating (maxItems). */
async function* datasetItems(datasetId) {
  let dataset;
  try {
    dataset = await Actor.openDataset(datasetId);
  } catch (err) {
    throw new FatalRunError(`Could not open dataset "${datasetId}": ${err?.message ?? err}`);
  }
  let offset = 0;
  for (;;) {
    const { items, total } = await dataset.getData({ offset, limit: PAGE_SIZE });
    if (!items || items.length === 0) return;
    for (const item of items) yield item;
    offset += items.length;
    if (typeof total === 'number' && offset >= total) return;
  }
}

async function* allItems(options) {
  if (options.datasetId) yield* datasetItems(options.datasetId);
  yield* options.items;
}

await Actor.init();

let exitMessage;
let exitCode = 0;
try {
  const options = normalizeInput(await Actor.getInput());
  const dryRun = options.mode === 'dryRun';

  let client = null;
  if (options.token) {
    client = createCrosslyClient({
      token: options.token,
      userAgent: `crossly-apify/${version}`,
      onWait: (msg) => {
        log.info(msg);
        Actor.setStatusMessage(`${msg}`).catch(() => {});
      },
    });
    await Actor.setStatusMessage('Checking your Crossly token...');
    const me = await preflight(client, { dryRun });
    log.info(`Connected to Crossly as ${me.displayName || me.email || me.userId} (plan: ${me.subscriptionTier ?? 'unknown'})`);
  } else {
    log.warning('No Crossly token: running an offline dry run (field mapping only, no SKU lookup).');
  }

  await Actor.setStatusMessage(dryRun ? 'Validating items (dry run)...' : 'Importing items into Crossly...');
  const dataset = await Actor.openDataset();
  const { counts, fatal } = await runImport({
    client,
    options,
    source: allItems(options),
    pushResult: (row) => dataset.pushData(row),
    onProgress: (c) => Actor.setStatusMessage(`Processed ${c.read}: created ${c.created}, skipped ${c.skipped}, failed ${c.failed}`),
  });

  exitMessage = summarize(counts, { dryRun, fatal });
  await Actor.setValue('SUMMARY', { mode: options.mode, ...counts, stoppedEarly: fatal ?? null });
  const nothingWorked = counts.read > 0 && counts.failed === counts.read;
  if (fatal || nothingWorked) exitCode = 1;
  if (counts.read === 0) {
    exitMessage = 'The source contained no items, nothing to import.';
  }
} catch (err) {
  exitCode = 1;
  exitMessage = err instanceof FatalRunError ? err.message : describeError(err);
  if (!(err instanceof FatalRunError)) log.exception(err instanceof Error ? err : new Error(String(err)), 'Run failed');
}

log[exitCode ? 'error' : 'info'](exitMessage);
await Actor.exit(exitMessage, { exitCode });
