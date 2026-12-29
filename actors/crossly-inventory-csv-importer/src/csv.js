// CSV parsing and column mapping for the importer. Pure functions: no network, no Apify.
//
// POST /v1/inventory (CreateInventoryRequest in https://crossly.net/openapi/seller.json) accepts only these fields
// (additionalProperties: false): defaultTitle (required), sku, quantity, brand, size, condition, color[], notes,
// originalPrice, costBasisCents, labels[], tags[], images[], warehouseLocation, reorderPoint.
import { FatalRunError } from './shared/input.js';

export const MAPPING_FIELDS = ['title', 'sku', 'quantity', 'brand', 'size', 'condition', 'color', 'notes', 'price', 'cost', 'labels', 'tags', 'images', 'location', 'reorderPoint'];

/** Header names tried (case and punctuation ignored) when columnMapping does not name a column. */
export const HEADER_ALIASES = {
  title: ['title', 'name', 'itemname', 'productname', 'producttitle', 'defaulttitle', 'item', 'product'],
  sku: ['sku', 'itemsku', 'customlabel', 'code', 'itemcode', 'productcode', 'upc', 'barcode'],
  quantity: ['quantity', 'qty', 'stock', 'onhand', 'units', 'count'],
  brand: ['brand', 'manufacturer', 'vendor', 'make'],
  size: ['size'],
  condition: ['condition'],
  color: ['color', 'colour'],
  notes: ['notes', 'note', 'details', 'internalnotes'],
  price: ['price', 'originalprice', 'retailprice', 'listprice', 'msrp', 'askingprice'],
  cost: ['cost', 'costprice', 'unitcost', 'purchaseprice', 'costbasis', 'paid', 'wholesale'],
  labels: ['labels', 'label'],
  tags: ['tags', 'tag', 'keywords'],
  images: ['images', 'image', 'imageurl', 'imageurls', 'photos', 'photo', 'picture'],
  location: ['location', 'warehouselocation', 'bin', 'shelf', 'storagelocation'],
  reorderPoint: ['reorderpoint', 'reorderat', 'minstock', 'minimumstock'],
};

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/** field -> column index. `explicit` names columns (matched ignoring case and punctuation) and wins over aliases. */
export function detectMapping(headers, explicit = {}) {
  const normalized = headers.map(norm);
  const mapping = {};
  for (const field of MAPPING_FIELDS) {
    const named = explicit[field];
    if (named !== undefined) {
      const idx = normalized.indexOf(norm(named));
      if (idx === -1) throw new FatalRunError(`"columnMapping.${field}" names the column "${named}", but the CSV headers are: ${headers.join(', ')}.`);
      mapping[field] = idx;
      continue;
    }
    for (const alias of HEADER_ALIASES[field]) {
      const idx = normalized.indexOf(alias);
      if (idx !== -1 && !Object.values(mapping).includes(idx)) {
        mapping[field] = idx;
        break;
      }
    }
  }
  return mapping;
}

/** RFC 4180 style: quotes, doubled quotes, delimiters and line breaks inside quotes, a BOM, CRLF or LF. */
export function parseCsv(text, { delimiter = 'auto' } = {}) {
  const src = String(text ?? '').replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const pick = { ',': ',', ';': ';', tab: '\t', '|': '|' };
  let sep = pick[delimiter];
  if (!sep) {
    const count = (c) => firstLine.split(c).length - 1;
    sep = [',', ';', '\t', '|'].map((c) => [c, count(c)]).sort((a, b) => b[1] - a[1])[0][0];
  }
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === sep) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(field); field = '';
      rows.push(row); row = [];
    } else field += ch;
  }
  if (quoted) throw new FatalRunError('The CSV has a quote that is never closed.');
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const nonEmpty = rows.filter((r) => r.some((c) => c.trim() !== ''));
  if (nonEmpty.length === 0) throw new FatalRunError('The CSV is empty.');
  const [headers, ...data] = nonEmpty;
  return { headers: headers.map((h) => h.trim()), rows: data };
}

/** "$1,299.50", "12,50", "12.5" -> 1299.5 / 12.5 / 12.5, or null. */
export function parseMoney(raw) {
  let s = String(raw ?? '').replace(/[^0-9.,-]/g, '');
  if (!/\d/.test(s)) return null;
  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  if (lastDot !== -1 && lastComma !== -1) {
    s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastComma !== -1) {
    s = /,\d{1,2}$/.test(s) ? s.replace(',', '.') : s.replace(/,/g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const CONDITIONS = ['new_with_tags', 'new_without_tags', 'like_new', 'good_used', 'fair'];
export function normalizeCondition(raw) {
  const s = String(raw ?? '').toLowerCase().replace(/[_-]+/g, ' ').trim();
  if (!s) return undefined;
  if (CONDITIONS.includes(s.replace(/\s+/g, '_'))) return s.replace(/\s+/g, '_');
  if (/without\s*tags?|\bnwot\b/.test(s)) return 'new_without_tags';
  if (/\bnew\b.*\btags?\b|\bnwt\b/.test(s)) return 'new_with_tags';
  if (/like\s*new|\bmint\b|excellent/.test(s)) return 'like_new';
  if (/\bfair\b|acceptable|\bpoor\b|worn/.test(s)) return 'fair';
  if (/\bgood\b|\bused\b|pre\s*owned|second\s*hand/.test(s)) return 'good_used';
  if (/\bnew\b/.test(s)) return 'new_without_tags';
  return undefined;
}

const list = (raw) => [...new Set(String(raw ?? '').split(/[,;|]/).map((s) => s.trim()).filter(Boolean))];

/** One CSV row -> { body } for POST /v1/inventory, or { error }. */
export function buildItem(row, headers, mapping, options = {}) {
  const cell = (field) => (mapping[field] === undefined ? '' : String(row[mapping[field]] ?? '').trim());
  const title = cell('title');
  if (!title) return { error: 'the title is empty' };
  if (title.length > 140) return { error: `the title is ${title.length} characters (the limit is 140)` };
  const body = { defaultTitle: title };

  let sku = cell('sku');
  if (sku && options.skuPrefix) sku = `${options.skuPrefix}${sku}`;
  if (sku.length > 80) return { error: `the SKU is longer than 80 characters` };
  if (sku) body.sku = sku;

  if (cell('quantity') !== '') {
    const q = Number(cell('quantity'));
    if (!Number.isInteger(q) || q < 0) return { error: `the quantity "${cell('quantity')}" is not a whole number of 0 or more` };
    body.quantity = q;
  }
  for (const [field, key, max] of [['brand', 'brand', 80], ['size', 'size', 40], ['notes', 'notes', 8000], ['location', 'warehouseLocation', 200]]) {
    const v = cell(field);
    if (v) {
      if (v.length > max) return { error: `${field} is longer than ${max} characters` };
      body[key] = v;
    }
  }
  if (cell('condition')) {
    const c = normalizeCondition(cell('condition'));
    if (!c) return { error: `the condition "${cell('condition')}" is not recognised (use new with tags, new without tags, like new, good, fair)` };
    body.condition = c;
  }
  if (cell('color')) body.color = list(cell('color'));
  const tags = list(cell('tags'));
  if (tags.length) body.tags = tags;
  const labels = [...new Set([...list(cell('labels')), ...(options.defaultLabels ?? [])])];
  if (labels.length) body.labels = labels;
  const images = list(cell('images'));
  if (images.length) {
    if (images.some((u) => !/^https:\/\/\S+$/i.test(u))) return { error: 'an image URL is not an https:// URL' };
    body.images = images;
  }
  if (cell('price')) {
    const p = parseMoney(cell('price'));
    if (p === null || p < 0) return { error: `the price "${cell('price')}" is not a number` };
    body.originalPrice = p;
  }
  if (cell('cost')) {
    const c = parseMoney(cell('cost'));
    if (c === null || c < 0) return { error: `the cost "${cell('cost')}" is not a number` };
    body.costBasisCents = Math.round(c * 100);
  }
  if (cell('reorderPoint')) {
    const r = Number(cell('reorderPoint'));
    if (!Number.isInteger(r) || r < 0) return { error: `the reorder point "${cell('reorderPoint')}" is not a whole number` };
    body.reorderPoint = r;
  }
  return { body };
}
