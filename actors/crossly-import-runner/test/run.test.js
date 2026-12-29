import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, routeFetch } from '../src/shared/testing.js';

const JOB = '11111111-1111-4111-8111-111111111111';
const job = (over) => ({ id: JOB, platform: 'ebay', status: 'running', totalCount: 10, importedCount: 3, skippedCount: 1, errorCount: 0, lastError: null, ...over });
function api({ recent = [], statuses = ['running', 'completed'], onPost } = {}) {
  const seq = [...statuses];
  return routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['inventory:read', 'inventory:write'] } };
    if (call.method === 'GET' && call.path === '/v1/imports') return { body: { data: recent } };
    if (call.method === 'POST' && call.path === '/v1/imports') return onPost ? onPost(call) : { status: 202, body: { jobId: JOB, platform: call.body.platform, status: 'queued' } };
    if (call.method === 'GET' && call.path === `/v1/imports/${JOB}`) {
      const status = seq.length > 1 ? seq.shift() : seq[0];
      return { body: job({ status, importedCount: status === 'completed' ? 9 : 3, skippedCount: status === 'completed' ? 1 : 0 }) };
    }
    return undefined;
  });
}
const LIVE = { dryRun: false, confirmChanges: true };

test('offline dry run (no token) reports would_change and calls nothing', async () => {
  const io = fakeIo({ input: { platforms: ['ebay'] } });
  const result = await run(io);
  assert.deepEqual(io.rows.map((r) => [r.action, r.label, r.result]), [['start_import', 'ebay', 'would_change']]);
  assert.match(result.message, /^Dry run/);
});

test('a dry run with a token shows the latest import and the running job, and sends no write', async () => {
  const fetchImpl = api({ recent: [job({ status: 'completed' }), job({ id: '22222222-2222-4222-8222-222222222222', platform: 'vinted', status: 'running' })] });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, platforms: ['ebay', 'vinted'], maxChanges: 5 }, fetchImpl });
  await run(io);
  assert.equal(fetchImpl.writes().length, 0);
  assert.equal(io.rows[0].before.status, 'completed');
  assert.match(io.rows[1].note, /already running/);
});

test('a live run needs confirmChanges, a token and a platform', async () => {
  await assert.rejects(run(fakeIo({ input: { crosslyToken: TEST_TOKEN, platforms: ['ebay'], dryRun: false } })), /"Confirm changes" is not ticked/);
  await assert.rejects(run(fakeIo({ input: { platforms: ['ebay'], ...LIVE } })), /Missing Crossly token/);
  await assert.rejects(run(fakeIo({ input: {} })), /Nothing to do/);
  await assert.rejects(run(fakeIo({ input: { platforms: ['Bad Name'] } })), /"platforms"/);
  await assert.rejects(run(fakeIo({ input: { platforms: ['ebay', 'etsy'], sites: ['EBAY_GB'] } })), /exactly one/);
  await assert.rejects(run(fakeIo({ input: { platforms: ['ebay'], sites: ['uk'] } })), /site ids look like/);
  await assert.rejects(run(fakeIo({ input: { jobId: 'nope' } })), /"jobId"/);
});

test('a confirmed run starts once with an Idempotency-Key, follows the job to the end and reports counts', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, platforms: ['ebay'], sites: ['EBAY_GB'], ...LIVE }, fetchImpl });
  const result = await run(io);
  const posts = fetchImpl.writes();
  assert.equal(posts.length, 1);
  assert.deepEqual(posts[0].body, { platform: 'ebay', marketplaces: ['EBAY_GB'] });
  assert.match(posts[0].headers['Idempotency-Key'], /^crossly-apify-[0-9a-f]{40}$/);
  assert.equal(io.rows[0].result, 'changed');
  assert.match(io.rows[0].note, /completed: 9 imported, 1 skipped/);
  assert.equal(io.rows[0].after.status, 'completed');
  assert.ok(io.sleeps.length >= 1);
  assert.match(result.message, /^Changed 1/);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('the cap holds: a second marketplace is skipped, not started', async () => {
  const fetchImpl = api({ statuses: ['completed'] });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, platforms: ['ebay', 'etsy'], ...LIVE }, fetchImpl });
  await run(io);
  assert.equal(fetchImpl.writes().length, 1);
  assert.deepEqual(io.rows.map((r) => r.result), ['changed', 'skipped']);
});

test('a job that is still running when the wait ends is reported with its id, a failed job is a failed row', async () => {
  const slow = fakeIo({ input: { crosslyToken: TEST_TOKEN, platforms: ['ebay'], waitMinutes: 1, ...LIVE }, fetchImpl: api({ statuses: ['running'] }) });
  await run(slow);
  assert.equal(slow.rows[0].result, 'changed');
  assert.match(slow.rows[0].note, new RegExp(`${JOB} is still running`));
  const nowait = fakeIo({ input: { crosslyToken: TEST_TOKEN, platforms: ['ebay'], waitMinutes: 0, ...LIVE }, fetchImpl: api() });
  await run(nowait);
  assert.match(nowait.rows[0].note, /Not waiting/);
  assert.equal(nowait.sleeps.length, 0);

  const bad = fakeIo({ input: { crosslyToken: TEST_TOKEN, platforms: ['ebay'], ...LIVE }, fetchImpl: api({ statuses: ['failed'] }) });
  const result = await run(bad);
  assert.equal(bad.rows[0].result, 'failed');
  assert.match(bad.rows[0].error, /failed/);
  assert.equal(result.failed, true);
});

test('Crossly refusing the start is reported on the row; a 403 stops the run', async () => {
  const refuse = api({ onPost: () => ({ status: 400, body: { error: { code: 'import_failed', message: 'Unknown platform: nope' } } }) });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, platforms: ['nope'], ...LIVE }, fetchImpl: refuse });
  await run(io);
  assert.equal(io.rows[0].result, 'failed');
  assert.match(io.rows[0].error, /Unknown platform/);
  const denied = api({ onPost: () => ({ status: 403, body: { error: { code: 'insufficient_scope', message: 'no' } } }) });
  const io2 = fakeIo({ input: { crosslyToken: TEST_TOKEN, platforms: ['ebay', 'etsy'], maxChanges: 2, ...LIVE }, fetchImpl: denied });
  const result = await run(io2);
  assert.equal(io2.rows.length, 1);
  assert.equal(result.failed, true);
});

test('following an existing job only reads', async () => {
  const fetchImpl = api({ statuses: ['running', 'completed'] });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, jobId: JOB }, fetchImpl });
  const result = await run(io);
  assert.equal(fetchImpl.writes().length, 0);
  assert.equal(io.rows[0].action, 'follow_import');
  assert.match(result.message, /completed/);
  await assert.rejects(run(fakeIo({ input: { jobId: JOB } })), /needs a Crossly token/);
});
