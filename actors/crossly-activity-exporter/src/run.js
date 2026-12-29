// Crossly Activity Exporter: the account's activity log for a date range, as dataset rows.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET /v1/me          getMe          token and scope check
//   GET /v1/action-log  listActionLog  events newest first, filtered by since / until / area / status / platform,
//                                      paged with pagination.nextCursor, up to 200 per page (scope activity:read)
// Only the plain-language fields of an event are written (when, area, action, outcome, title, sentence, who, what it
// was about, the failure headline). The raw `detail`, `debug` and `metadata` objects are not copied.
import { FatalRunError, checkToken, readDate, readEnum, readInt, readString, readToken } from './shared/input.js';
import { clientFor, runDemo } from './shared/runtime.js';

const AREAS = ['all', 'listings', 'inventory', 'orders', 'shipping', 'messages', 'automations', 'connections', 'settings', 'billing', 'account', 'emails'];
const STATUSES = ['any', 'success', 'failure', 'partial', 'pending', 'skipped'];
const PAGE = 200;

export const DEMO_ROWS = [
  { id: 'demo-0001', at: '2026-12-29T02:43:46.004Z', area: 'inventory', action: 'inventory.create', status: 'success', title: 'Added to inventory', sentence: 'Added Zapier test item to inventory', platform: null, account: null, targetType: 'inventory_item', targetId: '4aaa730c-21d8-4e6e-a168-b85e61d52408', by: 'You', source: 'api', failure: null, errorMessage: null },
  { id: 'demo-0002', at: '2026-12-28T18:20:11.000Z', area: 'listings', action: 'listing.delist', status: 'failure', title: 'Delist failed', sentence: 'Could not delist Levi\'s 501 Jeans', platform: 'ebay', account: 'demo-seller', targetType: 'listing', targetId: '8a1d2e3f-4a5b-6c7d-8e9f-0a1b2c3d4e5f', by: 'Automation rule', source: 'automation', failure: 'The marketplace did not accept the request', errorMessage: 'rejected' },
];

export function readOptions(input, now = Date.now()) {
  const since = readDate(input, 'since');
  const until = readDate(input, 'until');
  const daysBack = readInt(input, 'daysBack', { fallback: 7, min: 1, max: 3650 });
  const from = since ?? new Date(now - daysBack * 86_400_000).toISOString();
  if (until && Date.parse(until) <= Date.parse(from)) throw new FatalRunError('"until" must be later than "since".');
  const area = readEnum(input, 'area', AREAS, 'all');
  const status = readEnum(input, 'status', STATUSES, 'any');
  return {
    token: readToken(input),
    since: from,
    until,
    area: area === 'all' ? undefined : area,
    status: status === 'any' ? undefined : status,
    platform: readString(input, 'platform', { maxLength: 40 }).toLowerCase() || undefined,
    maxItems: readInt(input, 'maxItems', { fallback: 1000, min: 0 }),
  };
}

export const toRow = (e) => ({
  id: e.id,
  at: e.createdAt ?? e.view?.at ?? null,
  area: e.view?.area ?? e.category ?? null,
  action: e.view?.key ?? e.action ?? null,
  status: e.status ?? null,
  title: e.view?.title ?? null,
  sentence: e.view?.sentence ?? null,
  platform: e.platform ?? e.view?.platform?.id ?? null,
  account: e.view?.platform?.account ?? null,
  targetType: e.targetType ?? null,
  targetId: e.targetId ?? null,
  by: e.view?.by?.label ?? null,
  source: e.source ?? null,
  failure: e.view?.failure?.headline ?? null,
  errorMessage: e.errorMessage ?? null,
});

export async function run(io) {
  const options = readOptions(io.input, io.now());
  if (!options.token) return runDemo(io, DEMO_ROWS, 'events');
  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: ['activity:read'] });

  const query = { since: options.since, until: options.until, area: options.area, status: options.status, platform: options.platform };
  let cursor;
  let count = 0;
  let skippedInternal = 0;
  let total = null;
  const seen = new Set();
  pages: for (;;) {
    const limit = options.maxItems > 0 ? Math.min(PAGE, options.maxItems - count) : PAGE;
    const data = await client.get('/v1/action-log', { ...query, limit, cursor });
    total ??= data?.pagination?.total ?? null;
    for (const event of data?.data ?? []) {
      if (event.view?.internal || event.visibility === 'internal') {
        skippedInternal += 1;
        continue;
      }
      await io.push(toRow(event));
      count += 1;
      if (options.maxItems > 0 && count >= options.maxItems) break pages;
    }
    cursor = data?.pagination?.nextCursor;
    if (!cursor || seen.has(cursor) || !(data?.data ?? []).length) break;
    seen.add(cursor);
    io.status(`Exported ${count} event(s)...`);
  }
  const capped = options.maxItems > 0 && count >= options.maxItems && (total === null || total > count);
  await io.setValue('SUMMARY', { events: count, since: options.since, until: options.until ?? null, matchingInCrossly: total, stoppedAtLimit: capped });
  return { message: `Exported ${count} event(s) from ${options.since.slice(0, 10)}${options.until ? ` to ${options.until.slice(0, 10)}` : ''}${capped ? '. The limit was reached: more events match' : ''}.` };
}
