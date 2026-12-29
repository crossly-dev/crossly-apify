// Crossly Ship Queue Monitor: the orders still waiting to ship, with their ship-by dates and overdue flags.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET /v1/me      getMe       token and scope check
//   GET /v1/orders  listOrders  status=needs_fulfillment | label_purchased | late_shipment, sort=needsFulfillmentAt
//
// Read only. The optional notification URL receives one short text (counts and order numbers, no buyer data).
import { FatalRunError, checkToken, readBool, readEnum, readInt, readNotifyUrl, readString, readToken } from './shared/input.js';
import { sendNotification } from './shared/notify.js';
import { clientFor, runDemo } from './shared/runtime.js';
import { orderRow } from './orders.js';

export const QUEUE_STATUSES = ['needs_fulfillment', 'label_purchased', 'late_shipment'];
const HOUR = 3_600_000;

// What a run without a token writes: rows shaped exactly like real output.
export const DEMO_ROWS = [
  {
    orderId: '7c1e5b9a-3d42-4f60-9a1b-2e8d4c6f0a11', orderNumber: 'CR-10482', platform: 'ebay', platformOrderId: '27-11234-56789', status: 'needs_fulfillment',
    itemTitle: 'Vintage Levi 501 Jeans 32x30 (sample data)', sku: 'LEVI-501-3230', quantity: 1, orderedAt: '2026-12-26T09:12:00.000Z', shipByAt: '2026-12-28T23:59:00.000Z',
    shippedAt: null, deliveredAt: null, carrier: null, trackingNumber: null, shipToCity: 'Austin', shipToRegion: 'TX', shipToCountry: 'US',
    waitingSince: '2026-12-26T09:13:00.000Z', hoursUntilShipBy: -36, overdue: true, dueSoon: false,
  },
  {
    orderId: '3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d', orderNumber: 'CR-10490', platform: 'poshmark', platformOrderId: 'PM-88231', status: 'label_purchased',
    itemTitle: 'Nike Air Max 90 size 10 (sample data)', sku: 'NIKE-AM90-10', quantity: 1, orderedAt: '2026-12-28T15:40:00.000Z', shipByAt: '2026-12-30T23:59:00.000Z',
    shippedAt: null, deliveredAt: null, carrier: 'USPS', trackingNumber: '9400111899223197428490', shipToCity: 'Portland', shipToRegion: 'OR', shipToCountry: 'US',
    waitingSince: '2026-12-28T15:41:00.000Z', hoursUntilShipBy: 12, overdue: false, dueSoon: true,
  },
];

export function readOptions(input) {
  return {
    token: readToken(input),
    platform: readString(input, 'platform', { maxLength: 50 }).toLowerCase(),
    statuses: readStatuses(input),
    maxItems: readInt(input, 'maxItems', { fallback: 1000, min: 0 }),
    dueWithinHours: readInt(input, 'dueWithinHours', { fallback: 24, min: 1, max: 720 }),
    onlyLate: readBool(input, 'onlyLate', false),
    notifyUrl: readNotifyUrl(input),
    notifyWhen: readEnum(input, 'notifyWhen', ['lateOrDueSoon', 'always'], 'lateOrDueSoon'),
  };
}

function readStatuses(input) {
  const raw = input?.statuses;
  if (raw === undefined || raw === null) return QUEUE_STATUSES;
  const list = Array.isArray(raw) ? raw : [];
  const bad = list.find((s) => !QUEUE_STATUSES.includes(s));
  if (!Array.isArray(raw) || bad !== undefined || list.length === 0) {
    throw new FatalRunError(`"statuses" must be a list with some of: ${QUEUE_STATUSES.join(', ')}.`);
  }
  return [...new Set(list)];
}

/** One order -> one queue row. hoursUntilShipBy is negative once the ship-by time has passed. */
export function toRow(order, now, dueWithinHours) {
  const shipBy = order.shipByAt ? Date.parse(order.shipByAt) : NaN;
  const hours = Number.isFinite(shipBy) ? Math.round(((shipBy - now) / HOUR) * 10) / 10 : null;
  return {
    ...orderRow(order),
    waitingSince: order.needsFulfillmentAt ?? null,
    hoursUntilShipBy: hours,
    overdue: hours !== null && hours < 0,
    dueSoon: hours !== null && hours >= 0 && hours <= dueWithinHours,
  };
}

/** Overdue first (longest overdue first), then by ship-by date, orders without a deadline last. */
export const byUrgency = (a, b) => {
  const x = a.hoursUntilShipBy;
  const y = b.hoursUntilShipBy;
  if (x === null && y === null) return String(a.waitingSince ?? '').localeCompare(String(b.waitingSince ?? ''));
  if (x === null) return 1;
  if (y === null) return -1;
  return x - y;
};

export function notificationText(rows, counts, dueWithinHours) {
  const head = `Crossly ship queue: ${counts.total} order(s) waiting, ${counts.overdue} overdue, ${counts.dueSoon} due within ${dueWithinHours} h.`;
  const lines = rows
    .filter((r) => r.overdue || r.dueSoon)
    .slice(0, 10)
    .map((r) => {
      const h = r.hoursUntilShipBy;
      const when = h < 0 ? `${Math.abs(h)} h overdue` : `due in ${h} h`;
      return `- ${r.orderNumber ?? r.orderId} (${r.platform ?? 'order'}): ${String(r.itemTitle ?? r.sku ?? 'item').slice(0, 60)}, ${when}`;
    });
  return [head, ...lines].join('\n');
}

export async function run(io) {
  const options = readOptions(io.input);
  if (!options.token) return runDemo(io, DEMO_ROWS, 'queue rows');

  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: ['orders:read'] });

  const now = io.now();
  const rows = [];
  const seen = new Set();
  for (const status of options.statuses) {
    const budget = options.maxItems > 0 ? options.maxItems - rows.length : 0;
    if (options.maxItems > 0 && budget <= 0) break;
    const query = { status, sort: 'needsFulfillmentAt', platform: options.platform || undefined };
    for await (const order of client.paginate('/v1/orders', { query, maxItems: budget })) {
      if (seen.has(order.id)) continue;
      seen.add(order.id);
      rows.push(toRow(order, now, options.dueWithinHours));
      if (rows.length % 500 === 0) io.status(`Read ${rows.length} orders...`);
    }
  }
  rows.sort(byUrgency);
  const out = options.onlyLate ? rows.filter((r) => r.overdue || r.dueSoon) : rows;
  for (const row of out) await io.push(row);

  const counts = {
    total: rows.length,
    overdue: rows.filter((r) => r.overdue).length,
    dueSoon: rows.filter((r) => r.dueSoon).length,
    noDeadline: rows.filter((r) => r.hoursUntilShipBy === null).length,
  };
  let notified = { sent: false };
  const worth = counts.overdue + counts.dueSoon > 0 || options.notifyWhen === 'always';
  if (options.notifyUrl && worth) {
    notified = await sendNotification({
      url: options.notifyUrl,
      text: notificationText(rows, counts, options.dueWithinHours),
      data: { ...counts, dueWithinHours: options.dueWithinHours },
      fetchImpl: io.fetchImpl,
    });
    if (notified.error) io.log.warning(notified.error);
  }
  await io.setValue('SUMMARY', { ...counts, dueWithinHours: options.dueWithinHours, rowsWritten: out.length, notificationSent: notified.sent });
  return { message: `${counts.total} order(s) waiting to ship: ${counts.overdue} overdue, ${counts.dueSoon} due within ${options.dueWithinHours} h.${notified.sent ? ' Notification sent.' : ''}` };
}
