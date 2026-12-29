import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEMO_ROWS, rollUpWeeks, run, weekStart } from '../src/run.js';
import { TEST_TOKEN, fakeIo, routeFetch } from '../src/shared/testing.js';

const point = (day, sales, cents, profit) => ({ day, sales, revenue: cents / 100, netSalesCents: cents, netProfitCents: profit });

const answer = (series, granularity = 'day') => (call) =>
  call.path === '/v1/me' ? { body: { userId: 'u1', scopes: ['analytics:read'] } } : { body: { days: series.length, granularity, series } };

test('without a token it writes demo rows and calls nothing', async () => {
  const io = fakeIo();
  const result = await run(io);
  assert.equal(io.rows.length, DEMO_ROWS.length);
  assert.match(result.message, /Demo run/);
});

test('weeks start on Monday', () => {
  assert.equal(weekStart('2026-12-21'), '2026-12-21');
  assert.equal(weekStart('2026-12-27'), '2026-12-21');
  assert.equal(weekStart('2026-12-28T10:00:00Z'), '2026-12-28');
  assert.throws(() => weekStart('nope'), /cannot read/);
});

test('exports one row per day with a running total, and never writes', async () => {
  const series = [point('2026-12-27', 2, 10000, 4000), point('2026-12-28', 0, 0, 0), point('2026-12-29', 1, 2550, null)];
  const fetchImpl = routeFetch(answer(series));
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, days: 3, timezone: 'UTC' }, fetchImpl });
  const result = await run(io);
  assert.equal(io.rows.length, 3);
  assert.deepEqual(io.rows.map((r) => r.revenue), [100, 0, 25.5]);
  assert.deepEqual(io.rows.map((r) => r.cumulativeRevenue), [100, 100, 125.5]);
  assert.equal(io.rows[0].avgSalePrice, 50);
  assert.equal(io.rows[1].avgSalePrice, null);
  assert.equal(io.rows[2].netProfit, null);
  assert.equal(io.values.SUMMARY.units, 3);
  assert.deepEqual(io.values.SUMMARY.bestPeriod, { periodStart: '2026-12-27', revenue: 100 });
  const call = fetchImpl.calls.find((c) => c.path === '/v1/analytics/timeseries');
  assert.equal(call.query.days, '3');
  assert.equal(call.query.tz, 'UTC');
  assert.equal(fetchImpl.writes().length, 0);
  assert.match(result.message, /3 day bucket/);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('granularity week rolls days up from Monday', async () => {
  const series = [
    point('2026-12-20', 1, 1000, 100), // Sunday: belongs to the week of 12-14
    point('2026-12-21', 2, 2000, 200),
    point('2026-12-27', 1, 3000, 300),
    point('2026-12-28', 4, 4000, null),
  ];
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, granularity: 'week', days: 10 }, fetchImpl: routeFetch(answer(series)) });
  await run(io);
  assert.deepEqual(io.rows.map((r) => [r.periodStart, r.granularity, r.units, r.revenue, r.netProfit]), [
    ['2026-12-14', 'week', 1, 10, 1],
    ['2026-12-21', 'week', 3, 50, 5],
    ['2026-12-28', 'week', 4, 40, null],
  ]);
  assert.equal(rollUpWeeks([]).length, 0);
});

test('when Crossly answers coarser buckets than asked, the rows say so', async () => {
  const series = [point('2026-10-01', 5, 25000, 9000), point('2026-11-01', 6, 30000, 11000)];
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, days: 730 }, fetchImpl: routeFetch(answer(series, 'month')) });
  await run(io);
  assert.equal(io.rows[0].granularity, 'month');
  assert.match(io.rows[0].note, /month buckets/);
  assert.match(io.values.SUMMARY.note, /fewer days/);
});

test('an empty window still writes a summary', async () => {
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl: routeFetch(answer([])) });
  await run(io);
  assert.equal(io.rows.length, 0);
  assert.equal(io.values.SUMMARY.periods, 0);
});

test('a token without the analytics scope is refused', async () => {
  const fetchImpl = routeFetch(() => ({ body: { userId: 'u1', scopes: ['inventory:read'] } }));
  await assert.rejects(run(fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl })), /analytics:read/);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { days: 0 } })), /"days" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { days: 5000 } })), /"days" must be a whole number, between 1 and 730/);
  await assert.rejects(run(fakeIo({ input: { granularity: 'month' } })), /Unknown granularity "month"/);
  await assert.rejects(run(fakeIo({ input: { timezone: 5 } })), /"timezone" must be text/);
});
