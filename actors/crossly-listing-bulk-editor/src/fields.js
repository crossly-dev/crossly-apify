// Turns one input row into the `fields` object of POST /v1/listings/bulk-update (createListingBulkUpdate).
import { toNumber } from './shared/format.js';

const SELECTORS = new Set(['id', 'listingId', 'sku', 'SKU', 'fields', 'platform', 'platformPrice']);
const KNOWN = new Set(['title', 'description', 'price', 'condition', 'brand', 'quantity', 'tags', 'addTags', 'removeTags', 'colors', 'cogs']);

// Checked against Crossly's schema (shared listing-bulk-edit.ts BulkEditUpdatesSchema): price is in the listing
// currency (dollars, not cents), condition is one of CONDITIONS or null, tags take `set` OR `add` / `remove`.
export const CONDITIONS = ['new', 'like_new', 'good', 'fair', 'poor', 'refurbished'];

const list = (v) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).map((x) => String(x).trim()).filter(Boolean);
const has = (row, k) => row[k] !== undefined && row[k] !== null && row[k] !== '';

/** { fields, error, ignored } for a row: `fields` is the API shape, `error` says why the row cannot be used. */
export function fieldsFromRow(row) {
  const fields = row?.fields && typeof row.fields === 'object' && !Array.isArray(row.fields) ? { ...row.fields } : {};
  const ignored = Object.keys(row ?? {}).filter((k) => !SELECTORS.has(k) && !KNOWN.has(k));
  for (const key of ['title', 'description']) {
    if (!has(row, key)) continue;
    if (typeof row[key] !== 'string') return { error: `"${key}" must be text` };
    fields[key] = { action: 'set', value: row[key] };
  }
  if (has(row, 'price')) {
    const n = toNumber(row.price);
    if (n === null || n <= 0) return { error: '"price" must be a number above 0' };
    fields.price = { action: 'set', value: n };
  }
  for (const key of ['condition', 'brand']) {
    if (row?.[key] === undefined) continue;
    if (row[key] !== null && typeof row[key] !== 'string') return { error: `"${key}" must be text` };
    fields[key] = { set: row[key] === '' ? null : row[key] };
  }
  if (fields.condition && typeof fields.condition.set === 'string') {
    const c = fields.condition.set.trim().toLowerCase().replace(/[ -]+/g, '_');
    if (!CONDITIONS.includes(c)) return { error: `"condition" must be one of ${CONDITIONS.join(', ')} (or empty to clear it)` };
    fields.condition = { set: c };
  }
  if (has(row, 'quantity')) {
    const n = toNumber(row.quantity);
    if (n === null || !Number.isInteger(n) || n < 0) return { error: '"quantity" must be a whole number, 0 or more' };
    fields.quantity = { set: n };
  }
  if (has(row, 'tags') || has(row, 'addTags') || has(row, 'removeTags')) {
    const tags = {};
    if (has(row, 'tags')) tags.set = list(row.tags);
    if (has(row, 'addTags')) tags.add = list(row.addTags);
    if (has(row, 'removeTags')) tags.remove = list(row.removeTags);
    if (tags.set && (tags.add || tags.remove)) return { error: 'Use "tags" (replace them all) or "addTags" / "removeTags", not both: Crossly refuses the mix' };
    fields.tags = tags;
  }
  if (has(row, 'colors')) fields.colors = { set: list(row.colors) };
  if (row?.cogs !== undefined) {
    const n = row.cogs === null || row.cogs === '' ? null : toNumber(row.cogs);
    if (row.cogs !== null && row.cogs !== '' && (n === null || n < 0)) return { error: '"cogs" must be a number, 0 or more' };
    fields.cogs = { set: n };
  }
  if (has(row, 'platformPrice')) {
    const n = toNumber(row.platformPrice);
    const platform = typeof row.platform === 'string' ? row.platform.trim().toLowerCase() : '';
    if (n === null || n <= 0 || !platform) return { error: '"platformPrice" needs a number above 0 and a "platform"' };
    fields.platformPrice = { platform, op: 'set', value: n };
  }
  if (Object.keys(fields).length === 0) return { error: 'The row has no field to change (title, description, price, condition, brand, quantity, tags, addTags, removeTags, colors, cogs, platformPrice or fields)' };
  return { fields, ignored };
}
