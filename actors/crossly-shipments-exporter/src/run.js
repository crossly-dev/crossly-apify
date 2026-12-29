// Crossly Shipments Exporter: shipments and tracking per order for a date range.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET /v1/me                    getMe             token and scope check
//   GET /v1/orders                listOrders        orders with carrier, tracking, shipped and delivered dates (updatedSince narrows the read)
//   GET /v1/orders/{id}/shipments getOrderShipment  every parcel of an order (only when "Every parcel" is on)
//
// Read only. Rows carry the destination city, region and country, never a buyer's name, email, phone or street address.
import { FatalRunError, checkToken, readBool, readDate, readEnum, readInt, readSince, readString, readToken } from './shared/input.js';
import { centsToAmount, orNull, toNumber } from './shared/format.js';
import { clientFor, runDemo } from './shared/runtime.js';
import { shipTo } from './orders.js';

export const DEMO_ROWS = [
  {
    orderId: '7c1e5b9a-3d42-4f60-9a1b-2e8d4c6f0a11', orderNumber: 'CR-10482', platform: 'ebay', parcel: 1, parcels: 1, orderStatus: 'delivered', itemTitle: 'Vintage Levi 501 Jeans 32x30 (sample data)',
    sku: 'LEVI-501-3230', carrier: 'USPS', service: 'Ground Advantage', trackingNumber: '9400111899223197428490', carrierStatus: 'delivered', shippedAt: '2026-12-27T16:20:00.000Z',
    estimatedDelivery: '2026-12-31', deliveredAt: '2026-12-29T10:05:00.000Z', labelCost: 5.62, voided: false, trackingSubmittedAt: '2026-12-27T16:25:00.000Z', trackingSubmitStatus: 'submitted',
    shipToCity: 'Austin', shipToRegion: 'TX', shipToCountry: 'US',
  },
];

export function readOptions(input, now = Date.now()) {
  const options = {
    token: readToken(input),
    since: readSince(input, { now }),
    until: readDate(input, 'until'),
    dateField: readEnum(input, 'dateField', ['shippedAt', 'createdAt'], 'shippedAt'),
    platform: readString(input, 'platform', { maxLength: 50 }).toLowerCase(),
    includeParcels: readBool(input, 'includeParcels', false),
    onlyWithTracking: readBool(input, 'onlyWithTracking', true),
    maxItems: readInt(input, 'maxItems', { fallback: 1000, min: 0 }),
  };
  if (options.since && options.until && Date.parse(options.until) < Date.parse(options.since)) {
    throw new FatalRunError('"until" is before the start of the range: check "since" and "until".');
  }
  return options;
}

const base = (o) => ({
  orderId: o.id,
  orderNumber: orNull(o.orderNumber),
  platform: orNull(o.platform),
  orderStatus: orNull(o.status),
  itemTitle: orNull(o.itemTitle),
  sku: orNull(o.sku ?? o.lineItems?.[0]?.sku),
});

/** One order -> the row for its primary parcel (what the order itself carries). */
export function orderShipmentRow(o) {
  return {
    ...base(o),
    parcel: 1,
    parcels: 1,
    carrier: orNull(o.carrier),
    service: orNull(o.service),
    trackingNumber: orNull(o.trackingNumber),
    carrierStatus: orNull(o.carrierStatus),
    shippedAt: orNull(o.shippedAt),
    estimatedDelivery: orNull(o.estimatedDelivery),
    deliveredAt: orNull(o.deliveredAt),
    labelCost: toNumber(o.labelCost),
    voided: false,
    trackingSubmittedAt: orNull(o.trackingSubmittedAt),
    trackingSubmitStatus: orNull(o.trackingSubmitStatus),
    ...shipTo(o),
  };
}

/** One parcel of GET /v1/orders/{id}/shipments -> a row. Order-level facts (dates, status) come from the order. */
export function parcelRow(o, parcel, index, total) {
  return {
    ...orderShipmentRow(o),
    parcel: index + 1,
    parcels: total,
    carrier: orNull(parcel.carrier),
    service: orNull(parcel.service),
    trackingNumber: orNull(parcel.trackingNumber),
    labelCost: centsToAmount(parcel.labelCostCents),
    voided: Boolean(parcel.voidedAt),
    carrierStatus: index === 0 ? orNull(o.carrierStatus) : null,
    deliveredAt: index === 0 ? orNull(o.deliveredAt) : null,
    trackingSubmittedAt: orNull(parcel.trackingRegisteredAt),
    trackingSubmitStatus: null,
  };
}

/** Is the order's chosen date inside [since, until]? */
export function inRange(o, { since, until, dateField }) {
  const t = Date.parse(o[dateField] ?? '');
  if (!Number.isFinite(t)) return !since && !until;
  return (!since || t >= Date.parse(since)) && (!until || t <= Date.parse(until));
}

export async function run(io) {
  const options = readOptions(io.input, io.now());
  if (!options.token) return runDemo(io, DEMO_ROWS, 'shipment rows');

  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: ['orders:read'] });

  const query = { updatedSince: options.since, platform: options.platform || undefined };
  let orders = 0;
  let rows = 0;
  for await (const o of client.paginate('/v1/orders', { query })) {
    if (options.maxItems > 0 && rows >= options.maxItems) break;
    if (options.onlyWithTracking && !o.trackingNumber && !o.shippedAt) continue;
    if (!inRange(o, options)) continue;
    orders += 1;
    let out = [orderShipmentRow(o)];
    if (options.includeParcels) {
      const body = await client.get(`/v1/orders/${encodeURIComponent(o.id)}/shipments`);
      const parcels = Array.isArray(body?.data) ? body.data : [];
      if (parcels.length > 0) out = parcels.map((p, i) => parcelRow(o, p, i, parcels.length));
    }
    for (const row of out) {
      await io.push(row);
      rows += 1;
    }
    if (orders % 200 === 0) io.status(`Read ${orders} shipped orders...`);
  }
  await io.setValue('SUMMARY', { orders, rows, since: options.since ?? null, until: options.until ?? null, dateField: options.dateField });
  return { message: `Exported ${rows} shipment row(s) for ${orders} order(s).` };
}
