// Crossly Inventory Exporter: the seller's inventory items -> the run's dataset, one row per item.
// Read only. Crossly operations used (https://crossly.net/openapi/seller.json):
//   GET /v1/me          getMe          token and scope check
//   GET /v1/inventory   listInventory  page, limit, status, search, updatedSince, platforms, platformMode
import { centsToAmount, toNumber } from './shared/format.js';
import { checkToken, readDate, readEnum, readInt, readString, readStringList, readToken } from './shared/input.js';
import { clientFor, runDemo } from './shared/runtime.js';

export function readOptions(input) {
  return {
    token: readToken(input),
    status: readString(input, 'status', { maxLength: 40 }),
    search: readString(input, 'search', { maxLength: 200 }),
    updatedSince: readDate(input, 'updatedSince'),
    skuPrefix: readString(input, 'skuPrefix', { maxLength: 80 }),
    platforms: readStringList(input, 'platforms'),
    platformMode: readEnum(input, 'platformMode', ['listed', 'not_listed'], 'listed'),
    maxItems: readInt(input, 'maxItems', { fallback: 0, min: 0 }),
  };
}

/** One inventory item of the API -> one flat dataset row. Every row has every column (null when empty). */
export function toRow(item) {
  const images = Array.isArray(item.images) ? item.images : [];
  return {
    id: item.id,
    sku: item.sku ?? null,
    title: item.defaultTitle ?? null,
    status: item.status ?? null,
    quantity: toNumber(item.quantity),
    quantityAvailable: toNumber(item.quantityAvailable),
    quantityReserved: toNumber(item.quantityReserved),
    quantitySold: toNumber(item.quantitySold),
    brand: item.brand ?? null,
    condition: item.condition ?? null,
    size: item.size ?? null,
    color: Array.isArray(item.color) ? item.color : [],
    categoryMain: item.category?.main ?? null,
    categorySub: item.category?.sub ?? null,
    tags: Array.isArray(item.tags) ? item.tags : [],
    labels: Array.isArray(item.labels) ? item.labels : [],
    originalPrice: toNumber(item.originalPrice),
    costBasis: centsToAmount(item.costBasisCents),
    priceFloor: centsToAmount(item.priceFloorCents),
    supplierName: item.supplier?.name ?? null,
    warehouseLocation: item.warehouseLocation ?? null,
    storageBin: item.storageBin ?? null,
    reorderPoint: toNumber(item.reorderPoint),
    weightLb: toNumber(item.weightLb),
    weightOz: toNumber(item.weightOz),
    imageUrl: images[0] ?? null,
    imageCount: images.length,
    notes: item.notes ?? null,
    source: item.source ?? null,
    firstListedAt: item.firstListedAt ?? null,
    createdAt: item.createdAt ?? null,
    updatedAt: item.updatedAt ?? null,
  };
}

// What a run without a token writes: rows shaped exactly like real output.
export const DEMO_ROWS = [
  toRow({
    id: 'demo-0001', sku: 'DEMO-LV-501-3232', defaultTitle: "Levi's 501 Original Fit Jeans 32x32 (sample data)", status: 'active',
    quantity: 3, quantityAvailable: 2, quantityReserved: 1, quantitySold: 4, brand: "Levi's", condition: 'good_used', size: '32x32',
    color: ['blue'], category: { main: 'clothing', sub: 'jeans' }, tags: ['denim'], labels: ['spring-haul'], originalPrice: '98.00',
    costBasisCents: 1200, priceFloorCents: 2500, supplier: { name: 'Estate sale' }, warehouseLocation: 'Garage', storageBin: 'B-12',
    images: ['https://example.com/photos/lv-501-front.jpg', 'https://example.com/photos/lv-501-back.jpg'], source: 'manual',
    firstListedAt: '2026-11-02T15:04:11.000Z', createdAt: '2026-11-01T18:22:40.000Z', updatedAt: '2026-12-20T09:10:05.000Z',
  }),
  toRow({
    id: 'demo-0002', sku: 'DEMO-AS-CREW-M', defaultTitle: 'Wool Crewneck Sweater M (sample data)', status: 'active', quantity: 1,
    quantityAvailable: 1, quantityReserved: 0, quantitySold: 0, brand: 'Acne Studios', condition: 'like_new', size: 'M', color: ['grey'],
    costBasisCents: 4000, images: [], source: 'manual', createdAt: '2026-12-10T11:00:00.000Z', updatedAt: '2026-12-10T11:00:00.000Z',
  }),
];

export async function run(io) {
  const options = readOptions(io.input);
  if (!options.token) return runDemo(io, DEMO_ROWS, 'inventory items');

  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: ['inventory:read'] });

  const query = {
    status: options.status,
    search: options.search,
    updatedSince: options.updatedSince,
    platforms: options.platforms.join(','),
    platformMode: options.platforms.length ? options.platformMode : undefined,
  };
  let read = 0;
  let exported = 0;
  // The SKU prefix is not an API filter: it is applied here, so maxItems counts exported rows, not rows read.
  for await (const item of client.paginate('/v1/inventory', { query })) {
    read += 1;
    if (options.skuPrefix && !String(item.sku ?? '').startsWith(options.skuPrefix)) continue;
    await io.push(toRow(item));
    exported += 1;
    if (exported % 500 === 0) io.status(`Exported ${exported} inventory items...`);
    if (options.maxItems > 0 && exported >= options.maxItems) break;
  }
  await io.setValue('SUMMARY', { read, exported, filters: { ...query, skuPrefix: options.skuPrefix || undefined } });
  return { message: `Exported ${exported} inventory item(s)${read !== exported ? ` of ${read} read` : ''}.` };
}
