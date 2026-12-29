import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readOptions, run, toRow } from '../src/run.js';
import { TEST_TOKEN, fakeIo, routeFetch } from '../src/shared/testing.js';

const event = (i, over = {}) => ({
  id: `ev-${i}`, createdAt: `2026-12-2${i % 9}T10:00:00Z`, category: 'inventory', action: 'create', source: 'api', status: 'success', targetType: 'inventory_item', targetId: `t-${i}`,
  platform: null, errorMessage: null, visibility: 'seller',
  detail: { secretish: 'x' }, debug: { trace: 'y' }, metadata: { m: 1 },
  view: { key: 'inventory.create', area: 'inventory', title: `Added ${i}`, sentence: `Added item ${i}`, by: { label: 'You' }, internal: false },
  ...over,
});
function api(all, calls = []) {
  return routeFetch((call) => {
    calls.push(call);
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['activity:read'] } };
    if (call.path === '/v1/action-log') {
      const start = call.query.cursor ? Number(call.query.cursor) : 0;
      const limit = Number(call.query.limit);
      const next = start + limit < all.length ? String(start + limit) : null;
      return { body: { data: all.slice(start, start + limit), pagination: { limit, total: all.length, nextCursor: next } } };
    }
    return undefined;
  });
}

test('without a token it writes demo rows and calls nothing', async () => {
  const io = fakeIo();
  const result = await run(io);
  assert.ok(io.rows.length >= 2);
  assert.match(result.message, /Demo run/);
});

test('follows the cursor across pages, sends the range and filters, copies only plain fields, hides the token', async () => {
  const all = Array.from({ length: 450 }, (_, i) => event(i));
  const calls = [];
  const fetchImpl = api(all, calls);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, since: '2026-12-01', until: '2026-12-30', area: 'inventory', status: 'success', platform: 'EBAY', maxItems: 0 }, fetchImpl });
  const result = await run(io);
  assert.equal(io.rows.length, 450);
  const logCalls = calls.filter((c) => c.path === '/v1/action-log');
  assert.equal(logCalls.length, 3);
  assert.deepEqual([logCalls[0].query.since, logCalls[0].query.until, logCalls[0].query.area, logCalls[0].query.status, logCalls[0].query.platform, logCalls[0].query.limit], ['2026-12-01T00:00:00.000Z', '2026-12-30T00:00:00.000Z', 'inventory', 'success', 'ebay', '200']);
  assert.equal(fetchImpl.writes().length, 0);
  const text = JSON.stringify(io.rows);
  assert.equal(text.includes('secretish'), false);
  assert.equal(text.includes('trace'), false);
  assert.deepEqual(Object.keys(io.rows[0]), Object.keys(toRow(all[0])));
  assert.match(result.message, /Exported 450/);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('maxItems stops the export and says more events match; internal events are skipped', async () => {
  const all = [event(1), event(2, { view: { ...event(2).view, internal: true } }), ...Array.from({ length: 20 }, (_, i) => event(i + 3))];
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, maxItems: 5 }, fetchImpl: api(all) });
  const result = await run(io);
  assert.equal(io.rows.length, 5);
  assert.equal(io.rows.some((r) => r.id === 'ev-2'), false);
  assert.equal(io.values.SUMMARY.stoppedAtLimit, true);
  assert.match(result.message, /limit was reached/);
});

test('daysBack sets the start of the range from the clock; bad input names the field', async () => {
  assert.equal(readOptions({ daysBack: 2 }, Date.parse('2026-12-29T12:00:00Z')).since, '2026-12-27T12:00:00.000Z');
  await assert.rejects(run(fakeIo({ input: { since: '2026-12-10', until: '2026-12-01' } })), /"until" must be later than "since"/);
  await assert.rejects(run(fakeIo({ input: { since: 'last week' } })), /"since" must be a date/);
  await assert.rejects(run(fakeIo({ input: { area: 'moon' } })), /Unknown area "moon"/);
  await assert.rejects(run(fakeIo({ input: { daysBack: 0 } })), /"daysBack" must be a whole number/);
});

test('a missing scope is refused and a 5xx is retried', async () => {
  const noScope = routeFetch((call) => (call.path === '/v1/me' ? { body: { scopes: ['inventory:read'] } } : undefined));
  await assert.rejects(run(fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl: noScope })), /lacks the "activity:read" scope/);
  let n = 0;
  const flaky = routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { scopes: ['*'] } };
    return n++ === 0 ? { status: 503, body: {} } : { body: { data: [event(1)], pagination: { limit: 200, total: 1 } } };
  });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl: flaky });
  await run(io);
  assert.equal(io.rows.length, 1);
  assert.ok(io.sleeps.length >= 1);
});
