import assert from 'node:assert/strict';
import { test } from 'node:test';
import { redactText } from '../src/redact.js';
import { run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const me = { body: { userId: 'u1', scopes: ['*'] } };
const conv = (i, extra = {}) => ({
  id: `c-${i}`, platform: 'ebay', buyerUsername: `buyer_${i}`, listingId: null, orderId: null, status: 'open', labels: [], isRead: true, isStarred: false, isHidden: false,
  hasOffer: false, createdAt: '2026-12-01T00:00:00.000Z', lastMessageAt: '2026-12-02T00:00:00.000Z', firstUnansweredAt: i % 2 ? '2026-12-02T00:00:00.000Z' : null,
  buyerAvatarUrl: 'https://x/avatar.png', buyerPlatformId: 'plat-secret-id', subject: 'Subject with private words', platformConversationUrl: 'https://x/conv', ...extra,
});
const msgs = (n) => Array.from({ length: n }, (_, i) => ({ id: `m-${i}`, conversationId: 'c', sender: i % 2 ? 'seller' : 'buyer', body: i === n - 1 ? 'Mail me at jane@example.com or call +1 (555) 123-4567, I live at 12 Oak Street' : `hello ${i}`, sentAt: `2026-12-02T00:${String(i % 60).padStart(2, '0')}:00.000Z`, deliveryStatus: 'sent' }));

const api = (all, perConversation = 5) =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return me;
    if (call.path === '/v1/conversations') return pageOf(all, call);
    if (call.path.endsWith('/messages')) return pageOf(msgs(perConversation), call);
    return undefined;
  });

test('without a token it writes demo rows and calls nothing', async () => {
  const io = fakeIo();
  const result = await run(io);
  assert.ok(io.rows.length > 0);
  assert.equal(io.values.SUMMARY.demo, true);
  assert.match(result.message, /Demo run/);
});

test('reads every page, adds counts and last-message metadata, and outputs no message text by default', async () => {
  const all = Array.from({ length: 130 }, (_, i) => conv(i));
  const fetchImpl = api(all);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl });
  const result = await run(io);
  assert.equal(io.rows.length, 130);
  assert.equal(fetchImpl.calls.filter((c) => c.path === '/v1/conversations').length, 2);
  assert.equal(fetchImpl.writes().length, 0);
  const r = io.rows[1];
  assert.deepEqual([r.messageCount, r.buyerMessageCount, r.sellerMessageCount, r.lastMessageSender, r.needsReply, r.messagesTruncated], [5, 3, 2, 'buyer', true, false]);
  assert.ok(r.lastMessageChars > 10);
  assert.equal('lastMessageText' in r, false);
  assert.equal('messages' in r, false);
  assert.match(result.message, /130 conversation/);
  const text = io.everything();
  for (const secret of [TEST_TOKEN, 'jane@example.com', '555', 'Oak Street', 'avatar.png', 'plat-secret-id', 'Subject with private words', 'hello 0']) assert.equal(text.includes(secret), false, secret);
});

test('only the explicit input turns message text on, and contact details are removed from it', async () => {
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, includeMessageText: true, maxMessagesInRow: 2 }, fetchImpl: api([conv(1)]) });
  const result = await run(io);
  const r = io.rows[0];
  assert.match(r.lastMessageText, /\[email removed\]/);
  assert.match(r.lastMessageText, /\[phone removed\]/);
  assert.match(r.lastMessageText, /\[address removed\]/);
  assert.equal(r.messages.length, 2);
  const text = io.everything();
  for (const secret of ['jane@example.com', '123-4567', 'Oak Street']) assert.equal(text.includes(secret), false, secret);
  assert.match(result.message, /Message text is included/);
  await assert.rejects(run(fakeIo({ input: { includeMessageText: true, countMessages: false } })), /"includeMessageText" needs "countMessages"/);
});

test('the per-conversation message cap marks the row truncated; needsReplyOnly and maxItems apply', async () => {
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, maxMessagesPerConversation: 3 }, fetchImpl: api([conv(1)], 8) });
  await run(io);
  assert.deepEqual([io.rows[0].messageCount, io.rows[0].messagesTruncated], [3, true]);
  const all = [conv(1), conv(2), conv(3), conv(5)];
  const reply = fakeIo({ input: { crosslyToken: TEST_TOKEN, needsReplyOnly: true, countMessages: false }, fetchImpl: api(all) });
  await run(reply);
  assert.deepEqual(reply.rows.map((r) => r.id), ['c-1', 'c-3', 'c-5']);
  assert.equal(reply.rows[0].messageCount, null);
  const capped = fakeIo({ input: { crosslyToken: TEST_TOKEN, maxItems: 2, countMessages: false }, fetchImpl: api(all) });
  await run(capped);
  assert.equal(capped.rows.length, 2);
});

test('a conversation whose messages cannot be read still gets a row', async () => {
  const fetchImpl = routeFetch((call) => {
    if (call.path === '/v1/me') return me;
    if (call.path === '/v1/conversations') return pageOf([conv(1)], call);
    return { status: 404, body: { error: { code: 'not_found', message: 'gone' } } };
  });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl });
  await run(io);
  assert.equal(io.rows.length, 1);
  assert.equal(io.rows[0].messageCount, null);
});

test('redactText removes emails, phones and street addresses and keeps ordinary text', () => {
  assert.equal(redactText('Is it still available? I can pay 45.50 today'), 'Is it still available? I can pay 45.50 today');
  assert.equal(redactText('write a@b.co'), 'write [email removed]');
  assert.equal(redactText('call 555 123 4567 now'), 'call [phone removed] now');
  assert.equal(redactText('ship to 99 Main Street Apt 4'), 'ship to [address removed]');
  assert.equal(redactText(null), null);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { maxItems: -1 } })), /"maxItems" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { includeMessageText: 'yes' } })), /"includeMessageText" must be true or false/);
  await assert.rejects(run(fakeIo({ input: { maxMessagesPerConversation: 0 } })), /"maxMessagesPerConversation"/);
  await assert.rejects(run(fakeIo({ input: { since: 'yesterday' } })), /"since" must be a date/);
});
