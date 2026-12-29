import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const id = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const AT = '2027-06-01T09:00:00Z';
const ISO = '2027-06-01T09:00:00.000Z';

const api = ({ listings = [], skip = {}, booked = [] } = {}) =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['*'] } };
    if (call.method === 'GET' && call.path === '/v1/listings') return pageOf(listings, call, { totals: false });
    if (call.method === 'GET' && call.path === '/v1/listings/scheduled') return { body: { data: booked, meta: {} } };
    if (call.path === '/v1/listings/schedule') {
      const skipped = call.body.ids.filter((x) => skip[x]).map((listingId) => ({ listingId, reason: skip[listingId] }));
      return { body: { data: { verb: call.body.verb, scheduled: call.body.ids.length - skipped.length, skipped, firstAt: AT, lastAt: AT, days: 1, message: 'Booked' } } };
    }
    return undefined;
  });
const bookings = (f) => f.writes().filter((c) => c.path === '/v1/listings/schedule');
const input = (extra = {}) => ({ crosslyToken: TEST_TOKEN, listingIds: [id(1), id(2), id(3)], at: AT, platforms: ['ebay'], ...extra });

test('the first run needs no token: an offline dry run that calls nothing', async () => {
  const io = fakeIo({ input: { listingIds: [id(1)], at: AT, verb: 'publish' } });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['would_change']);
  assert.equal(io.rows[0].action, 'schedule_publish');
});

test('a dry run shows existing bookings and sends no booking', async () => {
  const fetchImpl = api({ booked: [{ listingId: id(2), verb: 'publish', runAt: '2027-05-01T09:00:00Z' }] });
  const io = fakeIo({ input: input(), fetchImpl });
  await run(io);
  assert.equal(fetchImpl.writes().length, 0);
  assert.deepEqual(io.rows.map((r) => r.result), ['would_change', 'would_change', 'would_change']);
  assert.deepEqual(io.rows[1].before, { booked: '2027-05-01T09:00:00Z' });
});

test('bad input is refused with a message that names the field', async () => {
  const base = { listingIds: [id(1)] };
  await assert.rejects(run(fakeIo({ input: base })), /"at" is required/);
  await assert.rejects(run(fakeIo({ input: { ...base, at: 'soon' } })), /"at" must be a date/);
  await assert.rejects(run(fakeIo({ input: { ...base, mode: 'drip' } })), /"startAt" is required/);
  await assert.rejects(run(fakeIo({ input: { ...base, mode: 'drip', startAt: AT, times: ['9am'] } })), /"times" holds "9am"/);
  await assert.rejects(run(fakeIo({ input: { ...base, mode: 'drip', startAt: AT, perDay: 0 } })), /"perDay"/);
  await assert.rejects(run(fakeIo({ input: { ...base, at: AT, verb: 'delist' } })), /"platforms" is empty/);
  await assert.rejects(run(fakeIo({ input: { ...base, at: AT, verb: 'remove' } })), /Unknown verb/);
  await assert.rejects(run(fakeIo({ input: { at: AT } })), /Nothing selected/);
  await assert.rejects(run(fakeIo({ input: { ...base, at: AT, dryRun: false, confirmChanges: true, crosslyToken: TEST_TOKEN, platforms: ['all'] } })), /never "all"/);
  await assert.rejects(run(fakeIo({ input: { ...base, at: '2020-01-01T00:00:00Z', dryRun: false, confirmChanges: true, crosslyToken: TEST_TOKEN } })), /"at" must be in the future/);
  await assert.rejects(run(fakeIo({ input: { ...base, at: AT, dryRun: false } })), /"Confirm changes" is not ticked/);
});

test('a confirmed run books the whole selection in ONE call with an Idempotency-Key, within the cap, and hides the token', async () => {
  const fetchImpl = api({ skip: { [id(2)]: 'no_platforms' } });
  const io = fakeIo({ input: input({ dryRun: false, confirmChanges: true, maxChanges: 2 }), fetchImpl });
  await run(io);
  const sent = bookings(fetchImpl);
  assert.equal(sent.length, 1);
  assert.match(sent[0].headers['Idempotency-Key'], /^crossly-apify-[0-9a-f]{40}$/);
  assert.deepEqual(sent[0].body, { verb: 'publish', mode: 'at', platforms: ['ebay'], at: ISO, ids: [id(1), id(2)] });
  assert.deepEqual(io.rows.map((r) => r.result), ['changed', 'failed', 'skipped']);
  assert.match(io.rows[1].error, /no_platforms/);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('a drip is sent with its start, rate, times and time zone', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: input({ mode: 'drip', startAt: AT, perDay: 2, times: ['09:00', '18:00'], tz: 'America/New_York', at: undefined, dryRun: false, confirmChanges: true }), fetchImpl });
  await run(io);
  assert.deepEqual(bookings(fetchImpl)[0].body, { verb: 'publish', mode: 'drip', platforms: ['ebay'], startAt: ISO, perDay: 2, times: ['09:00', '18:00'], tz: 'America/New_York', ids: [id(1), id(2), id(3)] });
});

test('a delist booking needs Allow deletions on a live run', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: input({ verb: 'delist', dryRun: false, confirmChanges: true }), fetchImpl });
  await run(io);
  assert.equal(io.rows.every((r) => r.result === 'skipped'), true);
  const ok = fakeIo({ input: input({ verb: 'delist', dryRun: false, confirmChanges: true, allowDelete: true }), fetchImpl: api() });
  await run(ok);
  assert.equal(ok.rows.every((r) => r.result === 'changed'), true);
});

test('a booking the API refuses fails every row and stops the run when it is fatal', async () => {
  const fetchImpl = routeFetch((call) => (call.path === '/v1/me' ? { body: { scopes: ['*'] } } : call.method === 'GET' ? { body: { data: [] } } : { status: 403, body: { error: { code: 'insufficient_scope', message: 'No' } } }));
  const io = fakeIo({ input: input({ dryRun: false, confirmChanges: true }), fetchImpl });
  const result = await run(io);
  assert.equal(result.failed, true);
  assert.equal(io.rows[0].result, 'failed');
});

test('a filter walks every page and maxListings stops it', async () => {
  const listings = Array.from({ length: 130 }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(i + 100).padStart(12, '0')}`, sku: `S${i}` }));
  const fetchImpl = api({ listings });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, at: AT, tag: 'ready', maxListings: 150, maxChanges: 200 }, fetchImpl });
  await run(io);
  assert.equal(fetchImpl.calls.filter((c) => c.path === '/v1/listings').length, 2);
  assert.equal(io.rows.length, 130);
  const few = fakeIo({ input: { crosslyToken: TEST_TOKEN, at: AT, tag: 'ready', maxListings: 3 }, fetchImpl: api({ listings }) });
  await run(few);
  assert.equal(few.rows.length, 3);
});
