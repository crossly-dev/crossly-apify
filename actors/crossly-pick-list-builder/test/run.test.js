import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHUNK, buildHtml, run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, routeFetch } from '../src/shared/testing.js';

const me = { body: { userId: 'u1', scopes: ['orders:read'] } };
const line = (i, extra = {}) => ({ orderId: `o-${i}`, orderNumber: `CR-${i}`, platform: 'ebay', title: `Item <${i}>`, sku: `S-${i % 3}`, quantity: 1, buyer: 'Jo Buyer', ...extra });
const list = (groups, seen = []) =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return me;
    seen.push(call.query);
    return { body: { groups: typeof groups === 'function' ? groups(call) : groups, orderCount: 0, itemCount: 0 } };
  });

test('without a token it writes a sample pick list and page and calls nothing', async () => {
  const io = fakeIo();
  const result = await run(io);
  assert.ok(io.rows.length > 0);
  assert.equal(io.values.SUMMARY.demo, true);
  assert.match(io.values['PICK_LIST.html'], /<h2>A-01<\/h2>/);
  assert.match(result.message, /Demo run/);
});

test('rows are sorted by bin with no-bin last, the buyer is dropped, the page is escaped and printable', async () => {
  const groups = [
    { bin: null, lines: [line(1)] },
    { bin: 'B-2', lines: [line(2), line(3, { orderId: 'o-3', sku: 'S-2' })] },
    { bin: 'A-10', lines: [line(4, { sku: 'S-1', quantity: 2 })] },
    { bin: 'A-9', lines: [line(5, { sku: 'S-1', quantity: 3, orderNumber: 'CR-5' })] },
  ];
  const fetchImpl = list(groups);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl });
  const result = await run(io);
  assert.deepEqual(io.rows.map((r) => r.bin), ['A-9', 'A-10', 'B-2', 'B-2', null]);
  assert.equal(fetchImpl.writes().length, 0);
  assert.match(result.message, /5 line\(s\), 8 unit\(s\) for 5 order\(s\) in 4 bin\(s\)/);
  const html = io.values['PICK_LIST.html'];
  assert.match(html, /Item &lt;2&gt;/);
  assert.equal(html.includes('Item <2>'), false);
  assert.match(html, /No bin recorded/);
  assert.match(io.valueOptions['PICK_LIST.html'].contentType, /^text\/html/);
  const all = io.everything() + html;
  for (const secret of [TEST_TOKEN, 'Jo Buyer']) assert.equal(all.includes(secret), false, secret);
});

test('order ids go to Crossly 500 at a time and the groups are merged', async () => {
  const ids = Array.from({ length: CHUNK * 2 + 1 }, (_, i) => `id-${i}`);
  const seen = [];
  const fetchImpl = list((call) => [{ bin: 'A-1', lines: [line(call.query.orderIds.split(',').length)] }], seen);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, orderIds: ids, storefrontId: '00000000-0000-4000-8000-000000000001' }, fetchImpl });
  await run(io);
  assert.deepEqual(seen.map((q) => q.orderIds.split(',').length), [500, 500, 1]);
  assert.ok(seen.every((q) => q.storefrontId === '00000000-0000-4000-8000-000000000001'));
  assert.equal(io.rows.length, 3);
});

test('no order ids asks for every order still to ship; maxLines stops the list', async () => {
  const seen = [];
  const fetchImpl = list([{ bin: 'A-1', lines: Array.from({ length: 10 }, (_, i) => line(i)) }], seen);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, maxLines: 4 }, fetchImpl });
  const result = await run(io);
  assert.equal('orderIds' in seen[0], false);
  assert.equal(io.rows.length, 4);
  assert.equal(io.values.SUMMARY.truncated, true);
  assert.match(result.message, /Stopped at the maximum/);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { maxLines: -1 } })), /"maxLines" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { storefrontId: 'main' } })), /"storefrontId" must be a store id/);
  await assert.rejects(run(fakeIo({ input: { orderIds: 5 } })), /"orderIds" must be a list/);
  await assert.rejects(run(fakeIo({ input: { orderIds: ['a b'] } })), /"orderIds" holds an id with a space/);
});

test('an empty pick list still writes a page', async () => {
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl: list([]) });
  await run(io);
  assert.equal(io.rows.length, 0);
  assert.match(io.values['PICK_LIST.html'], /Nothing to pick/);
  assert.match(buildHtml([], { generatedAt: 'x' }), /0 order\(s\)/);
});

test('a 503 on the list is retried', async () => {
  let first = true;
  const fetchImpl = routeFetch((call) => {
    if (call.path === '/v1/me') return me;
    if (first) {
      first = false;
      return { status: 503, body: { error: { code: 'unavailable', message: 'later' } } };
    }
    return { body: { groups: [{ bin: 'A', lines: [line(1)] }] } };
  });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl });
  await run(io);
  assert.equal(io.rows.length, 1);
});
