// Crossly Listing Health Monitor: listings that need attention and publish tasks that failed -> dataset,
// with an optional notification to a URL the user supplies. Made to run on a schedule.
// Read only on Crossly. Crossly operations used (https://crossly.net/openapi/seller.json):
//   GET /v1/me                       getMe                    token and scope check
//   GET /v1/listings/issues          listListingIssues        page, limit, type            most severe first
//   GET /v1/listings/publish-tasks   listListingPublishTasks  state=failed, order=failedAt, failedSince, platform, cursor
import { toNumber } from './shared/format.js';
import { checkToken, readBool, readEnum, readInt, readNotifyUrl, readString, readStringList, readToken } from './shared/input.js';
import { sendNotification } from './shared/notify.js';
import { clientFor, runDemo } from './shared/runtime.js';

// The issue types GET /v1/listings/issues documents.
export const ISSUE_TYPES = [
  'sold_but_live', 'partially_delisted', 'qty_mismatch', 'price_drift', 'missing_sku', 'publish_failed', 'stale_sync',
  'unlinked_live', 'platform_hidden', 'ebay_multi_variation',
];

export function readOptions(input) {
  const issueTypes = readStringList(input, 'issueTypes');
  for (const t of issueTypes) readEnum({ issueTypes: t }, 'issueTypes', ISSUE_TYPES);
  return {
    token: readToken(input),
    includeIssues: readBool(input, 'includeIssues', true),
    includeFailedPublishes: readBool(input, 'includeFailedPublishes', true),
    issueTypes,
    failedWithinHours: readInt(input, 'failedWithinHours', { fallback: 24, min: 1, max: 720 }),
    platform: readString(input, 'platform', { maxLength: 40 }),
    maxItems: readInt(input, 'maxItems', { fallback: 200, min: 1, max: 5000 }),
    notifyUrl: readNotifyUrl(input),
    notifyWhen: readEnum(input, 'notifyWhen', ['found', 'always'], 'found'),
  };
}

const ROW = {
  kind: null, id: null, type: null, severity: null, platform: null, listingId: null, title: null, reason: null, suggestedFix: null,
  detail: null, listedQuantity: null, expectedQuantity: null, listedPrice: null, suggestedPrice: null, currency: null, since: null,
  marketplaceUrl: null, dashboardUrl: null,
};
// The listing's page in the seller dashboard, as the API documents dashboardUrl.
const dashboardUrl = (listingId) => (listingId ? `https://crossly.net/listings/${listingId}/edit` : null);

export const issueRow = (i) => ({
  ...ROW,
  kind: 'issue',
  id: i.key,
  type: i.type ?? null,
  severity: i.severity ?? null,
  platform: i.platform ?? null,
  listingId: i.listingId ?? null,
  title: i.listingTitle ?? null,
  reason: i.reason ?? null,
  suggestedFix: i.fix?.label ?? null,
  listedQuantity: toNumber(i.listedQuantity),
  expectedQuantity: toNumber(i.expectedQuantity),
  listedPrice: toNumber(i.listedPrice),
  suggestedPrice: toNumber(i.suggestedPrice),
  currency: i.currency ?? null,
  since: i.since ?? null,
  marketplaceUrl: i.platformListingUrl ?? null,
  dashboardUrl: dashboardUrl(i.listingId),
});

export const failedPublishRow = (t) => ({
  ...ROW,
  kind: 'failed_publish',
  id: t.id,
  type: t.verb ?? null,
  severity: 'error',
  platform: t.platform ?? null,
  listingId: t.listingId ?? null,
  title: t.title ?? null,
  reason: t.failure?.headline ?? t.failure?.reason ?? 'The publish task failed',
  suggestedFix: t.failure?.advice ?? null,
  detail: [t.failure?.reason, t.failure?.message].filter(Boolean).join(': ') || null,
  since: t.failedAt ?? t.startedAt ?? null,
  dashboardUrl: dashboardUrl(t.listingId),
});

export const DEMO_ROWS = [
  issueRow({ key: 'demo-issue-0001', type: 'sold_but_live', severity: 'high', listingId: 'demo-listing-0001', listingTitle: "Levi's 501 Original Fit Jeans 32x32 (sample data)", platform: 'depop', reason: 'This item sold but one marketplace copy is still live', fix: { verb: 'delist', label: 'Delist the remaining copy' }, since: '2026-12-29T08:00:00.000Z', platformListingUrl: 'https://example.com/products/demo-lv-501' }),
  issueRow({ key: 'demo-issue-0002', type: 'qty_mismatch', severity: 'medium', listingId: 'demo-listing-0002', listingTitle: 'Wool Crewneck Sweater M (sample data)', platform: 'ebay', reason: 'The quantity on the marketplace differs from your stock', fix: { verb: 'push_quantity', label: 'Push the right quantity' }, listedQuantity: 3, expectedQuantity: 1, since: '2026-12-28T17:20:00.000Z' }),
  failedPublishRow({ id: 'demo-task-0001', verb: 'crosspost', platform: 'ebay', listingId: 'demo-listing-0003', title: 'Leather Belt 34 (sample data)', failure: { headline: 'The marketplace needs more details', advice: 'Add the missing item specifics and retry', message: 'Brand is required', reason: 'invalid_details' }, failedAt: '2026-12-29T10:05:00.000Z' }),
];

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function notificationText(rows, { maxLines = 10 } = {}) {
  const issues = rows.filter((r) => r.kind === 'issue').length;
  const failed = rows.length - issues;
  const head = rows.length
    ? `Crossly: ${[issues ? plural(issues, 'listing issue', 'listing issues') : null, failed ? plural(failed, 'failed publish', 'failed publishes') : null].filter(Boolean).join(' and ')} need attention`
    : 'Crossly: no listing issues and no failed publishes';
  const lines = rows.slice(0, maxLines).map((r) => `- ${r.title ?? 'A listing'} (${r.platform ?? 'unknown'}): ${r.reason}${r.suggestedFix ? `. ${r.suggestedFix}` : ''}`);
  if (rows.length > maxLines) lines.push(`- and ${rows.length - maxLines} more`);
  return [head, ...lines].join('\n');
}

export async function run(io) {
  const options = readOptions(io.input);
  if (!options.token) {
    if (options.notifyUrl) io.log.warning('The notification URL is not used in a demo run.');
    return runDemo(io, DEMO_ROWS, 'issue and failed-publish rows');
  }

  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: ['listings:read'] });
  const now = io.now();
  const rows = [];

  if (options.includeIssues) {
    // One type can be asked of the API; several are filtered here.
    const query = { type: options.issueTypes.length === 1 ? options.issueTypes[0] : undefined };
    for await (const issue of client.paginate('/v1/listings/issues', { query })) {
      if (options.issueTypes.length > 1 && !options.issueTypes.includes(issue.type)) continue;
      if (options.platform && issue.platform !== options.platform) continue;
      rows.push(issueRow(issue));
      if (rows.length >= options.maxItems) break;
    }
  }
  if (options.includeFailedPublishes && rows.length < options.maxItems) {
    const query = {
      state: 'failed',
      order: 'failedAt',
      failedSince: new Date(now - options.failedWithinHours * 3_600_000).toISOString(),
      platform: options.platform,
    };
    for await (const task of client.paginateCursor('/v1/listings/publish-tasks', { query, maxItems: options.maxItems - rows.length })) {
      rows.push(failedPublishRow(task));
    }
  }
  for (const row of rows) await io.push(row);

  const byType = {};
  for (const r of rows) byType[`${r.kind}:${r.type ?? 'unknown'}`] = (byType[`${r.kind}:${r.type ?? 'unknown'}`] ?? 0) + 1;
  const found = { issues: rows.filter((r) => r.kind === 'issue').length, failedPublishes: rows.filter((r) => r.kind === 'failed_publish').length };
  let notification = { sent: false };
  if (options.notifyUrl && (rows.length > 0 || options.notifyWhen === 'always')) {
    notification = await sendNotification({ url: options.notifyUrl, text: notificationText(rows), data: { found, byType, items: rows.slice(0, 50) }, fetchImpl: io.fetchImpl });
    if (!notification.sent) io.log.warning(`The notification was not delivered: ${notification.error}`);
  }
  await io.setValue('SUMMARY', { found, byType, notification, checkedAt: new Date(now).toISOString() });

  const note = options.notifyUrl ? (notification.sent ? ' Notification sent.' : rows.length || options.notifyWhen === 'always' ? ' The notification could not be delivered.' : '') : '';
  return { message: `${plural(found.issues, 'listing issue', 'listing issues')} and ${plural(found.failedPublishes, 'failed publish', 'failed publishes')} in the last ${options.failedWithinHours} h.${note}` };
}
