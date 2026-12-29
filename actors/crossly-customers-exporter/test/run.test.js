import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const me = { body: { userId: 'u1', scopes: ['*'] } };
const customer = (i, extra = {}) => ({ normalizedHandle: `buyer_${i}`, platforms: ['ebay'], totalOrders: i % 5, totalSpent: i * 10, displayName: 'Real Name Person', avatarUrl: 'https://x/a.png', bestRating: { value: 4.8, count: 10, platform: 'ebay' }, ...extra });
const DETAIL = {
  normalizedHandle: 'buyer_1',
  contact: { email: 'real@example.com', name: 'Real Name', phone: '+15555550123', address: { line1: '1 Secret Street', city: 'Town' } },
  stats: { totalOrders: 3, totalSpent: 90, avgOrderValue: 30, firstOrderAt: '2026-01-01T00:00:00Z', lastOrderAt: '2026-12-01T00:00:00Z', daysSinceLastOrder: 28, platformsCount: 1, cancelledCount: 0, returnsCount: 1, disputesCount: 0, messagesCount: 4, offersCount: 2, repeatBuyer: true },
  orders: [{ id: 'o1', buyerUsername: 'buyer_1' }],
};
const api = (all) =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return me;
    if (call.path === '/v1/customers') return pageOf(all, call);
    if (call.path.startsWith('/v1/customers/')) return { body: DETAIL };
    return undefined;
  });

test('without a token it writes demo rows and calls nothing', async () => {
  const io = fakeIo();
  const result = await run(io);
  assert.ok(io.rows.length > 0);
  assert.equal(io.values.SUMMARY.demo, true);
  assert.match(result.message, /Demo run/);
});

test('reads every page and outputs only handle, platforms and numbers: no name, contact or avatar', async () => {
  const all = Array.from({ length: 230 }, (_, i) => customer(i));
  const fetchImpl = api(all);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl });
  const result = await run(io);
  assert.equal(io.rows.length, 230);
  assert.equal(fetchImpl.calls.filter((c) => c.path === '/v1/customers').length, 3);
  assert.equal(fetchImpl.writes().length, 0);
  assert.deepEqual(Object.keys(io.rows[3]).sort(), ['cancelledCount', 'daysSinceLastOrder', 'firstOrderAt', 'handle', 'lastOrderAt', 'offersCount', 'platforms', 'ratingCount', 'ratingPlatform', 'ratingValue', 'repeatBuyer', 'returnsCount', 'avgOrderValue', 'totalOrders', 'totalSpent'].sort());
  assert.match(result.message, /230 customer/);
  const text = io.everything();
  for (const secret of [TEST_TOKEN, 'Real Name', 'x/a.png']) assert.equal(text.includes(secret), false);
});

test('order stats are added from the detail call, and its contact block never reaches the output', async () => {
  const fetchImpl = api([customer(1), customer(2)]);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, includeOrderStats: true, maxStatsLookups: 1 }, fetchImpl });
  await run(io);
  assert.equal(fetchImpl.calls.filter((c) => c.path.startsWith('/v1/customers/')).length, 1);
  assert.equal(io.rows[0].repeatBuyer, true);
  assert.equal(io.rows[0].lastOrderAt, '2026-12-01T00:00:00Z');
  assert.equal(io.rows[1].repeatBuyer, null);
  const text = io.everything();
  for (const secret of ['real@example.com', '+15555550123', 'Secret Street', 'Real Name']) assert.equal(text.includes(secret), false);
});

test('minOrders, minTotalSpent and maxItems apply', async () => {
  const all = [customer(1), customer(7), customer(9), customer(14)];
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, minOrders: 2, minTotalSpent: 80 }, fetchImpl: api(all) });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.handle), ['buyer_9', 'buyer_14']);
  const capped = fakeIo({ input: { crosslyToken: TEST_TOKEN, maxItems: 1 }, fetchImpl: api(all) });
  await run(capped);
  assert.equal(capped.rows.length, 1);
});

test('a token without the customers scope is refused', async () => {
  const fetchImpl = routeFetch((call) => (call.path === '/v1/me' ? { body: { userId: 'u1', scopes: ['inventory:read'] } } : undefined));
  await assert.rejects(run(fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl })), /customers:read/);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { maxItems: -1 } })), /"maxItems" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { minOrders: 'x' } })), /"minOrders"/);
  await assert.rejects(run(fakeIo({ input: { minTotalSpent: -5 } })), /"minTotalSpent"/);
  await assert.rejects(run(fakeIo({ input: { includeOrderStats: 'yes' } })), /"includeOrderStats" must be true or false/);
});
