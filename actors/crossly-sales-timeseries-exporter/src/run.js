// Crossly Sales Time Series Exporter: revenue, units and profit per day or per week, ready for a chart. Read only.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET /v1/me                    getMe                token and scope check
//   GET /v1/analytics/timeseries  getAnalyticTimesery  ?days=N&tz= : { granularity, series: [{ day, sales, revenue,
//                                 netSalesCents, netProfitCents }] }, zero-filled. The API picks the bucket size
//                                 (day, week or month) from the window; weeks are rolled up here from days.
import { FatalRunError, checkToken, readEnum, readInt, readString, readToken } from './shared/input.js';
import { centsToAmount, round2, toNumber } from './shared/format.js';
import { clientFor, runDemo } from './shared/runtime.js';

export const GRANULARITIES = ['day', 'week'];

export const DEMO_ROWS = [
  { periodStart: '2026-12-14', granularity: 'week', units: 11, revenue: 512.4, netProfit: 201.3, avgSalePrice: 46.58, cumulativeRevenue: 512.4, note: null },
  { periodStart: '2026-12-21', granularity: 'week', units: 15, revenue: 702.9, netProfit: 289.75, avgSalePrice: 46.86, cumulativeRevenue: 1215.3, note: null },
  { periodStart: '2026-12-28', granularity: 'week', units: 3, revenue: 142.5, netProfit: 61.2, avgSalePrice: 47.5, cumulativeRevenue: 1357.8, note: null },
];

export function readOptions(input) {
  const tz = readString(input, 'timezone', { fallback: '', maxLength: 64 });
  return {
    token: readToken(input),
    days: readInt(input, 'days', { fallback: 30, min: 1, max: 730 }),
    granularity: readEnum(input, 'granularity', GRANULARITIES, 'day'),
    tz,
  };
}

const dateOf = (s) => String(s ?? '').slice(0, 10);

/** The Monday on or before an ISO date (weeks start on Monday, as Crossly's own week buckets do). */
export function weekStart(iso) {
  const d = new Date(`${dateOf(iso)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) throw new FatalRunError(`Crossly returned a date this Actor cannot read: "${iso}".`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** Folds day points into weeks. A bucket with no known profit anywhere stays null. */
export function rollUpWeeks(points) {
  const weeks = new Map();
  for (const p of points) {
    const key = weekStart(p.day);
    const w = weeks.get(key) ?? { periodStart: key, units: 0, cents: 0, profit: null };
    w.units += toNumber(p.sales) ?? 0;
    w.cents += toNumber(p.netSalesCents) ?? 0;
    const profit = toNumber(p.netProfitCents);
    if (profit !== null) w.profit = (w.profit ?? 0) + profit;
    weeks.set(key, w);
  }
  return [...weeks.values()].sort((a, b) => a.periodStart.localeCompare(b.periodStart));
}

/** Points of the API -> buckets of the granularity asked for (or the API's own, with a note). */
export function toBuckets(series, apiGranularity, wanted) {
  const points = Array.isArray(series) ? series : [];
  let note = null;
  let granularity = apiGranularity ?? 'day';
  let buckets;
  if (wanted === 'week' && granularity === 'day') {
    buckets = rollUpWeeks(points);
    granularity = 'week';
  } else {
    buckets = points.map((p) => ({
      periodStart: dateOf(p.day),
      units: toNumber(p.sales) ?? 0,
      cents: toNumber(p.netSalesCents) ?? 0,
      profit: toNumber(p.netProfitCents),
    }));
    if (granularity !== wanted) note = `Crossly returned ${granularity} buckets for this window, not ${wanted}. Use fewer days for finer buckets.`;
  }
  return { buckets, granularity, note };
}

export async function run(io) {
  const options = readOptions(io.input);
  if (!options.token) return runDemo(io, DEMO_ROWS, 'periods');

  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: ['analytics:read'] });

  const data = await client.get('/v1/analytics/timeseries', { days: options.days, tz: options.tz || undefined });
  const { buckets, granularity, note } = toBuckets(data?.series, data?.granularity, options.granularity);

  let cumulative = 0;
  let units = 0;
  let profit = 0;
  let best = null;
  for (const b of buckets) {
    const revenue = centsToAmount(b.cents) ?? 0;
    cumulative = round2(cumulative + revenue);
    units += b.units;
    profit += b.profit ?? 0;
    if (!best || revenue > best.revenue) best = { periodStart: b.periodStart, revenue };
    await io.push({
      periodStart: b.periodStart,
      granularity,
      units: b.units,
      revenue,
      netProfit: centsToAmount(b.profit),
      avgSalePrice: b.units > 0 ? round2(revenue / b.units) : null,
      cumulativeRevenue: cumulative,
      note,
    });
  }
  const summary = {
    days: options.days,
    granularity,
    periods: buckets.length,
    units,
    revenue: cumulative,
    netProfit: round2(profit / 100),
    bestPeriod: best,
    note,
  };
  await io.setValue('SUMMARY', summary);
  return { message: `Exported ${buckets.length} ${granularity} bucket(s): ${units} sale(s), revenue ${cumulative}.${note ? ` ${note}` : ''}` };
}
