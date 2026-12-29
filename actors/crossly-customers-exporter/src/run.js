// Crossly Customers Exporter. Reads the seller's buyers (customers) with their order counts and totals. Read only.
// Buyer email, phone, address and real names are never output: a row holds the buyer's marketplace username
// (the "handle"), the marketplaces they bought on and the numbers.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET /v1/me                 getMe          token and scope check
//   GET /v1/customers          listCustomers  buyers grouped by username (search, page, limit)
//   GET /v1/customers/{handle} getCustomer    optional: first and last order, repeat buyer, returns (stats only is read)
import { FatalRunError, checkToken, readBool, readInt, readString } from './shared/input.js';
import { clientFor, runDemo } from './shared/runtime.js';

export const DEMO_ROWS = [
  { handle: 'demo_buyer_one', platforms: ['ebay'], totalOrders: 4, totalSpent: 212.5, ratingValue: 4.9, ratingCount: 31, ratingPlatform: 'ebay', firstOrderAt: null, lastOrderAt: null, daysSinceLastOrder: null, avgOrderValue: null, repeatBuyer: null, returnsCount: null, cancelledCount: null, offersCount: null },
  { handle: 'demo_buyer_two', platforms: ['poshmark', 'mercari'], totalOrders: 1, totalSpent: 38, ratingValue: null, ratingCount: null, ratingPlatform: null, firstOrderAt: null, lastOrderAt: null, daysSinceLastOrder: null, avgOrderValue: null, repeatBuyer: null, returnsCount: null, cancelledCount: null, offersCount: null },
];

export function readOptions(input) {
  const minSpent = input?.minTotalSpent;
  if (minSpent !== undefined && minSpent !== null && minSpent !== '' && !(Number.isFinite(Number(minSpent)) && Number(minSpent) >= 0)) {
    throw new FatalRunError('"minTotalSpent" must be a number, 0 or more.');
  }
  return {
    token: typeof input?.crosslyToken === 'string' ? input.crosslyToken.trim() : '',
    search: readString(input, 'search', { maxLength: 100 }),
    minOrders: readInt(input, 'minOrders', { fallback: 0, min: 0 }),
    minSpent: minSpent === undefined || minSpent === null || minSpent === '' ? 0 : Number(minSpent),
    withStats: readBool(input, 'includeOrderStats', false),
    maxStatsLookups: readInt(input, 'maxStatsLookups', { fallback: 200, min: 0, max: 5000 }),
    maxItems: readInt(input, 'maxItems', { fallback: 1000, min: 0 }),
  };
}

const EMPTY_STATS = { firstOrderAt: null, lastOrderAt: null, daysSinceLastOrder: null, avgOrderValue: null, repeatBuyer: null, returnsCount: null, cancelledCount: null, offersCount: null };

/** One API row -> one dataset row. Only whitelisted fields are copied: nothing else can leak. */
export const toRow = (c, stats) => ({
  handle: c.normalizedHandle,
  platforms: Array.isArray(c.platforms) ? c.platforms : [],
  totalOrders: c.totalOrders ?? 0,
  totalSpent: c.totalSpent ?? 0,
  ratingValue: c.bestRating?.value ?? null,
  ratingCount: c.bestRating?.count ?? null,
  ratingPlatform: c.bestRating?.platform ?? null,
  ...(stats
    ? {
        firstOrderAt: stats.firstOrderAt ?? null,
        lastOrderAt: stats.lastOrderAt ?? null,
        daysSinceLastOrder: stats.daysSinceLastOrder ?? null,
        avgOrderValue: stats.avgOrderValue ?? null,
        repeatBuyer: stats.repeatBuyer ?? null,
        returnsCount: stats.returnsCount ?? null,
        cancelledCount: stats.cancelledCount ?? null,
        offersCount: stats.offersCount ?? null,
      }
    : EMPTY_STATS),
});

export async function run(io) {
  const options = readOptions(io.input);
  if (!options.token) return runDemo(io, DEMO_ROWS, 'customers');

  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: ['customers:read'] });

  let written = 0;
  let lookups = 0;
  let read = 0;
  for await (const c of client.paginate('/v1/customers', { query: { search: options.search || undefined }, maxItems: 0 })) {
    read += 1;
    if (!c?.normalizedHandle) continue;
    if ((c.totalOrders ?? 0) < options.minOrders || (c.totalSpent ?? 0) < options.minSpent) continue;
    let stats = null;
    if (options.withStats && lookups < options.maxStatsLookups) {
      lookups += 1;
      try {
        const detail = await client.get(`/v1/customers/${encodeURIComponent(c.normalizedHandle)}`);
        stats = (detail?.data ?? detail)?.stats ?? null;
      } catch (err) {
        io.log.warning(`Could not read the order stats of one customer: ${err.message}`);
      }
    }
    await io.push(toRow(c, stats));
    written += 1;
    if (written % 500 === 0) io.status(`Read ${written} customers...`);
    if (options.maxItems > 0 && written >= options.maxItems) break;
  }
  await io.setValue('SUMMARY', { rows: written, customersRead: read, statsLookups: lookups });
  return { message: `Exported ${written} customer(s).` };
}
