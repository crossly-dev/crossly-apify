import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CrosslyError } from '../client.js';
import { centsToAmount, escapeHtml, minus, money, toNumber } from '../format.js';
import {
  FatalRunError, checkToken, describeError, hasScope, readBool, readDate, readEnum, readInt, readNotifyUrl,
  readSince, readStringList, readToken,
} from '../input.js';
import { notificationBody, sendNotification } from '../notify.js';
import { clientFor, runDemo } from '../runtime.js';
import { TEST_TOKEN, fakeFetch, fakeIo } from '../testing.js';
import { applyChanges, readWriteOptions, summarizeChanges } from '../writes.js';

test('input readers default, trim and refuse bad values with a message naming the field', () => {
  assert.equal(readToken({ crosslyToken: ' t ' }), 't');
  assert.equal(readToken({}), '');
  assert.throws(() => readToken({}, { required: true }), /Missing Crossly token/);
  assert.equal(readInt({}, 'n', { fallback: 5 }), 5);
  assert.throws(() => readInt({ n: 1.5 }, 'n'), /"n" must be a whole number/);
  assert.throws(() => readInt({ n: 99 }, 'n', { min: 1, max: 10 }), /between 1 and 10/);
  assert.equal(readEnum({ m: 'a' }, 'm', ['a', 'b'], 'b'), 'a');
  assert.throws(() => readEnum({ m: 'z' }, 'm', ['a', 'b']), /Unknown m "z"/);
  assert.equal(readBool({}, 'x', true), true);
  assert.throws(() => readBool({ x: 'yes' }, 'x'), /true or false/);
  assert.deepEqual(readStringList({ l: [' a ', 'a', '', 'b'] }, 'l'), ['a', 'b']);
  assert.deepEqual(readStringList({ l: 'a, b' }, 'l'), ['a', 'b']);
  assert.equal(readDate({ d: '2026-12-01' }, 'd'), '2026-12-01T00:00:00.000Z');
  assert.throws(() => readDate({ d: 'yesterday' }, 'd'), /must be a date/);
  const now = Date.parse('2026-12-29T00:00:00Z');
  assert.equal(readSince({ daysBack: 7 }, { now }), '2026-12-22T00:00:00.000Z');
  assert.equal(readSince({ daysBack: 7, since: '2026-01-01' }, { now }), '2026-01-01T00:00:00.000Z');
  assert.equal(readSince({}, { now }), undefined);
  assert.equal(readNotifyUrl({ notifyUrl: 'https://hooks.slack.com/services/T/B/x' }), 'https://hooks.slack.com/services/T/B/x');
  assert.throws(() => readNotifyUrl({ notifyUrl: 'http://example.com' }), /https/);
  assert.throws(() => readNotifyUrl({ notifyUrl: 'nope' }), FatalRunError);
});

test('hasScope: star, exact, and write covers read of the same domain only', () => {
  assert.ok(hasScope(['*'], 'orders:read'));
  assert.ok(hasScope(['orders:write'], 'orders:read'));
  assert.equal(hasScope(['orders:read'], 'orders:write'), false);
  assert.equal(hasScope(['inventory:write'], 'orders:read'), false);
});

test('checkToken rejects a bad token and a token without the needed scope', async () => {
  const bad = { getMe: async () => { throw new CrosslyError('nope', { status: 401, code: 'invalid_token' }); } };
  await assert.rejects(checkToken(bad), /rejected the token/);
  const reader = { getMe: async () => ({ userId: 'u', scopes: ['orders:read'] }) };
  assert.equal((await checkToken(reader, { allOf: ['orders:read'] })).userId, 'u');
  await assert.rejects(checkToken(reader, { allOf: ['orders:read', 'sales:read'] }), /lacks the "sales:read" scope/);
  await assert.rejects(checkToken(reader, { anyOf: ['inbox:read', 'messages:read'] }), /one of these scopes/);
});

test('describeError names the code, the scope wanted and the correlation id', () => {
  const err = new CrosslyError('Missing scope', { status: 403, code: 'insufficient_scope', required: 'inbox:read', correlationId: 'c1' });
  assert.equal(describeError(err), 'insufficient_scope (HTTP 403): Missing scope; needs scope inbox:read; correlationId c1');
  assert.equal(describeError(new Error('plain')), 'plain');
});

test('format helpers', () => {
  assert.equal(toNumber('12.50'), 12.5);
  assert.equal(toNumber(''), null);
  assert.equal(centsToAmount(1250), 12.5);
  assert.equal(minus('20.00', '2.5', null, 1), 16.5);
  assert.equal(minus(null, 1), null);
  assert.equal(money(1234.5), '1,234.50');
  assert.equal(escapeHtml('<a href="x">&</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
});

test('readWriteOptions: dry run by default, a live run needs dryRun false AND confirmChanges true', () => {
  assert.deepEqual(readWriteOptions({}), { dryRun: true, live: false, maxChanges: 25, allowDelete: false });
  assert.equal(readWriteOptions({ confirmChanges: true }).live, false); // dry run still on
  assert.throws(() => readWriteOptions({ dryRun: false }), /"Confirm changes" is not ticked/);
  assert.throws(() => readWriteOptions({ dryRun: false, confirmChanges: 'true' }), /true or false/);
  assert.equal(readWriteOptions({ dryRun: false, confirmChanges: true }).live, true);
  assert.throws(() => readWriteOptions({ maxChanges: 0 }), /maxChanges/);
  assert.throws(() => readWriteOptions({ maxChanges: 5000 }), /between 1 and 1000/);
});

const change = (id, extra = {}) => ({ action: 'set_quantity', targetType: 'inventory_item', targetId: id, before: 1, after: 2, ...extra });

async function apply(changes, options, scope = 'run-1') {
  const rows = [];
  const result = await applyChanges({ changes, options: { live: false, maxChanges: 25, allowDelete: false, ...options }, push: async (r) => void rows.push(r), scope });
  return { rows, ...result };
}

test('applyChanges in a dry run calls nothing and reports would_change', async () => {
  let calls = 0;
  const { rows, counts } = await apply([change('a', { apply: async () => { calls += 1; } }), change('b', { noop: true }), change('c', { error: 'SKU not found' })]);
  assert.equal(calls, 0);
  assert.deepEqual(rows.map((r) => r.result), ['would_change', 'unchanged', 'failed']);
  assert.deepEqual(counts, { read: 3, changed: 0, would_change: 1, unchanged: 1, skipped: 0, failed: 1 });
  assert.deepEqual({ before: rows[0].before, after: rows[0].after, targetId: rows[0].targetId }, { before: 1, after: 2, targetId: 'a' });
  assert.match(summarizeChanges(counts, { live: false }), /^Dry run: 1 would change.*Nothing was changed$/);
});

test('applyChanges live: a run-scoped idempotency key per change, a cap, and deletions only with their flag', async () => {
  const keys = [];
  const mk = (id, extra) => change(id, { apply: async (key) => void keys.push(key), ...extra });
  const { rows, counts } = await apply([mk('a'), mk('b'), mk('c'), mk('d', { destructive: true })], { live: true, maxChanges: 2 });
  assert.deepEqual(rows.map((r) => r.result), ['changed', 'changed', 'skipped', 'skipped']);
  assert.match(rows[2].note, /limit of 2 changes/);
  assert.match(rows[3].note, /Allow deletions/);
  assert.equal(keys.length, 2);
  assert.notEqual(keys[0], keys[1]);
  assert.match(keys[0], /^crossly-apify-[0-9a-f]{40}$/);
  assert.equal(counts.changed, 2);

  const other = [];
  await apply([change('a', { apply: async (key) => void other.push(key) })], { live: true }, 'run-2');
  assert.notEqual(other[0], keys[0]); // a later run is not swallowed by the earlier run's key

  const allowed = await apply([mk('d', { destructive: true })], { live: true, allowDelete: true });
  assert.equal(allowed.rows[0].result, 'changed');
});

test('applyChanges reports a failed write and stops on an error that would repeat', async () => {
  const boom = (err) => change('x', { apply: async () => { throw err; } });
  const ok = change('y', { apply: async () => ({ note: 'done' }) });
  const soft = await apply([boom(new CrosslyError('bad', { status: 400, code: 'validation_error' })), ok], { live: true });
  assert.deepEqual(soft.rows.map((r) => r.result), ['failed', 'changed']);
  assert.equal(soft.fatal, undefined);
  const hard = await apply([boom(new CrosslyError('no', { status: 403, code: 'insufficient_scope', required: 'inventory:write' })), ok], { live: true });
  assert.deepEqual(hard.rows.map((r) => r.result), ['failed']);
  assert.match(hard.fatal, /needs scope inventory:write/);
});

test('notifications: body per destination, https POST, and the URL never appears in the result', async () => {
  assert.deepEqual(notificationBody('https://hooks.slack.com/services/x', { text: 'hi', data: {} }), { text: 'hi' });
  assert.deepEqual(notificationBody('https://discord.com/api/webhooks/1/x', { text: 'hi' }), { content: 'hi' });
  assert.equal(notificationBody('https://example.com/hook', { text: 'hi', data: { n: 1 } }).data.n, 1);
  const url = 'https://example.com/hook/SECRET_PATH';
  const f = fakeFetch({ status: 200, body: {} }, { status: 500, body: {} }, new TypeError(`fetch failed for ${url}`));
  assert.deepEqual(await sendNotification({ url, text: 'hi', fetchImpl: f }), { sent: true, status: 200 });
  assert.equal(f.calls[0].method, 'POST');
  const refused = await sendNotification({ url, text: 'hi', fetchImpl: f });
  const failed = await sendNotification({ url, text: 'hi', fetchImpl: f });
  assert.equal(refused.sent, false);
  assert.equal(failed.sent, false);
  assert.equal(JSON.stringify([refused, failed]).includes('SECRET_PATH'), false);
  assert.deepEqual(await sendNotification({ url: '', text: 'hi', fetchImpl: f }), { sent: false });
});

test('runDemo writes sample rows without touching the network; clientFor reports waits, never the token', async () => {
  const io = fakeIo();
  const result = await runDemo(io, [{ a: 1 }, { a: 2 }], 'inventory items');
  assert.equal(io.rows.length, 2);
  assert.deepEqual(io.values.SUMMARY, { demo: true, rows: 2 });
  assert.match(result.message, /Demo run without a token: wrote 2 sample inventory items/);

  const limited = fakeIo({
    fetchImpl: fakeFetch({ status: 429, headers: { 'Retry-After': '1' }, body: { error: { code: 'rate_limited', message: 'x' } } }, { body: { userId: 'u' } }),
  });
  await clientFor(limited, TEST_TOKEN).getMe();
  assert.match(limited.statuses[0], /HTTP 429/);
  assert.equal(limited.everything().includes(TEST_TOKEN), false);
});
