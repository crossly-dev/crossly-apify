// Crossly Top Items Report: your best and worst performing items by revenue, margin and speed of sale. Read only.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET /v1/me                 getMe              token and scope check
//   GET /v1/analytics/items    getAnalyticItem    per-sale P&L, newest first (page/limit, { items, total }), in dollars.
// Sales of the same inventory item are added up here, then ranked three ways.
import { checkToken, readEnum, readInt, readSince, readToken } from './shared/input.js';
import { round2, toNumber } from './shared/format.js';
import { clientFor, runDemo } from './shared/runtime.js';

export const LENSES = ['revenue', 'margin', 'speed'];
export const SIDES = ['both', 'best', 'worst'];

export const DEMO_ROWS = [
  { lens: 'revenue', side: 'best', rank: 1, value: 212, itemKey: 'demo-item-1', title: 'Patagonia Better Sweater M (sample)', brand: 'Patagonia', sku: 'demo-pg-1', platforms: ['ebay'], unitsSold: 4, revenue: 212, netProfit: 121.4, marginPct: 57.3, avgDaysToSell: 6, costKnown: true, lastSoldAt: '2026-12-22T10:00:00.000Z' },
  { lens: 'margin', side: 'best', rank: 1, value: 71.2, itemKey: 'demo-item-2', title: 'Vintage Pyrex Bowl Set (sample)', brand: 'Pyrex', sku: 'demo-px-2', platforms: ['mercari'], unitsSold: 1, revenue: 48, netProfit: 34.2, marginPct: 71.2, avgDaysToSell: 12, costKnown: true, lastSoldAt: '2026-12-19T10:00:00.000Z' },
  { lens: 'speed', side: 'best', rank: 1, value: 1, itemKey: 'demo-item-3', title: 'Nike Dunk Low 10 (sample)', brand: 'Nike', sku: 'demo-nk-3', platforms: ['ebay'], unitsSold: 1, revenue: 96, netProfit: 40.5, marginPct: 42.2, avgDaysToSell: 1, costKnown: true, lastSoldAt: '2026-12-15T10:00:00.000Z' },
  { lens: 'speed', side: 'worst', rank: 1, value: 143, itemKey: 'demo-item-4', title: 'Wool Peacoat L (sample)', brand: null, sku: 'demo-wp-4', platforms: ['poshmark'], unitsSold: 1, revenue: 35, netProfit: 4.1, marginPct: 11.7, avgDaysToSell: 143, costKnown: true, lastSoldAt: '2026-12-02T10:00:00.000Z' },
];

export function readOptions(input, now = Date.now()) {
  return {
    token: readToken(input),
    since: readSince(input, { now }) ?? new Date(now - 90 * 86_400_000).toISOString(),
    topN: readInt(input, 'topN', { fallback: 10, min: 1, max: 100 }),
    sides: readEnum(input, 'sides', SIDES, 'both'),
    maxSales: readInt(input, 'maxSales', { fallback: 5000, min: 1, max: 50_000 }),
  };
}

/** Adds the sales of one inventory item together. */
export function groupSales(sales) {
  const groups = new Map();
  for (const s of sales) {
    const key = s.inventoryItemId ?? `${s.itemSku ?? ''}|${s.itemTitle ?? s.saleId}`;
    const g = groups.get(key) ?? { itemKey: key, title: s.itemTitle ?? null, brand: s.itemBrand ?? null, sku: s.itemSku ?? null, platforms: new Set(), units: 0, revenue: 0, profit: 0, costKnown: true, days: [], last: null };
    g.units += 1;
    g.revenue += toNumber(s.salePrice) ?? 0;
    g.profit += toNumber(s.netProfit) ?? 0;
    if (toNumber(s.costOfGoods) === null) g.costKnown = false;
    const d = toNumber(s.daysToSell);
    if (d !== null) g.days.push(d);
    if (s.platform) g.platforms.add(s.platform);
    if (!g.last || Date.parse(s.detectedAt) > Date.parse(g.last)) g.last = s.detectedAt;
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => ({
    itemKey: g.itemKey, title: g.title, brand: g.brand, sku: g.sku, platforms: [...g.platforms].sort(),
    unitsSold: g.units, revenue: round2(g.revenue), netProfit: round2(g.profit),
    marginPct: g.revenue > 0 ? round2((g.profit / g.revenue) * 100) : null,
    avgDaysToSell: g.days.length ? round2(g.days.reduce((a, b) => a + b, 0) / g.days.length) : null,
    costKnown: g.costKnown, lastSoldAt: g.last,
  }));
}

/** best = higher is better, except speed where fewer days is better. Ties break on the key, so a run is repeatable. */
export function rank(items, lens, side, topN) {
  const pick = { revenue: (i) => i.revenue, margin: (i) => (i.costKnown ? i.marginPct : null), speed: (i) => i.avgDaysToSell };
  const candidates = items.map((i) => ({ i, v: pick[lens](i) })).filter((c) => c.v !== null && c.v !== undefined);
  const highIsBest = lens !== 'speed';
  const wantHigh = (side === 'best') === highIsBest;
  candidates.sort((a, b) => (wantHigh ? b.v - a.v : a.v - b.v) || a.i.itemKey.localeCompare(b.i.itemKey));
  return candidates.slice(0, topN).map((c, n) => ({ lens, side, rank: n + 1, value: c.v, ...c.i }));
}

export async function run(io) {
  const options = readOptions(io.input, io.now());
  if (!options.token) return runDemo(io, DEMO_ROWS, 'ranked items');

  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: ['analytics:read'] });

  const sinceMs = Date.parse(options.since);
  const sales = [];
  let skippedPending = 0;
  let truncated = false;
  for await (const sale of client.paginate('/v1/analytics/items', { query: { sortBy: 'detectedAt', sortOrder: 'desc' }, dataKey: 'items' })) {
    if (Date.parse(sale.detectedAt) < sinceMs) break;
    if (sales.length + skippedPending >= options.maxSales) {
      truncated = true;
      break;
    }
    if (sale.detailsPending === true) skippedPending += 1;
    else sales.push(sale);
  }

  const items = groupSales(sales);
  const sides = options.sides === 'both' ? ['best', 'worst'] : [options.sides];
  const rows = LENSES.flatMap((lens) => sides.flatMap((side) => rank(items, lens, side, options.topN)));
  for (const row of rows) await io.push(row);

  await io.setValue('SUMMARY', {
    since: options.since,
    salesRead: sales.length,
    itemsRanked: items.length,
    skippedPendingDetails: skippedPending,
    itemsWithoutCost: items.filter((i) => !i.costKnown).length,
    truncated,
    note: truncated ? `Stopped after ${options.maxSales} sales: raise "maxSales" or shorten the period to cover everything.` : null,
  });
  return { message: `Ranked ${items.length} item(s) from ${sales.length} sale(s): ${rows.length} row(s).${truncated ? ' Stopped at the sales limit.' : ''}` };
}
