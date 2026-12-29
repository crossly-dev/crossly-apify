import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertPublicHttps, readOptions, run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, routeFetch } from '../src/shared/testing.js';

const CSV = 'Product name,SKU,Qty,Price,Cost,Labels\nTee,TEE-1,3,"$1,299.50",4.5,a|b\nMug,MUG-1,2,9,2,\nTee again,TEE-1,1,9,2,\n,NOTITLE,1,1,1,\nBad qty,Q1,x,1,1,';
const live = { dryRun: false, confirmChanges: true };

function api({ existing = [], failSku } = {}) {
  return routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u', scopes: ['*'] } };
    if (call.path === '/v1/inventory/sku-exists') return { body: { exists: existing.includes(call.query.sku) } };
    if (call.method === 'POST') {
      if (call.body.sku === failSku) return { status: 422, body: { error: { code: 'validation_failed', message: 'nope' } } };
      return { body: { id: `new-${call.body.sku}` } };
    }
    return undefined;
  });
}

test('offline: no token is a dry run on the CSV, calls nothing, shows every line', async () => {
  const io = fakeIo({ input: { csvText: CSV } });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['would_change', 'would_change', 'unchanged', 'failed', 'failed']);
  assert.match(io.rows[3].error, /Line 5: the title is empty/);
  assert.match(io.rows[4].error, /quantity "x"/);
  assert.deepEqual(io.rows[0].after, { defaultTitle: 'Tee', sku: 'TEE-1', quantity: 3, originalPrice: 1299.5, costBasisCents: 450, labels: ['a', 'b'] });
});

test('bad input names the field', async () => {
  await assert.rejects(run(fakeIo({ input: {} })), /Nothing to import/);
  await assert.rejects(run(fakeIo({ input: { csvText: 'a', csvUrl: 'https://x.test/a.csv' } })), /either "csvText" or "csvUrl"/);
  await assert.rejects(run(fakeIo({ input: { csvText: 'a,b\n1,2' } })), /No title column found/);
  await assert.rejects(run(fakeIo({ input: { csvText: 't\nx', columnMapping: { colour: 'x' } } })), /unknown field "colour"/);
  await assert.rejects(run(fakeIo({ input: { csvText: 't\nx', columnMapping: { sku: 'Nope' } } })), /names the column "Nope"/);
  await assert.rejects(run(fakeIo({ input: { csvText: 't\nx', columnMapping: [] } })), /"columnMapping" must be a JSON object/);
  await assert.rejects(run(fakeIo({ input: { csvText: 'title\n' } })), /no data rows/);
  await assert.rejects(run(fakeIo({ input: { csvText: 'title\n"x' } })), /never closed/);
  assert.throws(() => readOptions({ csvText: 'a', dryRun: false }), /"Confirm changes" is not ticked/);
});

test('csvUrl must be public https', () => {
  for (const bad of ['http://x.test/a.csv', 'https://localhost/a.csv', 'https://10.0.0.5/a.csv', 'https://192.168.1.2/a.csv', 'https://user:pw@x.test/a.csv', 'nonsense']) {
    assert.throws(() => assertPublicHttps(bad), /csvUrl/);
  }
  assert.doesNotThrow(() => assertPublicHttps('https://example.com/a.csv'));
});

test('csvUrl: downloads without credentials, then works like pasted text', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => { seen.push([String(url), init.headers]); return new Response('title,sku\nTee,T1', { status: 200 }); };
  const io = fakeIo({ input: { csvUrl: 'https://example.com/stock.csv', crosslyToken: TEST_TOKEN }, fetchImpl: async (u, i) => (String(u).includes('crossly') ? api()(u, i) : fetchImpl(u, i)) });
  await run(io);
  assert.equal(seen.length, 1);
  assert.equal(JSON.stringify(seen[0][1]).includes(TEST_TOKEN), false);
  assert.equal(io.rows[0].result, 'would_change');
  const bad = fakeIo({ input: { csvUrl: 'https://example.com/x.csv' }, fetchImpl: async () => new Response('no', { status: 404 }) });
  await assert.rejects(run(bad), /answered HTTP 404/);
  const big = fakeIo({ input: { csvUrl: 'https://example.com/x.csv' }, fetchImpl: async () => new Response('x', { status: 200, headers: { 'content-length': String(6 * 1024 * 1024) } }) });
  await assert.rejects(run(big), /larger than 5 MB/);
});

test('dry run with a token checks SKUs against the account and writes nothing', async () => {
  const fetchImpl = api({ existing: ['MUG-1'] });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, csvText: CSV }, fetchImpl });
  const result = await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['would_change', 'unchanged', 'unchanged', 'failed', 'failed']);
  assert.match(io.rows[1].note, /already exists/);
  assert.match(io.rows[2].note, /repeats an earlier line/);
  assert.equal(fetchImpl.writes().length, 0);
  assert.match(result.message, /^Dry run/);
});

test('live run: one POST per new item with an Idempotency-Key, the cap holds, the token stays hidden', async () => {
  const fetchImpl = api();
  const csv = 'title,sku\nA,S1\nB,S2\nC,S3';
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, csvText: csv, maxChanges: 2, ...live }, fetchImpl });
  await run(io);
  const w = fetchImpl.writes();
  assert.deepEqual(w.map((x) => [x.method, x.path, x.body.sku]), [['POST', '/v1/inventory', 'S1'], ['POST', '/v1/inventory', 'S2']]);
  assert.ok(w.every((x) => /^crossly-apify-[0-9a-f]{40}$/.test(x.headers['Idempotency-Key'])));
  assert.deepEqual(io.rows.map((r) => r.result), ['changed', 'changed', 'skipped']);
  assert.match(io.rows[0].note, /new-S1/);
  assert.equal(fetchImpl.calls.filter((c) => c.path === '/v1/inventory/sku-exists').length, 2);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('a failed write is reported and the run goes on; a live run needs the write scope', async () => {
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, csvText: 'title,sku\nA,S1\nB,S2', ...live }, fetchImpl: api({ failSku: 'S1' }) });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['failed', 'changed']);
  const ro = routeFetch((c) => (c.path === '/v1/me' ? { body: { userId: 'u', scopes: ['inventory:read'] } } : undefined));
  await assert.rejects(run(fakeIo({ input: { crosslyToken: TEST_TOKEN, csvText: 'title\nA', ...live }, fetchImpl: ro })), /lacks the "inventory:write" scope/);
});

test('a 429 on the SKU check is retried', async () => {
  let n = 0;
  const fetchImpl = routeFetch((call) => {
    if (call.path === '/v1/inventory/sku-exists' && ++n === 1) return { status: 429, headers: { 'retry-after': '1' }, body: { error: { code: 'rate_limited', message: 'slow' } } };
    return call.path === '/v1/me' ? { body: { userId: 'u', scopes: ['*'] } } : { body: { exists: false } };
  });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, csvText: 'title,sku\nA,S1' }, fetchImpl });
  await run(io);
  assert.equal(io.rows[0].result, 'would_change');
  assert.ok(io.sleeps.length >= 1);
});

test('skipExistingSku off creates without asking; skuPrefix and default labels apply', async () => {
  const fetchImpl = api({ existing: ['P-S1'] });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, csvText: 'title,sku\nA,S1', skipExistingSku: false, skuPrefix: 'P-', defaultLabels: 'imp, x', ...live }, fetchImpl });
  await run(io);
  assert.equal(fetchImpl.calls.some((c) => c.path === '/v1/inventory/sku-exists'), false);
  assert.deepEqual(fetchImpl.writes()[0].body, { defaultTitle: 'A', sku: 'P-S1', labels: ['imp', 'x'] });
});
