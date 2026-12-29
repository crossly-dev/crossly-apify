import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEMO_ROWS, run, toRow } from '../src/run.js';
import { TEST_TOKEN, fakeIo, routeFetch } from '../src/shared/testing.js';

const me = { body: { userId: 'u1', scopes: ['analytics:read'] } };

const sale = (i, extra = {}) => ({
  saleId: `s${i}`,
  platform: 'ebay',
  platformOrderId: `o${i}`,
  itemTitle: `Item ${i}`,
  itemBrand: 'Brand',
  itemSku: `sku-${i}`,
  inventoryItemId: `inv-${i}`,
  detailsPending: false,
  salePrice: 50,
  platformFee: 6,
  shippingCost: 8,
  costOfGoods: 10,
  netProfit: 26,
  marginPct: 52,
  daysToSell: i,
  detectedAt: new Date(Date.parse('2026-12-28T00:00:00Z') - i * 86_400_000).toISOString(),
  ...extra,
});

// The items endpoint answers { items, total, page, limit } and has no page count.
const itemsRoute = (all) => (call) => {
  if (call.path === '/v1/me') return me;
  const page = Number(call.query.page);
  const limit = Number(call.query.limit);
  return { body: { items: all.slice((page - 1) * limit, page * limit), total: all.length, page, limit } };
};

test('without a token it writes demo rows and calls nothing', async () => {
  const io = fakeIo();
  const result = await run(io);
  assert.equal(io.rows.length, DEMO_ROWS.length);
  assert.equal(io.values.SUMMARY.demo, true);
  assert.match(result.message, /Demo run/);
});

test('reads every page, newest first, and never shows the token', async () => {
  const all = Array.from({ length: 230 }, (_, i) => sale(i));
  const fetchImpl = routeFetch(itemsRoute(all));
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl });
  const result = await run(io);
  assert.equal(io.rows.length, 230);
  assert.deepEqual(Object.keys(io.rows[0]), Object.keys(toRow(sale(0))));
  const itemCalls = fetchImpl.calls.filter((c) => c.path === '/v1/analytics/items');
  assert.equal(itemCalls.length, 3);
  assert.equal(itemCalls[0].query.sortBy, 'detectedAt');
  assert.equal(itemCalls[0].query.sortOrder, 'desc');
  assert.equal(fetchImpl.writes().length, 0);
  assert.equal(io.values.SUMMARY.netProfit, 230 * 26);
  assert.match(result.message, /230 sold item/);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('maxItems stops the walk', async () => {
  const all = Array.from({ length: 300 }, (_, i) => sale(i));
  const fetchImpl = routeFetch(itemsRoute(all));
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, maxItems: 120 }, fetchImpl });
  await run(io);
  assert.equal(io.rows.length, 120);
  assert.equal(fetchImpl.calls.filter((c) => c.path === '/v1/analytics/items').length, 2);
});

test('the window stops the walk at the first older sale', async () => {
  const all = Array.from({ length: 50 }, (_, i) => sale(i));
  const fetchImpl = routeFetch(itemsRoute(all));
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, since: '2026-12-20' }, fetchImpl });
  await run(io);
  // sales 0..8 days before 2026-12-28 are on or after 2026-12-20
  assert.equal(io.rows.length, 9);
});

test('pending sales are skipped unless asked for, and platform and sort apply', async () => {
  const all = [
    sale(1, { platform: 'mercari', netProfit: 5, salePrice: 20, marginPct: 25 }),
    sale(2, { detailsPending: true, salePrice: null, netProfit: null, marginPct: null }),
    sale(3, { netProfit: 40, marginPct: 80 }),
    sale(4, { costOfGoods: null }),
  ];
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, sortBy: 'netProfit' }, fetchImpl: routeFetch(itemsRoute(all)) });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.saleId), ['s3', 's4', 's1']);
  assert.equal(io.values.SUMMARY.skippedPendingDetails, 1);
  assert.equal(io.values.SUMMARY.itemsWithoutCost, 1);

  const withPending = fakeIo({ input: { crosslyToken: TEST_TOKEN, includePending: true }, fetchImpl: routeFetch(itemsRoute(all)) });
  await run(withPending);
  assert.equal(withPending.rows.length, 4);

  const onePlatform = fakeIo({ input: { crosslyToken: TEST_TOKEN, platforms: ['Mercari'] }, fetchImpl: routeFetch(itemsRoute(all)) });
  await run(onePlatform);
  assert.deepEqual(onePlatform.rows.map((r) => r.saleId), ['s1']);
});

test('a token without the analytics scope is refused', async () => {
  const fetchImpl = routeFetch(() => ({ body: { userId: 'u1', scopes: ['inventory:read'] } }));
  await assert.rejects(run(fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl })), /analytics:read/);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { maxItems: -1 } })), /"maxItems" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { sortBy: 'colour' } })), /Unknown sortBy "colour"/);
  await assert.rejects(run(fakeIo({ input: { since: 'last week' } })), /"since" must be a date/);
  await assert.rejects(run(fakeIo({ input: { daysBack: 0 } })), /"daysBack" must be a whole number/);
});
