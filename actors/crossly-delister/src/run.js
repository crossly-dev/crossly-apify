// Crossly Delister: ends the marketplace listings of the Crossly listings you select, on the marketplaces you name.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET  /v1/me                           getMe                      token and scope check
//   GET  /v1/listings                     listListings               select listings by filter or look up a SKU
//   POST /v1/listings/bulk-delist-preview createListingBulkDelistPreview  which marketplaces a delist would touch (changes nothing)
//   POST /v1/listings/bulk-delist         createListingBulkDelist    { listingIds, platforms }: take the listing down on those marketplaces
//
// Checked against Crossly's route code (api-v1 routes/v1/write/listings-bulk/delist.ts, delist-preview.ts):
//   - both POSTs need the listings:write scope, the preview too, so a dry run with a token needs it as well;
//   - the preview only reads (active marketplace rows per listing) and changes nothing;
//   - the delist reads an optional `platforms` list and takes down only those marketplace copies. Without it every
//     live copy is taken down.
// This Actor is stricter than the API: it only delists a listing when every marketplace the preview says it is live
// on is one you named, and it still sends `platforms`, so a copy that went live elsewhere between the preview and
// the delist is not touched. Any other listing is left alone and reported.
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
    let named = platforms; // narrowed below to the named marketplaces the listing is live on
    const apply = async (key) => {
      const { data } = await client.write('POST', '/v1/listings/bulk-delist', { listingIds: [l.id], platforms: named }, key);
      return { note: data?.message ?? 'Delist queued', after: { liveOn: [], bulkJobId: data?.bulkJobId ?? null } };
    };
    if (!client) {
      yield { ...base, note: `Offline dry run: the marketplaces were not read. A live run only delists it if it is live on ${platforms.join(', ')} and nowhere else` };
      continue;
    }
    let active;
    let ids; // the marketplace ids exactly as Crossly reports them: what the delist is sent with
    try {
      const preview = await postPreview(client, io, '/v1/listings/bulk-delist-preview', { listingIds: [l.id] });
      ids = (preview?.marketplaces ?? []).filter((m) => m.activeCount > 0).map((m) => String(m.platform));
      active = ids.map((p) => p.toLowerCase());
    } catch (err) {
      yield { ...base, error: `Could not preview the delist: ${err.message}` };
      continue;
    }
    const outside = active.filter((p) => !platforms.includes(p));
    if (active.length === 0) yield { ...base, before: { liveOn: [] }, noop: true, note: 'Not live on any marketplace' };
    else if (outside.length) {
      yield { ...base, before: { liveOn: active }, after: { liveOn: active }, noop: true, note: `Left alone: it is also live on ${outside.join(', ')}, which you did not name: this Actor only delists a listing when every marketplace it is live on is one you named` };
    } else {
      named = ids;
      yield { ...base, before: { liveOn: active }, keyBody: { action: 'delist', id: l.id, platforms: active }, apply };
    }
  }
}

export async function run(io) {
  const options = readOptions(io.input);
  let client = null;
  if (options.token) {
    client = clientFor(io, options.token);
    // The delist preview is a POST that Crossly gates on listings:write, so a dry run with a token needs it too.
    await checkToken(client, { allOf: ['listings:read', 'listings:write'] });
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
