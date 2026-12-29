// Crossly Sales Report: headline numbers, a by-marketplace split and a daily series for a period
// -> a tidy dataset and a report (HTML or Markdown) in the key-value store.
// Read only. Crossly operations used (https://crossly.net/openapi/seller.json):
//   GET /v1/me                      getMe                  token and scope check
//   GET /v1/analytics/summary       getAnalyticSummary     days, tz
//   GET /v1/analytics/by-platform   getAnalyticByPlatform  days, tz
//   GET /v1/analytics/timeseries    getAnalyticTimesery    days, tz
import { renderHtml, renderMarkdown } from './report.js';
import { centsToAmount, round2, toNumber } from './shared/format.js';
import { FatalRunError, checkToken, readEnum, readInt, readString, readToken } from './shared/input.js';
import { clientFor } from './shared/runtime.js';

export function readOptions(input) {
  const tz = readString(input, 'timeZone', { fallback: 'UTC', maxLength: 64 });
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
  } catch {
    throw new FatalRunError(`"timeZone" must be an IANA time zone such as UTC or America/New_York, not "${tz}".`);
  }
  return {
    token: readToken(input),
    days: readInt(input, 'days', { fallback: 30, min: 1, max: 365 }),
    tz,
    format: readEnum(input, 'reportFormat', ['html', 'markdown'], 'html'),
    title: readString(input, 'reportTitle', { fallback: 'Sales report', maxLength: 120 }),
  };
}

const ROW = { section: null, label: null, salesCount: null, unitsSold: null, revenue: null, netSales: null, fees: null, netProfit: null, share: null, pendingDetails: null };

/** The three API answers -> { summary, marketplaces[], days[] }: the rows of the dataset and the data of the report. */
export function buildReport({ summary, byPlatform, timeseries }, options) {
  const total = {
    ...ROW,
    section: 'summary',
    label: `Last ${summary?.days ?? options.days} days`,
    salesCount: toNumber(summary?.sales),
    unitsSold: toNumber(summary?.unitsSold),
    revenue: toNumber(summary?.revenue),
    netSales: centsToAmount(summary?.netSalesCents),
    fees: centsToAmount(summary?.feesCents),
    netProfit: centsToAmount(summary?.netProfitCents),
    pendingDetails: toNumber(summary?.pendingDetailsCount),
  };
  const breakdown = Array.isArray(byPlatform?.breakdown) ? byPlatform.breakdown : [];
  const allNet = breakdown.reduce((sum, p) => sum + (centsToAmount(p.netSalesCents) ?? 0), 0);
  const marketplaces = breakdown
    .map((p) => {
      const netSales = centsToAmount(p.netSalesCents);
      return {
        ...ROW,
        section: 'marketplace',
        label: p.platform,
        salesCount: toNumber(p.sales),
        revenue: toNumber(p.revenue),
        netSales,
        fees: centsToAmount(p.feesCents),
        netProfit: centsToAmount(p.netProfitCents),
        // Share of net sales, 0 to 1, computed here from the rows so it always adds up to 1.
        share: allNet > 0 && netSales !== null ? round2(netSales / allNet) : null,
        pendingDetails: toNumber(p.pendingDetailsCount),
      };
    })
    .sort((a, b) => (b.netSales ?? 0) - (a.netSales ?? 0));
  const days = (Array.isArray(timeseries?.series) ? timeseries.series : []).map((d) => ({
    ...ROW,
    section: 'day',
    label: d.day,
    salesCount: toNumber(d.sales),
    revenue: toNumber(d.revenue),
    netSales: centsToAmount(d.netSalesCents),
    netProfit: centsToAmount(d.netProfitCents),
  }));
  return { title: options.title, days: options.days, tz: options.tz, summary: total, marketplaces, series: days };
}

/** Sample API answers for the run without a token. */
export function demoData(days = 7) {
  const series = Array.from({ length: days }, (_, i) => {
    const sales = [3, 1, 4, 0, 2, 5, 3][i % 7];
    return { day: `2026-12-${String(22 + (i % 7)).padStart(2, '0')}`, sales, revenue: sales * 38.5, netSalesCents: sales * 3350, netProfitCents: sales * 1900 };
  });
  const sum = (key) => series.reduce((acc, d) => acc + d[key], 0);
  const sales = sum('sales');
  return {
    summary: { days, sales, revenue: sum('revenue'), fees: 0, pendingDetailsCount: 0, unitsSold: sales, netSalesCents: sum('netSalesCents'), feesCents: sales * 500, netProfitCents: sum('netProfitCents') },
    byPlatform: {
      days,
      breakdown: [
        { platform: 'ebay', sales: Math.ceil(sales * 0.6), revenue: sum('revenue') * 0.6, netSalesCents: Math.round(sum('netSalesCents') * 0.6), feesCents: sales * 320, netProfitCents: Math.round(sum('netProfitCents') * 0.6), pendingDetailsCount: 0 },
        { platform: 'depop', sales: Math.floor(sales * 0.4), revenue: sum('revenue') * 0.4, netSalesCents: Math.round(sum('netSalesCents') * 0.4), feesCents: sales * 180, netProfitCents: Math.round(sum('netProfitCents') * 0.4), pendingDetailsCount: 0 },
      ],
    },
    timeseries: { days, granularity: 'day', series },
  };
}

async function publish(io, report, options, extra = {}) {
  for (const row of [report.summary, ...report.marketplaces, ...report.series]) await io.push(row);
  const html = options.format === 'html';
  const key = html ? 'REPORT.html' : 'REPORT.md';
  await io.setValue(key, html ? renderHtml(report, extra) : renderMarkdown(report, extra), {
    contentType: html ? 'text/html; charset=utf-8' : 'text/markdown; charset=utf-8',
  });
  await io.setValue('SUMMARY', { ...extra, days: report.days, timeZone: report.tz, report: key, ...report.summary, marketplaces: report.marketplaces.length });
  return key;
}

export async function run(io) {
  const options = readOptions(io.input);
  if (!options.token) {
    io.log.warning('No Crossly token: this is a demo run with sample data. Nothing was read from Crossly.');
    const report = buildReport(demoData(7), { ...options, days: 7, title: `${options.title} (sample data)` });
    const key = await publish(io, report, options, { demo: true });
    return { message: `Demo run without a token: wrote a sample report (${key}) and ${1 + report.marketplaces.length + report.series.length} sample rows. Add your Crossly token to report on your own sales.` };
  }

  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: ['analytics:read'] });
  const query = { days: options.days, tz: options.tz };
  const summary = await client.get('/v1/analytics/summary', query);
  const byPlatform = await client.get('/v1/analytics/by-platform', query);
  const timeseries = await client.get('/v1/analytics/timeseries', query);

  const report = buildReport({ summary, byPlatform, timeseries }, options);
  const key = await publish(io, report, options);
  const s = report.summary;
  return { message: `Report for the last ${report.days} days: ${s.salesCount ?? 0} sale(s), net sales ${s.netSales ?? 0}, net profit ${s.netProfit ?? 0}. See ${key} in the key-value store.` };
}
