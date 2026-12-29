import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEMO_ROWS, notificationText, readOptions, run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const HOOK = 'https://hooks.example.com/services/SECRET_HOOK_PATH';
const offer = (i, extra = {}) => ({ id: `of-${i}`, platform: 'ebay', title: `Item ${i}`, offerCents: 2500, status: 'open', receivedAt: '2026-12-29T06:00:00.000Z', createdAt: '2026-12-29T06:00:05.000Z', expiresAt: '2026-12-30T06:00:00.000Z', ...extra });
const conversation = (i, extra = {}) => ({ id: `cv-${i}`, platform: 'depop', subject: `Question ${i}`, buyerUsername: `buyer_${i}`, status: 'open', hasOffer: false, firstUnansweredAt: '2026-12-27T12:00:00.000Z', platformConversationUrl: 'https://example.com/m/1', ...extra });
const api = ({ offers = [], conversations = [], hookStatus = 200, scopes = ['inbox:read'] } = {}) =>
  routeFetch((call) => {
    if (call.url.startsWith('https://hooks.example.com')) return { status: hookStatus, body: {} };
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes } };
    if (call.path === '/v1/offers/received') return pageOf(offers, call, { totals: false });
    if (call.path === '/v1/inbox') return pageOf(conversations, call, { totals: false });
    if (call.path === '/v1/inbox/counts') return { body: { unread: { total: 3 }, needsReply: { total: 2 }, openOffers: 1 } };
    return undefined;
  });

test('without a token it writes demo rows, calls nothing and does not use the notification URL', async () => {
  const io = fakeIo({ input: { notifyUrl: HOOK } });
  await run(io);
  assert.deepEqual(io.rows, DEMO_ROWS);
  assert.deepEqual(Object.keys(DEMO_ROWS[0]), Object.keys(DEMO_ROWS[1]));
  assert.equal(io.everything().includes('SECRET_HOOK_PATH'), false);
});

test('open offers and needs-reply conversations become rows; all pages are read; only GETs go to Crossly', async () => {
  const offers = [...Array.from({ length: 105 }, (_, i) => offer(i)), offer('done', { status: 'accepted' })];
  const fetchImpl = api({ offers, conversations: [conversation(1), conversation(2, { hasOffer: true, offerAmount: '30.00', offerStatus: 'pending' })] });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, maxItems: 500 }, fetchImpl });
  const result = await run(io);
  assert.equal(io.rows.filter((r) => r.kind === 'offer').length, 105);
  const first = io.rows[0];
  assert.deepEqual([first.amount, first.status, first.hoursWaiting, first.hoursToExpiry], [25, 'open', 6, 18]);
  const withOffer = io.rows.at(-1);
  assert.deepEqual([withOffer.kind, withOffer.amount, withOffer.status, withOffer.buyerUsername, withOffer.hoursWaiting], ['conversation', 30, 'offer pending', 'buyer_2', 48]);
  const offerCalls = fetchImpl.calls.filter((c) => c.path === '/v1/offers/received');
  assert.deepEqual(offerCalls.map((c) => c.query.page), ['1', '2']);
  assert.equal(offerCalls[0].query.createdSince, '2026-12-15T12:00:00.000Z'); // 14 days before the run's clock
  assert.equal(fetchImpl.calls.find((c) => c.path === '/v1/inbox').query.filter, 'needs_reply');
  assert.equal(fetchImpl.writes().length, 0);
  assert.deepEqual(io.values.SUMMARY.found, { offers: 105, conversations: 2 });
  assert.equal(io.values.SUMMARY.inboxCounts.openOffers, 1);
  assert.match(result.message, /^105 open offers and 2 conversations waiting for a reply\.$/);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('filters: minimum wait, marketplace, what to include, and the row limit', async () => {
  const world = { offers: [offer(1), offer(2, { receivedAt: '2026-12-20T00:00:00.000Z' })], conversations: [conversation(1), conversation(2, { platform: 'ebay' })] };
  const waited = fakeIo({ input: { crosslyToken: TEST_TOKEN, minHoursWaiting: 24 }, fetchImpl: api(world) });
  await run(waited);
  assert.deepEqual(waited.rows.map((r) => r.id), ['of-2', 'cv-1', 'cv-2']);
  const onlyEbay = fakeIo({ input: { crosslyToken: TEST_TOKEN, platform: 'ebay', includeOffers: false }, fetchImpl: api(world) });
  await run(onlyEbay);
  assert.deepEqual(onlyEbay.rows.map((r) => r.id), ['cv-2']);
  const capped = fakeIo({ input: { crosslyToken: TEST_TOKEN, maxItems: 1 }, fetchImpl: api(world) });
  await run(capped);
  assert.equal(capped.rows.length, 1);
});

test('the notification is POSTed once when something is found, and its URL is never shown', async () => {
  const fetchImpl = api({ offers: [offer(1)], conversations: [conversation(1)] });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, notifyUrl: HOOK }, fetchImpl });
  const result = await run(io);
  const posts = fetchImpl.writes();
  assert.equal(posts.length, 1);
  assert.equal(posts[0].url, HOOK);
  assert.match(posts[0].body.text, /^Crossly: 1 open offer and 1 conversation waiting for a reply\n- Message from buyer_1: "Question 1" \(depop, waiting 2 d\)\n- Offer 25 on "Item 1" \(ebay, waiting 6 h\)$/);
  assert.equal(posts[0].body.data.items.length, 2);
  assert.equal(posts[0].headers.Authorization, undefined); // the Crossly token never goes to the notification URL
  assert.equal(io.values.SUMMARY.notification.sent, true);
  assert.match(result.message, /Notification sent\.$/);
  assert.equal(io.everything().includes('SECRET_HOOK_PATH'), false);
  assert.equal(JSON.stringify(posts[0].body).includes(TEST_TOKEN), false);
});

test('nothing found: no notification unless notifyWhen is always; a failing URL does not fail the run', async () => {
  const quiet = api();
  await run(fakeIo({ input: { crosslyToken: TEST_TOKEN, notifyUrl: HOOK }, fetchImpl: quiet }));
  assert.equal(quiet.writes().length, 0);
  const always = api();
  await run(fakeIo({ input: { crosslyToken: TEST_TOKEN, notifyUrl: HOOK, notifyWhen: 'always' }, fetchImpl: always }));
  assert.match(always.writes()[0].body.text, /no open offers and nothing waiting/);

  const broken = fakeIo({ input: { crosslyToken: TEST_TOKEN, notifyUrl: HOOK }, fetchImpl: api({ offers: [offer(1)], hookStatus: 500 }) });
  const result = await run(broken);
  assert.equal(broken.rows.length, 1);
  assert.equal(broken.values.SUMMARY.notification.sent, false);
  assert.match(result.message, /could not be delivered/);
  assert.equal(result.failed, undefined);
});

test('bad input and a token without an inbox scope are refused', async () => {
  assert.throws(() => readOptions({ notifyUrl: 'http://example.com/hook' }), /"notifyUrl" must start with https/);
  assert.throws(() => readOptions({ offerStatuses: ['open', 'maybe'] }), /Unknown offerStatuses "maybe"/);
  assert.throws(() => readOptions({ minHoursWaiting: -1 }), /"minHoursWaiting"/);
  assert.throws(() => readOptions({ notifyWhen: 'never' }), /Unknown notifyWhen/);
  await assert.rejects(run(fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl: api({ scopes: ['orders:read'] }) })), /needs one of these scopes: inbox:read, messages:read/);
  assert.match(notificationText(Array.from({ length: 12 }, (_, i) => ({ kind: 'offer', amount: 1, title: `t${i}`, platform: 'ebay', hoursWaiting: i }))), /- and 2 more$/);
});
