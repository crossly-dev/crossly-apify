// Small Crossly REST client (Node 22 fetch, no dependencies).
//   GET  /v1/me                 getMe           identity + scopes (used to fail fast on a bad token)
//   GET  /v1/inventory?sku=     listInventory   exact-SKU lookup
//   POST /v1/inventory          createInventory create an item (always sent with an Idempotency-Key)
// Behaviour follows https://crossly.net/docs/api-errors and https://crossly.net/docs/api-rate-limits.
import { createHash } from 'node:crypto';

export const DEFAULT_BASE_URL = 'https://crossly.net/api';

/** An error answer from Crossly (or a network failure). Never carries the token or any request header. */
export class CrosslyError extends Error {
  constructor(message, { status = 0, code = 'error', retryable, correlationId, details, retryAfterSeconds } = {}) {
    super(message);
    this.name = 'CrosslyError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
    this.correlationId = correlationId;
    this.details = details;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** JSON with object keys sorted at every level, so equal bodies always serialise (and hash) equally. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/**
 * Idempotency-Key derived only from the request body, so a re-run of the same item sends the same key
 * (Crossly replays the first response for 24 h) and a changed item gets a new key (a reused key with a
 * different body is a 422 idempotency_key_reused).
 */
export function idempotencyKeyFor(body) {
  return `crossly-apify-${createHash('sha256').update(canonicalJson(body)).digest('hex').slice(0, 40)}`;
}

/** Retry-After as seconds (number or HTTP date), or undefined. */
export function parseRetryAfter(header, now = Date.now()) {
  if (header === null || header === undefined || header === '') return undefined;
  const n = Number(header);
  if (Number.isFinite(n) && n >= 0) return n;
  const t = Date.parse(header);
  return Number.isFinite(t) ? Math.max(0, Math.ceil((t - now) / 1000)) : undefined;
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param {object} opts
 * @param {string} opts.token Personal access token (crossly_pat_...). Only ever placed in the Authorization header.
 * @param {string} [opts.baseUrl]
 * @param {typeof fetch} [opts.fetchImpl]
 * @param {(ms:number)=>Promise<void>} [opts.sleep]
 * @param {()=>number} [opts.now]
 * @param {()=>number} [opts.random]
 * @param {number} [opts.maxRetries] retries for 5xx / network / idempotency_in_progress
 * @param {number} [opts.maxRateLimitRetries] retries for 429 rate_limited
 * @param {number} [opts.maxWaitSeconds] longest single Retry-After wait; a longer one is thrown instead
 * @param {number} [opts.timeoutMs]
 * @param {string} [opts.userAgent]
 * @param {(msg:string)=>void} [opts.onWait] called before every sleep (never receives secrets)
 */
export function createCrosslyClient({
  token,
  baseUrl = DEFAULT_BASE_URL,
  fetchImpl = globalThis.fetch,
  sleep = defaultSleep,
  now = Date.now,
  random = Math.random,
  maxRetries = 5,
  maxRateLimitRetries = 8,
  maxWaitSeconds = 300,
  timeoutMs = 30_000,
  userAgent = 'crossly-apify',
  onWait = () => {},
} = {}) {
  const bearer = String(token ?? '').trim();
  if (!bearer) throw new CrosslyError('A Crossly personal access token is required', { code: 'missing_token' });
  const root = String(baseUrl).replace(/\/+$/, '');

  // X-Quota-Remaining / X-Quota-Reset come on every response: when a bucket is empty, wait for its reset
  // instead of spending a request on a certain 429.
  const quota = { remaining: undefined, resetAt: 0 };

  const backoffMs = (attempt) => Math.min(30_000, 1000 * 2 ** attempt) * (0.5 + random());

  const wait = async (ms, why) => {
    onWait(`${why}: waiting ${Math.ceil(ms / 1000)}s`);
    await sleep(ms);
  };

  async function request({ method = 'GET', path, query, body, idempotencyKey }) {
    const url = new URL(`${root}${path}`);
    for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
    const headers = {
      Authorization: `Bearer ${bearer}`,
      Accept: 'application/json',
      'User-Agent': userAgent,
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

    let retries = 0;
    let rateLimitRetries = 0;
    for (;;) {
      if (quota.remaining === 0 && quota.resetAt > now()) {
        await wait(quota.resetAt - now() + 250, 'Rate limit bucket empty');
      }

      let response;
      try {
        response = await fetchImpl(url, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (cause) {
        if (retries < maxRetries) {
          await wait(backoffMs(retries++), `Network error (${cause?.name ?? 'error'})`);
          continue;
        }
        throw new CrosslyError(`Could not reach Crossly: ${cause?.message ?? cause}`, {
          code: 'network_error',
          retryable: true,
        });
      }

      const remaining = Number(response.headers.get('x-quota-remaining'));
      const reset = Number(response.headers.get('x-quota-reset'));
      if (response.headers.get('x-quota-remaining') !== null && Number.isFinite(remaining)) {
        quota.remaining = remaining;
        quota.resetAt = Number.isFinite(reset) ? now() + reset * 1000 : 0;
      }

      const text = await response.text();
      let data;
      try {
        data = text ? JSON.parse(text) : undefined;
      } catch {
        data = undefined;
      }

      if (response.ok) {
        return { status: response.status, data, replayed: response.headers.get('idempotent-replayed') === 'true' };
      }

      const envelope = data && typeof data === 'object' ? data.error : undefined;
      const retryAfterSeconds = parseRetryAfter(response.headers.get('retry-after'), now());
      const err = new CrosslyError(envelope?.message ?? `Crossly returned HTTP ${response.status}`, {
        status: response.status,
        code: envelope?.code ?? `http_${response.status}`,
        retryable: envelope?.retryable,
        correlationId: data?.correlationId,
        details: envelope?.details,
        retryAfterSeconds,
      });

      if (response.status === 429 && err.code !== 'retry_storm') {
        const waitSec = retryAfterSeconds ?? Math.ceil(backoffMs(rateLimitRetries) / 1000);
        if (rateLimitRetries >= maxRateLimitRetries || waitSec > maxWaitSeconds) throw err;
        rateLimitRetries += 1;
        quota.remaining = undefined;
        await wait(waitSec * 1000 + Math.floor(random() * 500), 'HTTP 429 (Retry-After)');
        continue;
      }
      if (response.status === 409 && err.code === 'idempotency_in_progress' && retries < maxRetries) {
        retries += 1;
        await wait((retryAfterSeconds ?? 2) * 1000, 'Same Idempotency-Key still running');
        continue;
      }
      if (response.status >= 500 && err.retryable !== false && retries < maxRetries) {
        await wait(backoffMs(retries++), `HTTP ${response.status}`);
        continue;
      }
      throw err;
    }
  }

  return {
    /** GET /v1/me (getMe): { userId, email, displayName, subscriptionTier, subscriptionStatus, patPrefix, scopes[] } */
    async getMe() {
      return (await request({ path: '/v1/me' })).data ?? {};
    },

    /** GET /v1/inventory?sku= (listInventory): the existing, non-archived item with exactly this SKU, or null. */
    async findBySku(sku) {
      const { data } = await request({ path: '/v1/inventory', query: { sku, limit: 25 } });
      const rows = Array.isArray(data?.data) ? data.data : [];
      const row = rows.find((r) => r && r.sku === sku && r.status !== 'archived');
      return row ? { id: row.id, status: row.status } : null;
    },

    /** POST /v1/inventory (createInventory). The API answers 201 with the inserted row. */
    async createInventory(body, idempotencyKey = idempotencyKeyFor(body)) {
      const { data, replayed } = await request({ method: 'POST', path: '/v1/inventory', body, idempotencyKey });
      const id = data?.id ?? data?.data?.id ?? data?.item?.id;
      return { id: id === undefined ? undefined : String(id), replayed, raw: data };
    },
  };
}
