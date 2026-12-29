import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, routeFetch } from '../src/shared/testing.js';

const ID = '00000000-0000-4000-8000-000000000001';
const api = () =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['*'] } };
    if (call.method === 'GET') return { body: { id: ID, notes: 'old' } };
    return { body: { id: ID } };
  });
const rows = [{ id: ID, notes: 'new' }];

test('the default is a dry run: it reports before and after and writes nothing', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, rows }, fetchImpl });
  const result = await run(io);
  assert.equal(fetchImpl.writes().length, 0);
  assert.deepEqual(io.rows.map((r) => [r.result, r.before, r.after]), [['would_change', 'old', 'new']]);
  assert.match(result.message, /^Dry run/);
});

test('a dry run needs no token; a live run needs confirmChanges and a token', async () => {
  const offline = fakeIo({ input: { rows } });
  await run(offline);
  assert.equal(offline.rows[0].result, 'would_change');
  await assert.rejects(run(fakeIo({ input: { crosslyToken: TEST_TOKEN, rows, dryRun: false } })), /"Confirm changes" is not ticked/);
  await assert.rejects(run(fakeIo({ input: { rows, dryRun: false, confirmChanges: true } })), /Missing Crossly token/);
  await assert.rejects(run(fakeIo({ input: { rows: [] } })), /"rows" is empty/);
});

test('a confirmed run writes once per change with an Idempotency-Key, within the cap, and hides the token', async () => {
  const fetchImpl = api();
  const two = [...rows, { id: '00000000-0000-4000-8000-000000000002', notes: 'new' }];
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, rows: two, dryRun: false, confirmChanges: true, maxChanges: 1 }, fetchImpl });
  await run(io);
  const writes = fetchImpl.writes();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].method, 'PATCH');
  assert.match(writes[0].headers['Idempotency-Key'], /^crossly-apify-[0-9a-f]{40}$/);
  assert.deepEqual(writes[0].body, { notes: 'new' });
  assert.deepEqual(io.rows.map((r) => r.result), ['changed', 'skipped']);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});
