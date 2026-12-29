// Crossly Pick List Builder: the items to pull for the orders waiting to ship, grouped by storage bin.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET /v1/me                  getMe             token and scope check
//   GET /v1/orders/pick-list    getOrderPickList  groups[{ bin, lines[{ orderId, orderNumber, platform, title, sku, quantity, buyer }]}];
//                                                 orderIds (comma list, at most 500) or every order still to ship; storefrontId for one store
//
// Read only. The `buyer` field of a line is not copied. Output: one dataset row per line, a printable HTML page
// (key PICK_LIST.html in the key-value store) and a SUMMARY record.
import { FatalRunError, checkToken, readInt, readString, readStringList, readToken } from './shared/input.js';
import { escapeHtml, orNull } from './shared/format.js';
import { clientFor, runDemo } from './shared/runtime.js';

export const CHUNK = 500;
export const NO_BIN = 'No bin recorded';

export const DEMO_ROWS = [
  { bin: 'A-01', orderId: '7c1e5b9a-3d42-4f60-9a1b-2e8d4c6f0a11', orderNumber: 'CR-10482', platform: 'ebay', title: 'Vintage Levi 501 Jeans 32x30 (sample data)', sku: 'LEVI-501-3230', quantity: 1 },
  { bin: 'A-01', orderId: '3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d', orderNumber: 'CR-10490', platform: 'poshmark', title: 'Levi 501 Jeans 34x32 (sample data)', sku: 'LEVI-501-3432', quantity: 2 },
  { bin: 'B-07', orderId: '3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d', orderNumber: 'CR-10490', platform: 'poshmark', title: 'Nike Air Max 90 size 10 (sample data)', sku: 'NIKE-AM90-10', quantity: 1 },
  { bin: null, orderId: '9a7e1c3b-5f20-4d68-b1a4-6c8e0f2a4b13', orderNumber: 'CR-10493', platform: 'etsy', title: 'Handmade candle set (sample data)', sku: 'CANDLE-SET', quantity: 1 },
];

export function readOptions(input) {
  const orderIds = readStringList(input, 'orderIds');
  const bad = orderIds.find((id) => /\s/.test(id));
  if (bad !== undefined) throw new FatalRunError(`"orderIds" holds an id with a space in it ("${bad}"). Give one Crossly order id per entry.`);
  const storefrontId = readString(input, 'storefrontId', { maxLength: 60 });
  if (storefrontId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(storefrontId)) {
    throw new FatalRunError('"storefrontId" must be a store id (a UUID).');
  }
  return { token: readToken(input), orderIds, storefrontId, maxLines: readInt(input, 'maxLines', { fallback: 5000, min: 0 }) };
}

/** One pick-list line -> one dataset row. The buyer field is dropped on purpose. */
export function toRow(bin, line) {
  return {
    bin: bin || null,
    orderId: orNull(line.orderId),
    orderNumber: orNull(line.orderNumber),
    platform: orNull(line.platform),
    title: orNull(line.title),
    sku: orNull(line.sku),
    quantity: typeof line.quantity === 'number' ? line.quantity : Number(line.quantity) || 0,
  };
}

/** Rows sorted by bin (no-bin last), then SKU. */
export const byBin = (a, b) => {
  if (!a.bin !== !b.bin) return a.bin ? -1 : 1;
  return String(a.bin ?? '').localeCompare(String(b.bin ?? ''), 'en', { numeric: true }) || String(a.sku ?? a.title ?? '').localeCompare(String(b.sku ?? b.title ?? ''));
};

/** A printable page: per bin, each item once with its total quantity and the orders it is for. */
export function buildHtml(rows, { generatedAt }) {
  const bins = new Map();
  for (const r of rows) {
    const bin = bins.get(r.bin ?? NO_BIN) ?? new Map();
    const key = `${r.sku ?? ''}|${r.title ?? ''}`;
    const item = bin.get(key) ?? { sku: r.sku, title: r.title, quantity: 0, orders: [] };
    item.quantity += r.quantity;
    item.orders.push(r.orderNumber ?? r.orderId);
    bin.set(key, item);
    bins.set(r.bin ?? NO_BIN, bin);
  }
  const orders = new Set(rows.map((r) => r.orderId)).size;
  const units = rows.reduce((n, r) => n + r.quantity, 0);
  const sections = [...bins.entries()]
    .map(([bin, items]) => {
      const body = [...items.values()]
        .map((i) => `<tr><td class="box"></td><td>${escapeHtml(i.sku ?? '')}</td><td>${escapeHtml(i.title ?? '')}</td><td class="num">${i.quantity}</td><td>${escapeHtml([...new Set(i.orders)].join(', '))}</td></tr>`)
        .join('');
      return `<section><h2>${escapeHtml(bin)}</h2><table><thead><tr><th></th><th>SKU</th><th>Item</th><th>Qty</th><th>Orders</th></tr></thead><tbody>${body}</tbody></table></section>`;
    })
    .join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Pick list</title><style>
body{font:14px/1.4 system-ui,sans-serif;margin:24px;color:#111}h1{font-size:20px;margin:0 0 4px}p{margin:0 0 16px;color:#555}
section{break-inside:avoid;margin-bottom:20px}h2{font-size:16px;margin:0 0 6px;padding:4px 8px;background:#eee}
table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #ddd;padding:5px 8px;text-align:left;vertical-align:top}
td.num,th:nth-child(4){text-align:right;font-weight:600}td.box{width:18px}td.box::before{content:"";display:inline-block;width:12px;height:12px;border:1.5px solid #333}
@media print{body{margin:8mm}}</style></head><body><h1>Pick list</h1><p>${orders} order(s), ${units} unit(s). Generated ${escapeHtml(generatedAt)}.</p>${sections || '<p>Nothing to pick.</p>'}</body></html>`;
}

export async function run(io) {
  const options = readOptions(io.input);
  const generatedAt = new Date(io.now()).toISOString();
  if (!options.token) {
    for (const r of DEMO_ROWS) await io.push(r);
    await io.setValue('PICK_LIST.html', buildHtml(DEMO_ROWS, { generatedAt }), { contentType: 'text/html; charset=utf-8' });
    await io.setValue('SUMMARY', { demo: true, rows: DEMO_ROWS.length });
    io.log.warning('No Crossly token: this is a demo run with sample data. Nothing was read from Crossly.');
    return { message: `Demo run without a token: wrote ${DEMO_ROWS.length} sample pick lines and a sample printable page. Add your Crossly token to build your own pick list.` };
  }

  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: ['orders:read'] });

  // Without order ids Crossly returns every order still to ship; with ids, at most 500 per call.
  const batches = options.orderIds.length ? Array.from({ length: Math.ceil(options.orderIds.length / CHUNK) }, (_, i) => options.orderIds.slice(i * CHUNK, (i + 1) * CHUNK)) : [null];
  const rows = [];
  let truncated = false;
  for (const batch of batches) {
    const body = await client.get('/v1/orders/pick-list', { orderIds: batch ? batch.join(',') : undefined, storefrontId: options.storefrontId || undefined });
    for (const group of Array.isArray(body?.groups) ? body.groups : []) {
      for (const line of Array.isArray(group?.lines) ? group.lines : []) {
        if (options.maxLines > 0 && rows.length >= options.maxLines) {
          truncated = true;
          break;
        }
        rows.push(toRow(group.bin, line));
      }
    }
  }
  rows.sort(byBin);
  for (const row of rows) await io.push(row);
  await io.setValue('PICK_LIST.html', buildHtml(rows, { generatedAt }), { contentType: 'text/html; charset=utf-8' });
  const orders = new Set(rows.map((r) => r.orderId)).size;
  const units = rows.reduce((n, r) => n + r.quantity, 0);
  const bins = new Set(rows.map((r) => r.bin ?? NO_BIN)).size;
  await io.setValue('SUMMARY', { lines: rows.length, orders, units, bins, truncated, requestedOrders: options.orderIds.length || null });
  return { message: `Pick list: ${rows.length} line(s), ${units} unit(s) for ${orders} order(s) in ${bins} bin(s).${truncated ? ' Stopped at the maximum number of lines.' : ''}` };
}
