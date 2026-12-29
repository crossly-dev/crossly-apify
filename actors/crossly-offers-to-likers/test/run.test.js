import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, routeFetch } from '../src/shared/testing.js';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c';
const live = (platform, favorites) => ({ platform, status: 'active', favorites, isDraft: false });
const LISTINGS = {
  [A]: { id: A, title: 'Denim jacket', price: '100.00', platformListings: [live('ebay', 3), live('poshmark', 2), { platform: 'depop', status: 'sold', soldAt: '2026-12-01T00:00:00Z', favorites: 9 }] },
  [B]: { id: B, title: 'Boots', price: '80.00', platformListings: [live('ebay', 0)] },
  [C]: { id: C, title: 'Delisted thing', price: '20.00', platformListings: [{ platform: 'ebay', status: 'delisted', delistedAt: '2026-11-01T00:00:00Z', favorites: 4 }] },
};

const api = ({ floor = 5000, bulk } = {}) =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['*'] } };
    if (call.path.endsWith('/offer-floor')) return { body: { floorCents: floor, isNet: false, assumptions: [] } };
    if (call.path === '/v1/listings/bulk-automation') {
      return bulk ? bulk(call) : { body: { data: { verb: 'offer_likers', eligible: 1, skipped: 0, skippedWhy: [], runs: [{ runId: 'run-1', workflowId: 'wf-1', items: 1 }], rows: [{ listingId: call.body.listingIds[0], eligible: true, platforms: ['ebay', 'poshmark'], skipped: [], percentOff: 10, priceCents: 9000 }] } } };
    }
    const m = call.path.match(/^\/v1\/listings\/([^/]+)$/);
    if (m && LISTINGS[m[1]]) return { body: LISTINGS[m[1]] };
    return undefined;
  });
const input = (extra = {}) => ({ crosslyToken: TEST_TOKEN, listingIds: [A, B, C], percentOff: 10, ...extra });

test('the default is a preview: it shows the offer price per listing and sends nothing', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: input(), fetchImpl });
  const result = await run(io);
  assert.equal(fetchImpl.writes().length, 0);
  assert.equal(fetchImpl.calls.filter((c) => c.path.endsWith('/offer-floor')).length, 3);
  assert.deepEqual(io.rows.map((r) => [r.targetId, r.result]), [[A, 'would_change'], [B, 'would_change'], [C, 'unchanged']]);
  assert.deepEqual(io.rows[0].before, { listingPriceCents: 10000, likes: 5, platforms: ['ebay', 'poshmark'], floorCents: 5000 });
  assert.equal(io.rows[0].after.offerPriceCents, 9000);
  assert.match(io.rows[2].note, /No live copy/);
  assert.match(result.message, /^Dry run/);
});

test('without a token it is an offline dry run; a live run needs confirmation and a token', async () => {
  const offline = fakeIo({ input: { listingIds: [A], percentOff: 15 } });
  await run(offline);
  assert.equal(offline.rows[0].result, 'would_change');
  assert.equal(offline.rows[0].after.percentOff, 15);
  await assert.rejects(run(fakeIo({ input: input({ dryRun: false }) })), /"Confirm changes" is not ticked/);
  await assert.rejects(run(fakeIo({ input: { listingIds: [A], dryRun: false, confirmChanges: true } })), /Missing Crossly token/);
});

test('a confirmed run sends one bulk automation per listing with an Idempotency-Key, within the cap', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: input({ listingIds: [A, B], dryRun: false, confirmChanges: true, maxChanges: 1, minLikes: 0, message: 'Thanks for the like', platforms: ['EBAY', 'poshmark'] }), fetchImpl });
  await run(io);
  const writes = fetchImpl.writes();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].path, '/v1/listings/bulk-automation');
  assert.deepEqual(writes[0].body, { verb: 'offer_likers', listingIds: [A], params: { percent: 10, base: 'current', message: 'Thanks for the like', platforms: ['ebay', 'poshmark'] } });
  assert.match(writes[0].headers['Idempotency-Key'], /^crossly-apify-[0-9a-f]{40}$/);
  assert.deepEqual(io.rows.map((r) => r.result), ['changed', 'skipped']);
  assert.deepEqual(io.rows[0].after.runs, ['run-1']);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('a price that would go below the floor is not sent, and minLikes skips quiet listings', async () => {
  const fetchImpl = api({ floor: 9500 });
  const io = fakeIo({ input: input({ listingIds: [A, B], dryRun: false, confirmChanges: true }), fetchImpl });
  await run(io);
  assert.equal(fetchImpl.writes().length, 0);
  assert.match(io.rows[0].note, /below your floor/);
  const quiet = fakeIo({ input: input({ listingIds: [B], minLikes: 1 }), fetchImpl: api() });
  await run(quiet);
  assert.match(quiet.rows[0].note, /Fewer than 1 like/);
});

test('when Crossly finds nothing eligible the row is failed with the reason, and the run goes on', async () => {
  const bulk = (call) => (call.body.listingIds[0] === A
    ? { body: { data: { verb: 'offer_likers', eligible: 0, skipped: 1, skippedWhy: [{ reason: 'cooldown', count: 1 }], runs: [], rows: [{ listingId: A, eligible: false, platforms: [], skipped: [{ reason: 'cooldown' }] }] } } }
    : { body: { data: { verb: 'offer_likers', eligible: 1, skipped: 0, skippedWhy: [], runs: [], rows: [{ listingId: B, eligible: true, platforms: ['ebay'], skipped: [] }] } } });
  const io = fakeIo({ input: input({ listingIds: [A, B], dryRun: false, confirmChanges: true }), fetchImpl: api({ bulk }) });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['failed', 'changed']);
  assert.match(io.rows[0].error, /cooldown/);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: {} })), /"listingIds" is empty/);
  await assert.rejects(run(fakeIo({ input: { listingIds: [A], percentOff: 95 } })), /"percentOff" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { listingIds: [A], base: 'x' } })), /Unknown base/);
  await assert.rejects(run(fakeIo({ input: { listingIds: [A], maxChanges: 0 } })), /"maxChanges"/);
  const io = fakeIo({ input: { listingIds: ['not-an-id'] } });
  await run(io);
  assert.equal(io.rows[0].result, 'failed');
  assert.match(io.rows[0].error, /UUID/);
});

test('only listings:read and listings:write are needed: without inbox:read the floor is not shown, and the offer still runs', async () => {
  const fetchImpl = routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['listings:read', 'listings:write'] } };
    if (call.path.endsWith('/offer-floor')) return { status: 403, body: { error: { code: 'insufficient_scope', message: 'This action requires scope inbox:read.', required: 'inbox:read' } } };
    if (call.path === '/v1/listings/bulk-automation') return { body: { data: { verb: 'offer_likers', eligible: 1, skipped: 0, skippedWhy: [], runs: [{ runId: 'run-1', workflowId: 'wf-1', items: 1 }], rows: [{ listingId: A, eligible: true, platforms: ['ebay'], skipped: [], percentOff: 10, priceCents: 9000 }] } } };
    const m = call.path.match(/^\/v1\/listings\/([^/]+)$/);
    return m && LISTINGS[m[1]] ? { body: LISTINGS[m[1]] } : undefined;
  });
  const io = fakeIo({ input: input({ listingIds: [A], dryRun: false, confirmChanges: true }), fetchImpl });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['changed']);
  assert.equal(io.rows[0].before.floorCents, null);
  assert.deepEqual(fetchImpl.writes()[0].body, { verb: 'offer_likers', listingIds: [A], params: { percent: 10, base: 'current' } });
});

test('a message longer than the 250 characters Crossly takes is refused, and automation:write alone is not enough', async () => {
  await assert.rejects(run(fakeIo({ input: input({ message: 'x'.repeat(251) }) })), /"message" is longer than 250 characters/);
  const fetchImpl = routeFetch((call) => (call.path === '/v1/me' ? { body: { userId: 'u1', scopes: ['listings:read', 'automation:write'] } } : undefined));
  await assert.rejects(run(fakeIo({ input: input({ dryRun: false, confirmChanges: true }), fetchImpl })), /lacks the "listings:write" scope/);
});
