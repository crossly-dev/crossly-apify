import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEMO_ROWS, groupSales, rank, run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, routeFetch } from '../src/shared/testing.js';

const sale = (i, extra = {}) => ({
  saleId: `s${i}`, platform: 'ebay', itemTitle: `Item ${i}`, itemBrand: null, itemSku: `sku-${i}`, inventoryItemId: `inv-${i}`,
  detailsPending: false, salePrice: 10 + i, costOfGoods: 5, netProfit: i, daysToSell: 30 - i,
  detectedAt: new Date(Date.parse('2026-12-28T00:00:00Z') - i * 86_400_000).toISOString(), ...extra,
});
const route = (all) => (call) => {
  if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['analytics:read'] } };
  const page = Number(call.query.page);
  const limit = Number(call.query.limit);
  return { body: { items: all.slice((page - 1) * limit, page * limit), total: all.length, page, limit } };
};

test('without a token it writes demo rows and calls nothing', async () => {
  const io = fakeIo();
  await run(io);
  assert.equal(io.rows.length, DEMO_ROWS.length);
  assert.equal(io.values.SUMMARY.demo, true);
});

test('adds up the sales of one item', () => {
  const [g] = groupSales([sale(1, { inventoryItemId: 'x', salePrice: 20, netProfit: 8, daysToSell: 4 }), sale(2, { inventoryItemId: 'x', salePrice: 30, netProfit: 12, daysToSell: 8, platform: 'mercari', costOfGoods: null })]);
  assert.equal(g.unitsSold, 2);
  assert.equal(g.revenue, 50);
  assert.equal(g.netProfit, 20);
  assert.equal(g.marginPct, 40);
  assert.equal(g.avgDaysToSell, 6);
  assert.equal(g.costKnown, false);
  assert.deepEqual(g.platforms, ['ebay', 'mercari']);
});

test('ranks best and worst per lens; speed prefers fewer days; margin skips unknown cost', async () => {
  const all = [sale(1), sale(2), sale(3, { costOfGoods: null, netProfit: 100 }), sale(4)];
  const fetchImpl = routeFetch(route(all));
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, topN: 2 }, fetchImpl });
  await run(io);
  const pick = (lens, side) => io.rows.filter((r) => r.lens === lens && r.side === side).map((r) => r.title);
  assert.deepEqual(pick('revenue', 'best'), ['Item 4', 'Item 3']);
  assert.deepEqual(pick('revenue', 'worst'), ['Item 1', 'Item 2']);
  assert.deepEqual(pick('speed', 'best'), ['Item 4', 'Item 3']);
  assert.deepEqual(pick('speed', 'worst'), ['Item 1', 'Item 2']);
  assert.equal(pick('margin', 'best').includes('Item 3'), false);
  assert.equal(io.values.SUMMARY.itemsWithoutCost, 1);
  assert.equal(fetchImpl.writes().length, 0);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('sides picks one side only, and ties are stable', () => {
  const items = ['b', 'a', 'c'].map((k) => ({ itemKey: k, revenue: 10, marginPct: 1, avgDaysToSell: 3, costKnown: true }));
  assert.deepEqual(rank(items, 'revenue', 'best', 5).map((r) => r.itemKey), ['a', 'b', 'c']);
  assert.equal(rank(items, 'revenue', 'best', 2).length, 2);
});

test('the window and the sales limit stop the walk; pending sales are skipped', async () => {
  const all = Array.from({ length: 250 }, (_, i) => sale(i + 1, i === 3 ? { detailsPending: true, salePrice: null } : {}));
  const windowed = fakeIo({ input: { crosslyToken: TEST_TOKEN, since: '2026-12-20' }, fetchImpl: routeFetch(route(all)) });
  await run(windowed);
  assert.equal(windowed.values.SUMMARY.salesRead, 7); // 8 sales from 12-27 down to 12-20, minus one pending
  assert.equal(windowed.values.SUMMARY.skippedPendingDetails, 1);

  const limited = fakeIo({ input: { crosslyToken: TEST_TOKEN, daysBack: 365, maxSales: 120 }, fetchImpl: routeFetch(route(all)) });
  const result = await run(limited);
  assert.equal(limited.values.SUMMARY.truncated, true);
  assert.match(result.message, /sales limit/);
});

test('a token without the analytics scope is refused', async () => {
  const fetchImpl = routeFetch(() => ({ body: { userId: 'u1', scopes: ['orders:read'] } }));
  await assert.rejects(run(fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl })), /analytics:read/);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { topN: 0 } })), /"topN" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { sides: 'middle' } })), /Unknown sides "middle"/);
  await assert.rejects(run(fakeIo({ input: { maxSales: 'many' } })), /"maxSales" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { since: 'x' } })), /"since" must be a date/);
});
