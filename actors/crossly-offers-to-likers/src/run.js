// Crossly Offers To Likers. Sends a private offer to the buyers who liked (or watch) the listings you select,
// through Crossly's own bulk automation "offer_likers". Buyers are never read, listed or output: Crossly finds
// the likers itself and applies each marketplace's minimum discount, cooldown and per-listing limit, and never
// sends an offer below the seller's offer floor or break-even.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET  /v1/me                         getMe                      token and scope check
//   GET  /v1/listings/{id}              getListing                 preview: title, price, live marketplaces, likes
//   GET  /v1/listings/{id}/offer-floor  getListingOfferFloor       preview: the lowest price an offer may go to (inbox:read; optional)
//   POST /v1/listings/bulk-automation   createListingBulkAutomation verb "offer_likers", one listing per call
//
// Preview first: a dry run reads each listing and shows the offer price it would lead to, and sends nothing.
// Every write goes through applyChanges (src/shared/writes.js): dry run by default, confirmChanges to apply,
// an Idempotency-Key per write, one result row per listing, a cap per run.
import { FatalRunError, checkToken, readEnum, readInt, readString, readStringList, readToken } from './shared/input.js';
import { clientFor } from './shared/runtime.js';
import { applyChanges, readWriteOptions, summarizeChanges } from './shared/writes.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function readOptions(input) {
  const write = readWriteOptions(input, { defaultMaxChanges: 10, hardMaxChanges: 100 });
  const listingIds = readStringList(input, 'listingIds');
  if (listingIds.length === 0) throw new FatalRunError('Nothing to do: "listingIds" is empty. Paste the Crossly ids of the listings to send offers for.');
  return {
    token: readToken(input, { required: write.live }),
    write,
    listingIds,
    percent: readInt(input, 'percentOff', { fallback: 10, min: 1, max: 90 }),
    base: readEnum(input, 'base', ['current', 'original'], 'current'),
    // Crossly's offer_likers takes a note of at most 250 characters (shared automation/bulk-automation.ts).
    message: readString(input, 'message', { maxLength: 250 }),
    platforms: readStringList(input, 'platforms').map((p) => p.toLowerCase()),
    minLikes: readInt(input, 'minLikes', { fallback: 0, min: 0, max: 100000 }),
  };
}

const isLive = (p) => !p.delistedAt && !p.soldAt && !p.isDraft && !/^(sold|delisted|ended|deleted|draft|removed|archived)/i.test(String(p.status ?? ''));

/** Pure: what a listing would lead to. `listing` is a GET /v1/listings/{id} body. */
export function previewListing(listing, options) {
  const rows = (listing.platformListings ?? []).filter(isLive).filter((p) => options.platforms.length === 0 || options.platforms.includes(String(p.platform).toLowerCase()));
  const platforms = [...new Set(rows.map((p) => p.platform))];
  const likes = rows.reduce((n, p) => n + (Number.isFinite(p.favorites) ? p.favorites : 0), 0);
  const price = Number.parseFloat(listing.price);
  const priceCents = Number.isFinite(price) ? Math.round(price * 100) : null;
  return { title: listing.title ?? listing.name ?? null, platforms, likes, priceCents, offerCents: priceCents === null ? null : Math.round((priceCents * (100 - options.percent)) / 100) };
}

export async function* planChanges(options, client) {
  for (const id of options.listingIds) {
    const base = { action: 'offer_likers', targetType: 'listing', targetId: id };
    if (!UUID.test(id)) {
      yield { ...base, error: 'Not a Crossly listing id (expected a UUID)' };
      continue;
    }
    let p = null;
    let floorCents = null;
    if (client) {
      try {
        const res = await client.get(`/v1/listings/${encodeURIComponent(id)}`);
        p = previewListing(res?.data ?? res, options);
        for (const platform of p.platforms) {
          // The floor is behind the inbox:read scope. It is only shown in the preview: Crossly applies the floor
          // itself when the offer runs, so a token without that scope (403) still works.
          let f;
          try {
            f = await client.get(`/v1/listings/${encodeURIComponent(id)}/offer-floor`, { platform });
          } catch (err) {
            if (err?.status !== 403) throw err;
            break;
          }
          const fc = (f?.data ?? f)?.floorCents;
          if (Number.isFinite(fc)) floorCents = Math.max(floorCents ?? 0, fc);
        }
      } catch (err) {
        yield { ...base, error: `Could not read the listing: ${err.message}` };
        continue;
      }
    }
    const label = p?.title ?? undefined;
    const before = p ? { listingPriceCents: p.priceCents, likes: p.likes, platforms: p.platforms, floorCents } : undefined;
    const after = { percentOff: options.percent, base: options.base, offerPriceCents: p?.offerCents ?? null, platforms: p?.platforms ?? options.platforms };
    if (p && p.platforms.length === 0) yield { ...base, label, before, after, noop: true, note: 'No live copy on the chosen marketplaces' };
    else if (p && p.likes < options.minLikes) yield { ...base, label, before, after, noop: true, note: `Fewer than ${options.minLikes} like(s) recorded` };
    else if (p && floorCents !== null && p.offerCents !== null && options.base === 'current' && p.offerCents < floorCents) {
      yield { ...base, label, before, after, noop: true, note: `The offer price would be below your floor of ${floorCents} cents: Crossly would not send it` };
    } else {
      const params = {
        percent: options.percent,
        base: options.base,
        ...(options.message ? { message: options.message } : {}),
        ...(options.platforms.length ? { platforms: options.platforms } : {}),
      };
      yield {
        ...base,
        label,
        before,
        after,
        note: 'Preview: Crossly finds the likers and applies each marketplace\'s own limits when this runs for real',
        keyBody: { action: 'offer_likers', id, params },
        apply: async (key) => {
          const res = await client.write('POST', '/v1/listings/bulk-automation', { verb: 'offer_likers', listingIds: [id], params }, key);
          const d = res.data?.data ?? res.data ?? {};
          const row = (d.rows ?? [])[0] ?? {};
          if (!d.eligible) {
            const why = (row.skipped ?? []).map((s) => s.reason ?? s.platform).filter(Boolean).join(', ') || (d.skippedWhy ?? []).map((s) => s.reason).join(', ') || 'no reason given';
            throw new Error(`Crossly sent nothing for this listing: ${why}`);
          }
          return {
            after: { ...after, platforms: row.platforms ?? after.platforms, percentOff: row.percentOff ?? after.percentOff, offerPriceCents: row.priceCents ?? after.offerPriceCents, runs: (d.runs ?? []).map((r) => r.runId) },
            note: res.replayed ? 'Already started (replayed)' : 'Crossly started the offer run; offers go out under each marketplace\'s own limits',
          };
        },
      };
    }
  }
}

export async function run(io) {
  const options = readOptions(io.input);
  let client = null;
  if (options.token) {
    client = clientFor(io, options.token);
    // Checked against Crossly's route (api-v1 write/listings-bulk/automation.ts): the offer run is behind
    // listings:write and nothing else (automation:write does not reach it), and reading a listing is listings:read.
    await checkToken(client, { allOf: options.write.live ? ['listings:read', 'listings:write'] : ['listings:read'] });
  } else {
    io.log.warning('No Crossly token: an offline dry run. The listings are not read, so no price or likes are shown.');
  }
  const { counts, fatal } = await applyChanges({ changes: planChanges(options, client), options: options.write, push: io.push, scope: io.runScope });
  await io.setValue('SUMMARY', { dryRun: !options.write.live, ...counts, stoppedEarly: fatal ?? null });
  return { message: summarizeChanges(counts, { live: options.write.live, fatal }), failed: Boolean(fatal) };
}
