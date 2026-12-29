import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEMO_ROWS, monthRow, run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, routeFetch } from '../src/shared/testing.js';

const books = {
  year: 2026,
  tz: 'UTC',
  monthlyPL: [
    { month: 1, revenue: 1000, cogs: 300, platformFees: 130, shippingCosts: 90, otherExpenses: 0, netProfit: 480 },
    { month: 2, revenue: 0, cogs: 0, platformFees: 0, shippingCosts: 0, otherExpenses: 0, netProfit: 0 },
  ],
  annualTotals: { grossSales: 1100, refunds: 100, revenue: 1000, cogs: 300, platformFees: 130, shippingCosts: 90, mileage: 0, otherExpenses: 0, netProfit: 480 },
  platformBreakdown: [
    { platform: 'ebay', revenue: 700, count: 12, platformFees: 91, netProfit: 300, refunds: 50, taxCollected: 5 },
    { platform: 'mercari', revenue: 400, count: 8, platformFees: 39, netProfit: 180, refunds: 50, taxCollected: 0 },
  ],
  pendingDetailsCount: 2,
  tz: 'UTC',
};
const answer = (body = books) => (call) => (call.path === '/v1/me' ? { body: { userId: 'u1', scopes: ['analytics:read'] } } : { body });

test('without a token it writes demo rows and calls nothing', async () => {
  const io = fakeIo();
  const result = await run(io);
  assert.equal(io.rows.length, DEMO_ROWS.length);
  assert.match(result.message, /Demo run/);
});

test('writes month, marketplace and year rows with rates, and never writes', async () => {
  const fetchImpl = routeFetch(answer());
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, year: 2026 }, fetchImpl });
  const result = await run(io);
  assert.deepEqual(io.rows.map((r) => r.rowType), ['month', 'month', 'platform', 'platform', 'year']);
  const jan = io.rows[0];
  assert.equal(jan.period, '2026-01');
  assert.equal(jan.label, 'January');
  assert.equal(jan.feesAndShipping, 220);
  assert.equal(jan.feeRatePct, 13);
  assert.equal(jan.feesAndShippingPct, 22);
  assert.equal(io.rows[1].feeRatePct, null, 'no revenue means no rate');
  assert.equal(io.rows[2].platform, 'ebay');
  assert.equal(io.rows[2].sales, 12);
  assert.equal(io.rows[4].refunds, 100);
  assert.equal(io.values.SUMMARY.feesAndShipping, 220);
  assert.equal(io.values.SUMMARY.salesAwaitingDetails, 2);
  assert.equal(fetchImpl.calls.find((c) => c.path === '/v1/analytics/bookkeeping').query.year, '2026');
  assert.equal(fetchImpl.writes().length, 0);
  assert.match(result.message, /2026: 220/);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('groupBy limits the rows, and the year defaults to the current one', async () => {
  const fetchImpl = routeFetch(answer());
  const byMonth = fakeIo({ input: { crosslyToken: TEST_TOKEN, groupBy: 'month' }, fetchImpl });
  await run(byMonth);
  assert.deepEqual(byMonth.rows.map((r) => r.rowType), ['month', 'month', 'year']);
  assert.equal(fetchImpl.calls.find((c) => c.path === '/v1/analytics/bookkeeping').query.year, '2026');

  const byPlatform = fakeIo({ input: { crosslyToken: TEST_TOKEN, groupBy: 'platform' }, fetchImpl: routeFetch(answer()) });
  await run(byPlatform);
  assert.deepEqual(byPlatform.rows.map((r) => r.rowType), ['platform', 'platform', 'year']);
});

test('an empty year still writes the total row', async () => {
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl: routeFetch(answer({ year: 2026, monthlyPL: [], annualTotals: {}, platformBreakdown: [], pendingDetailsCount: 0, tz: 'UTC' })) });
  await run(io);
  assert.equal(io.rows.length, 1);
  assert.equal(io.rows[0].rowType, 'year');
  assert.equal(io.rows[0].feesAndShipping, null);
});

test('an unexpected month is a clear error', () => {
  assert.throws(() => monthRow(2026, { month: 13 }), /unexpected month/);
});

test('a token without the analytics scope is refused', async () => {
  const fetchImpl = routeFetch(() => ({ body: { userId: 'u1', scopes: ['orders:read'] } }));
  await assert.rejects(run(fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl })), /analytics:read/);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { year: 1999 } })), /"year" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { year: 'last' } })), /"year" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { groupBy: 'week' } })), /Unknown groupBy "week"/);
});
