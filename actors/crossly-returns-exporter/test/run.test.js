import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inRange, run, toRow } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const me = { body: { userId: 'u1', scopes: ['orders:read'] } };
const ret = (i, extra = {}) => ({
  id: `ret-${i}`, source: 'record', platform: 'ebay', orderId: `ord-${i}`, purchaseId: `p-${i}`, reason: 'Wrong size, call me on +1 512 555 0100 or a@b.com',
  buyerNote: 'Please refund to jo@example.com', photoUrls: ['https://img.example/1.jpg'], state: 'open', awaitingParty: 'seller', actionable: false, respondBy: null,
  returnLabelUrl: 'https://label.example/x.pdf', returnTracking: { carrier: 'USPS', code: `T${i}`, status: 'in_transit', deliveredAt: null },
  createdAt: '2026-12-20T10:00:00Z', updatedAt: '2026-12-21T10:00:00Z', ...extra,
});
const api = (records, requests = []) =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return me;
    return pageOf(call.query.source === 'request' ? requests : records, call);
  });

test('without a token it writes demo rows and calls nothing', async () => {
  const io = fakeIo();
  const result = await run(io);
  assert.ok(io.rows.length > 0);
  assert.equal(io.values.SUMMARY.demo, true);
  assert.match(result.message, /Demo run/);
});

test('reads every page of records and requests, and outputs no buyer contact data, notes, photos or label links', async () => {
  const records = Array.from({ length: 130 }, (_, i) => ret(i));
  const requests = [ret('r1', { source: 'request', state: 'requested', actionable: true, respondBy: '2026-12-31T00:00:00Z' })];
  const fetchImpl = api(records, requests);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl });
  const result = await run(io);
  assert.equal(io.rows.length, 131);
  assert.equal(io.rows.filter((r) => r.kind === 'request').length, 1);
  assert.equal(fetchImpl.writes().length, 0);
  assert.ok(fetchImpl.calls.filter((c) => c.path === '/v1/returns' && !c.query.source).length >= 2, 'more than one page');
  assert.match(result.message, /131 return row/);
  const all = io.everything();
  for (const secret of [TEST_TOKEN, 'jo@example.com', 'a@b.com', '555 0100', 'img.example', 'label.example']) assert.equal(all.includes(secret), false, secret);
  assert.equal(io.rows[0].reason, 'Wrong size, call me on [removed] or [removed]');
  assert.equal(io.rows[0].returnTrackingCode, 'T0');
});

test('the date range filters on createdAt, status is passed to Crossly, requests can be left out, maxItems stops', async () => {
  const records = [ret(1, { createdAt: '2026-11-01T00:00:00Z' }), ret(2), ret(3), ret(4)];
  const fetchImpl = api(records, [ret('r', { source: 'request' })]);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, since: '2026-12-01', until: '2026-12-31', status: 'open', includeRequests: false, maxItems: 2 }, fetchImpl });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.returnId), ['ret-2', 'ret-3']);
  assert.ok(fetchImpl.calls.some((c) => c.query.status === 'open'));
  assert.equal(fetchImpl.calls.some((c) => c.query.source === 'request'), false);
  const days = fakeIo({ input: { crosslyToken: TEST_TOKEN, daysBack: 30, includeRequests: false }, fetchImpl: api([ret(1, { createdAt: '2026-11-01T00:00:00Z' }), ret(2)]) });
  await run(days);
  assert.deepEqual(days.rows.map((r) => r.returnId), ['ret-2']);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { maxItems: -1 } })), /"maxItems" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { since: 'last week' } })), /"since" must be a date/);
  await assert.rejects(run(fakeIo({ input: { status: 'pending' } })), /Unknown status "pending"/);
  await assert.rejects(run(fakeIo({ input: { includeRequests: 'yes' } })), /"includeRequests" must be true or false/);
});

test('helpers', () => {
  assert.equal(inRange('2026-12-10T00:00:00Z', '2026-12-01T00:00:00.000Z', undefined), true);
  assert.equal(inRange('2026-11-10T00:00:00Z', '2026-12-01T00:00:00.000Z', undefined), false);
  assert.equal(inRange(undefined, '2026-12-01T00:00:00.000Z', undefined), true);
  assert.equal(toRow({ id: 'x' }, 'record').returnTrackingCode, null);
});
