import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decide, run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const RULES = { acceptAtOrAbovePercent: 90, counterAtPercent: 85, declineBelowPercent: 50 };
const offer = (id, offerCents, extra = {}) => ({ id, platform: 'ebay', listingId: `l-${id}`, title: `Item ${id}`, offerCents, status: 'open', receivedAt: '2026-12-28T10:00:00.000Z', expiresAt: '2026-12-31T10:00:00.000Z', buyerUsername: 'secret_buyer', ...extra });
const OFFERS = [offer('a', 9500), offer('b', 7000), offer('c', 2000), offer('d', 9500, { status: 'accepted' }), offer('e', 9500, { expiresAt: '2026-12-01T00:00:00.000Z' })];

const api = (all = OFFERS, { floor = 6000, price = '100.00', respond } = {}) =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['*'] } };
    if (call.path === '/v1/offers/received') return pageOf(all, call, { totals: false });
    if (call.path.endsWith('/offer-floor')) return { body: { floorCents: floor, floorSource: 'listing', isNet: false, assumptions: [] } };
    if (call.path.startsWith('/v1/listings/')) return { body: { id: 'x', price } };
    if (call.method === 'POST') return respond ? respond(call) : { body: { ok: true, status: 'accepted' } };
    return undefined;
  });

test('decide: accept, counter, decline, and never below the floor', () => {
  const rules = { accept: 90, counter: 85, decline: 50 };
  assert.equal(decide({ offerCents: 9500, priceCents: 10000, floorCents: 6000 }, rules).action, 'accept');
  assert.deepEqual(decide({ offerCents: 7000, priceCents: 10000, floorCents: 6000 }, rules), { action: 'counter', counterCents: 8500, note: '70% of the price: countered at 8500 cents' });
  assert.equal(decide({ offerCents: 2000, priceCents: 10000, floorCents: 1000 }, rules).action, 'decline');
  // an offer that meets the accept percent but sits under the floor is countered, never accepted
  const underFloor = decide({ offerCents: 9500, priceCents: 10000, floorCents: 9800 }, rules);
  assert.equal(underFloor.action, 'counter');
  assert.equal(underFloor.counterCents, 9800);
  assert.equal(decide({ offerCents: 9500, priceCents: 10000, floorCents: 9800 }, { accept: 90 }).action, 'skip');
  // a counter is raised to the floor
  assert.equal(decide({ offerCents: 6500, priceCents: 10000, floorCents: 9000 }, rules).counterCents, 9000);
  // an offer already above the counter price is left alone
  assert.equal(decide({ offerCents: 8800, priceCents: 10000, floorCents: 0 }, { counter: 85 }).action, 'skip');
});

test('the default is a dry run: it reports each decision and writes nothing', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, ...RULES }, fetchImpl });
  const result = await run(io);
  assert.equal(fetchImpl.writes().length, 0);
  assert.deepEqual(io.rows.map((r) => [r.targetId, r.action, r.result]), [['a', 'accept_offer', 'would_change'], ['b', 'counter_offer', 'would_change'], ['c', 'decline_offer', 'skipped']]);
  assert.match(io.rows[2].note, /Allow deletions/);
  assert.equal(io.rows[1].after.counterCents, 8500);
  assert.match(result.message, /^Dry run/);
});

test('without a token it is an offline dry run on sample offers; a live run needs confirmation and a token', async () => {
  const offline = fakeIo({ input: RULES });
  await run(offline);
  assert.ok(offline.rows.length > 0);
  assert.ok(offline.rows.every((r) => r.result !== 'changed'));
  await assert.rejects(run(fakeIo({ input: { ...RULES, crosslyToken: TEST_TOKEN, dryRun: false } })), /"Confirm changes" is not ticked/);
  await assert.rejects(run(fakeIo({ input: { ...RULES, dryRun: false, confirmChanges: true } })), /Missing Crossly token/);
});

test('a confirmed run answers each offer once with an Idempotency-Key, within the cap, and hides the token', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, ...RULES, dryRun: false, confirmChanges: true, allowDelete: true, maxChanges: 2 }, fetchImpl });
  await run(io);
  const writes = fetchImpl.writes();
  assert.equal(writes.length, 2);
  assert.deepEqual(writes.map((w) => [w.path, w.body]), [['/v1/offers/a/respond', { action: 'accept' }], ['/v1/offers/b/respond', { action: 'counter', counterCents: 8500 }]]);
  for (const w of writes) assert.match(w.headers['Idempotency-Key'], /^crossly-apify-[0-9a-f]{40}$/);
  assert.deepEqual(io.rows.map((r) => r.result), ['changed', 'changed', 'skipped']);
  const everything = io.everything();
  assert.equal(everything.includes(TEST_TOKEN), false);
  assert.equal(everything.includes('secret_buyer'), false);
});

test('declining runs only with allowDelete, a failed write is reported and the run goes on', async () => {
  const fetchImpl = api([offer('c', 2000), offer('b', 7000)], {
    respond: (call) => (call.path.includes('/c/') ? { status: 422, body: { error: { code: 'validation_failed', message: 'offer is no longer open' } } } : { body: { ok: true, status: 'countered' } }),
  });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, ...RULES, dryRun: false, confirmChanges: true, allowDelete: true }, fetchImpl });
  await run(io);
  assert.deepEqual(io.rows.map((r) => [r.targetId, r.result]), [['c', 'failed'], ['b', 'changed']]);
  assert.match(io.rows[0].error, /no longer open/);
});

test('an offer on a listing without a price is reported as failed, not guessed', async () => {
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, ...RULES }, fetchImpl: api([offer('a', 9500)], { price: null }) });
  await run(io);
  assert.equal(io.rows[0].result, 'failed');
  assert.match(io.rows[0].error, /price is unknown/);
});

test('reads more than one page of offers and maxOffersToScan stops the read', async () => {
  const many = Array.from({ length: 250 }, (_, i) => offer(`m${i}`, 9500));
  const fetchImpl = api(many);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, acceptAtOrAbovePercent: 90, maxChanges: 100, maxOffersToScan: 500 }, fetchImpl });
  await run(io);
  assert.equal(fetchImpl.calls.filter((c) => c.path === '/v1/offers/received').length, 3);
  assert.equal(io.rows.length, 250);
  const capped = api(many);
  await run(fakeIo({ input: { crosslyToken: TEST_TOKEN, acceptAtOrAbovePercent: 90, maxOffersToScan: 120 }, fetchImpl: capped }));
  assert.equal(capped.calls.filter((c) => c.path === '/v1/offers/received').length, 2);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: {} })), /Nothing to do/);
  await assert.rejects(run(fakeIo({ input: { acceptAtOrAbovePercent: 150 } })), /"acceptAtOrAbovePercent" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { acceptAtOrAbovePercent: 60, declineBelowPercent: 70 } })), /"declineBelowPercent" must be lower/);
  await assert.rejects(run(fakeIo({ input: { counterAtPercent: 40, declineBelowPercent: 70 } })), /"counterAtPercent"/);
  await assert.rejects(run(fakeIo({ input: { ...RULES, maxChanges: 0 } })), /"maxChanges"/);
});
