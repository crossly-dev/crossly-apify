// Crossly Duplicate Finder: groups inventory items and/or listings that share a SKU or a normalised title.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET /v1/me         getMe          token and scope check
//   GET /v1/inventory  listInventory  page / limit list of inventory items (sku, defaultTitle, status, createdAt)
//   GET /v1/listings   listListings   page / limit list of listings (sku, title, status, createdAt)
// Read only. The API also has POST /v1/listings/check-duplicates (a lookup for one new title or photo); this Actor
// does not call it, it compares what is already in the account.
import { checkToken, readBool, readEnum, readInt, readToken } from './shared/input.js';
import { clientFor, runDemo } from './shared/runtime.js';

export const DEMO_ROWS = [
  { groupId: 'sku:TEE-BLK-M', matchType: 'sku', matchKey: 'TEE-BLK-M', groupSize: 2, role: 'keep_suggestion', recordType: 'inventory', id: 'demo-0001', sku: 'TEE-BLK-M', title: 'Black cotton tee M (sample data)', status: 'active', quantityAvailable: 3, createdAt: '2026-10-02T08:00:00.000Z' },
  { groupId: 'sku:TEE-BLK-M', matchType: 'sku', matchKey: 'TEE-BLK-M', groupSize: 2, role: 'duplicate', recordType: 'inventory', id: 'demo-0002', sku: 'TEE-BLK-M', title: 'Black cotton tee M (sample data)', status: 'active', quantityAvailable: 1, createdAt: '2026-12-01T08:00:00.000Z' },
];

export function readOptions(input) {
  return {
    token: readToken(input),
    scope: readEnum(input, 'scope', ['inventory', 'listings', 'both'], 'inventory'),
    matchBy: readEnum(input, 'matchBy', ['sku', 'title', 'both'], 'both'),
    includeArchived: readBool(input, 'includeArchived', false),
    minTitleLength: readInt(input, 'minTitleLength', { fallback: 8, min: 1, max: 140 }),
    maxItems: readInt(input, 'maxItems', { fallback: 0, min: 0 }),
  };
}

/** Lower case, accents and punctuation removed, words kept in order. */
export const normalizeTitle = (t) =>
  String(t ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export const normalizeSku = (s) => String(s ?? '').trim().toUpperCase();

const record = (type, x) => ({
  recordType: type,
  id: x.id,
  sku: x.sku ?? null,
  title: (type === 'inventory' ? x.defaultTitle : x.title ?? x.name) ?? null,
  status: x.status ?? null,
  quantityAvailable: x.quantityAvailable ?? null,
  createdAt: x.createdAt ?? null,
});

/** Groups records by key; only groups of two or more survive. Oldest member first (the suggestion to keep). */
export function groupBy(records, kind, keyOf) {
  const groups = new Map();
  for (const r of records) {
    const key = keyOf(r);
    if (!key) continue;
    const gk = `${kind}:${key}`;
    if (!groups.has(gk)) groups.set(gk, []);
    groups.get(gk).push(r);
  }
  return [...groups].filter(([, list]) => list.length > 1).map(([gk, list]) => [gk, kind, list.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))]);
}

async function* load(client, path, type, options, query) {
  let n = 0;
  for await (const x of client.paginate(path, { query, maxItems: options.maxItems })) {
    n += 1;
    if (!options.includeArchived && ['archived', 'deleted'].includes(x.status)) continue;
    yield record(type, x);
    if (n % 500 === 0) options.progress?.(`Read ${n} ${type} records...`);
  }
}

export async function run(io) {
  const options = readOptions(io.input);
  if (!options.token) return runDemo(io, DEMO_ROWS, 'duplicate rows');

  const client = clientFor(io, options.token);
  const need = options.scope === 'both' ? ['inventory:read', 'listings:read'] : [`${options.scope}:read`];
  await checkToken(client, { allOf: need });
  options.progress = (m) => io.status(m);

  const pools = [];
  if (options.scope !== 'listings') pools.push(['inventory', '/v1/inventory']);
  if (options.scope !== 'inventory') pools.push(['listings', '/v1/listings']);

  const summary = { checked: {}, groups: 0, duplicateRecords: 0, bySku: 0, byTitle: 0 };
  for (const [type, path] of pools) {
    const records = [];
    for await (const r of load(client, path, type, options, {})) records.push(r);
    summary.checked[type] = records.length;

    const found = [];
    if (options.matchBy !== 'title') found.push(...groupBy(records, 'sku', (r) => normalizeSku(r.sku)));
    if (options.matchBy !== 'sku') {
      found.push(...groupBy(records, 'title', (r) => {
        const t = normalizeTitle(r.title);
        return t.length >= options.minTitleLength ? t : '';
      }));
    }
    for (const [groupId, matchType, list] of found) {
      summary.groups += 1;
      summary[matchType === 'sku' ? 'bySku' : 'byTitle'] += 1;
      summary.duplicateRecords += list.length - 1;
      for (const [i, r] of list.entries()) {
        await io.push({ groupId: `${type}:${groupId}`, matchType, matchKey: groupId.slice(matchType.length + 1), groupSize: list.length, role: i === 0 ? 'keep_suggestion' : 'duplicate', ...r });
      }
    }
  }
  await io.setValue('SUMMARY', summary);
  return { message: `${summary.groups} duplicate group(s), ${summary.duplicateRecords} likely duplicate record(s).` };
}
