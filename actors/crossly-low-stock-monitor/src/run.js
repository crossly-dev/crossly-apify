// Crossly Low Stock Monitor: reads inventory and reports items at or below a quantity threshold.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET /v1/me          getMe          token and scope check
//   GET /v1/inventory   listInventory  page / limit list of inventory items (quantityAvailable, reorderPoint, ...)
// Read only. An optional https notification URL gets one short message when something is low.
import { sendNotification } from './shared/notify.js';
import { checkToken, readBool, readEnum, readInt, readNotifyUrl, readString, readToken } from './shared/input.js';
import { clientFor, runDemo } from './shared/runtime.js';

export const DEMO_ROWS = [
  {
    id: 'demo-0001', sku: 'TEE-BLK-M', title: 'Black cotton tee, size M (sample data)', status: 'active',
    quantityAvailable: 0, quantity: 0, quantityReserved: 0, reorderPoint: 2, parLevel: 10, threshold: 2,
    reason: 'both', labels: ['basics'], preferredSupplier: 'Sample Wholesale', warehouseLocation: 'Shelf A2', updatedAt: '2026-12-20T10:00:00.000Z',
  },
  {
    id: 'demo-0002', sku: 'MUG-WHT-01', title: 'White ceramic mug (sample data)', status: 'active',
    quantityAvailable: 2, quantity: 3, quantityReserved: 1, reorderPoint: null, parLevel: null, threshold: 2,
    reason: 'threshold', labels: [], preferredSupplier: null, warehouseLocation: null, updatedAt: '2026-12-22T09:30:00.000Z',
  },
];

export function readOptions(input) {
  return {
    token: readToken(input),
    threshold: readInt(input, 'threshold', { fallback: 2, min: 0, max: 1_000_000 }),
    useReorderPoint: readBool(input, 'useReorderPoint', true),
    status: readEnum(input, 'status', ['active', 'any'], 'active'),
    label: readString(input, 'label', { maxLength: 100 }),
    maxItems: readInt(input, 'maxItems', { fallback: 0, min: 0 }),
    notifyUrl: readNotifyUrl(input),
  };
}

/** Why an item is low, or null when it is not. */
export function lowReason(item, options) {
  const available = Number(item.quantityAvailable ?? item.quantity ?? 0);
  const byThreshold = available <= options.threshold;
  const rp = item.reorderPoint;
  const byReorder = options.useReorderPoint && typeof rp === 'number' && available <= rp;
  if (byThreshold && byReorder) return 'both';
  if (byThreshold) return 'threshold';
  if (byReorder) return 'reorder_point';
  return null;
}

export const toRow = (item, reason, threshold) => ({
  id: item.id,
  sku: item.sku ?? null,
  title: item.defaultTitle ?? null,
  status: item.status ?? null,
  quantityAvailable: item.quantityAvailable ?? null,
  quantity: item.quantity ?? null,
  quantityReserved: item.quantityReserved ?? null,
  reorderPoint: item.reorderPoint ?? null,
  parLevel: item.parLevel ?? null,
  threshold,
  reason,
  labels: Array.isArray(item.labels) ? item.labels : [],
  preferredSupplier: item.preferredSupplier ?? null,
  warehouseLocation: item.warehouseLocation ?? null,
  updatedAt: item.updatedAt ?? null,
});

export async function run(io) {
  const options = readOptions(io.input);
  if (!options.token) return runDemo(io, DEMO_ROWS, 'low-stock rows');

  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: ['inventory:read'] });

  const query = options.status === 'active' ? { status: 'active' } : {};
  const low = [];
  let checked = 0;
  for await (const item of client.paginate('/v1/inventory', { query, maxItems: options.maxItems })) {
    checked += 1;
    if (options.status === 'active' && item.status && item.status !== 'active') continue;
    if (item.isKit) continue;
    if (options.label && !(item.labels ?? []).includes(options.label)) continue;
    const reason = lowReason(item, options);
    if (reason) low.push(toRow(item, reason, options.threshold));
    if (checked % 500 === 0) io.status(`Checked ${checked} items, ${low.length} low...`);
  }
  low.sort((a, b) => (a.quantityAvailable ?? 0) - (b.quantityAvailable ?? 0));
  for (const row of low) await io.push(row);

  const outOfStock = low.filter((r) => (r.quantityAvailable ?? 0) <= 0).length;
  let notified = false;
  if (options.notifyUrl && low.length > 0) {
    const lines = low.slice(0, 15).map((r) => `${r.sku ?? r.id}: ${r.quantityAvailable} left - ${r.title ?? ''}`);
    const text = `Crossly low stock: ${low.length} item(s) at or below ${options.threshold} (${outOfStock} out of stock)\n${lines.join('\n')}`;
    notified = (await sendNotification({ url: options.notifyUrl, text, data: { count: low.length }, fetchImpl: io.fetchImpl })).sent;
    if (!notified) io.log.warning('The notification could not be delivered; the rows are still in the dataset.');
  }
  await io.setValue('SUMMARY', { checked, lowStock: low.length, outOfStock, threshold: options.threshold, notified });
  return { message: `Checked ${checked} item(s): ${low.length} low (${outOfStock} out of stock).` };
}
