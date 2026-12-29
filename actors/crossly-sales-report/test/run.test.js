import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildReport, demoData, readOptions, run } from '../src/run.js';
import { TEST_TOKEN, fakeFetch, fakeIo, routeFetch } from '../src/shared/testing.js';

const answers = {
  '/v1/me': { userId: 'u1', scopes: ['analytics:read'] },
  '/v1/analytics/summary': { days: 30, sales: 12, revenue: 480.5, fees: 60, pendingDetailsCount: 1, unitsSold: 13, netSalesCents: 42050, feesCents: 6000, netProfitCents: 21000 },
  '/v1/analytics/by-platform': { days: 30, breakdown: [
    { platform: 'depop', sales: 4, revenue: 120, netSalesCents: 10000, feesCents: 1500, netProfitCents: 5000, pendingDetailsCount: 0, share: 99 },
    { platform: '<b>ebay</b>', sales: 8, revenue: 360.5, netSalesCents: 30000, feesCents: 4500, netProfitCents: 16000, pendingDetailsCount: 1, share: 99 },
  ] },
  '/v1/analytics/timeseries': { days: 30, granularity: 'day', series: [{ day: '2026-12-28', sales: 2, revenue: 80, netSalesCents: 7000, netProfitCents: 3500 }, { day: '2026-12-29', sales: 0, revenue: 0, netSalesCents: 0, netProfitCents: 0 }] },
};
const api = () => routeFetch((call) => (answers[call.path] ? { body: answers[call.path] } : undefined));

test('without a token it writes a sample report and sample rows, and calls nothing', async () => {
  const io = fakeIo();
  const result = await run(io);
  assert.equal(io.values.SUMMARY.demo, true);
  assert.match(io.values['REPORT.html'], /sample data/i);
  assert.deepEqual([...new Set(io.rows.map((r) => r.section))], ['summary', 'marketplace', 'day']);
  assert.match(result.message, /Demo run/);
});

test('buildReport turns cents into amounts, sorts marketplaces and computes shares that add up', () => {
  const report = buildReport({ summary: answers['/v1/analytics/summary'], byPlatform: answers['/v1/analytics/by-platform'], timeseries: answers['/v1/analytics/timeseries'] }, { days: 30, tz: 'UTC', title: 'T' });
  assert.deepEqual(report.summary, { section: 'summary', label: 'Last 30 days', salesCount: 12, unitsSold: 13, revenue: 480.5, netSales: 420.5, fees: 60, netProfit: 210, share: null, pendingDetails: 1 });
  assert.deepEqual(report.marketplaces.map((m) => [m.label, m.netSales, m.share]), [['<b>ebay</b>', 300, 0.75], ['depop', 100, 0.25]]);
  assert.deepEqual(report.series[0], { section: 'day', label: '2026-12-28', salesCount: 2, unitsSold: null, revenue: 80, netSales: 70, fees: null, netProfit: 35, share: null, pendingDetails: null });
  assert.equal(buildReport({}, { days: 7, tz: 'UTC', title: 'T' }).marketplaces.length, 0); // empty answers do not crash
  assert.equal(demoData(7).timeseries.series.length, 7);
});

test('a run reads the three analytics endpoints with days and tz, writes rows and an HTML report, and no write', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, days: 30, timeZone: 'America/New_York', reportTitle: 'December <sales>' }, fetchImpl });
  const result = await run(io);
  const calls = fetchImpl.calls.filter((c) => c.path.startsWith('/v1/analytics/'));
  assert.deepEqual(calls.map((c) => c.path), ['/v1/analytics/summary', '/v1/analytics/by-platform', '/v1/analytics/timeseries']);
  assert.deepEqual(calls[0].query, { days: '30', tz: 'America/New_York' });
  assert.equal(fetchImpl.writes().length, 0);
  assert.equal(io.rows.length, 1 + 2 + 2);
  const html = io.values['REPORT.html'];
  assert.match(io.valueOptions['REPORT.html'].contentType, /^text\/html/);
  assert.ok(html.includes('December &lt;sales&gt;') && html.includes('&lt;b&gt;ebay&lt;/b&gt;')); // values are escaped
  assert.equal(html.includes('<b>ebay</b>'), false);
  assert.match(html, /1 sale\(s\) are still waiting/);
  assert.equal(io.values.SUMMARY.report, 'REPORT.html');
  assert.match(result.message, /12 sale\(s\), net sales 420.5, net profit 210/);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('reportFormat markdown writes REPORT.md', async () => {
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, reportFormat: 'markdown' }, fetchImpl: api() });
  await run(io);
  const md = io.values['REPORT.md'];
  assert.match(md, /^# Sales report/);
  assert.match(md, /\| depop \| 4 \| 100\.00 \| 15\.00 \| 50\.00 \| 25% \|/);
  assert.equal(io.values['REPORT.html'], undefined);
});

test('bad input, a missing scope and an API error are reported clearly', async () => {
  assert.throws(() => readOptions({ days: 400 }), /"days" must be a whole number, between 1 and 365/);
  assert.throws(() => readOptions({ timeZone: 'Mars/Olympus' }), /IANA time zone/);
  assert.throws(() => readOptions({ reportFormat: 'pdf' }), /Unknown reportFormat/);
  const noScope = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl: fakeFetch({ body: { userId: 'u', scopes: ['orders:read'] } }) });
  await assert.rejects(run(noScope), /lacks the "analytics:read" scope/);
  const refused = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl: fakeFetch({ body: { scopes: ['*'] } }, { status: 400, body: { error: { code: 'invalid_tz', message: 'Unknown time zone' } } }) });
  await assert.rejects(run(refused), (err) => err.code === 'invalid_tz');
});
