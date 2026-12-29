import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run } from '../src/run.js';
import { TEST_TOKEN, fakeIo, routeFetch } from '../src/shared/testing.js';

const id = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const task = (n, reason, extra = {}) => ({ id: id(n), verb: 'crosspost', state: 'failed', result: 'failed', platform: 'ebay', title: `Item ${n}`, failure: { reason, headline: `Failed: ${reason}`, message: 'm' }, ...extra });
const TASKS = [task(1, 'rate_limited'), task(2, 'reconnect_required'), task(3, 'unreachable'), task(4, 'invalid_details'), task(5, 'rate_limited', { verb: 'delist' })];

const api = ({ tasks = TASKS, failFor, skipFor } = {}) =>
  routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['*'] } };
    if (call.method === 'GET' && call.path === '/v1/listings/publish-tasks') {
      const limit = Number(call.query.limit ?? 25);
      const start = call.query.cursor ? Number(call.query.cursor) : 0;
      const slice = tasks.slice(start, start + limit);
      const next = start + limit < tasks.length ? String(start + limit) : null;
      return { body: { data: slice, meta: { counts: { failed: tasks.length }, nextCursor: next } } };
    }
    if (call.path === '/v1/listings/publish-tasks/retry') {
      const tid = call.body.taskIds[0];
      if (tid === failFor) return { status: 422, body: { error: { code: 'validation_error', message: 'Retry refused' } } };
      if (tid === skipFor) return { body: { data: { retried: [], skipped: [{ taskId: tid, reason: 'already_live' }] } } };
      return { body: { data: { retried: [{ taskId: tid, bulkJobId: 'job-2' }], skipped: [] } } };
    }
    if (/\/discard$/.test(call.path)) return { body: { data: { id: call.path.split('/')[4], state: 'done', result: 'discarded' } } };
    return undefined;
  });
const retries = (f) => f.writes().filter((c) => c.path.endsWith('/retry'));
const discards = (f) => f.writes().filter((c) => c.path.endsWith('/discard'));
const input = (extra = {}) => ({ crosslyToken: TEST_TOKEN, ...extra });

test('the first run needs no token: an offline dry run that calls nothing', async () => {
  const io = fakeIo({ input: { taskIds: [id(1)] } });
  await run(io);
  assert.deepEqual(io.rows.map((r) => [r.action, r.result]), [['retry_publish', 'would_change']]);
});

test('a dry run applies the rules to the failed tasks and writes nothing', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: input({ discardReasons: ['invalid_details'] }), fetchImpl });
  await run(io);
  assert.equal(fetchImpl.writes().length, 0);
  const list = fetchImpl.calls.find((c) => c.path === '/v1/listings/publish-tasks');
  assert.equal(list.query.state, 'failed');
  assert.equal(list.query.order, 'failedAt');
  assert.deepEqual(io.rows.map((r) => [r.action, r.result]), [['retry_publish', 'would_change'], ['none', 'unchanged'], ['retry_publish', 'would_change'], ['discard_publish', 'would_change']]);
  assert.match(io.rows[1].note, /reconnect_required/);
  assert.equal(io.rows[0].before.reason, 'rate_limited');
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { retryReasons: ['x'], discardReasons: ['x'], taskIds: [id(1)] } })), /"x" is in both/);
  await assert.rejects(run(fakeIo({ input: { retryReasons: [], taskIds: [id(1)] } })), /Both "retryReasons" and "discardReasons" are empty/);
  await assert.rejects(run(fakeIo({ input: { verbs: ['publish'], taskIds: [id(1)] } })), /Unknown verb "publish" in "verbs"/);
  await assert.rejects(run(fakeIo({ input: { taskIds: ['nope'] } })), /"taskIds"/);
  await assert.rejects(run(fakeIo({ input: {} })), /offline dry run of "taskIds"/);
  await assert.rejects(run(fakeIo({ input: { taskIds: [id(1)], failedWithinDays: 0 } })), /"failedWithinDays"/);
  await assert.rejects(run(fakeIo({ input: input({ dryRun: false }) })), /"Confirm changes" is not ticked/);
});

test('a confirmed run retries each matching task once with an Idempotency-Key, within the cap, and hides the token', async () => {
  const fetchImpl = api();
  const io = fakeIo({ input: input({ dryRun: false, confirmChanges: true, maxChanges: 1 }), fetchImpl });
  await run(io);
  const sent = retries(fetchImpl);
  assert.equal(sent.length, 1);
  assert.match(sent[0].headers['Idempotency-Key'], /^crossly-apify-[0-9a-f]{40}$/);
  assert.deepEqual(sent[0].body, { taskIds: [id(1)] });
  assert.deepEqual(io.rows.map((r) => r.result), ['changed', 'unchanged', 'skipped', 'unchanged']);
  assert.equal(io.rows[0].after.bulkJobId, 'job-2');
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('a discard needs Allow deletions on a live run', async () => {
  const fetchImpl = api();
  const blocked = fakeIo({ input: input({ retryReasons: [], discardReasons: ['invalid_details'], dryRun: false, confirmChanges: true }), fetchImpl });
  await run(blocked);
  assert.equal(discards(fetchImpl).length, 0);
  assert.equal(blocked.rows.find((r) => r.action === 'discard_publish').result, 'skipped');
  const ok = fakeIo({ input: input({ retryReasons: [], discardReasons: ['invalid_details'], dryRun: false, confirmChanges: true, allowDelete: true }), fetchImpl: api() });
  await run(ok);
  assert.equal(ok.rows.find((r) => r.action === 'discard_publish').result, 'changed');
});

test('a refused or skipped retry is reported and the run goes on; other kinds of task are left out', async () => {
  const fetchImpl = api({ failFor: id(1), skipFor: id(3) });
  const io = fakeIo({ input: input({ dryRun: false, confirmChanges: true }), fetchImpl });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.result), ['failed', 'unchanged', 'failed', 'unchanged']);
  assert.match(io.rows[0].error, /Retry refused/);
  assert.match(io.rows[2].error, /already_live/);
  const delists = fakeIo({ input: input({ verbs: ['delist'] }), fetchImpl: api() });
  await run(delists);
  assert.deepEqual(delists.rows.map((r) => r.targetId), [id(5)]);
});

test('failed tasks are read across pages and maxTasks stops it', async () => {
  const tasks = Array.from({ length: 230 }, (_, i) => task(1, 'rate_limited', { id: `00000000-0000-4000-8000-${String(i + 100).padStart(12, '0')}` }));
  const fetchImpl = api({ tasks });
  const io = fakeIo({ input: input({ maxTasks: 1000, maxChanges: 500 }), fetchImpl });
  await run(io);
  assert.equal(fetchImpl.calls.filter((c) => c.path === '/v1/listings/publish-tasks').length, 3);
  assert.equal(io.rows.length, 230);
  const few = fakeIo({ input: input({ maxTasks: 7 }), fetchImpl: api({ tasks }) });
  await run(few);
  assert.equal(few.rows.length, 7);
});

test('failedWithinDays is sent as failedSince', async () => {
  const fetchImpl = api();
  await run(fakeIo({ input: input({ failedWithinDays: 2 }), fetchImpl }));
  assert.equal(fetchImpl.calls.find((c) => c.path === '/v1/listings/publish-tasks').query.failedSince, '2026-12-27T12:00:00.000Z');
});
