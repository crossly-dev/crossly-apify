// Crossly Webhook Manager: keeps the account's outbound webhooks equal to a list in the input.
// Crossly operations used (each one exists in https://crossly.net/openapi/seller.json):
//   GET    /v1/me                getMe          token and scope check
//   GET    /v1/webhooks          listWebhooks   the webhooks that exist now (scope webhooks:read)
//   GET    /v1/webhooks/events   listWebhookEvents  the event names that can be subscribed to (webhooks:read)
//   POST   /v1/webhooks          createWebhook  a webhook that is in the list but not in the account (webhooks:write)
//   PATCH  /v1/webhooks/{id}     updateWebhook  events, name, description or enabled differ (webhooks:write)
//   DELETE /v1/webhooks/{id}     deleteWebhook  a webhook that is not in the list, only with allowDelete (webhooks:write)
//
// Every write goes through applyChanges (src/shared/writes.js): dry run by default, confirmChanges to apply,
// an Idempotency-Key per write, one result row per change, a cap per run, deletions only behind allowDelete.
// The signing secret that POST /v1/webhooks returns once is never read, stored, logged or written to a row, and
// webhook URLs (often credentials in themselves) appear in rows only as host plus a short fingerprint.
import { createHash } from 'node:crypto';
import { FatalRunError, checkToken, readObjectList, readStringList, readToken } from './shared/input.js';
import { clientFor } from './shared/runtime.js';
import { applyChanges, readWriteOptions, summarizeChanges } from './shared/writes.js';

export const KINDS = ['json', 'slack', 'discord', 'teams', 'google_chat', 'mattermost', 'basecamp', 'zapier'];
const MAX_ROWS = 200;

/** host + a fingerprint of the full URL: enough to tell hooks apart, never the secret path. */
export function urlLabel(url) {
  try {
    const u = new URL(url);
    return `${u.host}/…${createHash('sha256').update(u.href).digest('hex').slice(0, 6)}`;
  } catch {
    return 'invalid-url';
  }
}

const hrefOf = (url) => {
  try {
    return new URL(url).href;
  } catch {
    return String(url);
  }
};

const sameSet = (a = [], b = []) => a.length === b.length && [...a].sort().every((v, i) => v === [...b].sort()[i]);

export function readOptions(input) {
  const write = readWriteOptions(input, { defaultMaxChanges: 10, hardMaxChanges: 200 });
  const token = readToken(input, { required: write.live });
  const webhooks = readObjectList(input, 'webhooks');
  if (webhooks.length === 0) throw new FatalRunError('Nothing to do: "webhooks" is empty. List the webhooks the account should have.');
  if (webhooks.length > MAX_ROWS) throw new FatalRunError(`"webhooks" has ${webhooks.length} rows, at most ${MAX_ROWS} are allowed.`);
  const protectedPatterns = readStringList(input, 'protectedUrlPatterns').map((p) => p.toLowerCase());
  return { token, webhooks, write, protectedPatterns };
}

/** Checks one input row and returns { want } or { error }. */
export function normalizeRow(row, knownEvents) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return { error: 'The row is not an object' };
  let url;
  try {
    url = new URL(String(row.url ?? '').trim());
  } catch {
    return { error: 'The row has no valid "url"' };
  }
  if (url.protocol !== 'https:') return { error: 'The "url" must start with https://' };
  const kind = row.kind === undefined || row.kind === null || row.kind === '' ? 'json' : String(row.kind);
  if (!KINDS.includes(kind)) return { error: `Unknown "kind" ${kind}. Use one of: ${KINDS.join(', ')}` };
  if (!Array.isArray(row.events) || row.events.length === 0 || row.events.some((e) => typeof e !== 'string' || !e.trim())) {
    return { error: 'The row needs "events": a list of event names such as ["order.created"]' };
  }
  const events = [...new Set(row.events.map((e) => e.trim()))];
  const unknown = knownEvents ? events.filter((e) => !knownEvents.has(e)) : [];
  if (unknown.length) return { error: `No such webhook event: ${unknown.join(', ')}` };
  const want = { url: url.href, kind, events };
  for (const key of ['name', 'description']) {
    if (row[key] === undefined || row[key] === null) continue;
    if (typeof row[key] !== 'string') return { error: `"${key}" must be text` };
    want[key] = row[key].trim();
  }
  if (want.name && want.name.length > 80) return { error: '"name" is longer than 80 characters' };
  if (want.description && want.description.length > 500) return { error: '"description" is longer than 500 characters' };
  if (row.enabled !== undefined && row.enabled !== null) {
    if (typeof row.enabled !== 'boolean') return { error: '"enabled" must be true or false' };
    want.enabled = row.enabled;
  }
  return { want };
}

async function listAll(client) {
  const first = await client.get('/v1/webhooks');
  const rows = [...(first?.data ?? [])];
  const total = first?.pagination?.total;
  // The list is unpaged unless asked; if a server ever pages it anyway, walk the rest.
  for (let page = 2; Number.isFinite(total) && rows.length < total && page <= 50; page += 1) {
    const next = await client.get('/v1/webhooks', { page, pageSize: 100 });
    if (!next?.data?.length) break;
    rows.push(...next.data);
  }
  return rows;
}

const view = (hook) => ({ kind: hook.kind, events: hook.events, name: hook.name ?? null, description: hook.description ?? null, enabled: hook.enabled });

/** Planned changes: creates and updates first, then removals of webhooks that are not in the list. */
export async function* planChanges({ webhooks, protectedPatterns = [] }, client) {
  let existing = [];
  let knownEvents = null;
  if (client) {
    existing = await listAll(client);
    knownEvents = new Set(((await client.get('/v1/webhooks/events'))?.data ?? []).map((e) => e.id));
  }
  const mine = existing.filter((h) => !h.oauthAppId);
  const byUrl = new Map(mine.map((h) => [hrefOf(h.url), h]));
  const wanted = new Set();

  for (const row of webhooks) {
    const { want, error } = normalizeRow(row, knownEvents);
    const label = urlLabel(typeof row?.url === 'string' ? row.url.trim() : '');
    if (error) {
      yield { action: 'check_webhook', targetType: 'webhook', label, error };
      continue;
    }
    if (wanted.has(want.url)) {
      yield { action: 'check_webhook', targetType: 'webhook', label, error: 'This url is listed twice' };
      continue;
    }
    wanted.add(want.url);
    const have = byUrl.get(want.url);
    if (!have) {
      if (want.enabled === false) {
        yield { action: 'create_webhook', targetType: 'webhook', label, error: 'A new webhook starts enabled: create it, then run again with "enabled": false' };
        continue;
      }
      const body = { kind: want.kind, url: want.url, events: want.events, eventDelivery: true };
      if (want.name) body.name = want.name;
      if (want.description) body.description = want.description;
      const after = { kind: want.kind, events: want.events, name: want.name ?? null, enabled: true };
      yield {
        action: 'create_webhook',
        targetType: 'webhook',
        label,
        before: null,
        after,
        // The url is not in `after` (it is a secret in itself), so name it here: two new webhooks with the same
        // kind, events and name would otherwise share one Idempotency-Key and the second would be refused (422).
        keyBody: { action: 'create_webhook', body },
        apply: async (key) => {
          const { data } = await client.write('POST', '/v1/webhooks', body, key);
          // data.secret is deliberately never read.
          return { note: `Created webhook ${data?.id ?? ''}. Its signing secret is not stored by this Actor: rotate it in Crossly to see a new one`.trim() };
        },
      };
      continue;
    }
    if (have.kind !== want.kind) {
      yield { action: 'update_webhook', targetType: 'webhook', targetId: have.id, label, error: `The existing webhook is type "${have.kind}": a type cannot change, remove it and create it again` };
      continue;
    }
    const patch = {};
    if (!sameSet(have.events, want.events)) patch.events = want.events;
    if (want.name !== undefined && want.name !== (have.name ?? '')) patch.name = want.name;
    if (want.description !== undefined && want.description !== (have.description ?? '')) patch.description = want.description;
    if (want.enabled !== undefined && want.enabled !== have.enabled) patch.enabled = want.enabled;
    const before = {};
    const after = {};
    for (const key of Object.keys(patch)) {
      before[key] = view(have)[key];
      after[key] = patch[key];
    }
    yield {
      action: 'update_webhook',
      targetType: 'webhook',
      targetId: have.id,
      label,
      before: Object.keys(patch).length ? before : view(have),
      after: Object.keys(patch).length ? after : view(have),
      noop: Object.keys(patch).length === 0,
      keyBody: { action: 'update_webhook', id: have.id, patch },
      apply: async (key) => void (await client.write('PATCH', `/v1/webhooks/${encodeURIComponent(have.id)}`, patch, key)),
    };
  }

  for (const have of existing) {
    if (wanted.has(hrefOf(have.url))) continue;
    const label = urlLabel(have.url);
    if (have.oauthAppId) continue; // an app's own subscription: never touched
    if (protectedPatterns.some((p) => have.url.toLowerCase().includes(p))) {
      yield { action: 'delete_webhook', targetType: 'webhook', targetId: have.id, label, before: view(have), after: null, noop: true, note: 'Protected by "Never remove URLs containing"' };
      continue;
    }
    yield {
      action: 'delete_webhook',
      targetType: 'webhook',
      targetId: have.id,
      label,
      before: view(have),
      after: null,
      destructive: true,
      keyBody: { action: 'delete_webhook', id: have.id },
      apply: async (key) => void (await client.write('DELETE', `/v1/webhooks/${encodeURIComponent(have.id)}`, undefined, key)),
    };
  }
}

export async function run(io) {
  const options = readOptions(io.input);
  let client = null;
  if (options.token) {
    client = clientFor(io, options.token);
    await checkToken(client, { allOf: options.write.live ? ['webhooks:read', 'webhooks:write'] : ['webhooks:read'] });
  } else {
    io.log.warning('No Crossly token: an offline dry run. The rows are checked, the webhooks in your account are not read.');
  }
  const { counts, fatal } = await applyChanges({
    changes: planChanges(options, client),
    options: options.write,
    push: io.push,
    scope: io.runScope,
    onProgress: async (c) => io.status(`Processed ${c.read}: ${c.changed} changed, ${c.failed} failed`),
  });
  await io.setValue('SUMMARY', { dryRun: !options.write.live, ...counts, stoppedEarly: fatal ?? null });
  return { message: summarizeChanges(counts, { live: options.write.live, fatal }), failed: Boolean(fatal) };
}
