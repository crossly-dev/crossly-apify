// Crossly Canned Reply Sender. Sends one of the seller's saved replies (or a given text) to the buyer conversations
// that match a filter. THE BUYER RECEIVES THE MESSAGE on the marketplace the conversation is on. Dry run by default,
// a low cap per run. Buyer email, phone and address are never read; only the buyer's marketplace username is used
// (for the optional {{buyer}} placeholder and the row label).
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET  /v1/me                           getMe                    token and scope check
//   GET  /v1/inbox/canned-responses       getInboxCannedResponse   the saved replies (id, name, body)
//   GET  /v1/conversations                listConversations        the conversations to answer (platform, listingId, updatedSince, search)
//   POST /v1/conversations/{id}/messages  createConversationMessage  send the reply, one call per conversation
//
// Every write goes through applyChanges (src/shared/writes.js): dry run by default, confirmChanges to apply,
// an Idempotency-Key per write, one result row per conversation, a cap per run.
import { FatalRunError, checkToken, readBool, readInt, readSince, readString, readToken } from './shared/input.js';
import { clientFor } from './shared/runtime.js';
import { applyChanges, readWriteOptions, summarizeChanges } from './shared/writes.js';

export const DEMO_CONVERSATIONS = [
  { id: 'demo-conversation-0001', platform: 'ebay', buyerUsername: 'demo_buyer_one', firstUnansweredAt: '2026-12-20T09:15:00.000Z', lastMessageAt: '2026-12-20T09:15:00.000Z' },
  { id: 'demo-conversation-0002', platform: 'poshmark', buyerUsername: 'demo_buyer_two', firstUnansweredAt: '2026-12-21T11:00:00.000Z', lastMessageAt: '2026-12-21T11:00:00.000Z' },
];

export function readOptions(input, now = Date.now()) {
  const write = readWriteOptions(input, { defaultMaxChanges: 5, hardMaxChanges: 25 });
  const text = readString(input, 'text', { maxLength: 2000 });
  const cannedId = readString(input, 'cannedResponseId', { maxLength: 64 });
  const cannedName = readString(input, 'cannedResponseName', { maxLength: 200 });
  if (!text && !cannedId && !cannedName) throw new FatalRunError('Nothing to send: set "cannedResponseName", "cannedResponseId" or "text".');
  if (text && (cannedId || cannedName)) throw new FatalRunError('Set either "text" or a saved reply ("cannedResponseName" / "cannedResponseId"), not both.');
  const token = readToken(input, { required: write.live });
  if (!token && !text) throw new FatalRunError('Without a token only "text" can be previewed: a saved reply must be read from your account.');
  return {
    token,
    write,
    text,
    cannedId,
    cannedName,
    platform: readString(input, 'platform', { maxLength: 40 }),
    listingId: readString(input, 'listingId', { maxLength: 64 }),
    search: readString(input, 'search', { maxLength: 100 }),
    since: readSince(input, { now }),
    onlyUnanswered: readBool(input, 'onlyUnanswered', true),
    maxScan: readInt(input, 'maxConversationsToScan', { fallback: 200, min: 1, max: 2000 }),
  };
}

/** The reply text for one buyer: {{buyer}} becomes the username, or "there". */
export const fillText = (template, buyer) => template.replace(/\{\{\s*buyer\s*\}\}/gi, buyer || 'there');

async function resolveTemplate(client, options) {
  if (options.text) return { template: options.text, name: null };
  const res = await client.get('/v1/inbox/canned-responses');
  const list = Array.isArray(res?.cannedResponses) ? res.cannedResponses : [];
  const found = options.cannedId
    ? list.find((r) => r.id === options.cannedId)
    : list.find((r) => String(r.name ?? r.title ?? '').toLowerCase() === options.cannedName.toLowerCase());
  if (!found) throw new FatalRunError(`No saved reply matches ${options.cannedId ? `id "${options.cannedId}"` : `name "${options.cannedName}"`}. Saved replies: ${list.map((r) => r.name).join(', ') || 'none'}.`);
  return { template: found.body, name: found.name };
}

export async function* planChanges(source, template, client, scopeNote) {
  for await (const c of source) {
    const text = fillText(template, c.buyerUsername);
    yield {
      action: 'send_reply',
      targetType: 'conversation',
      targetId: c.id,
      label: c.buyerUsername ? `${c.buyerUsername} (${c.platform})` : c.platform,
      before: { lastMessageAt: c.lastMessageAt ?? null, waitingForReply: Boolean(c.firstUnansweredAt) },
      after: { message: text },
      note: scopeNote,
      keyBody: { action: 'send_reply', id: c.id, text },
      apply: async (key) => {
        const res = await client.write('POST', `/v1/conversations/${encodeURIComponent(c.id)}/messages`, { body: text }, key);
        const status = res.data?.deliveryStatus ?? null;
        if (status === 'failed') throw new Error('Crossly accepted the message but delivery failed');
        return { after: { message: text, deliveryStatus: status }, note: res.replayed ? 'Already sent (replayed)' : 'Sent: the buyer receives this message' };
      },
    };
  }
}

async function* matching(client, options) {
  const query = { platform: options.platform || undefined, listingId: options.listingId || undefined, search: options.search || undefined, updatedSince: options.since };
  for await (const c of client.paginate('/v1/conversations', { query, maxItems: options.maxScan })) {
    if (c.isHidden || c.supersededAt) continue;
    if (options.onlyUnanswered && !c.firstUnansweredAt) continue;
    yield c;
  }
}

export async function run(io) {
  const options = readOptions(io.input, io.now());
  let client = null;
  let source = DEMO_CONVERSATIONS;
  let template = options.text;
  let name = null;
  if (options.token) {
    client = clientFor(io, options.token);
    await checkToken(client, {
      allOf: options.text ? [] : ['inbox:read'],
      anyOf: options.write.live ? ['messages:write', 'inbox:write'] : ['messages:read', 'inbox:read'],
    });
    ({ template, name } = await resolveTemplate(client, options));
    source = matching(client, options);
  } else {
    io.log.warning('No Crossly token: an offline dry run on sample conversations. Nothing was read from Crossly.');
  }
  const { counts, fatal } = await applyChanges({
    changes: planChanges(source, template, client, 'Dry run: the buyer receives this message only in a live run'),
    options: options.write,
    push: io.push,
    scope: io.runScope,
  });
  await io.setValue('SUMMARY', { dryRun: !options.write.live, demo: !options.token, reply: name ?? 'custom text', ...counts, stoppedEarly: fatal ?? null });
  return { message: summarizeChanges(counts, { live: options.write.live, fatal }), failed: Boolean(fatal) };
}
