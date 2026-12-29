// Crossly Price Dropper: lowers listing prices by a percent or an amount, never below a floor you set.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET  /v1/me                                 getMe                                token and scope check
//   GET  /v1/listings                           listListings                         select listings (noPriceChangeDays, tag, platform...)
//   GET  /v1/listings/{id}                      getListing                           the price now, when the selection did not carry it
//   POST /v1/listings/bulk-automation/preview   createListingBulkAutomationPreview   the new price per listing, changes nothing
//   POST /v1/listings/bulk-automation           createListingBulkAutomation          verb "price_drop": apply the drop
//
// Every listing is previewed first, in a dry run and in a confirmed run, and the drop is sent only when the
// preview shows a lower price that is not under your floor.
// Every write goes through applyChanges (src/shared/writes.js): dry run by default, confirmChanges to apply, an Idempotency-Key
// per write, one result row per change, a cap per run, deletions only behind allowDelete.
import { FatalRunError, checkToken, readToken } from './shared/input.js';
import { toNumber } from './shared/format.js';
import { clientFor } from './shared/runtime.js';
import { applyChanges, readWriteOptions, summarizeChanges } from './shared/writes.js';
import { labelOf, readPlatforms, readSelection, requireSelection, selectListings } from './listings.js';
import { previewVerb, runVerb, whySkipped } from './automation.js';

const number = (input, key) => {
  const raw = input?.[key];
  if (raw === undefined || raw === null || raw === '') return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new FatalRunError(`"${key}" must be a number above 0.`);
  return n;
};

export function readOptions(input) {
  const write = readWriteOptions(input, { defaultMaxChanges: 10 });
  const token = readToken(input, { required: write.live });
  const percent = number(input, 'dropPercent');
  const amount = number(input, 'dropAmount');
  if ((percent === undefined) === (amount === undefined)) throw new FatalRunError('Set exactly one of "dropPercent" or "dropAmount".');
  if (percent !== undefined && percent > 90) throw new FatalRunError('"dropPercent" must be 90 or less.');
  // Crossly's price_drop takes a percent of 0.5 to 95 (shared automation/bulk-automation.ts priceDropParamsSchema).
  if (percent !== undefined && percent < 0.5) throw new FatalRunError('"dropPercent" must be 0.5 or more.');
  const floor = number(input, 'floorPrice');
  if (floor === undefined) throw new FatalRunError('"floorPrice" is required: the lowest price a drop may reach, in the listing currency (for example 12.50).');
  const platforms = readPlatforms(input, 'platforms');
  const selection = readSelection(input);
  requireSelection(selection);
  const params = percent !== undefined ? { percent } : { amountCents: Math.round(amount * 100) };
  params.floorCents = Math.round(floor * 100);
  if (platforms.length) params.platforms = platforms;
  return { token, write, params, floor, platforms, selection };
}

export async function* planChanges(options, client, io) {
  const { params, floor } = options;
  const drop = params.percent !== undefined ? `${params.percent}%` : `${params.amountCents / 100}`;
  for await (const l of selectListings(client, io, options.selection)) {
    const base = { action: 'price_drop', targetType: 'listing', targetId: l.id, label: labelOf(l), after: { drop, floor } };
    if (l.error) {
      yield { ...base, error: l.error };
      continue;
    }
    if (!client) {
      yield { ...base, apply: async () => {}, note: 'Offline dry run: the current price was not read' };
      continue;
    }
    let before = toNumber(l.price);
    let preview;
    try {
      if (before === null) before = toNumber((await client.get(`/v1/listings/${encodeURIComponent(l.id)}`))?.price);
      preview = await previewVerb(client, io, 'price_drop', l.id, params);
    } catch (err) {
      yield { ...base, error: `Could not preview the price drop: ${err.message}` };
      continue;
    }
    const { row, data } = preview;
    if (!row?.eligible || row.priceCents === null || row.priceCents === undefined) {
      yield { ...base, before, noop: true, note: `Not changed: ${whySkipped(row, data)}` };
      continue;
    }
    const after = row.priceCents / 100;
    if (after < floor) {
      yield { ...base, before, after, error: `The preview price ${after} is under your floor ${floor}: nothing was sent` };
    } else if (before !== null && after >= before) {
      yield { ...base, before, after, noop: true, note: 'Already at or below the floor, or the drop would not lower the price' };
    } else {
      yield {
        ...base,
        before,
        after,
        apply: async (key) => {
          const { runIds } = await runVerb(client, 'price_drop', l.id, params, key);
          return { note: `Price drop started on ${row.platforms.join(', ')}`, after, runIds };
        },
      };
    }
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
    onProgress: async (c) => io.status(`Price dropper: ${c.read} listing(s) handled`),
  });
  await io.setValue('SUMMARY', { dryRun: !options.write.live, floor: options.floor, ...counts, stoppedEarly: fatal ?? null });
  return { message: summarizeChanges(counts, { live: options.write.live, fatal }), failed: Boolean(fatal) };
}
