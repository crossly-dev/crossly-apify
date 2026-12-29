// __TITLE__. SCAFFOLD-TODO say what it changes.
// Crossly operations used (each one must exist in https://crossly.net/openapi/seller.json):
//   GET   /v1/me               getMe            token and scope check
//   GET   /v1/inventory/{id}   getInventory     the value before the change
//   PATCH /v1/inventory/{id}   updateInventory  SCAFFOLD-TODO replace with the operations this Actor really uses
//
// Every write goes through applyChanges (src/shared/writes.js): dry run by default, confirmChanges to apply,
// an Idempotency-Key per write, one result row per change, a cap per run, deletions only behind allowDelete.
import { FatalRunError, checkToken, readObjectList, readToken } from './shared/input.js';
import { clientFor } from './shared/runtime.js';
import { applyChanges, readWriteOptions, summarizeChanges } from './shared/writes.js';

export function readOptions(input) {
  const write = readWriteOptions(input, { defaultMaxChanges: 25 });
  const token = readToken(input, { required: write.live });
  const rows = readObjectList(input, 'rows');
  if (rows.length === 0) throw new FatalRunError('Nothing to do: "rows" is empty.');
  return { token, rows, write };
}

/** Turns the input rows into planned changes. With no client (a dry run without a token) the before value is unknown. */
export async function* planChanges(rows, client) {
  for (const row of rows) {
    const id = typeof row?.id === 'string' ? row.id.trim() : '';
    const base = { action: 'set_notes', targetType: 'inventory_item', targetId: id || undefined, after: row?.notes };
    if (!id) yield { ...base, error: 'The row has no "id"' };
    else if (typeof row.notes !== 'string') yield { ...base, error: 'The row has no "notes" text' };
    else {
      let before;
      if (client) {
        try {
          const item = await client.get(`/v1/inventory/${encodeURIComponent(id)}`);
          before = (item?.data ?? item)?.notes ?? null;
        } catch (err) {
          yield { ...base, error: `Could not read the item: ${err.message}` };
          continue;
        }
      }
      yield {
        ...base,
        before,
        noop: client ? before === row.notes : false,
        apply: async (key) => void (await client.write('PATCH', `/v1/inventory/${encodeURIComponent(id)}`, { notes: row.notes }, key)),
      };
    }
  }
}

export async function run(io) {
  const options = readOptions(io.input);
  let client = null;
  if (options.token) {
    client = clientFor(io, options.token);
    await checkToken(client, { allOf: options.write.live ? ['inventory:write'] : ['inventory:read'] });
  } else {
    io.log.warning('No Crossly token: an offline dry run. The rows are checked, the current values are not read.');
  }
  const { counts, fatal } = await applyChanges({
    changes: planChanges(options.rows, client),
    options: options.write,
    push: io.push,
    scope: io.runScope,
  });
  await io.setValue('SUMMARY', { dryRun: !options.write.live, ...counts, stoppedEarly: fatal ?? null });
  return { message: summarizeChanges(counts, { live: options.write.live, fatal }), failed: Boolean(fatal) };
}
