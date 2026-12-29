// Source of truth: /shared/runtime.js. The copies in actors/*/src/shared are written by scripts/sync-shared.mjs:
// never edit a copy.
//
// The frame around every Actor: init, input, one `run(io)` function, a status message and an exit code.
// `run` receives all its I/O in `io`, so an Actor's logic is tested with a stand-in io and never needs Apify.
import { randomUUID } from 'node:crypto';
import { createCrosslyClient } from './client.js';
import { FatalRunError, asObject, describeError } from './input.js';

const PAGE_SIZE = 500;

/** A Crossly client wired to the run's fetch, clock, log and status line. */
export function clientFor(io, token) {
  return createCrosslyClient({
    token,
    fetchImpl: io.fetchImpl,
    sleep: io.sleep,
    userAgent: io.userAgent,
    onWait: (msg) => {
      io.log.info(msg);
      io.status(msg);
    },
  });
}

/**
 * The run when no token was given: writes sample rows so the first run on Apify (which has no token) succeeds
 * and shows what the output looks like. Nothing is read from or sent to Crossly.
 */
export async function runDemo(io, rows, what = 'rows') {
  io.log.warning('No Crossly token: this is a demo run with sample data. Nothing was read from Crossly.');
  for (const row of rows) await io.push(row);
  await io.setValue('SUMMARY', { demo: true, rows: rows.length });
  return { message: `Demo run without a token: wrote ${rows.length} sample ${what}. Add your Crossly token to read your own data.` };
}

/**
 * @param {object} deps
 * @param {object} deps.Actor the `Actor` export of the apify package
 * @param {object} deps.log the `log` export of the apify package
 * @param {string} deps.name Actor name, used in the User-Agent
 * @param {(io:object)=>Promise<{message?:string, failed?:boolean}|void>} deps.run
 */
export async function runActor({ Actor, log, name, run }) {
  await Actor.init();
  let message;
  let exitCode = 0;
  try {
    const dataset = await Actor.openDataset();
    const io = {
      input: asObject(await Actor.getInput()),
      log,
      fetchImpl: globalThis.fetch,
      sleep: undefined,
      now: () => Date.now(),
      userAgent: `crossly-apify/${name}`,
      // The run id scopes idempotency keys: a retry inside this run is replayed, the next run applies again.
      runScope: process.env.ACTOR_RUN_ID || process.env.APIFY_ACTOR_RUN_ID || randomUUID(),
      push: (row) => dataset.pushData(row),
      setValue: (key, value, options) => Actor.setValue(key, value, options),
      status: (msg) => {
        Actor.setStatusMessage(String(msg)).catch(() => {});
      },
      /** Pages through one of the user's datasets; stops reading as soon as the consumer stops iterating. */
      async *readDataset(datasetId) {
        let source;
        try {
          source = await Actor.openDataset(datasetId);
        } catch (err) {
          throw new FatalRunError(`Could not open dataset "${datasetId}": ${err?.message ?? err}`);
        }
        for (let offset = 0; ; ) {
          const { items, total } = await source.getData({ offset, limit: PAGE_SIZE });
          if (!items || items.length === 0) return;
          yield* items;
          offset += items.length;
          if (typeof total === 'number' && offset >= total) return;
        }
      },
    };
    const result = (await run(io)) ?? {};
    message = result.message ?? 'Done';
    if (result.failed) exitCode = 1;
  } catch (err) {
    exitCode = 1;
    message = err instanceof FatalRunError ? err.message : describeError(err);
    if (!(err instanceof FatalRunError)) log.exception(err instanceof Error ? err : new Error(String(err)), 'Run failed');
  }
  log[exitCode ? 'error' : 'info'](message);
  await Actor.exit(message, { exitCode });
}
