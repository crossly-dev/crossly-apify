// Crossly Returns Exporter: returns and buyer return requests for a date range, one row each.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET /v1/me       getMe        token and scope check
//   GET /v1/returns  listReturns  your return records (status=open|closed), and with source=request the open return requests
//
// Read only. Buyer notes, photos and return label links are not copied: free text is limited to the reason, with any
// email address or phone number cut out.
import { FatalRunError, checkToken, readDate, readEnum, readInt, readSince, readToken } from './shared/input.js';
import { clientFor, runDemo } from './shared/runtime.js';
import { orNull } from './shared/format.js';
import { scrub } from './orders.js';

export const DEMO_ROWS = [
  {
    returnId: '5d2c8e1a-7b34-4c0e-8f19-3a6b2d4e9c01', kind: 'record', platform: 'ebay', orderId: '7c1e5b9a-3d42-4f60-9a1b-2e8d4c6f0a11', purchaseId: '27-11234-56789',
    reason: 'Item not as described (sample data)', state: 'open', awaitingParty: 'seller', actionable: false, respondBy: null,
    returnCarrier: 'USPS', returnTrackingCode: '9400111899223197428490', returnTrackingStatus: 'in_transit', returnDeliveredAt: null,
    createdAt: '2026-12-20T14:02:00.000Z', updatedAt: '2026-12-22T09:30:00.000Z',
  },
  {
    returnId: '9a7e1c3b-5f20-4d68-b1a4-6c8e0f2a4b13', kind: 'request', platform: 'crossly', orderId: '3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d', purchaseId: 'PI-5521',
    reason: 'Changed my mind (sample data)', state: 'requested', awaitingParty: 'seller', actionable: true, respondBy: '2026-12-31T23:59:00.000Z',
    returnCarrier: null, returnTrackingCode: null, returnTrackingStatus: null, returnDeliveredAt: null,
    createdAt: '2026-12-27T18:45:00.000Z', updatedAt: '2026-12-27T18:45:00.000Z',
  },
];

export function readOptions(input, now = Date.now()) {
  const options = {
    token: readToken(input),
    since: readSince(input, { now }),
    until: readDate(input, 'until'),
    status: readEnum(input, 'status', ['all', 'open', 'closed'], 'all'),
    includeRequests: input?.includeRequests === undefined ? true : input.includeRequests === true,
    maxItems: readInt(input, 'maxItems', { fallback: 1000, min: 0 }),
  };
  if (input?.includeRequests !== undefined && typeof input.includeRequests !== 'boolean') {
    throw new FatalRunError('"includeRequests" must be true or false.');
  }
  return options;
}

/** One API return -> one dataset row. */
export function toRow(r, kind) {
  return {
    returnId: r.id,
    kind,
    platform: orNull(r.platform),
    orderId: orNull(r.orderId),
    purchaseId: orNull(r.purchaseId),
    reason: scrub(r.reason),
    state: orNull(r.state),
    awaitingParty: orNull(r.awaitingParty),
    actionable: typeof r.actionable === 'boolean' ? r.actionable : null,
    respondBy: orNull(r.respondBy),
    returnCarrier: orNull(r.returnTracking?.carrier),
    returnTrackingCode: orNull(r.returnTracking?.code),
    returnTrackingStatus: orNull(r.returnTracking?.status),
    returnDeliveredAt: orNull(r.returnTracking?.deliveredAt),
    createdAt: orNull(r.createdAt),
    updatedAt: orNull(r.updatedAt),
  };
}

/** True when the return was created inside [since, until]. A return with no readable date is kept. */
export function inRange(createdAt, since, until) {
  const t = Date.parse(createdAt);
  if (!Number.isFinite(t)) return true;
  return (!since || t >= Date.parse(since)) && (!until || t <= Date.parse(until));
}

export async function run(io) {
  const options = readOptions(io.input, io.now());
  if (!options.token) return runDemo(io, DEMO_ROWS, 'return rows');

  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: ['orders:read'] });

  const sources = [{ kind: 'record', query: { status: options.status === 'all' ? undefined : options.status } }];
  if (options.includeRequests && options.status !== 'closed') sources.push({ kind: 'request', query: { source: 'request' } });

  const seen = new Set();
  const counts = { record: 0, request: 0 };
  let written = 0;
  for (const source of sources) {
    for await (const item of client.paginate('/v1/returns', { query: source.query, maxItems: 0 })) {
      if (options.maxItems > 0 && written >= options.maxItems) break;
      if (seen.has(`${source.kind}:${item.id}`) || !inRange(item.createdAt, options.since, options.until)) continue;
      seen.add(`${source.kind}:${item.id}`);
      await io.push(toRow(item, source.kind));
      counts[source.kind] += 1;
      written += 1;
      if (written % 500 === 0) io.status(`Exported ${written} rows...`);
    }
  }
  await io.setValue('SUMMARY', { rows: written, records: counts.record, requests: counts.request, since: options.since ?? null, until: options.until ?? null });
  return { message: `Exported ${written} return row(s): ${counts.record} return record(s), ${counts.request} open request(s).` };
}
