import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CrosslyError, canonicalJson, createCrosslyClient, idempotencyKeyFor, parseRetryAfter } from '../src/crossly.js';

const TOKEN = 'crossly_pat_SECRET_VALUE_123';

/** A fake fetch that answers from a queue and records every call. */
function fakeFetch(...answers) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url: String(url), method: init.method, headers: init.headers, body: init.body });
    const next = answers.shift();
    if (!next) throw new Error('fakeFetch: no more answers');
    if (next instanceof Error) throw next;
    const { status = 200, body, headers = {} } = next;
    return new Response(body === undefined ? '' : JSON.stringify(body), { status, headers });
  };
  fn.calls = calls;
  return fn;
}

function makeClient(fetchImpl, extra = {}) {
  const sleeps = [];
  const client = createCrosslyClient({
    token: TOKEN,
    fetchImpl,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    random: () => 0,
    now: () => 1_000_000,
    ...extra,
  });
  return { client, sleeps };
}

test('canonicalJson and idempotencyKeyFor ignore key order and change with the body', () => {
  assert.equal(canonicalJson({ b: 1, a: { d: [2, 1], c: undefined } }), '{"a":{"d":[2,1]},"b":1}');
  const k1 = idempotencyKeyFor({ defaultTitle: 'x', sku: '1' });
  assert.equal(k1, idempotencyKeyFor({ sku: '1', defaultTitle: 'x' }));
  assert.notEqual(k1, idempotencyKeyFor({ defaultTitle: 'x', sku: '2' }));
  assert.match(k1, /^crossly-apify-[0-9a-f]{40}$/);
});

test('parseRetryAfter reads seconds and HTTP dates', () => {
  assert.equal(parseRetryAfter('12'), 12);
  assert.equal(parseRetryAfter(null), undefined);
  assert.equal(parseRetryAfter('Thu, 01 Jan 1970 00:00:10 GMT', 4000), 6);
  assert.equal(parseRetryAfter('garbage'), undefined);
});

test('a token is required', () => {
  assert.throws(() => createCrosslyClient({ token: '  ' }), /token is required/);
});

test('getMe sends the bearer token to /v1/me', async () => {
  const f = fakeFetch({ body: { userId: 'u1', scopes: ['inventory:write'] } });
  const { client } = makeClient(f);
  const me = await client.getMe();
  assert.deepEqual(me.scopes, ['inventory:write']);
  assert.equal(f.calls[0].url, 'https://crossly.net/api/v1/me');
  assert.equal(f.calls[0].method, 'GET');
  assert.equal(f.calls[0].headers.Authorization, `Bearer ${TOKEN}`);
});

test('errors carry the API envelope and never the token', async () => {
  const f = fakeFetch({
    status: 401,
    body: { error: { code: 'invalid_token', message: 'Token revoked', retryable: false }, correlationId: 'req-1' },
  });
  const { client } = makeClient(f);
  await assert.rejects(client.getMe(), (err) => {
    assert.ok(err instanceof CrosslyError);
    assert.equal(err.status, 401);
    assert.equal(err.code, 'invalid_token');
    assert.equal(err.correlationId, 'req-1');
    assert.equal(JSON.stringify(err).includes(TOKEN), false);
    assert.equal(String(err.message + err.stack).includes(TOKEN), false);
    return true;
  });
  assert.equal(f.calls.length, 1);
});

test('429 waits for Retry-After and then retries', async () => {
  const f = fakeFetch(
    { status: 429, headers: { 'Retry-After': '2' }, body: { error: { code: 'rate_limited', message: 'slow down' } } },
    { body: { userId: 'u1' } },
  );
  const { client, sleeps } = makeClient(f);
  assert.equal((await client.getMe()).userId, 'u1');
  assert.deepEqual(sleeps, [2000]);
  assert.equal(f.calls.length, 2);
});

test('429 with a Retry-After beyond the cap is thrown instead of waited out', async () => {
  const f = fakeFetch({ status: 429, headers: { 'Retry-After': '3600' }, body: { error: { code: 'rate_limited', message: 'x' } } });
  const { client, sleeps } = makeClient(f);
  await assert.rejects(client.getMe(), (err) => err.status === 429 && err.retryAfterSeconds === 3600);
  assert.deepEqual(sleeps, []);
});

test('retry_storm 429 is never retried', async () => {
  const f = fakeFetch({ status: 429, headers: { 'Retry-After': '60' }, body: { error: { code: 'retry_storm', message: 'paused' } } });
  const { client, sleeps } = makeClient(f);
  await assert.rejects(client.getMe(), (err) => err.code === 'retry_storm');
  assert.equal(f.calls.length, 1);
  assert.deepEqual(sleeps, []);
});

test('5xx answers and network errors are retried with backoff', async () => {
  const f = fakeFetch(
    { status: 503, body: { error: { code: 'atlas_unavailable', message: 'later' } } },
    new TypeError('fetch failed'),
    { body: { userId: 'u1' } },
  );
  const { client, sleeps } = makeClient(f);
  assert.equal((await client.getMe()).userId, 'u1');
  assert.deepEqual(sleeps, [500, 1000]);
});

test('gives up after maxRetries', async () => {
  const f = fakeFetch(...Array.from({ length: 3 }, () => ({ status: 500, body: { error: { code: 'boom', message: 'x' } } })));
  const { client } = makeClient(f, { maxRetries: 2 });
  await assert.rejects(client.getMe(), (err) => err.status === 500);
  assert.equal(f.calls.length, 3);
});

test('non-retryable 4xx answers are thrown at once (plan limit)', async () => {
  const f = fakeFetch({
    status: 402,
    body: { error: { code: 'plan_limit_reached', message: 'Monthly item limit reached', details: { resetsAt: '2027-01-01T00:00:00Z' } } },
  });
  const { client, sleeps } = makeClient(f);
  await assert.rejects(client.createInventory({ defaultTitle: 'x' }), (err) => err.code === 'plan_limit_reached' && err.status === 402);
  assert.equal(f.calls.length, 1);
  assert.deepEqual(sleeps, []);
});

test('createInventory POSTs the body with an Idempotency-Key derived from it', async () => {
  const f = fakeFetch({ status: 201, body: { id: 'item-1', defaultTitle: 'x' } });
  const { client } = makeClient(f);
  const body = { defaultTitle: 'x', sku: 'S1' };
  const created = await client.createInventory(body);
  assert.deepEqual({ id: created.id, replayed: created.replayed }, { id: 'item-1', replayed: false });
  const call = f.calls[0];
  assert.equal(call.url, 'https://crossly.net/api/v1/inventory');
  assert.equal(call.method, 'POST');
  assert.equal(call.headers['Idempotency-Key'], idempotencyKeyFor(body));
  assert.equal(call.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(call.body), body);
});

test('createInventory reports an idempotent replay', async () => {
  const f = fakeFetch({ status: 201, headers: { 'Idempotent-Replayed': 'true' }, body: { id: 'item-1' } });
  const { client } = makeClient(f);
  assert.equal((await client.createInventory({ defaultTitle: 'x' })).replayed, true);
});

test('a still-running Idempotency-Key (409) is retried after Retry-After', async () => {
  const f = fakeFetch(
    { status: 409, headers: { 'Retry-After': '2' }, body: { error: { code: 'idempotency_in_progress', message: 'running' } } },
    { status: 201, body: { id: 'item-9' } },
  );
  const { client, sleeps } = makeClient(f);
  assert.equal((await client.createInventory({ defaultTitle: 'x' })).id, 'item-9');
  assert.deepEqual(sleeps, [2000]);
});

test('findBySku queries listInventory with an exact SKU and ignores archived rows', async () => {
  const f = fakeFetch(
    { body: { data: [{ id: 'a', sku: 'S 1', status: 'archived' }, { id: 'b', sku: 'S 1', status: 'active' }, { id: 'c', sku: 'S 10', status: 'active' }] } },
    { body: { data: [] } },
  );
  const { client } = makeClient(f);
  assert.deepEqual(await client.findBySku('S 1'), { id: 'b', status: 'active' });
  const url = new URL(f.calls[0].url);
  assert.equal(url.pathname, '/api/v1/inventory');
  assert.equal(url.searchParams.get('sku'), 'S 1');
  assert.equal(await client.findBySku('nope'), null);
});

test('an empty quota bucket makes the next request wait for the reset', async () => {
  const f = fakeFetch(
    { body: { userId: 'u1' }, headers: { 'X-Quota-Remaining': '0', 'X-Quota-Reset': '3' } },
    { body: { userId: 'u1' } },
  );
  const { client, sleeps } = makeClient(f);
  await client.getMe();
  assert.deepEqual(sleeps, []);
  await client.getMe();
  assert.deepEqual(sleeps, [3250]);
});
