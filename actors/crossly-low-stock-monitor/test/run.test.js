import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lowReason, run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const me = { body: { userId: 'u1', scopes: ['*'] } };
const item = (i, q, extra = {}) => ({ id: `id-${i}`, sku: `SKU-${i}`, defaultTitle: `Item ${i}`, status: 'active', quantity: q, quantityAvailable: q, labels: [], ...extra });

test('without a token it writes demo rows and calls nothing', async () => {
  const io = fakeIo();
  const result = await run(io);
  assert.ok(io.rows.length > 0);
  assert.equal(io.values.SUMMARY.demo, true);
  assert.match(result.message, /Demo run/);
});

test('reads every page, keeps low items lowest first, never shows the token', async () => {
  const all = Array.from({ length: 230 }, (_, i) => item(i, i % 50 === 0 ? 1 : 9));
  all[100] = item(100, 0);
  const fetchImpl = routeFetch((call) => (call.path === '/v1/me' ? me : pageOf(all, call)));
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, threshold: 2 }, fetchImpl });
  const result = await run(io);
  assert.ok(fetchImpl.calls.filter((c) => c.path === '/v1/inventory').length >= 3);
  assert.equal(io.rows.length, 5);
  assert.equal(io.rows[0].id, 'id-100');
  assert.equal(io.values.SUMMARY.outOfStock, 1);
  assert.equal(fetchImpl.writes().length, 0);
  assert.match(result.message, /230 item/);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('maxItems stops the read', async () => {
  const all = Array.from({ length: 300 }, (_, i) => item(i, 0));
  const fetchImpl = routeFetch((call) => (call.path === '/v1/me' ? me : pageOf(all, call)));
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, maxItems: 120 }, fetchImpl });
  await run(io);
  assert.equal(io.rows.length, 120);
});

test('reorder point flags an item above the threshold, and can be turned off', () => {
  const it = item(1, 5, { reorderPoint: 6 });
  assert.equal(lowReason(it, { threshold: 2, useReorderPoint: true }), 'reorder_point');
  assert.equal(lowReason(it, { threshold: 2, useReorderPoint: false }), null);
});

test('label filter skips kits and other labels; notification goes out once', async () => {
  const all = [item(1, 0, { labels: ['a'] }), item(2, 0, { labels: ['b'] }), item(3, 0, { labels: ['a'], isKit: true })];
  const hook = [];
  const fetchImpl = routeFetch((call) => {
    if (call.url.startsWith('https://hooks.example.test')) { hook.push(call); return { status: 200, body: {} }; }
    return call.path === '/v1/me' ? me : pageOf(all, call);
  });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, label: 'a', notifyUrl: 'https://hooks.example.test/secret-path' }, fetchImpl });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.id), ['id-1']);
  assert.equal(hook.length, 1);
  assert.equal(io.values.SUMMARY.notified, true);
  assert.equal(io.everything().includes('secret-path'), false);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { threshold: -1 } })), /"threshold" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { status: 'nope' } })), /Unknown status/);
  await assert.rejects(run(fakeIo({ input: { notifyUrl: 'http://x.test' } })), /"notifyUrl" must start with https/);
});

test('a 429 and a 503 are retried', async () => {
  const all = [item(1, 0)];
  let n = 0;
  const fetchImpl = routeFetch((call) => {
    if (call.path === '/v1/me') return me;
    n += 1;
    if (n === 1) return { status: 429, headers: { 'retry-after': '1' }, body: { error: { code: 'rate_limited', message: 'slow' } } };
    if (n === 2) return { status: 503, body: { error: { code: 'unavailable', message: 'x' } } };
    return pageOf(all, call);
  });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl });
  await run(io);
  assert.equal(io.rows.length, 1);
  assert.ok(io.sleeps.length >= 2);
});
