// Crossly Aging Inventory Report: unsold stock older than N days, with cost and days unsold.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET /v1/me         getMe          token and scope check
//   GET /v1/inventory  listInventory  page / limit list: firstListedAt, acquiredAt, createdAt, costBasisCents,
//                                     quantityAvailable, originalPrice, labels, status
// Read only. Days are counted from the first listing date; items never listed count from when they were acquired
// (or created) when "Include unlisted items" is on.
import { centsToAmount, escapeHtml, money, round2, toNumber } from './shared/format.js';
import { checkToken, readBool, readInt, readToken } from './shared/input.js';
import { clientFor, runDemo } from './shared/runtime.js';

const DAY = 86_400_000;
export const BUCKETS = [
  { key: 'under-60', min: 0, max: 60 },
  { key: '60-90', min: 60, max: 90 },
  { key: '90-180', min: 90, max: 180 },
  { key: '180-365', min: 180, max: 365 },
  { key: '365+', min: 365, max: Infinity },
];

export const DEMO_ROWS = [
  {
    id: 'demo-0001', sku: 'COAT-WOOL-L', title: 'Wool overcoat, size L (sample data)', status: 'active', quantityAvailable: 1, daysUnsold: 212, daysBasis: 'listed',
    bucket: '180-365', firstListedAt: '2026-05-31T10:00:00.000Z', unitCost: 22, totalCost: 22, originalPrice: 95, labels: ['outerwear'], warehouseLocation: 'Rack 3',
  },
  {
    id: 'demo-0002', sku: 'BAG-LEA-02', title: 'Leather satchel (sample data)', status: 'active', quantityAvailable: 2, daysUnsold: 97, daysBasis: 'acquired',
    bucket: '90-180', firstListedAt: null, unitCost: null, totalCost: null, originalPrice: 60, labels: [], warehouseLocation: null,
  },
];

export function readOptions(input) {
  return {
    token: readToken(input),
    minDays: readInt(input, 'minDays', { fallback: 90, min: 1, max: 5000 }),
    includeUnlisted: readBool(input, 'includeUnlisted', true),
    maxItems: readInt(input, 'maxItems', { fallback: 0, min: 0 }),
  };
}

const iso = (v) => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : null);

/** The row for one item, or null when it is not aged enough / not unsold stock. */
export function toRow(item, options, now) {
  if (item.status && item.status !== 'active') return null;
  const available = toNumber(item.quantityAvailable ?? item.quantity) ?? 0;
  if (available <= 0 || item.isKit) return null;
  let start = iso(item.firstListedAt);
  let basis = 'listed';
  if (!start) {
    if (!options.includeUnlisted) return null;
    start = iso(item.acquiredAt);
    basis = 'acquired';
    if (!start) {
      start = iso(item.createdAt);
      basis = 'created';
    }
  }
  if (!start) return null;
  const daysUnsold = Math.floor((now - Date.parse(start)) / DAY);
  if (daysUnsold < options.minDays) return null;
  const unitCost = centsToAmount(item.costBasisCents);
  return {
    id: item.id,
    sku: item.sku ?? null,
    title: item.defaultTitle ?? null,
    status: item.status ?? null,
    quantityAvailable: available,
    daysUnsold,
    daysBasis: basis,
    bucket: BUCKETS.find((b) => daysUnsold >= b.min && daysUnsold < b.max)?.key ?? '365+',
    firstListedAt: iso(item.firstListedAt),
    unitCost,
    totalCost: unitCost === null ? null : round2(unitCost * available),
    originalPrice: toNumber(item.originalPrice),
    labels: Array.isArray(item.labels) ? item.labels : [],
    warehouseLocation: item.warehouseLocation ?? null,
  };
}

export function summarize(rows, minDays, checked) {
  const buckets = Object.fromEntries(BUCKETS.map((b) => [b.key, { items: 0, units: 0, cost: 0 }]));
  let cost = 0;
  let noCost = 0;
  for (const r of rows) {
    const b = buckets[r.bucket];
    b.items += 1;
    b.units += r.quantityAvailable;
    if (r.totalCost === null) noCost += 1;
    else {
      b.cost = round2(b.cost + r.totalCost);
      cost += r.totalCost;
    }
  }
  return { checked, minDays, agedItems: rows.length, units: rows.reduce((n, r) => n + r.quantityAvailable, 0), costTiedUp: round2(cost), itemsWithoutCost: noCost, buckets };
}

export function reportHtml(rows, summary) {
  const top = rows.slice(0, 50);
  const body = top
    .map((r) => `<tr><td>${escapeHtml(r.sku ?? '')}</td><td>${escapeHtml(r.title ?? '')}</td><td>${r.quantityAvailable}</td><td>${r.daysUnsold}</td><td>${money(r.unitCost)}</td><td>${money(r.totalCost)}</td></tr>`)
    .join('');
  const buckets = Object.entries(summary.buckets)
    .map(([k, b]) => `<tr><td>${k} </td><td>${b.items}</td><td>${b.units}</td><td>${money(b.cost)}</td></tr>`)
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Aging inventory</title><style>body{font:15px system-ui,sans-serif;margin:24px;max-width:960px}table{border-collapse:collapse;width:100%;margin:12px 0}td,th{border-bottom:1px solid #ddd;padding:6px 8px;text-align:left}</style></head><body>
<h1>Aging inventory: unsold more than ${summary.minDays} days</h1>
<p>${summary.agedItems} item(s), ${summary.units} unit(s), cost tied up ${money(summary.costTiedUp)} (amounts in your account currency). ${summary.itemsWithoutCost} item(s) have no cost recorded and are not in that total.</p>
<h2>By age</h2><table><tr><th>Age</th><th>Items</th><th>Units</th><th>Cost</th></tr>${buckets}</table>
<h2>Oldest ${top.length} item(s)</h2><table><tr><th>SKU</th><th>Title</th><th>Available</th><th>Days unsold</th><th>Unit cost</th><th>Total cost</th></tr>${body}</table>
</body></html>`;
}

export async function run(io) {
  const options = readOptions(io.input);
  if (!options.token) {
    const result = await runDemo(io, DEMO_ROWS, 'aged items');
    await io.setValue('REPORT', reportHtml(DEMO_ROWS, summarize(DEMO_ROWS, options.minDays, DEMO_ROWS.length)), { contentType: 'text/html; charset=utf-8' });
    return result;
  }

  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: ['inventory:read'] });

  const now = io.now();
  const rows = [];
  let checked = 0;
  for await (const item of client.paginate('/v1/inventory', { query: { status: 'active' }, maxItems: options.maxItems })) {
    checked += 1;
    const row = toRow(item, options, now);
    if (row) rows.push(row);
    if (checked % 500 === 0) io.status(`Checked ${checked} items, ${rows.length} aged...`);
  }
  rows.sort((a, b) => b.daysUnsold - a.daysUnsold);
  for (const row of rows) await io.push(row);
  const summary = summarize(rows, options.minDays, checked);
  await io.setValue('SUMMARY', summary);
  await io.setValue('REPORT', reportHtml(rows, summary), { contentType: 'text/html; charset=utf-8' });
  return { message: `${rows.length} of ${checked} item(s) unsold for ${options.minDays}+ days; cost tied up ${money(summary.costTiedUp)}.` };
}
