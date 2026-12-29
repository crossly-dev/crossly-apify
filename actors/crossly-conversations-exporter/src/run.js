// Crossly Conversations Exporter. Reads the seller's buyer conversations with message counts and last-message
// metadata. Read only. Message text is off by default: only the explicit input "includeMessageText" turns it on,
// and even then email addresses, phone numbers and street addresses are removed best-effort. Buyer email, phone,
// address and avatar are never output; the buyer's marketplace username is.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET /v1/me                            getMe                 token and scope check
//   GET /v1/conversations                 listConversations     the threads (page, limit, platform, listingId, updatedSince, search)
//   GET /v1/conversations/{id}/messages   listConversationMessages  counts and the last message (oldest first, page, limit)
import { FatalRunError, checkToken, readBool, readInt, readSince, readString } from './shared/input.js';
import { clientFor, runDemo } from './shared/runtime.js';
import { redactText } from './redact.js';

export const DEMO_ROWS = [
  { id: 'demo-conversation-0001', platform: 'ebay', buyerUsername: 'demo_buyer_one', listingId: null, orderId: null, status: 'open', labels: [], isRead: true, isStarred: false, isHidden: false, hasOffer: true, offerStatus: 'pending', offerAmount: '42.00', createdAt: '2026-12-18T09:00:00.000Z', lastMessageAt: '2026-12-20T09:15:00.000Z', firstUnansweredAt: '2026-12-20T09:15:00.000Z', needsReply: true, messageCount: 3, buyerMessageCount: 2, sellerMessageCount: 1, lastMessageSender: 'buyer', lastMessageChars: 48, lastMessageHasAttachments: false, lastDeliveryStatus: null, messagesTruncated: false },
  { id: 'demo-conversation-0002', platform: 'poshmark', buyerUsername: 'demo_buyer_two', listingId: null, orderId: null, status: 'open', labels: ['shipping'], isRead: true, isStarred: true, isHidden: false, hasOffer: false, offerStatus: null, offerAmount: null, createdAt: '2026-12-10T14:00:00.000Z', lastMessageAt: '2026-12-11T10:00:00.000Z', firstUnansweredAt: null, needsReply: false, messageCount: 4, buyerMessageCount: 2, sellerMessageCount: 2, lastMessageSender: 'seller', lastMessageChars: 120, lastMessageHasAttachments: false, lastDeliveryStatus: 'sent', messagesTruncated: false },
];

export function readOptions(input, now = Date.now()) {
  return {
    token: typeof input?.crosslyToken === 'string' ? input.crosslyToken.trim() : '',
    since: readSince(input, { now }),
    platform: readString(input, 'platform', { maxLength: 40 }),
    listingId: readString(input, 'listingId', { maxLength: 64 }),
    search: readString(input, 'search', { maxLength: 100 }),
    needsReplyOnly: readBool(input, 'needsReplyOnly', false),
    countMessages: readBool(input, 'countMessages', true),
    includeMessageText: readBool(input, 'includeMessageText', false),
    maxMessagesPerConversation: readInt(input, 'maxMessagesPerConversation', { fallback: 500, min: 1, max: 5000 }),
    maxMessagesInRow: readInt(input, 'maxMessagesInRow', { fallback: 20, min: 1, max: 200 }),
    maxItems: readInt(input, 'maxItems', { fallback: 500, min: 0 }),
  };
}

/** One conversation (+ its messages, when read) -> one dataset row. Nothing outside this whitelist is copied. */
export function toRow(c, messages, options) {
  const row = {
    id: c.id,
    platform: c.platform ?? null,
    buyerUsername: c.buyerUsername ?? null,
    listingId: c.listingId ?? null,
    orderId: c.orderId ?? null,
    status: c.status ?? null,
    labels: Array.isArray(c.labels) ? c.labels : [],
    isRead: Boolean(c.isRead),
    isStarred: Boolean(c.isStarred),
    isHidden: Boolean(c.isHidden),
    hasOffer: Boolean(c.hasOffer),
    offerStatus: c.offerStatus ?? null,
    offerAmount: c.offerAmount ?? null,
    createdAt: c.createdAt ?? null,
    lastMessageAt: c.lastMessageAt ?? null,
    firstUnansweredAt: c.firstUnansweredAt ?? null,
    needsReply: Boolean(c.firstUnansweredAt),
    messageCount: null,
    buyerMessageCount: null,
    sellerMessageCount: null,
    lastMessageSender: null,
    lastMessageChars: null,
    lastMessageHasAttachments: null,
    lastDeliveryStatus: null,
    messagesTruncated: null,
  };
  if (!messages) return row;
  const last = messages.items.at(-1);
  row.messageCount = messages.items.length;
  row.buyerMessageCount = messages.items.filter((m) => m.sender === 'buyer').length;
  row.sellerMessageCount = messages.items.filter((m) => m.sender === 'seller').length;
  row.messagesTruncated = messages.truncated;
  if (last) {
    row.lastMessageAt = last.sentAt ?? row.lastMessageAt;
    row.lastMessageSender = last.sender ?? null;
    row.lastMessageChars = typeof last.body === 'string' ? last.body.length : 0;
    row.lastMessageHasAttachments = Array.isArray(last.attachments) && last.attachments.length > 0;
    row.lastDeliveryStatus = last.deliveryStatus ?? null;
  }
  if (options.includeMessageText) {
    row.lastMessageText = last ? redactText(last.body) : null;
    row.messages = messages.items.slice(-options.maxMessagesInRow).map((m) => ({ sender: m.sender ?? null, sentAt: m.sentAt ?? null, text: redactText(m.body) }));
  }
  return row;
}

async function readMessages(client, id, limit) {
  const items = [];
  let truncated = false;
  for await (const m of client.paginate(`/v1/conversations/${encodeURIComponent(id)}/messages`, { maxItems: limit + 1 })) {
    if (items.length >= limit) {
      truncated = true;
      break;
    }
    items.push(m);
  }
  return { items, truncated };
}

export async function run(io) {
  const options = readOptions(io.input, io.now());
  if (options.includeMessageText && !options.countMessages) throw new FatalRunError('"includeMessageText" needs "countMessages" to be on: the text comes from the messages.');
  if (!options.token) return runDemo(io, DEMO_ROWS, 'conversations');

  const client = clientFor(io, options.token);
  await checkToken(client, { anyOf: ['messages:read', 'inbox:read'] });

  const query = {
    platform: options.platform || undefined,
    listingId: options.listingId || undefined,
    search: options.search || undefined,
    updatedSince: options.since,
  };
  let count = 0;
  let failedReads = 0;
  for await (const c of client.paginate('/v1/conversations', { query, maxItems: 0 })) {
    if (options.needsReplyOnly && !c.firstUnansweredAt) continue;
    let messages = null;
    if (options.countMessages) {
      try {
        messages = await readMessages(client, c.id, options.maxMessagesPerConversation);
      } catch (err) {
        failedReads += 1;
        io.log.warning(`Could not read the messages of one conversation: ${err.message}`);
      }
    }
    await io.push(toRow(c, messages, options));
    count += 1;
    if (count % 100 === 0) io.status(`Read ${count} conversations...`);
    if (options.maxItems > 0 && count >= options.maxItems) break;
  }
  await io.setValue('SUMMARY', { rows: count, messageText: options.includeMessageText, messageReadFailures: failedReads });
  return { message: `Exported ${count} conversation(s).${options.includeMessageText ? ' Message text is included (contact details removed best-effort).' : ''}` };
}
