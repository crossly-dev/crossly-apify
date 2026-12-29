// Crossly Listing Bulk Editor: applies field changes from rows (listing id or SKU, plus the fields) to listings.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET  /v1/me                         getMe                          token and scope check
//   GET  /v1/listings                   listListings                   look up a SKU (sku filter)
//   POST /v1/listings/bulk-update/preview createListingBulkUpdatePreview  before / after per listing, changes nothing
//   POST /v1/listings/bulk-update       createListingBulkUpdate        write the fields; Crossly pushes them to the live marketplace listings
//
// A confirmed run changes live listings. Every row is previewed first, and a row whose preview shows no change
// or a refusal is not sent.
// Every write goes through applyChanges (src/shared/writes.js): dry run by default, confirmChanges to apply, an Idempotency-Key
// per write, one result row per change, a cap per run, deletions only behind allowDelete.
import { FatalRunError, checkToken, readObjectList, readString, readToken } from './shared/input.js';
import { clientFor } from './shared/runtime.js';
import { applyChanges, readWriteOptions, summarizeChanges } from './shared/writes.js';
import { postPreview, refFromRow } from './listings.js';
import { fieldsFromRow } from './fields.js';

export function readOptions(input) {
  const write = readWriteOptions(input, { defaultMaxChanges: 25 });
  const token = readToken(input, { required: write.live });
  const rows = readObjectList(input, 'rows');
  const datasetId = readString(input, 'datasetId', { maxLength: 200 });
  if (rows.length === 0 && !datasetId) throw new FatalRunError('Nothing to do: give "rows" or a "datasetId" of rows (listing id or SKU, plus the fields to change).');
  return { token, write, rows, datasetId };
}

async function* readRows(options, io) {
  yield* options.rows;
  if (options.datasetId) yield* io.readDataset(options.datasetId);
}

// Crossly returns a price as text ("24.00") before and as a number or text after: compare numbers as numbers.
const norm = (v) => {
  if (Array.isArray(v)) return v.map(norm);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm(v[k])]));
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return v ?? null;
};
const same = (a, b) => JSON.stringify(norm(a)) === JSON.stringify(norm(b));
// The ops Crossly's preview shows as before / after columns (api-listings services/listings/bulk-edit/sql.ts
// columnExprs). Any other op (cogs, sku from a preset, policies, a marketplace's own category) has no column in
// the preview, so an unchanged preview says nothing about it and the row must still be sent.
const PREVIEWED = new Set(['title', 'description', 'descriptionFooter', 'price', 'condition', 'brand', 'size', 'colors', 'tags', 'quantity']);
const fullyPreviewed = (fields) => Object.keys(fields).every((k) => PREVIEWED.has(k));
const reasons = (list) => (list ?? []).map((r) => (r?.reason ? `${r.platform ? `${r.platform}: ` : ''}${r.reason}` : JSON.stringify(r))).join('; ');

export async function* planChanges(options, client, io) {
  for await (const row of readRows(options, io)) {
    const ref = refFromRow(row);
    const base = { action: 'update_fields', targetType: 'listing', targetId: ref.id, label: ref.sku };
    const { fields, error, ignored } = fieldsFromRow(row);
    if (ref.error || error) {
      yield { ...base, after: fields, error: ref.error ?? error };
      continue;
    }
    const ignoredNote = ignored?.length ? `Ignored columns: ${ignored.join(', ')}` : undefined;
    let id = ref.id;
    if (!id) {
      if (!client) {
        yield { ...base, after: fields, apply: async () => {}, note: 'Offline dry run: the SKU was not looked up' };
        continue;
      }
      try {
        const found = (await client.get('/v1/listings', { sku: ref.sku, limit: 2 }))?.data ?? [];
        if (found.length !== 1) {
          yield { ...base, after: fields, error: found.length ? `More than one listing has the SKU "${ref.sku}": use its listing id` : `No listing has the SKU "${ref.sku}"` };
          continue;
        }
        id = found[0].id;
      } catch (err) {
        yield { ...base, after: fields, error: `Could not look up the SKU: ${err.message}` };
        continue;
      }
    }
    const plan = { ...base, targetId: id, label: ref.sku ?? id, after: fields, keyBody: { id, fields } };
    let before;
    let after = fields;
    if (client) {
      try {
        const preview = await postPreview(client, io, '/v1/listings/bulk-update/preview', { listingIds: [id], updates: fields });
        const entry = (preview?.rows ?? []).find((r) => r.listingId === id);
        if (!entry) {
          yield { ...plan, error: `Crossly refused the change: ${reasons(preview?.rejects?.reasons) || 'the listing was not found'}` };
          continue;
        }
        if (entry.rejects?.length) {
          yield { ...plan, before: entry.before, error: `Crossly refused the change: ${reasons(entry.rejects)}` };
          continue;
        }
        const shown = Object.keys(entry.after ?? {}).length > 0;
        before = shown ? entry.before : undefined;
        after = shown ? entry.after : fields;
        if (shown && fullyPreviewed(fields) && same(before, after)) {
          yield { ...plan, before, after, noop: true, note: ignoredNote ?? 'The listing already has these values' };
          continue;
        }
      } catch (err) {
        yield { ...plan, error: `Could not preview the change: ${err.message}` };
        continue;
      }
    }
    yield {
      ...plan,
      before,
      after,
      note: ignoredNote,
      apply: async (key) => {
        const { data } = await client.write('POST', '/v1/listings/bulk-update', { rows: [{ id, fields }] }, key);
        const result = (data?.rows ?? []).find((r) => r.id === id) ?? (data?.rows ?? [])[0];
        if (result?.status !== 'updated') throw new Error(result?.error ?? `Crossly did not update the listing (${result?.status ?? 'no answer'})`);
        return { note: [ignoredNote, 'Saved; Crossly is pushing it to the live marketplace listings'].filter(Boolean).join('. ') };
      },
    };
  }
}

export async function run(io) {
  const options = readOptions(io.input);
  let client = null;
  if (options.token) {
    client = clientFor(io, options.token);
    // Crossly compares scopes exactly: listings:write does not include listings:read, and the preview and the SKU
    // lookup are listings:read.
    await checkToken(client, { allOf: options.write.live ? ['listings:read', 'listings:write'] : ['listings:read'] });
  } else {
    io.log.warning('No Crossly token: an offline dry run. The rows are checked, nothing is read from Crossly.');
  }
  const { counts, fatal } = await applyChanges({
    changes: planChanges(options, client, io),
    options: options.write,
    push: io.push,
    scope: io.runScope,
    onProgress: async (c) => io.status(`Bulk editor: ${c.read} row(s) handled`),
  });
  await io.setValue('SUMMARY', { dryRun: !options.write.live, ...counts, stoppedEarly: fatal ?? null });
  return { message: summarizeChanges(counts, { live: options.write.live, fatal }), failed: Boolean(fatal) };
}
