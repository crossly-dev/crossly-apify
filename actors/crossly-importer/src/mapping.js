// Pure field mapping: one dataset item in, one Crossly createInventory body out.
// No network, no Apify SDK, no side effects, so everything here is unit tested.
//
// POST /v1/inventory only accepts (additionalProperties: false) the fields in CreateInventoryRequest of
// https://crossly.net/openapi/seller.json. Price and description are NOT inventory fields (they are listing
// facts), so this module routes them to fields that do exist: originalPrice / costBasisCents / notes.

export const MAX_TITLE = 140; // defaultTitle: string (1-140)   https://crossly.net/docs/api-inventory
export const MAX_SKU = 80; // sku: string (<=80)
export const MAX_BRAND = 80; // brand: string (<=80)
export const MAX_SIZE = 40; // size: string (<=40)
export const MAX_NOTES = 8000; // notes: string (<=8000)

export const CONDITIONS = ['new_with_tags', 'new_without_tags', 'like_new', 'good_used', 'fair'];

/** Dataset field paths tried (in order, after any path the user sets) for every Crossly field. */
export const DEFAULT_MAPPING = Object.freeze({
  title: ['title', 'name', 'productName', 'product_name', 'itemName', 'item_name', 'headline', 'defaultTitle'],
  description: ['description', 'shortDescription', 'longDescription', 'body', 'details', 'summary', 'text'],
  price: [
    'price',
    'priceAmount',
    'price.value',
    'price.amount',
    'price.current',
    'currentPrice',
    'salePrice',
    'regularPrice',
    'offers.price',
    'offers.0.price',
    'amount',
  ],
  quantity: ['quantity', 'qty', 'stock', 'stockQuantity', 'availableQuantity'],
  sku: ['sku', 'SKU', 'productSku', 'asin', 'upc', 'gtin', 'ean', 'productId', 'product_id', 'itemId', 'item_id', 'id'],
  brand: ['brand', 'brand.name', 'brandName', 'manufacturer', 'vendor'],
  condition: ['condition', 'itemCondition', 'conditionName'],
  images: ['images', 'imageUrls', 'image_urls', 'imageUrl', 'image_url', 'imageURL', 'image', 'photos', 'pictures', 'gallery'],
  tags: ['tags', 'keywords', 'categories'],
  url: ['url', 'productUrl', 'product_url', 'itemUrl', 'link', 'canonicalUrl', 'sourceUrl'],
  size: ['size', 'itemSize'],
  color: ['color', 'colour', 'colors', 'colours'],
});

export const MAPPING_KEYS = Object.keys(DEFAULT_MAPPING);

export const DEFAULT_OPTIONS = Object.freeze({
  mapping: {},
  priceTarget: 'originalPrice', // originalPrice | costBasis | ignore
  descriptionTarget: 'notes', // notes | ignore
  includeSourceUrlInNotes: true,
  skuPrefix: '',
  defaultCondition: 'none',
  defaultQuantity: 1,
  defaultTags: [],
  defaultLabels: [],
});

const isEmpty = (v) =>
  v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);

/** Reads `a.b.0.c` from an object. Exact key first, then a case-insensitive match. */
export function getPath(obj, path) {
  if (obj === null || typeof obj !== 'object' || typeof path !== 'string' || !path) return undefined;
  let cur = obj;
  for (const seg of path.split('.')) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      cur = /^\d+$/.test(seg) ? cur[Number(seg)] : undefined;
    } else if (typeof cur === 'object') {
      if (Object.prototype.hasOwnProperty.call(cur, seg)) {
        cur = cur[seg];
      } else {
        const key = Object.keys(cur).find((k) => k.toLowerCase() === seg.toLowerCase());
        cur = key === undefined ? undefined : cur[key];
      }
    } else {
      return undefined;
    }
  }
  return cur === null ? undefined : cur;
}

/** First non-empty value among `paths`; returns { value, path } or undefined. */
export function firstValue(item, paths) {
  for (const path of paths) {
    const value = getPath(item, path);
    if (!isEmpty(value)) return { value, path };
  }
  return undefined;
}

/** Candidate paths for a Crossly field: the user's paths first, then the built-in auto-detection. */
export function candidatePaths(key, userMapping = {}) {
  const user = userMapping[key];
  const own = (Array.isArray(user) ? user : user ? [user] : []).filter((p) => typeof p === 'string' && p.trim());
  return [...own.map((p) => p.trim()), ...DEFAULT_MAPPING[key]];
}

/** Scalar or `{ name | title | text | value }` to a trimmed string; arrays use their first usable element. */
export function toText(v) {
  if (v === undefined || v === null) return undefined;
  if (typeof v === 'string') return v.trim() || undefined;
  if (typeof v === 'number' || typeof v === 'bigint') return Number.isFinite(Number(v)) ? String(v) : undefined;
  if (Array.isArray(v)) {
    for (const x of v) {
      const t = toText(x);
      if (t) return t;
    }
    return undefined;
  }
  if (typeof v === 'object') {
    for (const k of ['name', 'title', 'text', 'value', 'label']) {
      const t = toText(v[k]);
      if (t) return t;
    }
  }
  return undefined;
}

/** "$1,299.99", "12,50 EUR", 12.5, { amount: 12.5 } to a non-negative number, else undefined. */
export function parsePrice(v) {
  if (v === undefined || v === null) return undefined;
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : undefined;
  if (Array.isArray(v)) return parsePrice(v[0]);
  if (typeof v === 'object') return parsePrice(v.amount ?? v.value ?? v.current ?? v.price);
  if (typeof v !== 'string') return undefined;
  let s = v.replace(/[^\d.,]/g, '');
  if (!/\d/.test(s)) return undefined;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma !== -1 && lastDot !== -1) {
    // Both present: whichever comes last is the decimal separator.
    s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastComma !== -1) {
    // "12,50" is a decimal comma; "1,299" and "1,299,000" are thousands separators.
    s = /^\d*,\d{1,2}$/.test(s) ? s.replace(',', '.') : s.replace(/,/g, '');
  } else if (lastDot !== -1 && s.indexOf('.') !== lastDot) {
    s = s.replace(/\./g, ''); // "1.299.000": dots are thousands separators
  }
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/** Maps free text ("New with tags", "Pre-owned", schema.org/UsedCondition) to Crossly's canonical conditions. */
export function normalizeCondition(v) {
  const raw = toText(v);
  if (!raw) return undefined;
  const s = raw
    .toLowerCase()
    .replace(/^https?:\/\/schema\.org\//, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  const canonical = s.replace(/\s+/g, '_');
  if (CONDITIONS.includes(canonical)) return canonical;
  if (/new.*\bwith\s*tags?\b|\bnwt\b/.test(s) && !/without|w\/o/.test(s)) return 'new_with_tags';
  if (/without\s*tags?|\bnwot\b|w\/o\s*tags?/.test(s)) return 'new_without_tags';
  if (/like\s*new|\bmint\b|excellent|near\s*mint|refurbished|open\s*box/.test(s)) return 'like_new';
  if (/\bfair\b|acceptable|\bpoor\b|worn|for\s*parts|damaged|damagedcondition/.test(s)) return 'fair';
  if (/\bgood\b|\bused\b|usedcondition|pre\s*owned|preowned|second\s*hand|secondhand|very\s*good|vintage/.test(s)) return 'good_used';
  if (/\bnew\b|newcondition|brand\s*new|sealed/.test(s)) return 'new_without_tags';
  return undefined;
}

/** Array or comma/semicolon/pipe separated string to a de-duplicated list of strings. */
export function toStringList(v) {
  const out = [];
  const push = (x) => {
    const t = toText(x);
    if (t) out.push(t);
  };
  if (Array.isArray(v)) v.forEach(push);
  else if (typeof v === 'string') v.split(/[,;|]/).forEach(push);
  else push(v);
  return [...new Set(out)];
}

/** Strings, `{ url | src | href }` objects, or arrays of either, to a de-duplicated list of https URLs. */
export function toImageUrls(v) {
  const urls = [];
  const rejected = [];
  const visit = (x) => {
    if (x === undefined || x === null) return;
    if (Array.isArray(x)) return x.forEach(visit);
    if (typeof x === 'object') {
      for (const k of ['url', 'src', 'href', 'contentUrl', 'original', 'large', 'link']) {
        if (typeof x[k] === 'string' && x[k].trim()) return visit(x[k]);
      }
      return;
    }
    if (typeof x !== 'string') return;
    let u = x.trim();
    if (!u) return;
    if (u.startsWith('//')) u = `https:${u}`;
    if (/^https:\/\/\S+$/i.test(u)) urls.push(u);
    else rejected.push(u);
  };
  visit(v);
  return { urls: [...new Set(urls)], rejected: rejected.length };
}

const stripHtml = (s) =>
  s
    .replace(/<(br|\/p|\/div|\/li)\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n\s*\n+/g, '\n\n')
    .trim();

const truncate = (s, max) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

/**
 * Maps one dataset item. Returns
 *   { ok: true,  body, sku, title, sourceUrl, warnings }
 *   { ok: false, error, sku, title, sourceUrl, warnings }
 * `body` is exactly what is sent to POST /v1/inventory: only fields of CreateInventoryRequest.
 */
export function mapItem(item, options = {}) {
  const o = { ...DEFAULT_OPTIONS, ...options };
  const warnings = [];
  const fail = (error, extra = {}) => ({ ok: false, error, warnings, ...extra });

  if (item === null || typeof item !== 'object' || Array.isArray(item)) {
    return fail('Item is not an object');
  }
  const pick = (key) => firstValue(item, candidatePaths(key, o.mapping));

  const sourceUrl = toText(pick('url')?.value);
  const rawSku = toText(pick('sku')?.value);
  const sku = rawSku ? `${o.skuPrefix || ''}${rawSku}` : undefined;
  let title = toText(pick('title')?.value);
  const ctx = { sku, title, sourceUrl };

  if (!title) {
    return fail(`No title found. Looked at: ${candidatePaths('title', o.mapping).join(', ')}`, ctx);
  }
  if (title.length > MAX_TITLE) {
    title = truncate(title, MAX_TITLE);
    ctx.title = title;
    warnings.push(`Title truncated to ${MAX_TITLE} characters`);
  }
  if (sku && sku.length > MAX_SKU) {
    return fail(`SKU is longer than ${MAX_SKU} characters`, ctx);
  }

  const body = { defaultTitle: title };
  if (sku) body.sku = sku;

  const brand = toText(pick('brand')?.value);
  if (brand) body.brand = truncate(brand, MAX_BRAND);
  const size = toText(pick('size')?.value);
  if (size) body.size = truncate(size, MAX_SIZE);
  const color = toStringList(pick('color')?.value);
  if (color.length) body.color = color;

  // condition: only Crossly's canonical values are sent.
  const conditionHit = pick('condition');
  let condition = conditionHit ? normalizeCondition(conditionHit.value) : undefined;
  if (conditionHit && !condition) warnings.push(`Condition "${toText(conditionHit.value)}" not recognised`);
  if (!condition && CONDITIONS.includes(o.defaultCondition)) condition = o.defaultCondition;
  if (condition) body.condition = condition;

  // quantity
  const qtyHit = pick('quantity');
  let quantity = o.defaultQuantity;
  if (qtyHit) {
    const n = typeof qtyHit.value === 'number' ? qtyHit.value : parsePrice(toText(qtyHit.value));
    if (n !== undefined && Number.isFinite(n)) quantity = Math.floor(n);
    else warnings.push(`Quantity "${toText(qtyHit.value)}" is not a number, using ${o.defaultQuantity}`);
  }
  if (Number.isInteger(quantity) && quantity >= 0) body.quantity = quantity;

  // images
  const imageHit = pick('images');
  if (imageHit) {
    const { urls, rejected } = toImageUrls(imageHit.value);
    if (urls.length) body.images = urls;
    if (rejected) warnings.push(`${rejected} image URL(s) skipped: Crossly accepts https URLs only`);
  }

  // tags (item tags first, then the defaults) and internal labels
  const tags = [...new Set([...toStringList(pick('tags')?.value), ...toStringList(o.defaultTags)])];
  if (tags.length) body.tags = tags;
  const labels = toStringList(o.defaultLabels);
  if (labels.length) body.labels = labels;

  // price: inventory has no price field. Route it to one that exists, or drop it.
  const priceHit = pick('price');
  if (priceHit && o.priceTarget !== 'ignore') {
    const price = parsePrice(priceHit.value);
    if (price === undefined) warnings.push(`Price "${toText(priceHit.value) ?? '?'}" could not be read as a number`);
    else if (o.priceTarget === 'costBasis') body.costBasisCents = Math.round(price * 100);
    else body.originalPrice = price;
  }

  // description: inventory has no description field either. Keep it as a private note.
  const noteParts = [];
  if (o.includeSourceUrlInNotes && sourceUrl) noteParts.push(`Source: ${sourceUrl}`);
  const descriptionHit = pick('description');
  if (descriptionHit && o.descriptionTarget === 'notes') {
    const text = stripHtml(toText(descriptionHit.value) ?? '');
    if (text) noteParts.push(text);
  }
  if (noteParts.length) {
    let notes = noteParts.join('\n\n');
    if (notes.length > MAX_NOTES) {
      notes = truncate(notes, MAX_NOTES);
      warnings.push(`Notes truncated to ${MAX_NOTES} characters`);
    }
    body.notes = notes;
  }

  return { ok: true, body, sku, title, sourceUrl, warnings };
}
