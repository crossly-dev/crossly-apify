import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CrosslyError, canonicalJson, createCrosslyClient, idempotencyKeyFor, parseRetryAfter } from '../client.js';
import { TEST_TOKEN, fakeFetch, pageOf, routeFetch } from '../testing.js';

function makeClient(fetchImpl, extra = {}) {
  const sleeps = [];
  const client = createCrosslyClient({
    token: TEST_TOKEN,
    fetchImpl,
    sleep: async (ms) => void sleeps.push(ms),
    random: () => 0,
    now: () => 1_000_000,
    ...extra,
  });
  return { client, sleeps };
}

const collect = async (iterable) => {
  const out = [];
  for await (const x of iterable) out.push(x);
  return out;
};

test('idempotencyKeyFor ignores key order, changes with the body and with the scope', () => {
  assert.equal(canonicalJson({ b: 1, a: { d: [2, 1], c: undefined } }), '{"a":{"d":[2,1]},"b":1}');
  const k1 = idempotencyKeyFor({ a: 1, b: 2 });
  assert.equal(k1, idempotencyKeyFor({ b: 2, a: 1 }));
  assert.notEqual(k1, idempotencyKeyFor({ a: 1, b: 3 }));
  assert.match(k1, /^crossly-apify-[0-9a-f]{40}$/);
  assert.equal(idempotencyKeyFor({ a: 1 }, 'run-1'), idempotencyKeyFor({ a: 1 }, 'run-1'));
  assert.notEqual(idempotencyKeyFor({ a: 1 }, 'run-1'), idempotencyKeyFor({ a: 1 }, 'run-2'));
  assert.notEqual(idempotencyKeyFor({ a: 1 }, 'run-1'), idempotencyKeyFor({ a: 1 }));
});

test('parseRetryAfter reads seconds and HTTP dates', () => {
  assert.equal(parseRetryAfter('12'), 12);
  assert.equal(parseRetryAfter(null), undefined);
  assert.equal(parseRetryAfter('Thu, 01 Jan 1970 00:00:10 GMT', 4000), 6);
  assert.equal(parseRetryAfter('garbage'), undefined);
});

test('a token is required, and is sent only as the bearer header', async () => {
  assert.throws(() => createCrosslyClient({ token: '  ' }), /token is required/);
  const f = fakeFetch({ body: { userId: 'u1', scopes: ['*'] } });
  const { client } = makeClient(f);
  assert.deepEqual((await client.getMe()).scopes, ['*']);
  assert.equal(f.calls[0].url, 'https://crossly.net/api/v1/me');
  assert.equal(f.calls[0].headers.Authorization, `Bearer ${TEST_TOKEN}`);
  assert.equal(f.calls[0].url.includes(TEST_TOKEN), false);
});

test('errors carry the API envelope and never the token', async () => {
  const f = fakeFetch({
    status: 403,
    body: { error: { code: 'insufficient_scope', message: 'Missing scope', required: 'orders:read' }, correlationId: 'req-1' },
  });
  const { client } = makeClient(f);
  await assert.rejects(client.get('/v1/orders'), (err) => {
    assert.ok(err instanceof CrosslyError);
    assert.deepEqual([err.status, err.code, err.correlationId, err.required], [403, 'insufficient_scope', 'req-1', 'orders:read']);
    assert.equal(JSON.stringify(err).includes(TEST_TOKEN), false);
    assert.equal(String(err.message + err.stack).includes(TEST_TOKEN), false);
    return true;
  });
});

test('the router\'s own validation error shape is understood', async () => {
  const f = fakeFetch({ status: 400, body: { error: 'Validation Error', message: 'querystring/limit must be <= 100' } });
  const { client } = makeClient(f);
  await assert.rejects(client.get('/v1/inventory', { limit: 500 }), (err) => err.code === 'validation_error' && /limit must be/.test(err.message));
});

test('429 waits for Retry-After and retries; a wait beyond the cap is thrown; retry_storm is never retried', async () => {
  const limited = { status: 429, headers: { 'Retry-After': '2' }, body: { error: { code: 'rate_limited', message: 'slow down' } } };
  const a = fakeFetch(limited, { body: { ok: 1 } });
  const first = makeClient(a);
  assert.deepEqual(await first.client.get('/v1/x'), { ok: 1 });
  assert.deepEqual(first.sleeps, [2000]);

  const b = fakeFetch({ ...limited, headers: { 'Retry-After': '3600' } });
  const second = makeClient(b);
  await assert.rejects(second.client.get('/v1/x'), (err) => err.status === 429 && err.retryAfterSeconds === 3600);
  assert.deepEqual(second.sleeps, []);

  const c = fakeFetch({ status: 429, headers: { 'Retry-After': '60' }, body: { error: { code: 'retry_storm', message: 'paused' } } });
  const third = makeClient(c);
  await assert.rejects(third.client.get('/v1/x'), (err) => err.code === 'retry_storm');
  assert.equal(c.calls.length, 1);
});

test('5xx answers and network errors are retried with backoff, up to maxRetries', async () => {
  const f = fakeFetch({ status: 503, body: { error: { code: 'atlas_unavailable', message: 'later' } } }, new TypeError('fetch failed'), { body: { ok: 1 } });
  const { client, sleeps } = makeClient(f);
  assert.deepEqual(await client.get('/v1/x'), { ok: 1 });
  assert.deepEqual(sleeps, [500, 1000]);

  const g = fakeFetch(...Array.from({ length: 3 }, () => ({ status: 500, body: { error: { code: 'boom', message: 'x' } } })));
  const again = makeClient(g, { maxRetries: 2 });
  await assert.rejects(again.client.get('/v1/x'), (err) => err.status === 500);
  assert.equal(g.calls.length, 3);
});

test('an empty quota bucket makes the next request wait for the reset', async () => {
  const f = fakeFetch({ body: {}, headers: { 'X-Quota-Remaining': '0', 'X-Quota-Reset': '3' } }, { body: {} });
  const { client, sleeps } = makeClient(f);
  await client.get('/v1/x');
  assert.deepEqual(sleeps, []);
  await client.get('/v1/x');
  assert.deepEqual(sleeps, [3250]);
});

test('a write must carry an Idempotency-Key, and sends it with the JSON body', async () => {
  const f = fakeFetch({ status: 200, body: { affected: 1 }, headers: { 'Idempotent-Replayed': 'true' } });
  const { client } = makeClient(f);
  await assert.rejects(client.write('POST', '/v1/inventory/bulk-quantity', { a: 1 }), (err) => err.code === 'missing_idempotency_key');
  assert.equal(f.calls.length, 0);
  const done = await client.write('POST', '/v1/inventory/bulk-quantity', { a: 1 }, 'key-1');
  assert.equal(done.replayed, true);
  assert.equal(f.calls[0].headers['Idempotency-Key'], 'key-1');
  assert.equal(f.calls[0].headers['Content-Type'], 'application/json');
  assert.deepEqual(f.calls[0].body, { a: 1 });
});

test('a still-running Idempotency-Key (409) is retried after Retry-After with the same key', async () => {
  const f = fakeFetch(
    { status: 409, headers: { 'Retry-After': '2' }, body: { error: { code: 'idempotency_in_progress', message: 'running' } } },
    { status: 200, body: { ok: 1 } },
  );
  const { client, sleeps } = makeClient(f);
  await client.write('PATCH', '/v1/inventory/1', { quantity: 2 }, 'key-9');
  assert.deepEqual(sleeps, [2000]);
  assert.deepEqual(f.calls.map((c) => c.headers['Idempotency-Key']), ['key-9', 'key-9']);
});

test('paginate walks pages with totals, without totals, and stops at maxItems', async () => {
  const all = Array.from({ length: 250 }, (_, i) => ({ id: i }));
  const withTotals = routeFetch((call) => pageOf(all, call));
  assert.equal((await collect(makeClient(withTotals).client.paginate('/v1/inventory', { query: { status: 'active', empty: '' } }))).length, 250);
  assert.deepEqual(withTotals.calls.map((c) => c.query.page), ['1', '2', '3']);
  assert.deepEqual(withTotals.calls[0].query, { status: 'active', page: '1', limit: '100' });

  // 200 rows and no totals: a third, empty page is the only way to know the list ended.
  const noTotals = routeFetch((call) => pageOf(all.slice(0, 200), call, { totals: false }));
  assert.equal((await collect(makeClient(noTotals).client.paginate('/v1/orders'))).length, 200);
  assert.equal(noTotals.calls.length, 3);

  const capped = routeFetch((call) => pageOf(all, call));
  assert.equal((await collect(makeClient(capped).client.paginate('/v1/inventory', { maxItems: 30 }))).length, 30);
  assert.equal(capped.calls.length, 1);
  assert.equal(capped.calls[0].query.limit, '30');
});

test('paginateCursor follows meta.nextCursor', async () => {
  const f = routeFetch((call) =>
    call.query.cursor === 'c2'
      ? { body: { data: [{ id: 3 }], meta: { nextCursor: null } } }
      : { body: { data: [{ id: 1 }, { id: 2 }], meta: { nextCursor: 'c2' } } },
  );
  const rows = await collect(makeClient(f).client.paginateCursor('/v1/listings/publish-tasks', { query: { state: 'failed' } }));
  assert.deepEqual(rows.map((r) => r.id), [1, 2, 3]);
  assert.equal(f.calls[0].query.cursor, undefined);
  assert.equal(f.calls[1].query.cursor, 'c2');
});

test('array query values are repeated', async () => {
  const f = fakeFetch({ body: { data: [] } });
  await makeClient(f).client.get('/v1/listings', { tag: ['a', 'b'] });
  assert.equal(new URL(f.calls[0].url).searchParams.getAll('tag').join(), 'a,b');
});
