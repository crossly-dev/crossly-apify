// The one-click bulk automation, for one listing at a time.
//   POST /v1/listings/bulk-automation/preview  createListingBulkAutomationPreview  eligibility and new price, changes nothing
//   POST /v1/listings/bulk-automation          createListingBulkAutomation         runs it (starts Crossly automation runs)
import { postPreview } from './listings.js';

const text = (v) => (typeof v === 'string' ? v : JSON.stringify(v)).slice(0, 160);

/** The answer is `{ data: { rows, eligible, ... } }`; read it as that, or as the bare object. */
export const dataOf = (answer) => answer?.data ?? answer ?? {};

/** Why a row was left out, in one line. */
export function whySkipped(row, data) {
  const parts = (row?.skipped ?? []).map((s) => (s?.reason ? `${s.platform ? `${s.platform}: ` : ''}${s.reason}` : text(s)));
  if (parts.length) return parts.join('; ');
  const top = (data?.skippedWhy ?? []).map((s) => s.reason);
  return top.length ? top.join('; ') : 'Crossly says this listing is not eligible';
}

/** Previews `verb` for one listing. Returns { row, data } where row is that listing's entry (or undefined). */
export async function previewVerb(client, io, verb, listingId, params) {
  const data = dataOf(await postPreview(client, io, '/v1/listings/bulk-automation/preview', { verb, listingIds: [listingId], params }));
  const row = (data.rows ?? []).find((r) => r.listingId === listingId) ?? (data.rows ?? [])[0];
  return { row, data };
}

/** Runs `verb` for one listing with the change's Idempotency-Key. Returns { data, runIds }. */
export async function runVerb(client, verb, listingId, params, key) {
  const res = await client.write('POST', '/v1/listings/bulk-automation', { verb, listingIds: [listingId], params }, key);
  const data = dataOf(res.data);
  if (!(data.eligible > 0)) throw new Error(`Crossly did not run it: ${whySkipped((data.rows ?? [])[0], data)}`);
  return { data, runIds: (data.runs ?? []).map((r) => r.runId) };
}
