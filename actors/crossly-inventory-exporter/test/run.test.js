import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEMO_ROWS, run, toRow } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const item = (i, extra = {}) => ({ id: `id-${i}`, sku: `SKU-${i}`, defaultTitle: `Item ${i}`, status: 'active', quantity: 2, quantityAvailable: 1, images: [], color: [], tags: [], labels: [], ...extra });
const api = (all, me = { userId: 'u1', scopes: ['inventory:read'] }) =>
  routeFetch((call) => (call.path === '/v1/me' ? { body: me } : call.path === '/v1/inventory' ? pageOf(all, call) : undefined));

test('without a token it writes demo rows and calls nothing', async () => {
  const io = fakeIo();
  const result = await run(io);
  assert.deepEqual(io.rows, DEMO_ROWS);
  assert.equal(io.values.SUMMARY.demo, true);
  assert.match(result.message, /Demo run/);
});

test('toRow flattens money, category and images and keeps every column', () => {
  const row = toRow(item(1, { costBasisCents: 1250, originalPrice: '40.00', category: { main: 'clothing', sub: 'jeans' }, images: ['https://x/a.jpg', 'https://x/b.jpg'] }));
  assert.deepEqual(
    { costBasis: row.costBasis, originalPrice: row.originalPrice, categoryMain: row.categoryMain, imageUrl: row.imageUrl, imageCount: row.imageCount, brand: row.brand },
    { costBasis: 12.5, originalPrice: 40, categoryMain: 'clothing', imageUrl: 'https://x/a.jpg', imageCount: 2, brand: null },
  );
  assert.deepEqual(Object.keys(row), Object.keys(DEMO_ROWS[0]));
});

test('exports every page, passes the filters to the API and sends no write', async () => {
  const fetchImpl = api(Array.from({ length: 230 }, (_, i) => item(i)));
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, status: 'active', updatedSince: '2026-12-01', platforms: ['ebay', 'vinted'], platformMode: 'not_listed' }, fetchImpl });
  const result = await run(io);
  assert.equal(io.rows.length, 230);
  const lists = fetchImpl.calls.filter((c) => c.path === '/v1/inventory');
  assert.deepEqual(lists.map((c) => c.query.page), ['1', '2', '3']);
  assert.deepEqual(lists[0].query, { status: 'active', updatedSince: '2026-12-01T00:00:00.000Z', platforms: 'ebay,vinted', platformMode: 'not_listed', page: '1', limit: '100' });
  assert.equal(fetchImpl.writes().length, 0);
  assert.match(result.message, /Exported 230 inventory item/);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('the SKU prefix filters rows and maxItems stops the export early', async () => {
  const all = Array.from({ length: 150 }, (_, i) => item(i, { sku: i % 2 ? `A-${i}` : `B-${i}` }));
  const fetchImpl = api(all);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, skuPrefix: 'A-', maxItems: 10 }, fetchImpl });
  await run(io);
  assert.equal(io.rows.length, 10);
  assert.ok(io.rows.every((r) => r.sku.startsWith('A-')));
  assert.equal(fetchImpl.calls.filter((c) => c.path === '/v1/inventory').length, 1);
  assert.deepEqual(io.values.SUMMARY.exported, 10);
});

test('bad input and a token without the scope are refused with a clear message', async () => {
  await assert.rejects(run(fakeIo({ input: { maxItems: -1 } })), /"maxItems" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { updatedSince: 'last week' } })), /"updatedSince" must be a date/);
  await assert.rejects(run(fakeIo({ input: { platformMode: 'nope' } })), /Unknown platformMode/);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl: api([], { userId: 'u', scopes: ['orders:read'] }) });
  await assert.rejects(run(io), /lacks the "inventory:read" scope/);
});
