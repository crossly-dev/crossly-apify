// Crossly Import Runner: starts an import of the seller's existing listings from a marketplace into Crossly and
// follows the job to its end.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET  /v1/me            getMe        token and scope check
//   GET  /v1/imports       listImports  the latest import jobs, shown before a start (scope inventory:read)
//   POST /v1/imports       createImport starts the import: { platform, marketplaces? } -> 202 { jobId } (inventory:write)
//   GET  /v1/imports/{id}  getImport    the job's status and counts, polled until it ends (inventory:read)
//
// What an import creates in Crossly: inventory items and listing records that mirror the listings already on that
// marketplace, merged with matching items and listings instead of duplicated. It publishes, edits and delists
// nothing on the marketplace. A second start while one is queued or running joins the running job.
//
// The start goes through applyChanges (src/shared/writes.js): dry run by default, confirmChanges to apply, an
// Idempotency-Key, one result row per import, a cap per run. Nothing here deletes anything.
import { FatalRunError, checkToken, readInt, readString, readStringList, readToken } from './shared/input.js';
import { clientFor } from './shared/runtime.js';
import { applyChanges, readWriteOptions, summarizeChanges } from './shared/writes.js';

export const TERMINAL = ['completed', 'failed', 'cancelled'];
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function readOptions(input) {
  const write = readWriteOptions(input, { defaultMaxChanges: 1, hardMaxChanges: 5 });
  const token = readToken(input, { required: write.live });
  const jobId = readString(input, 'jobId', { maxLength: 60 });
  if (jobId && !UUID.test(jobId)) throw new FatalRunError('"jobId" must be the id of an import job (a UUID).');
  const platforms = readStringList(input, 'platforms').map((p) => p.toLowerCase());
  for (const p of platforms) if (!/^[a-z0-9_]{2,40}$/.test(p)) throw new FatalRunError(`"platforms" has "${p}": use the marketplace id as Crossly shows it, lowercase.`);
  if (!jobId && platforms.length === 0) throw new FatalRunError('Nothing to do: list the marketplace in "platforms", or give the "jobId" of an import to follow.');
  if (platforms.length > 5) throw new FatalRunError('"platforms" lists more than 5 marketplaces: run them in separate runs.');
  const sites = readStringList(input, 'sites');
  for (const s of sites) if (!/^EBAY_[A-Z_]+$/.test(s)) throw new FatalRunError(`"sites" has "${s}": site ids look like EBAY_GB.`);
  if (sites.length > 0 && platforms.length !== 1) throw new FatalRunError('"sites" can be used only with exactly one entry in "platforms".');
  const waitMinutes = readInt(input, 'waitMinutes', { fallback: 30, min: 0, max: 360 });
  return { token, jobId, platforms, sites, waitMinutes, write };
}

const brief = (job) => (job ? { jobId: job.id, status: job.status, total: job.totalCount, imported: job.importedCount, skipped: job.skippedCount, errors: job.errorCount } : null);

/** Polls the job until it ends or the wait budget is spent. Returns the last job read. */
export async function follow(client, io, jobId, waitMinutes) {
  const sleep = io.sleep ?? defaultSleep;
  const budgetMs = waitMinutes * 60_000;
  let waited = 0;
  let polls = 0;
  for (;;) {
    const job = await client.get(`/v1/imports/${encodeURIComponent(jobId)}`);
    io.status(`Import ${job.status}: ${job.importedCount ?? 0} imported, ${job.skippedCount ?? 0} skipped, ${job.errorCount ?? 0} errors of ${job.totalCount ?? '?'}`);
    if (TERMINAL.includes(job.status) || waited >= budgetMs) return job;
    const step = Math.min(polls++ < 6 ? 10_000 : 30_000, budgetMs - waited);
    await sleep(step);
    waited += step;
  }
}

const outcome = (job) => `${job.importedCount ?? 0} imported, ${job.skippedCount ?? 0} skipped, ${job.errorCount ?? 0} with errors, of ${job.totalCount ?? 0} found`;

async function* planStarts({ platforms, sites, waitMinutes }, client, io) {
  let recent = [];
  if (client) recent = (await client.get('/v1/imports'))?.data ?? [];
  for (const platform of platforms) {
    const last = recent.find((j) => j.platform === platform);
    const running = recent.find((j) => j.platform === platform && ['queued', 'running'].includes(j.status));
    const body = { platform, ...(sites.length ? { marketplaces: sites } : {}) };
    yield {
      action: 'start_import',
      targetType: 'import_job',
      targetId: running?.id,
      label: platform,
      before: client ? brief(last) : undefined,
      after: { import: 'listings already on this marketplace become inventory items and listing records in Crossly', ...(sites.length ? { sites } : {}) },
      note: running ? `An import for this marketplace is already ${running.status}: starting joins it` : undefined,
      keyBody: { action: 'start_import', body },
      apply: async (key) => {
        const { data } = await client.write('POST', '/v1/imports', body, key);
        if (!data?.jobId) throw new Error('Crossly did not return a job id');
        if (waitMinutes === 0) return { note: `Started job ${data.jobId}. Not waiting: run again with this job id to follow it`, after: { jobId: data.jobId, status: data.status } };
        const job = await follow(client, io, data.jobId, waitMinutes);
        if (job.status === 'failed' || job.status === 'cancelled') {
          throw new Error(`Import job ${job.id} ${job.status}${job.lastError ? `: ${job.lastError}` : ''} (${outcome(job)})`);
        }
        if (job.status !== 'completed') return { note: `Job ${job.id} is still ${job.status} after ${waitMinutes} minute(s) (${outcome(job)}). It keeps running in Crossly: run again with this job id to follow it`, after: brief(job) };
        return { note: `Job ${job.id} completed: ${outcome(job)}${job.lastError ? `. Last note: ${job.lastError}` : ''}`, after: brief(job) };
      },
    };
  }
}

export async function run(io) {
  const options = readOptions(io.input);
  let client = null;
  if (options.token) {
    client = clientFor(io, options.token);
    await checkToken(client, { allOf: options.write.live ? ['inventory:read', 'inventory:write'] : ['inventory:read'] });
  } else {
    io.log.warning('No Crossly token: an offline dry run. Nothing is read from Crossly and no import is started.');
  }

  if (options.jobId) {
    if (!client) throw new FatalRunError('Following an import needs a Crossly token.');
    const job = await follow(client, io, options.jobId, options.waitMinutes);
    const failed = job.status === 'failed' || job.status === 'cancelled';
    await io.push({ action: 'follow_import', targetType: 'import_job', targetId: job.id, label: job.platform, after: brief(job), result: failed ? 'failed' : 'unchanged', error: failed ? `Import ${job.status}${job.lastError ? `: ${job.lastError}` : ''}` : undefined, note: failed ? undefined : `Job is ${job.status}: ${outcome(job)}` });
    await io.setValue('SUMMARY', { jobId: job.id, status: job.status, ...(brief(job) ?? {}) });
    return { message: `Import job ${job.id} is ${job.status}: ${outcome(job)}.`, failed };
  }

  const { counts, fatal } = await applyChanges({
    changes: planStarts(options, client, io),
    options: options.write,
    push: io.push,
    scope: io.runScope,
  });
  await io.setValue('SUMMARY', { dryRun: !options.write.live, ...counts, stoppedEarly: fatal ?? null });
  return { message: summarizeChanges(counts, { live: options.write.live, fatal }), failed: Boolean(fatal) || (options.write.live && counts.failed > 0) };
}
