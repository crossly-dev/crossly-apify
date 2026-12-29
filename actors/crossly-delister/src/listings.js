// Which listings a run acts on: ids, SKUs, rows of an Apify dataset, or a filter over the account's listings.
//   GET /v1/listings   listListings   page / limit list, filters: sku, platform, status, tag, listedDaysMin/Max, noPriceChangeDays
import { idempotencyKeyFor } from './shared/client.js';
import { FatalRunError, readInt, readString, readStringList } from './shared/input.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s) => typeof s === 'string' && UUID.test(s.trim());

/** Reads the selection fields. Nothing selected is an error: a write Actor never defaults to "every listing". */
export function readSelection(input, { defaultMax = 100 } = {}) {
  const listingIds = readStringList(input, 'listingIds');
  const bad = listingIds.find((id) => !isUuid(id));
  if (bad) throw new FatalRunError(`"listingIds" must hold Crossly listing ids (UUIDs); "${bad.slice(0, 40)}" is not one. Use "skus" to select by SKU.`);
  const sel = {
    listingIds,
    skus: readStringList(input, 'skus'),
    datasetId: readString(input, 'datasetId', { maxLength: 200 }),
    platform: readString(input, 'platform', { maxLength: 60 }).toLowerCase(),
    status: readString(input, 'status', { maxLength: 40 }),
    tag: readString(input, 'tag', { maxLength: 100 }),
    listedDaysMin: readInt(input, 'listedDaysMin', { fallback: undefined, min: 0, max: 5000 }),
    listedDaysMax: readInt(input, 'listedDaysMax', { fallback: undefined, min: 0, max: 5000 }),
    noPriceChangeDays: readInt(input, 'noPriceChangeDays', { fallback: undefined, min: 1, max: 5000 }),
    maxListings: readInt(input, 'maxListings', { fallback: defaultMax, min: 1, max: 1000 }),
  };
  sel.hasFilter = Boolean(sel.platform || sel.status || sel.tag || sel.listedDaysMin !== undefined || sel.listedDaysMax !== undefined || sel.noPriceChangeDays !== undefined);
  return sel;
}

/** Throws unless the run has something to act on. `extraFilter` lets an Actor count its own field (like listedDaysMin) as a filter. */
export function requireSelection(sel, { extraFilter = false } = {}) {
  const any = sel.listingIds.length || sel.skus.length || sel.datasetId || sel.hasFilter || extraFilter;
  if (!any) {
    throw new FatalRunError(
      'Nothing selected. Give "listingIds", "skus", a "datasetId", or a filter (marketplace, tag, days listed, days without a price change).',
    );
  }
}

const first = (...vals) => vals.find((v) => typeof v === 'string' && v.trim())?.trim();

/** A dataset row may name the listing as listingId, id or sku. */
export function refFromRow(row) {
  if (typeof row === 'string') return isUuid(row) ? { id: row.trim() } : { sku: row.trim() };
  const id = first(row?.listingId, row?.id);
  if (id && isUuid(id)) return { id };
  const sku = first(row?.sku, row?.SKU);
  if (sku) return { sku };
  return { error: 'The row has no listingId, id or sku' };
}

const brief = (l) => ({
  id: l.id,
  sku: l.sku ?? null,
  title: l.title ?? l.name ?? null,
  price: l.price ?? null,
  currency: l.currency ?? null,
  status: l.status ?? null,
  daysListed: l.daysListed ?? null,
});

export const labelOf = (l) => l.sku || l.title || l.id || '(unknown)';

/**
 * Yields { id, sku?, title?, price?, ... } for each selected listing, once each, at most sel.maxListings.
 * A reference that cannot be resolved is yielded as { error, ref } so the caller reports it as a failed row.
 * Without a client (no token) only ids are known: SKUs and filters cannot be read, filters throw.
 */
export async function* selectListings(client, io, sel) {
  const seen = new Set();
  let count = 0;
  const fresh = (l) => {
    if (l.id) {
      if (seen.has(l.id)) return false;
      seen.add(l.id);
    }
    return true;
  };
  const refs = [];
  for (const id of sel.listingIds) refs.push({ id });
  for (const sku of sel.skus) refs.push({ sku });
  if (sel.datasetId) for await (const row of io.readDataset(sel.datasetId)) refs.push(refFromRow(row));

  for (const ref of refs) {
    if (count >= sel.maxListings) return;
    if (ref.error) {
      count += 1;
      yield { error: ref.error, ref };
    } else if (ref.id) {
      if (fresh(ref)) {
        count += 1;
        yield { id: ref.id };
      }
    } else if (!client) {
      count += 1;
      yield { sku: ref.sku, offline: true };
    } else {
      let found;
      try {
        const page = await client.get('/v1/listings', { sku: ref.sku, limit: 2 });
        found = Array.isArray(page?.data) ? page.data : [];
      } catch (err) {
        count += 1;
        yield { sku: ref.sku, error: `Could not look up the SKU: ${err.message}`, ref };
        continue;
      }
      count += 1;
      if (found.length === 0) yield { sku: ref.sku, error: `No listing has the SKU "${ref.sku}"`, ref };
      else if (found.length > 1) yield { sku: ref.sku, error: `More than one listing has the SKU "${ref.sku}": use its listing id`, ref };
      else if (fresh(found[0])) yield brief(found[0]);
      else count -= 1;
    }
  }

  if (sel.hasFilter) {
    if (!client) throw new FatalRunError('Selecting by marketplace, tag or age needs a Crossly token: the listings have to be read. Use "listingIds" for an offline dry run.');
    const query = {
      platform: sel.platform,
      status: sel.status,
      tag: sel.tag,
      listedDaysMin: sel.listedDaysMin,
      listedDaysMax: sel.listedDaysMax,
      noPriceChangeDays: sel.noPriceChangeDays,
      sortBy: 'days_listed',
      sortOrder: 'desc',
    };
    for await (const l of client.paginate('/v1/listings', { query, maxItems: Math.max(1, sel.maxListings - count) })) {
      if (count >= sel.maxListings) return;
      if (!l?.id || !fresh(l)) continue;
      count += 1;
      yield brief(l);
    }
  }
}

/** Every selected listing (a list), for Actors that book or send them together. */
export async function collectListings(client, io, sel) {
  const out = [];
  for await (const l of selectListings(client, io, sel)) out.push(l);
  return out;
}

/** The marketplaces a listing is live on, from GET /v1/listings/{id} (getListing): platformListings[].platform where status is active. */
export async function liveMarketplaces(client, id) {
  const l = await client.get(`/v1/listings/${encodeURIComponent(id)}`);
  const rows = Array.isArray(l?.platformListings) ? l.platformListings : [];
  const live = rows.filter((p) => p?.status === 'active' && p.platform).map((p) => String(p.platform).toLowerCase());
  return { live: [...new Set(live)], listing: brief(l ?? {}) };
}

/** A list of marketplace ids from input: lower case, "all" and "*" refused. */
export function readPlatforms(input, key, { required = false } = {}) {
  const list = readStringList(input, key).map((p) => p.toLowerCase());
  if (list.some((p) => p === 'all' || p === '*')) {
    throw new FatalRunError(`"${key}" must name each marketplace (for example ebay), never "all".`);
  }
  if (required && list.length === 0) {
    throw new FatalRunError(`"${key}" is empty. Name the marketplaces this run may act on, for example ["ebay"].`);
  }
  return list;
}

/**
 * A POST that only previews (it changes nothing in Crossly). The client wants an Idempotency-Key on every POST;
 * scoping it to this run means a repeated preview inside the run is replayed, and a later run asks again.
 */
export async function postPreview(client, io, path, body) {
  const res = await client.write('POST', path, body, idempotencyKeyFor(body, `${io.runScope}:preview:${path}`));
  return res.data;
}
