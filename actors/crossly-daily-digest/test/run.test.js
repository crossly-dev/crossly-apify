import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEMO_ROWS, digestText, run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, routeFetch } from '../src/shared/testing.js';

const HOOK = 'https://hooks.slack.com/services/T000/B000/SECRETHOOKVALUE';
const series = [
  { day: '2026-12-28', sales: 3, revenue: 142.5, netSalesCents: 14250, netProfitCents: 6120 },
  { day: '2026-12-29', sales: 1, revenue: 20, netSalesCents: 2000, netProfitCents: 800 },
];
const crossly = (overrides = {}) => (call) => {
  if (call.url.startsWith('https://hooks.slack.com')) return overrides.hook ?? { body: { ok: true } };
  const routes = {
    '/v1/me': { body: { userId: 'u1', scopes: ['analytics:read', 'inbox:read'] } },
    '/v1/analytics/timeseries': { body: { days: 2, granularity: 'day', series } },
    '/v1/analytics/today': { body: { checklist: { ordersToShip: 2, unreadMessages: 4, listingsStaleEnoughToRelist: 12, draftsWaiting: 6 }, inbox: {} } },
    '/v1/inbox/counts': { body: { openOffers: 1, unread: {} } },
    ...overrides.routes,
  };
  return routes[call.path];
};

test('without a token it writes the demo row and calls nothing, even with a notification URL', async () => {
  const io = fakeIo({ input: { notifyUrl: HOOK } });
  const result = await run(io);
  assert.equal(io.rows.length, 1);
  assert.deepEqual(io.rows[0], DEMO_ROWS[0]);
  assert.match(result.message, /Demo run/);
});

test('builds yesterday\'s digest from three reads and writes nothing to Crossly', async () => {
  const fetchImpl = routeFetch(crossly());
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, timezone: 'Europe/London' }, fetchImpl });
  const result = await run(io);
  assert.equal(io.rows.length, 1);
  const row = io.rows[0];
  assert.equal(row.date, '2026-12-28');
  assert.equal(row.sales, 3);
  assert.equal(row.revenue, 142.5);
  assert.equal(row.netProfit, 61.2);
  assert.equal(row.ordersToShip, 2);
  assert.equal(row.unreadMessages, 4);
  assert.equal(row.openOffers, 1);
  assert.equal(row.notified, false);
  assert.equal(fetchImpl.writes().length, 0);
  assert.equal(fetchImpl.calls.find((c) => c.path === '/v1/analytics/timeseries').query.tz, 'Europe/London');
  assert.match(result.message, /3 sales, revenue 142\.50, net profit 61\.20\. 2 orders to ship, 4 unread messages, 1 open offer\./);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('day=today uses the latest day', async () => {
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, day: 'today' }, fetchImpl: routeFetch(crossly()) });
  await run(io);
  assert.equal(io.rows[0].date, '2026-12-29');
  assert.equal(io.rows[0].sales, 1);
});

test('posts the digest to the notification URL and never records the URL', async () => {
  const fetchImpl = routeFetch(crossly());
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, notifyUrl: HOOK }, fetchImpl });
  await run(io);
  const hook = fetchImpl.calls.filter((c) => c.url === HOOK);
  assert.equal(hook.length, 1);
  assert.equal(hook[0].method, 'POST');
  assert.match(hook[0].body.text, /Crossly digest for 2026-12-28/);
  assert.equal(io.rows[0].notified, true);
  assert.equal(io.everything().includes('SECRETHOOKVALUE'), false);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('a failing notification URL is reported in the row and does not fail the run', async () => {
  const fetchImpl = routeFetch(crossly({ hook: { status: 500, body: {} } }));
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, notifyUrl: HOOK }, fetchImpl });
  const result = await run(io);
  assert.equal(io.rows.length, 1);
  assert.equal(io.rows[0].notified, false);
  assert.match(io.rows[0].notifyNote, /HTTP 500/);
  assert.equal(result.failed, undefined);
  assert.equal(io.everything().includes('SECRETHOOKVALUE'), false);
});

test('notifyOnlyIfActive sends nothing on a quiet day', async () => {
  const quiet = {
    routes: {
      '/v1/analytics/timeseries': { body: { days: 2, granularity: 'day', series: [{ day: '2026-12-28', sales: 0, revenue: 0, netSalesCents: 0, netProfitCents: 0 }, { day: '2026-12-29', sales: 0, revenue: 0, netSalesCents: 0, netProfitCents: 0 }] } },
      '/v1/analytics/today': { body: { checklist: { ordersToShip: 0, unreadMessages: 0, listingsStaleEnoughToRelist: 0, draftsWaiting: 0 }, inbox: {} } },
      '/v1/inbox/counts': { body: { openOffers: 0 } },
    },
  };
  const fetchImpl = routeFetch(crossly(quiet));
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, notifyUrl: HOOK, notifyOnlyIfActive: true }, fetchImpl });
  await run(io);
  assert.equal(fetchImpl.calls.filter((c) => c.url === HOOK).length, 0);
  assert.match(io.rows[0].notifyNote, /Nothing to report/);
});

test('a token without inbox:read still gets a digest, with open offers left out', async () => {
  const fetchImpl = routeFetch(crossly({ routes: { '/v1/inbox/counts': { status: 403, body: { error: { code: 'insufficient_scope', message: 'no' } } } } }));
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl });
  await run(io);
  assert.equal(io.rows[0].openOffers, null);
  assert.match(io.rows[0].notifyNote, /inbox:read/);
  assert.match(digestText(io.rows[0]), /open offers unknown/);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { notifyUrl: 'http://example.com/hook' } })), /"notifyUrl" must start with https/);
  await assert.rejects(run(fakeIo({ input: { notifyUrl: 'not a url' } })), /"notifyUrl" is not a valid URL/);
  await assert.rejects(run(fakeIo({ input: { day: 'tomorrow' } })), /Unknown day "tomorrow"/);
  await assert.rejects(run(fakeIo({ input: { notifyOnlyIfActive: 'yes' } })), /"notifyOnlyIfActive" must be true or false/);
});
