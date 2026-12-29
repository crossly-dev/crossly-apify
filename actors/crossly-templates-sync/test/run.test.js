import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeTemplate, run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, routeFetch } from '../src/shared/testing.js';

const tpl = (n, over = {}) => ({ id: `00000000-0000-4000-8000-00000000000${n}`, scope: 'listing', name: `T${n}`, title: 'Old', tags: ['a'], weightOz: 10, brand: null, isDefault: false, defaultForAll: false, sortOrder: 0, updatedAt: '2026-12-01T00:00:00Z', ...over });
const api = (existing, onWrite) =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['inventory:read', 'inventory:write'] } };
    if (call.method === 'GET' && call.path === '/v1/me/templates') {
      return { body: { data: call.query.scope ? existing.filter((t) => t.scope === call.query.scope) : existing } };
    }
    if (onWrite) return onWrite(call);
    if (call.method === 'POST') return { status: 201, body: { id: 'new-1' } };
    if (call.method === 'PATCH') return { body: { id: 'x' } };
    return undefined;
  });
const LIVE = { direction: 'import', dryRun: false, confirmChanges: true };

test('an export without a token writes demo rows and calls nothing', async () => {
  const io = fakeIo();
  const result = await run(io);
  assert.equal(io.rows.length, 2);
  assert.equal(io.values.SUMMARY.demo, true);
  assert.match(result.message, /Demo run/);
});

test('an export writes every template as an importable row, writes nothing to Crossly, hides the token', async () => {
  const fetchImpl = api([tpl(1), tpl(2, { scope: 'description', name: 'D', description: 'Hi' })]);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, dryRun: false, confirmChanges: true }, fetchImpl });
  await run(io);
  assert.equal(fetchImpl.writes().length, 0);
  assert.deepEqual(io.rows.map((r) => [r.action, r.label, r.result]), [['export', 'T1', 'exported'], ['export', 'D', 'exported']]);
  assert.equal(io.rows[0].template.scope, 'listing');
  assert.equal(io.rows[0].template.title, 'Old');
  assert.equal(io.rows[0].template.id, undefined);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
  const scoped = api([tpl(1), tpl(2, { scope: 'description', name: 'D' })]);
  const io2 = fakeIo({ input: { crosslyToken: TEST_TOKEN, scope: 'description' }, fetchImpl: scoped });
  await run(io2);
  assert.deepEqual(io2.rows.map((r) => r.label), ['D']);
});

test('export rows can be imported again: same name is matched, nothing changes', async () => {
  const existing = [tpl(1)];
  const exportIo = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl: api(existing) });
  await run(exportIo);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, direction: 'import', datasetId: 'ds1' }, fetchImpl: api(existing), datasets: { ds1: exportIo.rows } });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['unchanged']);
});

test('an import dry run reports create and update with before and after, and writes nothing', async () => {
  const fetchImpl = api([tpl(1)]);
  const io = fakeIo({
    input: { crosslyToken: TEST_TOKEN, direction: 'import', templates: [{ scope: 'listing', name: 'T1', title: 'New', tags: ['a'] }, { scope: 'description', name: 'Fresh', description: 'x' }] },
    fetchImpl,
  });
  const result = await run(io);
  assert.equal(fetchImpl.writes().length, 0);
  assert.deepEqual(io.rows.map((r) => [r.action, r.result]), [['update_template', 'would_change'], ['create_template', 'would_change']]);
  assert.deepEqual(io.rows[0].before, { title: 'Old' });
  assert.deepEqual(io.rows[0].after, { title: 'New' });
  assert.match(result.message, /^Dry run/);
});

test('an import needs confirmChanges, a token for a live run, and something to import', async () => {
  const t = [{ scope: 'listing', name: 'A' }];
  await assert.rejects(run(fakeIo({ input: { crosslyToken: TEST_TOKEN, direction: 'import', templates: t, dryRun: false } })), /"Confirm changes" is not ticked/);
  await assert.rejects(run(fakeIo({ input: { direction: 'import', templates: t, ...LIVE } })), /Missing Crossly token/);
  await assert.rejects(run(fakeIo({ input: { direction: 'import' } })), /Nothing to import/);
  const offline = fakeIo({ input: { direction: 'import', templates: t } });
  await run(offline);
  assert.equal(offline.rows[0].result, 'would_change');
});

test('a confirmed import writes once per change with an Idempotency-Key, sends only changed fields, within the cap', async () => {
  const fetchImpl = api([tpl(1)]);
  const io = fakeIo({
    input: {
      crosslyToken: TEST_TOKEN, ...LIVE, maxChanges: 2,
      templates: [
        { scope: 'listing', name: 'T1', title: 'New', tags: ['a'], weightOz: 10 },
        { scope: 'listing', name: 'Brand new', title: 'X', unknownField: 'dropped' },
        { scope: 'listing', name: 'Third', title: 'Y' },
      ],
    },
    fetchImpl,
  });
  await run(io);
  const w = fetchImpl.writes();
  assert.deepEqual(w.map((c) => [c.method, c.path]), [['PATCH', '/v1/me/templates/00000000-0000-4000-8000-000000000001'], ['POST', '/v1/me/templates']]);
  assert.deepEqual(w[0].body, { title: 'New' });
  assert.deepEqual(w[1].body, { scope: 'listing', name: 'Brand new', title: 'X' });
  for (const c of w) assert.match(c.headers['Idempotency-Key'], /^crossly-apify-[0-9a-f]{40}$/);
  assert.deepEqual(io.rows.map((r) => r.result), ['changed', 'changed', 'skipped']);
});

test('updateExisting off skips matches; a failed write is reported and the run goes on', async () => {
  const io = fakeIo({
    input: { crosslyToken: TEST_TOKEN, ...LIVE, updateExisting: false, templates: [{ scope: 'listing', name: 'T1', title: 'New' }, { scope: 'listing', name: 'N1' }, { scope: 'listing', name: 'N2' }] },
    fetchImpl: api([tpl(1)], (call) => (call.body.name === 'N1' ? { status: 422, body: { error: { code: 'validation_error', message: 'bad body' } } } : { status: 201, body: { id: 'n' } })),
  });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['unchanged', 'failed', 'changed']);
  assert.match(io.rows[1].error, /bad body/);
});

test('bad rows fail on their own, duplicates are caught, the 200 template limit is respected', async () => {
  const full = Array.from({ length: 200 }, (_, i) => ({ id: `id-${i}`, scope: 'listing', name: `E${i}` }));
  const io = fakeIo({
    input: { crosslyToken: TEST_TOKEN, direction: 'import', templates: [{ scope: 'x', name: 'a' }, { scope: 'listing', name: '' }, { scope: 'listing', name: 'C', condition: 'mint' }, { scope: 'listing', name: 'D' }, { scope: 'listing', name: 'D' }] },
    fetchImpl: api(full),
  });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['failed', 'failed', 'failed', 'failed', 'failed']);
  assert.match(io.rows[0].error, /"scope"/);
  assert.match(io.rows[2].error, /"condition"/);
  assert.match(io.rows[3].error, /200 templates/);
  assert.match(io.rows[4].error, /same scope and name/);
  assert.equal(normalizeTemplate({ scope: 'listing', name: 'ok', tags: [1] }).error.includes('"tags"'), true);
  await assert.rejects(run(fakeIo({ input: { direction: 'sideways' } })), /Unknown direction "sideways"/);
});
