// Crossly Listing Scheduler: books publishes, delists or relists for a time, or drips them over several days.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET  /v1/me                  getMe                  token and scope check
//   GET  /v1/listings            listListings           select listings by filter or look up a SKU
//   GET  /v1/listings/scheduled  listListingScheduled   what is already booked (the "before" value)
//   POST /v1/listings/schedule   createListingSchedule  book the selection in one call (so a drip spreads across it)
//
// Nothing happens now: Crossly performs each booking at its time, and a listing booked again is moved.
// A confirmed run makes one booking call for the whole selection, then reports one row per listing.
// Every write goes through applyChanges (src/shared/writes.js): dry run by default, confirmChanges to apply, an Idempotency-Key
// per write, one result row per change, a cap per run, deletions only behind allowDelete.
import { FatalRunError, checkToken, readBool, readDate, readEnum, readInt, readString, readStringList, readToken } from './shared/input.js';
import { idempotencyKeyFor } from './shared/client.js';
import { clientFor } from './shared/runtime.js';
import { applyChanges, readWriteOptions, summarizeChanges } from './shared/writes.js';
import { collectListings, labelOf, readPlatforms, readSelection, requireSelection } from './listings.js';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function readOptions(input, now = Date.now()) {
  const write = readWriteOptions(input, { defaultMaxChanges: 25 });
  const token = readToken(input, { required: write.live });
  const verb = readEnum(input, 'verb', ['publish', 'delist', 'relist'], 'publish');
  const mode = readEnum(input, 'mode', ['at', 'drip'], 'at');
  const platforms = readPlatforms(input, 'platforms', { required: verb === 'delist' });
  const selection = readSelection(input);
  requireSelection(selection);
  const body = { verb, mode };
  if (platforms.length) body.platforms = platforms;
  if (mode === 'at') {
    body.at = readDate(input, 'at');
    if (!body.at) throw new FatalRunError('"at" is required for mode "at": the time to run, for example 2027-01-05T09:00:00Z.');
    if (write.live && Date.parse(body.at) <= now) throw new FatalRunError('"at" must be in the future (a dry run accepts any date).');
  } else {
    body.startAt = readDate(input, 'startAt');
    if (!body.startAt) throw new FatalRunError('"startAt" is required for mode "drip": the first time to run, for example 2027-01-05T09:00:00Z.');
    if (write.live && Date.parse(body.startAt) <= now) throw new FatalRunError('"startAt" must be in the future (a dry run accepts any date).');
    body.perDay = readInt(input, 'perDay', { fallback: 5, min: 1, max: 500 });
    const times = readStringList(input, 'times');
    const badTime = times.find((t) => !HHMM.test(t));
    if (badTime) throw new FatalRunError(`"times" holds "${badTime}": use 24 hour HH:MM times such as 09:00.`);
    if (times.length) body.times = times;
    const tz = readString(input, 'tz', { maxLength: 60 });
    if (tz) body.tz = tz;
  }
  if (readBool(input, 'acceptOverageFee', false)) body.confirmOverFreeQuota = true;
  return { token, write, body, selection };
}

const when = (body) => (body.mode === 'at' ? { at: body.at } : { startAt: body.startAt, perDay: body.perDay, times: body.times, tz: body.tz });

async function bookedNow(client, verb) {
  const map = new Map();
  try {
    const res = await client.get('/v1/listings/scheduled', { verb });
    for (const e of res?.data ?? []) if (e.verb === verb) map.set(e.listingId, e.runAt);
  } catch {
    // the "before" column is a courtesy: booking works without it
  }
  return map;
}

export async function* planChanges(options, client, io) {
  const { body } = options;
  const listings = await collectListings(client, io, options.selection);
  const booked = client ? await bookedNow(client, body.verb) : new Map();
  const destructive = body.verb === 'delist';
  let slots = options.write.maxChanges; // only the first N valid listings are sent to the booking call
  const ids = [];
  const rows = listings.map((l) => {
    const base = { action: `schedule_${body.verb}`, targetType: 'listing', targetId: l.id, label: labelOf(l), destructive: destructive && options.write.live, after: when(body) };
    if (l.error) return { ...base, error: l.error };
    if (!l.id) return { ...base, note: 'Offline dry run: the SKU was not looked up' };
    if (slots > 0) {
      slots -= 1;
      ids.push(l.id);
    }
    return { ...base, before: client ? { booked: booked.get(l.id) ?? null } : undefined, id: l.id };
  });
  let booking;
  const book = () => {
    booking ??= client.write('POST', '/v1/listings/schedule', { ...body, ids }, idempotencyKeyFor({ ...body, ids }, io.runScope));
    return booking;
  };
  for (const row of rows) {
    const { id, ...change } = row;
    if (change.error || !id) {
      yield change;
      continue;
    }
    yield {
      ...change,
      apply: async () => {
        const { data } = await book();
        const result = data?.data ?? data ?? {};
        const skip = (result.skipped ?? []).find((s) => s.listingId === id);
        if (skip) throw new Error(`Not booked: ${skip.reason}`);
        return { note: result.message ?? 'Booked', after: { ...change.after, firstAt: result.firstAt ?? null, lastAt: result.lastAt ?? null } };
      },
    };
  }
}

export async function run(io) {
  const options = readOptions(io.input, io.now());
  let client = null;
  if (options.token) {
    client = clientFor(io, options.token);
    // Crossly compares scopes exactly: listings:write does not include listings:read, and the run reads listings.
    await checkToken(client, { allOf: options.write.live ? ['listings:read', 'listings:write'] : ['listings:read'] });
  } else {
    io.log.warning('No Crossly token: an offline dry run. The input is checked, nothing is read from Crossly.');
  }
  const { counts, fatal } = await applyChanges({
    changes: planChanges(options, client, io),
    options: options.write,
    push: io.push,
    scope: io.runScope,
    onProgress: async (c) => io.status(`Scheduler: ${c.read} listing(s) handled`),
  });
  await io.setValue('SUMMARY', { dryRun: !options.write.live, verb: options.body.verb, mode: options.body.mode, ...counts, stoppedEarly: fatal ?? null });
  return { message: summarizeChanges(counts, { live: options.write.live, fatal }), failed: Boolean(fatal) };
}
