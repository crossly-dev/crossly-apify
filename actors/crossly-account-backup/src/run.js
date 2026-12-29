// Crossly Account Backup: a snapshot of inventory, listings and orders for the seller's own records.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET /v1/me         getMe          token and scope check
//   GET /v1/inventory  listInventory  every inventory item, any status (scope inventory:read)
//   GET /v1/listings   listListings   every listing, any status (scope listings:read)
//   GET /v1/orders     listOrders     every order, optionally only those changed since a date (scope orders:read)
//
// Rows go to the default dataset as { recordType, id, updatedAt, record }; the key-value store gets a MANIFEST
// (counts, options, what was left out) and a SUMMARY. Buyer email, phone and address never leave the API
// response: ORDER_OMIT drops the known fields and scrub() drops anything else that looks like contact data.
import { FatalRunError, checkToken, readBool, readDate, readInt, readToken } from './shared/input.js';
import { clientFor, runDemo } from './shared/runtime.js';

export const TYPES = [
  { key: 'inventory', flag: 'includeInventory', path: '/v1/inventory', scope: 'inventory:read' },
  { key: 'listings', flag: 'includeListings', path: '/v1/listings', scope: 'listings:read' },
  { key: 'orders', flag: 'includeOrders', path: '/v1/orders', scope: 'orders:read' },
];

/** Order fields that identify or locate the buyer, or point at documents that do. Never exported. */
export const ORDER_OMIT = [
  'buyerEmail', 'buyerAddress', 'buyerUsername', 'buyerCompany', 'buyerCompanyId', 'pickupPoint', 'deliveryLocation',
  'deliverySignature', 'notes', 'shippingLabelUrl', 'deliveryPhotoUrl', 'arrivalConditionPhotos', 'trackingHistory',
];
const COMMON_OMIT = ['userId'];
// Anything else whose name looks like contact data is removed at any depth.
const CONTACT_KEY = /e-?mail|phone|address|street|line[12]$|^zip$|postal|^city$/i;

export const OMITTED = {
  inventory: COMMON_OMIT,
  listings: COMMON_OMIT,
  orders: [...COMMON_OMIT, ...ORDER_OMIT, '(any field named like an email, phone or address)'],
};

export function scrub(value, omit) {
  if (Array.isArray(value)) return value.map((v) => scrub(v, omit));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (omit.includes(k) || CONTACT_KEY.test(k)) continue;
      out[k] = scrub(v, omit);
    }
    return out;
  }
  return value;
}

export const toBackupRow = (type, item) => ({
  recordType: type,
  id: item.id ?? null,
  updatedAt: item.updatedAt ?? item.createdAt ?? null,
  record: scrub(item, type === 'orders' ? [...COMMON_OMIT, ...ORDER_OMIT] : COMMON_OMIT),
});

export const DEMO_ROWS = [
  { recordType: 'inventory', id: '3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d', updatedAt: '2026-12-28T10:00:00.000Z', record: { id: '3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d', defaultTitle: 'Levi\'s 501 Original Fit Jeans 32x32', sku: 'LV-501-3232', quantity: 1, brand: 'Levi\'s', status: 'active', demo: true } },
  { recordType: 'listings', id: '8a1d2e3f-4a5b-6c7d-8e9f-0a1b2c3d4e5f', updatedAt: '2026-12-28T10:05:00.000Z', record: { id: '8a1d2e3f-4a5b-6c7d-8e9f-0a1b2c3d4e5f', title: 'Levi\'s 501 Original Fit Jeans 32x32', price: '45.00', currency: 'USD', status: 'active', sku: 'LV-501-3232', demo: true } },
  { recordType: 'orders', id: '5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e', updatedAt: '2026-12-28T12:30:00.000Z', record: { id: '5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e', platform: 'ebay', status: 'shipped', salePrice: 45, platformFee: 5.9, trackingNumber: '9400100000000000000000', demo: true } },
];

export function readOptions(input) {
  return {
    token: readToken(input),
    includeInventory: readBool(input, 'includeInventory', true),
    includeListings: readBool(input, 'includeListings', true),
    includeOrders: readBool(input, 'includeOrders', true),
    ordersSince: readDate(input, 'ordersSince'),
    maxItemsPerType: readInt(input, 'maxItemsPerType', { fallback: 0, min: 0 }),
  };
}

export async function run(io) {
  const options = readOptions(io.input);
  const generatedAt = new Date(io.now()).toISOString();
  const types = TYPES.filter((t) => options[t.flag]);
  const baseManifest = {
    generatedAt,
    datasetId: process.env.APIFY_DEFAULT_DATASET_ID ?? null,
    includes: types.map((t) => t.key),
    ordersSince: options.ordersSince ?? null,
    maxItemsPerType: options.maxItemsPerType,
    leftOut: OMITTED,
  };
  if (!options.token) {
    const result = await runDemo(io, DEMO_ROWS, 'records');
    await io.setValue('MANIFEST', { ...baseManifest, demo: true, counts: { inventory: 1, listings: 1, orders: 1 } });
    return result;
  }
  if (types.length === 0) throw new FatalRunError('Nothing to back up: tick at least one of inventory, listings or orders.');

  const client = clientFor(io, options.token);
  const me = await checkToken(client, { allOf: types.map((t) => t.scope) });
  const counts = {};
  for (const type of types) {
    let n = 0;
    const query = type.key === 'orders' && options.ordersSince ? { updatedSince: options.ordersSince } : {};
    io.status(`Backing up ${type.key}...`);
    for await (const item of client.paginate(type.path, { query, maxItems: options.maxItemsPerType })) {
      await io.push(toBackupRow(type.key, item));
      n += 1;
      if (n % 200 === 0) io.status(`Backing up ${type.key}: ${n} so far...`);
    }
    counts[type.key] = n;
  }
  const truncated = options.maxItemsPerType > 0 && Object.values(counts).some((n) => n >= options.maxItemsPerType);
  await io.setValue('MANIFEST', { ...baseManifest, accountId: me.userId ?? null, plan: me.subscriptionTier ?? null, counts, mayBeIncomplete: truncated });
  await io.setValue('SUMMARY', { ...counts, total: Object.values(counts).reduce((a, b) => a + b, 0), mayBeIncomplete: truncated });
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return { message: `Backed up ${total} record(s): ${types.map((t) => `${counts[t.key]} ${t.key}`).join(', ')}${truncated ? ' (a limit was reached: the backup may be incomplete)' : ''}.` };
}
