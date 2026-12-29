// Crossly Offer Auto Responder. Answers the open offers on the seller's listings by rule: accept at or above X% of
// the listing price, counter at Y% of it, decline below Z%. Never accepts or counters below the listing's offer
// floor. Accepting an offer completes a sale at that price. Buyer personal data is never read into a row.
//
// NOT VERIFIED, DO NOT PUBLISH (checked against Crossly's route code on 2026-12-29). The read and the write below
// are about two different kinds of offer, so a live run cannot answer anything:
//   - GET /v1/offers/received lists offers buyers made on the marketplaces (table cross_platform_offers; api-v1
//     routes/v1/read/offers.ts, api-engage services/offers/received-read.ts). Its ids are that table's ids.
//   - POST /v1/offers/{id}/respond looks the id up among the offers made on the seller's own Crossly shop only
//     (table crossly_offers, status `pending`; api-v1 routes/v1/write/offers.ts) and answers 404 for any other id.
// A marketplace offer is answered through its conversation: POST /v1/inbox/{conversationId}/offer or
// POST /v1/inbox/conversations/{conversationId}/offer-action, body { action, counterAmount } with counterAmount in
// the listing currency (not cents), scope inbox:write. GET /v1/offers/received carries no conversation id, so this
// Actor has to be rebuilt on the conversation list before it can go public. Crossly-shop offers are listed by
// GET /v1/offers?status=pending ({ offers: [{ id, amountCents, listedTotalCents, items, expiresAt }] }).
//
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET  /v1/me                        getMe               token and scope check
//   GET  /v1/offers/received           listOfferReceived   the offers to answer (page, limit, platform)
//   GET  /v1/listings/{id}             getListing          the listing price
//   GET  /v1/listings/{id}/offer-floor getListingOfferFloor the lowest price an offer may be accepted or countered at
//   POST /v1/offers/{id}/respond       createOfferRespond  accept | decline | counter (with counterCents)
//
// Every write goes through applyChanges (src/shared/writes.js): dry run by default, confirmChanges to apply,
// an Idempotency-Key per write, one result row per change, a cap per run. Declining ends an offer, so it is
// destructive and runs only with allowDelete ("Allow declining").
import { FatalRunError, checkToken, readInt, readString, readToken } from './shared/input.js';
import { clientFor } from './shared/runtime.js';
import { applyChanges, readWriteOptions, summarizeChanges } from './shared/writes.js';

export const DEMO_OFFERS = [
  { id: 'demo-offer-1', title: 'Demo item A (sample data)', offerCents: 5200, listingPriceCents: 5500, floorCents: 4000 },
  { id: 'demo-offer-2', title: 'Demo item B (sample data)', offerCents: 3300, listingPriceCents: 5000, floorCents: 4000 },
  { id: 'demo-offer-3', title: 'Demo item C (sample data)', offerCents: 1500, listingPriceCents: 4000, floorCents: 2500 },
];

const optionalPercent = (input, key, { min = 1, max = 100 } = {}) => readInt(input, key, { fallback: undefined, min, max });

export function readOptions(input) {
  const write = readWriteOptions(input, { defaultMaxChanges: 10, hardMaxChanges: 100 });
  const accept = optionalPercent(input, 'acceptAtOrAbovePercent');
  const counter = optionalPercent(input, 'counterAtPercent');
  const decline = optionalPercent(input, 'declineBelowPercent');
  if (accept === undefined && counter === undefined && decline === undefined) {
    throw new FatalRunError('Nothing to do: set at least one of "acceptAtOrAbovePercent", "counterAtPercent" or "declineBelowPercent".');
  }
  if (decline !== undefined && accept !== undefined && decline >= accept) {
    throw new FatalRunError('"declineBelowPercent" must be lower than "acceptAtOrAbovePercent".');
  }
  if (decline !== undefined && counter !== undefined && counter < decline) {
    throw new FatalRunError('"counterAtPercent" must not be lower than "declineBelowPercent".');
  }
  return {
    token: readToken(input, { required: write.live }),
    write,
    accept,
    counter,
    decline,
    platform: readString(input, 'platform', { maxLength: 40 }),
    maxScan: readInt(input, 'maxOffersToScan', { fallback: 200, min: 1, max: 2000 }),
  };
}

const pct = (n, d) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);

/** The decision for one open offer. Pure: the same inputs give the same answer. */
export function decide({ offerCents, priceCents, floorCents }, rules) {
  const percent = (offerCents / priceCents) * 100;
  const floor = Number.isFinite(floorCents) ? floorCents : 0;
  if (rules.decline !== undefined && percent < rules.decline) return { action: 'decline', note: `${pct(offerCents, priceCents)}% of the price is below ${rules.decline}%` };
  const counterTo = rules.counter === undefined ? undefined : Math.max(Math.round((priceCents * rules.counter) / 100), floor);
  if (rules.accept !== undefined && percent >= rules.accept) {
    if (offerCents >= floor) return { action: 'accept', note: `${pct(offerCents, priceCents)}% of the price meets ${rules.accept}%` };
    if (counterTo === undefined || counterTo <= offerCents) return { action: 'skip', note: 'Below your floor and no counter rule applies' };
    return { action: 'counter', counterCents: counterTo, note: `Meets ${rules.accept}% but is below your floor of ${floor} cents: countered at the floor or your counter price` };
  }
  if (counterTo === undefined) return { action: 'skip', note: `${pct(offerCents, priceCents)}% of the price: no rule applies` };
  if (counterTo <= offerCents) return { action: 'skip', note: `The offer is already at or above the counter price of ${counterTo} cents` };
  if (counterTo > priceCents) return { action: 'skip', note: 'Your floor is above the listing price' };
  return { action: 'counter', counterCents: counterTo, note: `${pct(offerCents, priceCents)}% of the price: countered at ${counterTo} cents` };
}

const VERB = { accept: 'accept_offer', counter: 'counter_offer', decline: 'decline_offer' };
const AFTER = { accept: 'accepted', counter: 'countered', decline: 'declined' };

/** Turns open offers into planned changes. `source` yields { id, title, platform, listingId, offerCents, priceCents?, floorCents? }. */
export async function* planChanges(source, rules, client) {
  for await (const o of source) {
    const base = { targetType: 'offer', targetId: o.id, label: o.title ?? undefined };
    let priceCents = o.priceCents;
    let floorCents = o.floorCents;
    try {
      if (client && priceCents === undefined && o.listingId) {
        const listing = await client.get(`/v1/listings/${encodeURIComponent(o.listingId)}`);
        const price = Number.parseFloat((listing?.data ?? listing)?.price);
        priceCents = Number.isFinite(price) ? Math.round(price * 100) : undefined;
      }
      if (!(priceCents > 0)) {
        yield { ...base, action: 'respond_offer', error: 'The listing price is unknown, so the offer cannot be judged' };
        continue;
      }
      const needsFloor = rules.accept !== undefined || rules.counter !== undefined;
      if (client && floorCents === undefined && needsFloor && o.listingId) {
        const f = await client.get(`/v1/listings/${encodeURIComponent(o.listingId)}/offer-floor`, { platform: o.platform });
        floorCents = Number.isFinite((f?.data ?? f)?.floorCents) ? (f?.data ?? f).floorCents : null;
      }
    } catch (err) {
      yield { ...base, action: 'respond_offer', error: `Could not read the listing: ${err.message}` };
      continue;
    }
    const d = decide({ offerCents: o.offerCents, priceCents, floorCents }, rules);
    const before = { status: 'open', offerCents: o.offerCents, listingPriceCents: priceCents, floorCents: floorCents ?? null, offerPercent: pct(o.offerCents, priceCents) };
    if (d.action === 'skip') {
      yield { ...base, action: 'respond_offer', before, after: { status: 'open' }, noop: true, note: d.note };
      continue;
    }
    const body = d.action === 'counter' ? { action: 'counter', counterCents: d.counterCents } : { action: d.action };
    yield {
      ...base,
      action: VERB[d.action],
      before,
      after: { status: AFTER[d.action], ...(d.counterCents ? { counterCents: d.counterCents } : {}) },
      destructive: d.action === 'decline',
      note: d.note,
      keyBody: { action: VERB[d.action], id: o.id, counterCents: d.counterCents ?? null },
      apply: async (key) => {
        const res = await client.write('POST', `/v1/offers/${encodeURIComponent(o.id)}/respond`, body, key);
        return { after: { status: res.data?.status ?? AFTER[d.action], ...(d.counterCents ? { counterCents: d.counterCents } : {}) }, note: res.replayed ? 'Already applied (replayed)' : d.note };
      },
    };
  }
}

async function* openOffers(client, options, now) {
  for await (const o of client.paginate('/v1/offers/received', { query: { platform: options.platform || undefined }, maxItems: options.maxScan })) {
    if (o.status !== 'open') continue;
    if (o.expiresAt && Date.parse(o.expiresAt) <= now) continue;
    if (!Number.isFinite(o.offerCents)) continue;
    yield { id: o.id, title: o.title, platform: o.platform, listingId: o.listingId, offerCents: o.offerCents };
  }
}

export async function run(io) {
  const options = readOptions(io.input);
  const rules = { accept: options.accept, counter: options.counter, decline: options.decline };
  let client = null;
  let source;
  if (options.token) {
    client = clientFor(io, options.token);
    await checkToken(client, { anyOf: options.write.live ? ['inbox:write', 'offers:write'] : ['inbox:read', 'offers:read'] });
    source = openOffers(client, options, io.now());
  } else {
    io.log.warning('No Crossly token: an offline dry run on sample offers. Nothing was read from Crossly.');
    source = DEMO_OFFERS;
  }
  const { counts, fatal } = await applyChanges({
    changes: planChanges(source, rules, client),
    options: options.write,
    push: io.push,
    scope: io.runScope,
    onProgress: async (c) => io.status(`Read ${c.read} offers...`),
  });
  await io.setValue('SUMMARY', { dryRun: !options.write.live, demo: !options.token, rules, ...counts, stoppedEarly: fatal ?? null });
  return { message: summarizeChanges(counts, { live: options.write.live, fatal }), failed: Boolean(fatal) };
}
