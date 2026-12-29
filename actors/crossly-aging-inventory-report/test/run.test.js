import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reportHtml, run, summarize, toRow } from '../src/run.js';
import { TEST_TOKEN, fakeIo, pageOf, routeFetch } from '../src/shared/testing.js';

const me = { body: { userId: 'u1', scopes: ['*'] } };
const NOW = Date.parse('2026-12-29T12:00:00Z');
const daysAgo = (n) => new Date(NOW - n * 86_400_000).toISOString();
const item = (i, days, extra = {}) => ({ id: `id-${i}`, sku: `S${i}`, defaultTitle: `Item <${i}>`, status: 'active', quantityAvailable: 2, firstListedAt: daysAgo(days), createdAt: daysAgo(days + 5), costBasisCents: 1250, labels: [], ...extra });

test('without a token it writes demo rows and a sample report, calling nothing', async () => {
  const io = fakeIo();
  await run(io);
  assert.ok(io.rows.length > 0);
  assert.match(io.values.REPORT, /<h1>/);
  assert.equal(io.values.SUMMARY.demo, true);
});

test('rows: age, cost, bucket, basis', () => {
  const o = { minDays: 90, includeUnlisted: true };
  const r = toRow(item(1, 100), o, NOW);
  assert.equal(r.daysUnsold, 100);
  assert.equal(r.bucket, '90-180');
  assert.equal(r.totalCost, 25);
  assert.equal(toRow(item(2, 10), o, NOW), null);
  assert.equal(toRow(item(3, 200, { quantityAvailable: 0 }), o, NOW), null);
  assert.equal(toRow(item(4, 200, { status: 'archived' }), o, NOW), null);
  const unlisted = toRow(item(5, 0, { firstListedAt: null, acquiredAt: daysAgo(120) }), o, NOW);
  assert.equal(unlisted.daysBasis, 'acquired');
  assert.equal(toRow(item(6, 0, { firstListedAt: null, acquiredAt: daysAgo(120) }), { ...o, includeUnlisted: false }, NOW), null);
  assert.equal(toRow(item(7, 100, { costBasisCents: null }), o, NOW).totalCost, null);
});

test('reads every page, sorts oldest first, writes the report, never shows the token', async () => {
  const all = Array.from({ length: 205 }, (_, i) => item(i, i % 2 ? 400 : 30 + i));
  const fetchImpl = routeFetch((call) => (call.path === '/v1/me' ? me : pageOf(all, call)));
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, minDays: 90 }, fetchImpl });
  const result = await run(io);
  assert.ok(io.rows.length > 100);
  assert.ok(io.rows[0].daysUnsold >= io.rows.at(-1).daysUnsold);
  assert.equal(io.values.SUMMARY.agedItems, io.rows.length);
  assert.match(io.values.REPORT, /Item &lt;1&gt;/);
  assert.equal(io.valueOptions.REPORT.contentType, 'text/html; charset=utf-8');
  assert.equal(fetchImpl.writes().length, 0);
  assert.match(result.message, /unsold for 90\+ days/);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('maxItems stops the read', async () => {
  const all = Array.from({ length: 300 }, (_, i) => item(i, 400));
  const fetchImpl = routeFetch((call) => (call.path === '/v1/me' ? me : pageOf(all, call)));
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, maxItems: 150 }, fetchImpl });
  await run(io);
  assert.equal(io.rows.length, 150);
});

test('summary counts items without cost separately', () => {
  const o = { minDays: 90, includeUnlisted: true };
  const rows = [toRow(item(1, 100), o, NOW), toRow(item(2, 100, { costBasisCents: null }), o, NOW)];
  const s = summarize(rows, 90, 2);
  assert.equal(s.itemsWithoutCost, 1);
  assert.equal(s.costTiedUp, 25);
  assert.match(reportHtml(rows, s), /1 item\(s\) have no cost/);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { minDays: 0 } })), /"minDays" must be a whole number/);
  await assert.rejects(run(fakeIo({ input: { includeUnlisted: 'yes' } })), /"includeUnlisted" must be true or false/);
});

test('a 429 and a 503 are retried', async () => {
  const all = [item(1, 200)];
  let n = 0;
  const fetchImpl = routeFetch((call) => {
    if (call.path === '/v1/me') return me;
    n += 1;
    if (n === 1) return { status: 429, headers: { 'retry-after': '1' }, body: { error: { code: 'rate_limited', message: 'slow' } } };
    if (n === 2) return { status: 503, body: { error: { code: 'unavailable', message: 'x' } } };
    return pageOf(all, call);
  });
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl });
  await run(io);
  assert.equal(io.rows.length, 1);
});
