// Crossly Marketplace Comparison Report: the marketplaces you sell on, side by side, for one period. Read only.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET /v1/me                      getMe                 token and scope check
//   GET /v1/analytics/marketplaces  getAnalyticMarketplace  one row per marketplace: { data: { period, rows[] } }
// Each row carries `metrics` (netSales, netProfit, asp, shippingSubsidy in cents; unitsSold, medianDaysToSell as
// numbers; takeRate, marginRate, sellThroughRate, cancelRate, returnRate as 0-1 fractions), each as { value, n, delta }.
import { FatalRunError, checkToken, readBool, readDate, readEnum, readStringList, readToken } from './shared/input.js';
import { centsToAmount, escapeHtml, money, orNull, round2, toNumber } from './shared/format.js';
import { clientFor, runDemo } from './shared/runtime.js';

export const RANGES = ['7d', '30d', '90d', '1y', 'ytd', 'all', 'custom'];

export const DEMO_ROWS = [
  { platform: 'ebay', connected: true, unitsSold: 41, revenue: 1893.5, netProfit: 811.2, fees: 246.16, avgSalePrice: 46.18, revenueSharePct: 52.4, takeRatePct: 13, marginPct: 42.8, sellThroughPct: 38.5, medianDaysToSell: 12, cancelRatePct: 2.4, returnRatePct: 4.9, shippingSubsidy: 3.1, activeListings: 212, staleListings: 61, periodFrom: '2026-11-30', periodTo: '2026-12-29' },
  { platform: 'poshmark', connected: true, unitsSold: 23, revenue: 902.8, netProfit: 355.4, fees: 180.56, avgSalePrice: 39.25, revenueSharePct: 25, takeRatePct: 20, marginPct: 39.4, sellThroughPct: 27.1, medianDaysToSell: 19, cancelRatePct: 0, returnRatePct: 4.3, shippingSubsidy: 0, activeListings: 168, staleListings: 74, periodFrom: '2026-11-30', periodTo: '2026-12-29' },
  { platform: 'mercari', connected: true, unitsSold: 17, revenue: 818, netProfit: 301.9, fees: 81.8, avgSalePrice: 48.12, revenueSharePct: 22.6, takeRatePct: 10, marginPct: 36.9, sellThroughPct: 22.3, medianDaysToSell: 24, cancelRatePct: 5.6, returnRatePct: 5.9, shippingSubsidy: 1.2, activeListings: 143, staleListings: 52, periodFrom: '2026-11-30', periodTo: '2026-12-29' },
];

export function readOptions(input) {
  const range = readEnum(input, 'range', RANGES, '30d');
  const from = readDate(input, 'from');
  const to = readDate(input, 'to');
  if (range === 'custom' && (!from || !to)) throw new FatalRunError('"range" custom needs both "from" and "to" dates.');
  if (from && to && Date.parse(from) > Date.parse(to)) throw new FatalRunError('"from" must not be after "to".');
  return {
    token: readToken(input),
    range,
    from: from?.slice(0, 10),
    to: to?.slice(0, 10),
    platforms: readStringList(input, 'platforms').map((p) => p.toLowerCase()),
    includeEmpty: readBool(input, 'includeEmpty', false),
  };
}

const value = (m) => (m && typeof m === 'object' ? toNumber(m.value) : null);
const pct = (f) => (f === null ? null : round2(f * 100));

/** One API row -> one dataset row. Cents become the main unit, fractions become percentages. */
export function toRow(row, period, totalRevenue) {
  const m = row.metrics ?? {};
  const revenue = centsToAmount(value(m.netSales));
  return {
    platform: row.platform,
    connected: row.connected === true,
    unitsSold: value(m.unitsSold) ?? 0,
    revenue,
    netProfit: centsToAmount(value(m.netProfit)),
    fees: centsToAmount(row.feesCents),
    avgSalePrice: centsToAmount(value(m.asp)),
    revenueSharePct: totalRevenue > 0 && revenue !== null ? round2((revenue / totalRevenue) * 100) : null,
    takeRatePct: pct(value(m.takeRate)),
    marginPct: pct(value(m.marginRate)),
    sellThroughPct: pct(value(m.sellThroughRate)),
    medianDaysToSell: value(m.medianDaysToSell),
    cancelRatePct: pct(value(m.cancelRate)),
    returnRatePct: pct(value(m.returnRate)),
    shippingSubsidy: centsToAmount(value(m.shippingSubsidy)),
    activeListings: toNumber(row.activeListings) ?? 0,
    staleListings: toNumber(row.staleListings) ?? 0,
    periodFrom: orNull(period?.from),
    periodTo: orNull(period?.to),
  };
}

const COLUMNS = [
  ['platform', 'Marketplace'], ['unitsSold', 'Sold'], ['revenue', 'Revenue'], ['netProfit', 'Net profit'], ['fees', 'Fees'],
  ['avgSalePrice', 'Avg price'], ['revenueSharePct', 'Share %'], ['takeRatePct', 'Fee rate %'], ['marginPct', 'Margin %'],
  ['sellThroughPct', 'Sell-through %'], ['medianDaysToSell', 'Median days'], ['returnRatePct', 'Returns %'], ['activeListings', 'Active listings'],
];

/** A self-contained HTML table: open it from the run's key-value store, or print it. */
export function reportHtml(rows, period) {
  const cell = (v, key) => escapeHtml(typeof v === 'number' && ['revenue', 'netProfit', 'fees', 'avgSalePrice'].includes(key) ? money(v) : v ?? '-');
  const head = COLUMNS.map(([, label]) => `<th>${escapeHtml(label)}</th>`).join('');
  const body = rows.map((r) => `<tr>${COLUMNS.map(([k]) => `<td>${cell(r[k], k)}</td>`).join('')}</tr>`).join('\n');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Marketplace comparison</title>
<style>body{font:14px system-ui,sans-serif;margin:24px;color:#222}table{border-collapse:collapse}th,td{padding:6px 10px;border-bottom:1px solid #ddd;text-align:right}th:first-child,td:first-child{text-align:left}th{background:#f5f5f5}</style></head>
<body><h1>Marketplace comparison</h1><p>${escapeHtml(period?.from ?? '')} to ${escapeHtml(period?.to ?? '')}</p>
<table><thead><tr>${head}</tr></thead><tbody>
${body}
</tbody></table></body></html>`;
}

export async function run(io) {
  const options = readOptions(io.input);
  if (!options.token) {
    const period = { from: DEMO_ROWS[0].periodFrom, to: DEMO_ROWS[0].periodTo };
    await io.setValue('REPORT', reportHtml(DEMO_ROWS, period), { contentType: 'text/html; charset=utf-8' });
    return runDemo(io, DEMO_ROWS, 'marketplaces');
  }

  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: ['analytics:read'] });

  const response = await client.get('/v1/analytics/marketplaces', {
    range: options.range,
    from: options.range === 'custom' ? options.from : undefined,
    to: options.range === 'custom' ? options.to : undefined,
    compare: 'none',
    platforms: options.platforms.join(',') || undefined,
    sort: 'netSales',
    dir: 'desc',
  });
  const data = response?.data ?? {};
  const apiRows = Array.isArray(data.rows) ? data.rows : [];
  const total = apiRows.reduce((acc, r) => acc + (centsToAmount(value(r.metrics?.netSales)) ?? 0), 0);
  const rows = apiRows
    .map((r) => toRow(r, data.period, total))
    .filter((r) => options.includeEmpty || r.unitsSold > 0 || r.activeListings > 0);

  for (const row of rows) await io.push(row);
  const summary = {
    period: data.period ? { from: data.period.from, to: data.period.to, tz: data.period.tz } : null,
    marketplaces: rows.length,
    unitsSold: rows.reduce((a, r) => a + r.unitsSold, 0),
    revenue: round2(total),
    netProfit: round2(rows.reduce((a, r) => a + (r.netProfit ?? 0), 0)),
    fees: round2(rows.reduce((a, r) => a + (r.fees ?? 0), 0)),
    bestByRevenue: rows[0]?.platform ?? null,
    dataQuality: data.health ?? null,
  };
  await io.setValue('SUMMARY', summary);
  await io.setValue('REPORT', reportHtml(rows, data.period), { contentType: 'text/html; charset=utf-8' });
  return { message: `Compared ${rows.length} marketplace(s): revenue ${summary.revenue}, net profit ${summary.netProfit}.` };
}
