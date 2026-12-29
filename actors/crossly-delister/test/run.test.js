import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const id = (n) => `00000000-0000-4000-8000-00000000000${n}`;
// where each listing is live now, as the delist preview reports it
const liveOn = { [id(1)]: ['ebay'], [id(2)]: ['ebay', 'etsy'], [id(3)]: [] };

const api = ({ failFor, listings = [] } = {}) =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['*'] } };
    if (call.method === 'GET' && call.path === '/v1/listings') return pageOf(listings, call, { totals: false });
    if (call.path === '/v1/listings/bulk-delist-preview') {
      return { body: { marketplaces: (liveOn[call.body.listingIds[0]] ?? []).map((platform) => ({ platform, activeCount: 1, accountStatus: 'active' })), totalActive: 1, totalSelected: 1, matched: 1 } };
    }
    if (call.path === '/v1/listings/bulk-delist') {
      if (call.body.listingIds[0] === failFor) return { status: 422, body: { error: { code: 'validation_error', message: 'Cannot delist' } } };
      return { body: { message: 'Delist queued', bulkJobId: 'job-9' } };
    }
    return undefined;
  });
const delists = (f) => f.writes().filter((c) => c.path === '/v1/listings/bulk-delist');
const input = (extra = {}) => ({ crosslyToken: TEST_TOKEN, platforms: ['ebay'], listingIds: [id(1), id(2), id(3)], ...extra });

test('the first run needs no token: an offline dry run that calls nothing', async () => {
  const io = fakeIo({ input: { platforms: ['ebay'], listingIds: [id(1)] } });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['would_change']);
  assert.match(io.rows[0].note, /Offline dry run/);
});

test('a dry run previews the delist and sends none; a listing live elsewhere is left alone', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: input(), fetchImpl });
  await run(io);
  assert.equal(delists(fetchImpl).length, 0);
  assert.deepEqual(io.rows.map((r) => r.result), ['would_change', 'unchanged', 'unchanged']);
  assert.match(io.rows[1].note, /also live on etsy, which you did not name/);
  assert.match(io.rows[2].note, /Not live/);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { listingIds: [id(1)] } })), /"platforms" is empty/);
  await assert.rejects(run(fakeIo({ input: { platforms: ['*'], listingIds: [id(1)] } })), /"platforms" must name each marketplace/);
  await assert.rejects(run(fakeIo({ input: { platforms: ['ebay'] } })), /Nothing selected/);
  await assert.rejects(run(fakeIo({ input: { platforms: ['ebay'], listingIds: [id(1)], listedDaysMin: -3 } })), /"listedDaysMin"/);
  await assert.rejects(run(fakeIo({ input: { platforms: ['ebay'], tag: 'x' } })), /needs a Crossly token/);
});

test('a live run needs Confirm changes, and a delist also needs Allow deletions', async () => {
  await assert.rejects(run(fakeIo({ input: input({ dryRun: false }) })), /"Confirm changes" is not ticked/);
  const fetchImpl = api();
  const io = fakeIo({ input: input({ dryRun: false, confirmChanges: true }), fetchImpl });
  await run(io);
  assert.equal(delists(fetchImpl).length, 0);
  assert.equal(io.rows[0].result, 'skipped');
  assert.match(io.rows[0].note, /Allow deletions/);
});

test('a confirmed run delists once per listing with an Idempotency-Key, within the cap, and hides the token', async () => {
  const fetchImpl = api();
  liveOn[id(4)] = ['ebay'];
  const io = fakeIo({ input: input({ listingIds: [id(1), id(4)], dryRun: false, confirmChanges: true, allowDelete: true, maxChanges: 1 }), fetchImpl });
  await run(io);
  const sent = delists(fetchImpl);
  assert.equal(sent.length, 1);
  assert.match(sent[0].headers['Idempotency-Key'], /^crossly-apify-[0-9a-f]{40}$/);
  // the delist names the marketplaces, so a copy that went live elsewhere after the preview is not touched
  assert.deepEqual(sent[0].body, { listingIds: [id(1)], platforms: ['ebay'] });
  assert.deepEqual(io.rows.map((r) => r.result), ['changed', 'skipped']);
  assert.equal(io.rows[0].after.bulkJobId, 'job-9');
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('a refused delist is reported and the run goes on', async () => {
  liveOn[id(5)] = ['ebay'];
  const fetchImpl = api({ failFor: id(1) });
  const io = fakeIo({ input: input({ listingIds: [id(1), id(5)], dryRun: false, confirmChanges: true, allowDelete: true }), fetchImpl });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['failed', 'changed']);
  assert.match(io.rows[0].error, /Cannot delist/);
});

test('age selection sends listedDaysMin, walks every page and maxListings stops it', async () => {
  const listings = Array.from({ length: 130 }, (_, i) => {
    const lid = `00000000-0000-4000-8000-${String(i + 100).padStart(12, '0')}`;
    liveOn[lid] = ['ebay'];
    return { id: lid, sku: `S${i}`, daysListed: 100 };
  });
  const fetchImpl = api({ listings });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, platforms: ['ebay'], listedDaysMin: 90, maxListings: 150, maxChanges: 200 }, fetchImpl });
  await run(io);
  const pages = fetchImpl.calls.filter((c) => c.path === '/v1/listings');
  assert.equal(pages.length, 2);
  assert.equal(pages[0].query.listedDaysMin, '90');
  assert.equal(io.rows.length, 130);
  const few = fakeIo({ input: { crosslyToken: TEST_TOKEN, platforms: ['ebay'], listedDaysMin: 90, maxListings: 3 }, fetchImpl: api({ listings }) });
  await run(few);
  assert.equal(few.rows.length, 3);
});

test('a dry run with a token that lacks listings:write is refused up front: the preview endpoint needs it', async () => {
  const fetchImpl = routeFetch((call) => (call.path === '/v1/me' ? { body: { userId: 'u1', scopes: ['listings:read'] } } : undefined));
  await assert.rejects(run(fakeIo({ input: input(), fetchImpl })), /lacks the "listings:write" scope/);
  assert.equal(fetchImpl.writes().length, 0);
});
