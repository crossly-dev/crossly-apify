import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const me = { body: { userId: 'u1', scopes: ['*'] } };

test('without a token it writes demo rows and calls nothing', async () => {
  const io = fakeIo();
  const result = await run(io);
  assert.ok(io.rows.length > 0);
  assert.equal(io.values.SUMMARY.demo, true);
  assert.match(result.message, /Demo run/);
});

test('reads every page and never shows the token', async () => {
  const all = Array.from({ length: 130 }, (_, i) => ({ id: `id-${i}`, defaultTitle: `Item ${i}` }));
  const fetchImpl = routeFetch((call) => (call.path === '/v1/me' ? me : pageOf(all, call)));
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl });
  const result = await run(io);
  assert.equal(io.rows.length, 130);
  assert.deepEqual(io.rows[0], { id: 'id-0', title: 'Item 0' });
  assert.equal(fetchImpl.writes().length, 0);
  assert.match(result.message, /130 row/);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { maxItems: -1 } })), /"maxItems" must be a whole number/);
});
