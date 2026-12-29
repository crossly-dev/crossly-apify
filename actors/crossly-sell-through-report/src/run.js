// Crossly Sell-Through Report: sell-through rate and days to sell by marketplace, category, brand and more. Read only.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET /v1/me                      getMe                    token and scope check
//   GET /v1/analytics/segments      getAnalyticSegment       ?dim=category|subcategory|brand|condition|department|... :
//                                   { data: { period, rows[], other } }; row.sellThrough = { rate 0-1, n, sold, immature,
//                                   maturityDays }, medianDaysToSell, money in cents.
//   GET /v1/analytics/marketplaces  getAnalyticMarketplace   one row per marketplace (metrics.sellThroughRate, medianDaysToSell)
// Sell-through compares items at equal age (see maturityDays), so an old and a new batch are measured fairly.
import { FatalRunError, checkToken, readBool, readDate, readEnum, readInt, readStringList, readToken } from './shared/input.js';
import { centsToAmount, round2, toNumber } from './shared/format.js';
import { clientFor, runDemo } from './shared/runtime.js';

export const RANGES = ['30d', '90d', '1y', 'ytd', 'all', 'custom'];
export const DIMENSIONS = ['marketplace', 'category', 'subcategory', 'brand', 'condition', 'department'];

export const DEMO_ROWS = [
  { dimension: 'marketplace', key: 'ebay', label: 'ebay', listed: null, active: 212, unitsSold: 41, sellThroughPct: 38.5, cohortSize: 104, immatureItems: 12, maturityDays: null, medianDaysToSell: 12, netSales: 1893.5, marginPct: 42.8, lowSample: false },
  { dimension: 'category', key: 'Clothing', label: 'Clothing', listed: 188, active: 120, unitsSold: 64, sellThroughPct: 41.2, cohortSize: 170, immatureItems: 18, maturityDays: 60, medianDaysToSell: 14, netSales: 2810, marginPct: 44.1, lowSample: false },
  { dimension: 'brand', key: 'Pyrex', label: 'Pyrex', listed: 9, active: 5, unitsSold: 2, sellThroughPct: 22.2, cohortSize: 9, immatureItems: 0, maturityDays: 60, medianDaysToSell: 31, netSales: 71, marginPct: 35, lowSample: true },
];

export function readOptions(input) {
  const range = readEnum(input, 'range', RANGES, '90d');
  const from = readDate(input, 'from');
  const to = readDate(input, 'to');
  if (range === 'custom' && (!from || !to)) throw new FatalRunError('"range" custom needs both "from" and "to" dates.');
  if (from && to && Date.parse(from) > Date.parse(to)) throw new FatalRunError('"from" must not be after "to".');
  const groupBy = readStringList(input, 'groupBy').map((g) => g.toLowerCase());
  for (const g of groupBy) {
    if (!DIMENSIONS.includes(g)) throw new FatalRunError(`Unknown groupBy "${g}". Use any of: ${DIMENSIONS.join(', ')}.`);
  }
  return {
    token: readToken(input),
    range,
    from: from?.slice(0, 10),
    to: to?.slice(0, 10),
    groupBy: groupBy.length ? groupBy : ['marketplace', 'category', 'brand'],
    minSample: readInt(input, 'minSample', { fallback: 3, min: 1, max: 1000 }),
    dropLowSample: readBool(input, 'dropLowSample', false),
  };
}

const pct = (f) => (toNumber(f) === null ? null : round2(f * 100));

export function segmentRow(dimension, r, other = false) {
  const st = r.sellThrough ?? {};
  return {
    dimension, key: other ? 'other' : String(r.key), label: other ? 'Other (smaller groups)' : String(r.label ?? r.key),
    listed: toNumber(r.listedCount), active: toNumber(r.activeCount), unitsSold: toNumber(r.unitsSold) ?? 0,
    sellThroughPct: pct(st.rate), cohortSize: toNumber(st.n) ?? 0, immatureItems: toNumber(st.immature) ?? 0,
    maturityDays: toNumber(st.maturityDays), medianDaysToSell: toNumber(r.medianDaysToSell),
    netSales: centsToAmount(r.netSalesCents), marginPct: pct(r.marginRate), lowSample: r.lowSample === true,
  };
}

export function marketplaceRow(r) {
  const m = r.metrics ?? {};
  return {
    dimension: 'marketplace', key: r.platform, label: r.platform, listed: null, active: toNumber(r.activeListings),
    unitsSold: toNumber(m.unitsSold?.value) ?? 0, sellThroughPct: pct(m.sellThroughRate?.value), cohortSize: toNumber(m.sellThroughRate?.n) ?? 0,
    immatureItems: null, maturityDays: null, medianDaysToSell: toNumber(m.medianDaysToSell?.value),
    netSales: centsToAmount(m.netSales?.value), marginPct: pct(m.marginRate?.value), lowSample: false,
  };
}

export async function run(io) {
  const options = readOptions(io.input);
  if (!options.token) return runDemo(io, DEMO_ROWS, 'groups');

  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: ['analytics:read'] });

  const period = {
    range: options.range,
    from: options.range === 'custom' ? options.from : undefined,
    to: options.range === 'custom' ? options.to : undefined,
    compare: 'none',
  };
  const rows = [];
  let resolved = null;
  for (const dim of options.groupBy) {
    if (dim === 'marketplace') {
      const data = (await client.get('/v1/analytics/marketplaces', { ...period, sort: 'sellThroughRate', dir: 'desc' }))?.data ?? {};
      resolved ??= data.period;
      rows.push(...(data.rows ?? []).map(marketplaceRow));
    } else {
      const data = (await client.get('/v1/analytics/segments', { ...period, dim, minN: options.minSample, sort: 'sellThrough', dir: 'desc' }))?.data ?? {};
      resolved ??= data.period;
      rows.push(...(data.rows ?? []).map((r) => segmentRow(dim, r)));
      if (data.other) rows.push(segmentRow(dim, data.other, true));
    }
  }

  const kept = options.dropLowSample ? rows.filter((r) => !r.lowSample) : rows;
  for (const row of kept) await io.push(row);
  await io.setValue('SUMMARY', {
    period: resolved ? { from: resolved.from, to: resolved.to } : null,
    groupedBy: options.groupBy,
    rows: kept.length,
    lowSampleRows: rows.filter((r) => r.lowSample).length,
    droppedLowSample: rows.length - kept.length,
    note: `Sell-through counts items listed in the period that sold within the same age window (maturityDays). Groups with fewer than ${options.minSample} items are marked lowSample. Days to sell is the median, not the average.`,
  });
  return { message: `Sell-through for ${kept.length} group(s) across ${options.groupBy.join(', ')}.` };
}
