// Crossly Marketplace Health Monitor: the state of each marketplace account, as working, needs attention or not
// connected. It reports STATE only, never how an account is linked.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET /v1/me                getMe             token and scope check
//   GET /v1/connection-health getConnectionHealth  one entry per account (scope accounts:read); includeUnconnected=true
//                                                also lists the marketplaces that have no account yet
//
// The API's own "summary", "action", "browser" and "anchors" texts are deliberately NOT copied: they describe how
// an account is linked. Only the account's identity, a neutral state, and timestamps are written.
import { checkToken, readBool, readNotifyUrl, readToken } from './shared/input.js';
import { sendNotification } from './shared/notify.js';
import { clientFor, runDemo } from './shared/runtime.js';

export const STATES = ['working', 'needs_attention', 'not_connected', 'unknown'];

export const DEMO_ROWS = [
  { platform: 'ebay', platformName: 'eBay', account: 'demo-seller', accountSlot: 1, state: 'working', reason: 'The account is working.', suggestion: null, lastSyncedAt: '2026-12-29T07:55:00.000Z', lastUsedAt: '2026-12-29T07:58:00.000Z', recentFailures: 0, checkedAt: '2026-12-29T08:00:00.000Z' },
  { platform: 'poshmark', platformName: 'Poshmark', account: 'demo-closet', accountSlot: 1, state: 'needs_attention', reason: 'The account is signed out.', suggestion: 'Open Crossly, go to Settings > Platforms and reconnect it.', lastSyncedAt: '2026-12-26T10:12:00.000Z', lastUsedAt: '2026-12-26T10:12:00.000Z', recentFailures: 4, checkedAt: '2026-12-29T08:00:00.000Z' },
  { platform: 'depop', platformName: 'Depop', account: null, accountSlot: null, state: 'not_connected', reason: 'No account is connected for this marketplace.', suggestion: null, lastSyncedAt: null, lastUsedAt: null, recentFailures: 0, checkedAt: '2026-12-29T08:00:00.000Z' },
];

export function readOptions(input) {
  return {
    token: readToken(input),
    includeNotConnected: readBool(input, 'includeNotConnected', true),
    notifyUrl: readNotifyUrl(input, 'notifyUrl'),
    notifyOnlyOnProblems: readBool(input, 'notifyOnlyOnProblems', true),
  };
}

const RECONNECT = 'Open Crossly, go to Settings > Platforms and reconnect the account.';

/** One API account entry -> one row. Only state, identity and timestamps: never the API's diagnosis texts. */
export function toRow(entry, checkedAt) {
  const live = entry.liveness ?? {};
  const failures = Number(live.authFailureStreak) || 0;
  const linked = Boolean(entry.accountId);
  let state;
  let reason;
  let suggestion = null;
  if (!linked || entry.state === 'disconnected' || entry.accountStatus === 'archived') {
    state = 'not_connected';
    reason = entry.accountStatus === 'archived' ? 'The account is archived in Crossly.' : 'No account is connected for this marketplace.';
  } else if (entry.accountStatus === 'needs_reauth' || entry.state === 'signed_out') {
    state = 'needs_attention';
    reason = 'The account is signed out.';
    suggestion = RECONNECT;
  } else if (entry.state === 'healthy') {
    if (failures >= 3) {
      state = 'needs_attention';
      reason = `${failures} recent sign-in failures in a row.`;
      suggestion = RECONNECT;
    } else {
      state = 'working';
      reason = 'The account is working.';
    }
  } else if (entry.state === 'unknown' || entry.state === 'unmonitored') {
    state = 'unknown';
    reason = 'Crossly has not checked this account yet.';
  } else {
    state = 'needs_attention';
    reason = 'The account needs to be reconnected.';
    suggestion = RECONNECT;
  }
  return {
    platform: entry.platform ?? null,
    platformName: entry.platformName ?? entry.platform ?? null,
    account: entry.platformUsername ?? entry.label ?? null,
    accountSlot: entry.accountSlot ?? null,
    state,
    reason,
    suggestion,
    lastSyncedAt: live.lastSyncedAt ?? null,
    lastUsedAt: live.lastUsedAt ?? null,
    recentFailures: failures,
    checkedAt,
  };
}

export const countStates = (rows) => Object.fromEntries(STATES.map((s) => [s, rows.filter((r) => r.state === s).length]));

export function notificationText(counts, rows) {
  const bad = rows.filter((r) => r.state === 'needs_attention').map((r) => `${r.platformName}${r.account ? ` (${r.account})` : ''}`);
  const head = `Crossly marketplace health: ${counts.working} working, ${counts.needs_attention} need attention, ${counts.not_connected} not connected.`;
  return bad.length ? `${head} Needs attention: ${bad.join(', ')}.` : head;
}

export async function run(io) {
  const options = readOptions(io.input);
  if (!options.token) return runDemo(io, DEMO_ROWS, 'accounts');

  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: ['accounts:read'] });
  const data = await client.get('/v1/connection-health', { includeUnconnected: options.includeNotConnected ? 'true' : undefined });
  const checkedAt = data?.generatedAt ?? new Date(io.now()).toISOString();
  const rows = (data?.accounts ?? []).map((a) => toRow(a, checkedAt)).filter((r) => options.includeNotConnected || r.state !== 'not_connected');
  for (const row of rows) await io.push(row);

  const counts = countStates(rows);
  const text = notificationText(counts, rows);
  let notification = { sent: false };
  if (options.notifyUrl && (counts.needs_attention > 0 || !options.notifyOnlyOnProblems)) {
    notification = await sendNotification({ url: options.notifyUrl, text, data: counts, fetchImpl: io.fetchImpl });
    if (!notification.sent && notification.error) io.log.warning(notification.error);
  }
  await io.setValue('SUMMARY', { accounts: rows.length, ...counts, notificationSent: notification.sent, checkedAt });
  return { message: `${rows.length} account(s): ${counts.working} working, ${counts.needs_attention} need attention, ${counts.not_connected} not connected${notification.sent ? '. Notification sent' : ''}.` };
}
