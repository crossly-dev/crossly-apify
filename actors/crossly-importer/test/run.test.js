import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CrosslyError } from '../src/crossly.js';
import { FatalRunError, normalizeInput, preflight, runImport, summarize } from '../src/run.js';

function fakeClient({ existing = {}, createImpl } = {}) {
  const created = [];
  return {
    created,
    lookups: [],
    async findBySku(sku) {
      this.lookups.push(sku);
      return existing[sku] ?? null;
    },
    async createInventory(body, key) {
      if (createImpl) return createImpl(body, key, created);
      created.push({ body, key });
      return { id: `id-${created.length}`, replayed: false };
    },
  };
}

async function run(rawInput, client, items = rawInput.items) {
  const rows = [];
  const options = normalizeInput({ crosslyToken: 'crossly_pat_x', mode: 'inventory', confirmChanges: true, ...rawInput });
  const result = await runImport({ client, options, source: items, pushResult: async (r) => void rows.push(r) });
  return { rows, ...result };
}

test('normalizeInput applies defaults and validates', () => {
  const o = normalizeInput({ crosslyToken: ' crossly_pat_x ', items: [{ title: 'a' }] });
  assert.equal(o.token, 'crossly_pat_x');
  assert.equal(o.mode, 'dryRun'); // dry run is the default
  const live = { crosslyToken: 't', mode: 'inventory', items: [{ title: 'a' }] };
  assert.throws(() => normalizeInput(live), /"Confirm changes" is not ticked/);
  assert.throws(() => normalizeInput({ ...live, confirmChanges: 'true' }), /true or false/);
  assert.equal(normalizeInput({ ...live, confirmChanges: true }).mode, 'inventory');
  assert.equal(o.maxItems, 100);
  assert.equal(o.skipExistingBySku, true);
  assert.equal(o.mapping.priceTarget, 'originalPrice');
  assert.equal(o.mapping.defaultQuantity, 1);

  assert.throws(() => normalizeInput({ mode: 'inventory', confirmChanges: true, items: [{ title: 'a' }] }), /Missing Crossly token/);
  assert.doesNotThrow(() => normalizeInput({ mode: 'dryRun', items: [{ title: 'a' }] })); // offline dry run
  assert.throws(() => normalizeInput({ crosslyToken: 't' }), /Nothing to import/);
  assert.throws(() => normalizeInput({ crosslyToken: 't', items: 'x' }), /JSON array/);
  assert.throws(() => normalizeInput({ crosslyToken: 't', items: [{}], mode: 'live' }), /Unknown mode/);
  assert.throws(() => normalizeInput({ crosslyToken: 't', items: [{}], maxItems: -1 }), /maxItems/);
  assert.throws(() => normalizeInput({ crosslyToken: 't', items: [{}], priceTarget: 'x' }), /priceTarget/);
  assert.equal(normalizeInput({ crosslyToken: 't', datasetId: 'abc' }).datasetId, 'abc');
});

test('creates, skips existing SKUs and reports invalid items', async () => {
  const client = fakeClient({ existing: { OLD: { id: 'existing-1' } } });
  const { rows, counts, fatal } = await run({
    items: [
      { title: 'New thing', sku: 'NEW', price: 10 },
      { title: 'Known thing', sku: 'OLD' },
      { price: 3 },
    ],
  }, client);
  assert.equal(fatal, undefined);
  assert.deepEqual(counts, { read: 3, created: 1, skipped: 1, failed: 1 });
  assert.deepEqual(rows.map((r) => r.status), ['created', 'skipped', 'failed']);
  assert.equal(rows[0].crosslyItemId, 'id-1');
  assert.equal(rows[0].sku, 'NEW');
  assert.equal(rows[1].crosslyItemId, 'existing-1');
  assert.match(rows[1].note, /SKU already in Crossly/);
  assert.match(rows[2].error, /No title/);
  assert.equal(client.created.length, 1);
  assert.equal(client.created[0].body.originalPrice, 10);
  assert.match(client.created[0].key, /^crossly-apify-/);
});

test('without skipExistingBySku no lookup happens', async () => {
  const client = fakeClient({ existing: { OLD: { id: 'e' } } });
  const { counts } = await run({ skipExistingBySku: false, items: [{ title: 't', sku: 'OLD' }] }, client);
  assert.equal(client.lookups.length, 0);
  assert.equal(counts.created, 1);
});

test('dry run creates nothing, still checks SKUs and reports validity', async () => {
  const client = fakeClient({ existing: { OLD: { id: 'e' } } });
  const { rows, counts } = await run({ mode: 'dryRun', items: [{ title: 'a', sku: 'A' }, { title: 'b', sku: 'OLD' }, {}] }, client);
  assert.equal(client.created.length, 0);
  assert.deepEqual(counts, { read: 3, created: 0, skipped: 2, failed: 1 });
  assert.match(rows[0].note, /would be created/);
});

test('offline dry run (no client) validates the mapping only', async () => {
  const { rows, counts } = await run({ mode: 'dryRun', crosslyToken: '', items: [{ title: 'a', sku: 'A' }] }, null);
  assert.equal(counts.skipped, 1);
  assert.match(rows[0].note, /offline/);
});

test('identical rows in one run are created once', async () => {
  const client = fakeClient();
  const { counts, rows } = await run({ items: [{ title: 'same', sku: 'X' }, { title: 'same', sku: 'X' }] }, client);
  assert.deepEqual(counts, { read: 2, created: 1, skipped: 1, failed: 0 });
  assert.match(rows[1].note, /Identical row/);
});

test('maxItems stops reading the source', async () => {
  const client = fakeClient();
  let pulled = 0;
  async function* source() {
    for (let i = 0; i < 10; i += 1) {
      pulled += 1;
      yield { title: `t${i}`, sku: `S${i}` };
    }
  }
  const { counts } = await run({ maxItems: 3, items: undefined, datasetId: 'x' }, client, source());
  assert.equal(counts.created, 3);
  assert.ok(pulled <= 4);
  const all = await run({ maxItems: 0, items: [{ title: 'a' }, { title: 'b' }] }, fakeClient());
  assert.equal(all.counts.created, 2);
});

test('a replayed idempotent response is reported as skipped', async () => {
  const client = fakeClient({ createImpl: async () => ({ id: 'old-id', replayed: true }) });
  const { rows, counts } = await run({ items: [{ title: 'a' }] }, client);
  assert.equal(counts.skipped, 1);
  assert.equal(rows[0].crosslyItemId, 'old-id');
  assert.match(rows[0].note, /earlier run/);
});

test('an ordinary API error fails that item and the run goes on', async () => {
  const client = fakeClient({
    createImpl: async (body, key, created) => {
      if (body.defaultTitle === 'bad') throw new CrosslyError('Validation failed', { status: 400, code: 'validation_error', correlationId: 'c1' });
      created.push(body);
      return { id: 'ok', replayed: false };
    },
  });
  const { rows, counts, fatal } = await run({ items: [{ title: 'bad' }, { title: 'good' }] }, client);
  assert.equal(fatal, undefined);
  assert.deepEqual(counts, { read: 2, created: 1, skipped: 0, failed: 1 });
  assert.match(rows[0].error, /validation_error/);
  assert.match(rows[0].error, /c1/);
});

test('a plan limit stops the run after reporting the item that hit it', async () => {
  const client = fakeClient({
    createImpl: async (body, key, created) => {
      if (created.length === 1) {
        throw new CrosslyError('Monthly limit', { status: 402, code: 'plan_limit_reached', details: { resetsAt: '2027-01-01T00:00:00Z' } });
      }
      created.push(body);
      return { id: `id-${created.length}`, replayed: false };
    },
  });
  const { rows, counts, fatal } = await run({ items: [{ title: 'a' }, { title: 'b' }, { title: 'c' }] }, client);
  assert.deepEqual(counts, { read: 2, created: 1, skipped: 0, failed: 1 });
  assert.equal(rows.length, 2);
  assert.match(fatal, /plan_limit_reached/);
  assert.match(fatal, /resets at 2027-01-01/);
});

test('preflight rejects a bad token and a token without the inventory scope', async () => {
  const bad = { getMe: async () => { throw new CrosslyError('nope', { status: 401, code: 'invalid_token' }); } };
  await assert.rejects(preflight(bad, { dryRun: false }), /rejected the token/);
  const noScope = { getMe: async () => ({ userId: 'u', scopes: ['orders:read'] }) };
  await assert.rejects(preflight(noScope, { dryRun: false }), /inventory:write/);
  const ok = { getMe: async () => ({ userId: 'u', scopes: ['inventory:write'] }) };
  assert.equal((await preflight(ok, { dryRun: false })).userId, 'u');
  const star = { getMe: async () => ({ userId: 'u', scopes: ['*'] }) };
  assert.equal((await preflight(star, { dryRun: false })).userId, 'u');
  const readOnly = { getMe: async () => ({ userId: 'u', scopes: ['inventory:read'] }) };
  assert.equal((await preflight(readOnly, { dryRun: true })).userId, 'u');
  await assert.rejects(preflight(readOnly, { dryRun: false }), FatalRunError);
});

test('summarize writes a one-line status', () => {
  assert.equal(summarize({ read: 3, created: 2, skipped: 1, failed: 0 }), 'Created 2, skipped 1, failed 0 of 3 item(s)');
  assert.match(summarize({ read: 2, created: 0, skipped: 1, failed: 1 }, { dryRun: true }), /^Dry run: 2 item/);
  assert.match(summarize({ read: 1, created: 0, skipped: 0, failed: 1 }, { fatal: 'boom' }), /Stopped early: boom/);
});
