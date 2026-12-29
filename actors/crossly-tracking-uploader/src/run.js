// Crossly Tracking Uploader: marks orders shipped with a tracking number and carrier.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET  /v1/me                  getMe                token and scope check
//   GET  /v1/orders/{id}         getOrder             the tracking and status before the change
//   POST /v1/orders/{id}/tracking createOrderTracking  submit tracking + carrier; Crossly passes it on to the order's marketplace
//
// Every write goes through applyChanges (src/shared/writes.js): dry run by default, confirmChanges to apply,
// an Idempotency-Key per write, one result row per order, a cap per run. Nothing here deletes anything.
import { FatalRunError, checkToken, describeError, readObjectList, readString, readToken } from './shared/input.js';
import { clientFor } from './shared/runtime.js';
import { applyChanges, readWriteOptions, summarizeChanges } from './shared/writes.js';
import { csvToObjects, normalizeRow, rowProblem } from './rows.js';

export const MAX_ROWS = 1000;
const GONE = /cancel|refund/i;

export function readOptions(input) {
  const write = readWriteOptions(input, { defaultMaxChanges: 25, hardMaxChanges: 200 });
  const token = readToken(input, { required: write.live });
  return {
    token,
    write,
    rows: readObjectList(input, 'rows'),
    csv: readString(input, 'csv', { maxLength: 500_000 }),
    datasetId: readString(input, 'datasetId', { maxLength: 200 }),
  };
}

/** Collects the rows from every source the user filled in. */
export async function collectRows(io, options) {
  let raw = [...options.rows];
  if (options.csv) raw = raw.concat(csvToObjects(options.csv));
  if (options.datasetId) {
    for await (const item of io.readDataset(options.datasetId)) {
      raw.push(item);
      if (raw.length > MAX_ROWS) break;
    }
  }
  if (raw.length === 0) throw new FatalRunError('Nothing to do: give "rows", "csv" or "datasetId" with an order id, a tracking number and a carrier per row.');
  if (raw.length > MAX_ROWS) throw new FatalRunError(`Too many rows: a run takes at most ${MAX_ROWS}. Split the list over several runs.`);
  return raw.map((r, i) => normalizeRow(r, i + 1));
}

/** Turns the rows into planned changes. With no client (an offline dry run) the current tracking is unknown. */
export async function* planChanges(rows, client) {
  const seen = new Set();
  for (const row of rows) {
    const label = row.orderId ? `order ${row.orderId}` : `row ${row.index}`;
    const base = {
      action: 'upload_tracking',
      targetType: 'order',
      targetId: row.orderId || undefined,
      label,
      after: { trackingNumber: row.trackingNumber, carrier: row.carrier },
    };
    const problem = rowProblem(row) ?? (seen.has(row.orderId.toLowerCase()) ? 'The same order id appears twice in the input' : null);
    if (problem) {
      yield { ...base, error: problem };
      continue;
    }
    seen.add(row.orderId.toLowerCase());
    let before;
    if (client) {
      try {
        const body = await client.get(`/v1/orders/${encodeURIComponent(row.orderId)}`);
        const order = body?.data && typeof body.data === 'object' && !Array.isArray(body.data) ? body.data : body;
        if (order?.cancelledAt || GONE.test(String(order?.status ?? ''))) {
          yield { ...base, error: `The order is ${order.status ?? 'cancelled'}: tracking is not uploaded for it` };
          continue;
        }
        before = { trackingNumber: order?.trackingNumber ?? null, carrier: order?.carrier ?? null, status: order?.status ?? null };
      } catch (err) {
        yield { ...base, error: `Could not read the order: ${describeError(err)}` };
        continue;
      }
    }
    const same = before && before.trackingNumber === row.trackingNumber && String(before.carrier ?? '').toLowerCase() === row.carrier.toLowerCase();
    yield {
      ...base,
      before,
      noop: Boolean(same),
      note: same ? 'This tracking number and carrier are already on the order' : client ? undefined : 'Offline check: the current tracking was not read',
      apply: async (key) => {
        const { data } = await client.write(
          'POST',
          `/v1/orders/${encodeURIComponent(row.orderId)}/tracking`,
          { trackingNumber: row.trackingNumber, carrier: row.carrier },
          key,
        );
        return { note: data?.jobId ? `Tracking submitted (job ${data.jobId}) and passed on to the marketplace order` : 'Tracking submitted and passed on to the marketplace order' };
      },
    };
  }
}

export async function run(io) {
  const options = readOptions(io.input);
  const rows = await collectRows(io, options);
  let client = null;
  if (options.token) {
    client = clientFor(io, options.token);
    // Checked against Crossly's routes: reading an order is orders:read (exactly: a write scope does not include it),
    // and the tracking upload takes orders:write or the narrower fulfillment:write.
    await checkToken(client, { allOf: ['orders:read'], anyOf: options.write.live ? ['orders:write', 'fulfillment:write'] : [] });
  } else {
    io.log.warning('No Crossly token: an offline dry run. The rows are checked, the orders are not read.');
  }
  const { counts, fatal } = await applyChanges({
    changes: planChanges(rows, client),
    options: options.write,
    push: io.push,
    scope: io.runScope,
    onProgress: async (c) => io.status(`Checked ${c.read} of ${rows.length} rows...`),
  });
  await io.setValue('SUMMARY', { dryRun: !options.write.live, ...counts, stoppedEarly: fatal ?? null });
  return { message: summarizeChanges(counts, { live: options.write.live, fatal }), failed: Boolean(fatal) };
}
