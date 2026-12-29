// Crossly Publish Retrier: finds failed publish tasks and retries or discards them by rule.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET  /v1/me                                   getMe                       token and scope check
//   GET  /v1/listings/publish-tasks               listListingPublishTasks     failed tasks (state=failed, order=failedAt), keyset paging
//   POST /v1/listings/publish-tasks/retry         createListingPublishTaskRetry  queue a new attempt: it can make a listing go live
//   POST /v1/listings/publish-tasks/{id}/discard  createListingPublishTaskDiscard  close a failed task; nothing is sent to a marketplace
//
// A retry is a real publish attempt. A discard changes only Crossly's queue, but it forgets the failure, so it
// is treated as destructive and needs "Allow deletions".
// Every write goes through applyChanges (src/shared/writes.js): dry run by default, confirmChanges to apply, an Idempotency-Key
// per write, one result row per change, a cap per run, deletions only behind allowDelete.
import { FatalRunError, checkToken, readBool, readInt, readSince, readStringList, readToken } from './shared/input.js';
import { clientFor } from './shared/runtime.js';
import { applyChanges, readWriteOptions, summarizeChanges } from './shared/writes.js';

const VERBS = ['crosspost', 'relist', 'delist', 'update'];
const UUIDISH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const lower = (input, key) => readStringList(input, key).map((s) => s.toLowerCase());

export function readOptions(input, now = Date.now()) {
  const write = readWriteOptions(input, { defaultMaxChanges: 10 });
  const token = readToken(input, { required: write.live });
  const hasRetry = Array.isArray(input?.retryReasons) || typeof input?.retryReasons === 'string';
  const retryReasons = hasRetry ? lower(input, 'retryReasons') : ['rate_limited', 'unreachable'];
  const discardReasons = lower(input, 'discardReasons');
  const both = retryReasons.find((r) => discardReasons.includes(r));
  if (both) throw new FatalRunError(`"${both}" is in both "retryReasons" and "discardReasons": pick one.`);
  if (retryReasons.length === 0 && discardReasons.length === 0) throw new FatalRunError('Both "retryReasons" and "discardReasons" are empty: nothing would match.');
  const verbs = lower(input, 'verbs');
  const badVerb = verbs.find((v) => !VERBS.includes(v));
  if (badVerb) throw new FatalRunError(`Unknown verb "${badVerb}" in "verbs". Use: ${VERBS.join(', ')}.`);
  const taskIds = readStringList(input, 'taskIds');
  const badId = taskIds.find((t) => !UUIDISH.test(t));
  if (badId) throw new FatalRunError(`"taskIds" must hold task ids (UUIDs); "${badId.slice(0, 40)}" is not one.`);
  return {
    token,
    write,
    retryReasons,
    discardReasons,
    verbs: verbs.length ? verbs : ['crosspost'],
    platform: lower(input, 'platform')[0] ?? '',
    taskIds,
    failedSince: readSince(input, { dateKey: 'failedSince', daysKey: 'failedWithinDays', now }),
    maxTasks: readInt(input, 'maxTasks', { fallback: 100, min: 1, max: 1000 }),
    acceptOverageFee: readBool(input, 'acceptOverageFee', false),
  };
}

const describe = (t) => [t.title, t.platform ? `on ${t.platform}` : ''].filter(Boolean).join(' ') || t.id;

function planFor(t, options, client) {
  const reason = String(t.failure?.reason ?? 'unknown').toLowerCase();
  const before = { verb: t.verb, result: t.result, reason, headline: t.failure?.headline ?? null };
  const base = { targetType: 'publish_task', targetId: t.id, label: describe(t), before };
  if (options.retryReasons.includes(reason)) {
    return {
      ...base,
      action: 'retry_publish',
      after: { result: 'retried' },
      apply: async (key) => {
        const body = { taskIds: [t.id] };
        if (options.acceptOverageFee) body.confirmOverFreeQuota = true;
        const { data } = await client.write('POST', '/v1/listings/publish-tasks/retry', body, key);
        const out = data?.data ?? data ?? {};
        const hit = (out.retried ?? []).find((r) => r.taskId === t.id);
        if (!hit) throw new Error(`Not retried: ${(out.skipped ?? [])[0]?.reason ?? 'Crossly skipped it'}`);
        return { note: 'A new attempt was queued', after: { result: 'retried', bulkJobId: hit.bulkJobId } };
      },
    };
  }
  if (options.discardReasons.includes(reason)) {
    return {
      ...base,
      action: 'discard_publish',
      destructive: options.write.live,
      after: { result: 'discarded' },
      apply: async (key) => {
        await client.write('POST', `/v1/listings/publish-tasks/${encodeURIComponent(t.id)}/discard`, undefined, key);
        return { note: 'Discarded: nothing was sent to a marketplace' };
      },
    };
  }
  return { ...base, action: 'none', noop: true, note: `No rule matches the failure reason "${reason}"` };
}

export async function* planChanges(options, client) {
  if (!client) {
    // Offline: only the task ids given in the input, planned with the first rule that exists.
    for (const id of options.taskIds) {
      const retry = options.retryReasons.length > 0;
      yield {
        action: retry ? 'retry_publish' : 'discard_publish',
        targetType: 'publish_task',
        targetId: id,
        destructive: false,
        after: { result: retry ? 'retried' : 'discarded' },
        note: 'Offline dry run: the failure was not read, so no rule was checked',
        apply: async () => {},
      };
    }
    return;
  }
  const query = { state: 'failed', order: 'failedAt', failedSince: options.failedSince, platform: options.platform };
  for await (const t of client.paginateCursor('/v1/listings/publish-tasks', { query, maxItems: options.maxTasks })) {
    if (options.taskIds.length && !options.taskIds.includes(t.id)) continue;
    if (!options.verbs.includes(t.verb)) continue;
    yield planFor(t, options, client);
  }
}

export async function run(io) {
  const options = readOptions(io.input, io.now());
  let client = null;
  if (options.token) {
    client = clientFor(io, options.token);
    // Crossly compares scopes exactly: listings:write does not include listings:read, and the run reads the queue.
    await checkToken(client, { allOf: options.write.live ? ['listings:read', 'listings:write'] : ['listings:read'] });
  } else {
    if (options.taskIds.length === 0) throw new FatalRunError('Without a Crossly token only an offline dry run of "taskIds" is possible. Add your token to find failed tasks.');
    io.log.warning('No Crossly token: an offline dry run. Nothing is read from Crossly.');
  }
  const { counts, fatal } = await applyChanges({
    changes: planChanges(options, client),
    options: options.write,
    push: io.push,
    scope: io.runScope,
    onProgress: async (c) => io.status(`Publish retrier: ${c.read} task(s) handled`),
  });
  await io.setValue('SUMMARY', { dryRun: !options.write.live, ...counts, stoppedEarly: fatal ?? null });
  return { message: summarizeChanges(counts, { live: options.write.live, fatal }), failed: Boolean(fatal) };
}
