// Crossly Order Status Updater: sets the status and/or the private note of orders from a list of rows.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET   /v1/me           getMe        token and scope check
//   GET   /v1/orders/{id}  getOrder     the status and note before the change
//   PATCH /v1/orders/{id}  updateOrder  set status and/or notes
//
// Every write goes through applyChanges (src/shared/writes.js): dry run by default, confirmChanges to apply,
// an Idempotency-Key per write, one result row per order, a cap per run. Nothing here deletes anything.
import { FatalRunError, checkToken, describeError, readEnum, readObjectList, readString, readToken } from './shared/input.js';
import { clientFor } from './shared/runtime.js';
import { applyChanges, readWriteOptions, summarizeChanges } from './shared/writes.js';

export const MAX_ROWS = 1000;
// "refunded" is left out on purpose: money moves through a refund, not through a status field.
export const STATUSES = ['needs_fulfillment', 'label_purchased', 'shipped', 'in_transit', 'delivered', 'completed', 'disputed'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GONE = /cancel|refund/i;
const MAX_NOTE = 2000;

export function readOptions(input) {
  const write = readWriteOptions(input, { defaultMaxChanges: 25, hardMaxChanges: 200 });
  return {
    token: readToken(input, { required: write.live }),
    write,
    rows: readObjectList(input, 'rows'),
    datasetId: readString(input, 'datasetId', { maxLength: 200 }),
    noteMode: readEnum(input, 'noteMode', ['append', 'replace'], 'append'),
  };
}

const text = (v) => (v === undefined || v === null ? '' : String(v).trim());
const pick = (raw, ...names) => {
  const key = Object.keys(raw ?? {}).find((k) => names.includes(k.toLowerCase().replace(/[^a-z0-9]/g, '')));
  return key === undefined ? '' : text(raw[key]);
};

/** One input row (any column naming) -> { index, orderId, status, note }. */
export function normalizeRow(raw, index) {
  return {
    index,
    orderId: pick(raw, 'orderid', 'crosslyorderid', 'id', 'order'),
    status: pick(raw, 'status', 'newstatus').toLowerCase().replace(/[\s-]+/g, '_'),
    note: pick(raw, 'note', 'notes', 'comment'),
  };
}

export function rowProblem(row) {
  if (!row.orderId) return 'The row has no order id (column "orderId")';
  if (!UUID.test(row.orderId)) return 'The order id must be the Crossly order id (a UUID), not the marketplace order number';
  if (!row.status && !row.note) return 'The row has neither a "status" nor a "note": nothing to change';
  if (row.status && !STATUSES.includes(row.status)) return `Unknown status "${row.status}". Use one of: ${STATUSES.join(', ')}`;
  if (row.note.length > MAX_NOTE) return `The note is longer than ${MAX_NOTE} characters`;
  return null;
}

export async function collectRows(io, options) {
  const raw = [...options.rows];
  if (options.datasetId) {
    for await (const item of io.readDataset(options.datasetId)) {
      raw.push(item);
      if (raw.length > MAX_ROWS) break;
    }
  }
  if (raw.length === 0) throw new FatalRunError('Nothing to do: give "rows" or "datasetId" with an order id and a status or a note per row.');
  if (raw.length > MAX_ROWS) throw new FatalRunError(`Too many rows: a run takes at most ${MAX_ROWS}. Split the list over several runs.`);
  return raw.map((r, i) => normalizeRow(r, i + 1));
}

/** The note after the change: appended on a new line (unless already there) or replacing the old one. */
export function nextNote(before, note, mode) {
  if (!note) return before ?? null;
  if (mode === 'replace' || !before) return note;
  return before.split('\n').includes(note) ? before : `${before}\n${note}`;
}

export async function* planChanges(rows, client, { noteMode }) {
  const seen = new Set();
  for (const row of rows) {
    const base = {
      action: 'update_order',
      targetType: 'order',
      targetId: row.orderId || undefined,
      label: row.orderId ? `order ${row.orderId}` : `row ${row.index}`,
      after: { ...(row.status ? { status: row.status } : {}), ...(row.note ? { note: row.note } : {}) },
    };
    const problem = rowProblem(row) ?? (seen.has(row.orderId.toLowerCase()) ? 'The same order id appears twice in the input' : null);
    if (problem) {
      yield { ...base, error: problem };
      continue;
    }
    seen.add(row.orderId.toLowerCase());
    let before;
    let notes = null;
    if (client) {
      try {
        const body = await client.get(`/v1/orders/${encodeURIComponent(row.orderId)}`);
        const order = body?.data && typeof body.data === 'object' && !Array.isArray(body.data) ? body.data : body;
        if (order?.cancelledAt || GONE.test(String(order?.status ?? ''))) {
          yield { ...base, error: `The order is ${order.status ?? 'cancelled'}: it is not changed` };
          continue;
        }
        notes = order?.notes ?? null;
        before = { status: order?.status ?? null, note: notes };
      } catch (err) {
        yield { ...base, error: `Could not read the order: ${describeError(err)}` };
        continue;
      }
    }
    const body = {};
    if (row.status && (!before || before.status !== row.status)) body.status = row.status;
    const newNote = row.note ? nextNote(notes, row.note, noteMode) : null;
    if (row.note && (!before || newNote !== notes)) body.notes = newNote;
    const after = { ...(row.status ? { status: row.status } : {}), ...(row.note ? { note: newNote } : {}) };
    if (body.notes && body.notes.length > MAX_NOTE) {
      yield { ...base, before, after, error: `With the note appended the order's note would be ${body.notes.length} characters: Crossly takes ${MAX_NOTE}. Shorten it or use "replace"` };
      continue;
    }
    // Checked against Crossly's order update (api-shipping services/order-actions/update.ts): setting "shipped" on
    // an order that is not shipped yet also tells the order's marketplace that it shipped.
    const tellsMarketplace = body.status === 'shipped';
    yield {
      ...base,
      before,
      after,
      noop: Boolean(before) && Object.keys(body).length === 0,
      note: !client ? 'Offline check: the current status was not read' : tellsMarketplace ? 'Setting "shipped" also marks the order shipped on its marketplace' : undefined,
      apply: async (key) => {
        await client.write('PATCH', `/v1/orders/${encodeURIComponent(row.orderId)}`, body, key);
        return { note: `Updated: ${Object.keys(body).join(' and ')}${tellsMarketplace ? '. Crossly also marks the order shipped on its marketplace' : ''}` };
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
    // Crossly compares scopes exactly: orders:write does not include orders:read, and every order is read first.
    // (fulfillment:write is not enough here: it may not set a note or the non-shipping statuses.)
    await checkToken(client, { allOf: options.write.live ? ['orders:read', 'orders:write'] : ['orders:read'] });
  } else {
    io.log.warning('No Crossly token: an offline dry run. The rows are checked, the orders are not read.');
  }
  const { counts, fatal } = await applyChanges({
    changes: planChanges(rows, client, options),
    options: options.write,
    push: io.push,
    scope: io.runScope,
    onProgress: async (c) => io.status(`Checked ${c.read} of ${rows.length} rows...`),
  });
  await io.setValue('SUMMARY', { dryRun: !options.write.live, ...counts, stoppedEarly: fatal ?? null });
  return { message: summarizeChanges(counts, { live: options.write.live, fatal }), failed: Boolean(fatal) };
}
