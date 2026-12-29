import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePrice, parseQuantity } from '../src/plan.js';
import { run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, routeFetch } from '../src/shared/testing.js';

const items = { A: [{ id: 'item-a', sku: 'A', status: 'active', quantityAvailable: 2 }], B: [{ id: 'item-b', sku: 'B', status: 'active', quantityAvailable: 5 }], DUP: [{ id: 'd1', sku: 'DUP' }, { id: 'd2', sku: 'DUP' }] };
const listings = { A: [{ id: 'list-a', sku: 'A', status: 'active', price: '20.00' }, { id: 'list-a-sold', sku: 'A', status: 'sold', price: '20.00' }], B: [{ id: 'list-b', sku: 'B', status: 'active', price: '9.99' }] };
const api = ({ failWrite } = {}) =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['*'] } };
    if (call.method === 'GET' && call.path === '/v1/inventory') return { body: { data: items[call.query.sku] ?? [] } };
    if (call.method === 'GET' && call.path === '/v1/listings') return { body: { data: listings[call.query.sku] ?? [] } };
    if (failWrite && call.path === failWrite) return { status: 400, body: { error: { code: 'validation_error', message: 'Bad price' } } };
    if (call.method === 'POST' && call.path === '/v1/inventory/bulk-quantity') return { body: { affected: 1, skipped: 0, bulkJobId: 'job-1' } };
    if (call.method === 'PATCH' && call.path.startsWith('/v1/listings/')) return { body: { jobs: [{}, {}] } };
    return undefined;
  });
const live = { crosslyToken: TEST_TOKEN, dryRun: false, confirmChanges: true };
const summary = (io) => io.rows.map((r) => [r.action, r.label, r.result]);

test('quantity and price parsing refuse anything that is not clearly a number', () => {
  assert.deepEqual([parseQuantity(3), parseQuantity('12'), parseQuantity(0)], [3, 12, 0]);
  for (const bad of ['1.5', -1, 'many', '1e3', true]) assert.ok(Number.isNaN(parseQuantity(bad)), String(bad));
  assert.deepEqual([parsePrice(24.99), parsePrice('24.9'), parsePrice('$24.99')], [24.99, 24.9, 24.99]);
  for (const bad of ['0', 0, -5, '1,299.00', 'free', '12.999']) assert.ok(Number.isNaN(parsePrice(bad)), String(bad));
});

test('the prefilled first run: no token, an offline dry run that calls nothing', async () => {
  const io = fakeIo({ input: { rows: [{ sku: 'DEMO-1', quantity: 3, price: 24.99 }] } });
  const result = await run(io);
  assert.deepEqual(summary(io), [['set_quantity', 'DEMO-1', 'would_change'], ['set_price', 'DEMO-1', 'would_change']]);
  assert.match(result.message, /^Dry run: 2 would change/);
});

test('a dry run with a token reads before values and sends no write', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, rows: [{ sku: 'A', quantity: 7, price: '25' }, { sku: 'B', quantity: 5 }] }, fetchImpl });
  await run(io);
  assert.equal(fetchImpl.writes().length, 0);
  assert.deepEqual(io.rows.map((r) => [r.action, r.targetId, r.before, r.after, r.result]), [
    ['set_quantity', 'item-a', 2, 7, 'would_change'],
    ['set_price', 'list-a', 20, 25, 'would_change'],
    ['set_price', 'list-a-sold', 20, 25, 'unchanged'],
    ['set_quantity', 'item-b', 5, 5, 'unchanged'],
  ]);
  assert.match(io.rows[2].note, /sold: its price was left alone/);
  assert.equal(io.values.SUMMARY.dryRun, true);
});

test('a live run must be confirmed and needs a token', async () => {
  const rows = [{ sku: 'A', quantity: 1 }];
  await assert.rejects(run(fakeIo({ input: { crosslyToken: TEST_TOKEN, rows, dryRun: false } })), /"Confirm changes" is not ticked/);
  await assert.rejects(run(fakeIo({ input: { rows, dryRun: false, confirmChanges: true } })), /Missing Crossly token/);
  await assert.rejects(run(fakeIo({ input: {} })), /Nothing to sync/);
  await assert.rejects(run(fakeIo({ input: { rows, maxChanges: 0 } })), /"maxChanges" must be a whole number/);
});

test('a confirmed run sends each write once, with an Idempotency-Key and exactly the named change', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: { ...live, rows: [{ sku: 'A', quantity: 7, price: 25 }], syncMarketplaces: false }, fetchImpl });
  const result = await run(io);
  const writes = fetchImpl.writes();
  assert.deepEqual(writes.map((w) => [w.method, w.path]), [['POST', '/v1/inventory/bulk-quantity'], ['PATCH', '/v1/listings/list-a']]);
  assert.deepEqual(writes[0].body, { mode: 'set', items: [{ id: 'item-a', quantity: 7 }], syncMarketplaces: false });
  assert.deepEqual(writes[1].body, { changes: { price: 25 } });
  for (const w of writes) assert.match(w.headers['Idempotency-Key'], /^crossly-apify-[0-9a-f]{40}$/);
  assert.notEqual(writes[0].headers['Idempotency-Key'], writes[1].headers['Idempotency-Key']);
  assert.deepEqual(io.rows.map((r) => r.result), ['changed', 'changed', 'unchanged']);
  assert.match(io.rows[1].note, /Pushed to 2 live marketplace listing/);
  assert.match(result.message, /^Changed 2/);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('stock 0 with marketplace sync needs allowDelete; the cap holds; bad rows are reported, not applied', async () => {
  const rows = [{ sku: 'A', quantity: 0 }, { sku: 'B', quantity: 9, price: 5 }, { sku: 'NOPE', quantity: 1 }, { sku: 'DUP', quantity: 1 }, { sku: 'B', quantity: 1 }, { quantity: 4 }, { sku: 'C', quantity: 'lots' }, { sku: 'D' }];
  const fetchImpl = api();
  const io = fakeIo({ input: { ...live, rows, maxChanges: 1 }, fetchImpl });
  await run(io);
  assert.deepEqual(summary(io), [
    ['set_quantity', 'A', 'skipped'], // would end live listings
    ['set_quantity', 'B', 'changed'],
    ['set_price', 'B', 'skipped'], // over the cap of 1
    ['set_quantity', 'NOPE', 'failed'],
    ['set_quantity', 'DUP', 'failed'],
    ['read_row', 'B', 'failed'],
    ['read_row', 'row 6', 'failed'],
    ['set_quantity', 'C', 'failed'],
    ['read_row', 'D', 'failed'],
  ]);
  assert.match(io.rows[0].note, /Allow deletions/);
  assert.match(io.rows[2].note, /limit of 1 changes/);
  assert.equal(fetchImpl.writes().length, 1);

  const allowed = api();
  const again = fakeIo({ input: { ...live, rows: [{ sku: 'A', quantity: 0 }], allowDelete: true }, fetchImpl: allowed });
  await run(again);
  assert.equal(again.rows[0].result, 'changed');
  assert.equal(allowed.writes()[0].body.syncMarketplaces, true);
});

test('custom field names, a source dataset, and a refused write that does not stop the run', async () => {
  const fetchImpl = api({ failWrite: '/v1/listings/list-a' });
  const io = fakeIo({
    input: { ...live, datasetId: 'ds1', skuField: 'SKU', quantityField: 'stock', priceField: 'newPrice' },
    fetchImpl,
    datasets: { ds1: [{ SKU: 'A', newPrice: 30 }, { SKU: 'B', stock: '8' }] },
  });
  const result = await run(io);
  assert.deepEqual(summary(io), [['set_price', 'A', 'failed'], ['set_price', 'A', 'unchanged'], ['set_quantity', 'B', 'changed']]);
  assert.match(io.rows[0].error, /validation_error \(HTTP 400\): Bad price/);
  assert.equal(result.failed, false);
});
