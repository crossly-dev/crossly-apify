import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEMO_ROWS, reportHtml, run, toRow } from '../src/run.js';
import { TEST_TOKEN, fakeIo, routeFetch } from '../src/shared/testing.js';

const metric = (value, n) => ({ value, n, delta: { state: 'none' } });
const apiRow = (platform, cents, units, extra = {}) => ({
  platform,
  connected: true,
  activeListings: 10,
  staleListings: 2,
  feesCents: Math.round(cents * 0.13),
  viewsSemantics: 'none',
  metrics: {
    netSales: metric(cents),
    netProfit: metric(Math.round(cents * 0.4)),
    unitsSold: metric(units),
    asp: metric(Math.round(cents / Math.max(units, 1))),
    takeRate: metric(0.13),
    marginRate: metric(0.4),
    sellThroughRate: { value: 0.25, n: 20, delta: {} },
    medianDaysToSell: metric(11),
    cancelRate: metric(0.02),
    returnRate: metric(null),
    shippingSubsidy: metric(150),
  },
  ...extra,
});
const period = { from: '2026-11-30', to: '2026-12-29', tz: 'UTC', granularity: 'day' };
const answer = (rows) => (call) =>
  call.path === '/v1/me' ? { body: { userId: 'u1', scopes: ['analytics:read'] } } : { body: { data: { period, rows, headToHead: null, health: {}, insights: [], returnReasons: [] } } };

test('without a token it writes demo rows and a report and calls nothing', async () => {
  const io = fakeIo();
  const result = await run(io);
  assert.equal(io.rows.length, DEMO_ROWS.length);
  assert.match(io.values.REPORT, /<table>/);
  assert.equal(io.values.SUMMARY.demo, true);
  assert.match(result.message, /Demo run/);
});

test('converts cents and fractions, shares revenue, and writes the HTML report', async () => {
  const fetchImpl = routeFetch(answer([apiRow('ebay', 150000, 30), apiRow('mercari', 50000, 10), apiRow('depop', 0, 0, { activeListings: 0 })]));
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, range: '90d' }, fetchImpl });
  const result = await run(io);
  assert.equal(io.rows.length, 2);
  assert.equal(io.rows[0].revenue, 1500);
  assert.equal(io.rows[0].avgSalePrice, 50);
  assert.equal(io.rows[0].revenueSharePct, 75);
  assert.equal(io.rows[0].marginPct, 40);
  assert.equal(io.rows[0].sellThroughPct, 25);
  assert.equal(io.rows[0].returnRatePct, null);
  assert.equal(io.values.SUMMARY.revenue, 2000);
  assert.equal(io.values.SUMMARY.bestByRevenue, 'ebay');
  assert.match(io.valueOptions.REPORT.contentType, /text\/html/);
  const call = fetchImpl.calls.find((c) => c.path === '/v1/analytics/marketplaces');
  assert.equal(call.query.range, '90d');
  assert.equal(call.query.compare, 'none');
  assert.equal(call.query.from, undefined);
  assert.equal(fetchImpl.writes().length, 0);
  assert.match(result.message, /2 marketplace/);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('includeEmpty keeps marketplaces with no activity; a custom range sends its dates', async () => {
  const fetchImpl = routeFetch(answer([apiRow('depop', 0, 0, { activeListings: 0 })]));
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, range: 'custom', from: '2026-11-01', to: '2026-11-30', includeEmpty: true, platforms: ['Depop', 'ebay'] }, fetchImpl });
  await run(io);
  assert.equal(io.rows.length, 1);
  const call = fetchImpl.calls.find((c) => c.path === '/v1/analytics/marketplaces');
  assert.equal(call.query.from, '2026-11-01');
  assert.equal(call.query.to, '2026-11-30');
  assert.equal(call.query.platforms, 'depop,ebay');
});

test('an empty account writes no rows and still a summary', async () => {
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl: routeFetch(answer([])) });
  const result = await run(io);
  assert.equal(io.rows.length, 0);
  assert.equal(io.values.SUMMARY.marketplaces, 0);
  assert.match(result.message, /0 marketplace/);
});

test('the report escapes text', () => {
  const html = reportHtml([{ ...toRow(apiRow('<b>x</b>', 100, 1), period, 1) }], period);
  assert.equal(html.includes('<b>x</b>'), false);
  assert.match(html, /&lt;b&gt;x&lt;\/b&gt;/);
});

test('a token without the analytics scope is refused', async () => {
  const fetchImpl = routeFetch(() => ({ body: { userId: 'u1', scopes: ['orders:read'] } }));
  await assert.rejects(run(fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl })), /analytics:read/);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { range: 'forever' } })), /Unknown range "forever"/);
  await assert.rejects(run(fakeIo({ input: { range: 'custom', from: '2026-11-01' } })), /"range" custom needs both "from" and "to"/);
  await assert.rejects(run(fakeIo({ input: { from: '2026-12-01', to: '2026-11-01' } })), /"from" must not be after "to"/);
  await assert.rejects(run(fakeIo({ input: { from: 'soon' } })), /"from" must be a date/);
  await assert.rejects(run(fakeIo({ input: { includeEmpty: 'yes' } })), /"includeEmpty" must be true or false/);
});
