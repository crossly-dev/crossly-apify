// Crossly Stock & Price Sync: rows of SKU + quantity and/or price -> stock and listing prices in Crossly.
// Changes data. Crossly operations used (https://crossly.net/openapi/seller.json):
//   GET   /v1/me                        getMe                        token and scope check
//   GET   /v1/inventory?sku=            listInventory                the item behind a SKU and its stock now
//   POST  /v1/inventory/bulk-quantity   createInventoryBulkQuantity  { mode: "set", items: [{ id, quantity }], syncMarketplaces }
//   GET   /v1/listings?sku=             listListings                 the listing(s) behind a SKU and their price now
//   PATCH /v1/listings/{id}             updateListing                { changes: { price } }
//
// What the two writes do, from the API description:
//   bulk-quantity sets the AVAILABLE stock (units reserved by open orders are kept). Stock changes at once and,
//   with syncMarketplaces, live listings are pushed in the background; anything dropping to 0 is delisted.
//   PATCH /v1/listings/{id} edits the listing and pushes the edit everywhere the listing is live.
// Every write goes through applyChanges (src/shared/writes.js): dry run by default, confirmChanges to apply,
// an Idempotency-Key per write, one result row per change, a cap per run, stock 0 only behind allowDelete.
import { plan } from './plan.js';
import { FatalRunError, checkToken, readBool, readObjectList, readString, readToken } from './shared/input.js';
import { clientFor } from './shared/runtime.js';
import { applyChanges, readWriteOptions, summarizeChanges } from './shared/writes.js';

export function readOptions(input) {
  const write = readWriteOptions(input, { defaultMaxChanges: 25 });
  const options = {
    token: readToken(input, { required: write.live }),
    datasetId: readString(input, 'datasetId', { maxLength: 100 }),
    rows: readObjectList(input, 'rows'),
    fields: {
      sku: readString(input, 'skuField', { fallback: 'sku', maxLength: 80 }),
      quantity: readString(input, 'quantityField', { fallback: 'quantity', maxLength: 80 }),
      price: readString(input, 'priceField', { fallback: 'price', maxLength: 80 }),
    },
    syncMarketplaces: readBool(input, 'syncMarketplaces', true),
    write,
  };
  if (!options.datasetId && options.rows.length === 0) {
    throw new FatalRunError('Nothing to sync: pick a "Source dataset" or paste "Rows".');
  }
  return options;
}

export async function run(io) {
  const options = readOptions(io.input);
  let client = null;
  if (options.token) {
    client = clientFor(io, options.token);
    // A dry run only reads. A live run needs the write scope of whatever the rows change; a missing one is
    // reported by Crossly on the first write (403 insufficient_scope) and stops the run.
    await checkToken(client, { anyOf: ['inventory:read', 'listings:read'] });
  } else {
    io.log.warning('No Crossly token: an offline dry run. The rows are checked, your current stock and prices are not read.');
  }

  async function* source() {
    if (options.datasetId) yield* io.readDataset(options.datasetId);
    yield* options.rows;
  }

  const { counts, fatal } = await applyChanges({
    changes: plan(source(), client, options),
    options: options.write,
    push: io.push,
    scope: io.runScope,
    onProgress: async (c) => io.status(`Processed ${c.read} changes...`),
  });
  await io.setValue('SUMMARY', {
    dryRun: !options.write.live,
    syncMarketplaces: options.syncMarketplaces,
    ...counts,
    stoppedEarly: fatal ?? null,
  });
  return { message: summarizeChanges(counts, { live: options.write.live, fatal }), failed: Boolean(fatal) };
}
