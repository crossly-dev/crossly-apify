// Crossly Category Finder: for each row with a title (and optionally a brand), the matching Crossly category and its
// required item specifics.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET /v1/me                       getMe              token and scope check
//   GET /v1/categories/search        listCategorySearch  q=<words from the title> (scope listings:read)
//   GET /v1/categories/{id}/aspects  listCategoryAspects the item specifics of the best category (scope listings:read)
//
// The search matches a category's name and path, so a whole title finds nothing. The Actor therefore searches
// with the few words most likely to name the item (the end of the title first), scores every candidate against the
// title and picks the best. Searches and item specifics are cached across rows of one run.
import { FatalRunError, checkToken, isFatalApiError, describeError, readBool, readInt, readObjectList, readString, readToken } from './shared/input.js';
import { clientFor, runDemo } from './shared/runtime.js';

const MAX_SEARCHES_PER_ROW = 6;
const STOP = new Set(['the', 'and', 'for', 'with', 'new', 'nwt', 'nib', 'nwot', 'euc', 'size', 'tags', 'tag', 'in', 'of', 'a', 'an', 'to', 'from', 'by', 'on', 'lot', 'set', 'bundle', 'vintage', 'rare', 'authentic', 'women', 'womens', 'men', 'mens', 'boys', 'girls', 'kids']);

export const DEMO_ROWS = [
  { index: 0, title: "Patagonia Better Sweater Fleece Jacket, Women's M, Navy", brand: 'Patagonia', status: 'matched', categoryId: 'mercari:176', categoryPath: 'Women > Sweaters > Sweatercoat', confidence: 'medium', score: 7, alternatives: [{ id: 'mercari:1424', path: 'Handmade > Knitting > Sweater', score: 4 }], requiredSpecifics: [{ name: 'Color', key: 'color', requiredOn: ['eBay'], cardinality: 'SINGLE', freeText: false, sampleValues: ['Black', 'Blue', 'Navy'] }, { name: 'Size', key: 'size', requiredOn: ['eBay'], cardinality: 'SINGLE', freeText: false, sampleValues: ['XS', 'S', 'M'] }], optionalSpecificCount: 12, error: null },
  { index: 1, title: 'Levi\'s 501 Original Fit Jeans 32x32', brand: "Levi's", status: 'matched', categoryId: 'ebay:11483', categoryPath: 'Men > Jeans > Straight leg', confidence: 'high', score: 10, alternatives: [], requiredSpecifics: [{ name: 'Size', key: 'size', requiredOn: ['eBay'], cardinality: 'SINGLE', freeText: false, sampleValues: ['30', '32'] }], optionalSpecificCount: 9, error: null },
];

export function readOptions(input) {
  const options = {
    token: readToken(input),
    datasetId: readString(input, 'datasetId', { maxLength: 100 }),
    items: readObjectList(input, 'items'),
    titleField: readString(input, 'titleField', { fallback: 'title', maxLength: 80 }),
    brandField: readString(input, 'brandField', { fallback: 'brand', maxLength: 80 }),
    includeItemSpecifics: readBool(input, 'includeItemSpecifics', true),
    alternatives: readInt(input, 'alternatives', { fallback: 2, min: 0, max: 5 }),
    maxItems: readInt(input, 'maxItems', { fallback: 100, min: 0 }),
  };
  if (options.token && !options.datasetId && options.items.length === 0) {
    throw new FatalRunError('Nothing to look up: pick a "Source dataset" or paste "Items".');
  }
  return options;
}

const words = (s) => String(s ?? '').toLowerCase().replace(/['’]s\b/g, '').replace(/[^a-z0-9\s&/-]+/g, ' ').split(/\s+/).filter(Boolean);
const stem = (w) => (w.length > 4 && w.endsWith('ies') ? `${w.slice(0, -3)}y` : w.length > 3 && w.endsWith('es') && /(ch|sh|x|s|z)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);

/** The words of a title that can name the item: no brand, no sizes or numbers, no filler. */
export function keywords(title, brand) {
  const brandWords = new Set(words(brand).map(stem));
  const out = [];
  for (const w of words(title)) {
    if (w.length < 3 || /\d/.test(w) || STOP.has(w) || brandWords.has(stem(w))) continue;
    if (!out.includes(w)) out.push(w);
  }
  return out;
}

/** Search phrases, best first: the last words of the title (usually the item type), then shorter, then single words. */
export function searchPhrases(title, brand) {
  const k = keywords(title, brand);
  const phrases = [];
  const add = (p) => p && !phrases.includes(p) && phrases.push(p);
  for (const n of [3, 2]) for (let i = k.length - n; i >= 0 && i >= k.length - n - 1; i -= 1) add(k.slice(i, i + n).join(' '));
  for (let i = k.length - 1; i >= 0; i -= 1) add(k[i]);
  return phrases.slice(0, MAX_SEARCHES_PER_ROW);
}

const lc = (title) => (/\b(women|womens|woman|ladies|girls?)\b/i.test(title) ? 'women' : /\b(men|mens|man|boys?)\b/i.test(title) ? 'men' : '');

/** How well a category fits a title. Higher is better; a label that names the item counts most. */
export function scoreCategory(cat, title, brand) {
  const t = new Set(keywords(title, brand).map(stem));
  const label = new Set(words(cat.label).map(stem));
  const path = new Set(words(cat.path).map(stem));
  let score = 0;
  for (const w of label) if (t.has(w)) score += 3;
  for (const w of path) if (t.has(w) && !label.has(w)) score += 1;
  const phrase = words(cat.label).map(stem).join(' ');
  if (phrase && [...t].join(' ').includes(phrase)) score += 2;
  const gender = lc(title);
  if (gender && path.has(gender)) score += 2;
  if (gender === 'women' && path.has('men')) score -= 1;
  return score + Math.min((cat.breadcrumb?.length ?? 1) * 0.1, 0.5);
}

const round1 = (n) => Math.round(n * 10) / 10;

export function confidenceOf(best, second) {
  if (best.score >= 8 && best.score - (second?.score ?? 0) >= 2) return 'high';
  return best.score >= 4 ? 'medium' : 'low';
}

async function findCategory(client, cache, title, brand) {
  const found = new Map();
  for (const phrase of searchPhrases(title, brand)) {
    if (!cache.search.has(phrase)) cache.search.set(phrase, ((await client.get('/v1/categories/search', { q: phrase, limit: 25 }))?.data ?? []));
    for (const cat of cache.search.get(phrase)) found.set(cat.id, cat);
  }
  return [...found.values()]
    .map((cat) => ({ id: cat.id, path: cat.path, label: cat.label, score: round1(scoreCategory(cat, title, brand)) }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score || a.path.length - b.path.length);
}

async function specificsOf(client, cache, id) {
  if (!cache.aspects.has(id)) {
    const list = (await client.get(`/v1/categories/${encodeURIComponent(id)}/aspects`, { valuesLimit: 5 }))?.data ?? [];
    cache.aspects.set(id, {
      required: list.filter((a) => a.required).map((a) => ({ name: a.name, key: a.key, requiredOn: a.requiredOn ?? [], cardinality: a.cardinality, freeText: Boolean(a.freeText), sampleValues: a.values ?? [] })),
      optionalCount: list.filter((a) => !a.required).length,
    });
  }
  return cache.aspects.get(id);
}

async function* sourceRows(io, options) {
  if (options.datasetId) yield* io.readDataset(options.datasetId);
  yield* options.items;
}

const pick = (row, field, fallbacks = []) => {
  for (const k of [field, ...fallbacks]) {
    const v = k.split('.').reduce((o, p) => (o && typeof o === 'object' ? o[p] : undefined), row);
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
};

export async function run(io) {
  const options = readOptions(io.input);
  if (!options.token) return runDemo(io, DEMO_ROWS, 'rows');
  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: ['listings:read'] });

  const cache = { search: new Map(), aspects: new Map() };
  const counts = { read: 0, matched: 0, no_match: 0, failed: 0 };
  let fatal;
  let index = -1;
  for await (const row of sourceRows(io, options)) {
    if (options.maxItems > 0 && counts.read >= options.maxItems) break;
    index += 1;
    counts.read += 1;
    const title = pick(row, options.titleField, ['title', 'name', 'defaultTitle']);
    const brand = pick(row, options.brandField, ['brand']);
    const out = { index, title: title || null, brand: brand || null, status: 'failed', categoryId: null, categoryPath: null, confidence: null, score: null, alternatives: [], requiredSpecifics: [], optionalSpecificCount: null, error: null };
    try {
      if (!title) throw new FatalRunError(`The row has no text in "${options.titleField}"`);
      const ranked = await findCategory(client, cache, title, brand);
      if (ranked.length === 0) {
        out.status = 'no_match';
        counts.no_match += 1;
      } else {
        const [best, second] = ranked;
        Object.assign(out, {
          status: 'matched', categoryId: best.id, categoryPath: best.path, score: best.score, confidence: confidenceOf(best, second),
          alternatives: ranked.slice(1, 1 + options.alternatives).map(({ id, path, score }) => ({ id, path, score })),
        });
        counts.matched += 1;
        if (options.includeItemSpecifics) {
          try {
            const s = await specificsOf(client, cache, best.id);
            out.requiredSpecifics = s.required;
            out.optionalSpecificCount = s.optionalCount;
          } catch (err) {
            if (isFatalApiError(err)) throw err;
            out.error = `Category found, item specifics unavailable: ${describeError(err)}`;
          }
        }
      }
    } catch (err) {
      if (out.status === 'matched') counts.matched -= 1;
      out.status = 'failed';
      out.error = describeError(err);
      counts.failed += 1;
      if (isFatalApiError(err)) fatal = describeError(err);
    }
    await io.push(out);
    if (fatal) break;
    if (counts.read % 25 === 0) io.status(`Looked up ${counts.read} row(s)...`);
  }
  await io.setValue('SUMMARY', { ...counts, stoppedEarly: fatal ?? null });
  const message = `Looked up ${counts.read} row(s): ${counts.matched} matched, ${counts.no_match} without a match, ${counts.failed} failed${fatal ? `. Stopped early: ${fatal}` : ''}.`;
  return { message, failed: Boolean(fatal) || (counts.read > 0 && counts.failed === counts.read) };
}
