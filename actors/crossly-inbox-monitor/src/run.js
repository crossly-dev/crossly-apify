// Crossly Offers & Messages Monitor: open buyer offers and conversations waiting for a reply -> dataset,
// with an optional notification to a URL the user supplies. Made to run on a schedule.
// Read only on Crossly. Crossly operations used (https://crossly.net/openapi/seller.json):
//   GET /v1/me                getMe              token and scope check
//   GET /v1/offers/received   listOfferReceived  page, limit, platform, createdSince   newest first
//   GET /v1/inbox             listInbox          page, limit, filter=needs_reply
//   GET /v1/inbox/counts      getInboxCount      unread / needs-reply / open-offer badges
import { centsToAmount, round2, toNumber } from './shared/format.js';
import { checkToken, readBool, readEnum, readInt, readNotifyUrl, readString, readStringList, readToken } from './shared/input.js';
import { sendNotification } from './shared/notify.js';
import { clientFor, runDemo } from './shared/runtime.js';

const OFFER_STATUSES = ['open', 'accepted', 'declined', 'expired', 'countered'];

export function readOptions(input) {
  const offerStatuses = readStringList(input, 'offerStatuses');
  for (const s of offerStatuses) readEnum({ offerStatuses: s }, 'offerStatuses', OFFER_STATUSES);
  return {
    token: readToken(input),
    includeOffers: readBool(input, 'includeOffers', true),
    includeConversations: readBool(input, 'includeConversations', true),
    offerStatuses: offerStatuses.length ? offerStatuses : ['open'],
    daysBack: readInt(input, 'daysBack', { fallback: 14, min: 1, max: 365 }),
    minHoursWaiting: readInt(input, 'minHoursWaiting', { fallback: 0, min: 0, max: 8760 }),
    platform: readString(input, 'platform', { maxLength: 40 }),
    maxItems: readInt(input, 'maxItems', { fallback: 200, min: 1, max: 5000 }),
    notifyUrl: readNotifyUrl(input),
    notifyWhen: readEnum(input, 'notifyWhen', ['found', 'always'], 'found'),
  };
}

const hoursBetween = (from, to) => (from && Number.isFinite(Date.parse(from)) ? round2((to - Date.parse(from)) / 3_600_000) : null);
const ROW = {
  kind: null, id: null, platform: null, title: null, buyerUsername: null, amount: null, counterAmount: null, status: null,
  receivedAt: null, hoursWaiting: null, expiresAt: null, hoursToExpiry: null, url: null, listingId: null, orderId: null,
};

export const offerRow = (o, now) => ({
  ...ROW,
  kind: 'offer',
  id: o.id,
  platform: o.platform ?? null,
  title: o.title ?? null,
  amount: centsToAmount(o.offerCents),
  counterAmount: centsToAmount(o.counterCents),
  status: o.status ?? null,
  receivedAt: o.receivedAt ?? o.createdAt ?? null,
  hoursWaiting: hoursBetween(o.receivedAt ?? o.createdAt, now),
  expiresAt: o.expiresAt ?? null,
  hoursToExpiry: o.expiresAt ? round2(-hoursBetween(o.expiresAt, now)) : null,
  listingId: o.listingId ?? null,
});

export const conversationRow = (c, now) => ({
  ...ROW,
  kind: 'conversation',
  id: c.id,
  platform: c.platform ?? null,
  title: c.subject ?? null,
  buyerUsername: c.buyerUsername ?? null,
  amount: c.hasOffer ? toNumber(c.offerAmount) : null,
  status: c.hasOffer && c.offerStatus ? `offer ${c.offerStatus}` : c.status ?? null,
  receivedAt: c.firstUnansweredAt ?? c.lastMessageAt ?? null,
  hoursWaiting: hoursBetween(c.firstUnansweredAt ?? c.lastMessageAt, now),
  url: c.platformConversationUrl ?? null,
  listingId: c.listingId ?? null,
  orderId: c.orderId ?? null,
});

const DEMO_NOW = Date.parse('2026-12-29T12:00:00Z');
export const DEMO_ROWS = [
  offerRow({ id: 'demo-offer-0001', platform: 'ebay', title: "Levi's 501 Original Fit Jeans 32x32 (sample data)", offerCents: 3800, status: 'open', receivedAt: '2026-12-29T07:30:00.000Z', expiresAt: '2026-12-30T07:30:00.000Z', listingId: 'demo-listing-0001' }, DEMO_NOW),
  conversationRow({ id: 'demo-conversation-0001', platform: 'depop', subject: 'Is this still available? (sample data)', buyerUsername: 'sample_buyer', status: 'open', hasOffer: false, firstUnansweredAt: '2026-12-28T21:15:00.000Z', platformConversationUrl: 'https://example.com/messages/demo', listingId: 'demo-listing-0002' }, DEMO_NOW),
];

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** The notification text: one headline, then the items that have waited longest. Marketplace ids are data here. */
export function notificationText(rows, { maxLines = 10 } = {}) {
  const offers = rows.filter((r) => r.kind === 'offer').length;
  const conversations = rows.length - offers;
  const head = rows.length
    ? `Crossly: ${[offers ? plural(offers, 'open offer', 'open offers') : null, conversations ? plural(conversations, 'conversation', 'conversations') + ' waiting for a reply' : null].filter(Boolean).join(' and ')}`
    : 'Crossly: no open offers and nothing waiting for a reply';
  const lines = [...rows]
    .sort((a, b) => (b.hoursWaiting ?? 0) - (a.hoursWaiting ?? 0))
    .slice(0, maxLines)
    .map((r) => {
      const waited = r.hoursWaiting === null ? '' : `, waiting ${r.hoursWaiting >= 48 ? `${Math.round(r.hoursWaiting / 24)} d` : `${Math.round(r.hoursWaiting)} h`}`;
      const what = r.kind === 'offer' ? `Offer ${r.amount ?? '?'} on "${r.title ?? 'a listing'}"` : `Message${r.buyerUsername ? ` from ${r.buyerUsername}` : ''}${r.title ? `: "${r.title}"` : ''}`;
      return `- ${what} (${r.platform ?? 'unknown'}${waited})`;
    });
  if (rows.length > maxLines) lines.push(`- and ${rows.length - maxLines} more`);
  return [head, ...lines].join('\n');
}

export async function run(io) {
  const options = readOptions(io.input);
  if (!options.token) {
    if (options.notifyUrl) io.log.warning('The notification URL is not used in a demo run.');
    return runDemo(io, DEMO_ROWS, 'offer and conversation rows');
  }

  const client = clientFor(io, options.token);
  await checkToken(client, { anyOf: ['inbox:read', 'messages:read'] });
  const now = io.now();
  const rows = [];
  const waitedEnough = (row) => (row.hoursWaiting ?? 0) >= options.minHoursWaiting;

  if (options.includeOffers) {
    const query = { platform: options.platform, createdSince: new Date(now - options.daysBack * 86_400_000).toISOString() };
    for await (const offer of client.paginate('/v1/offers/received', { query })) {
      if (!options.offerStatuses.includes(offer.status)) continue;
      const row = offerRow(offer, now);
      if (waitedEnough(row)) rows.push(row);
      if (rows.length >= options.maxItems) break;
    }
  }
  if (options.includeConversations && rows.length < options.maxItems) {
    for await (const conversation of client.paginate('/v1/inbox', { query: { filter: 'needs_reply' } })) {
      if (options.platform && conversation.platform !== options.platform) continue;
      const row = conversationRow(conversation, now);
      if (waitedEnough(row)) rows.push(row);
      if (rows.length >= options.maxItems) break;
    }
  }
  for (const row of rows) await io.push(row);

  let badges = null;
  try {
    badges = await client.get('/v1/inbox/counts');
  } catch (err) {
    io.log.warning(`Could not read the inbox counts: ${err.code ?? err.message}`); // the rows above are still good
  }

  const found = { offers: rows.filter((r) => r.kind === 'offer').length, conversations: rows.filter((r) => r.kind === 'conversation').length };
  let notification = { sent: false };
  if (options.notifyUrl && (rows.length > 0 || options.notifyWhen === 'always')) {
    notification = await sendNotification({ url: options.notifyUrl, text: notificationText(rows), data: { found, items: rows.slice(0, 50) }, fetchImpl: io.fetchImpl });
    if (!notification.sent) io.log.warning(`The notification was not delivered: ${notification.error}`);
  }
  await io.setValue('SUMMARY', { found, inboxCounts: badges, notification, checkedAt: new Date(now).toISOString() });

  const note = options.notifyUrl ? (notification.sent ? ' Notification sent.' : rows.length || options.notifyWhen === 'always' ? ' The notification could not be delivered.' : '') : '';
  return { message: `${plural(found.offers, 'open offer', 'open offers')} and ${plural(found.conversations, 'conversation', 'conversations')} waiting for a reply.${note}` };
}
