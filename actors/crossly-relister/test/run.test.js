import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const id = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const eligible = new Set([id(1), id(2)]);

const api = ({ failFor, listings = [] } = {}) =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['*'] } };
    if (call.method === 'GET' && call.path === '/v1/listings') return pageOf(listings, call, { totals: false });
    if (call.path === '/v1/listings/bulk-automation/preview' || call.path === '/v1/listings/bulk-automation') {
      const lid = call.body.listingIds[0];
      const ok = eligible.has(lid);
      if (call.path.endsWith('automation') && lid === failFor) return { status: 422, body: { error: { code: 'validation_error', message: 'Relist refused' } } };
      const row = { listingId: lid, eligible: ok, platforms: ok ? ['ebay'] : [], skipped: ok ? [] : [{ reason: 'listed less than 30 days' }] };
      return { body: { data: { verb: 'relist', eligible: ok ? 1 : 0, skipped: ok ? 0 : 1, skippedWhy: [], rows: [row], runs: ok ? [{ runId: `run-${lid.slice(-1)}`, workflowId: 'w', items: 1 }] : [] } } };
    }
    return undefined;
  });
const automation = (f) => f.writes().filter((c) => c.path === '/v1/listings/bulk-automation');
const input = (extra = {}) => ({ crosslyToken: TEST_TOKEN, listingIds: [id(1), id(2), id(3)], ...extra });

test('the first run needs no token: an offline dry run that calls nothing', async () => {
  const io = fakeIo({ input: { listingIds: [id(1)], minAgeDays: 30 } });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['would_change']);
});

test('a dry run previews every listing and sends no relist', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: input(), fetchImpl });
  await run(io);
  assert.equal(automation(fetchImpl).length, 0);
  assert.deepEqual(io.rows.map((r) => r.result), ['would_change', 'would_change', 'unchanged']);
  assert.deepEqual(io.rows[0].after, { relist: ['ebay'] });
  assert.match(io.rows[2].note, /listed less than 30 days/);
  const preview = fetchImpl.writes()[0];
  assert.deepEqual(preview.body, { verb: 'relist', listingIds: [id(1)], params: { minAgeDays: 30 } });
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { listingIds: ['nope'] } })), /"listingIds"/);
  await assert.rejects(run(fakeIo({ input: { listingIds: [id(1)], minAgeDays: 0 } })), /"minAgeDays"/);
  await assert.rejects(run(fakeIo({ input: { listingIds: [id(1)], platforms: ['all'] } })), /"platforms" must name each marketplace/);
  await assert.rejects(run(fakeIo({ input: { listingIds: [id(1)], dryRun: false } })), /"Confirm changes" is not ticked/);
  await assert.rejects(run(fakeIo({ input: { listingIds: [id(1)], dryRun: false, confirmChanges: true } })), /Missing Crossly token/);
});

test('a confirmed run relists only eligible listings, once each with an Idempotency-Key, within the cap, and hides the token', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: input({ dryRun: false, confirmChanges: true, maxChanges: 1, platforms: ['ebay'] }), fetchImpl });
  await run(io);
  const sent = automation(fetchImpl);
  assert.equal(sent.length, 1);
  assert.match(sent[0].headers['Idempotency-Key'], /^crossly-apify-[0-9a-f]{40}$/);
  assert.deepEqual(sent[0].body, { verb: 'relist', listingIds: [id(1)], params: { minAgeDays: 30, platforms: ['ebay'] } });
  assert.deepEqual(io.rows.map((r) => r.result), ['changed', 'skipped', 'unchanged']);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('a refused relist is reported and the run goes on', async () => {
  const fetchImpl = api({ failFor: id(1) });
  const io = fakeIo({ input: input({ dryRun: false, confirmChanges: true }), fetchImpl });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['failed', 'changed', 'unchanged']);
  assert.match(io.rows[0].error, /Relist refused/);
});

test('with no listings named it selects stale listings, walks every page, and maxListings stops it', async () => {
  const listings = Array.from({ length: 130 }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(i + 100).padStart(12, '0')}`, sku: `S${i}`, daysListed: 50 }));
  const fetchImpl = api({ listings });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, minAgeDays: 45, maxListings: 150, maxChanges: 200 }, fetchImpl });
  await run(io);
  const pages = fetchImpl.calls.filter((c) => c.path === '/v1/listings');
  assert.equal(pages.length, 2);
  assert.equal(pages[0].query.listedDaysMin, '45');
  assert.equal(pages[0].query.status, 'active');
  assert.equal(io.rows.length, 130);
  const few = fakeIo({ input: { crosslyToken: TEST_TOKEN, maxListings: 4 }, fetchImpl: api({ listings }) });
  await run(few);
  assert.equal(few.rows.length, 4);
});

test('a dry run with a token that lacks listings:write is refused up front: the preview endpoint needs it', async () => {
  const fetchImpl = routeFetch((call) => (call.path === '/v1/me' ? { body: { userId: 'u1', scopes: ['listings:read'] } } : undefined));
  await assert.rejects(run(fakeIo({ input: input(), fetchImpl })), /lacks the "listings:write" scope/);
  assert.equal(fetchImpl.writes().length, 0);
});
