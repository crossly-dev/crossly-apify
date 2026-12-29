// Order rows for a seller who ships and reconciles. Buyer personal data is never copied: no email, no phone, no
// street address, no name. A row carries only where the parcel goes (city, region, country).
import { orNull } from './shared/format.js';

/** City, region and country of the delivery address, and nothing else from it. */
export function shipTo(order) {
  const a = order?.buyerAddress && typeof order.buyerAddress === 'object' ? order.buyerAddress : {};
  return { shipToCity: orNull(a.city || undefined), shipToRegion: orNull(a.state || undefined), shipToCountry: orNull(a.country || undefined) };
}

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const PHONE = /\+?\d(?:[\s().-]{0,2}\d){8,}/g;

/** Free text a buyer wrote may hold an email address or a phone number: both are cut out before it is output. */
export function scrub(text) {
  if (text === null || text === undefined || text === '') return null;
  return String(text).replace(EMAIL, '[removed]').replace(PHONE, '[removed]');
}

/** The part of an order every order row shares. */
export function orderRow(o) {
  const lines = Array.isArray(o.lineItems) ? o.lineItems : [];
  return {
    orderId: o.id,
    orderNumber: orNull(o.orderNumber),
    platform: orNull(o.platform),
    platformOrderId: orNull(o.platformOrderId),
    status: orNull(o.status),
    itemTitle: orNull(o.itemTitle),
    sku: orNull(o.sku ?? lines[0]?.sku),
    quantity: typeof o.quantity === 'number' ? o.quantity : null,
    orderedAt: orNull(o.createdAt),
    shipByAt: orNull(o.shipByAt),
    shippedAt: orNull(o.shippedAt),
    deliveredAt: orNull(o.deliveredAt),
    carrier: orNull(o.carrier),
    trackingNumber: orNull(o.trackingNumber),
    ...shipTo(o),
  };
}

/** A GET /v1/orders/{id} body is the order itself; accept a { data } wrapper too. */
export const unwrap = (body) => (body && typeof body === 'object' && body.data && typeof body.data === 'object' && !Array.isArray(body.data) ? body.data : body);
