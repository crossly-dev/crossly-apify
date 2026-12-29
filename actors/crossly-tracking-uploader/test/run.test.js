import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run } from '../src/run.js';
import { csvToObjects, normalizeRow } from '../src/rows.js';
import { TEST_TOKEN, fakeIo, routeFetch } from '../src/shared/testing.js';

const ID1 = '00000000-0000-4000-8000-000000000001';
const ID2 = '00000000-0000-4000-8000-000000000002';
const rows = [{ orderId: ID1, trackingNumber: '9400 1118 9922', carrier: 'USPS' }];

const api = (orders = {}) =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['*'] } };
    if (call.method === 'GET') {
      const id = call.path.split('/').pop();
      return orders[id] ? { body: orders[id] } : { status: 404, body: { error: { code: 'not_found', message: 'Order not found' } } };
    }
    return { body: { jobId: 'job-1' } };
  });
const open = { id: ID1, status: 'needs_fulfillment', trackingNumber: null, carrier: null };

test('the default is a dry run: it reports before and after and uploads nothing', async () => {
  const fetchImpl = api({ [ID1]: open });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, rows }, fetchImpl });
  const result = await run(io);
  assert.equal(fetchImpl.writes().length, 0);
  assert.equal(io.rows.length, 1);
  assert.equal(io.rows[0].result, 'would_change');
  assert.deepEqual(io.rows[0].after, { trackingNumber: '940011189922', carrier: 'USPS' });
  assert.equal(io.rows[0].before.status, 'needs_fulfillment');
  assert.match(result.message, /^Dry run/);
});

test('without a token a dry run checks the rows offline and calls nothing', async () => {
  const io = fakeIo({ input: { rows: [...rows, { orderId: 'nope', trackingNumber: '1', carrier: 'UPS' }] } });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['would_change', 'failed']);
  assert.match(io.rows[1].error, /Crossly order id/);
});

test('a live run needs confirmChanges and a token; empty input is refused', async () => {
  await assert.rejects(run(fakeIo({ input: { crosslyToken: TEST_TOKEN, rows, dryRun: false } })), /"Confirm changes" is not ticked/);
  await assert.rejects(run(fakeIo({ input: { rows, dryRun: false, confirmChanges: true } })), /Missing Crossly token/);
  await assert.rejects(run(fakeIo({ input: {} })), /Nothing to do/);
  await assert.rejects(run(fakeIo({ input: { rows: 'x' } })), /"rows" must be a JSON array/);
  await assert.rejects(run(fakeIo({ input: { rows, maxChanges: 0 } })), /"maxChanges" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { rows, dryRun: 'yes' } })), /"dryRun" must be true or false/);
});

test('a confirmed run posts each tracking once with an Idempotency-Key, within the cap, and hides the token', async () => {
  const fetchImpl = api({ [ID1]: open, [ID2]: { ...open, id: ID2 } });
  const two = [...rows, { orderId: ID2, trackingNumber: '1Z999', carrier: 'UPS' }];
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, rows: two, dryRun: false, confirmChanges: true, maxChanges: 1 }, fetchImpl });
  await run(io);
  const writes = fetchImpl.writes();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].method, 'POST');
  assert.equal(writes[0].path, `/v1/orders/${ID1}/tracking`);
  assert.match(writes[0].headers['Idempotency-Key'], /^crossly-apify-[0-9a-f]{40}$/);
  assert.deepEqual(writes[0].body, { trackingNumber: '940011189922', carrier: 'USPS' });
  assert.deepEqual(io.rows.map((r) => r.result), ['changed', 'skipped']);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('an order that already has this tracking is unchanged, a cancelled or missing order fails, the run goes on', async () => {
  const fetchImpl = api({
    [ID1]: { ...open, trackingNumber: '940011189922', carrier: 'usps' },
    [ID2]: { ...open, id: ID2, status: 'cancelled' },
  });
  const ID3 = '00000000-0000-4000-8000-000000000003';
  const input = {
    crosslyToken: TEST_TOKEN, dryRun: false, confirmChanges: true,
    rows: [...rows, { orderId: ID2, trackingNumber: 'A1', carrier: 'UPS' }, { orderId: ID3, trackingNumber: 'B2', carrier: 'UPS' }, { orderId: ID1, trackingNumber: 'C3', carrier: 'UPS' }],
  };
  const io = fakeIo({ input, fetchImpl });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['unchanged', 'failed', 'failed', 'failed']);
  assert.match(io.rows[1].error, /cancelled/);
  assert.match(io.rows[2].error, /Could not read the order/);
  assert.match(io.rows[3].error, /twice/);
  assert.equal(fetchImpl.writes().length, 0);
});

test('a write refused by Crossly is reported as failed and the run goes on', async () => {
  const fetchImpl = routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { scopes: ['*'] } };
    if (call.method === 'GET') return { body: { ...open, id: call.path.split('/').pop() } };
    if (call.path.includes(ID1)) return { status: 422, body: { error: { code: 'validation_failed', message: 'carrier not supported' } } };
    return { body: {} };
  });
  const two = [...rows, { orderId: ID2, trackingNumber: 'X9', carrier: 'UPS' }];
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, rows: two, dryRun: false, confirmChanges: true }, fetchImpl });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['failed', 'changed']);
  assert.match(io.rows[0].error, /carrier not supported/);
});

test('rows come from CSV text and from a dataset, with flexible column names', async () => {
  const fetchImpl = api({ [ID1]: open, [ID2]: { ...open, id: ID2 } });
  const csv = `Order ID;Tracking Number;Carrier\n${ID1};"94 00,1";USPS\n`;
  const io = fakeIo({
    input: { crosslyToken: TEST_TOKEN, csv, datasetId: 'ds1' },
    datasets: { ds1: [{ order_id: ID2, tracking_number: 'Z1', courier: 'UPS' }] },
    fetchImpl,
  });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.targetId), [ID1, ID2]);
  assert.equal(io.rows[0].after.trackingNumber, '9400,1');
  assert.deepEqual(normalizeRow({ Waybill: 'x' }, 1).trackingNumber, '');
  assert.throws(() => csvToObjects('orderId,trackingNumber,carrier'), /header row and at least one data row/);
});

test('more than 1000 rows are refused', async () => {
  const many = Array.from({ length: 1001 }, () => rows[0]);
  await assert.rejects(run(fakeIo({ input: { rows: many } })), /Too many rows/);
});

test('fulfillment:write is enough to upload (with orders:read); a token with neither write scope is refused', async () => {
  const withScopes = (scopes) =>
    routeFetch((call) => {
      if (call.path === '/v1/me') return { body: { userId: 'u1', scopes } };
      if (call.method === 'GET') return { body: open };
      return { body: { jobId: 'job-1' } };
    });
  const ok = withScopes(['orders:read', 'fulfillment:write']);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, dryRun: false, confirmChanges: true, rows }, fetchImpl: ok });
  await run(io);
  const sent = ok.writes();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].path, `/v1/orders/${ID1}/tracking`);
  assert.deepEqual(sent[0].body, { trackingNumber: '940011189922', carrier: 'USPS' });
  await assert.rejects(run(fakeIo({ input: { crosslyToken: TEST_TOKEN, dryRun: false, confirmChanges: true, rows }, fetchImpl: withScopes(['orders:read']) })), /needs one of these scopes: orders:write, fulfillment:write/);
});
