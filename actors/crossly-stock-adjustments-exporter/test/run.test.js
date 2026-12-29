import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readOptions, run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, routeFetch } from '../src/shared/testing.js';

const me = { body: { userId: 'u1', scopes: ['inventory:read'] } };
const adj = (i, extra = {}) => ({ id: `a-${i}`, inventoryItemId: 'i1', sku: 'S1', itemTitle: 'T', type: 'quantity_adjusted', reason: 'sold', delta: -1, quantityBefore: 5, quantityAfter: 4, unitIds: [], createdAt: '2026-12-01T00:00:00Z', ...extra });

// 250 rows served as keyset pages of `limit`
function ledger(total) {
  const all = Array.from({ length: total }, (_, i) => adj(i, i === 3 ? { reason: 'damaged', writeOffCents: 450 } : {}));
  return (call) => {
    if (call.path === '/v1/me') return me;
    const limit = Number(call.query.limit);
    const start = call.query.before ? Number(call.query.before) : 0;
    const data = all.slice(start, start + limit);
    const body = { data };
    if (start + limit < total) body.meta = { nextBefore: String(start + limit) };
    return { body };
  };
}

test('without a token it writes demo rows and calls nothing', async () => {
  const io = fakeIo();
  await run(io);
  assert.ok(io.rows.length > 0);
  assert.equal(io.values.SUMMARY.demo, true);
});

test('follows nextBefore across pages and totals the summary', async () => {
  const fetchImpl = routeFetch(ledger(250));
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, from: '2026-12-01', to: '2026-12-31' }, fetchImpl });
  const result = await run(io);
  assert.equal(io.rows.length, 250);
  assert.equal(io.values.SUMMARY.byReason.damaged, 1);
  assert.equal(io.values.SUMMARY.writeOffTotal, 4.5);
  assert.equal(io.values.SUMMARY.netDelta, -250);
  const calls = fetchImpl.calls.filter((c) => c.path === '/v1/inventory/adjustments');
  assert.equal(calls.length, 3);
  assert.equal(calls[0].query.from, '2026-12-01');
  assert.equal(calls[0].query.to, '2026-12-31');
  assert.equal(fetchImpl.writes().length, 0);
  assert.match(result.message, /250 stock/);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('maxItems stops paging early', async () => {
  const fetchImpl = routeFetch(ledger(250));
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, maxItems: 120 }, fetchImpl });
  await run(io);
  assert.equal(io.rows.length, 120);
  assert.equal(fetchImpl.calls.filter((c) => c.path === '/v1/inventory/adjustments').length, 2);
});

test('days back becomes a from date; filters are passed on', async () => {
  const fetchImpl = routeFetch(ledger(1));
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, daysBack: 10, reason: 'lost', itemId: 'i9' }, fetchImpl });
  await run(io);
  const c = fetchImpl.calls.find((x) => x.path === '/v1/inventory/adjustments');
  assert.equal(c.query.from, '2026-12-19');
  assert.equal(c.query.reason, 'lost');
  assert.equal(c.query.itemId, 'i9');
});

test('bad input is refused with a message that names the field', async () => {
  assert.throws(() => readOptions({ from: 'yesterday' }), /"from" must be a date/);
  assert.throws(() => readOptions({ from: '2026-12-10', to: '2026-12-01' }), /"from" is after "to"/);
  assert.throws(() => readOptions({ reason: 'stolen' }), /Unknown reason/);
  assert.throws(() => readOptions({ daysBack: 0 }), /"daysBack" must be a whole number/);
});

test('a 429 and a 500 are retried', async () => {
  const inner = ledger(2);
  let n = 0;
  const fetchImpl = routeFetch((call) => {
    if (call.path !== '/v1/me') {
      n += 1;
      if (n === 1) return { status: 429, headers: { 'retry-after': '1' }, body: { error: { code: 'rate_limited', message: 'slow' } } };
      if (n === 2) return { status: 500, body: { error: { code: 'server_error', message: 'x' } } };
    }
    return inner(call);
  });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl });
  await run(io);
  assert.equal(io.rows.length, 2);
});
