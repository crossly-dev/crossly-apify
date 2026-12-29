import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run, scrub, toBackupRow } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const me = { body: { userId: 'u1', subscriptionTier: 'pro', scopes: ['*'] } };
const inventory = Array.from({ length: 130 }, (_, i) => ({ id: `inv-${i}`, userId: 'u1', defaultTitle: `Item ${i}`, updatedAt: '2026-12-01T00:00:00Z' }));
const listings = [{ id: 'lst-1', userId: 'u1', title: 'A jacket', price: '40.00', updatedAt: '2026-12-02T00:00:00Z' }];
const order = {
  id: 'ord-1', userId: 'u1', platform: 'ebay', salePrice: 40, platformFee: 5, trackingNumber: '9400',
  buyerEmail: 'jane@example.com', buyerUsername: 'jane_doe', buyerAddress: { name: 'Jane Doe', line1: '1 Main St', city: 'Town', state: 'CA', zip: '90210', country: 'US', phone: '555-0100' },
  buyerCompany: { name: 'Jane Shop' }, shippingLabelUrl: 'https://labels.example.com/x.pdf', notes: 'Jane asked for gift wrap, phone 555-0100',
  lineItems: [{ listingId: 'lst-1', quantity: 1, total: 40, shipToEmail: 'x@example.com' }], trackingHistory: [{ location: 'Town, CA' }], updatedAt: '2026-12-03T00:00:00Z',
};
const api = () =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return me;
    if (call.path === '/v1/inventory') return pageOf(inventory, call);
    if (call.path === '/v1/listings') return pageOf(listings, call, { totals: false });
    if (call.path === '/v1/orders') return pageOf([order], call, { totals: false });
    return undefined;
  });

test('without a token it writes demo rows and a manifest, and calls nothing', async () => {
  const io = fakeIo();
  const result = await run(io);
  assert.deepEqual(io.rows.map((r) => r.recordType), ['inventory', 'listings', 'orders']);
  assert.equal(io.values.MANIFEST.demo, true);
  assert.match(result.message, /Demo run/);
});

test('reads every page of every type, writes the manifest, makes no write and hides the token', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl });
  const result = await run(io);
  assert.equal(io.rows.filter((r) => r.recordType === 'inventory').length, 130);
  assert.equal(io.rows.filter((r) => r.recordType === 'listings').length, 1);
  assert.equal(io.rows.filter((r) => r.recordType === 'orders').length, 1);
  assert.equal(fetchImpl.writes().length, 0);
  assert.deepEqual(io.values.MANIFEST.counts, { inventory: 130, listings: 1, orders: 1 });
  assert.equal(io.values.MANIFEST.generatedAt, '2026-12-29T12:00:00.000Z');
  assert.equal(io.values.MANIFEST.accountId, 'u1');
  assert.equal(io.values.MANIFEST.mayBeIncomplete, false);
  assert.match(result.message, /132 record/);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('an order row has no buyer email, phone, address, username, label or notes', async () => {
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, includeInventory: false, includeListings: false }, fetchImpl: api() });
  await run(io);
  const text = JSON.stringify(io.rows);
  for (const leak of ['jane@example.com', 'jane_doe', '1 Main St', '90210', '555-0100', 'Jane Shop', 'labels.example.com', 'gift wrap', 'x@example.com', 'Town, CA']) {
    assert.equal(text.includes(leak), false, leak);
  }
  assert.equal(io.rows[0].record.salePrice, 40);
  assert.equal(io.rows[0].record.lineItems[0].total, 40);
  assert.equal(io.rows[0].record.userId, undefined);
});

test('scrub and toBackupRow work on nested data', () => {
  assert.deepEqual(scrub({ a: 1, contactEmail: 'x', n: { phoneNumber: '1', ok: [{ streetName: 's', v: 2 }] } }, []), { a: 1, n: { ok: [{ v: 2 }] } });
  assert.equal(toBackupRow('inventory', { id: 'i', userId: 'u', createdAt: 'c' }).updatedAt, 'c');
});

test('ordersSince is sent as updatedSince, only to orders', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, ordersSince: '2026-12-01' }, fetchImpl });
  await run(io);
  assert.equal(fetchImpl.calls.find((c) => c.path === '/v1/orders').query.updatedSince, '2026-12-01T00:00:00.000Z');
  assert.equal(fetchImpl.calls.find((c) => c.path === '/v1/inventory').query.updatedSince, undefined);
});

test('maxItemsPerType stops each type and flags the manifest', async () => {
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, maxItemsPerType: 5 }, fetchImpl: api() });
  await run(io);
  assert.equal(io.rows.filter((r) => r.recordType === 'inventory').length, 5);
  assert.equal(io.values.MANIFEST.mayBeIncomplete, true);
});

test('a type can be left out, and bad input names the field', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, includeInventory: false, includeOrders: false }, fetchImpl });
  await run(io);
  assert.deepEqual(io.values.MANIFEST.includes, ['listings']);
  assert.equal(fetchImpl.calls.some((c) => c.path === '/v1/inventory'), false);
  await assert.rejects(run(fakeIo({ input: { crosslyToken: TEST_TOKEN, includeInventory: false, includeListings: false, includeOrders: false } })), /Nothing to back up/);
  await assert.rejects(run(fakeIo({ input: { maxItemsPerType: -1 } })), /"maxItemsPerType" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { ordersSince: 'yesterday' } })), /"ordersSince" must be a date/);
});

test('a missing scope is refused early, and a 429 is waited out', async () => {
  const noScope = routeFetch((call) => (call.path === '/v1/me' ? { body: { scopes: ['inventory:read'] } } : undefined));
  await assert.rejects(run(fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl: noScope })), /lacks the "listings:read", "orders:read" scope/);
  let hits = 0;
  const flaky = routeFetch((call) => {
    if (call.path === '/v1/me') return me;
    if (call.path === '/v1/inventory' && hits++ === 0) return { status: 429, body: { error: { code: 'rate_limited', message: 'slow' } }, headers: { 'retry-after': '1' } };
    return call.path === '/v1/inventory' ? pageOf(inventory.slice(0, 2), call) : pageOf([], call, { totals: false });
  });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl: flaky });
  await run(io);
  assert.equal(io.rows.length, 2);
  assert.ok(io.sleeps.length >= 1);
});
