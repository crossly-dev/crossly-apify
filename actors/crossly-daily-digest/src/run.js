// Crossly Daily Digest: one compact summary row per run (sales, revenue, profit, orders to ship, unread messages,
// open offers) and, when the user supplies a URL, the same summary posted to it. Read only in Crossly.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET /v1/me                       getMe                  token and scope check
//   GET /v1/analytics/timeseries     getAnalyticTimesery    ?days=2 : one row per day, { day, sales, revenue, netProfitCents }
//   GET /v1/analytics/today          getAnalyticToday       checklist.ordersToShip, unreadMessages, drafts, stale listings
//   GET /v1/inbox/counts             getInboxCount          openOffers (needs inbox:read; left null without it)
import { CrosslyError } from './shared/client.js';
import { centsToAmount, money, round2, toNumber } from './shared/format.js';
import { checkToken, readBool, readEnum, readNotifyUrl, readString, readToken } from './shared/input.js';
import { sendNotification } from './shared/notify.js';
import { clientFor, runDemo } from './shared/runtime.js';

export const DAYS = ['yesterday', 'today'];

export const DEMO_ROWS = [
  {
    date: '2026-12-28', day: 'yesterday', sales: 3, revenue: 142.5, netProfit: 61.2, ordersToShip: 2, unreadMessages: 4, openOffers: 1,
    draftsWaiting: 6, listingsReadyToRelist: 12, notified: false, notifyNote: null,
  },
];

export function readOptions(input) {
  return {
    token: readToken(input),
    day: readEnum(input, 'day', DAYS, 'yesterday'),
    tz: readString(input, 'timezone', { fallback: '', maxLength: 64 }),
    notifyUrl: readNotifyUrl(input),
    notifyOnlyIfActive: readBool(input, 'notifyOnlyIfActive', false),
  };
}

/** The text of the notification. */
export function digestText(row) {
  const n = (v, one, many) => (v === null ? `${many} unknown` : `${v} ${v === 1 ? one : many}`);
  return [
    `Crossly digest for ${row.date}: ${n(row.sales, 'sale', 'sales')}, revenue ${money(row.revenue)}, net profit ${money(row.netProfit)}.`,
    `${n(row.ordersToShip, 'order', 'orders')} to ship, ${n(row.unreadMessages, 'unread message', 'unread messages')}, ${n(row.openOffers, 'open offer', 'open offers')}.`,
  ].join(' ');
}

export async function run(io) {
  const options = readOptions(io.input);
  if (!options.token) return runDemo(io, DEMO_ROWS, 'digest');

  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: ['analytics:read'] });

  const tz = options.tz || undefined;
  const series = (await client.get('/v1/analytics/timeseries', { days: 2, tz }))?.series ?? [];
  const today = await client.get('/v1/analytics/today');
  const point = options.day === 'today' ? series.at(-1) : series.length > 1 ? series.at(-2) : undefined;

  let openOffers = null;
  let note = null;
  try {
    openOffers = toNumber((await client.get('/v1/inbox/counts'))?.openOffers);
  } catch (err) {
    if (!(err instanceof CrosslyError) || err.status !== 403) throw err;
    note = 'Open offers left out: the token has no inbox:read scope.';
  }

  const row = {
    date: point?.day ?? null,
    day: options.day,
    sales: toNumber(point?.sales) ?? 0,
    revenue: point ? round2(toNumber(point.revenue) ?? centsToAmount(point.netSalesCents) ?? 0) : 0,
    netProfit: point ? centsToAmount(point.netProfitCents) ?? 0 : 0,
    ordersToShip: toNumber(today?.checklist?.ordersToShip),
    unreadMessages: toNumber(today?.checklist?.unreadMessages),
    openOffers,
    draftsWaiting: toNumber(today?.checklist?.draftsWaiting),
    listingsReadyToRelist: toNumber(today?.checklist?.listingsStaleEnoughToRelist),
    notified: false,
    notifyNote: note,
  };

  const active = row.sales > 0 || row.ordersToShip > 0 || row.unreadMessages > 0 || row.openOffers > 0;
  if (options.notifyUrl && options.notifyOnlyIfActive && !active) {
    row.notifyNote = [note, 'Nothing to report, so no notification was sent.'].filter(Boolean).join(' ');
  } else if (options.notifyUrl) {
    const sent = await sendNotification({ url: options.notifyUrl, text: digestText(row), data: { ...row }, fetchImpl: io.fetchImpl });
    row.notified = sent.sent;
    if (!sent.sent) {
      row.notifyNote = [note, sent.error ?? 'The notification was not sent.'].filter(Boolean).join(' ');
      io.log.warning(sent.error ?? 'The notification was not sent.');
    }
  }

  await io.push(row);
  await io.setValue('SUMMARY', { ...row, text: digestText(row) });
  return { message: digestText(row) };
}
