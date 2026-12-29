import assert from 'node:assert/strict';
import { test } from 'node:test';
import { confidenceOf, keywords, run, scoreCategory, searchPhrases } from '../src/run.js';
import { TEST_TOKEN, fakeIo, routeFetch } from '../src/shared/testing.js';

const CATS = [
  { id: 'c:jacket-w', path: "Women > Coats & Jackets > Jackets", label: 'Jackets', breadcrumb: ['Women', 'Coats & Jackets', 'Jackets'] },
  { id: 'c:jacket-m', path: 'Men > Coats & Jackets > Jackets', label: 'Jackets', breadcrumb: ['Men', 'Coats & Jackets', 'Jackets'] },
  { id: 'c:fleece', path: 'Women > Sweaters > Fleece', label: 'Fleece', breadcrumb: ['Women', 'Sweaters', 'Fleece'] },
  { id: 'c:dog', path: 'Home > Pet care > Dogs > Clothing > Jackets', label: 'Jackets', breadcrumb: ['Home', 'Pet care', 'Dogs', 'Clothing', 'Jackets'] },
  { id: 'c:jeans', path: 'Men > Jeans > Straight leg', label: 'Straight leg', breadcrumb: ['Men', 'Jeans', 'Straight leg'] },
  { id: 'c:jeans2', path: 'Men > Jeans', label: 'Jeans', breadcrumb: ['Men', 'Jeans'] },
];
const ASPECTS = [
  { name: 'Color', key: 'color', required: true, requiredOn: ['eBay'], cardinality: 'SINGLE', freeText: false, values: ['Black', 'Navy'] },
  { name: 'Size', key: 'size', required: true, requiredOn: ['eBay'], cardinality: 'SINGLE', freeText: true, values: [] },
  { name: 'Style', key: 'style', required: false, cardinality: 'SINGLE', freeText: true, values: [] },
];
function api(calls = []) {
  return routeFetch((call) => {
    calls.push(call);
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['listings:read'] } };
    if (call.path === '/v1/categories/search') {
      const q = String(call.query.q).toLowerCase().split(' ');
      return { body: { data: CATS.filter((c) => q.every((w) => `${c.path} ${c.label}`.toLowerCase().includes(w.replace(/s$/, '')))), meta: {} } };
    }
    if (/^\/v1\/categories\/.+\/aspects$/.test(call.path)) return { body: { data: ASPECTS } };
    return undefined;
  });
}
const input = (items, extra = {}) => ({ crosslyToken: TEST_TOKEN, items, ...extra });

test('without a token it writes demo rows and calls nothing', async () => {
  const io = fakeIo();
  const result = await run(io);
  assert.ok(io.rows.length >= 2);
  assert.equal(io.values.SUMMARY.demo, true);
  assert.match(result.message, /Demo run/);
});

test('keywords drop the brand, sizes, numbers and filler; phrases start from the end of the title', () => {
  assert.deepEqual(keywords("Patagonia Better Sweater Fleece Jacket, Women's M, Navy NWT", 'Patagonia'), ['better', 'sweater', 'fleece', 'jacket', 'navy']);
  assert.deepEqual(searchPhrases('Nike Air Max 90 Running Shoes', 'Nike'), ['max running shoes', 'air max running', 'running shoes', 'max running', 'shoes', 'running']);
  assert.ok(searchPhrases('Levi\'s 501 Jeans', "Levi's").includes('jeans'));
  assert.ok(searchPhrases('x').length === 0);
});

test('scoring prefers the label that names the item, the right department, and a more specific path', () => {
  const t = "Patagonia Fleece Jacket, Women's M";
  const score = (id) => scoreCategory(CATS.find((c) => c.id === id), t, 'Patagonia');
  assert.ok(score('c:jacket-w') > score('c:jacket-m'));
  assert.ok(score('c:jacket-w') > score('c:dog') - 1);
  assert.equal(confidenceOf({ score: 9 }, { score: 5 }), 'high');
  assert.equal(confidenceOf({ score: 9 }, { score: 8 }), 'medium');
  assert.equal(confidenceOf({ score: 1 }, undefined), 'low');
});

test('finds the category, its alternatives and required specifics; reads nothing but GET; hides the token', async () => {
  const calls = [];
  const fetchImpl = api(calls);
  const io = fakeIo({ input: input([{ title: "Patagonia Better Sweater Fleece Jacket, Women's M, Navy", brand: 'Patagonia' }]), fetchImpl });
  const result = await run(io);
  assert.equal(fetchImpl.writes().length, 0);
  const row = io.rows[0];
  assert.equal(row.status, 'matched');
  assert.equal(row.categoryId, 'c:jacket-w');
  assert.equal(row.alternatives.length, 2);
  assert.deepEqual(row.requiredSpecifics.map((s) => s.name), ['Color', 'Size']);
  assert.equal(row.optionalSpecificCount, 1);
  assert.deepEqual(row.requiredSpecifics[0].sampleValues, ['Black', 'Navy']);
  assert.equal(calls.find((c) => c.path.endsWith('/aspects')).query.valuesLimit, '5');
  assert.match(result.message, /1 matched/);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('rows without a match or without a title are reported; includeItemSpecifics off skips aspects; alternatives 0', async () => {
  const calls = [];
  const io = fakeIo({
    input: input([{ title: 'Zzzz Qqqq' }, { name: 'Straight leg jeans' }, { brand: 'x' }], { includeItemSpecifics: false, alternatives: 0 }),
    fetchImpl: api(calls),
  });
  const result = await run(io);
  assert.deepEqual(io.rows.map((r) => r.status), ['no_match', 'matched', 'failed']);
  assert.match(io.rows[2].error, /no text in "title"/);
  assert.deepEqual(io.rows[1].alternatives, []);
  assert.equal(calls.some((c) => c.path.endsWith('/aspects')), false);
  assert.equal(result.failed, false);
});

test('caches searches and specifics across rows, reads dataset rows, and maxItems stops the run', async () => {
  const calls = [];
  const rows = Array.from({ length: 5 }, (_, i) => ({ product: { name: `Fleece Jacket ${i}` }, brand: 'B' }));
  const io = fakeIo({ input: input([], { datasetId: 'src', titleField: 'product.name', maxItems: 4 }), fetchImpl: api(calls), datasets: { src: rows } });
  await run(io);
  assert.equal(io.rows.length, 4);
  assert.equal(calls.filter((c) => c.path.endsWith('/aspects')).length, 1);
  const searches = calls.filter((c) => c.path === '/v1/categories/search').map((c) => c.query.q);
  assert.equal(new Set(searches).size, searches.length);
});

test('a row failing on a server error is reported and the run goes on; a 403 stops the run', async () => {
  let n = 0;
  const flaky = routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { scopes: ['*'] } };
    if (call.path === '/v1/categories/search') return ++n === 1 ? { status: 400, body: { error: { code: 'validation_error', message: 'bad q' } } } : { body: { data: CATS } };
    return { body: { data: [] } };
  });
  const io = fakeIo({ input: input([{ title: 'First jacket' }, { title: 'Second jacket' }]), fetchImpl: flaky });
  await run(io);
  assert.deepEqual(io.rows.map((r) => r.status), ['failed', 'matched']);
  assert.match(io.rows[0].error, /bad q/);

  const denied = routeFetch((call) => (call.path === '/v1/me' ? { body: { scopes: ['*'] } } : { status: 403, body: { error: { code: 'insufficient_scope', message: 'no' } } }));
  const io2 = fakeIo({ input: input([{ title: 'A jacket' }, { title: 'B jacket' }]), fetchImpl: denied });
  const result = await run(io2);
  assert.equal(io2.rows.length, 1);
  assert.equal(result.failed, true);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { crosslyToken: TEST_TOKEN } })), /Nothing to look up/);
  await assert.rejects(run(fakeIo({ input: input([{ title: 'a' }], { alternatives: 9 }) })), /"alternatives" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: input('nope') })), /"items" must be a JSON array/);
  await assert.rejects(run(fakeIo({ input: input([{ title: 'a' }], { includeItemSpecifics: 'yes' }) })), /"includeItemSpecifics" must be true or false/);
});
