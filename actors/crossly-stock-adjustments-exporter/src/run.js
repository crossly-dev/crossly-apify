// Crossly Stock Adjustments Exporter: the stock adjustments ledger for a date range, one dataset row per move.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET /v1/me                    getMe                    token and scope check
//   GET /v1/inventory/adjustments listInventoryAdjustments newest first; filters reason, from, to (UTC days),
//                                                          itemId; keyset pages: meta.nextBefore -> `before`
// Read only.
import { centsToAmount, orNull } from './shared/format.js';
import { FatalRunError, checkToken, readDate, readEnum, readInt, readString, readToken } from './shared/input.js';
import { clientFor, runDemo } from './shared/runtime.js';

export const REASONS = ['sold', 'lost', 'received', 'released', 'found', 'reserved', 'returned', 'recount', 'damaged', 'written_off', 'transfer', 'correction'];

export const DEMO_ROWS = [
  {
    id: 'demo-adj-1', createdAt: '2026-12-27T15:04:00.000Z', inventoryItemId: 'demo-0001', sku: 'TEE-BLK-M', itemTitle: 'Black cotton tee, size M (sample data)',
    type: 'quantity_adjusted', reason: 'received', delta: 12, quantityBefore: 0, quantityAfter: 12, platform: null, note: 'Supplier delivery', writeOff: null, actorUserId: null,
  },
  {
    id: 'demo-adj-2', createdAt: '2026-12-26T09:12:00.000Z', inventoryItemId: 'demo-0002', sku: 'MUG-WHT-01', itemTitle: 'White ceramic mug (sample data)',
    type: 'quantity_adjusted', reason: 'damaged', delta: -1, quantityBefore: 4, quantityAfter: 3, platform: null, note: 'Chipped in storage', writeOff: 4.5, actorUserId: null,
  },
];

export function readOptions(input, now = Date.now()) {
  let from = readDate(input, 'from');
  let to = readDate(input, 'to');
  if (from && to && from > to) throw new FatalRunError('"from" is after "to": the date range is empty.');
  const daysBack = readInt(input, 'daysBack', { fallback: 30, min: 1, max: 3650 });
  if (!from && !to) from = new Date(now - daysBack * 86_400_000).toISOString();
  return {
    token: readToken(input),
    from: from ? from.slice(0, 10) : undefined,
    to: to ? to.slice(0, 10) : undefined,
    reason: readEnum(input, 'reason', REASONS, ''),
    itemId: readString(input, 'itemId', { maxLength: 100 }),
    maxItems: readInt(input, 'maxItems', { fallback: 10000, min: 0 }),
  };
}

export const toRow = (a) => ({
  id: a.id,
  createdAt: a.createdAt ?? null,
  inventoryItemId: orNull(a.inventoryItemId),
  sku: orNull(a.sku),
  itemTitle: orNull(a.itemTitle),
  type: a.type ?? null,
  reason: orNull(a.reason),
  delta: orNull(a.delta),
  quantityBefore: orNull(a.quantityBefore),
  quantityAfter: orNull(a.quantityAfter),
  platform: orNull(a.platform),
  note: orNull(a.note),
  writeOff: centsToAmount(a.writeOffCents),
  actorUserId: orNull(a.actorUserId),
});

export async function run(io) {
  const options = readOptions(io.input, io.now());
  if (!options.token) return runDemo(io, DEMO_ROWS, 'adjustments');

  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: ['inventory:read'] });

  const summary = { rows: 0, netDelta: 0, writeOffTotal: 0, byReason: {}, from: options.from ?? null, to: options.to ?? null };
  let before;
  for (;;) {
    const limit = options.maxItems > 0 ? Math.min(100, options.maxItems - summary.rows) : 100;
    const page = await client.get('/v1/inventory/adjustments', {
      from: options.from, to: options.to, reason: options.reason, itemId: options.itemId, limit, before,
    });
    const data = Array.isArray(page?.data) ? page.data : [];
    for (const a of data) {
      const row = toRow(a);
      await io.push(row);
      summary.rows += 1;
      summary.netDelta += row.delta ?? 0;
      summary.writeOffTotal += row.writeOff ?? 0;
      const key = row.reason ?? 'unknown';
      summary.byReason[key] = (summary.byReason[key] ?? 0) + 1;
      if (options.maxItems > 0 && summary.rows >= options.maxItems) break;
    }
    if (summary.rows % 500 < data.length) io.status(`Read ${summary.rows} adjustments...`);
    const next = page?.meta?.nextBefore;
    if (!next || next === before || data.length === 0 || (options.maxItems > 0 && summary.rows >= options.maxItems)) break;
    before = next;
  }
  summary.writeOffTotal = Math.round(summary.writeOffTotal * 100) / 100;
  await io.setValue('SUMMARY', summary);
  return { message: `Exported ${summary.rows} stock adjustment(s), net change ${summary.netDelta}.` };
}
