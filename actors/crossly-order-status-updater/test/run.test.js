import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextNote, normalizeRow, rowProblem, run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, routeFetch } from '../src/shared/testing.js';

const ID1 = '00000000-0000-4000-8000-000000000001';
const ID2 = '00000000-0000-4000-8000-000000000002';
const rows = [{ orderId: ID1, status: 'delivered', note: 'Left at desk' }];
const open = { id: ID1, status: 'shipped', notes: 'Fragile' };

const api = (orders = {}) =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['*'] } };
    if (call.method === 'GET') {
      const o = orders[call.path.split('/').pop()];
      return o ? { body: o } : { status: 404, body: { error: { code: 'not_found', message: 'Order not found' } } };
    }
    return { body: {} };
  });

test('the default is a dry run: it shows before and after and writes nothing', async () => {
  const fetchImpl = api({ [ID1]: open });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, rows }, fetchImpl });
  const result = await run(io);
  assert.equal(fetchImpl.writes().length, 0);
  assert.deepEqual(io.rows[0].before, { status: 'shipped', note: 'Fragile' });
  assert.deepEqual(io.rows[0].after, { status: 'delivered', note: 'Fragile\nLeft at desk' });
  assert.equal(io.rows[0].result, 'would_change');
  assert.match(result.message, /^Dry run/);
});

test('without a token a dry run checks the rows offline and calls nothing', async () => {
  const io = fakeIo({ input: { rows: [...rows, { orderId: ID2, status: 'refunded' }, { orderId: ID2 }] } });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['would_change', 'failed', 'failed']);
  assert.match(io.rows[1].error, /Unknown status "refunded"/);
  assert.match(io.rows[2].error, /neither a "status" nor a "note"/);
});

test('a live run needs confirmChanges and a token; bad input names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { crosslyToken: TEST_TOKEN, rows, dryRun: false } })), /"Confirm changes" is not ticked/);
  await assert.rejects(run(fakeIo({ input: { rows, dryRun: false, confirmChanges: true } })), /Missing Crossly token/);
  await assert.rejects(run(fakeIo({ input: {} })), /Nothing to do/);
  await assert.rejects(run(fakeIo({ input: { rows, noteMode: 'merge' } })), /Unknown noteMode "merge"/);
  await assert.rejects(run(fakeIo({ input: { rows: {} } })), /"rows" must be a JSON array/);
});

test('a confirmed run patches each order once with an Idempotency-Key, only the changed fields, within the cap', async () => {
  const fetchImpl = api({ [ID1]: open, [ID2]: { ...open, id: ID2 } });
  const two = [...rows, { orderId: ID2, status: 'completed' }];
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, rows: two, dryRun: false, confirmChanges: true, maxChanges: 1 }, fetchImpl });
  await run(io);
  const writes = fetchImpl.writes();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].method, 'PATCH');
  assert.equal(writes[0].path, `/v1/orders/${ID1}`);
  assert.match(writes[0].headers['Idempotency-Key'], /^crossly-apify-[0-9a-f]{40}$/);
  assert.deepEqual(writes[0].body, { status: 'delivered', notes: 'Fragile\nLeft at desk' });
  assert.deepEqual(io.rows.map((r) => r.result), ['changed', 'skipped']);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('an order already at the status with the note present is unchanged; a cancelled or missing one fails and the run goes on', async () => {
  const fetchImpl = api({ [ID1]: { ...open, status: 'delivered', notes: 'Fragile\nLeft at desk' }, [ID2]: { ...open, id: ID2, status: 'cancelled' } });
  const ID3 = '00000000-0000-4000-8000-000000000003';
  const input = {
    crosslyToken: TEST_TOKEN, dryRun: false, confirmChanges: true,
    rows: [...rows, { orderId: ID2, status: 'shipped' }, { orderId: ID3, status: 'shipped' }],
  };
  const io = fakeIo({ input, fetchImpl });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['unchanged', 'failed', 'failed']);
  assert.match(io.rows[2].error, /Could not read the order/);
  assert.equal(fetchImpl.writes().length, 0);
});

test('replace mode overwrites the note and a refused write is reported while the run goes on', async () => {
  const fetchImpl = routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { scopes: ['*'] } };
    if (call.method === 'GET') return { body: { ...open, id: call.path.split('/').pop() } };
    if (call.path.endsWith(ID1)) return { status: 422, body: { error: { code: 'validation_failed', message: 'status not allowed' } } };
    return { body: {} };
  });
  const two = [{ orderId: ID1, note: 'x' }, { orderId: ID2, note: 'New note' }];
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, rows: two, noteMode: 'replace', dryRun: false, confirmChanges: true }, fetchImpl });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['failed', 'changed']);
  assert.deepEqual(fetchImpl.writes()[1].body, { notes: 'New note' });
});

test('rows can come from a dataset with other column names', async () => {
  const fetchImpl = api({ [ID2]: { ...open, id: ID2 } });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, datasetId: 'ds' }, datasets: { ds: [{ order_id: ID2, Status: 'In Transit' }] }, fetchImpl });
  await run(io);
  assert.equal(io.rows[0].after.status, 'in_transit');
});

test('helpers', () => {
  assert.equal(nextNote(null, 'a', 'append'), 'a');
  assert.equal(nextNote('a', 'a', 'append'), 'a');
  assert.equal(nextNote('a', 'b', 'replace'), 'b');
  assert.equal(rowProblem(normalizeRow({ orderId: 'x', status: 'shipped' }, 1)), 'The order id must be the Crossly order id (a UUID), not the marketplace order number');
  assert.match(rowProblem(normalizeRow({ orderId: ID1, note: 'x'.repeat(2001) }, 1)), /longer than 2000/);
});

test('more than 1000 rows are refused', async () => {
  await assert.rejects(run(fakeIo({ input: { rows: Array.from({ length: 1001 }, () => rows[0]) } })), /Too many rows/);
});

test('setting shipped says that the marketplace is told too, and sends exactly { status }', async () => {
  const fetchImpl = api({ [ID1]: { id: ID1, status: 'needs_fulfillment', notes: null } });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, dryRun: false, confirmChanges: true, rows: [{ orderId: ID1, status: 'shipped' }] }, fetchImpl });
  await run(io);
  const sent = fetchImpl.writes();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].method, 'PATCH');
  assert.equal(sent[0].path, `/v1/orders/${ID1}`);
  assert.deepEqual(sent[0].body, { status: 'shipped' });
  assert.match(io.rows[0].note, /marks the order shipped on its marketplace/);
});

test('an appended note that would pass the 2000 characters Crossly takes is refused for that row', async () => {
  const fetchImpl = api({ [ID1]: { id: ID1, status: 'shipped', notes: 'a'.repeat(1990) } });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, dryRun: false, confirmChanges: true, rows: [{ orderId: ID1, note: 'a second note' }] }, fetchImpl });
  await run(io);
  assert.equal(fetchImpl.writes().length, 0);
  assert.equal(io.rows[0].result, 'failed');
  assert.match(io.rows[0].error, /Crossly takes 2000/);
});

test('a live run needs orders:read and orders:write, exactly', async () => {
  const fetchImpl = routeFetch((call) => (call.path === '/v1/me' ? { body: { userId: 'u1', scopes: ['orders:read', 'fulfillment:write'] } } : undefined));
  await assert.rejects(run(fakeIo({ input: { crosslyToken: TEST_TOKEN, dryRun: false, confirmChanges: true, rows }, fetchImpl })), /lacks the "orders:write" scope/);
});
