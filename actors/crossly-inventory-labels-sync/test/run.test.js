import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyLabels, readOptions, run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const items = [
  { id: 'i1', sku: 'A1', defaultTitle: 'One', status: 'active', labels: ['new-arrival', 'x'] },
  { id: 'i2', sku: 'A2', defaultTitle: 'Two', status: 'active', labels: ['spring-sale'] },
  { id: 'i3', sku: 'B1', defaultTitle: 'Three', status: 'active', labels: ['old'] },
  { id: 'i4', sku: 'A9', defaultTitle: 'Four', status: 'archived', labels: [] },
];
function api() {
  return routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['*'] } };
    if (call.path === '/v1/inventory/labels/stats') return { body: { labels: [{ label: 'winter', itemCount: 4 }] } };
    if (call.path === '/v1/inventory/labels/rename') return { body: { updated: 4 } };
    if (call.path === '/v1/inventory/bulk-labels') return { body: { success: true, updated: 1, bulkJobId: 'j' } };
    const one = call.path.match(/^\/v1\/inventory\/(.+)$/);
    if (one) { const it = items.find((i) => i.id === one[1]); return it ? { body: it } : { status: 404, body: { error: { code: 'not_found', message: 'no' } } }; }
    if (call.query.sku) return pageOf(items.filter((i) => i.sku === call.query.sku), call);
    return pageOf(items, call);
  });
}
const live = { dryRun: false, confirmChanges: true };
const rows = [{ sku: 'A1', add: ['spring-sale'], remove: ['new-arrival'] }];

test('applyLabels adds and removes without duplicates', () => {
  assert.deepEqual(applyLabels(['a', 'b'], ['b', 'c'], ['a']), ['b', 'c']);
});

test('offline dry run needs no token and calls nothing', async () => {
  const io = fakeIo({ input: { rows } });
  await run(io);
  assert.equal(io.rows[0].result, 'would_change');
  await assert.rejects(run(fakeIo({ input: { rows, ruleHasLabel: 'x', ruleAddLabels: ['y'] } })), /rule needs a Crossly token/);
});

test('bad input names the field', async () => {
  await assert.rejects(run(fakeIo({ input: {} })), /Nothing to do/);
  await assert.rejects(run(fakeIo({ input: { ruleAddLabels: ['x'] } })), /A rule needs a condition/);
  await assert.rejects(run(fakeIo({ input: { renames: [{ from: 'a' }] } })), /"renames" item 1/);
  await assert.rejects(run(fakeIo({ input: { rows: 'x' } })), /"rows" must be a JSON array/);
  assert.throws(() => readOptions({ rows, dryRun: false }), /"Confirm changes" is not ticked/);
  const io = fakeIo({ input: { rows: [{ sku: 'A', add: ['a'], remove: ['a'] }, { add: ['q'] }, { sku: 'B' }] } });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['failed', 'failed', 'failed']);
  assert.match(io.rows[0].error, /both/);
});

test('dry run reads before/after and writes nothing', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, rows }, fetchImpl });
  await run(io);
  assert.deepEqual([io.rows[0].before, io.rows[0].after, io.rows[0].result], [['new-arrival', 'x'], ['x', 'spring-sale'], 'would_change']);
  assert.equal(fetchImpl.writes().length, 0);
});

test('live run: one bulk-labels write per item with an Idempotency-Key; unchanged items cost no write', async () => {
  const fetchImpl = api();
  const two = [...rows, { id: 'i2', add: ['spring-sale'] }];
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, rows: two, ...live }, fetchImpl });
  await run(io);
  const w = fetchImpl.writes();
  assert.equal(w.length, 1);
  assert.deepEqual(w[0].body, { ids: ['i1'], addLabels: ['spring-sale'], removeLabels: ['new-arrival'] });
  assert.match(w[0].headers['Idempotency-Key'], /^crossly-apify-[0-9a-f]{40}$/);
  assert.deepEqual(io.rows.map((r) => r.result), ['changed', 'unchanged']);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('a rule matches by label and SKU prefix, skips archived items, honours the cap', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, ruleSkuPrefix: 'A', ruleAddLabels: ['clearance'], maxChanges: 1, ...live }, fetchImpl });
  await run(io);
  assert.deepEqual(io.rows.map((r) => [r.targetId, r.result]), [['i1', 'changed'], ['i2', 'skipped']]);
  assert.equal(fetchImpl.writes().length, 1);
});

test('a rule reads every page', async () => {
  const many = Array.from({ length: 230 }, (_, i) => ({ id: `m${i}`, sku: `M${i}`, status: 'active', labels: [] }));
  const fetchImpl = routeFetch((call) => (call.path === '/v1/me' ? { body: { userId: 'u', scopes: ['*'] } } : pageOf(many, call)));
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, ruleSkuPrefix: 'M', ruleAddLabels: ['z'], maxChanges: 1000 }, fetchImpl });
  await run(io);
  assert.equal(io.rows.length, 230);
});

test('rename: dry run shows the item count, live run sends one write; unknown label is unchanged', async () => {
  const fetchImpl = api();
  const renames = [{ from: 'winter', to: 'winter-2026' }, { from: 'ghost', to: 'g2' }];
  const dry = fakeIo({ input: { crosslyToken: TEST_TOKEN, renames }, fetchImpl });
  await run(dry);
  assert.deepEqual(dry.rows.map((r) => r.result), ['would_change', 'unchanged']);
  assert.deepEqual(dry.rows[0].before, { name: 'winter', items: 4 });
  assert.equal(fetchImpl.writes().length, 0);
  const f2 = api();
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, renames, ...live }, fetchImpl: f2 });
  await run(io);
  assert.equal(f2.writes().length, 1);
  assert.deepEqual(f2.writes()[0].body, { from: 'winter', to: 'winter-2026' });
  assert.match(io.rows[0].note, /4 item/);
});

test('rows come from a dataset; unknown SKU and failed write are reported and the run goes on', async () => {
  const fetchImpl = routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u', scopes: ['*'] } };
    if (call.path === '/v1/inventory/bulk-labels') return { status: 422, body: { error: { code: 'validation_failed', message: 'bad' } } };
    return pageOf(items.filter((i) => i.sku === call.query.sku), call);
  });
  const datasets = { d1: [{ sku: 'NOPE', add: ['a'] }, { sku: 'B1', add: ['a'] }] };
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, datasetId: 'd1', ...live }, fetchImpl, datasets });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['failed', 'failed']);
  assert.match(io.rows[0].error, /No inventory item/);
  assert.match(io.rows[1].error, /validation_failed/);
});

test('a 429 is retried', async () => {
  let n = 0;
  const fetchImpl = routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u', scopes: ['*'] } };
    if (call.path === '/v1/inventory/i1' && ++n === 1) return { status: 429, headers: { 'retry-after': '1' }, body: { error: { code: 'rate_limited', message: 'slow' } } };
    return { body: items[0] };
  });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, rows: [{ id: 'i1', add: ['q'] }] }, fetchImpl });
  await run(io);
  assert.equal(io.rows[0].result, 'would_change');
});
