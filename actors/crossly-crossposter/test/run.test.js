import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const id = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const live = { [id(1)]: ['etsy'], [id(2)]: ['ebay', 'etsy'], [id(3)]: [] };

const api = ({ failFor, listings = [] } = {}) =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['*'] } };
    if (call.method === 'GET' && call.path === '/v1/listings') return pageOf(listings, call, { totals: false });
    const one = call.path.match(/^\/v1\/listings\/([^/]+)$/);
    if (call.method === 'GET' && one) return { body: { id: one[1], platformListings: (live[one[1]] ?? []).map((platform) => ({ platform, status: 'active' })) } };
    if (call.path === '/v1/listings/bulk-crosspost') {
      if (call.body.listingIds[0] === failFor) return { status: 422, body: { error: { code: 'validation_error', message: 'No photos' } } };
      return { body: { message: 'Queued', bulkJobId: 'job-1', refused: null, schedule: null } };
    }
    return undefined;
  });

const input = (extra = {}) => ({ crosslyToken: TEST_TOKEN, platforms: ['ebay'], listingIds: [id(1), id(2), id(3)], ...extra });

test('the first run needs no token: an offline dry run that calls nothing', async () => {
  const io = fakeIo({ input: { platforms: ['ebay'], listingIds: [id(1)] } });
  const result = await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['would_change']);
  assert.match(result.message, /^Dry run/);
});

test('a dry run reads where each listing is live and writes nothing', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: input(), fetchImpl });
  await run(io);
  assert.equal(fetchImpl.writes().length, 0);
  assert.deepEqual(io.rows.map((r) => r.result), ['would_change', 'unchanged', 'would_change']);
  assert.deepEqual(io.rows[0].before, { liveOn: ['etsy'] });
  assert.deepEqual(io.rows[0].after, { publishTo: ['ebay'] });
  assert.match(io.rows[1].note, /Already live/);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { listingIds: [id(1)] } })), /"platforms" is empty/);
  await assert.rejects(run(fakeIo({ input: { platforms: ['all'], listingIds: [id(1)] } })), /"platforms" must name each marketplace/);
  await assert.rejects(run(fakeIo({ input: { platforms: ['ebay'] } })), /Nothing selected/);
  await assert.rejects(run(fakeIo({ input: { platforms: ['ebay'], listingIds: ['not-an-id'] } })), /"listingIds"/);
  await assert.rejects(run(fakeIo({ input: { platforms: ['ebay'], listingIds: [id(1)], textMode: 'rewrite' } })), /Unknown textMode/);
});

test('a live run needs Confirm changes and a token', async () => {
  await assert.rejects(run(fakeIo({ input: input({ dryRun: false }) })), /"Confirm changes" is not ticked/);
  await assert.rejects(run(fakeIo({ input: { platforms: ['ebay'], listingIds: [id(1)], dryRun: false, confirmChanges: true } })), /Missing Crossly token/);
});

test('a confirmed run publishes once per listing with an Idempotency-Key, within the cap, and hides the token', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: input({ dryRun: false, confirmChanges: true, maxChanges: 1, platforms: ['ebay', 'etsy'] }), fetchImpl });
  await run(io);
  const writes = fetchImpl.writes();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].path, '/v1/listings/bulk-crosspost');
  assert.match(writes[0].headers['Idempotency-Key'], /^crossly-apify-[0-9a-f]{40}$/);
  assert.deepEqual(writes[0].body, { listingIds: [id(1)], platforms: ['ebay'], skipListed: true, textMode: 'keep' });
  assert.deepEqual(io.rows.map((r) => r.result), ['changed', 'unchanged', 'skipped']);
  assert.equal(io.rows[0].after.bulkJobId, 'job-1');
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('a refused listing is reported and the run goes on', async () => {
  const fetchImpl = api({ failFor: id(1) });
  const io = fakeIo({ input: input({ dryRun: false, confirmChanges: true }), fetchImpl });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['failed', 'unchanged', 'changed']);
  assert.match(io.rows[0].error, /No photos/);
});

test('a filter walks every page and maxListings stops it', async () => {
  const listings = Array.from({ length: 130 }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(i + 100).padStart(12, '0')}`, sku: `S${i}` }));
  const fetchImpl = api({ listings });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, platforms: ['ebay'], tag: 'ready', maxListings: 150, maxChanges: 200 }, fetchImpl });
  await run(io);
  const pages = fetchImpl.calls.filter((c) => c.path === '/v1/listings');
  assert.equal(pages.length, 2);
  assert.equal(pages[0].query.tag, 'ready');
  assert.equal(io.rows.length, 130);
  const few = fakeIo({ input: { crosslyToken: TEST_TOKEN, platforms: ['ebay'], tag: 'ready', maxListings: 5 }, fetchImpl: api({ listings }) });
  await run(few);
  assert.equal(few.rows.length, 5);
});

test('a SKU is looked up, and an unknown or shared SKU is a failed row', async () => {
  const fetchImpl = routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { scopes: ['*'] } };
    if (call.path === '/v1/listings') {
      if (call.query.sku === 'A') return { body: { data: [{ id: id(3), sku: 'A' }] } };
      if (call.query.sku === 'DUP') return { body: { data: [{ id: id(1) }, { id: id(2) }] } };
      return { body: { data: [] } };
    }
    return { body: { id: id(3), platformListings: [] } };
  });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, platforms: ['ebay'], skus: ['A', 'DUP', 'NONE'] }, fetchImpl });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['would_change', 'failed', 'failed']);
  assert.match(io.rows[1].error, /More than one listing/);
});
