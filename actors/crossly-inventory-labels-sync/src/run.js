// Crossly Inventory Labels Sync: add, remove and rename inventory labels from rows, a dataset or a rule.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET  /v1/me                       getMe                    token and scope check
//   GET  /v1/inventory                listInventory            find items by sku, or walk them for a rule
//   GET  /v1/inventory/{id}           getInventory             the labels before the change
//   GET  /v1/inventory/labels/stats   getInventoryLabelStat    item count per label (before a rename)
//   POST /v1/inventory/bulk-labels    createInventoryBulkLabel { ids, addLabels, removeLabels }, one item per call
//   POST /v1/inventory/labels/rename  createInventoryLabelRename { from, to }: every item that carries `from`
//
// Every write goes through applyChanges (src/shared/writes.js): dry run by default, confirmChanges to apply,
// an Idempotency-Key per write, one result row per change, a cap per run. No operation here deletes an item.
import { FatalRunError, checkToken, readInt, readObjectList, readString, readStringList, readToken } from './shared/input.js';
import { clientFor } from './shared/runtime.js';
import { applyChanges, readWriteOptions, summarizeChanges } from './shared/writes.js';

const MAX_LABEL = 100;
const idPath = (id) => `/v1/inventory/${encodeURIComponent(id)}`;

const cleanLabels = (v, field) => {
  const list = readStringList({ [field]: v }, field);
  const long = list.find((l) => l.length > MAX_LABEL);
  if (long) throw new FatalRunError(`A label in "${field}" is longer than ${MAX_LABEL} characters.`);
  return list;
};

export function readOptions(input) {
  const write = readWriteOptions(input, { defaultMaxChanges: 25 });
  const token = readToken(input, { required: write.live });
  const rows = readObjectList(input, 'rows');
  const renames = readObjectList(input, 'renames');
  const datasetId = readString(input, 'datasetId', { maxLength: 200 });
  const rule = {
    hasLabel: readString(input, 'ruleHasLabel', { maxLength: MAX_LABEL }),
    skuPrefix: readString(input, 'ruleSkuPrefix', { maxLength: 80 }),
    add: cleanLabels(input.ruleAddLabels, 'ruleAddLabels'),
    remove: cleanLabels(input.ruleRemoveLabels, 'ruleRemoveLabels'),
    maxItems: readInt(input, 'ruleMaxItems', { fallback: 0, min: 0 }),
  };
  const ruleOn = rule.add.length > 0 || rule.remove.length > 0;
  if (ruleOn && !rule.hasLabel && !rule.skuPrefix) {
    throw new FatalRunError('A rule needs a condition: set "ruleHasLabel" or "ruleSkuPrefix", so it cannot touch every item by accident.');
  }
  for (const [i, r] of renames.entries()) {
    if (typeof r?.from !== 'string' || typeof r?.to !== 'string' || !r.from.trim() || !r.to.trim()) {
      throw new FatalRunError(`"renames" item ${i + 1} needs text "from" and "to".`);
    }
  }
  if (rows.length === 0 && renames.length === 0 && !datasetId && !ruleOn) {
    throw new FatalRunError('Nothing to do: give "rows", a "datasetId", "renames" or a rule ("ruleAddLabels" / "ruleRemoveLabels").');
  }
  if (!token && ruleOn) throw new FatalRunError('A rule needs a Crossly token to find the items. Without a token only rows and renames are checked offline.');
  return { token, rows, renames, datasetId, rule: ruleOn ? rule : null, write };
}

/** The labels an item ends up with, in the order they were, new ones appended. */
export function applyLabels(before, add, remove) {
  const out = before.filter((l) => !remove.includes(l));
  for (const l of add) if (!out.includes(l)) out.push(l);
  return out;
}

function parseRow(row) {
  const id = typeof row?.id === 'string' ? row.id.trim() : '';
  const sku = typeof row?.sku === 'string' ? row.sku.trim() : '';
  let add;
  let remove;
  try {
    add = cleanLabels(row?.add ?? row?.addLabels, 'add');
    remove = cleanLabels(row?.remove ?? row?.removeLabels, 'remove');
  } catch (err) {
    return { error: err.message, id, sku, add: [], remove: [] };
  }
  if (!id && !sku) return { error: 'The row has neither "id" nor "sku"', id, sku, add, remove };
  if (add.length === 0 && remove.length === 0) return { error: 'The row has no labels to "add" or "remove"', id, sku, add, remove };
  const both = add.filter((l) => remove.includes(l));
  if (both.length) return { error: `Label(s) in both "add" and "remove": ${both.join(', ')}`, id, sku, add, remove };
  return { id, sku, add, remove };
}

function labelChange(item, add, remove, client) {
  const before = Array.isArray(item.labels) ? item.labels : [];
  const after = applyLabels(before, add, remove);
  return {
    action: 'update_labels',
    targetType: 'inventory_item',
    targetId: item.id,
    label: item.sku ?? item.defaultTitle ?? item.id,
    before,
    after,
    noop: before.length === after.length && before.every((l, i) => l === after[i]),
    keyBody: { action: 'bulk-labels', id: item.id, add, remove },
    apply: async (key) => {
      await client.write('POST', '/v1/inventory/bulk-labels', { ids: [item.id], addLabels: add, removeLabels: remove }, key);
    },
  };
}

async function* fromRows(rows, client) {
  for (const raw of rows) {
    const r = parseRow(raw);
    const base = { action: 'update_labels', targetType: 'inventory_item', targetId: r.id || undefined, label: r.sku || undefined, after: { add: r.add, remove: r.remove } };
    if (r.error) { yield { ...base, error: r.error }; continue; }
    if (!client) { yield base; continue; }
    let items;
    try {
      if (r.id) {
        const got = await client.get(idPath(r.id));
        items = [got?.data ?? got];
      } else {
        items = [];
        for await (const it of client.paginate('/v1/inventory', { query: { sku: r.sku } })) if (it.sku === r.sku) items.push(it);
      }
    } catch (err) {
      yield { ...base, error: `Could not read the item: ${err.message}` };
      continue;
    }
    if (items.length === 0) { yield { ...base, error: `No inventory item with SKU "${r.sku}"` }; continue; }
    for (const item of items) yield labelChange(item, r.add, r.remove, client);
  }
}

async function* fromRule(rule, client) {
  for await (const item of client.paginate('/v1/inventory', { maxItems: rule.maxItems })) {
    if (item.status && item.status !== 'active') continue;
    if (rule.hasLabel && !(item.labels ?? []).includes(rule.hasLabel)) continue;
    if (rule.skuPrefix && !String(item.sku ?? '').startsWith(rule.skuPrefix)) continue;
    yield labelChange(item, rule.add, rule.remove, client);
  }
}

async function* fromRenames(renames, client) {
  let counts = null;
  if (client) {
    counts = new Map();
    const stats = await client.get('/v1/inventory/labels/stats');
    for (const l of stats?.labels ?? []) counts.set(l.label, l.itemCount);
  }
  for (const r of renames) {
    const from = r.from.trim();
    const to = r.to.trim();
    const base = { action: 'rename_label', targetType: 'label', label: from, after: to };
    if (from === to) { yield { ...base, noop: true, note: 'Same name' }; continue; }
    const items = counts ? (counts.get(from) ?? 0) : undefined;
    if (counts && items === 0) { yield { ...base, before: from, noop: true, note: 'No item carries this label' }; continue; }
    yield {
      ...base,
      before: counts ? { name: from, items } : from,
      keyBody: { action: 'rename', from, to },
      apply: async (key) => {
        const res = await client.write('POST', '/v1/inventory/labels/rename', { from, to }, key);
        return { note: `Renamed on ${res.data?.updated ?? '?'} item(s)` };
      },
    };
  }
}

async function* allChanges(options, client, io) {
  yield* fromRenames(options.renames, client);
  yield* fromRows(options.rows, client);
  if (options.datasetId) {
    const rows = [];
    for await (const r of io.readDataset(options.datasetId)) rows.push(r);
    yield* fromRows(rows, client);
  }
  if (options.rule) yield* fromRule(options.rule, client);
}

export async function run(io) {
  const options = readOptions(io.input);
  let client = null;
  if (options.token) {
    client = clientFor(io, options.token);
    // Crossly compares scopes exactly: inventory:write does not include inventory:read, and the run reads the items.
    await checkToken(client, { allOf: options.write.live ? ['inventory:read', 'inventory:write'] : ['inventory:read'] });
  } else {
    io.log.warning('No Crossly token: an offline dry run. The rows are checked, the current labels are not read.');
  }
  const { counts, fatal } = await applyChanges({
    changes: allChanges(options, client, io),
    options: options.write,
    push: io.push,
    scope: io.runScope,
    onProgress: async (c) => io.status(`Read ${c.read} change(s)...`),
  });
  await io.setValue('SUMMARY', { dryRun: !options.write.live, ...counts, stoppedEarly: fatal ?? null });
  return { message: summarizeChanges(counts, { live: options.write.live, fatal }), failed: Boolean(fatal) };
}
