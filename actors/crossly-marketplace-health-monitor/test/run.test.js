import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run, toRow } from '../src/run.js';
import { TEST_TOKEN, fakeIo, routeFetch } from '../src/shared/testing.js';

const NOTIFY = 'https://hooks.slack.com/services/T000/B000/SECRETSECRET';
const live = { lastSyncedAt: '2026-12-29T07:00:00Z', lastUsedAt: '2026-12-29T07:30:00Z', authFailureStreak: 0, lastUsedAgo: '1h', lastBrowserPushAgo: '1h' };
const entry = (over) => ({
  platform: 'ebay', platformName: 'eBay', accountId: 'a1', accountSlot: 1, label: null, platformUsername: 'shop1', accountStatus: 'active',
  state: 'healthy', severity: 'ok', audience: 'seller', liveness: live, notes: [],
  summary: 'Crossly has a fresh cookie sync for this account.', action: 'Reinstall the Crossly extension.', browser: { cookieCount: 9 },
  ...over,
});
const report = (accounts) => ({ extension: { online: true }, accounts, generatedAt: '2026-12-29T08:00:00Z' });
const api = (accounts, log) =>
  routeFetch((call) => {
    log?.push(call);
    if (call.path === '/v1/me') return { body: { userId: 'u1', scopes: ['accounts:read'] } };
    if (call.path === '/v1/connection-health') return { body: report(accounts) };
    if (call.url.startsWith('https://hooks.slack.com')) return { body: {} };
    return undefined;
  });

test('without a token it writes demo rows and calls nothing', async () => {
  const io = fakeIo();
  const result = await run(io);
  assert.ok(io.rows.length >= 3);
  assert.equal(io.values.SUMMARY.demo, true);
  assert.match(result.message, /Demo run/);
});

test('maps every state to working, needs attention, not connected or unknown, and never copies diagnosis text', () => {
  assert.equal(toRow(entry({}), 't').state, 'working');
  assert.equal(toRow(entry({ liveness: { ...live, authFailureStreak: 3 } }), 't').state, 'needs_attention');
  assert.equal(toRow(entry({ state: 'signed_out', severity: 'error' }), 't').state, 'needs_attention');
  assert.equal(toRow(entry({ accountStatus: 'needs_reauth' }), 't').state, 'needs_attention');
  for (const s of ['stale', 'no_cookies', 'blank_credential', 'partial_blank', 'anchor_drift']) assert.equal(toRow(entry({ state: s }), 't').state, 'needs_attention', s);
  assert.equal(toRow(entry({ state: 'unknown' }), 't').state, 'unknown');
  assert.equal(toRow(entry({ accountId: null, state: 'unknown', platformUsername: null }), 't').state, 'not_connected');
  assert.equal(toRow(entry({ state: 'disconnected' }), 't').state, 'not_connected');
  assert.equal(toRow(entry({ accountStatus: 'archived' }), 't').state, 'not_connected');
  const text = JSON.stringify([toRow(entry({}), 't'), toRow(entry({ state: 'no_cookies' }), 't'), toRow(entry({ state: 'unknown', accountId: null }), 't')]);
  assert.doesNotMatch(text, /cookie|extension|browser|anchor|session|credential/i);
});

test('reads the report with includeUnconnected, writes one row per account, never shows the token', async () => {
  const calls = [];
  const fetchImpl = api([entry({}), entry({ platform: 'poshmark', platformName: 'Poshmark', state: 'signed_out' }), entry({ platform: 'depop', accountId: null, platformUsername: null, state: 'unknown' })], calls);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl });
  const result = await run(io);
  assert.deepEqual(io.rows.map((r) => r.state), ['working', 'needs_attention', 'not_connected']);
  assert.equal(calls.find((c) => c.path === '/v1/connection-health').query.includeUnconnected, 'true');
  assert.equal(fetchImpl.writes().length, 0);
  assert.deepEqual(io.values.SUMMARY, { accounts: 3, working: 1, needs_attention: 1, not_connected: 1, unknown: 0, notificationSent: false, checkedAt: '2026-12-29T08:00:00Z' });
  assert.match(result.message, /3 account/);
  assert.equal(io.everything().includes(TEST_TOKEN), false);
});

test('includeNotConnected off drops marketplaces with no account', async () => {
  const calls = [];
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, includeNotConnected: false }, fetchImpl: api([entry({}), entry({ accountId: null, state: 'unknown' })], calls) });
  await run(io);
  assert.equal(io.rows.length, 1);
  assert.equal(calls.find((c) => c.path === '/v1/connection-health').query.includeUnconnected, undefined);
});

test('the notification is sent only on a problem, hides the url, and a failing url does not lose the data', async () => {
  const calls = [];
  const bad = api([entry({ state: 'signed_out' })], calls);
  const io = fakeIo({ input: { crosslyToken: TEST_TOKEN, notifyUrl: NOTIFY }, fetchImpl: bad });
  await run(io);
  const posts = calls.filter((c) => c.method === 'POST');
  assert.equal(posts.length, 1);
  assert.match(posts[0].body.text, /1 need attention/);
  assert.equal(io.values.SUMMARY.notificationSent, true);
  assert.equal(io.everything().includes('SECRETSECRET'), false);

  const quietCalls = [];
  const quiet = fakeIo({ input: { crosslyToken: TEST_TOKEN, notifyUrl: NOTIFY }, fetchImpl: api([entry({})], quietCalls) });
  await run(quiet);
  assert.equal(quietCalls.filter((c) => c.method === 'POST').length, 0);

  const failing = routeFetch((call) => {
    if (call.path === '/v1/me') return { body: { scopes: ['*'] } };
    if (call.path === '/v1/connection-health') return { body: report([entry({ state: 'signed_out' })]) };
    return { status: 500, body: {} };
  });
  const io3 = fakeIo({ input: { crosslyToken: TEST_TOKEN, notifyUrl: NOTIFY }, fetchImpl: failing });
  await run(io3);
  assert.equal(io3.rows.length, 1);
  assert.equal(io3.values.SUMMARY.notificationSent, false);
  assert.equal(io3.everything().includes('SECRETSECRET'), false);
});

test('bad input is refused with a message that names the field', async () => {
  await assert.rejects(run(fakeIo({ input: { notifyUrl: 'http://example.com/x' } })), /"notifyUrl" must start with https/);
  await assert.rejects(run(fakeIo({ input: { includeNotConnected: 'yes' } })), /"includeNotConnected" must be true or false/);
});

test('a token without the accounts scope is refused early', async () => {
  const fetchImpl = routeFetch((call) => (call.path === '/v1/me' ? { body: { scopes: ['inventory:read'] } } : undefined));
  await assert.rejects(run(fakeIo({ input: { crosslyToken: TEST_TOKEN }, fetchImpl })), /lacks the "accounts:read" scope/);
});
