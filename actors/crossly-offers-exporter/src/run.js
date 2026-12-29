// Crossly Offers Exporter. Reads the offers buyers made on the seller's listings, with the amount, the listing
// price and the status, for a date range. Read only. Buyer names, emails, phones, addresses and offer messages are
// never output.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET /v1/me                 getMe              token and scope check
//   GET /v1/offers/received    listOfferReceived  offers received on the connected marketplaces (page, limit, platform, createdSince)
//   GET /v1/offers             getOffer           offers on Crossly marketplace listings, bundles included (status, limit)
//   GET /v1/listings/{id}      getListing         the listing price, looked up once per listing
import { FatalRunError, checkToken, readBool, readDate, readEnum, readInt, readSince, readString, readStringList } from './shared/input.js';
import { clientFor, runDemo } from './shared/runtime.js';

export const STATUSES = ['open', 'accepted', 'declined', 'expired', 'countered', 'withdrawn'];

export const DEMO_ROWS = [
  { source: 'received', id: 'demo-offer-0001', platform: 'ebay', listingId: 'demo-listing-0001', title: 'Demo item (sample data, not from your account)', offerCents: 4200, counterCents: null, listingPriceCents: 5500, offerPercentOfPrice: 76.4, status: 'open', isBundle: false, receivedAt: '2026-12-20T09:15:00.000Z', expiresAt: '2026-12-21T09:15:00.000Z' },
  { source: 'received', id: 'demo-offer-0002', platform: 'poshmark', listingId: 'demo-listing-0002', title: 'Demo item two (sample data)', offerCents: 3000, counterCents: 3600, listingPriceCents: 4000, offerPercentOfPrice: 75, status: 'countered', isBundle: false, receivedAt: '2026-12-18T17:40:00.000Z', expiresAt: null },
  { source: 'crossly', id: 'demo-offer-0003', platform: 'crossly', listingId: null, title: null, offerCents: 9000, counterCents: null, listingPriceCents: 10000, offerPercentOfPrice: 90, status: 'accepted', isBundle: true, receivedAt: '2026-12-15T12:00:00.000Z', expiresAt: '2026-12-16T12:00:00.000Z' },
];

export function readOptions(input, now = Date.now()) {
  const since = readSince(input, { now });
  let until = readDate(input, 'until');
  // A bare date ("2026-12-31") means the whole day.
  if (until && /^\d{4}-\d{2}-\d{2}$/.test(String(input.until).trim())) until = new Date(Date.parse(until) + 86_399_999).toISOString();
  if (since && until && since > until) throw new FatalRunError('"since" is later than "until".');
  const statuses = readStringList(input, 'statuses').map((s) => s.toLowerCase());
  for (const s of statuses) if (!STATUSES.includes(s)) throw new FatalRunError(`Unknown status "${s}" in "statuses". Use: ${STATUSES.join(', ')}.`);
  return {
    token: typeof input?.crosslyToken === 'string' ? input.crosslyToken.trim() : '',
    source: readEnum(input, 'source', ['received', 'crossly', 'all'], 'received'),
    since,
    until,
    statuses,
    platform: readString(input, 'platform', { maxLength: 40 }),
    withListingPrice: readBool(input, 'includeListingPrice', true),
    maxItems: readInt(input, 'maxItems', { fallback: 1000, min: 0 }),
    maxListingLookups: readInt(input, 'maxListingLookups', { fallback: 300, min: 0, max: 5000 }),
  };
}

const percent = (offer, price) => (Number.isFinite(offer) && price > 0 ? Math.round((offer / price) * 1000) / 10 : null);
const normStatus = (s) => (s === 'pending' ? 'open' : String(s ?? '').toLowerCase());

/** An offer from GET /v1/offers/received -> one dataset row. No buyer field is read. */
export const receivedRow = (o, priceCents) => ({
  source: 'received',
  id: o.id,
  platform: o.platform ?? null,
  listingId: o.listingId ?? null,
  title: o.title ?? null,
  offerCents: o.offerCents ?? null,
  counterCents: o.counterCents ?? null,
  listingPriceCents: priceCents ?? null,
  offerPercentOfPrice: percent(o.offerCents, priceCents),
  status: normStatus(o.status),
  isBundle: false,
  receivedAt: o.receivedAt ?? o.createdAt ?? null,
  expiresAt: o.expiresAt ?? null,
});

/** An offer from GET /v1/offers -> one dataset row. The buyer's message is not read. */
export const croslyRow = (o) => ({
  source: 'crossly',
  id: o.id,
  platform: 'crossly',
  listingId: null,
  title: null,
  offerCents: o.amountCents ?? null,
  counterCents: null,
  listingPriceCents: o.listedTotalCents ?? null,
  offerPercentOfPrice: percent(o.amountCents, o.listedTotalCents),
  status: normStatus(o.status),
  isBundle: Boolean(o.isBundle),
  receivedAt: o.createdAt ?? null,
  expiresAt: o.expiresAt ?? null,
});

const inRange = (row, { since, until, statuses }) => {
  const t = Date.parse(row.receivedAt ?? '');
  if (since && !(t >= Date.parse(since))) return false;
  if (until && !(t <= Date.parse(until))) return false;
  return statuses.length === 0 || statuses.includes(row.status);
};

export async function run(io) {
  const options = readOptions(io.input, io.now());
  if (!options.token) return runDemo(io, DEMO_ROWS, 'offers');

  const client = clientFor(io, options.token);
  await checkToken(client, { anyOf: ['inbox:read', 'offers:read', 'messages:read'] });

  const prices = new Map();
  let lookups = 0;
  const priceOf = async (listingId) => {
    if (!options.withListingPrice || !listingId) return null;
    if (prices.has(listingId)) return prices.get(listingId);
    if (lookups >= options.maxListingLookups) return null;
    lookups += 1;
    let cents = null;
    try {
      const listing = await client.get(`/v1/listings/${encodeURIComponent(listingId)}`);
      const price = Number.parseFloat((listing?.data ?? listing)?.price);
      cents = Number.isFinite(price) ? Math.round(price * 100) : null;
    } catch (err) {
      io.log.warning(`Could not read the price of one listing: ${err.message}`);
    }
    prices.set(listingId, cents);
    return cents;
  };

  const counts = { received: 0, crossly: 0, skippedOutOfRange: 0 };
  const emit = async (row) => {
    if (!inRange(row, options)) return void (counts.skippedOutOfRange += 1);
    await io.push(row);
    counts[row.source] += 1;
  };

  if (options.source !== 'crossly') {
    const query = { platform: options.platform || undefined, createdSince: options.since };
    for await (const o of client.paginate('/v1/offers/received', { query, maxItems: options.maxItems })) {
      await emit(receivedRow(o, await priceOf(o.listingId)));
      if ((counts.received + counts.skippedOutOfRange) % 500 === 0) io.status(`Read ${counts.received} offers...`);
    }
  }
  if (options.source !== 'received' && (!options.platform || options.platform === 'crossly')) {
    const data = await client.get('/v1/offers', { limit: 200 });
    for (const o of (Array.isArray(data?.offers) ? data.offers : []).slice(0, options.maxItems || undefined)) await emit(croslyRow(o));
  }

  await io.setValue('SUMMARY', { ...counts, rows: counts.received + counts.crossly, listingPriceLookups: lookups });
  return { message: `Exported ${counts.received + counts.crossly} offer(s).` };
}
