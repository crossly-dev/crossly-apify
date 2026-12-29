// The import loop. All I/O is injected (client, item source, result sink), so it is unit tested with fakes.
import { CrosslyError, idempotencyKeyFor } from './crossly.js';
import { CONDITIONS, DEFAULT_OPTIONS, mapItem } from './mapping.js';

/** A problem that makes the rest of the run pointless (bad token, plan limit, retry storm). */
export class FatalRunError extends Error {
  constructor(message) {
    super(message);
    this.name = 'FatalRunError';
  }
}

const PRICE_TARGETS = ['originalPrice', 'costBasis', 'ignore'];
const DESCRIPTION_TARGETS = ['notes', 'ignore'];

/** Validates and defaults the Actor input. Throws FatalRunError with a message fit for the run status. */
export function normalizeInput(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const mode = input.mode ?? 'dryRun';
  if (mode !== 'inventory' && mode !== 'dryRun') {
    throw new FatalRunError(`Unknown mode "${mode}". Use "inventory" or "dryRun".`);
  }
  const token = typeof input.crosslyToken === 'string' ? input.crosslyToken.trim() : '';
  if (!token && mode !== 'dryRun') {
    throw new FatalRunError(
      'Missing Crossly token. Create a Personal Access Token in Crossly at Settings > API & developers and paste it into "Crossly token".',
    );
  }
  if (input.confirmChanges !== undefined && input.confirmChanges !== null && typeof input.confirmChanges !== 'boolean') {
    throw new FatalRunError('"confirmChanges" must be true or false.');
  }
  if (mode === 'inventory' && input.confirmChanges !== true) {
    throw new FatalRunError(
      'Mode is "Create inventory items" but "Confirm changes" is not ticked, so nothing was created. Tick "Confirm changes" to create the items, or use the dry run mode to preview.',
    );
  }
  const datasetId = typeof input.datasetId === 'string' ? input.datasetId.trim() : '';
  const items = Array.isArray(input.items) ? input.items : [];
  if (input.items !== undefined && input.items !== null && !Array.isArray(input.items)) {
    throw new FatalRunError('"items" must be a JSON array of objects.');
  }
  if (!datasetId && items.length === 0) {
    throw new FatalRunError('Nothing to import: pick a "Source dataset" or paste "Items".');
  }
  const maxItems = input.maxItems === undefined || input.maxItems === null ? 100 : Number(input.maxItems);
  if (!Number.isInteger(maxItems) || maxItems < 0) {
    throw new FatalRunError('"maxItems" must be a whole number, 0 or more (0 means no limit).');
  }
  const priceTarget = input.priceTarget ?? DEFAULT_OPTIONS.priceTarget;
  if (!PRICE_TARGETS.includes(priceTarget)) throw new FatalRunError(`Unknown priceTarget "${priceTarget}".`);
  const descriptionTarget = input.descriptionTarget ?? DEFAULT_OPTIONS.descriptionTarget;
  if (!DESCRIPTION_TARGETS.includes(descriptionTarget)) {
    throw new FatalRunError(`Unknown descriptionTarget "${descriptionTarget}".`);
  }
  const defaultCondition = input.defaultCondition ?? 'none';
  if (defaultCondition !== 'none' && !CONDITIONS.includes(defaultCondition)) {
    throw new FatalRunError(`Unknown defaultCondition "${defaultCondition}".`);
  }
  const defaultQuantity = input.defaultQuantity === undefined ? 1 : Number(input.defaultQuantity);
  if (!Number.isInteger(defaultQuantity) || defaultQuantity < 0) {
    throw new FatalRunError('"defaultQuantity" must be a whole number, 0 or more.');
  }
  const fieldMapping = input.fieldMapping && typeof input.fieldMapping === 'object' && !Array.isArray(input.fieldMapping)
    ? input.fieldMapping
    : {};

  return {
    mode,
    token,
    datasetId,
    items,
    maxItems,
    skipExistingBySku: input.skipExistingBySku !== false,
    mapping: {
      mapping: fieldMapping,
      priceTarget,
      descriptionTarget,
      includeSourceUrlInNotes: input.includeSourceUrlInNotes !== false,
      skuPrefix: typeof input.skuPrefix === 'string' ? input.skuPrefix.trim() : '',
      defaultCondition,
      defaultQuantity,
      defaultTags: Array.isArray(input.defaultTags) ? input.defaultTags : [],
      defaultLabels: Array.isArray(input.labels) ? input.labels : [],
    },
  };
}

const has = (scopes, wanted) =>
  scopes.includes('*') || scopes.includes(wanted) || scopes.includes(`${wanted.split(':')[0]}:*`);

/** GET /v1/me. Fails the run early on a bad token or a token without the inventory scope. */
export async function preflight(client, { dryRun }) {
  let me;
  try {
    me = await client.getMe();
  } catch (err) {
    if (err instanceof CrosslyError && err.status === 401) {
      throw new FatalRunError(
        'Crossly rejected the token (401). Check it is a current Personal Access Token (starts with crossly_pat_) and has not been revoked.',
      );
    }
    throw new FatalRunError(`Could not verify the Crossly token: ${describeError(err)}`);
  }
  const scopes = Array.isArray(me.scopes) ? me.scopes : undefined;
  if (scopes) {
    const needed = dryRun ? ['inventory:read', 'inventory:write'] : ['inventory:write'];
    if (!needed.some((s) => has(scopes, s))) {
      throw new FatalRunError(
        `This token lacks the "${needed[needed.length - 1]}" scope. Create a new Personal Access Token with inventory:write${dryRun ? '' : ' (and inventory:read for SKU de-duplication)'}.`,
      );
    }
  }
  return me;
}

export function describeError(err) {
  if (err instanceof CrosslyError) {
    const parts = [`${err.code}${err.status ? ` (HTTP ${err.status})` : ''}: ${err.message}`];
    if (err.details?.resetsAt) parts.push(`resets at ${err.details.resetsAt}`);
    if (err.correlationId) parts.push(`correlationId ${err.correlationId}`);
    return parts.join('; ');
  }
  return err?.message ?? String(err);
}

// Errors after which every further item would fail the same way (and repeating them trips Crossly's retry_storm).
const isFatal = (err) =>
  err instanceof CrosslyError &&
  (err.status === 401 || err.status === 403 || err.code === 'plan_limit_reached' || err.code === 'retry_storm' ||
    err.code === 'rate_limited' || err.status === 402);

const compact = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ''));

/**
 * @param {object} deps
 * @param {{findBySku?:Function, createInventory:Function}|null} deps.client null = offline dry run (no token)
 * @param {AsyncIterable<unknown>|Iterable<unknown>} deps.source dataset items, then inline items
 * @param {(row:object)=>Promise<void>} deps.pushResult
 * @param {(counts:object)=>Promise<void>} [deps.onProgress]
 * @param {object} deps.options result of normalizeInput
 */
export async function runImport({ client, source, pushResult, onProgress = async () => {}, options }) {
  const counts = { read: 0, created: 0, skipped: 0, failed: 0 };
  const seenKeys = new Set();
  const dryRun = options.mode === 'dryRun';
  let fatal;

  const emit = async (index, mapped, status, extra = {}) => {
    counts[status] += 1;
    await pushResult(
      compact({
        index,
        sku: mapped?.sku,
        title: mapped?.title,
        status,
        crosslyItemId: extra.crosslyItemId,
        error: extra.error,
        note: extra.note,
        sourceUrl: mapped?.sourceUrl,
      }),
    );
  };

  let index = -1;
  for await (const item of source) {
    if (options.maxItems > 0 && counts.read >= options.maxItems) break;
    index += 1;
    counts.read += 1;

    const mapped = mapItem(item, options.mapping);
    const warn = mapped.warnings.length ? `Warnings: ${mapped.warnings.join('; ')}` : undefined;
    if (!mapped.ok) {
      await emit(index, mapped, 'failed', { error: mapped.error });
    } else {
      const key = idempotencyKeyFor(mapped.body);
      try {
        if (seenKeys.has(key)) {
          await emit(index, mapped, 'skipped', { note: ['Identical row already handled in this run', warn].filter(Boolean).join('. ') });
        } else {
          seenKeys.add(key);
          let existing = null;
          if (client && options.skipExistingBySku && mapped.sku) {
            existing = await client.findBySku(mapped.sku);
          }
          if (existing) {
            await emit(index, mapped, 'skipped', {
              crosslyItemId: existing.id,
              note: ['SKU already in Crossly', warn].filter(Boolean).join('. '),
            });
          } else if (dryRun) {
            await emit(index, mapped, 'skipped', {
              note: [client ? 'Dry run: valid, would be created' : 'Dry run (offline, no token): valid, SKU lookup skipped', warn]
                .filter(Boolean)
                .join('. '),
            });
          } else {
            const created = await client.createInventory(mapped.body, key);
            if (created.replayed) {
              await emit(index, mapped, 'skipped', {
                crosslyItemId: created.id,
                note: ['Already created by an earlier run (idempotent replay)', warn].filter(Boolean).join('. '),
              });
            } else {
              await emit(index, mapped, 'created', { crosslyItemId: created.id, note: warn });
            }
          }
        }
      } catch (err) {
        await emit(index, mapped, 'failed', { error: describeError(err) });
        if (isFatal(err)) {
          fatal = describeError(err);
          break;
        }
      }
    }
    if (counts.read % 5 === 0) await onProgress({ ...counts });
  }
  return { counts, fatal };
}

/** One line for the run's status message. */
export function summarize(counts, { dryRun, fatal } = {}) {
  const parts = [];
  if (dryRun) parts.push(`Dry run: ${counts.read} item(s) checked, ${counts.failed} invalid, ${counts.skipped} valid or already in Crossly`);
  else parts.push(`Created ${counts.created}, skipped ${counts.skipped}, failed ${counts.failed} of ${counts.read} item(s)`);
  if (fatal) parts.push(`Stopped early: ${fatal}`);
  return parts.join('. ');
}
