// Turns source rows into planned changes (see applyChanges in src/shared/writes.js). Reads only.
import { toNumber } from './shared/format.js';
import { describeError, isFatalApiError } from './shared/input.js';

const MAX_PRICE = 1_000_000;
// A price is only pushed to a listing that can still sell. Anything else is reported and left alone.
const PRICEABLE = new Set(['active', 'draft']);

const text = (v) => (v === undefined || v === null ? '' : String(v).trim());
const isBlank = (v) => v === undefined || v === null || v === '';

/** "12", 12 -> 12; anything that is not a whole number >= 0 -> NaN. */
export function parseQuantity(v) {
  const n = typeof v === 'number' ? v : /^\d+$/.test(text(v)) ? Number(text(v)) : NaN;
  return Number.isInteger(n) && n >= 0 ? n : NaN;
}

/** 24.99, "24.99", "$24.99" -> 24.99; anything that is not a price above 0 -> NaN. */
export function parsePrice(v) {
  const n = typeof v === 'number' ? v : /^[^\d-]{0,3}\d+(\.\d{1,2})?$/.test(text(v)) ? Number(text(v).replace(/^[^\d]+/, '')) : NaN;
  return Number.isFinite(n) && n > 0 && n <= MAX_PRICE ? Math.round(n * 100) / 100 : NaN;
}

async function findItem(client, sku) {
  const data = await client.get('/v1/inventory', { sku, limit: 25 });
  return (Array.isArray(data?.data) ? data.data : []).filter((r) => r && r.sku === sku && r.status !== 'archived');
}

async function findListings(client, sku) {
  const data = await client.get('/v1/listings', { sku, limit: 25 });
  return (Array.isArray(data?.data) ? data.data : []).filter((r) => r && r.sku === sku);
}

/**
 * @param {AsyncIterable<object>} rows source rows
 * @param {object|null} client null = offline dry run: rows are validated, nothing is looked up
 * @param {{fields:{sku:string,quantity:string,price:string}, syncMarketplaces:boolean}} options
 */
export async function* plan(rows, client, options) {
  const seen = new Set();
  let index = -1;
  for await (const row of rows) {
    index += 1;
    const sku = text(row?.[options.fields.sku]);
    const rawQuantity = row?.[options.fields.quantity];
    const rawPrice = row?.[options.fields.price];
    const stock = { action: 'set_quantity', targetType: 'inventory_item', label: sku || `row ${index + 1}` };
    const price = { action: 'set_price', targetType: 'listing', label: sku || `row ${index + 1}` };

    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      yield { ...stock, action: 'read_row', error: 'The row is not an object' };
      continue;
    }
    if (!sku) {
      yield { ...stock, action: 'read_row', error: `The row has no "${options.fields.sku}"` };
      continue;
    }
    if (seen.has(sku)) {
      yield { ...stock, action: 'read_row', error: 'This SKU appears more than once in the source: only its first row is used' };
      continue;
    }
    seen.add(sku);
    if (isBlank(rawQuantity) && isBlank(rawPrice)) {
      yield { ...stock, action: 'read_row', error: `The row has neither "${options.fields.quantity}" nor "${options.fields.price}"` };
      continue;
    }

    try {
      if (!isBlank(rawQuantity)) {
        const quantity = parseQuantity(rawQuantity);
        if (Number.isNaN(quantity)) yield { ...stock, after: rawQuantity, error: `Quantity "${text(rawQuantity)}" is not a whole number, 0 or more` };
        else if (!client) yield { ...stock, after: quantity, destructive: quantity === 0 && options.syncMarketplaces };
        else {
          const items = await findItem(client, sku);
          if (items.length !== 1) {
            yield { ...stock, after: quantity, error: items.length ? `${items.length} inventory items have this SKU: make it unique first` : 'No inventory item has this SKU' };
          } else {
            const [item] = items;
            const before = toNumber(item.quantityAvailable);
            yield {
              ...stock,
              targetId: item.id,
              before,
              after: quantity,
              noop: before === quantity,
              // Stock 0 with marketplace sync ends the item's live listings: it needs "Allow stock 0".
              destructive: quantity === 0 && options.syncMarketplaces,
              apply: async (key) => {
                const body = { mode: 'set', items: [{ id: item.id, quantity }], syncMarketplaces: options.syncMarketplaces };
                const { data } = await client.write('POST', '/v1/inventory/bulk-quantity', body, key);
                if (data && data.affected === 0) return { note: 'Crossly reported no change (the item was already at this stock)' };
                return { note: data?.bulkJobId ? `Live listings are being updated (bulk job ${data.bulkJobId})` : undefined };
              },
            };
          }
        }
      }

      if (!isBlank(rawPrice)) {
        const amount = parsePrice(rawPrice);
        if (Number.isNaN(amount)) yield { ...price, after: rawPrice, error: `Price "${text(rawPrice)}" is not a number above 0` };
        else if (!client) yield { ...price, after: amount };
        else {
          const listings = await findListings(client, sku);
          if (listings.length === 0) yield { ...price, after: amount, error: 'No listing has this SKU' };
          for (const listing of listings) {
            const before = toNumber(listing.price);
            const base = { ...price, targetId: listing.id, before, after: amount };
            if (!PRICEABLE.has(listing.status)) yield { ...base, noop: true, note: `The listing is ${listing.status}: its price was left alone` };
            else {
              yield {
                ...base,
                noop: before === amount,
                apply: async (key) => {
                  const { data } = await client.write('PATCH', `/v1/listings/${encodeURIComponent(listing.id)}`, { changes: { price: amount } }, key);
                  const jobs = Array.isArray(data?.jobs) ? data.jobs.length : 0;
                  return { note: jobs ? `Pushed to ${jobs} live marketplace listing(s)` : undefined };
                },
              };
            }
          }
        }
      }
    } catch (err) {
      // A lookup failed. An error that would repeat for every row ends the run; anything else fails this row.
      if (isFatalApiError(err)) throw err;
      yield { ...stock, action: 'read_row', error: `Could not look this SKU up: ${describeError(err)}` };
    }
  }
}
