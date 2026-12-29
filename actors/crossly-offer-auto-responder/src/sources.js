// Where the offers come from, and how each one is tied to the thing that can answer it. Two kinds exist and they are
// answered through two different routes (checked at origin/main of Crossly's code, 2026-12-29):
//
//   marketplace offers  GET /v1/offers/received (api-v1 routes/v1/read/offers.ts, api-engage
//                       services/offers/received-read.ts). A row is { id, platform, listingId, title, offerCents,
//                       counterCents, status, receivedAt, expiresAt, createdAt }. It carries NO conversation id. They
//                       are answered through the buyer conversation: POST /v1/inbox/{conversationId}/offer.
//   shop offers         GET /v1/offers?status=pending (routes/v1/read/offers.ts): offers on the seller's own Crossly
//                       shop, { id, status, amountCents, listedTotalCents, isBundle, items[{slug,title,priceCents}],
//                       parentOfferId, expiresAt }. Answered by POST /v1/offers/{id}/respond.
//
// The link from a marketplace offer to its conversation. The route code gives no identifier shared by both rows, so
// the link is the exact tuple that conversation rows DO carry (GET /v1/inbox rows: platform, listingId, hasOffer,
// offerStatus, offerAmount in dollars): same marketplace, same Crossly listing, a pending offer in the thread, the
// same amount to the cent. It is used only when exactly ONE conversation fits. Zero or several fits means the offer is
// reported and never answered: a wrong match would answer another buyer's offer.
import { CrosslyError } from './shared/client.js';

/** Marketplaces whose offers Crossly cannot answer by API at all (no offer verb on the conversation). */
export const NO_ANSWER_PLATFORMS = new Set(['facebook', 'whatnot', 'curtsy', 'etsy', 'shopify']);
/** Marketplaces that take an accept only: a counter or a decline is refused by Crossly before it is sent. */
export const ACCEPT_ONLY_PLATFORMS = new Set(['mercari']);
/** Marketplaces that price in whole dollars: a counter is rounded UP to a whole dollar so it never drops under the floor. */
export const WHOLE_DOLLAR_PLATFORMS = new Set(['grailed']);

export const MAX_SLUG_LOOKUPS = 300;

const cents = (dollars) => {
  const n = Number(dollars);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
};

/** Open marketplace offers, newest recorded first. `platform` limits the read to one marketplace id. */
export async function* marketplaceOffers(client, { platform, maxScan, now }) {
  for await (const o of client.paginate('/v1/offers/received', { query: { platform: platform || undefined }, maxItems: maxScan })) {
    if (o.status !== 'open') continue;
    if (o.expiresAt && Date.parse(o.expiresAt) <= now) continue;
    if (!Number.isFinite(o.offerCents)) continue;
    yield { kind: 'marketplace', id: o.id, title: o.title ?? undefined, platform: o.platform, listingId: o.listingId ?? null, offerCents: o.offerCents };
  }
}

/** Offers on the seller's own shop that wait on the seller. A counter row (parentOfferId) may wait on the buyer: skipped. */
export async function* shopOffers(client, { now }) {
  const res = await client.get('/v1/offers', { status: 'pending', limit: 200 });
  for (const o of Array.isArray(res?.offers) ? res.offers : []) {
    if (o.expiresAt && Date.parse(o.expiresAt) <= now) continue;
    const items = Array.isArray(o.items) ? o.items : [];
    const base = { kind: 'shop', id: o.id, platform: 'crossly', title: items.length === 1 ? items[0].title ?? undefined : items.length ? `${items.length} items (bundle)` : undefined, offerCents: o.amountCents, priceCents: o.listedTotalCents };
    if (o.isBundle || items.length !== 1) yield { ...base, unanswerable: 'a bundle has no single offer floor, so it is left for you to answer' };
    else if (o.parentOfferId) yield { ...base, unanswerable: 'a counter of yours that may be waiting on the buyer' };
    else yield { ...base, slug: items[0].slug };
  }
}

/**
 * The seller's conversations that hold a pending offer, reduced to what the link needs (id, marketplace, listing,
 * cents). Nothing else of a conversation row is kept: no buyer name, no messages.
 */
export async function loadOfferThreads(client, { maxScan }) {
  const byKey = new Map();
  for await (const c of client.paginate('/v1/inbox', { maxItems: maxScan })) {
    if (!c.hasOffer || !['pending', 'open'].includes(c.offerStatus) || !c.listingId) continue;
    const amount = cents(c.offerAmount);
    if (amount === null) continue;
    const key = `${c.platform}|${c.listingId}|${amount}`;
    byKey.set(key, [...(byKey.get(key) ?? []), c.id]);
  }
  return byKey;
}

/** { conversationId } or { reason } for a marketplace offer. */
export function threadFor(threads, o) {
  if (!o.listingId) return { reason: 'the offer is not tied to one of your listings yet' };
  const ids = threads.get(`${o.platform}|${o.listingId}|${o.offerCents}`) ?? [];
  if (ids.length === 1) return { conversationId: ids[0] };
  if (ids.length > 1) return { reason: 'more than one conversation holds an offer of this amount on this listing, so the right one cannot be told' };
  return { reason: 'no conversation with a pending offer of this amount on this listing was found in your inbox (an offer found by email has none)' };
}

/** Why Crossly cannot send this answer for this marketplace, or null. */
export function platformRefusal(platform, action) {
  if (NO_ANSWER_PLATFORMS.has(platform)) return 'offers on this marketplace cannot be answered through Crossly';
  if (ACCEPT_ONLY_PLATFORMS.has(platform) && action !== 'accept') return 'this marketplace takes an accept only through Crossly, not a counter or a decline';
  return null;
}

/** The listing price on the marketplace, in cents (GET /v1/inbox/{id}: itemPrice, a number in itemCurrency). */
export async function threadPrice(client, conversationId) {
  const t = await client.get(`/v1/inbox/${encodeURIComponent(conversationId)}`);
  return { priceCents: Number.isFinite(t?.itemPrice) ? Math.round(t.itemPrice * 100) : undefined, currency: t?.itemCurrency ?? null };
}

/** GET /v1/listings/{id}/offer-floor: floorCents (gross, cents) or null for none. */
export async function offerFloor(client, listingId, platform) {
  const f = await client.get(`/v1/listings/${encodeURIComponent(listingId)}/offer-floor`, { platform });
  return Number.isFinite(f?.floorCents) ? f.floorCents : null;
}

/**
 * Shop offers name their item by slug only, and the floor is read per listing id. Resolved by reading the seller's
 * active listings and their platform rows, once per run, only until every slug asked for was found.
 */
export function slugResolver(client) {
  const found = new Map();
  let pages;
  let lookups = 0;
  return async (slug) => {
    if (found.has(slug)) return found.get(slug);
    pages ??= client.paginate('/v1/listings', { query: { platform: 'crossly', status: 'active' } });
    for (;;) {
      const next = await pages.next();
      if (next.done || lookups >= MAX_SLUG_LOOKUPS) return null;
      lookups += 1;
      let detail;
      try {
        detail = await client.get(`/v1/listings/${encodeURIComponent(next.value.id)}`);
      } catch (err) {
        if (err instanceof CrosslyError && err.status === 404) continue;
        throw err;
      }
      for (const p of detail?.platformListings ?? []) if (p.platformListingId) found.set(p.platformListingId, next.value.id);
      if (found.has(slug)) return found.get(slug);
    }
  };
}
