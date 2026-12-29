// Crossly Inventory Archiver: archives inventory items that match a filter. Dry run first.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET    /v1/me              getMe            token and scope check
//   GET    /v1/inventory       listInventory    page / limit list (filters: sku; status, quantityAvailable,
//                                               updatedAt and labels are read from each item)
//   DELETE /v1/inventory/{id}  deleteInventory  "Soft-archive an inventory item" (returns { ok })
// Checked against Crossly's route (api-v1 routes/v1/write/inventory.ts): the DELETE only sets the item's status to
// archived. It deletes nothing, it does not touch the item's listings (a live listing stays live), it honours the
// Idempotency-Key, and POST /v1/inventory/bulk-restore undoes it.
// This Actor never calls the bulk delete operation: it only archives.
//
// Every write goes through applyChanges (src/shared/writes.js): dry run by default, confirmChanges to apply,
// an Idempotency-Key per write, one result row per change, a cap per run. Archiving is marked destructive, so it
// also needs allowDelete.
import { FatalRunError, checkToken, readBool, readInt, readString, readStringList, readToken } from './shared/input.js';
import { clientFor } from './shared/runtime.js';
import { applyChanges, readWriteOptions, summarizeChanges } from './shared/writes.js';

const DAY = 86_400_000;

export function readOptions(input) {
  const write = readWriteOptions(input, { defaultMaxChanges: 25 });
  const token = readToken(input, { required: write.live });
  const skus = readStringList(input, 'skus');
  const label = readString(input, 'label', { maxLength: 100 });
  const soldOutDays = readInt(input, 'soldOutDays', { fallback: undefined, min: 0, max: 5000 });
  const onlyOutOfStock = readBool(input, 'onlyOutOfStock', true);
  if (skus.length === 0 && !label && soldOutDays === undefined) {
    throw new FatalRunError('Nothing to do: set at least one filter ("skus", "label" or "soldOutDays").');
  }
  if (skus.length > 500) throw new FatalRunError('"skus" holds more than 500 values: split it over several runs.');
  if (!token && (label || soldOutDays !== undefined)) {
    throw new FatalRunError('"label" and "soldOutDays" need a Crossly token to find the items. Without a token only a "skus" list is checked offline.');
  }
  return { token, skus, label, soldOutDays, onlyOutOfStock, write };
}

/** Why an item does not match, or '' when it does. */
export function mismatch(item, o, now) {
  if (item.status && item.status !== 'active') return `Status is ${item.status}, not active`;
  if (o.label && !(item.labels ?? []).includes(o.label)) return `No label "${o.label}"`;
  const available = Number(item.quantityAvailable ?? item.quantity ?? 0);
  if ((o.onlyOutOfStock || o.soldOutDays !== undefined) && available > 0) return `${available} unit(s) still available`;
  if (Number(item.quantityReserved ?? 0) > 0) return 'Units are reserved';
  if (o.soldOutDays !== undefined) {
    const t = Date.parse(item.updatedAt ?? '');
    if (!Number.isFinite(t) || now - t < o.soldOutDays * DAY) return `Changed less than ${o.soldOutDays} day(s) ago`;
  }
  return '';
}

const snapshot = (item) => ({ status: item.status ?? 'active', quantityAvailable: item.quantityAvailable ?? null });

async function* candidates(options, client) {
  if (options.skus.length > 0) {
    for (const sku of options.skus) yield* client.paginate('/v1/inventory', { query: { sku } });
  } else {
    yield* client.paginate('/v1/inventory', {});
  }
}

/** Planned changes. With no client (a dry run without a token) only the SKU list is echoed, nothing is looked up. */
export async function* planChanges(options, client, now) {
  if (!client) {
    for (const sku of options.skus) {
      yield { action: 'archive_item', targetType: 'inventory_item', label: sku, after: { status: 'archived' }, destructive: options.write.live, note: 'Offline dry run: the SKU was not looked up in your account' };
    }
    return;
  }
  const seen = new Set();
  for await (const item of candidates(options, client)) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    if (options.skus.length > 0 && !options.skus.includes(item.sku)) continue; // sku filter is an exact match
    if (mismatch(item, options, now)) continue;
    yield {
      action: 'archive_item',
      targetType: 'inventory_item',
      targetId: item.id,
      label: item.sku ?? item.defaultTitle ?? item.id,
      before: snapshot(item),
      after: { status: 'archived' },
      destructive: options.write.live,
      apply: async (key) => void (await client.write('DELETE', `/v1/inventory/${encodeURIComponent(item.id)}`, undefined, key)),
    };
  }
}

export async function run(io) {
  const options = readOptions(io.input);
  let client = null;
  if (options.token) {
    client = clientFor(io, options.token);
    // Crossly compares scopes exactly: inventory:write does not include inventory:read, and the run reads the items.
    await checkToken(client, { allOf: options.write.live ? ['inventory:read', 'inventory:write'] : ['inventory:read'] });
  } else {
    io.log.warning('No Crossly token: an offline dry run. The SKUs are listed, nothing is looked up.');
  }
  const { counts, fatal } = await applyChanges({
    changes: planChanges(options, client, io.now()),
    options: options.write,
    push: io.push,
    scope: io.runScope,
    onProgress: async (c) => io.status(`Read ${c.read} matching item(s)...`),
  });
  await io.setValue('SUMMARY', { dryRun: !options.write.live, ...counts, stoppedEarly: fatal ?? null });
  return { message: summarizeChanges(counts, { live: options.write.live, fatal }), failed: Boolean(fatal) };
}
