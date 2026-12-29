// Crossly Offer Auto Responder. Answers the open offers on the seller's listings by rule: accept at or above X% of
// the listing price, counter at Y% of it, decline below Z%. Never accepts or counters below the listing's offer
// floor. Accepting an offer completes a sale at that price; a counter or a decline is seen by the buyer. Buyer
// personal data is never read into a row.
//
// Two kinds of offer, two routes (verified against Crossly's route code at origin/main, 2026-12-29; src/sources.js
// explains how each offer is found and how a marketplace offer is tied to its conversation):
//   marketplace offer  POST /v1/inbox/{conversationId}/offer  { action, counterAmount }   counterAmount in DOLLARS
//                      scope inbox:write (api-v1 routes/v1/write/inbox.ts, wrapped in withIdempotency)
//   own-shop offer     POST /v1/offers/{id}/respond           { action, counterCents }    cents
//                      scope inbox:write (api-v1 routes/v1/write/offers.ts, wrapped in withIdempotency)
// An offer with no way to be answered is reported with the reason and never sent.
//
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET  /v1/me                         getMe                    token and scope check
//   GET  /v1/offers/received            listOfferReceived        marketplace offers (page, limit, platform)
//   GET  /v1/inbox                      listInbox                conversations holding a pending offer
//   GET  /v1/inbox/{id}                 getInbox                 the price of the item on that marketplace (itemPrice)
//   POST /v1/inbox/{id}/offer           createInboxOffer         accept | counter | decline a marketplace offer
//   GET  /v1/offers                     listOffers               offers on the seller's own shop (status=pending)
//   POST /v1/offers/{id}/respond        createOfferRespond       accept | decline | counter (counterCents)
//   GET  /v1/listings                   listListings             find a shop offer's listing id (platform=crossly)
//   GET  /v1/listings/{id}              getListing               the listing's platform rows (slug to listing id)
//   GET  /v1/listings/{id}/offer-floor  getListingOfferFloor     floorCents: the lowest gross price, in cents
//
// Every write goes through applyChanges (src/shared/writes.js): dry run by default, confirmChanges to apply,
// an Idempotency-Key per write, one result row per change, a cap per run. Declining ends an offer, so it is
// destructive and runs only with allowDelete ("Allow declining").
import { FatalRunError, checkToken, readInt, readString, readToken } from './shared/input.js';
import { clientFor } from './shared/runtime.js';
import { applyChanges, readWriteOptions, summarizeChanges } from './shared/writes.js';
import { WHOLE_DOLLAR_PLATFORMS, loadOfferThreads, marketplaceOffers, offerFloor, platformRefusal, shopOffers, slugResolver, threadFor, threadPrice } from './sources.js';

export const DEMO_OFFERS = [
  { kind: 'marketplace', id: 'demo-offer-1', title: 'Demo item A (sample data)', platform: 'demo', conversationId: 'demo-conversation-1', offerCents: 5200, priceCents: 5500, floorCents: 4000 },
  { kind: 'marketplace', id: 'demo-offer-2', title: 'Demo item B (sample data)', platform: 'demo', conversationId: 'demo-conversation-2', offerCents: 3300, priceCents: 5000, floorCents: 4000 },
  { kind: 'shop', id: 'demo-offer-3', title: 'Demo item C (sample data)', platform: 'crossly', offerCents: 1500, priceCents: 4000, floorCents: 2500 },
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
    maxThreads: readInt(input, 'maxConversationsToScan', { fallback: 500, min: 1, max: 5000 }),
  };
}

const pct = (n, d) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);

/** The decision for one open offer. Pure: the same inputs give the same answer. `rule` names the rule that matched. */
export function decide({ offerCents, priceCents, floorCents }, rules) {
  const percent = (offerCents / priceCents) * 100;
  const floor = Number.isFinite(floorCents) ? floorCents : 0;
  if (rules.decline !== undefined && percent < rules.decline) return { action: 'decline', rule: `decline below ${rules.decline}%`, note: `${pct(offerCents, priceCents)}% of the price is below ${rules.decline}%` };
  const counterTo = rules.counter === undefined ? undefined : Math.max(Math.round((priceCents * rules.counter) / 100), floor);
  if (rules.accept !== undefined && percent >= rules.accept) {
    if (offerCents >= floor) return { action: 'accept', rule: `accept at or above ${rules.accept}%`, note: `${pct(offerCents, priceCents)}% of the price meets ${rules.accept}%` };
    if (counterTo === undefined || counterTo <= offerCents) return { action: 'skip', rule: 'none', note: 'Below your floor and no counter rule applies' };
    if (counterTo > priceCents) return { action: 'skip', rule: 'none', note: 'Your floor is above the listing price' };
    return { action: 'counter', counterCents: counterTo, rule: `accept at or above ${rules.accept}%, held at the floor`, note: `Meets ${rules.accept}% but is below your floor of ${floor} cents: countered at the floor or your counter price` };
  }
  if (counterTo === undefined) return { action: 'skip', rule: 'none', note: `${pct(offerCents, priceCents)}% of the price: no rule applies` };
  if (counterTo <= offerCents) return { action: 'skip', rule: 'none', note: `The offer is already at or above the counter price of ${counterTo} cents` };
  if (counterTo > priceCents) return { action: 'skip', rule: 'none', note: 'Your floor is above the listing price' };
  return { action: 'counter', counterCents: counterTo, rule: `counter at ${rules.counter}%`, note: `${pct(offerCents, priceCents)}% of the price: countered at ${counterTo} cents` };
}

const VERB = { accept: 'accept_offer', counter: 'counter_offer', decline: 'decline_offer' };
const AFTER = { accept: 'accepted', counter: 'countered', decline: 'declined' };

/** The route and body that answer one offer. Marketplace: dollars in the conversation route. Shop: cents. */
export function requestFor(o, d) {
  if (o.kind === 'shop') {
    return { path: `/v1/offers/${encodeURIComponent(o.id)}/respond`, body: d.action === 'counter' ? { action: 'counter', counterCents: d.counterCents } : { action: d.action } };
  }
  return { path: `/v1/inbox/${encodeURIComponent(o.conversationId)}/offer`, body: d.action === 'counter' ? { action: 'counter', counterAmount: d.counterCents / 100 } : { action: d.action } };
}

/** The "an unanswerable offer" row: reported, never sent. */
const notAnswered = (base, before, reason) => ({ ...base, action: 'respond_offer', before, after: { status: 'open' }, noop: true, note: `Not answered: ${reason}` });

/**
 * Turns offers into planned changes. `source` yields
 * { kind: 'marketplace'|'shop', id, title, platform, listingId?, offerCents, priceCents?, floorCents?, conversationId?,
 *   slug?, unanswerable? }. `ctx` carries { client, threads, slugToListing } (all absent in the offline demo).
 */
export async function* planChanges(source, rules, ctx = {}) {
  const { client } = ctx;
  for await (const o of source) {
    const base = { targetType: 'offer', targetId: o.id, label: o.title ?? undefined };
    const raw = { status: 'open', kind: o.kind === 'shop' ? 'own_shop' : 'marketplace', platform: o.platform, offerCents: o.offerCents };
    if (o.unanswerable) {
      yield notAnswered(base, raw, o.unanswerable);
      continue;
    }
    let priceCents = o.priceCents;
    let floorCents = o.floorCents;
    let conversationId = o.conversationId;
    try {
      if (o.kind === 'marketplace' && conversationId === undefined) {
        const link = threadFor(ctx.threads, o);
        if (link.reason) {
          yield notAnswered(base, raw, link.reason);
          continue;
        }
        conversationId = link.conversationId;
        if (priceCents === undefined) {
          const t = await threadPrice(client, conversationId);
          if (t.currency && t.currency !== 'USD') {
            yield notAnswered(base, raw, `the listing is priced in ${t.currency}, and the offer floor is only compared in US dollars`);
            continue;
          }
          priceCents = t.priceCents;
        }
      }
      if (!(priceCents > 0)) {
        yield { ...base, action: 'respond_offer', before: raw, error: 'The listing price is unknown, so the offer cannot be judged' };
        continue;
      }
      let d = decide({ offerCents: o.offerCents, priceCents, floorCents: 0 }, rules);
      if (d.action === 'accept' || d.action === 'counter') {
        if (floorCents === undefined) {
          let listingId = o.listingId;
          if (o.kind === 'shop') listingId = await ctx.slugToListing(o.slug);
          if (!listingId) {
            yield notAnswered(base, raw, 'the listing was not found, so your offer floor cannot be read and nothing is accepted or countered without it');
            continue;
          }
          floorCents = await offerFloor(client, listingId, o.platform);
        }
        d = decide({ offerCents: o.offerCents, priceCents, floorCents }, rules);
      }
      if (d.action === 'counter' && WHOLE_DOLLAR_PLATFORMS.has(o.platform)) {
        d = { ...d, counterCents: Math.ceil(d.counterCents / 100) * 100 };
        if (d.counterCents > priceCents) d = { action: 'skip', rule: 'none', note: 'The counter rounded up to a whole dollar would exceed the listing price' };
      }
      const before = { ...raw, listingPriceCents: priceCents, floorCents: floorCents ?? null, offerPercent: pct(o.offerCents, priceCents) };
      if (d.action === 'skip') {
        yield { ...base, action: 'respond_offer', before, after: { status: 'open', rule: d.rule }, noop: true, note: d.note };
        continue;
      }
      const refusal = o.kind === 'marketplace' ? platformRefusal(o.platform, d.action) : null;
      if (refusal) {
        yield notAnswered(base, before, refusal);
        continue;
      }
      const { path, body } = requestFor({ ...o, conversationId }, d);
      const after = { status: AFTER[d.action], ...(d.counterCents ? { counterCents: d.counterCents } : {}), rule: d.rule };
      yield {
        ...base,
        action: VERB[d.action],
        before,
        after,
        destructive: d.action === 'decline',
        note: d.note,
        keyBody: { action: VERB[d.action], id: o.id, counterCents: d.counterCents ?? null },
        apply: async (key) => {
          const res = await client.write('POST', path, body, key);
          const sent = o.kind === 'marketplace' ? 'Sent to the marketplace' : null;
          return { after, note: res.replayed ? 'Already applied (replayed)' : [d.note, sent].filter(Boolean).join('. ') };
        },
      };
    } catch (err) {
      yield { ...base, action: 'respond_offer', before: raw, error: `Could not read what the offer needs: ${err.message}` };
    }
  }
}

async function* allOffers(client, options, now) {
  if (options.platform !== 'crossly') yield* marketplaceOffers(client, { platform: options.platform, maxScan: options.maxScan, now });
  if (!options.platform || options.platform === 'crossly') yield* shopOffers(client, { now });
}

export async function run(io) {
  const options = readOptions(io.input);
  const rules = { accept: options.accept, counter: options.counter, decline: options.decline };
  let client = null;
  let source;
  const ctx = {};
  if (options.token) {
    client = clientFor(io, options.token);
    await checkToken(client, { anyOf: [options.write.live ? 'inbox:write' : 'inbox:read'] });
    ctx.client = client;
    ctx.threads = options.platform === 'crossly' ? new Map() : await loadOfferThreads(client, { maxScan: options.maxThreads });
    ctx.slugToListing = slugResolver(client);
    source = allOffers(client, options, io.now());
  } else {
    io.log.warning('No Crossly token: an offline dry run on sample offers. Nothing was read from Crossly.');
    source = DEMO_OFFERS;
  }
  const { counts, fatal } = await applyChanges({
    changes: planChanges(source, rules, ctx),
    options: options.write,
    push: io.push,
    scope: io.runScope,
    onProgress: async (c) => io.status(`Read ${c.read} offers...`),
  });
  await io.setValue('SUMMARY', { dryRun: !options.write.live, demo: !options.token, rules, ...counts, stoppedEarly: fatal ?? null });
  return { message: summarizeChanges(counts, { live: options.write.live, fatal }), failed: Boolean(fatal) };
}
