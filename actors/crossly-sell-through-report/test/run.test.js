import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEMO_ROWS, run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, routeFetch } from '../src/shared/testing.js';

const period = { from: '2026-09-30', to: '2026-12-29', tz: 'UTC', granularity: 'week' };
const seg = (key, rate, n, extra = {}) => ({
  key, label: key, listedCount: n, activeCount: 3, unitsSold: Math.round(n * (rate ?? 0)),
  sellThrough: { window: {}, maturityDays: 60, rate, sold: 1, n, immature: 2, delta: {} },
  medianDaysToSell: 14, netSalesCents: 25000, netProfitCents: 9000, marginRate: 0.36, lowSample: false, ...extra,
});
const route = (call) => {
  if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['analytics:read'] } };
  if (call.path === '/v1/analytics/marketplaces') {
    return { body: { data: { period, health: {}, rows: [{ platform: 'ebay', connected: true, activeListings: 20, staleListings: 1, feesCents: 0, metrics: { unitsSold: { value: 9 }, sellThroughRate: { value: 0.4, n: 30 }, medianDaysToSell: { value: 11 }, netSales: { value: 50000 }, marginRate: { value: 0.3 } } }] } } };
  }
  if (call.query.dim === 'category') {
    return { body: { data: { period, dim: 'category', rows: [seg('Shoes', 0.5, 20), seg('Hats', 0.1, 2, { lowSample: true })], other: seg('x', 0.2, 40) } } };
  }
  return { body: { data: { period, dim: call.query.dim, rows: [seg('Nike', 0.25, 8)], other: null } } };
};

test('without a token it writes demo rows and calls nothing', async () => {
  const io = fakeIo();
  await run(io);
  assert.equal(io.rows.length, DEMO_ROWS.length);
});

test('reads marketplaces and segments, converts units and keeps the roll-up row', async () => {
  const fetchImpl = routeFetch(route);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, groupBy: ['marketplace', 'category', 'brand'], range: '1y', minSample: 5 }, fetchImpl });
  const result = await run(io);
  const by = (d) => io.rows.filter((r) => r.dimension === d);
  assert.equal(by('marketplace')[0].sellThroughPct, 40);
  assert.equal(by('marketplace')[0].cohortSize, 30);
  assert.equal(by('category').length, 3);
  assert.equal(by('category')[0].sellThroughPct, 50);
  assert.equal(by('category')[0].netSales, 250);
  assert.equal(by('category')[0].marginPct, 36);
  assert.equal(by('category')[1].lowSample, true);
  assert.equal(by('category')[2].key, 'other');
  assert.equal(by('brand')[0].medianDaysToSell, 14);
  const seq = fetchImpl.calls.find((c) => c.query.dim === 'category');
  assert.equal(seq.query.range, '1y');
  assert.equal(seq.query.minN, '5');
  assert.equal(seq.query.sort, 'sellThrough');
  assert.equal(seq.query.compare, 'none');
  assert.equal(fetchImpl.writes().length, 0);
  assert.equal(io.values.SUMMARY.lowSampleRows, 1);
  assert.match(result.message, /marketplace, category, brand/);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('dropLowSample leaves out thin groups; a custom range sends its dates', async () => {
  const fetchImpl = routeFetch(route);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, groupBy: 'category', dropLowSample: true, range: 'custom', from: '2026-10-01', to: '2026-11-30' }, fetchImpl });
  await run(io);
  assert.equal(io.rows.some((r) => r.lowSample), false);
  assert.equal(io.values.SUMMARY.droppedLowSample, 1);
  const call = fetchImpl.calls.find((c) => c.query.dim === 'category');
  assert.equal(call.query.from, '2026-10-01');
  assert.equal(call.query.to, '2026-11-30');
});

test('a group with no sell-through yet has null, not zero', async () => {
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, groupBy: ['brand'] }, fetchImpl: routeFetch((c) => (c.path === '/v1/me' ? route(c) : { body: { data: { period, rows: [seg('New', null, 0)], other: null } } })) });
  await run(io);
  assert.equal(io.rows[0].sellThroughPct, null);
});

test('a token without the analytics scope is refused', async () => {
  const fetchImpl = routeFetch(() => ({ body: { userId: 'u1', scopes: ['orders:read'] } }));
  await assert.rejects(run(fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl })), /analytics:read/);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { groupBy: ['colour'] } })), /Unknown groupBy "colour"/);
  await assert.rejects(run(fakeIo({ input: { range: 'week' } })), /Unknown range "week"/);
  await assert.rejects(run(fakeIo({ input: { range: 'custom' } })), /needs both "from" and "to"/);
  await assert.rejects(run(fakeIo({ input: { minSample: 0 } })), /"minSample" must be a whole number/);
});
