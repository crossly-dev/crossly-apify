// Crossly Templates Sync: export listing templates to a dataset, or create and update templates from dataset rows.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET   /v1/me                  getMe              token and scope check
//   GET   /v1/me/templates        listMeTemplates    every template of the account (scope inventory:read)
//   POST  /v1/me/templates        createMeTemplate   a row with no template of that scope and name (scope inventory:write)
//   PATCH /v1/me/templates/{id}   updateMeTemplate   a row whose fields differ from the template (inventory:write)
// Templates are matched by scope + name. Nothing is ever deleted. An export only writes to the Apify dataset.
//
// Every write goes through applyChanges (src/shared/writes.js): dry run by default, confirmChanges to apply,
// an Idempotency-Key per write, one result row per change, and a cap per run.
import { FatalRunError, checkToken, readBool, readEnum, readObjectList, readString, readToken } from './shared/input.js';
import { clientFor } from './shared/runtime.js';
import { applyChanges, readWriteOptions, summarizeChanges } from './shared/writes.js';

export const MAX_TEMPLATES = 200; // the account limit
const MAX_ROWS = 500;
const CONDITIONS = ['new', 'like_new', 'good', 'fair', 'poor'];
const TEXT_FIELDS = ['notes', 'description', 'title', 'brand', 'condition', 'color', 'material', 'size', 'sizeSystem', 'department', 'gender', 'style', 'pattern', 'itemType', 'defaultForCategory'];
const LIST_FIELDS = ['descriptionVariants', 'titleVariants', 'tags'];
const OBJECT_FIELDS = ['dimensions', 'categoryPath', 'platformOverrides', 'extras'];
const FLAG_FIELDS = ['isDefault', 'defaultForAll'];
/** The fields of a template that an export writes and an import reads (besides scope and name). */
export const FIELDS = [...TEXT_FIELDS, ...LIST_FIELDS, ...OBJECT_FIELDS, ...FLAG_FIELDS, 'weightOz', 'sortOrder'];

export const DEMO_ROWS = [
  { action: 'export', targetType: 'template', targetId: '3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d', label: 'Denim jackets', result: 'exported', template: { scope: 'listing', name: 'Denim jackets', title: '{brand} Denim Jacket {size}', brand: null, condition: 'good', tags: ['denim', 'jacket'], weightOz: 28, isDefault: false, defaultForAll: false } },
  { action: 'export', targetType: 'template', targetId: '8a1d2e3f-4a5b-6c7d-8e9f-0a1b2c3d4e5f', label: 'Smoke-free home', result: 'exported', template: { scope: 'description', name: 'Smoke-free home', description: 'Comes from a smoke-free, pet-free home. Ships within 2 business days.', sortOrder: 1 } },
];

export function readOptions(input) {
  const direction = readEnum(input, 'direction', ['export', 'import'], 'export');
  const scope = readEnum(input, 'scope', ['all', 'listing', 'description'], 'all');
  const write = readWriteOptions(direction === 'import' ? input : { ...input, dryRun: true }, { defaultMaxChanges: 25, hardMaxChanges: 200 });
  const token = readToken(input, { required: direction === 'export' ? false : write.live });
  const datasetId = readString(input, 'datasetId', { maxLength: 100 });
  const templates = readObjectList(input, 'templates');
  if (direction === 'import' && !datasetId && templates.length === 0) {
    throw new FatalRunError('Nothing to import: pick a "Source dataset" or paste "Templates".');
  }
  return { direction, scope, token, datasetId, templates, updateExisting: readBool(input, 'updateExisting', true), write };
}

/** A dataset row from an earlier export ({ template: {...} }) or a flat template object. */
const bodyOf = (row) => (row && typeof row === 'object' && row.template && typeof row.template === 'object' ? row.template : row);

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Checks one row and returns { scope, name, fields } or { error }. Only the listed fields are ever sent. */
export function normalizeTemplate(row) {
  const t = bodyOf(row);
  if (!t || typeof t !== 'object' || Array.isArray(t)) return { error: 'The row is not an object' };
  if (!['listing', 'description'].includes(t.scope)) return { error: 'The row needs "scope": "listing" or "description"' };
  const name = typeof t.name === 'string' ? t.name.trim() : '';
  if (!name || name.length > 120) return { error: 'The row needs a "name" of 1 to 120 characters' };
  const fields = {};
  for (const key of FIELDS) {
    const v = t[key];
    if (v === undefined) continue;
    if (TEXT_FIELDS.includes(key) && v !== null && typeof v !== 'string') return { error: `"${key}" must be text or null` };
    if (key === 'notes' && typeof v === 'string' && v.length > 1000) return { error: '"notes" is longer than 1000 characters' };
    if (key === 'title' && typeof v === 'string' && v.length > 200) return { error: '"title" is longer than 200 characters' };
    if (key === 'condition' && v !== null && !CONDITIONS.includes(v)) return { error: `"condition" must be one of ${CONDITIONS.join(', ')}` };
    if (LIST_FIELDS.includes(key) && v !== null && (!Array.isArray(v) || v.some((x) => typeof x !== 'string'))) return { error: `"${key}" must be a list of text or null` };
    if (key.endsWith('Variants') && Array.isArray(v) && v.length > 5) return { error: `"${key}" holds at most 5 entries` };
    if (OBJECT_FIELDS.includes(key) && v !== null && (typeof v !== 'object' || Array.isArray(v))) return { error: `"${key}" must be an object or null` };
    if (FLAG_FIELDS.includes(key) && typeof v !== 'boolean') return { error: `"${key}" must be true or false` };
    if ((key === 'weightOz' && v !== null && !Number.isInteger(v)) || (key === 'sortOrder' && !Number.isInteger(v))) return { error: `"${key}" must be a whole number` };
    fields[key] = v;
  }
  return { scope: t.scope, name, fields };
}

const exported = (t) => ({
  action: 'export',
  targetType: 'template',
  targetId: t.id,
  label: t.name,
  result: 'exported',
  template: {
    scope: t.scope,
    name: t.name,
    ...Object.fromEntries(FIELDS.map((k) => [k, FLAG_FIELDS.includes(k) ? Boolean(t[k]) : k === 'sortOrder' ? (t[k] ?? 0) : (t[k] ?? null)])),
  },
  updatedAt: t.updatedAt ?? null,
});

async function* sourceRows(io, options) {
  if (options.datasetId) yield* io.readDataset(options.datasetId);
  yield* options.templates;
}

/** Planned changes for an import. With no client (offline dry run) nothing is known about existing templates. */
export async function* planImport({ rows, existing, client, updateExisting }) {
  const byKey = new Map(existing.map((t) => [`${t.scope}\n${t.name}`, t]));
  let total = existing.length;
  const seen = new Set();
  let n = 0;
  for await (const row of rows) {
    if (++n > MAX_ROWS) throw new FatalRunError(`More than ${MAX_ROWS} rows: split the source.`);
    const parsed = normalizeTemplate(row);
    const base = { targetType: 'template', label: parsed.name ?? bodyOf(row)?.name };
    if (parsed.error) {
      yield { ...base, action: 'import_template', error: parsed.error };
      continue;
    }
    const key = `${parsed.scope}\n${parsed.name}`;
    if (seen.has(key)) {
      yield { ...base, action: 'import_template', error: 'Another row has the same scope and name' };
      continue;
    }
    seen.add(key);
    const have = byKey.get(key);
    if (!have) {
      const body = { scope: parsed.scope, name: parsed.name, ...parsed.fields };
      if (client && total >= MAX_TEMPLATES) {
        yield { ...base, action: 'create_template', error: `The account already has ${MAX_TEMPLATES} templates, the most Crossly allows` };
        continue;
      }
      total += 1;
      yield {
        ...base,
        action: 'create_template',
        before: null,
        after: parsed.fields,
        keyBody: { action: 'create_template', body },
        apply: async (idemKey) => {
          const { data } = await client.write('POST', '/v1/me/templates', body, idemKey);
          return { note: `Created template ${data?.id ?? ''}`.trim() };
        },
      };
      continue;
    }
    if (!updateExisting) {
      yield { ...base, action: 'update_template', targetId: have.id, noop: true, note: 'A template with this name exists and "Update existing templates" is off' };
      continue;
    }
    const patch = {};
    const before = {};
    for (const [k, v] of Object.entries(parsed.fields)) {
      if (!same(v, have[k])) {
        patch[k] = v;
        before[k] = have[k] ?? null;
      }
    }
    const changed = Object.keys(patch).length > 0;
    yield {
      ...base,
      action: 'update_template',
      targetId: have.id,
      before: changed ? before : undefined,
      after: changed ? patch : undefined,
      noop: !changed,
      keyBody: { action: 'update_template', id: have.id, patch },
      apply: async (idemKey) => void (await client.write('PATCH', `/v1/me/templates/${encodeURIComponent(have.id)}`, patch, idemKey)),
    };
  }
}

export async function run(io) {
  const options = readOptions(io.input);

  if (options.direction === 'export') {
    if (!options.token) {
      io.log.warning('No Crossly token: this is a demo run with sample data. Nothing was read from Crossly.');
      for (const row of DEMO_ROWS) await io.push(row);
      await io.setValue('SUMMARY', { demo: true, direction: 'export', exported: DEMO_ROWS.length });
      return { message: `Demo run without a token: wrote ${DEMO_ROWS.length} sample templates. Add your Crossly token to export your own.` };
    }
    const client = clientFor(io, options.token);
    await checkToken(client, { allOf: ['inventory:read'] });
    const list = (await client.get('/v1/me/templates', options.scope === 'all' ? {} : { scope: options.scope }))?.data ?? [];
    for (const t of list) await io.push(exported(t));
    await io.setValue('SUMMARY', { direction: 'export', exported: list.length });
    return { message: `Exported ${list.length} template(s).` };
  }

  let client = null;
  let existing = [];
  if (options.token) {
    client = clientFor(io, options.token);
    await checkToken(client, { allOf: options.write.live ? ['inventory:read', 'inventory:write'] : ['inventory:read'] });
    existing = (await client.get('/v1/me/templates'))?.data ?? [];
  } else {
    io.log.warning('No Crossly token: an offline dry run. The rows are checked, the templates in your account are not read.');
  }
  const { counts, fatal } = await applyChanges({
    changes: planImport({ rows: sourceRows(io, options), existing, client, updateExisting: options.updateExisting }),
    options: options.write,
    push: io.push,
    scope: io.runScope,
    onProgress: async (c) => io.status(`Processed ${c.read}: ${c.changed} changed, ${c.failed} failed`),
  });
  await io.setValue('SUMMARY', { direction: 'import', dryRun: !options.write.live, ...counts, stoppedEarly: fatal ?? null });
  return { message: summarizeChanges(counts, { live: options.write.live, fatal }), failed: Boolean(fatal) };
}
