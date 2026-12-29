import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readOptions, run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const NOW = Date.parse('2026-12-29T12:00:00Z');
const old = '2026-08-01T00:00:00Z';
const item = (id, extra = {}) => ({ id, sku: `S-${id}`, defaultTitle: `T ${id}`, status: 'active', quantityAvailable: 0, quantityReserved: 0, labels: [], updatedAt: old, ...extra });
const items = [item('a'), item('b', { quantityAvailable: 3 }), item('c', { updatedAt: '2026-12-20T00:00:00Z' }), item('d', { labels: ['clearance'] }), item('e', { status: 'archived' }), item('f', { quantityReserved: 1 })];

function api(list = items) {
  return routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['*'] } };
    if (call.method === 'DELETE') return { body: { ok: true } };
    if (call.query.sku) return pageOf(list.filter((i) => i.sku === call.query.sku), call);
    return pageOf(list, call);
  });
}
const live = { dryRun: false, confirmChanges: true, allowDelete: true };

test('offline: no token lists the SKUs as a dry run and calls nothing', async () => {
  const io = fakeIo({ input: { skus: ['X1', 'X2'] } });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['would_change', 'would_change']);
  await assert.rejects(run(fakeIo({ input: { soldOutDays: 30 } })), /need a Crossly token/);
});

test('a filter is required and bad input names the field', async () => {
  await assert.rejects(run(fakeIo({ input: {} })), /Nothing to do/);
  await assert.rejects(run(fakeIo({ input: { soldOutDays: -2 } })), /"soldOutDays" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { skus: ['a'], onlyOutOfStock: 'no' } })), /"onlyOutOfStock" must be true or false/);
  assert.throws(() => readOptions({ skus: ['a'], dryRun: false }), /"Confirm changes" is not ticked/);
});

test('dry run: sold-out filter matches only old, empty, active, unreserved items; nothing is written', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, soldOutDays: 30 }, fetchImpl });
  const result = await run(io);
  assert.deepEqual(io.rows.map((r) => r.targetId), ['a', 'd']);
  assert.ok(io.rows.every((r) => r.result === 'would_change'));
  assert.equal(fetchImpl.writes().length, 0);
  assert.match(result.message, /^Dry run/);
});

test('live run needs allowDelete; with it each item is archived once with an Idempotency-Key', async () => {
  const noFlag = fakeIo({ input: { crosslyToken: TEST_TOKEN, soldOutDays: 30, dryRun: false, confirmChanges: true }, fetchImpl: api() });
  await run(noFlag);
  assert.ok(noFlag.rows.every((r) => r.result === 'skipped'));

  const fetchImpl = api();
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, soldOutDays: 30, ...live }, fetchImpl });
  await run(io);
  const writes = fetchImpl.writes();
  assert.deepEqual(writes.map((w) => `${w.method} ${w.path}`), ['DELETE /v1/inventory/a', 'DELETE /v1/inventory/d']);
  assert.ok(writes.every((w) => /^crossly-apify-[0-9a-f]{40}$/.test(w.headers['Idempotency-Key'])));
  assert.notEqual(writes[0].headers['Idempotency-Key'], writes[1].headers['Idempotency-Key']);
  assert.deepEqual(io.rows.map((r) => r.result), ['changed', 'changed']);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('the cap holds', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, soldOutDays: 30, maxChanges: 1, ...live }, fetchImpl });
  await run(io);
  assert.equal(fetchImpl.writes().length, 1);
  assert.deepEqual(io.rows.map((r) => r.result), ['changed', 'skipped']);
});

test('SKU and label filters; in-stock items need onlyOutOfStock off', async () => {
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, skus: ['S-b', 'S-a'] }, fetchImpl: api() });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.targetId), ['a']);
  const io2 = fakeIo({ input: { crosslyToken: TEST_TOKEN, skus: ['S-b'], onlyOutOfStock: false }, fetchImpl: api() });
  await run(io2);
  assert.deepEqual(io2.rows.map((r) => r.targetId), ['b']);
  const io3 = fakeIo({ input: { crosslyToken: TEST_TOKEN, label: 'clearance' }, fetchImpl: api() });
  await run(io3);
  assert.deepEqual(io3.rows.map((r) => r.targetId), ['d']);
});

test('reads every page of a long list', async () => {
  const many = Array.from({ length: 230 }, (_, i) => item(`m${i}`));
  const fetchImpl = api(many);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, soldOutDays: 1, maxChanges: 1000 }, fetchImpl });
  await run(io);
  assert.equal(io.rows.length, 230);
  assert.ok(fetchImpl.calls.filter((c) => c.path === '/v1/inventory').length >= 3);
});

test('a failed write is reported and the run goes on', async () => {
  const fetchImpl = routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['*'] } };
    if (call.method === 'DELETE' && call.path.endsWith('/a')) return { status: 404, body: { error: { code: 'not_found', message: 'gone' } } };
    if (call.method === 'DELETE') return { body: { ok: true } };
    return pageOf(items, call);
  });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, soldOutDays: 30, ...live }, fetchImpl });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['failed', 'changed']);
  assert.match(io.rows[0].error, /not_found/);
});

test('a 429 on the list is retried', async () => {
  let n = 0;
  const fetchImpl = routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['*'] } };
    if (call.path === '/v1/inventory' && ++n === 1) return { status: 429, headers: { 'retry-after': '1' }, body: { error: { code: 'rate_limited', message: 'slow' } } };
    return pageOf(items, call);
  });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, soldOutDays: 30 }, fetchImpl });
  await run(io);
  assert.equal(io.rows.length, 2);
});
