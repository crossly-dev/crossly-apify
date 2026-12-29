// Crossly Profit By Item Report: one row per sold item with sale price, fees, shipping, cost, net profit,
// margin and days to sell. Read only.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET /v1/me                 getMe              token and scope check
//   GET /v1/analytics/items    getAnalyticItem    per-item P&L of sold inventory (page/limit, newest sale first)
// Money fields of that endpoint are already in the main currency unit (dollars), not cents.
import { checkToken, readBool, readEnum, readInt, readSince, readStringList, readToken } from './shared/input.js';
import { round2, toNumber, orNull } from './shared/format.js';
import { clientFor, runDemo } from './shared/runtime.js';

export const SORTS = ['soldAt', 'netProfit', 'marginPct', 'daysToSell', 'salePrice'];

export const DEMO_ROWS = [
  { saleId: 'demo-sale-1', soldAt: '2026-12-20T15:04:00.000Z', platform: 'ebay', orderId: 'demo-order-1', title: 'Levi\'s 501 Original Fit Jeans 32x32 (sample)', brand: 'Levi\'s', sku: 'demo-lv-501', inventoryItemId: null, salePrice: 54, platformFee: 7.02, shippingCost: 7.5, costOfGoods: 12, netProfit: 27.48, marginPct: 50.9, daysToSell: 9, costKnown: true, detailsPending: false },
  { saleId: 'demo-sale-2', soldAt: '2026-12-18T09:30:00.000Z', platform: 'poshmark', orderId: 'demo-order-2', title: 'Nike Windrunner Jacket M (sample)', brand: 'Nike', sku: 'demo-nk-wr', inventoryItemId: null, salePrice: 38, platformFee: 7.6, shippingCost: 7.97, costOfGoods: 8, netProfit: 14.43, marginPct: 38, daysToSell: 21, costKnown: true, detailsPending: false },
  { saleId: 'demo-sale-3', soldAt: '2026-12-11T18:12:00.000Z', platform: 'mercari', orderId: 'demo-order-3', title: 'Pyrex 3-piece mixing bowl set (sample)', brand: 'Pyrex', sku: 'demo-px-3', inventoryItemId: null, salePrice: 29, platformFee: 3.19, shippingCost: 10.4, costOfGoods: null, netProfit: 15.41, marginPct: 53.1, daysToSell: 4, costKnown: false, detailsPending: false },
];

export function readOptions(input, now = Date.now()) {
  return {
    token: readToken(input),
    since: readSince(input, { now }),
    platforms: readStringList(input, 'platforms').map((p) => p.toLowerCase()),
    sortBy: readEnum(input, 'sortBy', SORTS, 'soldAt'),
    includePending: readBool(input, 'includePending', false),
    maxItems: readInt(input, 'maxItems', { fallback: 1000, min: 0 }),
  };
}

/** One analytics item -> one dataset row. Every row has the same columns. */
export const toRow = (item) => ({
  saleId: item.saleId,
  soldAt: orNull(item.detectedAt),
  platform: orNull(item.platform),
  orderId: orNull(item.platformOrderId),
  title: orNull(item.itemTitle),
  brand: orNull(item.itemBrand),
  sku: orNull(item.itemSku),
  inventoryItemId: orNull(item.inventoryItemId),
  salePrice: toNumber(item.salePrice),
  platformFee: toNumber(item.platformFee),
  shippingCost: toNumber(item.shippingCost),
  costOfGoods: toNumber(item.costOfGoods),
  netProfit: toNumber(item.netProfit),
  marginPct: toNumber(item.marginPct),
  daysToSell: toNumber(item.daysToSell),
  costKnown: toNumber(item.costOfGoods) !== null,
  detailsPending: item.detailsPending === true,
});

const sortKey = (row, key) => (key === 'soldAt' ? Date.parse(row.soldAt) || 0 : row[key] ?? -Infinity);

export const summarise = (rows, extra = {}) => {
  const sum = (k) => round2(rows.reduce((acc, r) => acc + (r[k] ?? 0), 0));
  const revenue = sum('salePrice');
  const netProfit = sum('netProfit');
  return {
    rows: rows.length,
    revenue,
    platformFees: sum('platformFee'),
    shippingCosts: sum('shippingCost'),
    costOfGoods: sum('costOfGoods'),
    netProfit,
    marginPct: revenue > 0 ? round2((netProfit / revenue) * 100) : null,
    itemsWithoutCost: rows.filter((r) => !r.costKnown).length,
    ...extra,
  };
};

export async function run(io) {
  const options = readOptions(io.input, io.now());
  if (!options.token) return runDemo(io, DEMO_ROWS, 'sold items');

  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: ['analytics:read'] });

  const sinceMs = options.since ? Date.parse(options.since) : null;
  const rows = [];
  let skippedPending = 0;
  let scanned = 0;
  // Newest sale first: the walk stops at the first sale older than the window.
  const query = { sortBy: 'detectedAt', sortOrder: 'desc' };
  for await (const item of client.paginate('/v1/analytics/items', { query, dataKey: 'items' })) {
    scanned += 1;
    if (sinceMs !== null && Date.parse(item.detectedAt) < sinceMs) break;
    if (options.platforms.length && !options.platforms.includes(String(item.platform).toLowerCase())) continue;
    if (item.detailsPending === true && !options.includePending) {
      skippedPending += 1;
      continue;
    }
    rows.push(toRow(item));
    if (options.maxItems > 0 && rows.length >= options.maxItems) break;
    if (scanned % 500 === 0) io.status(`Read ${scanned} sales...`);
  }

  if (options.sortBy !== 'soldAt') {
    rows.sort((a, b) => sortKey(b, options.sortBy) - sortKey(a, options.sortBy) || a.saleId.localeCompare(b.saleId));
  }
  for (const row of rows) await io.push(row);
  const summary = summarise(rows, { skippedPendingDetails: skippedPending, since: options.since ?? null });
  await io.setValue('SUMMARY', summary);
  return { message: `Reported ${rows.length} sold item(s), net profit ${summary.netProfit}.` };
}
