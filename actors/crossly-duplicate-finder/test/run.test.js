import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeTitle, run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const me = { body: { userId: 'u1', scopes: ['*'] } };
const inv = (id, sku, title, createdAt, extra = {}) => ({ id, sku, defaultTitle: title, status: 'active', quantityAvailable: 1, createdAt, ...extra });

const inventory = [
  inv('a', 'abc-1', 'Nike Air Max 90 size 10', '2026-01-01T00:00:00Z'),
  inv('b', 'ABC-1 ', 'Different thing entirely', '2026-02-01T00:00:00Z'),
  inv('c', 'X', 'nike AIR max 90, size 10!', '2026-03-01T00:00:00Z'),
  inv('d', 'ABC-1', 'Archived copy', '2026-04-01T00:00:00Z', { status: 'archived' }),
  inv('e', null, 'Tee', '2026-04-01T00:00:00Z'),
  inv('f', null, 'Tee', '2026-04-02T00:00:00Z'),
];
const listings = [{ id: 'l1', sku: 'Q', title: 'Same listing title here', status: 'active', createdAt: '2026-01-01T00:00:00Z' }, { id: 'l2', sku: 'R', title: 'Same listing title here', status: 'active', createdAt: '2026-01-02T00:00:00Z' }];
const route = (call) => (call.path === '/v1/me' ? me : call.path === '/v1/inventory' ? pageOf(inventory, call) : call.path === '/v1/listings' ? pageOf(listings, call, { totals: false }) : undefined);

test('without a token it writes demo rows and calls nothing', async () => {
  const io = fakeIo();
  await run(io);
  assert.ok(io.rows.length > 0);
  assert.equal(io.values.SUMMARY.demo, true);
});

test('groups by SKU and by title, oldest is the keep suggestion, archived and short titles skipped', async () => {
  const fetchImpl = routeFetch(route);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl });
  const result = await run(io);
  const sku = io.rows.filter((r) => r.matchType === 'sku');
  assert.deepEqual(sku.map((r) => [r.id, r.role]), [['a', 'keep_suggestion'], ['b', 'duplicate']]);
  const title = io.rows.filter((r) => r.matchType === 'title');
  assert.deepEqual(title.map((r) => r.id), ['a', 'c']);
  assert.equal(io.rows.some((r) => r.id === 'd' || r.id === 'e'), false);
  assert.equal(io.values.SUMMARY.groups, 2);
  assert.match(result.message, /2 duplicate group/);
  assert.equal(fetchImpl.writes().length, 0);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('scope both reads listings too, matchBy limits the rule', async () => {
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, scope: 'both', matchBy: 'title', includeArchived: true }, fetchImpl: routeFetch(route) });
  await run(io);
  assert.ok(io.rows.some((r) => r.recordType === 'listings' && r.id === 'l1' && r.role === 'keep_suggestion'));
  assert.equal(io.rows.some((r) => r.matchType === 'sku'), false);
  assert.ok(io.values.SUMMARY.checked.inventory === 6 && io.values.SUMMARY.checked.listings === 2);
});

test('pagination: more than one page, maxItems stops it', async () => {
  const many = Array.from({ length: 250 }, (_, i) => inv(`i${i}`, `S${i % 2}`, `Title number ${i}`, `2026-01-01T00:00:${String(i % 60).padStart(2, '0')}Z`));
  const fetchImpl = routeFetch((call) => (call.path === '/v1/me' ? me : pageOf(many, call)));
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, matchBy: 'sku' }, fetchImpl });
  await run(io);
  assert.equal(io.rows.length, 250);
  const io2 = fakeIo({ input: { crosslyToken: TEST_TOKEN, matchBy: 'sku', maxItems: 100 }, fetchImpl: routeFetch((call) => (call.path === '/v1/me' ? me : pageOf(many, call))) });
  await run(io2);
  assert.equal(io2.rows.length, 100);
});

test('normalizeTitle ignores case, accents and punctuation', () => {
  assert.equal(normalizeTitle('Café  Tee!!'), 'cafe tee');
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { scope: 'orders' } })), /Unknown scope/);
  await assert.rejects(run(fakeIo({ input: { minTitleLength: 0 } })), /"minTitleLength" must be a whole number/);
});

test('a 500 is retried', async () => {
  let n = 0;
  const fetchImpl = routeFetch((call) => {
    if (call.path === '/v1/inventory' && ++n === 1) return { status: 500, body: { error: { code: 'server_error', message: 'x' } } };
    return route(call);
  });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl });
  await run(io);
  assert.ok(io.rows.length > 0);
});
