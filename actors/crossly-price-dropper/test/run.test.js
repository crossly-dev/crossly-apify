import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const id = (n) => `00000000-0000-4000-8000-00000000000${n}`;
// price now, in dollars, and the price the preview returns, in cents
const prices = { [id(1)]: ['24.00', 2160], [id(2)]: ['14.00', 1260], [id(3)]: ['10.00', 900], [id(4)]: ['12.50', 1250] };

const api = ({ failFor, listings = [] } = {}) =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['*'] } };
    if (call.method === 'GET' && call.path === '/v1/listings') return pageOf(listings, call, { totals: false });
    const one = call.path.match(/^\/v1\/listings\/([^/]+)$/);
    if (call.method === 'GET' && one) return { body: { id: one[1], price: prices[one[1]]?.[0] } };
    if (call.path === '/v1/listings/bulk-automation/preview' || call.path === '/v1/listings/bulk-automation') {
      const lid = call.body.listingIds[0];
      if (call.path.endsWith('automation') && lid === failFor) return { status: 422, body: { error: { code: 'validation_error', message: 'Price drop refused' } } };
      const cents = prices[lid]?.[1];
      const row = { listingId: lid, eligible: cents !== undefined, platforms: ['ebay'], skipped: [], priceCents: cents ?? null };
      return { body: { data: { verb: 'price_drop', eligible: row.eligible ? 1 : 0, skipped: 0, skippedWhy: [], rows: [row], runs: [{ runId: 'run-1', workflowId: 'w', items: 1 }] } } };
    }
    return undefined;
  });
const automation = (f) => f.writes().filter((c) => c.path === '/v1/listings/bulk-automation');
const input = (extra = {}) => ({ crosslyToken: TEST_TOKEN, dropPercent: 10, floorPrice: 12.5, listingIds: [id(1), id(2), id(3), id(4)], ...extra });

test('the first run needs no token: an offline dry run that calls nothing', async () => {
  const io = fakeIo({ input: { dropPercent: 10, floorPrice: 12.5, listingIds: [id(1)] } });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['would_change']);
  assert.deepEqual(io.rows[0].after, { drop: '10%', floor: 12.5 });
});

test('a dry run previews the new prices and sends no drop; a price under the floor or not lower is not sent', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: input(), fetchImpl });
  await run(io);
  assert.equal(automation(fetchImpl).length, 0);
  assert.deepEqual(io.rows.map((r) => r.result), ['would_change', 'would_change', 'failed', 'unchanged']);
  assert.equal(io.rows[0].before, 24);
  assert.equal(io.rows[0].after, 21.6);
  assert.match(io.rows[2].error, /under your floor/);
  const preview = fetchImpl.writes()[0];
  assert.deepEqual(preview.body, { verb: 'price_drop', listingIds: [id(1)], params: { percent: 10, floorCents: 1250 } });
});

test('bad input is refused with a message that names the field', async () => {
  const base = { listingIds: [id(1)], floorPrice: 5 };
  await assert.rejects(run(fakeIo({ input: base })), /exactly one of "dropPercent" or "dropAmount"/);
  await assert.rejects(run(fakeIo({ input: { ...base, dropPercent: 10, dropAmount: 2 } })), /exactly one of/);
  await assert.rejects(run(fakeIo({ input: { ...base, dropPercent: 95 } })), /"dropPercent" must be 90 or less/);
  await assert.rejects(run(fakeIo({ input: { dropPercent: 10, listingIds: [id(1)] } })), /"floorPrice" is required/);
  await assert.rejects(run(fakeIo({ input: { ...base, dropPercent: -2 } })), /"dropPercent" must be a number above 0/);
  await assert.rejects(run(fakeIo({ input: { dropPercent: 10, floorPrice: 5 } })), /Nothing selected/);
  await assert.rejects(run(fakeIo({ input: { ...base, dropPercent: 10, dryRun: false } })), /"Confirm changes" is not ticked/);
});

test('a confirmed run sends each valid drop once with an Idempotency-Key, within the cap, and hides the token', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: input({ dropPercent: undefined, dropAmount: 2.5, dryRun: false, confirmChanges: true, maxChanges: 1, platforms: ['ebay'] }), fetchImpl });
  await run(io);
  const sent = automation(fetchImpl);
  assert.equal(sent.length, 1);
  assert.match(sent[0].headers['Idempotency-Key'], /^crossly-apify-[0-9a-f]{40}$/);
  assert.deepEqual(sent[0].body, { verb: 'price_drop', listingIds: [id(1)], params: { amountCents: 250, floorCents: 1250, platforms: ['ebay'] } });
  assert.equal(io.rows[0].result, 'changed');
  assert.equal(io.rows[1].result, 'skipped');
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('a refused drop is reported and the run goes on', async () => {
  const fetchImpl = api({ failFor: id(1) });
  const io = fakeIo({ input: input({ dryRun: false, confirmChanges: true }), fetchImpl });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['failed', 'changed', 'failed', 'unchanged']);
  assert.match(io.rows[0].error, /Price drop refused/);
});

test('a filter walks every page, carries the price from the list, and maxListings stops it', async () => {
  const listings = Array.from({ length: 130 }, (_, i) => {
    const lid = `00000000-0000-4000-8000-${String(i + 100).padStart(12, '0')}`;
    prices[lid] = ['20.00', 1800];
    return { id: lid, sku: `S${i}`, price: '20.00' };
  });
  const fetchImpl = api({ listings });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, dropPercent: 10, floorPrice: 5, noPriceChangeDays: 14, maxListings: 150, maxChanges: 200 }, fetchImpl });
  await run(io);
  const pages = fetchImpl.calls.filter((c) => c.path === '/v1/listings');
  assert.equal(pages.length, 2);
  assert.equal(pages[0].query.noPriceChangeDays, '14');
  assert.equal(fetchImpl.calls.some((c) => /^\/v1\/listings\/[^/]+$/.test(c.path)), false, 'no extra read when the list carried the price');
  assert.equal(io.rows.length, 130);
  const few = fakeIo({ input: { crosslyToken: TEST_TOKEN, dropPercent: 10, floorPrice: 5, noPriceChangeDays: 14, maxListings: 3 }, fetchImpl: api({ listings }) });
  await run(few);
  assert.equal(few.rows.length, 3);
});

test('a dry run with a token that lacks listings:write is refused up front: the preview endpoint needs it', async () => {
  const fetchImpl = routeFetch((call) => (call.path === '/v1/me' ? { body: { userId: 'u1', scopes: ['listings:read'] } } : undefined));
  await assert.rejects(run(fakeIo({ input: input(), fetchImpl })), /lacks the "listings:write" scope/);
  assert.equal(fetchImpl.writes().length, 0);
});
