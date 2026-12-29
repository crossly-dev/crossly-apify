import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fillText, run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const conv = (i, extra = {}) => ({ id: `c-${i}`, platform: 'ebay', buyerUsername: `buyer_${i}`, isHidden: false, firstUnansweredAt: '2026-12-20T00:00:00.000Z', lastMessageAt: '2026-12-20T00:00:00.000Z', buyerAvatarUrl: 'https://x/secret.png', subject: 'private subject', ...extra });
const CANNED = { cannedResponses: [{ id: 'r1', name: 'Shipping delay', body: 'Hi {{buyer}}, your item ships tomorrow.', sortOrder: 0, surface: 'inbox' }, { id: 'r2', name: 'Thanks', body: 'Thanks!', sortOrder: 1, surface: 'inbox' }] };

const api = (all, { send } = {}) =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['*'] } };
    if (call.path === '/v1/inbox/canned-responses') return { body: CANNED };
    if (call.path === '/v1/conversations') return pageOf(all, call, { totals: false });
    if (call.method === 'POST') return send ? send(call) : { body: { id: 'm1', conversationId: 'x', sender: 'seller', body: call.body.body, sentAt: '2026-12-29T12:00:00Z', deliveryStatus: 'sending', jobId: 'j1' } };
    return undefined;
  });
const LIVE = { dryRun: false, confirmChanges: true };

test('the default is a dry run: it shows the message per conversation and sends nothing', async () => {
  const fetchImpl = api([conv(1), conv(2), conv(3, { firstUnansweredAt: null }), conv(4, { isHidden: true })]);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, cannedResponseName: 'shipping DELAY' }, fetchImpl });
  const result = await run(io);
  assert.equal(fetchImpl.writes().length, 0);
  assert.deepEqual(io.rows.map((r) => [r.targetId, r.result, r.after.message]), [['c-1', 'would_change', 'Hi buyer_1, your item ships tomorrow.'], ['c-2', 'would_change', 'Hi buyer_2, your item ships tomorrow.']]);
  assert.match(result.message, /^Dry run/);
  assert.match(io.rows[0].note, /only in a live run/);
});

test('without a token it previews a given text offline; a live run needs confirmation and a token; saved replies need a token', async () => {
  const offline = fakeIo({ input: { text: 'Hello {{buyer}}' } });
  await run(offline);
  assert.ok(offline.rows.length > 0 && offline.rows.every((r) => r.result === 'would_change'));
  await assert.rejects(run(fakeIo({ input: { cannedResponseName: 'x' } })), /only "text" can be previewed/);
  await assert.rejects(run(fakeIo({ input: { text: 'x', crosslyToken: TEST_TOKEN, dryRun: false } })), /"Confirm changes" is not ticked/);
  await assert.rejects(run(fakeIo({ input: { text: 'x', ...LIVE } })), /Missing Crossly token/);
});

test('a confirmed run sends once per conversation with an Idempotency-Key, within the low cap, and hides the token', async () => {
  const fetchImpl = api(Array.from({ length: 8 }, (_, i) => conv(i)));
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, text: 'Thanks for your message', ...LIVE, maxChanges: 3 }, fetchImpl });
  await run(io);
  const writes = fetchImpl.writes();
  assert.equal(writes.length, 3);
  assert.equal(writes[0].path, '/v1/conversations/c-0/messages');
  assert.deepEqual(writes[0].body, { body: 'Thanks for your message' });
  assert.equal(new Set(writes.map((w) => w.headers['Idempotency-Key'])).size, 3);
  for (const w of writes) assert.match(w.headers['Idempotency-Key'], /^crossly-apify-[0-9a-f]{40}$/);
  assert.equal(io.rows.filter((r) => r.result === 'changed').length, 3);
  assert.equal(io.rows.filter((r) => r.result === 'skipped').length, 5);
  const text = io.everything();
  for (const secret of [TEST_TOKEN, 'secret.png', 'private subject']) assert.equal(text.includes(secret), false);
});

test('a failed or undeliverable send is reported and the run goes on', async () => {
  const send = (call) => (call.path.includes('/c-0/')
    ? { status: 422, body: { error: { code: 'reply_not_supported', message: 'thread cannot take a reply' } } }
    : call.path.includes('/c-1/')
      ? { body: { id: 'm', deliveryStatus: 'failed' } }
      : { body: { id: 'm', deliveryStatus: 'sending' } });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, text: 'Hi', ...LIVE }, fetchImpl: api([conv(0), conv(1), conv(2)], { send }) });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['failed', 'failed', 'changed']);
  assert.match(io.rows[0].error, /reply_not_supported/);
  assert.match(io.rows[1].error, /delivery failed/);
});

test('reads more than one page and maxConversationsToScan stops the read', async () => {
  const many = Array.from({ length: 250 }, (_, i) => conv(i));
  const fetchImpl = api(many);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, text: 'Hi', maxConversationsToScan: 250, maxChanges: 25 }, fetchImpl });
  await run(io);
  assert.equal(fetchImpl.calls.filter((c) => c.path === '/v1/conversations').length, 3);
  assert.equal(io.rows.length, 250);
  const capped = api(many);
  await run(fakeIo({ input: { crosslyToken: TEST_TOKEN, text: 'Hi', maxConversationsToScan: 120 }, fetchImpl: capped }));
  assert.equal(capped.calls.filter((c) => c.path === '/v1/conversations').length, 2);
});

test('an unknown saved reply, and bad input, are refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { crosslyToken: TEST_TOKEN, cannedResponseName: 'nope' }, fetchImpl: api([]) })), /No saved reply matches name "nope".*Shipping delay/);
  const byId = fakeIo({ input: { crosslyToken: TEST_TOKEN, cannedResponseId: 'r2' }, fetchImpl: api([conv(1)]) });
  await run(byId);
  assert.equal(byId.rows[0].after.message, 'Thanks!');
  await assert.rejects(run(fakeIo({ input: {} })), /Nothing to send/);
  await assert.rejects(run(fakeIo({ input: { text: 'a', cannedResponseName: 'b' } })), /not both/);
  await assert.rejects(run(fakeIo({ input: { text: 'a', maxChanges: 99 } })), /"maxChanges" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { text: 'a', since: 'x' } })), /"since" must be a date/);
  assert.equal(fillText('Hi {{ buyer }}', ''), 'Hi there');
});
