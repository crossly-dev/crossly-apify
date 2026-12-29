// Crossly Orders & Sales Exporter: sales and/or orders of a date range, with fees and net profit -> dataset.
// Read only. Crossly operations used (https://crossly.net/openapi/seller.json):
//   GET /v1/me       getMe       token and scope check
//   GET /v1/sales    listSales   page, limit, since (detectedAt), platform      newest first
//   GET /v1/orders   listOrders  page, limit, updatedSince, platform, status   newest first
import { round2, toNumber } from './shared/format.js';
import { FatalRunError, checkToken, readBool, readDate, readEnum, readInt, readString, readToken } from './shared/input.js';
import { clientFor, runDemo } from './shared/runtime.js';

export function readOptions(input, now = Date.now()) {
  const daysBack = readInt(input, 'daysBack', { fallback: 30, min: 1, max: 3650 });
  const from = readDate(input, 'from') ?? new Date(now - daysBack * 86_400_000).toISOString();
  let to = readDate(input, 'to');
  // A bare date means the whole day.
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(String(input.to).trim())) to = new Date(Date.parse(to) + 86_400_000 - 1).toISOString();
  if (to && to < from) throw new FatalRunError('"to" is earlier than "from".');
  return {
    token: readToken(input),
    records: readEnum(input, 'records', ['sales', 'orders', 'both'], 'sales'),
    from,
    to,
    platform: readString(input, 'platform', { maxLength: 40 }),
    orderStatus: readString(input, 'orderStatus', { maxLength: 40 }),
    includeBuyer: readBool(input, 'includeBuyer', false),
    maxItems: readInt(input, 'maxItems', { fallback: 0, min: 0 }),
  };
}

const COLUMNS = {
  recordType: null, id: null, date: null, platform: null, orderId: null, orderNumber: null, platformOrderId: null, status: null,
  channel: null, sku: null, itemTitle: null, quantity: null, currency: null, salePrice: null, platformFee: null, feeSource: null,
  shippingCharged: null, shippingCost: null, taxCollected: null, costOfGoods: null, refunded: null, netProfit: null,
  detailsPending: null, cancelledAt: null, shippedAt: null, deliveredAt: null, carrier: null, trackingNumber: null,
  buyerUsername: null, listingId: null, inventoryItemId: null,
};

/** A sale (the accounting record of something that sold). Money arrives as decimal strings. */
export const saleRow = (s) => ({
  ...COLUMNS,
  recordType: 'sale',
  id: s.id,
  date: s.detectedAt ?? null,
  platform: s.platform ?? null,
  orderId: s.orderId ?? null,
  platformOrderId: s.platformOrderId ?? null,
  status: s.cancelledAt ? 'cancelled' : s.saleKind ?? null,
  sku: s.variantSku ?? null,
  itemTitle: s.itemTitle ?? null,
  currency: s.currency ?? null,
  salePrice: toNumber(s.salePrice),
  platformFee: toNumber(s.platformFee),
  feeSource: s.feeSource ?? null,
  shippingCharged: toNumber(s.shippingCharged),
  shippingCost: toNumber(s.shippingCost),
  taxCollected: toNumber(s.taxCollected),
  costOfGoods: toNumber(s.costOfGoods),
  refunded: toNumber(s.refundedAmount),
  netProfit: toNumber(s.netProfit),
  detailsPending: s.detailsPending ?? null,
  cancelledAt: s.cancelledAt ?? null,
  listingId: s.listingId ?? null,
  inventoryItemId: s.inventoryItemId ?? null,
});

/** An order (the thing you ship). Sale money arrives as numbers, label cost and cost of goods as strings. */
export const orderRow = (o, { includeBuyer = false } = {}) => ({
  ...COLUMNS,
  recordType: 'order',
  id: o.id,
  date: o.createdAt ?? null,
  platform: o.platform ?? null,
  orderId: o.id,
  orderNumber: o.orderNumber ?? null,
  platformOrderId: o.platformOrderId ?? null,
  status: o.status ?? null,
  channel: o.channel ?? null,
  sku: o.sku ?? null,
  itemTitle: o.itemTitle ?? null,
  quantity: toNumber(o.quantity),
  salePrice: toNumber(o.salePrice),
  platformFee: toNumber(o.platformFee),
  feeSource: o.feeSource ?? null,
  shippingCharged: toNumber(o.shippingCharged),
  shippingCost: toNumber(o.labelCost),
  taxCollected: toNumber(o.taxCollected),
  costOfGoods: toNumber(o.costOfGoods),
  refunded: toNumber(o.refundAmount),
  detailsPending: o.detailsPending ?? null,
  cancelledAt: o.cancelledAt ?? null,
  shippedAt: o.shippedAt ?? null,
  deliveredAt: o.deliveredAt ?? null,
  carrier: o.carrier ?? null,
  trackingNumber: o.trackingNumber ?? null,
  buyerUsername: includeBuyer ? o.buyerUsername ?? null : null,
  listingId: o.listingId ?? null,
  inventoryItemId: o.inventoryItemId ?? null,
});

export const DEMO_ROWS = [
  saleRow({
    id: 'demo-sale-0001', detectedAt: '2026-12-18T16:42:10.000Z', platform: 'ebay', orderId: 'demo-order-0001', platformOrderId: '12-34567-89012',
    saleKind: 'sale', variantSku: 'DEMO-LV-501-3232', itemTitle: "Levi's 501 Original Fit Jeans 32x32 (sample data)", currency: 'USD',
    salePrice: '45.00', platformFee: '5.96', feeSource: 'exact', shippingCharged: '6.50', shippingCost: '5.20', taxCollected: '3.71',
    costOfGoods: '12.00', netProfit: '28.34', detailsPending: false, listingId: 'demo-listing-0001', inventoryItemId: 'demo-0001',
  }),
  orderRow({
    id: 'demo-order-0001', createdAt: '2026-12-18T16:42:10.000Z', platform: 'ebay', platformOrderId: '12-34567-89012', status: 'shipped',
    channel: 'retail', sku: 'DEMO-LV-501-3232', itemTitle: "Levi's 501 Original Fit Jeans 32x32 (sample data)", quantity: 1, salePrice: 45,
    platformFee: 5.96, feeSource: 'exact', shippingCharged: 6.5, taxCollected: 3.71, labelCost: '5.20', costOfGoods: '12.00',
    detailsPending: false, shippedAt: '2026-12-19T14:00:00.000Z', carrier: 'USPS', trackingNumber: '9400100000000000000000',
    listingId: 'demo-listing-0001', inventoryItemId: 'demo-0001',
  }),
];

const emptyTotals = () => ({ count: 0, cancelled: 0, salePrice: 0, platformFee: 0, shippingCharged: 0, shippingCost: 0, costOfGoods: 0, refunded: 0, netProfit: 0 });

/** Adds a row to the totals of its record type. A cancelled row is counted but its money is left out. */
export function addToTotals(totals, row) {
  const t = (totals[row.recordType] ??= emptyTotals());
  t.count += 1;
  if (row.cancelledAt) {
    t.cancelled += 1;
    return;
  }
  for (const key of ['salePrice', 'platformFee', 'shippingCharged', 'shippingCost', 'costOfGoods', 'refunded', 'netProfit']) {
    t[key] = round2(t[key] + (row[key] ?? 0));
  }
}

export async function run(io) {
  const options = readOptions(io.input, io.now());
  if (!options.token) return runDemo(io, DEMO_ROWS, 'sale and order rows');

  const wantSales = options.records !== 'orders';
  const wantOrders = options.records !== 'sales';
  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: [...(wantSales ? ['sales:read'] : []), ...(wantOrders ? ['orders:read'] : [])] });

  const totals = {};
  let exported = 0;
  const room = () => (options.maxItems > 0 ? options.maxItems - exported : Infinity);
  const inRange = (date) => date && date >= options.from && (!options.to || date <= options.to);
  const emit = async (row) => {
    await io.push(row);
    addToTotals(totals, row);
    exported += 1;
    if (exported % 500 === 0) io.status(`Exported ${exported} rows...`);
  };

  if (wantSales) {
    // Sales come newest first and `since` is the lower bound: rows after `to` are skipped, not a reason to stop.
    for await (const sale of client.paginate('/v1/sales', { query: { since: options.from, platform: options.platform } })) {
      if (room() <= 0) break;
      const row = saleRow(sale);
      if (inRange(row.date)) await emit(row);
    }
  }
  if (wantOrders) {
    // updatedSince returns every order created or changed since `from`; the range is then applied to createdAt.
    const query = { updatedSince: options.from, platform: options.platform, status: options.orderStatus };
    for await (const order of client.paginate('/v1/orders', { query })) {
      if (room() <= 0) break;
      const row = orderRow(order, options);
      if (inRange(row.date)) await emit(row);
    }
  }

  await io.setValue('SUMMARY', { from: options.from, to: options.to ?? null, records: options.records, exported, totals });
  const parts = Object.entries(totals).map(([type, t]) => `${t.count} ${type}${t.count === 1 ? '' : 's'}`);
  return { message: `Exported ${parts.join(' and ') || '0 rows'} from ${options.from.slice(0, 10)}${options.to ? ` to ${options.to.slice(0, 10)}` : ''}.` };
}
