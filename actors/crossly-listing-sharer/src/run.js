// Crossly Listing Sharer. Shares the listings you select on the marketplaces that have sharing, through Crossly's
// own bulk automation "share". Crossly's automation guardrails (daily caps, pacing, plan limits) apply to every step.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET  /v1/me                                       getMe                                   token and scope check
//   GET  /v1/automation/sharing-schedules/options     listAutomationSharingScheduleOptions    which marketplaces can share (automation:read; optional)
//   GET  /v1/listings/{id}                            getListing                              preview: live marketplaces, last shared
//   POST /v1/listings/bulk-automation                 createListingBulkAutomation             verb "share", one listing per call
//
// Preview first: a dry run reads each listing and shows where it would be shared, and sends nothing.
// Every write goes through applyChanges (src/shared/writes.js): dry run by default, confirmChanges to apply,
// an Idempotency-Key per write, one result row per listing, a cap per run.
import { FatalRunError, checkToken, readInt, readStringList, readToken } from './shared/input.js';
import { clientFor } from './shared/runtime.js';
import { applyChanges, readWriteOptions, summarizeChanges } from './shared/writes.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function readOptions(input, now = Date.now()) {
  const write = readWriteOptions(input, { defaultMaxChanges: 10, hardMaxChanges: 100 });
  const listingIds = readStringList(input, 'listingIds');
  if (listingIds.length === 0) throw new FatalRunError('Nothing to do: "listingIds" is empty. Paste the Crossly ids of the listings to share.');
  return {
    token: readToken(input, { required: write.live }),
    write,
    listingIds,
    platforms: readStringList(input, 'platforms').map((p) => p.toLowerCase()),
    minHoursSinceShared: readInt(input, 'minHoursSinceShared', { fallback: 0, min: 0, max: 24 * 365 }),
    now,
  };
}

const isLive = (p) => !p.delistedAt && !p.soldAt && !p.isDraft && !/^(sold|delisted|ended|deleted|draft|removed|archived)/i.test(String(p.status ?? ''));

/** Pure: where a listing would be shared. `shareable` is the set of marketplace ids that can share (null = unknown). */
export function previewListing(listing, options, shareable) {
  const live = (listing.platformListings ?? []).filter(isLive).filter((p) => options.platforms.length === 0 || options.platforms.includes(String(p.platform).toLowerCase()));
  const canShare = live.filter((p) => !shareable || shareable.has(String(p.platform).toLowerCase()));
  const cutoff = options.now - options.minHoursSinceShared * 3_600_000;
  const due = canShare.filter((p) => options.minHoursSinceShared === 0 || !p.sharedAt || Date.parse(p.sharedAt) <= cutoff);
  const times = canShare.map((p) => Date.parse(p.sharedAt ?? '')).filter(Number.isFinite);
  return {
    title: listing.title ?? listing.name ?? null,
    live: [...new Set(live.map((p) => p.platform))],
    platforms: [...new Set(due.map((p) => p.platform))],
    notSharing: [...new Set(live.filter((p) => !canShare.includes(p)).map((p) => p.platform))],
    lastSharedAt: times.length ? new Date(Math.max(...times)).toISOString() : null,
  };
}

/**
 * Which marketplaces can share. That list is behind the automation:read scope; without it (403) the run goes on
 * with "unknown" and Crossly itself leaves out the marketplaces that cannot share.
 */
async function sharingPlatforms(client, io) {
  let res;
  try {
    res = await client.get('/v1/automation/sharing-schedules/options');
  } catch (err) {
    if (err?.status !== 403) throw err;
    io?.log?.warning?.('The token has no automation:read scope, so the list of marketplaces that can share was not read. Crossly decides per listing.');
    return null;
  }
  const rows = Array.isArray(res?.data) ? res.data : [];
  return new Set(rows.filter((r) => (r.actions ?? []).includes('share')).map((r) => String(r.platform).toLowerCase()));
}

export async function* planChanges(options, client, io) {
  const shareable = client ? await sharingPlatforms(client, io) : null;
  for (const id of options.listingIds) {
    const base = { action: 'share', targetType: 'listing', targetId: id };
    if (!UUID.test(id)) {
      yield { ...base, error: 'Not a Crossly listing id (expected a UUID)' };
      continue;
    }
    let p = null;
    if (client) {
      try {
        const res = await client.get(`/v1/listings/${encodeURIComponent(id)}`);
        p = previewListing(res?.data ?? res, options, shareable);
      } catch (err) {
        yield { ...base, error: `Could not read the listing: ${err.message}` };
        continue;
      }
    }
    const label = p?.title ?? undefined;
    const before = p ? { liveOn: p.live, lastSharedAt: p.lastSharedAt } : undefined;
    const after = { sharedOn: p ? p.platforms : options.platforms };
    if (p && p.live.length === 0) yield { ...base, label, before, after, noop: true, note: 'No live copy on the chosen marketplaces' };
    else if (p && p.platforms.length === 0) {
      yield { ...base, label, before, after, noop: true, note: p.notSharing.length && p.notSharing.length === p.live.length ? 'None of its marketplaces has sharing' : `Shared less than ${options.minHoursSinceShared} hour(s) ago` };
    } else {
      const params = p ? { platforms: p.platforms } : options.platforms.length ? { platforms: options.platforms } : {};
      yield {
        ...base,
        label,
        before,
        after,
        note: p?.notSharing.length ? `Preview. No sharing on: ${p.notSharing.join(', ')}` : 'Preview: nothing was shared',
        keyBody: { action: 'share', id, params },
        apply: async (key) => {
          const res = await client.write('POST', '/v1/listings/bulk-automation', { verb: 'share', listingIds: [id], params }, key);
          const d = res.data?.data ?? res.data ?? {};
          const row = (d.rows ?? [])[0] ?? {};
          if (!d.eligible) {
            const why = (row.skipped ?? []).map((s) => s.reason ?? s.platform).filter(Boolean).join(', ') || (d.skippedWhy ?? []).map((s) => s.reason).join(', ') || 'no reason given';
            throw new Error(`Crossly shared nothing for this listing: ${why}`);
          }
          return { after: { sharedOn: row.platforms ?? after.sharedOn, runs: (d.runs ?? []).map((r) => r.runId) }, note: res.replayed ? 'Already started (replayed)' : 'Crossly started the share run' };
        },
      };
    }
  }
}

export async function run(io) {
  const options = readOptions(io.input, io.now());
  let client = null;
  if (options.token) {
    client = clientFor(io, options.token);
    // Checked against Crossly's route (api-v1 write/listings-bulk/automation.ts): the share is behind listings:write
    // and nothing else (automation:write does not reach it), and reading a listing is listings:read.
    await checkToken(client, { allOf: options.write.live ? ['listings:read', 'listings:write'] : ['listings:read'] });
  } else {
    io.log.warning('No Crossly token: an offline dry run. The listings are not read, so live marketplaces are not shown.');
  }
  const { counts, fatal } = await applyChanges({ changes: planChanges(options, client, io), options: options.write, push: io.push, scope: io.runScope });
  await io.setValue('SUMMARY', { dryRun: !options.write.live, ...counts, stoppedEarly: fatal ?? null });
  return { message: summarizeChanges(counts, { live: options.write.live, fatal }), failed: Boolean(fatal) };
}
