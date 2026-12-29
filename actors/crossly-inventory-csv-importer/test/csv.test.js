import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildItem, detectMapping, normalizeCondition, parseCsv, parseMoney } from '../src/csv.js';

test('parseCsv: quotes, embedded delimiters and newlines, BOM, CRLF, detected delimiter', () => {
  const t = parseCsv('﻿title;sku\r\n"A; ""big"" one";S1\r\n"two\nlines";S2\r\n\r\n');
  assert.deepEqual(t.headers, ['title', 'sku']);
  assert.deepEqual(t.rows, [['A; "big" one', 'S1'], ['two\nlines', 'S2']]);
  assert.deepEqual(parseCsv('a\tb\n1\t2').rows, [['1', '2']]);
  assert.deepEqual(parseCsv('a|b\n1|2').headers, ['a', 'b']);
  assert.deepEqual(parseCsv('a,b;c\n1,2;3', { delimiter: ';' }).headers, ['a,b', 'c']);
  assert.throws(() => parseCsv('   '), /empty/);
});

test('parseMoney handles symbols and both decimal styles', () => {
  assert.equal(parseMoney('$1,299.50'), 1299.5);
  assert.equal(parseMoney('1.299,50 EUR'), 1299.5);
  assert.equal(parseMoney('12,50'), 12.5);
  assert.equal(parseMoney('1,299'), 1299);
  assert.equal(parseMoney('abc'), null);
});

test('normalizeCondition', () => {
  assert.equal(normalizeCondition('New with tags'), 'new_with_tags');
  assert.equal(normalizeCondition('NWOT'), 'new_without_tags');
  assert.equal(normalizeCondition('like_new'), 'like_new');
  assert.equal(normalizeCondition('Pre-owned'), 'good_used');
  assert.equal(normalizeCondition('???'), undefined);
});

test('detectMapping prefers explicit names and does not reuse a column', () => {
  const h = ['Name', 'Code', 'Paid', 'Description'];
  const m = detectMapping(h, { cost: 'paid' });
  assert.deepEqual([m.title, m.sku, m.cost], [0, 1, 2]);
});

test('buildItem validates lengths and values', () => {
  const m = { title: 0, sku: 1, images: 2 };
  assert.match(buildItem(['x'.repeat(141), ''], [], m).error, /140/);
  assert.match(buildItem(['t', 'x'.repeat(81)], [], m).error, /SKU/);
  assert.match(buildItem(['t', '', 'http://a/b.png'], [], m).error, /https/);
  assert.deepEqual(buildItem(['t', 's', 'https://a/b.png|https://a/c.png'], [], m).body.images.length, 2);
  assert.match(buildItem(['t', 'weird'], [], { title: 0, condition: 1 }).error, /not recognised/);
});
