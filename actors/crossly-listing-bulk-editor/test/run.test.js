import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run } from '../src/run.js';
import { fieldsFromRow } from '../src/fields.js';
import { TEST_TOKEN, fakeIo, routeFetch } from '../src/shared/testing.js';

const id = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const state = { [id(1)]: { price: '24.00', tags: ['vintage'] }, [id(2)]: { price: '19.99', tags: [] }, [id(3)]: { price: '10.00', tags: [] } };

const api = ({ refuse, updateStatus = {} } = {}) =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['*'] } };
    if (call.method === 'GET' && call.path === '/v1/listings') {
      const found = call.query.sku === 'A' ? [{ id: id(1) }] : call.query.sku === 'DUP' ? [{ id: id(1) }, { id: id(2) }] : [];
      return { body: { data: found } };
    }
    if (call.path === '/v1/listings/bulk-update/preview') {
      const lid = call.body.listingIds[0];
      const before = state[lid];
      if (!before) return { body: { matched: 0, rows: [], rejects: { listings: 1, reasons: [{ platform: 'all', reason: 'not_found', count: 1 }] }, scanned: 1, partial: false } };
      const after = { ...before };
      if (call.body.updates.price) after.price = String(call.body.updates.price.value.toFixed(2));
      if (call.body.updates.tags?.add) after.tags = [...before.tags, ...call.body.updates.tags.add];
      return { body: { matched: 1, rows: [{ listingId: lid, before, after, rejects: lid === refuse ? [{ reason: 'price_below_floor' }] : [] }], rejects: { listings: 0, reasons: [] }, scanned: 1, partial: false } };
    }
    if (call.path === '/v1/listings/bulk-update') {
      const row = call.body.rows[0];
      const status = updateStatus[row.id] ?? 'updated';
      return { body: { success: status === 'updated', updated: status === 'updated' ? 1 : 0, bulkJobIds: ['job-1'], rows: [{ id: row.id, status, error: status === 'error' ? 'Price below floor' : null }] } };
    }
    return undefined;
  });
const updates = (f) => f.writes().filter((c) => c.path === '/v1/listings/bulk-update');
const rows = [
  { listingId: id(1), price: 19.99, addTags: ['sale'] },
  { sku: 'A', price: 22 },
  { listingId: id(2), price: 19.99 },
];
const input = (extra = {}) => ({ crosslyToken: TEST_TOKEN, rows, ...extra });

test('the first run needs no token: an offline dry run that calls nothing', async () => {
  const io = fakeIo({ input: { rows: [{ listingId: id(1), price: 19.99 }] } });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['would_change']);
  assert.deepEqual(io.rows[0].after, { price: { action: 'set', value: 19.99 } });
});

test('a dry run previews before and after and saves nothing; an unchanged row is not sent', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: input(), fetchImpl });
  await run(io);
  assert.equal(updates(fetchImpl).length, 0);
  assert.deepEqual(io.rows.map((r) => r.result), ['would_change', 'would_change', 'unchanged']);
  assert.deepEqual(io.rows[0].before, { price: '24.00', tags: ['vintage'] });
  assert.deepEqual(io.rows[0].after, { price: '19.99', tags: ['vintage', 'sale'] });
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: {} })), /Nothing to do/);
  await assert.rejects(run(fakeIo({ input: { rows: 'x' } })), /"rows" must be a JSON array/);
  await assert.rejects(run(fakeIo({ input: { rows: [{ listingId: id(1) }], dryRun: false } })), /"Confirm changes" is not ticked/);
  const io = fakeIo({ input: { rows: [{ price: 5 }, { listingId: id(1) }, { listingId: id(1), price: 'free' }, { listingId: id(1), quantity: 1.5 }] } });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['failed', 'failed', 'failed', 'failed']);
  assert.match(io.rows[0].error, /no listingId, id or sku/);
  assert.match(io.rows[1].error, /no field to change/);
  assert.match(io.rows[2].error, /"price" must be a number/);
  assert.match(io.rows[3].error, /"quantity" must be a whole number/);
});

test('fieldsFromRow builds the API shape', () => {
  const { fields, ignored } = fieldsFromRow({ listingId: id(1), title: 'T', description: 'D', price: '9.5', condition: 'good', brand: null, quantity: 3, tags: 'a, b', colors: ['red'], cogs: 4, platform: 'ebay', platformPrice: 11, extra: 1 });
  assert.deepEqual(fields, {
    title: { action: 'set', value: 'T' },
    description: { action: 'set', value: 'D' },
    price: { action: 'set', value: 9.5 },
    condition: { set: 'good' },
    brand: { set: null },
    quantity: { set: 3 },
    tags: { set: ['a', 'b'] },
    colors: { set: ['red'] },
    cogs: { set: 4 },
    platformPrice: { platform: 'ebay', op: 'set', value: 11 },
  });
  assert.deepEqual(ignored, ['extra']);
  assert.match(fieldsFromRow({ platformPrice: 3 }).error, /needs a number above 0 and a "platform"/);
  // Crossly's schema: tags take set OR add / remove, and condition is its own six values
  assert.match(fieldsFromRow({ tags: 'a', removeTags: 'b' }).error, /not both/);
  assert.deepEqual(fieldsFromRow({ addTags: 'a', removeTags: 'b' }).fields, { tags: { add: ['a'], remove: ['b'] } });
  assert.match(fieldsFromRow({ condition: 'new_with_tags' }).error, /"condition" must be one of/);
  assert.deepEqual(fieldsFromRow({ condition: 'Like New' }).fields, { condition: { set: 'like_new' } });
});

test('a confirmed run saves each row once with an Idempotency-Key, within the cap, and hides the token', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: input({ dryRun: false, confirmChanges: true, maxChanges: 1 }), fetchImpl });
  await run(io);
  const sent = updates(fetchImpl);
  assert.equal(sent.length, 1);
  assert.match(sent[0].headers['Idempotency-Key'], /^crossly-apify-[0-9a-f]{40}$/);
  assert.deepEqual(sent[0].body, { rows: [{ id: id(1), fields: { price: { action: 'set', value: 19.99 }, tags: { add: ['sale'] } } }] });
  assert.deepEqual(io.rows.map((r) => r.result), ['changed', 'skipped', 'unchanged']);
  assert.match(io.rows[0].note, /pushing it to the live marketplace listings/);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('a refused row is reported and the run goes on', async () => {
  const fetchImpl = api({ refuse: id(2), updateStatus: { [id(1)]: 'error' } });
  const io = fakeIo({ input: input({ rows: [rows[0], { listingId: id(2), price: 5 }, { listingId: id(3), price: 30 }, { sku: 'DUP', price: 1 }, { sku: 'NONE', price: 1 }], dryRun: false, confirmChanges: true }), fetchImpl });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['failed', 'failed', 'changed', 'failed', 'failed']);
  assert.match(io.rows[0].error, /Price below floor/);
  assert.match(io.rows[1].error, /price_below_floor/);
  assert.match(io.rows[3].error, /More than one listing/);
  assert.match(io.rows[4].error, /No listing has the SKU/);
});

test('rows are read from a dataset, after the pasted rows', async () => {
  const io = fakeIo({ input: input({ rows: [rows[0]], datasetId: 'ds1' }), fetchImpl: api(), datasets: { ds1: [rows[1], rows[2]] } });
  await run(io);
  assert.equal(io.rows.length, 3);
});

test('a field the preview has no column for (cost) is still sent, and an equal price in another notation is not', async () => {
  // Crossly's preview returns before / after only for listing columns: a cost-only row comes back with empty objects.
  const fetchImpl = routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['listings:read', 'listings:write'] } };
    if (call.path === '/v1/listings/bulk-update/preview') {
      const lid = call.body.listingIds[0];
      const priced = Boolean(call.body.updates.price);
      return { body: { matched: 1, rows: [{ listingId: lid, title: 'x', before: priced ? { price: '24.00' } : {}, after: priced ? { price: '24' } : {}, rejects: [] }], rejects: { listings: 0, reasons: [] }, scanned: 1, partial: false } };
    }
    if (call.path === '/v1/listings/bulk-update') return { body: { success: true, updated: 1, bulkJobIds: [], changeSetId: null, rows: [{ id: call.body.rows[0].id, status: 'updated' }] } };
    return undefined;
  });
  const io = fakeIo({
    input: { crosslyToken: TEST_TOKEN, dryRun: false, confirmChanges: true, rows: [{ listingId: id(1), cogs: 4.5 }, { listingId: id(2), price: 24 }, { listingId: id(3), price: 24, cogs: 3 }] },
    fetchImpl,
  });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['changed', 'unchanged', 'changed']);
  const sent = updates(fetchImpl);
  assert.deepEqual(sent.map((c) => c.body), [
    { rows: [{ id: id(1), fields: { cogs: { set: 4.5 } } }] },
    { rows: [{ id: id(3), fields: { price: { action: 'set', value: 24 }, cogs: { set: 3 } } }] },
  ]);
  assert.deepEqual(io.rows[0].after, { cogs: { set: 4.5 } });
});
