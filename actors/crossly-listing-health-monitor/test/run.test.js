import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEMO_ROWS, notificationText, readOptions, run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const HOOK = 'https://hooks.example.com/services/SECRET_HOOK_PATH';
const issue = (i, extra = {}) => ({ key: `k-${i}`, type: 'qty_mismatch', severity: 'medium', listingId: `l-${i}`, listingTitle: `Listing ${i}`, platform: 'ebay', reason: 'Quantity differs', fix: { verb: 'push_quantity', label: 'Push the right quantity' }, listedQuantity: 3, expectedQuantity: 1, ...extra });
const task = (i, extra = {}) => ({ id: `t-${i}`, bulkJobId: 'b1', verb: 'crosspost', state: 'failed', result: 'failed', platform: 'depop', listingId: `l-${i}`, title: `Listing ${i}`, startedAt: '2026-12-29T09:00:00.000Z', failedAt: '2026-12-29T09:01:00.000Z', failure: { headline: 'Needs details', advice: 'Add a brand', message: 'Brand is required', reason: 'invalid_details' }, ...extra });
const api = ({ issues = [], tasks = [], hookStatus = 200 } = {}) =>
  routeFetch((call) => {
    if (call.url.startsWith('https://hooks.example.com')) return { status: hookStatus, body: {} };
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['listings:read'] } };
    if (call.path === '/v1/listings/issues') return pageOf(call.query.type ? issues.filter((x) => x.type === call.query.type) : issues, call);
    if (call.path === '/v1/listings/publish-tasks') {
      const start = Number(call.query.cursor ?? 0);
      const size = 2;
      return { body: { data: tasks.slice(start, start + size), meta: { nextCursor: start + size < tasks.length ? String(start + size) : null } } };
    }
    return undefined;
  });

test('without a token it writes demo rows and calls nothing', async () => {
  const io = fakeIo({ input: { notifyUrl: HOOK } });
  await run(io);
  assert.deepEqual(io.rows, DEMO_ROWS);
  assert.deepEqual(Object.keys(DEMO_ROWS[0]), Object.keys(DEMO_ROWS[2]));
  assert.equal(io.everything().includes('SECRET_HOOK_PATH'), false);
});

test('issues (page by page) and failed publish tasks (cursor by cursor) become rows; only GETs go to Crossly', async () => {
  const fetchImpl = api({ issues: Array.from({ length: 130 }, (_, i) => issue(i)), tasks: [task(1), task(2), task(3)] });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, maxItems: 1000, failedWithinHours: 6 }, fetchImpl });
  const result = await run(io);
  assert.equal(io.rows.length, 133);
  const first = io.rows[0];
  assert.deepEqual([first.kind, first.id, first.type, first.suggestedFix, first.listedQuantity, first.expectedQuantity, first.dashboardUrl], ['issue', 'k-0', 'qty_mismatch', 'Push the right quantity', 3, 1, 'https://crossly.net/listings/l-0/edit']);
  const last = io.rows.at(-1);
  assert.deepEqual([last.kind, last.type, last.reason, last.suggestedFix, last.detail, last.since], ['failed_publish', 'crosspost', 'Needs details', 'Add a brand', 'invalid_details: Brand is required', '2026-12-29T09:01:00.000Z']);
  assert.deepEqual(fetchImpl.calls.filter((c) => c.path === '/v1/listings/issues').map((c) => c.query.page), ['1', '2']);
  const taskCalls = fetchImpl.calls.filter((c) => c.path === '/v1/listings/publish-tasks');
  assert.deepEqual(taskCalls.map((c) => c.query.cursor), [undefined, '2']);
  assert.deepEqual([taskCalls[0].query.state, taskCalls[0].query.order, taskCalls[0].query.failedSince], ['failed', 'failedAt', '2026-12-29T06:00:00.000Z']);
  assert.equal(fetchImpl.writes().length, 0);
  assert.deepEqual(io.values.SUMMARY.found, { issues: 130, failedPublishes: 3 });
  assert.deepEqual(io.values.SUMMARY.byType, { 'issue:qty_mismatch': 130, 'failed_publish:crosspost': 3 });
  assert.match(result.message, /^130 listing issues and 3 failed publishes in the last 6 h\.$/);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('filters: issue types, marketplace, what to include, and the row limit', async () => {
  const world = { issues: [issue(1), issue(2, { type: 'sold_but_live', platform: 'depop' }), issue(3, { type: 'price_drift' })], tasks: [task(1), task(2, { platform: 'ebay' })] };
  const one = api(world);
  const single = fakeIo({ input: { crosslyToken: TEST_TOKEN, issueTypes: ['sold_but_live'], includeFailedPublishes: false }, fetchImpl: one });
  await run(single);
  assert.deepEqual(single.rows.map((r) => r.id), ['k-2']);
  assert.equal(one.calls.find((c) => c.path === '/v1/listings/issues').query.type, 'sold_but_live');
  const two = fakeIo({ input: { crosslyToken: TEST_TOKEN, issueTypes: ['sold_but_live', 'price_drift'], includeFailedPublishes: false }, fetchImpl: api(world) });
  await run(two);
  assert.deepEqual(two.rows.map((r) => r.id), ['k-2', 'k-3']);
  const market = api(world);
  const ebay = fakeIo({ input: { crosslyToken: TEST_TOKEN, platform: 'ebay' }, fetchImpl: market });
  await run(ebay);
  assert.deepEqual(ebay.rows.filter((r) => r.kind === 'issue').map((r) => r.id), ['k-1', 'k-3']);
  assert.equal(market.calls.find((c) => c.path === '/v1/listings/publish-tasks').query.platform, 'ebay');
  const capped = fakeIo({ input: { crosslyToken: TEST_TOKEN, maxItems: 4 }, fetchImpl: api(world) });
  await run(capped);
  assert.equal(capped.rows.length, 4);
});

test('the notification is POSTed once when something is found, and its URL is never shown', async () => {
  const fetchImpl = api({ issues: [issue(1)], tasks: [task(1)] });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, notifyUrl: HOOK }, fetchImpl });
  const result = await run(io);
  const posts = fetchImpl.writes();
  assert.equal(posts.length, 1);
  assert.equal(posts[0].url, HOOK);
  assert.equal(posts[0].body.text, 'Crossly: 1 listing issue and 1 failed publish need attention\n- Listing 1 (ebay): Quantity differs. Push the right quantity\n- Listing 1 (depop): Needs details. Add a brand');
  assert.equal(posts[0].headers.Authorization, undefined); // the Crossly token never goes to the notification URL
  assert.equal(io.values.SUMMARY.notification.sent, true);
  assert.match(result.message, /Notification sent\.$/);
  assert.equal(io.everything().includes('SECRET_HOOK_PATH'), false);
});

test('nothing found: no notification unless notifyWhen is always; a failing URL does not fail the run', async () => {
  const quiet = api();
  await run(fakeIo({ input: { crosslyToken: TEST_TOKEN, notifyUrl: HOOK }, fetchImpl: quiet }));
  assert.equal(quiet.writes().length, 0);
  const always = api();
  await run(fakeIo({ input: { crosslyToken: TEST_TOKEN, notifyUrl: HOOK, notifyWhen: 'always' }, fetchImpl: always }));
  assert.match(always.writes()[0].body.text, /no listing issues and no failed publishes/);
  const broken = fakeIo({ input: { crosslyToken: TEST_TOKEN, notifyUrl: HOOK }, fetchImpl: api({ issues: [issue(1)], hookStatus: 500 }) });
  const result = await run(broken);
  assert.equal(broken.values.SUMMARY.notification.sent, false);
  assert.match(result.message, /could not be delivered/);
});

test('bad input is refused with a message that names the field', () => {
  assert.throws(() => readOptions({ issueTypes: ['broken'] }), /Unknown issueTypes "broken"/);
  assert.throws(() => readOptions({ failedWithinHours: 0 }), /"failedWithinHours" must be a whole number, between 1 and 720/);
  assert.throws(() => readOptions({ notifyUrl: 'ftp://x' }), /"notifyUrl" must start with https/);
  assert.match(notificationText(Array.from({ length: 11 }, (_, i) => ({ kind: 'issue', title: `t${i}`, platform: 'ebay', reason: 'r' }))), /- and 1 more$/);
});
