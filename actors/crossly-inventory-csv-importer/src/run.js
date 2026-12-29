// Crossly Inventory CSV Importer: a CSV (pasted, or at a URL) becomes Crossly inventory items.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET  /v1/me                      getMe                token and scope check
//   GET  /v1/inventory/sku-exists    getInventorySkuExist { exists } for one SKU (dedupe against your account)
//   POST /v1/inventory               createInventory      one item per row (body fields listed in csv.js)
// The one request that does not go to Crossly is the download of the CSV file from the https URL the user typed
// in, with no credentials, a size cap and a timeout; it uses the run's fetch (io.fetchImpl).
//
// Every write goes through applyChanges (src/shared/writes.js): dry run by default, confirmChanges to apply,
// an Idempotency-Key per write, one result row per change, a cap per run. Nothing is deleted or overwritten:
// a SKU that already exists is skipped.
import { buildItem, detectMapping, parseCsv, MAPPING_FIELDS } from './csv.js';
import { FatalRunError, checkToken, readBool, readEnum, readString, readToken } from './shared/input.js';
import { clientFor } from './shared/runtime.js';
import { applyChanges, readWriteOptions, summarizeChanges } from './shared/writes.js';

export const MAX_CSV_BYTES = 5 * 1024 * 1024;
export const MAX_ROWS = 5000;

export function readOptions(input) {
  const write = readWriteOptions(input, { defaultMaxChanges: 25 });
  const token = readToken(input, { required: write.live });
  const csvText = typeof input?.csvText === 'string' ? input.csvText : '';
  const csvUrl = readString(input, 'csvUrl', { maxLength: 2000 });
  if (!csvText.trim() && !csvUrl) throw new FatalRunError('Nothing to import: paste CSV text into "csvText" or give a "csvUrl".');
  if (csvText.trim() && csvUrl) throw new FatalRunError('Give either "csvText" or "csvUrl", not both.');
  if (csvUrl) assertPublicHttps(csvUrl);
  let columnMapping = input?.columnMapping ?? {};
  if (typeof columnMapping !== 'object' || Array.isArray(columnMapping) || columnMapping === null) {
    throw new FatalRunError('"columnMapping" must be a JSON object such as {"title": "Product name", "sku": "Code"}.');
  }
  for (const [k, v] of Object.entries(columnMapping)) {
    if (!MAPPING_FIELDS.includes(k)) throw new FatalRunError(`"columnMapping" has an unknown field "${k}". Use: ${MAPPING_FIELDS.join(', ')}.`);
    if (typeof v !== 'string' || !v.trim()) throw new FatalRunError(`"columnMapping.${k}" must be the name of a CSV column.`);
  }
  columnMapping = Object.fromEntries(Object.entries(columnMapping).map(([k, v]) => [k, v.trim()]));
  return {
    token,
    csvText,
    csvUrl,
    columnMapping,
    delimiter: readEnum(input, 'delimiter', ['auto', ',', ';', 'tab', '|'], 'auto'),
    skuPrefix: readString(input, 'skuPrefix', { maxLength: 40 }),
    defaultLabels: String(input?.defaultLabels ?? '').trim() ? readString(input, 'defaultLabels', { maxLength: 400 }).split(',').map((s) => s.trim()).filter(Boolean) : [],
    skipExistingSku: readBool(input, 'skipExistingSku', true),
    write,
  };
}

/** https only, no credentials in the URL, no localhost or private addresses. */
export function assertPublicHttps(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new FatalRunError('"csvUrl" is not a valid URL.');
  }
  const host = u.hostname.toLowerCase();
  const private4 = /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
  if (u.protocol !== 'https:') throw new FatalRunError('"csvUrl" must start with https://.');
  if (u.username || u.password) throw new FatalRunError('"csvUrl" must not contain a user name or password.');
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || private4.test(host) || host.startsWith('[')) {
    throw new FatalRunError('"csvUrl" must point to a public website, not a local or private address.');
  }
}

async function downloadCsv(io, url) {
  let response;
  try {
    response = await io.fetchImpl(url, { headers: { Accept: 'text/csv,text/plain,*/*', 'User-Agent': io.userAgent }, redirect: 'follow', signal: AbortSignal.timeout(30_000) });
  } catch (err) {
    throw new FatalRunError(`Could not download the CSV (${err?.name ?? 'network error'}). Check "csvUrl".`);
  }
  if (!response.ok) throw new FatalRunError(`The CSV URL answered HTTP ${response.status}.`);
  if (response.url) assertPublicHttps(response.url);
  const length = Number(response.headers.get('content-length'));
  if (Number.isFinite(length) && length > MAX_CSV_BYTES) throw new FatalRunError('The CSV is larger than 5 MB: split it into several files.');
  const text = await response.text();
  if (text.length > MAX_CSV_BYTES) throw new FatalRunError('The CSV is larger than 5 MB: split it into several files.');
  return text;
}

/** Plans one change per CSV row. `client` is null in an offline dry run (no SKU lookup). */
export async function* planChanges(table, mapping, options, client) {
  const seen = new Set();
  let candidates = 0;
  for (const [i, row] of table.rows.entries()) {
    const line = i + 2; // the header is line 1
    const base = { action: 'create_inventory_item', targetType: 'inventory_item', label: `line ${line}` };
    const built = buildItem(row, table.headers, mapping, options);
    if (built.error) {
      yield { ...base, error: `Line ${line}: ${built.error}` };
      continue;
    }
    const { body } = built;
    const label = body.sku ?? body.defaultTitle;
    const after = body;
    if (body.sku) {
      if (seen.has(body.sku)) {
        yield { ...base, label, after, noop: true, note: `Line ${line}: SKU repeats an earlier line of this file, skipped` };
        continue;
      }
      seen.add(body.sku);
      // Past the cap nothing more is applied, so there is no point in asking Crossly about the SKU.
      if (client && options.skipExistingSku && candidates < options.write.maxChanges) {
        let exists;
        try {
          exists = (await client.get('/v1/inventory/sku-exists', { sku: body.sku }))?.exists === true;
        } catch (err) {
          yield { ...base, label, after, error: `Line ${line}: could not check the SKU: ${err.message}` };
          continue;
        }
        if (exists) {
          yield { ...base, label, after, noop: true, note: `Line ${line}: SKU already exists in your inventory, skipped` };
          continue;
        }
      }
    }
    candidates += 1;
    yield {
      ...base,
      label,
      after,
      note: client ? undefined : 'Offline dry run: the SKU was not checked against your inventory',
      keyBody: { action: 'create', body },
      apply: async (key) => {
        const res = await client.write('POST', '/v1/inventory', body, key);
        const id = res.data?.id ?? res.data?.data?.id;
        return { note: id ? `Created item ${id}` : 'Created' };
      },
    };
  }
}

export async function run(io) {
  const options = readOptions(io.input);
  const text = options.csvUrl ? await downloadCsv(io, options.csvUrl) : options.csvText;
  const table = parseCsv(text, { delimiter: options.delimiter });
  if (table.rows.length === 0) throw new FatalRunError('The CSV has a header but no data rows.');
  if (table.rows.length > MAX_ROWS) throw new FatalRunError(`The CSV has ${table.rows.length} rows: the most one run reads is ${MAX_ROWS}. Split the file.`);
  const mapping = detectMapping(table.headers, options.columnMapping);
  if (mapping.title === undefined) {
    throw new FatalRunError(`No title column found. Headers are: ${table.headers.join(', ')}. Name the column in "columnMapping", for example {"title": "${table.headers[0]}"}.`);
  }
  let client = null;
  if (options.token) {
    client = clientFor(io, options.token);
    // Crossly compares scopes exactly: inventory:write does not include inventory:read, which the SKU check needs.
    await checkToken(client, { allOf: options.write.live ? ['inventory:read', 'inventory:write'] : ['inventory:read'] });
  } else {
    io.log.warning('No Crossly token: an offline dry run. The rows are checked, existing SKUs are not looked up.');
  }
  const { counts, fatal } = await applyChanges({
    changes: planChanges(table, mapping, options, client),
    options: options.write,
    push: io.push,
    scope: io.runScope,
    onProgress: async (c) => io.status(`Read ${c.read} of ${table.rows.length} row(s)...`),
  });
  await io.setValue('SUMMARY', { dryRun: !options.write.live, rows: table.rows.length, mapping, ...counts, stoppedEarly: fatal ?? null });
  return { message: summarizeChanges(counts, { live: options.write.live, fatal }), failed: Boolean(fatal) };
}
