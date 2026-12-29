import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run, toRow } from '../src/run.js';
import { TEST_TOKEN, fakeFetch, fakeIo, routeFetch } from '../src/shared/testing.js';

const me = { body: { userId: 'u1', scopes: ['orders:read'] } };
// io.now() is 2026-12-29T12:00:00Z
const req = (i, extra = {}) => ({
  eventId: `ev-${i}`, orderId: `ord-${i}`, platform: 'ebay', state: 'open', eventStatus: 'asked', requestedAt: '2026-12-29T08:00:00Z', respondBy: '2026-12-30T12:00:00Z',
  reason: 'Wrong item, write to buyer@example.com', title: `Item ${i}`, buyer: 'buyerjo', refund: { amount: 40, currency: 'USD' }, canApprove: true, approveOnPlatform: true,
  declineOnPlatform: false, response: null, ...extra,
});
const api = (list) => routeFetch((call) => (call.path === '/v1/me' ? me : { body: { data: list } }));

test('without a token it writes a demo row and calls nothing', async () => {
  const io = fakeIo();
  const result = await run(io);
  assert.ok(io.rows.length > 0);
  assert.equal(io.values.SUMMARY.demo, true);
  assert.match(result.message, /Demo run/);
});

test('lists open requests, flags a passed deadline, hides the buyer, reads only', async () => {
  const fetchImpl = api([req(1), req(2, { respondBy: '2026-12-29T06:00:00Z' }), req(3, { state: 'approved' }), req(4, { respondBy: null })]);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl });
  const result = await run(io);
  assert.deepEqual(io.rows.map((r) => [r.eventId, r.hoursUntilRespondBy, r.overdue]), [['ev-1', 24, false], ['ev-2', -6, true], ['ev-4', null, false]]);
  assert.equal(fetchImpl.writes().length, 0);
  assert.match(result.message, /3 open cancel request\(s\), 1 past the deadline/);
  const all = io.everything();
  for (const secret of [TEST_TOKEN, 'buyerjo', 'buyer@example.com']) assert.equal(all.includes(secret), false, secret);
  assert.equal(io.rows[0].reason, 'Wrong item, write to [removed]');
  assert.equal(io.rows[0].refundAmount, 40);
});

test('onlyOpen can be turned off and maxItems stops the list', async () => {
  const all = [req(1), req(2, { state: 'declined' }), req(3)];
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, onlyOpen: false, maxItems: 2 }, fetchImpl: api(all) });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.state), ['open', 'declined']);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { maxItems: 'many' } })), /"maxItems" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { onlyOpen: 'yes' } })), /"onlyOpen" must be true or false/);
  await assert.rejects(run(fakeIo({ input: { notifyUrl: 'ftp://x.example' } })), /"notifyUrl" must start with https/);
  await assert.rejects(run(fakeIo({ input: { notifyWhen: 'never' } })), /Unknown notifyWhen/);
});

test('retries a 503 on the list', async () => {
  const fetchImpl = fakeFetch(me, { status: 503, body: { error: { code: 'unavailable', message: 'later' } } }, { body: { data: [req(1)] } });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl });
  await run(io);
  assert.equal(io.rows.length, 1);
  assert.ok(io.sleeps.length >= 1);
});

test('the notification goes out only when a request is open, without buyer data, and never shows its URL', async () => {
  const hook = 'https://discord.com/api/webhooks/1/SECRETHOOK';
  const sent = [];
  const make = (list) => async (url, init) => {
    if (String(url).startsWith(hook)) {
      sent.push(JSON.parse(init.body));
      return new Response(null, { status: 204 });
    }
    return api(list)(url, init);
  };
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, notifyUrl: hook }, fetchImpl: make([req(1)]) });
  await run(io);
  assert.equal(sent.length, 1);
  assert.match(sent[0].content, /1 buyer cancel request/);
  assert.equal(JSON.stringify(sent).includes('buyerjo'), false);
  assert.equal(io.values.SUMMARY.notificationSent, true);
  assert.equal(io.everything().includes('SECRETHOOK'), false);
  await run(fakeIo({ input: { crosslyToken: TEST_TOKEN, notifyUrl: hook }, fetchImpl: make([]) }));
  assert.equal(sent.length, 1, 'nothing open: no notification');
});

test('toRow keeps a missing refund as null', () => {
  assert.equal(toRow({ eventId: 'x', state: 'open' }, Date.now()).refundAmount, null);
});
