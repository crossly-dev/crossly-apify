// Crossly Relister: relists stale listings (live for at least N days) with Crossly's own relist automation.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET  /v1/me                                 getMe                                token and scope check
//   GET  /v1/listings                           listListings                         stale listings: listedDaysMin / platform / tag filters
//   POST /v1/listings/bulk-automation/preview   createListingBulkAutomationPreview   which listings are eligible, changes nothing
//   POST /v1/listings/bulk-automation           createListingBulkAutomation          verb "relist": start the relist runs
//
// Every listing is previewed first, in a dry run and in a confirmed run, and only an eligible one is sent.
// Every write goes through applyChanges (src/shared/writes.js): dry run by default, confirmChanges to apply, an Idempotency-Key
// per write, one result row per change, a cap per run, deletions only behind allowDelete.
import { checkToken, readInt, readToken } from './shared/input.js';
import { clientFor } from './shared/runtime.js';
import { applyChanges, readWriteOptions, summarizeChanges } from './shared/writes.js';
import { labelOf, readPlatforms, readSelection, requireSelection, selectListings } from './listings.js';
import { previewVerb, runVerb, whySkipped } from './automation.js';

export function readOptions(input) {
  const write = readWriteOptions(input, { defaultMaxChanges: 10 });
  const token = readToken(input, { required: write.live });
  const minAgeDays = readInt(input, 'minAgeDays', { fallback: 30, min: 1, max: 3650 });
  const platforms = readPlatforms(input, 'platforms');
  const selection = readSelection(input);
  const explicit = selection.listingIds.length || selection.skus.length || selection.datasetId;
  if (!explicit) {
    // No explicit list: relist what has been live for at least minAgeDays (and nothing younger).
    selection.listedDaysMin = Math.max(selection.listedDaysMin ?? 0, minAgeDays);
    selection.hasFilter = true;
    selection.status ||= 'active';
  }
  requireSelection(selection);
  return { token, write, minAgeDays, platforms, selection };
}

export async function* planChanges(options, client, io) {
  const params = { minAgeDays: options.minAgeDays };
  if (options.platforms.length) params.platforms = options.platforms;
  for await (const l of selectListings(client, io, options.selection)) {
    const base = { action: 'relist', targetType: 'listing', targetId: l.id, label: labelOf(l), after: { relist: options.platforms.length ? options.platforms : 'every marketplace it is live on' } };
    if (l.error) {
      yield { ...base, error: l.error };
      continue;
    }
    if (!client) {
      yield { ...base, apply: async () => {}, note: `Offline dry run: eligibility was not checked (a listing must be live at least ${options.minAgeDays} days)` };
      continue;
    }
    let preview;
    try {
      preview = await previewVerb(client, io, 'relist', l.id, params);
    } catch (err) {
      yield { ...base, error: `Could not preview the relist: ${err.message}` };
      continue;
    }
    const { row, data } = preview;
    const before = { daysListed: l.daysListed ?? null };
    if (!row?.eligible) {
      yield { ...base, before, noop: true, note: `Not relisted: ${whySkipped(row, data)}` };
      continue;
    }
    yield {
      ...base,
      before,
      after: { relist: row.platforms },
      apply: async (key) => {
        const { runIds } = await runVerb(client, 'relist', l.id, params, key);
        return { note: `Relist started on ${row.platforms.join(', ')}`, after: { relist: row.platforms, runIds } };
      },
    };
  }
}

export async function run(io) {
  const options = readOptions(io.input);
  let client = null;
  if (options.token) {
    client = clientFor(io, options.token);
    // The automation preview is a POST that Crossly gates on listings:write, so a dry run with a token needs it too.
    await checkToken(client, { allOf: ['listings:read', 'listings:write'] });
  } else {
    io.log.warning('No Crossly token: an offline dry run. The input is checked, nothing is read from Crossly.');
  }
  const { counts, fatal } = await applyChanges({
    changes: planChanges(options, client, io),
    options: options.write,
    push: io.push,
    scope: io.runScope,
    onProgress: async (c) => io.status(`Relister: ${c.read} listing(s) handled`),
  });
  await io.setValue('SUMMARY', { dryRun: !options.write.live, minAgeDays: options.minAgeDays, ...counts, stoppedEarly: fatal ?? null });
  return { message: summarizeChanges(counts, { live: options.write.live, fatal }), failed: Boolean(fatal) };
}
