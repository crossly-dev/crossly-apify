// Crossly Crossposter: publishes listings you already have in Crossly to the marketplaces you name.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET  /v1/me                      getMe                    token and scope check
//   GET  /v1/listings                listListings             select listings by filter or look up a SKU
//   GET  /v1/listings/{id}           getListing               where a listing is live now (the "before" value)
//   POST /v1/listings/bulk-crosspost createListingBulkCrosspost  publish one listing to the named marketplaces
//
// A confirmed run makes real listings go live. Every write goes through applyChanges (src/shared/writes.js):
// dry run by default, confirmChanges to apply, an Idempotency-Key per write, one result row per listing,
// a cap per run.
import { checkToken, readBool, readEnum, readToken } from './shared/input.js';
import { clientFor } from './shared/runtime.js';
import { applyChanges, readWriteOptions, summarizeChanges } from './shared/writes.js';
import { labelOf, liveMarketplaces, readPlatforms, readSelection, requireSelection, selectListings } from './listings.js';

export function readOptions(input) {
  const write = readWriteOptions(input, { defaultMaxChanges: 10 });
  const token = readToken(input, { required: write.live });
  const platforms = readPlatforms(input, 'platforms', { required: true });
  const selection = readSelection(input);
  requireSelection(selection);
  const textMode = readEnum(input, 'textMode', ['keep', 'shorten_ai', 'write_ai'], 'keep');
  const acceptOverageFee = readBool(input, 'acceptOverageFee', false);
  return { token, write, platforms, selection, textMode, acceptOverageFee };
}

export async function* planChanges(options, client, io) {
  const { platforms, textMode, acceptOverageFee } = options;
  for await (const l of selectListings(client, io, options.selection)) {
    const base = { action: 'publish', targetType: 'listing', targetId: l.id, label: labelOf(l), after: { publishTo: platforms } };
    if (l.error) {
      yield { ...base, error: l.error };
      continue;
    }
    if (!client) {
      yield { ...base, apply: async () => {} };
      continue;
    }
    let live;
    try {
      live = (await liveMarketplaces(client, l.id)).live;
    } catch (err) {
      yield { ...base, error: `Could not read the listing: ${err.message}` };
      continue;
    }
    const publishTo = platforms.filter((p) => !live.includes(p));
    const plan = { ...base, before: { liveOn: live }, after: { publishTo } };
    if (publishTo.length === 0) {
      yield { ...plan, noop: true, note: 'Already live on every marketplace you named' };
      continue;
    }
    yield {
      ...plan,
      apply: async (key) => {
        const body = { listingIds: [l.id], platforms: publishTo, skipListed: true, textMode };
        if (acceptOverageFee) body.confirmOverFreeQuota = true;
        const { data } = await client.write('POST', '/v1/listings/bulk-crosspost', body, key);
        if (data?.refused?.count > 0) throw new Error(data.refused.error?.message ?? 'Crossly refused to publish this listing');
        return { note: data?.message ?? 'Queued', after: { publishTo, bulkJobId: data?.bulkJobId ?? null } };
      },
    };
  }
}

export async function run(io) {
  const options = readOptions(io.input);
  let client = null;
  if (options.token) {
    client = clientFor(io, options.token);
    // Crossly compares scopes exactly: listings:write does not include listings:read, and the run reads listings.
    await checkToken(client, { allOf: options.write.live ? ['listings:read', 'listings:write'] : ['listings:read'] });
  } else {
    io.log.warning('No Crossly token: an offline dry run. The input is checked, nothing is read from Crossly.');
  }
  const { counts, fatal } = await applyChanges({
    changes: planChanges(options, client, io),
    options: options.write,
    push: io.push,
    scope: io.runScope,
    onProgress: async (c) => io.status(`Crossposter: ${c.read} listing(s) handled`),
  });
  await io.setValue('SUMMARY', { dryRun: !options.write.live, platforms: options.platforms, ...counts, stoppedEarly: fatal ?? null });
  return { message: summarizeChanges(counts, { live: options.write.live, fatal }), failed: Boolean(fatal) };
}
