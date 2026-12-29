// Crossly Fees Report: marketplace fees and shipping costs for a calendar year, grouped for bookkeeping
// (by month, by marketplace, and the year total). Read only.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET /v1/me                      getMe                  token and scope check
//   GET /v1/analytics/bookkeeping   getAnalyticBookkeeping ?year=YYYY : { monthlyPL[], annualTotals, platformBreakdown[],
//                                   pendingDetailsCount }. Every amount is already in the main currency unit (dollars).
import { FatalRunError, checkToken, readEnum, readInt, readToken } from './shared/input.js';
import { round2, toNumber } from './shared/format.js';
import { clientFor, runDemo } from './shared/runtime.js';

export const GROUPS = ['both', 'month', 'platform'];

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const DEMO_ROWS = [
  { rowType: 'month', year: 2026, period: '2026-11', label: 'November', platform: null, sales: null, revenue: 3120.4, platformFees: 405.65, shippingCosts: 512.3, feesAndShipping: 917.95, feeRatePct: 13, feesAndShippingPct: 29.4, refunds: null, taxCollected: null },
  { rowType: 'month', year: 2026, period: '2026-12', label: 'December', platform: null, sales: null, revenue: 3613.2, platformFees: 469.72, shippingCosts: 598.8, feesAndShipping: 1068.52, feeRatePct: 13, feesAndShippingPct: 29.6, refunds: null, taxCollected: null },
  { rowType: 'platform', year: 2026, period: '2026', label: 'ebay', platform: 'ebay', sales: 310, revenue: 14210, platformFees: 1847.3, shippingCosts: null, feesAndShipping: null, feeRatePct: 13, feesAndShippingPct: null, refunds: 210, taxCollected: 0 },
  { rowType: 'year', year: 2026, period: '2026', label: 'Year total', platform: null, sales: null, revenue: 22450.9, platformFees: 2918.62, shippingCosts: 3704.1, feesAndShipping: 6622.72, feeRatePct: 13, feesAndShippingPct: 29.5, refunds: 640.5, taxCollected: null },
];

export function readOptions(input, now = Date.now()) {
  const thisYear = new Date(now).getUTCFullYear();
  return {
    token: readToken(input),
    year: readInt(input, 'year', { fallback: thisYear, min: 2000, max: thisYear + 1 }),
    groupBy: readEnum(input, 'groupBy', GROUPS, 'both'),
  };
}

const pct = (part, whole) => (whole > 0 && part !== null ? round2((part / whole) * 100) : null);
const sum = (a, b) => (a === null && b === null ? null : round2((a ?? 0) + (b ?? 0)));

export function monthRow(year, m) {
  const revenue = toNumber(m.revenue);
  const fees = toNumber(m.platformFees);
  const shipping = toNumber(m.shippingCosts);
  const month = Number(m.month);
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new FatalRunError(`Crossly returned an unexpected month "${m.month}".`);
  const both = sum(fees, shipping);
  return {
    rowType: 'month', year, period: `${year}-${String(month).padStart(2, '0')}`, label: MONTHS[month - 1], platform: null, sales: null,
    revenue, platformFees: fees, shippingCosts: shipping, feesAndShipping: both,
    feeRatePct: pct(fees, revenue), feesAndShippingPct: pct(both, revenue), refunds: null, taxCollected: null,
  };
}

export function platformRow(year, p) {
  const revenue = toNumber(p.revenue);
  const fees = toNumber(p.platformFees);
  return {
    rowType: 'platform', year, period: String(year), label: p.platform, platform: p.platform, sales: toNumber(p.count),
    revenue, platformFees: fees, shippingCosts: null, feesAndShipping: null,
    feeRatePct: pct(fees, revenue), feesAndShippingPct: null, refunds: toNumber(p.refunds), taxCollected: toNumber(p.taxCollected),
  };
}

export function yearRow(year, t) {
  const revenue = toNumber(t.revenue);
  const fees = toNumber(t.platformFees);
  const shipping = toNumber(t.shippingCosts);
  const both = sum(fees, shipping);
  return {
    rowType: 'year', year, period: String(year), label: 'Year total', platform: null, sales: null,
    revenue, platformFees: fees, shippingCosts: shipping, feesAndShipping: both,
    feeRatePct: pct(fees, revenue), feesAndShippingPct: pct(both, revenue), refunds: toNumber(t.refunds), taxCollected: null,
  };
}

export async function run(io) {
  const options = readOptions(io.input, io.now());
  if (!options.token) return runDemo(io, DEMO_ROWS, 'fee rows');

  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: ['analytics:read'] });

  const data = (await client.get('/v1/analytics/bookkeeping', { year: options.year })) ?? {};
  const rows = [];
  if (options.groupBy !== 'platform') {
    for (const m of Array.isArray(data.monthlyPL) ? data.monthlyPL : []) rows.push(monthRow(options.year, m));
  }
  if (options.groupBy !== 'month') {
    for (const p of Array.isArray(data.platformBreakdown) ? data.platformBreakdown : []) rows.push(platformRow(options.year, p));
  }
  const total = yearRow(options.year, data.annualTotals ?? {});
  rows.push(total);

  for (const row of rows) await io.push(row);
  await io.setValue('SUMMARY', {
    year: options.year,
    timezone: data.tz ?? null,
    revenue: total.revenue,
    platformFees: total.platformFees,
    shippingCosts: total.shippingCosts,
    feesAndShipping: total.feesAndShipping,
    feesAndShippingPct: total.feesAndShippingPct,
    salesAwaitingDetails: toNumber(data.pendingDetailsCount) ?? 0,
    note:
      'Fees on sales that are still waiting for their price and buyer are not in these totals yet; run again once they are filled in.',
  });
  return { message: `Fees and shipping for ${options.year}: ${total.feesAndShipping ?? 0} in total (${rows.length} row(s)).` };
}
