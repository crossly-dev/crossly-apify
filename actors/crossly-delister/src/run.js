// Crossly Delister: ends the marketplace listings of the Crossly listings you select, on the marketplaces you name.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET  /v1/me                           getMe                      token and scope check
//   GET  /v1/listings                     listListings               select listings by filter or look up a SKU
//   POST /v1/listings/bulk-delist-preview createListingBulkDelistPreview  which marketplaces a delist would touch (changes nothing)
//   POST /v1/listings/bulk-delist         createListingBulkDelist    end the listing on every marketplace it is live on
//
// The API's delist always ends a listing everywhere it is live, so this Actor only delists a listing when every
// marketplace the preview says it would touch is one you named. Any other listing is left alone and reported.
// Ending a listing is a destructive change: a live run needs "Allow deletions" on top of "Confirm changes" (a dry run
// previews it without, so the preview shows what a live run would do).
// Every write goes through applyChanges (src/shared/writes.js): dry run by default, confirmChanges to apply, an Idempotency-Key
// per write, one result row per change, a cap per run, deletions only behind allowDelete.
import { checkToken, readToken } from './shared/input.js';
import { clientFor } from './shared/runtime.js';
import { applyChanges, readWriteOptions, summarizeChanges } from './shared/writes.js';
import { labelOf, postPreview, readPlatforms, readSelection, requireSelection, selectListings } from './listings.js';

export function readOptions(input) {
  const write = readWriteOptions(input, { defaultMaxChanges: 10 });
  const token = readToken(input, { required: write.live });
  const platforms = readPlatforms(input, 'platforms', { required: true });
  const selection = readSelection(input);
  requireSelection(selection);
  return { token, write, platforms, selection };
}

export async function* planChanges(options, client, io) {
  const { platforms } = options;
  for await (const l of selectListings(client, io, options.selection)) {
    const base = { action: 'delist', targetType: 'listing', targetId: l.id, label: labelOf(l), destructive: options.write.live, after: { liveOn: [] } };
    if (l.error) {
      yield { ...base, error: l.error };
      continue;
    }
    const apply = async (key) => {
      const { data } = await client.write('POST', '/v1/listings/bulk-delist', { listingIds: [l.id] }, key);
      return { note: data?.message ?? 'Delist queued', after: { liveOn: [], bulkJobId: data?.bulkJobId ?? null } };
    };
    if (!client) {
      yield { ...base, note: `Offline dry run: the marketplaces were not read. A live run only delists it if it is live on ${platforms.join(', ')} and nowhere else` };
      continue;
    }
    let active;
    try {
      const preview = await postPreview(client, io, '/v1/listings/bulk-delist-preview', { listingIds: [l.id] });
      active = (preview?.marketplaces ?? []).filter((m) => m.activeCount > 0).map((m) => String(m.platform).toLowerCase());
    } catch (err) {
      yield { ...base, error: `Could not preview the delist: ${err.message}` };
      continue;
    }
    const outside = active.filter((p) => !platforms.includes(p));
    if (active.length === 0) yield { ...base, before: { liveOn: [] }, noop: true, note: 'Not live on any marketplace' };
    else if (outside.length) {
      yield { ...base, before: { liveOn: active }, after: { liveOn: active }, noop: true, note: `Left alone: it is also live on ${outside.join(', ')}, which you did not name, and a delist ends a listing everywhere it is live` };
    } else yield { ...base, before: { liveOn: active }, apply };
  }
}

export async function run(io) {
  const options = readOptions(io.input);
  let client = null;
  if (options.token) {
    client = clientFor(io, options.token);
    await checkToken(client, { allOf: [options.write.live ? 'listings:write' : 'listings:read'] });
  } else {
    io.log.warning('No Crossly token: an offline dry run. The input is checked, nothing is read from Crossly.');
  }
  const { counts, fatal } = await applyChanges({
    changes: planChanges(options, client, io),
    options: options.write,
    push: io.push,
    scope: io.runScope,
    onProgress: async (c) => io.status(`Delister: ${c.read} listing(s) handled`),
  });
  await io.setValue('SUMMARY', { dryRun: !options.write.live, platforms: options.platforms, ...counts, stoppedEarly: fatal ?? null });
  return { message: summarizeChanges(counts, { live: options.write.live, fatal }), failed: Boolean(fatal) };
}
