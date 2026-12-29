import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, routeFetch } from '../src/shared/testing.js';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c';
const live = (platform, extra = {}) => ({ platform, status: 'active', isDraft: false, ...extra });
const LISTINGS = {
  [A]: { id: A, title: 'Denim jacket', platformListings: [live('poshmark', { sharedAt: '2026-12-29T11:00:00Z' }), live('ebay'), live('mercari')] },
  [B]: { id: B, title: 'Boots', platformListings: [live('ebay')] },
  [C]: { id: C, title: 'Sold thing', platformListings: [{ platform: 'poshmark', status: 'sold', soldAt: '2026-12-01T00:00:00Z' }] },
};
const OPTIONS = { data: [{ platform: 'poshmark', name: 'P', actions: ['share', 'bump'], parties: true, followBack: true, returnShare: true }, { platform: 'mercari', name: 'M', actions: ['share'], parties: false, followBack: false, returnShare: false }, { platform: 'ebay', name: 'E', actions: [], parties: false, followBack: false, returnShare: false }] };

const api = ({ bulk } = {}) =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['*'] } };
    if (call.path === '/v1/automation/sharing-schedules/options') return { body: OPTIONS };
    if (call.path === '/v1/listings/bulk-automation') {
      return bulk ? bulk(call) : { body: { data: { verb: 'share', eligible: 1, skipped: 0, skippedWhy: [], runs: [{ runId: 'run-1', workflowId: 'wf', items: 1 }], rows: [{ listingId: call.body.listingIds[0], eligible: true, platforms: call.body.params.platforms ?? [], skipped: [] }] } } };
    }
    const m = call.path.match(/^\/v1\/listings\/([^/]+)$/);
    if (m && LISTINGS[m[1]]) return { body: LISTINGS[m[1]] };
    return undefined;
  });
const input = (extra = {}) => ({ crosslyToken: TEST_TOKEN, listingIds: [A, B, C], ...extra });

test('the default is a preview: it shows where each listing would be shared and sends nothing', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: input(), fetchImpl });
  const result = await run(io);
  assert.equal(fetchImpl.writes().length, 0);
  assert.deepEqual(io.rows.map((r) => [r.targetId, r.result]), [[A, 'would_change'], [B, 'unchanged'], [C, 'unchanged']]);
  assert.deepEqual(io.rows[0].after.sharedOn, ['poshmark', 'mercari']);
  assert.match(io.rows[0].note, /No sharing on: ebay/);
  assert.match(io.rows[1].note, /None of its marketplaces has sharing/);
  assert.match(io.rows[2].note, /No live copy/);
  assert.match(result.message, /^Dry run/);
});

test('without a token it is an offline dry run; a live run needs confirmation and a token', async () => {
  const offline = fakeIo({ input: { listingIds: [A] } });
  await run(offline);
  assert.equal(offline.rows[0].result, 'would_change');
  await assert.rejects(run(fakeIo({ input: input({ dryRun: false }) })), /"Confirm changes" is not ticked/);
  await assert.rejects(run(fakeIo({ input: { listingIds: [A], dryRun: false, confirmChanges: true } })), /Missing Crossly token/);
});

test('a confirmed run shares each listing once with an Idempotency-Key, only where sharing exists, within the cap', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: input({ listingIds: [A, B], dryRun: false, confirmChanges: true, maxChanges: 1 }), fetchImpl });
  await run(io);
  const writes = fetchImpl.writes();
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].body, { verb: 'share', listingIds: [A], params: { platforms: ['poshmark', 'mercari'] } });
  assert.match(writes[0].headers['Idempotency-Key'], /^crossly-apify-[0-9a-f]{40}$/);
  assert.deepEqual(io.rows.map((r) => r.result), ['changed', 'unchanged']);
  assert.deepEqual(io.rows[0].after.runs, ['run-1']);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('minHoursSinceShared skips a marketplace shared recently, and the platforms filter narrows the list', async () => {
  const recent = fakeIo({ input: input({ listingIds: [A], minHoursSinceShared: 6 }), fetchImpl: api() });
  await run(recent);
  assert.deepEqual(recent.rows[0].after.sharedOn, ['mercari']);
  const only = fakeIo({ input: input({ listingIds: [A], platforms: ['Poshmark'] }), fetchImpl: api() });
  await run(only);
  assert.deepEqual(only.rows[0].after.sharedOn, ['poshmark']);
});

test('when Crossly finds nothing eligible the row is failed with the reason, and the run goes on', async () => {
  const bulk = (call) => (call.body.listingIds[0] === A
    ? { body: { data: { verb: 'share', eligible: 0, skipped: 1, skippedWhy: [{ reason: 'daily cap reached', count: 1 }], runs: [], rows: [{ listingId: A, eligible: false, platforms: [], skipped: [{ reason: 'daily cap reached' }] }] } } }
    : { status: 500, body: { error: { code: 'server_error', message: 'boom' } } });
  const io = fakeIo({ input: input({ listingIds: [A, B], dryRun: false, confirmChanges: true }), fetchImpl: api({ bulk }) });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['failed', 'unchanged']);
  assert.match(io.rows[0].error, /daily cap reached/);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: {} })), /"listingIds" is empty/);
  await assert.rejects(run(fakeIo({ input: { listingIds: [A], minHoursSinceShared: -1 } })), /"minHoursSinceShared" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { listingIds: [A], maxChanges: 0 } })), /"maxChanges"/);
  const io = fakeIo({ input: { listingIds: ['nope'] } });
  await run(io);
  assert.match(io.rows[0].error, /UUID/);
});

test('only listings:read and listings:write are needed: without automation:read the share list is skipped, not fatal', async () => {
  const fetchImpl = routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['listings:read', 'listings:write'] } };
    if (call.path === '/v1/automation/sharing-schedules/options') return { status: 403, body: { error: { code: 'insufficient_scope', message: 'This action requires scope automation:read.', required: 'automation:read' } } };
    if (call.path === '/v1/listings/bulk-automation') return { body: { data: { verb: 'share', eligible: 1, skipped: 0, skippedWhy: [], runs: [{ runId: 'run-1', workflowId: 'wf', items: 1 }], rows: [{ listingId: A, eligible: true, platforms: ['poshmark', 'mercari'], skipped: [{ platform: 'ebay', reason: 'no sharing' }] }] } } };
    const m = call.path.match(/^\/v1\/listings\/([^/]+)$/);
    return m && LISTINGS[m[1]] ? { body: LISTINGS[m[1]] } : undefined;
  });
  const io = fakeIo({ input: input({ listingIds: [A], dryRun: false, confirmChanges: true }), fetchImpl });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['changed']);
  // Crossly's answer names the marketplaces it really ran on
  assert.deepEqual(io.rows[0].after.sharedOn, ['poshmark', 'mercari']);
  assert.match(io.logs.join('\n'), /automation:read/);
});

test('a token with automation:write but no listings:write is refused before anything is sent', async () => {
  const fetchImpl = routeFetch((call) => (call.path === '/v1/me' ? { body: { userId: 'u1', scopes: ['listings:read', 'automation:write'] } } : undefined));
  await assert.rejects(run(fakeIo({ input: input({ dryRun: false, confirmChanges: true }), fetchImpl })), /lacks the "listings:write" scope/);
  assert.equal(fetchImpl.writes().length, 0);
});
