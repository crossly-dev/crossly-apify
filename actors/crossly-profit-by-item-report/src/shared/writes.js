// Source of truth: /shared/writes.js. The copies in actors/*/src/shared are written by scripts/sync-shared.mjs:
// never edit a copy.
//
// The safety rails every Actor that changes something in Crossly goes through. They are not optional:
//   1. Dry run is the default. Nothing is written unless `dryRun` is false AND `confirmChanges` is true.
//   2. Every write carries an Idempotency-Key (the client refuses a write without one).
//   3. One result row per attempted change: what, before, after, result.
//   4. A hard cap on changes per run (`maxChanges`, low by default). Rows over the cap are reported, not applied.
//   5. Nothing is deleted, archived, ended or cancelled without its own flag (`allowDelete`).
import { idempotencyKeyFor } from './client.js';
import { FatalRunError, compact, describeError, isFatalApiError, readBool, readInt } from './input.js';

export const RESULTS = ['changed', 'would_change', 'unchanged', 'skipped', 'failed'];

/** Reads dryRun / confirmChanges / maxChanges / allowDelete. Throws when a live run was not confirmed. */
export function readWriteOptions(input, { defaultMaxChanges = 25, hardMaxChanges = 1000 } = {}) {
  const dryRun = readBool(input, 'dryRun', true);
  const confirmChanges = readBool(input, 'confirmChanges', false);
  const maxChanges = readInt(input, 'maxChanges', { fallback: defaultMaxChanges, min: 1, max: hardMaxChanges });
  const allowDelete = readBool(input, 'allowDelete', false);
  if (!dryRun && !confirmChanges) {
    throw new FatalRunError(
      'Dry run is off but "Confirm changes" is not ticked, so nothing was changed. Tick "Confirm changes" to apply, or leave "Dry run" on to preview.',
    );
  }
  return { dryRun, live: !dryRun && confirmChanges, maxChanges, allowDelete };
}

/**
 * Applies (or, in a dry run, only reports) a stream of planned changes.
 *
 * A change is:
 *   { action, targetType, targetId, label?, before?, after?,   what the row shows
 *     error?        a reason this row cannot be applied (bad input, target not found): reported as failed
 *     noop?         true when before already equals after: reported as unchanged, costs nothing
 *     destructive?  true for delete / archive / end / cancel: needs options.allowDelete
 *     keyBody?      what the Idempotency-Key is derived from (default: action + targetId + after)
 *     apply(key)    performs the write with that Idempotency-Key; may return { note, after } }
 *
 * @param {object} deps
 * @param {AsyncIterable<object>|Iterable<object>} deps.changes
 * @param {{live:boolean, maxChanges:number, allowDelete:boolean}} deps.options from readWriteOptions
 * @param {(row:object)=>Promise<void>} deps.push
 * @param {string} deps.scope run id: a retry inside the run reuses the key, a later run applies again
 * @param {(counts:object)=>Promise<void>} [deps.onProgress]
 * @returns {Promise<{counts:object, fatal?:string}>}
 */
export async function applyChanges({ changes, options, push, scope, onProgress = async () => {} }) {
  const counts = { read: 0, changed: 0, would_change: 0, unchanged: 0, skipped: 0, failed: 0 };
  let planned = 0; // changes applied or that a live run would apply: this is what maxChanges caps
  let fatal;

  const emit = async (change, result, extra = {}) => {
    counts[result] += 1;
    await push(
      compact({
        action: change.action,
        targetType: change.targetType,
        targetId: change.targetId,
        label: change.label,
        before: change.before,
        after: extra.after ?? change.after,
        result,
        error: extra.error,
        note: extra.note,
      }),
    );
  };

  for await (const change of changes) {
    counts.read += 1;
    if (change.error) {
      await emit(change, 'failed', { error: change.error });
    } else if (change.noop) {
      await emit(change, 'unchanged', { note: change.note ?? 'Already at this value' });
    } else if (change.destructive && !options.allowDelete) {
      await emit(change, 'skipped', { note: 'This removes something: tick "Allow deletions" to permit it' });
    } else if (planned >= options.maxChanges) {
      await emit(change, 'skipped', { note: `Over the limit of ${options.maxChanges} changes per run (raise "Maximum changes")` });
    } else if (!options.live) {
      planned += 1;
      await emit(change, 'would_change', { note: change.note ?? 'Dry run: nothing was changed' });
    } else {
      planned += 1;
      const key = idempotencyKeyFor(change.keyBody ?? { action: change.action, targetId: change.targetId, after: change.after }, scope);
      try {
        const done = (await change.apply(key)) ?? {};
        await emit(change, 'changed', { note: done.note, after: done.after });
      } catch (err) {
        await emit(change, 'failed', { error: describeError(err) });
        if (isFatalApiError(err)) {
          fatal = describeError(err);
          break;
        }
      }
    }
    if (counts.read % 10 === 0) await onProgress({ ...counts });
  }
  return { counts, fatal };
}

/** One line for the run's status message. */
export function summarizeChanges(counts, { live, fatal } = {}) {
  const parts = [
    live
      ? `Changed ${counts.changed}, unchanged ${counts.unchanged}, skipped ${counts.skipped}, failed ${counts.failed} of ${counts.read} row(s)`
      : `Dry run: ${counts.would_change} would change, ${counts.unchanged} unchanged, ${counts.skipped} skipped, ${counts.failed} invalid of ${counts.read} row(s). Nothing was changed`,
  ];
  if (fatal) parts.push(`Stopped early: ${fatal}`);
  return parts.join('. ');
}
