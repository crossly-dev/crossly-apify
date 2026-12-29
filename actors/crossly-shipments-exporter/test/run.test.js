import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inRange, run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const me = { body: { userId: 'u1', scopes: ['orders:read'] } };
const order = (i, extra = {}) => ({
  id: `o-${i}`, orderNumber: `CR-${i}`, platform: 'ebay', status: 'shipped', itemTitle: `Item ${i}`, sku: `S-${i}`, carrier: 'USPS', service: 'Ground', trackingNumber: `T${i}`,
  carrierStatus: 'in_transit', shippedAt: '2026-12-20T10:00:00Z', deliveredAt: null, labelCost: '5.40', createdAt: '2026-12-18T10:00:00Z',
  buyerEmail: 'buyer@example.com', buyerUsername: 'buyerjo', buyerAddress: { name: 'Jo Buyer', line1: '9 Hidden Lane', city: 'Reno', state: 'NV', zip: '89501', country: 'US', phone: '775 555 0100' }, ...extra,
});
const api = (orders, parcels = {}) =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return me;
    if (call.path.endsWith('/shipments')) return { body: { data: parcels[call.path.split('/')[3]] ?? [], totalLabelCostCents: 0 } };
    return pageOf(orders, call, { totals: false });
  });

test('without a token it writes demo rows and calls nothing', async () => {
  const io = fakeIo();
  const result = await run(io);
  assert.ok(io.rows.length > 0);
  assert.equal(io.values.SUMMARY.demo, true);
  assert.match(result.message, /Demo run/);
});

test('reads every page, one row per shipped order, and outputs no buyer contact data', async () => {
  const all = [...Array.from({ length: 130 }, (_, i) => order(i)), order(900, { trackingNumber: null, shippedAt: null })];
  const fetchImpl = api(all);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl });
  const result = await run(io);
  assert.equal(io.rows.length, 130);
  assert.equal(fetchImpl.writes().length, 0);
  assert.ok(fetchImpl.calls.filter((c) => c.path === '/v1/orders').length >= 2, 'more than one page');
  assert.match(result.message, /130 shipment row/);
  assert.deepEqual([io.rows[0].shipToCity, io.rows[0].shipToRegion, io.rows[0].shipToCountry, io.rows[0].labelCost], ['Reno', 'NV', 'US', 5.4]);
  const text = io.everything();
  for (const secret of [TEST_TOKEN, 'buyer@example.com', 'buyerjo', 'Jo Buyer', '9 Hidden Lane', '89501', '775 555']) assert.equal(text.includes(secret), false, secret);
});

test('onlyWithTracking off keeps unshipped orders; the date range filters on the chosen date; maxItems stops', async () => {
  const all = [order(1, { shippedAt: '2026-11-01T00:00:00Z' }), order(2), order(3), order(4, { trackingNumber: null, shippedAt: null })];
  const fetchImpl = api(all);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, since: '2026-12-01', until: '2026-12-31' }, fetchImpl });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.orderId), ['o-2', 'o-3']);
  assert.equal(fetchImpl.calls.find((c) => c.path === '/v1/orders').query.updatedSince, '2026-12-01T00:00:00.000Z');
  const byCreated = fakeIo({ input: { crosslyToken: TEST_TOKEN, since: '2026-12-19', dateField: 'createdAt', onlyWithTracking: false }, fetchImpl: api([order(5), order(6, { createdAt: '2026-12-25T00:00:00Z', trackingNumber: null, shippedAt: null })]) });
  await run(byCreated);
  assert.deepEqual(byCreated.rows.map((r) => r.orderId), ['o-6']);
  const capped = fakeIo({ input: { crosslyToken: TEST_TOKEN, maxItems: 1 }, fetchImpl: api([order(7), order(8)]) });
  await run(capped);
  assert.equal(capped.rows.length, 1);
});

test('every parcel: one row per parcel from the shipments list, voided labels marked', async () => {
  const parcels = {
    'o-1': [
      { carrier: 'USPS', service: 'Ground', trackingNumber: 'P1', labelCostCents: 540, voidedAt: null, trackingRegisteredAt: '2026-12-20T10:01:00Z' },
      { carrier: 'UPS', service: null, trackingNumber: 'P2', labelCostCents: 1250, voidedAt: '2026-12-21T00:00:00Z' },
    ],
  };
  const fetchImpl = api([order(1), order(2)], parcels);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, includeParcels: true }, fetchImpl });
  await run(io);
  assert.deepEqual(io.rows.map((r) => [r.orderId, r.parcel, r.parcels, r.trackingNumber, r.labelCost, r.voided]), [
    ['o-1', 1, 2, 'P1', 5.4, false], ['o-1', 2, 2, 'P2', 12.5, true], ['o-2', 1, 1, 'T2', 5.4, false],
  ]);
  assert.equal(io.rows[1].carrierStatus, null);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { maxItems: -3 } })), /"maxItems" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { until: 'soon' } })), /"until" must be a date/);
  await assert.rejects(run(fakeIo({ input: { dateField: 'updatedAt' } })), /Unknown dateField/);
  await assert.rejects(run(fakeIo({ input: { includeParcels: 'yes' } })), /"includeParcels" must be true or false/);
  await assert.rejects(run(fakeIo({ input: { since: '2026-12-10', until: '2026-12-01' } })), /"until" is before/);
});

test('a 429 is retried after Retry-After and the run goes on', async () => {
  let first = true;
  const fetchImpl = routeFetch((call) => {
    if (call.path === '/v1/me') return me;
    if (first) {
      first = false;
      return { status: 429, headers: { 'Retry-After': '2' }, body: { error: { code: 'rate_limited', message: 'slow down' } } };
    }
    return pageOf([order(1)], call, { totals: false });
  });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl });
  await run(io);
  assert.equal(io.rows.length, 1);
  assert.ok(io.sleeps.some((ms) => ms >= 2000));
});

test('inRange', () => {
  assert.equal(inRange({ shippedAt: null }, { dateField: 'shippedAt' }), true);
  assert.equal(inRange({ shippedAt: null }, { since: '2026-12-01', dateField: 'shippedAt' }), false);
});
