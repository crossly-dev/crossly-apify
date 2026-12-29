import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEMO_ROWS, orderRow, readOptions, run, saleRow } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const sale = (i, day, extra = {}) => ({ id: `s-${i}`, detectedAt: `2026-12-${String(day).padStart(2, '0')}T10:00:00.000Z`, platform: 'ebay', salePrice: '20.00', platformFee: '2.50', netProfit: '10.00', costOfGoods: '5.00', detailsPending: false, ...extra });
const order = (i, day, extra = {}) => ({ id: `o-${i}`, createdAt: `2026-12-${String(day).padStart(2, '0')}T10:00:00.000Z`, platform: 'ebay', status: 'shipped', quantity: 1, salePrice: 20, platformFee: 2.5, labelCost: '4.00', buyerUsername: 'buyer_1', detailsPending: false, ...extra });
const api = ({ sales = [], orders = [], scopes = ['sales:read', 'orders:read'] } = {}) =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes } };
    if (call.path === '/v1/sales') return pageOf(sales, call, { totals: false });
    if (call.path === '/v1/orders') return pageOf(orders, call, { totals: false });
    return undefined;
  });

test('without a token it writes demo rows and calls nothing', async () => {
  const io = fakeIo();
  await run(io);
  assert.deepEqual(io.rows, DEMO_ROWS);
  assert.deepEqual(Object.keys(DEMO_ROWS[0]), Object.keys(DEMO_ROWS[1])); // sales and orders share one set of columns
});

test('rows: money becomes numbers, the buyer is left out unless asked for', () => {
  const s = saleRow(sale(1, 5, { cancelledAt: '2026-12-06T00:00:00Z' }));
  assert.deepEqual([s.recordType, s.salePrice, s.platformFee, s.netProfit, s.status], ['sale', 20, 2.5, 10, 'cancelled']);
  assert.equal(orderRow(order(1, 5)).buyerUsername, null);
  const o = orderRow(order(1, 5), { includeBuyer: true });
  assert.deepEqual([o.recordType, o.shippingCost, o.buyerUsername, o.netProfit], ['order', 4, 'buyer_1', null]);
});

test('the date range defaults to the last 30 days; a bare "to" date covers the whole day', () => {
  const now = Date.parse('2026-12-29T12:00:00Z');
  assert.equal(readOptions({}, now).from, '2026-11-29T12:00:00.000Z');
  const o = readOptions({ from: '2026-12-01', to: '2026-12-10' }, now);
  assert.deepEqual([o.from, o.to], ['2026-12-01T00:00:00.000Z', '2026-12-10T23:59:59.999Z']);
  assert.throws(() => readOptions({ from: '2026-12-10', to: '2026-12-01' }), /"to" is earlier than "from"/);
  assert.throws(() => readOptions({ records: 'everything' }), /Unknown records/);
  assert.throws(() => readOptions({ daysBack: 0 }), /"daysBack" must be a whole number/);
});

test('sales: every page is read, the range is applied, totals skip cancelled rows, nothing is written', async () => {
  const sales = [
    ...Array.from({ length: 110 }, (_, i) => sale(i, 20)),
    sale('late', 28), // after `to`
    sale('cancelled', 15, { cancelledAt: '2026-12-16T00:00:00Z' }),
  ];
  const fetchImpl = api({ sales });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, from: '2026-12-01', to: '2026-12-25', platform: 'ebay' }, fetchImpl });
  const result = await run(io);
  assert.equal(io.rows.length, 111);
  const lists = fetchImpl.calls.filter((c) => c.path === '/v1/sales');
  assert.deepEqual(lists.map((c) => c.query.page), ['1', '2']);
  assert.deepEqual(lists[0].query, { since: '2026-12-01T00:00:00.000Z', platform: 'ebay', page: '1', limit: '100' });
  assert.equal(fetchImpl.calls.some((c) => c.path === '/v1/orders'), false);
  assert.deepEqual(io.values.SUMMARY.totals.sale, { count: 111, cancelled: 1, salePrice: 2200, platformFee: 275, shippingCharged: 0, shippingCost: 0, costOfGoods: 550, refunded: 0, netProfit: 1100 });
  assert.equal(fetchImpl.writes().length, 0);
  assert.match(result.message, /Exported 111 sales from 2026-12-01 to 2026-12-25/);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('both: orders are filtered on their creation date and maxItems caps the whole export', async () => {
  const fetchImpl = api({ sales: [sale(1, 20), sale(2, 21)], orders: [order(1, 22), order('old', 1, { createdAt: '2026-10-01T00:00:00.000Z' }), order(2, 23)] });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, records: 'both', from: '2026-12-01', orderStatus: 'shipped', maxItems: 3 }, fetchImpl });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.id), ['s-1', 's-2', 'o-1']);
  const orders = fetchImpl.calls.find((c) => c.path === '/v1/orders');
  assert.deepEqual([orders.query.updatedSince, orders.query.status], ['2026-12-01T00:00:00.000Z', 'shipped']);
});

test('a token without the needed scope is refused before anything is read', async () => {
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, records: 'both' }, fetchImpl: api({ scopes: ['sales:read'] }) });
  await assert.rejects(run(io), /lacks the "orders:read" scope/);
});
