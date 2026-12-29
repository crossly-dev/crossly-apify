import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byUrgency, notificationText, run, toRow } from '../src/run.js';
import { TEST_TOKEN, fakeIo, fakeFetch, pageOf, routeFetch } from '../src/shared/testing.js';

const me = { body: { userId: 'u1', scopes: ['orders:read'] } };
// io.now() is 2026-12-29T12:00:00Z
const order = (i, extra = {}) => ({
  id: `id-${i}`, orderNumber: `CR-${i}`, platform: 'ebay', status: 'needs_fulfillment', itemTitle: `Item ${i}`, sku: `SKU-${i}`, quantity: 1,
  createdAt: '2026-12-27T10:00:00Z', needsFulfillmentAt: '2026-12-27T10:01:00Z', shipByAt: null, buyerEmail: 'buyer@example.com', buyerUsername: 'buyerjo',
  buyerAddress: { name: 'Jo Buyer', line1: '12 Secret Street', city: 'Austin', state: 'TX', zip: '78701', country: 'US', phone: '+1 512 555 0100' }, ...extra,
});

const queue = (byStatus) =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return me;
    return pageOf(byStatus[call.query.status] ?? [], call, { totals: false });
  });

test('without a token it writes demo rows and calls nothing', async () => {
  const io = fakeIo();
  const result = await run(io);
  assert.ok(io.rows.length > 0);
  assert.equal(io.values.SUMMARY.demo, true);
  assert.match(result.message, /Demo run/);
});

test('reads every page of every queue status, flags overdue and due soon, sorts by urgency, drops buyer data', async () => {
  const many = Array.from({ length: 130 }, (_, i) => order(i, { shipByAt: '2026-12-31T00:00:00Z' }));
  const fetchImpl = queue({
    needs_fulfillment: [...many, order(900, { shipByAt: '2026-12-28T12:00:00Z' }), order(901, { shipByAt: '2026-12-29T20:00:00Z' })],
    label_purchased: [order(902, { status: 'label_purchased', shipByAt: '2026-12-29T18:00:00Z', carrier: 'USPS', trackingNumber: 'T1' })],
  });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, dueWithinHours: 12 }, fetchImpl });
  const result = await run(io);
  assert.equal(io.rows.length, 133);
  assert.deepEqual(io.rows.slice(0, 3).map((r) => [r.orderNumber, r.overdue, r.dueSoon, r.hoursUntilShipBy]), [
    ['CR-900', true, false, -24], ['CR-902', false, true, 6], ['CR-901', false, true, 8],
  ]);
  assert.equal(io.values.SUMMARY.overdue, 1);
  assert.equal(io.values.SUMMARY.dueSoon, 2);
  assert.equal(fetchImpl.writes().length, 0);
  assert.ok(fetchImpl.calls.some((c) => c.query.status === 'label_purchased' && c.query.sort === 'needsFulfillmentAt'));
  assert.ok(fetchImpl.calls.filter((c) => c.query.status === 'needs_fulfillment').length >= 2, 'more than one page');
  assert.match(result.message, /133 order\(s\) waiting to ship: 1 overdue, 2 due within 12 h/);
  const everything = io.everything();
  for (const secret of [TEST_TOKEN, 'buyer@example.com', 'buyerjo', 'Jo Buyer', '12 Secret Street', '78701', '555 0100']) assert.equal(everything.includes(secret), false, secret);
  assert.equal(io.rows[0].shipToCity, 'Austin');
});

test('maxItems stops the read and onlyLate writes only urgent rows', async () => {
  const all = Array.from({ length: 50 }, (_, i) => order(i, { shipByAt: i < 3 ? '2026-12-01T00:00:00Z' : null }));
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, maxItems: 10, onlyLate: true, statuses: ['needs_fulfillment'] }, fetchImpl: queue({ needs_fulfillment: all }) });
  await run(io);
  assert.equal(io.rows.length, 3);
  assert.equal(io.values.SUMMARY.total, 10);
  assert.equal(io.values.SUMMARY.noDeadline, 7);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { maxItems: -1 } })), /"maxItems" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { dueWithinHours: 0 } })), /"dueWithinHours" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { statuses: ['shipped'] } })), /"statuses" must be a list/);
  await assert.rejects(run(fakeIo({ input: { notifyUrl: 'http://x.example/hook' } })), /"notifyUrl" must start with https/);
  await assert.rejects(run(fakeIo({ input: { notifyWhen: 'never' } })), /Unknown notifyWhen/);
});

test('the notification goes out only when something is late, never contains buyer data or shows the URL', async () => {
  const hook = 'https://hooks.slack.com/services/T000/B000/SECRETHOOK';
  const sent = [];
  const fetchImpl = async (url, init) => {
    if (String(url).startsWith(hook)) {
      sent.push(JSON.parse(init.body));
      return new Response('ok');
    }
    return routeFetch((call) => (call.path === '/v1/me' ? me : pageOf([order(1, { shipByAt: '2026-12-29T00:00:00Z' })], call, { totals: false })))(url, init);
  };
  const late = fakeIo({ input: { crosslyToken: TEST_TOKEN, notifyUrl: hook, statuses: ['needs_fulfillment'] }, fetchImpl });
  await run(late);
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /1 order\(s\) waiting, 1 overdue/);
  assert.match(sent[0].text, /CR-1/);
  assert.equal(JSON.stringify(sent).includes('buyer@example.com'), false);
  assert.equal(late.values.SUMMARY.notificationSent, true);
  assert.equal(late.everything().includes('SECRETHOOK'), false);

  const calm = fakeIo({
    input: { crosslyToken: TEST_TOKEN, notifyUrl: hook, statuses: ['needs_fulfillment'] },
    fetchImpl: async (url, init) => (String(url).startsWith(hook) ? (sent.push('x'), new Response('ok')) : routeFetch((c) => (c.path === '/v1/me' ? me : pageOf([order(2)], c, { totals: false })))(url, init)),
  });
  await run(calm);
  assert.equal(sent.length, 1, 'nothing late: no second notification');
});

test('a failing notification URL is reported without the URL and does not lose the rows', async () => {
  const hook = 'https://example.com/hook?key=SECRETHOOK';
  const fetchImpl = async (url, init) => {
    if (String(url).startsWith('https://example.com')) throw new Error(`connect failed ${url}`);
    return routeFetch((c) => (c.path === '/v1/me' ? me : pageOf([order(1, { shipByAt: '2026-12-29T00:00:00Z' })], c, { totals: false })))(url, init);
  };
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, notifyUrl: hook, statuses: ['needs_fulfillment'] }, fetchImpl });
  await run(io);
  assert.equal(io.rows.length, 1);
  assert.equal(io.values.SUMMARY.notificationSent, false);
  assert.equal(io.everything().includes('SECRETHOOK'), false);
});

test('a bad token is refused with a clear message', async () => {
  const fetchImpl = fakeFetch({ status: 401, body: { error: { code: 'unauthorized', message: 'bad token' } } });
  await assert.rejects(run(fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl })), /rejected the token/);
});

test('helpers: ordering and text', () => {
  const now = Date.parse('2026-12-29T12:00:00Z');
  const rows = [toRow(order(1), now, 24), toRow(order(2, { shipByAt: '2026-12-30T12:00:00Z' }), now, 24), toRow(order(3, { shipByAt: '2026-12-29T00:00:00Z' }), now, 24)];
  assert.deepEqual(rows.sort(byUrgency).map((r) => r.orderNumber), ['CR-3', 'CR-2', 'CR-1']);
  assert.match(notificationText(rows, { total: 3, overdue: 1, dueSoon: 1 }, 24), /12 h overdue/);
});
