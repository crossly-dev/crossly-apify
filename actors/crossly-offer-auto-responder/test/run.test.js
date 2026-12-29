import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decide, run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const RULES = { acceptAtOrAbovePercent: 90, counterAtPercent: 85, declineBelowPercent: 50 };
const LIVE = { ...RULES, dryRun: false, confirmChanges: true, allowDelete: true };

// A marketplace offer as GET /v1/offers/received returns it: no conversation id, no buyer.
const offer = (id, offerCents, extra = {}) => ({ id, platform: 'ebay', listingId: `l-${id}`, title: `Item ${id}`, offerCents, counterCents: null, status: 'open', receivedAt: '2026-12-28T10:00:00.000Z', expiresAt: '2026-12-31T10:00:00.000Z', createdAt: '2026-12-28T10:00:01.000Z', ...extra });
// The conversation that holds it, as GET /v1/inbox returns it (offerAmount is a dollar string). Buyer fields are present on purpose.
const convFor = (o, extra = {}) => ({ id: `c-${o.id}`, platform: o.platform, listingId: o.listingId, hasOffer: true, offerStatus: 'pending', offerAmount: (o.offerCents / 100).toFixed(2), buyerUsername: 'secret_buyer', buyerEmail: 'secret@example.com', ...extra });
const shopOffer = (id, amountCents, extra = {}) => ({ id, status: 'pending', amountCents, listedTotalCents: 10000, isBundle: false, items: [{ slug: `slug-${id}`, title: `Shop ${id}`, priceCents: 10000, active: true }], message: 'phone 555-0100', parentOfferId: null, expiresAt: '2026-12-31T10:00:00.000Z', ...extra });

const OFFERS = [offer('a', 9500), offer('b', 7000), offer('c', 2000), offer('d', 9500, { status: 'accepted' }), offer('e', 9500, { expiresAt: '2026-12-01T00:00:00.000Z' })];

function api({ offers = OFFERS, convs, shop = [], floor = 6000, price = 100, currency = 'USD', respond } = {}) {
  const threads = convs ?? offers.map((o) => convFor(o));
  const listings = shop.map((s) => ({ id: `L-${s.id}` }));
  return routeFetch((call) => {
    const p = call.path;
    if (p === '/v1/me') return { body: { userId: 'u1', scopes: ['*'] } };
    if (p === '/v1/offers/received') return pageOf(offers, call, { totals: false });
    if (p === '/v1/inbox') return pageOf(threads, call, { totals: false });
    if (p.startsWith('/v1/inbox/') && !p.endsWith('/offer')) return { body: { id: p.split('/')[3], itemPrice: price, itemCurrency: currency, messages: [{ body: 'call me on 555-0100' }], buyerUsername: 'secret_buyer' } };
    if (p === '/v1/offers') return { body: { offers: shop } };
    if (p === '/v1/listings') return pageOf(listings, call, { totals: false });
    if (/^\/v1\/listings\/[^/]+$/.test(p)) return { body: { id: p.split('/')[3], platformListings: [{ platform: 'crossly', platformListingId: `slug-${p.split('/')[3].slice(2)}` }] } };
    if (p.endsWith('/offer-floor')) return { body: { grossCents: floor, floorCents: floor, floorSource: 'listing', origin: 'listing' } };
    if (call.method === 'POST') return respond ? respond(call) : { body: { jobId: 'job-1' } };
    return undefined;
  });
}

test('decide: accept, counter, decline, and never below the floor', () => {
  const rules = { accept: 90, counter: 85, decline: 50 };
  assert.equal(decide({ offerCents: 9500, priceCents: 10000, floorCents: 6000 }, rules).action, 'accept');
  assert.equal(decide({ offerCents: 9500, priceCents: 10000, floorCents: 6000 }, rules).rule, 'accept at or above 90%');
  assert.deepEqual(decide({ offerCents: 7000, priceCents: 10000, floorCents: 6000 }, rules), { action: 'counter', counterCents: 8500, rule: 'counter at 85%', note: '70% of the price: countered at 8500 cents' });
  assert.equal(decide({ offerCents: 2000, priceCents: 10000, floorCents: 1000 }, rules).action, 'decline');
  const underFloor = decide({ offerCents: 9500, priceCents: 10000, floorCents: 9800 }, rules);
  assert.equal(underFloor.action, 'counter');
  assert.equal(underFloor.counterCents, 9800);
  assert.equal(decide({ offerCents: 9500, priceCents: 10000, floorCents: 9800 }, { accept: 90 }).action, 'skip');
  assert.equal(decide({ offerCents: 9500, priceCents: 10000, floorCents: 12000 }, rules).action, 'skip');
  assert.equal(decide({ offerCents: 6500, priceCents: 10000, floorCents: 9000 }, rules).counterCents, 9000);
  assert.equal(decide({ offerCents: 8800, priceCents: 10000, floorCents: 0 }, { counter: 85 }).action, 'skip');
});

test('the default is a dry run: it reports each decision with its rule and writes nothing', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, ...RULES }, fetchImpl });
  const result = await run(io);
  assert.equal(fetchImpl.writes().length, 0);
  assert.deepEqual(io.rows.map((r) => [r.targetId, r.action, r.result]), [['a', 'accept_offer', 'would_change'], ['b', 'counter_offer', 'would_change'], ['c', 'decline_offer', 'skipped']]);
  assert.match(io.rows[2].note, /Allow deletions/);
  assert.equal(io.rows[1].after.counterCents, 8500);
  assert.equal(io.rows[1].after.rule, 'counter at 85%');
  assert.equal(io.rows[1].before.platform, 'ebay');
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

test('a marketplace offer is answered through its conversation, a counter in dollars, with an Idempotency-Key', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: { ...LIVE, crosslyToken: TEST_TOKEN, maxChanges: 2 }, fetchImpl });
  await run(io);
  const writes = fetchImpl.writes();
  assert.deepEqual(writes.map((w) => [w.method, w.path, w.body]), [['POST', '/v1/inbox/c-a/offer', { action: 'accept' }], ['POST', '/v1/inbox/c-b/offer', { action: 'counter', counterAmount: 85 }]]);
  for (const w of writes) assert.match(w.headers['Idempotency-Key'], /^crossly-apify-[0-9a-f]{40}$/);
  assert.ok(!writes.some((w) => w.path.startsWith('/v1/offers/')), 'a marketplace offer never goes to the shop route');
  assert.deepEqual(io.rows.map((r) => r.result), ['changed', 'changed', 'skipped']);
  const everything = io.everything();
  for (const secret of [TEST_TOKEN, 'secret_buyer', 'secret@example.com', '555-0100']) assert.equal(everything.includes(secret), false, secret);
});

test('an offer on the seller\'s own shop is answered through /v1/offers/{id}/respond, a counter in cents', async () => {
  const shop = [shopOffer('s1', 9500), shopOffer('s2', 7000), shopOffer('s3', 2000)];
  const fetchImpl = api({ offers: [], shop });
  const io = fakeIo({ input: { ...LIVE, crosslyToken: TEST_TOKEN }, fetchImpl });
  await run(io);
  assert.deepEqual(fetchImpl.writes().map((w) => [w.path, w.body]), [
    ['/v1/offers/s1/respond', { action: 'accept' }],
    ['/v1/offers/s2/respond', { action: 'counter', counterCents: 8500 }],
    ['/v1/offers/s3/respond', { action: 'decline' }],
  ]);
  for (const w of fetchImpl.writes()) assert.match(w.headers['Idempotency-Key'], /^crossly-apify-/);
  assert.ok(fetchImpl.calls.some((c) => c.path === '/v1/listings/L-s1/offer-floor' && c.query.platform === 'crossly'));
  assert.equal(io.rows.every((r) => r.result === 'changed' && r.before.kind === 'own_shop'), true);
  assert.equal(io.everything().includes('555-0100'), false);
});

test('the floor is never undercut: an offer that meets the accept rule below the floor is countered at the floor', async () => {
  const fetchImpl = api({ offers: [offer('a', 9500)], floor: 9800 });
  const io = fakeIo({ input: { ...LIVE, crosslyToken: TEST_TOKEN }, fetchImpl });
  await run(io);
  assert.deepEqual(fetchImpl.writes().map((w) => w.body), [{ action: 'counter', counterAmount: 98 }]);
  assert.equal(io.rows[0].before.floorCents, 9800);
  // with no counter rule it is left open, not accepted
  const strict = api({ offers: [offer('a', 9500)], floor: 9800 });
  const io2 = fakeIo({ input: { ...LIVE, crosslyToken: TEST_TOKEN, counterAtPercent: undefined }, fetchImpl: strict });
  await run(io2);
  assert.equal(strict.writes().length, 0);
  assert.equal(io2.rows[0].result, 'unchanged');
});

test('offers with no way to be answered are reported with a reason and never sent', async () => {
  const noThread = offer('n1', 9500);
  const twice = offer('n2', 9500);
  const wall = offer('n3', 9500, { platform: 'facebook' });
  const mercari = offer('n4', 7000, { platform: 'mercari' });
  const unlinked = offer('n5', 9500, { listingId: null });
  const offers = [noThread, twice, wall, mercari, unlinked];
  const convs = [convFor(twice), convFor(twice, { id: 'c-n2-other' }), convFor(wall), convFor(mercari)];
  const shop = [shopOffer('b1', 9500, { isBundle: true, items: [{ slug: 'x', title: 'x' }, { slug: 'y', title: 'y' }] }), shopOffer('b2', 9500, { parentOfferId: 'p1' })];
  const fetchImpl = api({ offers, convs, shop, respond: () => ({ body: {} }) });
  const io = fakeIo({ input: { ...LIVE, crosslyToken: TEST_TOKEN }, fetchImpl });
  await run(io);
  assert.equal(fetchImpl.writes().length, 0);
  assert.equal(io.rows.length, 7);
  assert.ok(io.rows.every((r) => r.result === 'unchanged' && /^Not answered: /.test(r.note)), JSON.stringify(io.rows.map((r) => r.note)));
  assert.match(io.rows[0].note, /no conversation/);
  assert.match(io.rows[1].note, /more than one conversation/);
  assert.match(io.rows[2].note, /cannot be answered/);
  assert.match(io.rows[3].note, /accept only/);
  assert.match(io.rows[4].note, /not tied to one of your listings/);
  assert.match(io.rows[5].note, /bundle/);
  assert.match(io.rows[6].note, /waiting on the buyer|may be waiting/);
});

test('a listing priced in another currency is reported, not compared against a floor', async () => {
  const fetchImpl = api({ offers: [offer('a', 9500)], currency: 'EUR' });
  const io = fakeIo({ input: { ...LIVE, crosslyToken: TEST_TOKEN }, fetchImpl });
  await run(io);
  assert.equal(fetchImpl.writes().length, 0);
  assert.match(io.rows[0].note, /EUR/);
});

test('a counter on a whole-dollar marketplace is rounded up, never down toward the floor', async () => {
  const o = offer('g', 6000, { platform: 'grailed' });
  const fetchImpl = api({ offers: [o], price: 99.9, floor: 0 });
  const io = fakeIo({ input: { ...LIVE, crosslyToken: TEST_TOKEN, counterAtPercent: 85 }, fetchImpl });
  await run(io);
  assert.deepEqual(fetchImpl.writes().map((w) => w.body), [{ action: 'counter', counterAmount: 85 }]);
});

test('declining runs only with allowDelete, a failed write is reported and the run goes on', async () => {
  const offers = [offer('c', 2000), offer('b', 7000)];
  const fetchImpl = api({ offers, respond: (call) => (call.path.includes('/c-c/') ? { status: 422, body: { error: { code: 'validation_failed', message: 'offer is no longer open' } } } : { body: { jobId: 'j' } }) });
  const io = fakeIo({ input: { ...LIVE, crosslyToken: TEST_TOKEN }, fetchImpl });
  await run(io);
  assert.deepEqual(io.rows.map((r) => [r.targetId, r.result]), [['c', 'failed'], ['b', 'changed']]);
  assert.match(io.rows[0].error, /no longer open/);
  const noDelete = api({ offers: [offer('c', 2000)] });
  const io2 = fakeIo({ input: { ...LIVE, allowDelete: false, crosslyToken: TEST_TOKEN }, fetchImpl: noDelete });
  await run(io2);
  assert.equal(noDelete.writes().length, 0);
  assert.equal(io2.rows[0].result, 'skipped');
});

test('an offer whose listing price cannot be read is reported as failed, not guessed', async () => {
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, ...RULES }, fetchImpl: api({ offers: [offer('a', 9500)], price: null }) });
  await run(io);
  assert.equal(io.rows[0].result, 'failed');
  assert.match(io.rows[0].error, /price is unknown/);
});

test('reads more than one page of offers and maxOffersToScan stops the read', async () => {
  const many = Array.from({ length: 250 }, (_, i) => offer(`m${i}`, 9500));
  const fetchImpl = api({ offers: many });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, acceptAtOrAbovePercent: 90, maxChanges: 100, maxOffersToScan: 500 }, fetchImpl });
  await run(io);
  assert.equal(fetchImpl.calls.filter((c) => c.path === '/v1/offers/received').length, 3);
  assert.equal(io.rows.length, 250);
  const capped = api({ offers: many });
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
