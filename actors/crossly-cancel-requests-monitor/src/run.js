// Crossly Cancel Requests Monitor: buyer cancel requests still waiting for your answer.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET /v1/me                      getMe                    token and scope check
//   GET /v1/orders/cancel-requests  listOrderCancelRequests  open buyer cancel requests, newest first (not paged)
//
// Read only. It never approves or declines a request. The buyer's name is not copied; the reason is free text with
// any email address or phone number cut out. The optional notification URL receives a short text.
import { checkToken, readBool, readEnum, readInt, readNotifyUrl, readToken } from './shared/input.js';
import { sendNotification } from './shared/notify.js';
import { clientFor, runDemo } from './shared/runtime.js';
import { orNull } from './shared/format.js';
import { scrub } from './orders.js';

const HOUR = 3_600_000;

export const DEMO_ROWS = [
  {
    eventId: 'a1b2c3d4-0001-4000-8000-00000000e001', orderId: '7c1e5b9a-3d42-4f60-9a1b-2e8d4c6f0a11', platform: 'ebay', state: 'open', requestedAt: '2026-12-29T07:10:00.000Z',
    respondBy: '2026-12-31T07:10:00.000Z', hoursUntilRespondBy: 43.1, overdue: false, reason: 'Ordered by mistake (sample data)', itemTitle: 'Vintage Levi 501 Jeans 32x30',
    refundAmount: 48, refundCurrency: 'USD', canApprove: true, approveOnPlatform: true,
  },
];

export function readOptions(input) {
  return {
    token: readToken(input),
    onlyOpen: readBool(input, 'onlyOpen', true),
    maxItems: readInt(input, 'maxItems', { fallback: 1000, min: 0 }),
    notifyUrl: readNotifyUrl(input),
    notifyWhen: readEnum(input, 'notifyWhen', ['anyOpen', 'always'], 'anyOpen'),
  };
}

export function toRow(r, now) {
  const by = r.respondBy ? Date.parse(r.respondBy) : NaN;
  const hours = Number.isFinite(by) ? Math.round(((by - now) / HOUR) * 10) / 10 : null;
  return {
    eventId: r.eventId,
    orderId: orNull(r.orderId),
    platform: orNull(r.platform),
    state: orNull(r.state),
    requestedAt: orNull(r.requestedAt),
    respondBy: orNull(r.respondBy),
    hoursUntilRespondBy: hours,
    overdue: hours !== null && hours < 0 && r.state === 'open',
    reason: scrub(r.reason),
    itemTitle: orNull(r.title),
    refundAmount: typeof r.refund?.amount === 'number' ? r.refund.amount : null,
    refundCurrency: orNull(r.refund?.currency),
    canApprove: typeof r.canApprove === 'boolean' ? r.canApprove : null,
    approveOnPlatform: typeof r.approveOnPlatform === 'boolean' ? r.approveOnPlatform : null,
  };
}

export function notificationText(rows) {
  const open = rows.filter((r) => r.state === 'open');
  const lines = open.slice(0, 10).map((r) => {
    const h = r.hoursUntilRespondBy;
    const when = h === null ? 'no deadline' : h < 0 ? `${Math.abs(h)} h past the deadline` : `${h} h left to answer`;
    return `- order ${r.orderId} (${r.platform ?? 'marketplace'}): ${String(r.itemTitle ?? 'item').slice(0, 60)}, ${when}`;
  });
  return [`Crossly: ${open.length} buyer cancel request(s) waiting for your answer.`, ...lines].join('\n');
}

export async function run(io) {
  const options = readOptions(io.input);
  if (!options.token) return runDemo(io, DEMO_ROWS, 'cancel request rows');

  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: ['orders:read'] });

  // The list is not paged: every open request comes in one answer.
  const body = await client.get('/v1/orders/cancel-requests');
  const now = io.now();
  let rows = (Array.isArray(body?.data) ? body.data : []).map((r) => toRow(r, now));
  if (options.onlyOpen) rows = rows.filter((r) => r.state === 'open');
  if (options.maxItems > 0) rows = rows.slice(0, options.maxItems);
  for (const row of rows) await io.push(row);

  const open = rows.filter((r) => r.state === 'open').length;
  const overdue = rows.filter((r) => r.overdue).length;
  let notified = { sent: false };
  if (options.notifyUrl && (open > 0 || options.notifyWhen === 'always')) {
    notified = await sendNotification({ url: options.notifyUrl, text: notificationText(rows), data: { open, overdue }, fetchImpl: io.fetchImpl });
    if (notified.error) io.log.warning(notified.error);
  }
  await io.setValue('SUMMARY', { rows: rows.length, open, overdue, notificationSent: notified.sent });
  return { message: `${open} open cancel request(s), ${overdue} past the deadline.${notified.sent ? ' Notification sent.' : ''}` };
}
