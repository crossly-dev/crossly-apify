import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEMO_ROWS, run, splitByMarketplace } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const listing = (i) => ({ id: `l-${i}`, sku: `SKU-${i}`, title: `Listing ${i}`, status: 'active', price: '20.00', currency: 'USD', quantity: 1, tags: [], pricing: { avgAsking: { amount: '21.00' }, avgSale: null } });
const copies = [
  { platform: 'ebay', status: 'active', platformListingUrl: 'https://example.com/1', platformListingId: '1', quantity: 1, views: 5, favorites: 1 },
  { platform: 'vinted', status: 'sold', platformListingUrl: 'https://example.com/2', platformListingId: '2', quantity: 0, views: 9, favorites: 2, soldAt: '2026-12-01T00:00:00Z' },
];
const api = (all, { failDetail } = {}) =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['listings:read'] } };
    if (call.path === '/v1/listings') return pageOf(all, call, { totals: false });
    if (call.path === failDetail) return { status: 404, body: { error: { code: 'not_found', message: 'gone' } } };
    if (call.path.startsWith('/v1/listings/')) return { body: { id: call.path.split('/').pop(), platformListings: copies } };
    return undefined;
  });

test('without a token it writes demo rows, in either row shape, and calls nothing', async () => {
  const io = fakeIo();
  await run(io);
  assert.deepEqual(io.rows, DEMO_ROWS);
  const flat = fakeIo({ input: { rowPer: 'marketplace' } });
  await run(flat);
  assert.deepEqual(flat.rows.map((r) => r.platform), ['ebay', 'depop']);
  assert.equal(flat.rows[0].marketplaces, undefined);
});

test('one row per listing with its marketplace copies; lists without totals are read to the end', async () => {
  const fetchImpl = api(Array.from({ length: 120 }, (_, i) => listing(i)));
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, status: 'active', tags: ['a', 'b'], stillLive: true }, fetchImpl });
  const result = await run(io);
  assert.equal(io.rows.length, 120);
  const row = io.rows[0];
  assert.deepEqual([row.price, row.avgAskingPrice, row.avgSalePrice, row.marketplaceCount], [20, 21, null, 2]);
  assert.deepEqual(row.liveOn, ['ebay']);
  assert.deepEqual(row.marketplaces[1], { platform: 'vinted', status: 'sold', url: 'https://example.com/2', marketplaceListingId: '2', quantity: 0, views: 9, favorites: 2, listedAt: null, soldAt: '2026-12-01T00:00:00Z', delistedAt: null, error: null });
  const lists = fetchImpl.calls.filter((c) => c.path === '/v1/listings');
  assert.deepEqual(lists.map((c) => c.query.page), ['1', '2']);
  assert.equal(new URL(lists[0].url).searchParams.getAll('tag').join(), 'a,b');
  assert.equal(lists[0].query.stillLive, 'true');
  assert.equal(fetchImpl.calls.filter((c) => /^\/v1\/listings\/l-/.test(c.path)).length, 120);
  assert.equal(fetchImpl.writes().length, 0);
  assert.match(result.message, /Exported 120 listing\(s\) as 120 row/);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('rowPer marketplace gives one flat row per marketplace copy', async () => {
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, rowPer: 'marketplace', maxItems: 2 }, fetchImpl: api([listing(1), listing(2), listing(3)]) });
  await run(io);
  assert.equal(io.rows.length, 4);
  assert.deepEqual([io.rows[1].id, io.rows[1].platform, io.rows[1].marketplaceStatus, io.rows[1].marketplaceUrl], ['l-1', 'vinted', 'sold', 'https://example.com/2']);
  assert.equal(splitByMarketplace({ id: 'x', marketplaces: [] })[0].platform, null);
});

test('includeMarketplaces off skips the per-listing call; one failed detail does not stop the export', async () => {
  const off = api([listing(1)]);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, includeMarketplaces: false }, fetchImpl: off });
  await run(io);
  assert.equal(off.calls.length, 2);
  assert.equal(io.rows[0].marketplaces, null);

  const partial = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl: api([listing(1), listing(2)], { failDetail: '/v1/listings/l-1' }) });
  const result = await run(partial);
  assert.equal(partial.rows.length, 2);
  assert.equal(partial.rows[0].marketplaces, null);
  assert.equal(partial.rows[1].marketplaceCount, 2);
  assert.match(result.message, /1 listing\(s\) are missing/);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { rowPer: 'platform' } })), /Unknown rowPer/);
  await assert.rejects(run(fakeIo({ input: { stillLive: 'yes' } })), /"stillLive" must be true or false/);
});
