import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeRow, run, urlLabel } from '../src/run.js';
import { TEST_TOKEN, fakeIo, routeFetch } from '../src/shared/testing.js';

const EVENTS = ['order.created', 'order.shipped', 'inventory.quantity_changed'].map((id) => ({ id }));
const hook = (n, over = {}) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  url: `https://example.com/hooks/h${n}`,
  kind: 'json',
  events: ['order.created'],
  name: null,
  description: null,
  enabled: true,
  oauthAppId: null,
  ...over,
});

function api(existing, { onWrite } = {}) {
  return routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['webhooks:read', 'webhooks:write'] } };
    if (call.path === '/v1/webhooks/events') return { body: { data: EVENTS } };
    if (call.method === 'GET' && call.path === '/v1/webhooks') return { body: { data: existing } };
    if (onWrite) return onWrite(call);
    if (call.method === 'POST') return { status: 201, body: { id: 'new-1', secret: 'whsec_SHOULD_NEVER_APPEAR', url: call.body.url } };
    if (call.method === 'PATCH') return { body: { webhook: { id: 'x' } } };
    if (call.method === 'DELETE') return { body: { ok: true } };
    return undefined;
  });
}

const input = (webhooks, extra = {}) => ({ crosslyToken: TEST_TOKEN, webhooks, ...extra });
const LIVE = { dryRun: false, confirmChanges: true };

test('a run without a token is an offline dry run that calls nothing', async () => {
  const io = fakeIo({ input: { webhooks: [{ url: 'https://example.com/a', events: ['order.created'] }] } });
  const result = await run(io);
  assert.deepEqual(io.rows.map((r) => [r.action, r.result]), [['create_webhook', 'would_change']]);
  assert.match(result.message, /^Dry run/);
});

test('the default dry run reports create, update, unchanged and removal, and sends no write', async () => {
  const fetchImpl = api([hook(1), hook(2, { events: ['order.shipped'] }), hook(3)]);
  const io = fakeIo({
    input: input([
      { url: 'https://example.com/hooks/h1', events: ['order.created'] },
      { url: 'https://example.com/hooks/h2', events: ['order.created', 'order.shipped'], name: 'Orders' },
      { url: 'https://example.com/hooks/new', events: ['order.created'] },
    ], { allowDelete: true }),
    fetchImpl,
  });
  await run(io);
  assert.equal(fetchImpl.writes().length, 0);
  assert.deepEqual(io.rows.map((r) => [r.action, r.result]), [
    ['update_webhook', 'unchanged'],
    ['update_webhook', 'would_change'],
    ['create_webhook', 'would_change'],
    ['delete_webhook', 'would_change'],
  ]);
  assert.deepEqual(io.rows[1].before, { events: ['order.shipped'], name: null });
  assert.deepEqual(io.rows[1].after, { events: ['order.created', 'order.shipped'], name: 'Orders' });
});

test('a live run needs confirmChanges and a token', async () => {
  const w = [{ url: 'https://example.com/a', events: ['order.created'] }];
  await assert.rejects(run(fakeIo({ input: input(w, { dryRun: false }) })), /"Confirm changes" is not ticked/);
  await assert.rejects(run(fakeIo({ input: { webhooks: w, ...LIVE } })), /Missing Crossly token/);
  await assert.rejects(run(fakeIo({ input: { webhooks: [] } })), /"webhooks" is empty/);
  await assert.rejects(run(fakeIo({ input: { webhooks: 'x' } })), /"webhooks" must be a JSON array/);
});

test('a confirmed run writes once per change with an Idempotency-Key and never shows the secret or a full url', async () => {
  const fetchImpl = api([hook(2, { events: ['order.shipped'] })]);
  const io = fakeIo({
    input: input([
      { url: 'https://example.com/hooks/h2', events: ['order.created'] },
      { url: 'https://example.com/hooks/secret-path-abc123', events: ['order.created'], name: 'New' },
    ], LIVE),
    fetchImpl,
  });
  await run(io);
  const writes = fetchImpl.writes();
  assert.deepEqual(writes.map((w) => [w.method, w.path]), [
    ['PATCH', '/v1/webhooks/00000000-0000-4000-8000-000000000002'],
    ['POST', '/v1/webhooks'],
  ]);
  for (const w of writes) assert.match(w.headers['Idempotency-Key'], /^crossly-apify-[0-9a-f]{40}$/);
  assert.deepEqual(writes[0].body, { events: ['order.created'] });
  assert.equal(writes[1].body.name, 'New');
  assert.deepEqual(io.rows.map((r) => r.result), ['changed', 'changed']);
  const seen = io.everything();
  assert.equal(seen.includes(TEST_TOKEN), false);
  assert.equal(seen.includes('whsec_SHOULD_NEVER_APPEAR'), false);
  assert.equal(seen.includes('secret-path-abc123'), false);
});

test('removals need allowDelete, protected urls and app webhooks are never removed', async () => {
  const existing = [hook(1), hook(2, { url: 'https://hooks.zapier.com/x/abc' }), hook(3, { oauthAppId: 'app-1' })];
  const w = [{ url: 'https://example.com/keep', events: ['order.created'] }];

  const noDelete = api(existing);
  const a = fakeIo({ input: input(w, { ...LIVE, protectedUrlPatterns: ['hooks.zapier.com'] }), fetchImpl: noDelete });
  await run(a);
  assert.equal(noDelete.writes().filter((c) => c.method === 'DELETE').length, 0);
  assert.deepEqual(a.rows.map((r) => [r.action, r.result]), [
    ['create_webhook', 'changed'],
    ['delete_webhook', 'skipped'],
    ['delete_webhook', 'unchanged'],
  ]);

  const withDelete = api(existing);
  const b = fakeIo({ input: input(w, { ...LIVE, allowDelete: true, protectedUrlPatterns: ['hooks.zapier.com'] }), fetchImpl: withDelete });
  await run(b);
  const deletes = withDelete.writes().filter((c) => c.method === 'DELETE');
  assert.deepEqual(deletes.map((d) => d.path), ['/v1/webhooks/00000000-0000-4000-8000-000000000001']);
});

test('the cap holds and a failed write is reported while the run goes on', async () => {
  const fetchImpl = api([], {
    onWrite: (call) => (call.body.url.endsWith('/a') ? { status: 422, body: { error: { code: 'validation_error', message: 'bad destination' } } } : { status: 201, body: { id: 'n' } }),
  });
  const io = fakeIo({
    input: input([
      { url: 'https://example.com/a', events: ['order.created'] },
      { url: 'https://example.com/b', events: ['order.created'] },
      { url: 'https://example.com/c', events: ['order.created'] },
    ], { ...LIVE, maxChanges: 2 }),
    fetchImpl,
  });
  const result = await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['failed', 'changed', 'skipped']);
  assert.match(io.rows[0].error, /bad destination/);
  assert.equal(fetchImpl.writes().length, 2);
  assert.equal(result.failed, false);
});

test('bad rows fail on their own and do not stop the others', async () => {
  const fetchImpl = api([]);
  const io = fakeIo({
    input: input([
      { url: 'http://insecure.example.com', events: ['order.created'] },
      { url: 'https://example.com/a', events: ['no.such.event'] },
      { url: 'https://example.com/a', events: [] },
      { url: 'https://example.com/a', kind: 'carrier-pigeon', events: ['order.created'] },
      { url: 'https://example.com/ok', events: ['order.created'] },
      { url: 'https://example.com/ok', events: ['order.created'] },
    ]),
    fetchImpl,
  });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['failed', 'failed', 'failed', 'failed', 'would_change', 'failed']);
  assert.match(io.rows[0].error, /https/);
  assert.match(io.rows[1].error, /No such webhook event: no.such.event/);
  assert.match(io.rows[3].error, /Unknown "kind"/);
  assert.match(io.rows[5].error, /listed twice/);
});

test('pages through a list the server pages', async () => {
  const all = Array.from({ length: 3 }, (_, i) => hook(i + 1));
  const fetchImpl = routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { scopes: ['*'] } };
    if (call.path === '/v1/webhooks/events') return { body: { data: EVENTS } };
    if (call.path === '/v1/webhooks') {
      const page = Number(call.query.page ?? 1);
      return page === 1 ? { body: { data: all.slice(0, 2), pagination: { page: 1, limit: 2, total: 3 } } } : { body: { data: all.slice(2), pagination: { page: 2, limit: 2, total: 3 } } };
    }
    return undefined;
  });
  const io = fakeIo({ input: input([{ url: 'https://example.com/hooks/h3', events: ['order.created'] }], { allowDelete: true }), fetchImpl });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.action), ['update_webhook', 'delete_webhook', 'delete_webhook']);
});

test('a rejected token stops the run with a clear message; helpers behave', async () => {
  const fetchImpl = routeFetch(() => ({ status: 401, body: { error: { code: 'unauthorized', message: 'no' } } }));
  await assert.rejects(run(fakeIo({ input: input([{ url: 'https://example.com/a', events: ['order.created'] }]), fetchImpl })), /rejected the token/);
  assert.match(urlLabel('https://hooks.example.com/services/T000/B000/XXXX'), /^hooks\.example\.com\/…[0-9a-f]{6}$/);
  assert.equal(urlLabel('nonsense'), 'invalid-url');
  assert.ok(normalizeRow({ url: 'https://a.example.com/x', events: ['order.created'], enabled: 'yes' }).error);
});

test('two new webhooks that differ only by url get different Idempotency-Keys', async () => {
  // Crossly answers 422 idempotency_key_reused when one key is sent with two bodies, so the second create would fail.
  const fetchImpl = api([]);
  const same = { kind: 'slack', events: ['order.created'] };
  const io = fakeIo({ input: input([{ url: 'https://hooks.example.com/a', ...same }, { url: 'https://hooks.example.com/b', ...same }], LIVE), fetchImpl });
  await run(io);
  const posts = fetchImpl.writes().filter((c) => c.method === 'POST');
  assert.deepEqual(posts.map((c) => c.body), [
    { kind: 'slack', url: 'https://hooks.example.com/a', events: ['order.created'], eventDelivery: true },
    { kind: 'slack', url: 'https://hooks.example.com/b', events: ['order.created'], eventDelivery: true },
  ]);
  assert.notEqual(posts[0].headers['Idempotency-Key'], posts[1].headers['Idempotency-Key']);
  assert.deepEqual(io.rows.map((r) => r.result), ['changed', 'changed']);
  assert.equal(io.everything().includes('hooks.example.com/a'), false);
});
