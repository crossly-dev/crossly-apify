import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  candidatePaths,
  firstValue,
  getPath,
  mapItem,
  normalizeCondition,
  parsePrice,
  toImageUrls,
  toStringList,
  toText,
} from '../src/mapping.js';

// Every field POST /v1/inventory accepts (CreateInventoryRequest in https://crossly.net/openapi/seller.json).
const CREATE_INVENTORY_FIELDS = new Set([
  'defaultTitle', 'originalPrice', 'brand', 'size', 'material', 'style', 'pattern', 'department', 'gender',
  'itemType', 'sizeSystem', 'condition', 'color', 'category', 'tags', 'labels', 'sku', 'quantity', 'images',
  'videoUrl', 'notes', 'warehouseLocation', 'storageBin', 'storageNote', 'weightLb', 'weightOz', 'dimensionLIn',
  'dimensionWIn', 'dimensionHIn', 'costBasisCents', 'supplier', 'reorderPoint', 'parLevel', 'preferredSupplier',
]);

test('getPath reads dot paths, array indexes and is case-insensitive', () => {
  const item = { Price: { Amount: 5 }, offers: [{ price: '9.99' }], nothing: null };
  assert.equal(getPath(item, 'price.amount'), 5);
  assert.equal(getPath(item, 'offers.0.price'), '9.99');
  assert.equal(getPath(item, 'offers.1.price'), undefined);
  assert.equal(getPath(item, 'nothing'), undefined);
  assert.equal(getPath(item, 'a.b.c'), undefined);
  assert.equal(getPath(null, 'a'), undefined);
});

test('firstValue skips empty values', () => {
  assert.deepEqual(firstValue({ a: '', b: [], c: 'x' }, ['a', 'b', 'c']), { value: 'x', path: 'c' });
  assert.equal(firstValue({ a: '' }, ['a']), undefined);
});

test('candidatePaths puts the user mapping first, then auto-detection', () => {
  const paths = candidatePaths('title', { title: 'productTitle' });
  assert.equal(paths[0], 'productTitle');
  assert.ok(paths.includes('name'));
  assert.deepEqual(candidatePaths('title', { title: ['a', 'b'] }).slice(0, 2), ['a', 'b']);
});

test('toText handles scalars, objects and arrays', () => {
  assert.equal(toText('  hi '), 'hi');
  assert.equal(toText(12), '12');
  assert.equal(toText({ name: 'Levi' }), 'Levi');
  assert.equal(toText(['', 'x']), 'x');
  assert.equal(toText(''), undefined);
  assert.equal(toText(undefined), undefined);
});

test('parsePrice reads common price formats', () => {
  assert.equal(parsePrice(45), 45);
  assert.equal(parsePrice('$1,299.99'), 1299.99);
  assert.equal(parsePrice('12,50 EUR'), 12.5);
  assert.equal(parsePrice('1.299,00'), 1299);
  assert.equal(parsePrice('1,299'), 1299);
  assert.equal(parsePrice('1,299,000'), 1299000);
  assert.equal(parsePrice('1.299.000'), 1299000);
  assert.equal(parsePrice({ amount: '9.5', currency: 'USD' }), 9.5);
  assert.equal(parsePrice('free'), undefined);
  assert.equal(parsePrice(-3), undefined);
  assert.equal(parsePrice(null), undefined);
});

test('normalizeCondition maps free text to the canonical values', () => {
  assert.equal(normalizeCondition('New with tags'), 'new_with_tags');
  assert.equal(normalizeCondition('NWT'), 'new_with_tags');
  assert.equal(normalizeCondition('New without tags'), 'new_without_tags');
  assert.equal(normalizeCondition('NWOT'), 'new_without_tags');
  assert.equal(normalizeCondition('Brand New'), 'new_without_tags');
  assert.equal(normalizeCondition('Like New'), 'like_new');
  assert.equal(normalizeCondition('Excellent'), 'like_new');
  assert.equal(normalizeCondition('Pre-owned'), 'good_used');
  assert.equal(normalizeCondition('Very Good'), 'good_used');
  assert.equal(normalizeCondition('https://schema.org/UsedCondition'), 'good_used');
  assert.equal(normalizeCondition('https://schema.org/NewCondition'), 'new_without_tags');
  assert.equal(normalizeCondition('Acceptable'), 'fair');
  assert.equal(normalizeCondition('good_used'), 'good_used');
  assert.equal(normalizeCondition('who knows'), undefined);
  assert.equal(normalizeCondition(undefined), undefined);
});

test('toStringList splits strings and de-duplicates', () => {
  assert.deepEqual(toStringList('denim, vintage;denim | 90s'), ['denim', 'vintage', '90s']);
  assert.deepEqual(toStringList([{ name: 'a' }, 'b', '']), ['a', 'b']);
  assert.deepEqual(toStringList(undefined), []);
});

test('toImageUrls keeps https only, fixes protocol-relative URLs, de-duplicates', () => {
  const { urls, rejected } = toImageUrls([
    'https://x.test/a.jpg',
    { url: 'https://x.test/b.jpg' },
    { src: '//x.test/c.jpg' },
    'https://x.test/a.jpg',
    'http://x.test/insecure.jpg',
    'not a url',
  ]);
  assert.deepEqual(urls, ['https://x.test/a.jpg', 'https://x.test/b.jpg', 'https://x.test/c.jpg']);
  assert.equal(rejected, 2);
  assert.deepEqual(toImageUrls('https://x.test/only.jpg').urls, ['https://x.test/only.jpg']);
});

test('mapItem maps a typical scraper item onto createInventory fields only', () => {
  const result = mapItem(
    {
      name: "Levi's 501",
      price: '$45.00',
      sku: 'A1',
      brand: { name: "Levi's" },
      condition: 'Pre-owned',
      images: ['https://x.test/a.jpg', 'http://x.test/b.jpg'],
      description: '<p>Great &amp; clean</p>',
      url: 'https://shop.test/p1',
      tags: 'denim, vintage',
      color: ['indigo'],
    },
    { defaultLabels: ['apify-import'] },
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.body, {
    defaultTitle: "Levi's 501",
    sku: 'A1',
    brand: "Levi's",
    color: ['indigo'],
    condition: 'good_used',
    quantity: 1,
    images: ['https://x.test/a.jpg'],
    tags: ['denim', 'vintage'],
    labels: ['apify-import'],
    originalPrice: 45,
    notes: 'Source: https://shop.test/p1\n\nGreat & clean',
  });
  for (const key of Object.keys(result.body)) assert.ok(CREATE_INVENTORY_FIELDS.has(key), `${key} is not a createInventory field`);
  assert.equal(result.sku, 'A1');
  assert.equal(result.sourceUrl, 'https://shop.test/p1');
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /https/);
});

test('mapItem routes the price by priceTarget', () => {
  assert.equal(mapItem({ title: 't', price: 12.34 }, { priceTarget: 'costBasis' }).body.costBasisCents, 1234);
  assert.equal(mapItem({ title: 't', price: 12.34 }, { priceTarget: 'costBasis' }).body.originalPrice, undefined);
  assert.equal('originalPrice' in mapItem({ title: 't', price: 12.34 }, { priceTarget: 'ignore' }).body, false);
  const bad = mapItem({ title: 't', price: 'ask' });
  assert.equal('originalPrice' in bad.body, false);
  assert.match(bad.warnings[0], /Price/);
});

test('mapItem fails clearly without a title and for non-objects', () => {
  const missing = mapItem({ price: 5, sku: 'S1' });
  assert.equal(missing.ok, false);
  assert.match(missing.error, /No title found/);
  assert.equal(missing.sku, 'S1');
  assert.equal(mapItem('nope').ok, false);
  assert.equal(mapItem([1, 2]).ok, false);
});

test('mapItem enforces Crossly limits', () => {
  const long = mapItem({ title: 'x'.repeat(200) });
  assert.equal(long.body.defaultTitle.length, 140);
  assert.match(long.warnings[0], /Title truncated/);
  const sku = mapItem({ title: 't', sku: 's'.repeat(81) });
  assert.equal(sku.ok, false);
  assert.match(sku.error, /SKU/);
  const notes = mapItem({ title: 't', description: 'd'.repeat(9000) });
  assert.equal(notes.body.notes.length, 8000);
});

test('mapItem applies the SKU prefix, defaults, quantity and the user mapping', () => {
  const r = mapItem(
    { productTitle: 'Thing', code: 77, stock: '3', condition: 'weird' },
    { mapping: { title: 'productTitle', sku: 'code' }, skuPrefix: 'amz-', defaultCondition: 'like_new', defaultTags: ['a'] },
  );
  assert.equal(r.ok, true);
  assert.equal(r.body.defaultTitle, 'Thing');
  assert.equal(r.body.sku, 'amz-77');
  assert.equal(r.body.quantity, 3);
  assert.equal(r.body.condition, 'like_new');
  assert.deepEqual(r.body.tags, ['a']);
  assert.match(r.warnings[0], /not recognised/);
});

test('mapItem uses id as the SKU when there is no sku field, and ignores the description on request', () => {
  const r = mapItem({ title: 't', id: 99, description: 'secret text' }, { descriptionTarget: 'ignore', includeSourceUrlInNotes: false });
  assert.equal(r.body.sku, '99');
  assert.equal('notes' in r.body, false);
});
