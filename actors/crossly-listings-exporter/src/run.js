// Crossly Listings Exporter: the seller's listings, with the status and link of each marketplace copy -> dataset.
// Read only. Crossly operations used (https://crossly.net/openapi/seller.json):
//   GET /v1/me              getMe         token and scope check
//   GET /v1/listings        listListings  page, limit, status, platform, sku, updatedSince, tag, stillLive
//   GET /v1/listings/{id}   getListing    the listing's platformListings (one per marketplace it is on)
import { toNumber } from './shared/format.js';
import { checkToken, describeError, isFatalApiError, readBool, readDate, readEnum, readInt, readString, readStringList, readToken } from './shared/input.js';
import { clientFor, runDemo } from './shared/runtime.js';

export function readOptions(input) {
  return {
    token: readToken(input),
    status: readString(input, 'status', { maxLength: 40 }),
    platform: readString(input, 'platform', { maxLength: 40 }),
    sku: readString(input, 'sku', { maxLength: 80 }),
    updatedSince: readDate(input, 'updatedSince'),
    tags: readStringList(input, 'tags'),
    stillLive: readBool(input, 'stillLive', false),
    includeMarketplaces: readBool(input, 'includeMarketplaces', true),
    rowPer: readEnum(input, 'rowPer', ['listing', 'marketplace'], 'listing'),
    maxItems: readInt(input, 'maxItems', { fallback: 0, min: 0 }),
  };
}

/** One platformListings entry -> the part of it a seller wants in a sheet. */
export const toMarketplace = (p) => ({
  platform: p.platform ?? null,
  status: p.status ?? null,
  url: p.platformListingUrl ?? null,
  marketplaceListingId: p.platformListingId ?? null,
  quantity: toNumber(p.quantity),
  views: toNumber(p.views),
  favorites: toNumber(p.favorites),
  listedAt: p.listedAt ?? null,
  soldAt: p.soldAt ?? null,
  delistedAt: p.delistedAt ?? null,
  error: p.errorMessage ?? p.delistError ?? null,
});

/** One listing (+ its marketplace copies, or null when they were not read) -> one dataset row. */
export function toRow(listing, marketplaces) {
  const images = Array.isArray(listing.images) ? listing.images : [];
  return {
    id: listing.id,
    sku: listing.sku ?? null,
    title: listing.title ?? listing.name ?? null,
    status: listing.status ?? null,
    price: toNumber(listing.price),
    currency: listing.currency ?? null,
    quantity: toNumber(listing.quantity),
    quantityAvailable: toNumber(listing.quantityAvailable),
    brand: listing.brand ?? null,
    condition: listing.condition ?? null,
    size: listing.size ?? null,
    tags: Array.isArray(listing.tags) ? listing.tags : [],
    daysListed: toNumber(listing.daysListed),
    stale: listing.stale ?? null,
    qualityScore: toNumber(listing.qualityScore),
    avgAskingPrice: toNumber(listing.pricing?.avgAsking?.amount),
    avgSalePrice: toNumber(listing.pricing?.avgSale?.amount),
    imageUrl: images[0] ?? null,
    dashboardUrl: listing.dashboardUrl ?? null,
    clientReferenceId: listing.clientReferenceId ?? null,
    firstListedAt: listing.firstListedAt ?? null,
    lastPriceChangeAt: listing.lastPriceChangeAt ?? null,
    soldAt: listing.soldAt ?? null,
    delistedAt: listing.delistedAt ?? null,
    createdAt: listing.createdAt ?? null,
    updatedAt: listing.updatedAt ?? null,
    marketplaceCount: marketplaces ? marketplaces.length : null,
    liveOn: marketplaces ? marketplaces.filter((m) => m.status === 'active').map((m) => m.platform) : null,
    marketplaces,
  };
}

/** A listing row split into one row per marketplace copy (a listing on no marketplace keeps one row). */
export function splitByMarketplace(row) {
  const { marketplaces, ...listing } = row;
  const flat = (m) => ({
    ...listing,
    platform: m?.platform ?? null,
    marketplaceStatus: m?.status ?? null,
    marketplaceUrl: m?.url ?? null,
    marketplaceListingId: m?.marketplaceListingId ?? null,
    marketplaceQuantity: m?.quantity ?? null,
    views: m?.views ?? null,
    favorites: m?.favorites ?? null,
    listedAt: m?.listedAt ?? null,
    marketplaceSoldAt: m?.soldAt ?? null,
    marketplaceDelistedAt: m?.delistedAt ?? null,
    marketplaceError: m?.error ?? null,
  });
  return marketplaces && marketplaces.length ? marketplaces.map(flat) : [flat(null)];
}

const demoListing = {
  id: 'demo-0001', sku: 'DEMO-LV-501-3232', title: "Levi's 501 Original Fit Jeans 32x32 (sample data)", status: 'active', price: '45.00',
  currency: 'USD', quantity: 3, quantityAvailable: 2, brand: "Levi's", condition: 'good', size: '32x32', tags: ['denim'], daysListed: 57,
  stale: false, qualityScore: 86, pricing: { avgAsking: { amount: '46.50', currency: 'USD', count: 2 }, avgSale: { amount: '41.00', currency: 'USD', count: 4 } },
  images: ['https://example.com/photos/lv-501-front.jpg'], dashboardUrl: 'https://crossly.net/listings/demo-0001/edit',
  firstListedAt: '2026-11-02T15:04:11.000Z', lastPriceChangeAt: '2026-12-01T10:00:00.000Z', createdAt: '2026-11-01T18:22:40.000Z', updatedAt: '2026-12-20T09:10:05.000Z',
};
const demoMarketplaces = [
  { platform: 'ebay', status: 'active', platformListingUrl: 'https://example.com/itm/1234567890', platformListingId: '1234567890', quantity: 2, views: 140, favorites: 9, listedAt: '2026-11-02T15:04:11.000Z' },
  { platform: 'depop', status: 'active', platformListingUrl: 'https://example.com/products/demo-lv-501', platformListingId: 'demo-lv-501', quantity: 2, views: 61, favorites: 14, listedAt: '2026-11-03T08:30:00.000Z' },
].map(toMarketplace);
export const DEMO_ROWS = [toRow(demoListing, demoMarketplaces)];

export async function run(io) {
  const options = readOptions(io.input);
  if (!options.token) {
    return runDemo(io, options.rowPer === 'marketplace' ? DEMO_ROWS.flatMap(splitByMarketplace) : DEMO_ROWS, 'listing rows');
  }

  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: ['listings:read'] });

  const query = {
    status: options.status,
    platform: options.platform,
    sku: options.sku,
    updatedSince: options.updatedSince,
    tag: options.tags,
    stillLive: options.stillLive ? 'true' : undefined,
  };
  const counts = { listings: 0, rows: 0, detailErrors: 0 };
  for await (const listing of client.paginate('/v1/listings', { query, maxItems: options.maxItems })) {
    let marketplaces = null;
    if (options.includeMarketplaces) {
      try {
        const detail = await client.get(`/v1/listings/${encodeURIComponent(listing.id)}`);
        const rows = (detail?.data ?? detail)?.platformListings;
        marketplaces = Array.isArray(rows) ? rows.map(toMarketplace) : [];
      } catch (err) {
        // One unreadable listing must not lose the export; an error that would repeat for every listing must stop it.
        if (isFatalApiError(err)) throw err;
        counts.detailErrors += 1;
        io.log.warning(`Could not read the marketplace copies of listing ${listing.id}: ${describeError(err)}`);
      }
    }
    const row = toRow(listing, marketplaces);
    const out = options.rowPer === 'marketplace' ? splitByMarketplace(row) : [row];
    for (const r of out) await io.push(r);
    counts.listings += 1;
    counts.rows += out.length;
    if (counts.listings % 100 === 0) io.status(`Exported ${counts.listings} listings...`);
  }
  await io.setValue('SUMMARY', { ...counts, rowPer: options.rowPer, filters: query });
  const note = counts.detailErrors ? ` ${counts.detailErrors} listing(s) are missing their marketplace details (see the log).` : '';
  return { message: `Exported ${counts.listings} listing(s) as ${counts.rows} row(s).${note}` };
}
