import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const me = { body: { userId: 'u1', scopes: ['*'] } };
const offer = (i, extra = {}) => ({
  id: `o-${i}`, platform: 'ebay', listingId: `l-${i % 3}`, title: `Item ${i}`, offerCents: 4000 + i, status: 'open',
  receivedAt: '2026-12-20T10:00:00.000Z', createdAt: '2026-12-20T10:00:05.000Z', buyerUsername: 'secret_buyer', buyerEmail: 'b@example.com', ...extra,
});

const api = (all, { crossly = [] } = {}) =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return me;
    if (call.path === '/v1/offers/received') return pageOf(all, call, { totals: false });
    if (call.path === '/v1/offers') return { body: { offers: crossly } };
    if (call.path.startsWith('/v1/listings/')) return { body: { id: call.path.split('/').pop(), price: '50.00' } };
    return undefined;
  });

test('without a token it writes demo rows and calls nothing', async () => {
  const io = fakeIo();
  const result = await run(io);
  assert.ok(io.rows.length > 0);
  assert.equal(io.values.SUMMARY.demo, true);
  assert.match(result.message, /Demo run/);
});

test('reads every page, adds the listing price once per listing, and never outputs buyer fields or the token', async () => {
  const all = Array.from({ length: 230 }, (_, i) => offer(i));
  const fetchImpl = api(all);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl });
  const result = await run(io);
  assert.equal(io.rows.length, 230);
  assert.equal(fetchImpl.calls.filter((c) => c.path === '/v1/offers/received').length, 3);
  assert.equal(fetchImpl.calls.filter((c) => c.path.startsWith('/v1/listings/')).length, 3);
  assert.equal(io.rows[0].listingPriceCents, 5000);
  assert.equal(io.rows[0].offerPercentOfPrice, 80);
  assert.equal(fetchImpl.writes().length, 0);
  assert.match(result.message, /230 offer/);
  const all_ = io.everything();
  assert.equal(all_.includes(TEST_TOKEN), false);
  assert.equal(all_.includes('secret_buyer'), false);
  assert.equal(all_.includes('b@example.com'), false);
});

test('maxItems stops the read, and the date range and status filters apply', async () => {
  const all = [offer(1), offer(2, { receivedAt: '2026-11-01T10:00:00.000Z' }), offer(3, { status: 'accepted' }), offer(4)];
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, since: '2026-12-01', until: '2026-12-31', statuses: ['open'], includeListingPrice: false }, fetchImpl: api(all) });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.id), ['o-1', 'o-4']);
  assert.equal(io.rows[0].listingPriceCents, null);
  const capped = fakeIo({ input: { crosslyToken: TEST_TOKEN, maxItems: 2 }, fetchImpl: api(all) });
  await run(capped);
  assert.equal(capped.rows.length, 2);
});

test('the Crossly storefront offers are read from /v1/offers', async () => {
  const crossly = [{ id: 'c-1', status: 'pending', amountCents: 9000, listedTotalCents: 10000, isBundle: true, message: 'private text', expiresAt: '2026-12-30T00:00:00.000Z', createdAt: '2026-12-21T00:00:00.000Z' }];
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, source: 'crossly' }, fetchImpl: api([], { crossly }) });
  await run(io);
  assert.deepEqual(io.rows.map((r) => [r.source, r.status, r.offerPercentOfPrice, r.isBundle]), [['crossly', 'open', 90, true]]);
  assert.equal(io.everything().includes('private text'), false);
});

test('a listing that cannot be read leaves the price empty and the run goes on', async () => {
  const fetchImpl = routeFetch((call) => {
    if (call.path === '/v1/me') return me;
    if (call.path === '/v1/offers/received') return pageOf([offer(1)], call);
    return { status: 404, body: { error: { code: 'not_found', message: 'gone' } } };
  });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl });
  await run(io);
  assert.equal(io.rows.length, 1);
  assert.equal(io.rows[0].listingPriceCents, null);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { maxItems: -1 } })), /"maxItems" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { source: 'x' } })), /Unknown source/);
  await assert.rejects(run(fakeIo({ input: { statuses: ['nope'] } })), /"statuses"/);
  await assert.rejects(run(fakeIo({ input: { since: 'yesterday' } })), /"since" must be a date/);
  await assert.rejects(run(fakeIo({ input: { since: '2026-12-10', until: '2026-12-01' } })), /later than/);
});
