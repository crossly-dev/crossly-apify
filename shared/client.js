// Source of truth: /shared/client.js. The copies in actors/*/src/shared are written by scripts/sync-shared.mjs:
// never edit a copy.
//
// The one Crossly REST client every Actor uses (Node 22 fetch, no dependencies).
// Behaviour follows https://crossly.net/docs/api-errors, /docs/api-rate-limits and /docs/api-pagination.
import { createHash } from 'node:crypto';

export const DEFAULT_BASE_URL = 'https://crossly.net/api';
export const MAX_PAGE_SIZE = 100; // every v1 list endpoint caps `limit` at 100

/** An error answer from Crossly (or a network failure). Never carries the token or any request header. */
export class CrosslyError extends Error {
  constructor(message, { status = 0, code = 'error', retryable, correlationId, details, retryAfterSeconds, required } = {}) {
    super(message);
    this.name = 'CrosslyError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
    this.correlationId = correlationId;
    this.details = details;
    this.retryAfterSeconds = retryAfterSeconds;
    this.required = required; // the scope a 403 insufficient_scope wanted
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
 * Idempotency-Key for a write. Crossly replays the first response for 24 h per (token, method, path, key), and a
 * reused key with a different body is a 422 idempotency_key_reused.
 *   no scope  -> derived from the body alone: the same create sent by two runs happens once (use for creates).
 *   scope     -> derived from the scope (normally the run id) and the body: a retry inside one run is safe, and a
 *                later run applies the change again (use for updates, where "set X to 5" must not be swallowed
 *                because an earlier run also set it to 5).
 */
export function idempotencyKeyFor(body, scope = '') {
  const text = scope ? `${scope}\n${canonicalJson(body)}` : canonicalJson(body);
  return `crossly-apify-${createHash('sha256').update(text).digest('hex').slice(0, 40)}`;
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
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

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
    const verb = String(method).toUpperCase();
    if (WRITE_METHODS.has(verb) && !idempotencyKey) {
      // A write without a key could run twice on a retry. This is a bug in the caller, never a user error.
      throw new CrosslyError(`${verb} ${path} was sent without an Idempotency-Key`, { code: 'missing_idempotency_key' });
    }
    const url = new URL(`${root}${path}`);
    for (const [k, v] of Object.entries(query ?? {})) {
      if (v === undefined || v === null || v === '') continue;
      if (Array.isArray(v)) v.forEach((x) => url.searchParams.append(k, String(x)));
      else url.searchParams.set(k, String(v));
    }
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
          method: verb,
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

      // Two error shapes exist: the envelope { error: { code, message } } and, for a request the router itself
      // refuses (a bad query string), { error: "Validation Error", message: "..." }.
      const raw = data && typeof data === 'object' ? data.error : undefined;
      const envelope = raw && typeof raw === 'object' ? raw : undefined;
      const flatCode = typeof raw === 'string' ? raw.toLowerCase().replace(/[^a-z0-9]+/g, '_') : undefined;
      const retryAfterSeconds = parseRetryAfter(response.headers.get('retry-after'), now());
      const err = new CrosslyError(envelope?.message ?? (flatCode && data?.message) ?? `Crossly returned HTTP ${response.status}`, {
        status: response.status,
        code: envelope?.code ?? flatCode ?? `http_${response.status}`,
        retryable: envelope?.retryable,
        correlationId: data?.correlationId,
        details: envelope?.details,
        retryAfterSeconds,
        required: envelope?.required,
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

  /** GET that returns the parsed body. */
  async function get(path, query) {
    return (await request({ path, query })).data;
  }

  /**
   * A write (POST, PUT, PATCH, DELETE). `idempotencyKey` is required: build it with idempotencyKeyFor.
   * Returns { data, replayed, status }.
   */
  async function write(method, path, body, idempotencyKey) {
    return request({ method, path, body, idempotencyKey });
  }

  /**
   * Walks a page-based list endpoint ({ data: [...], pagination: { page, limit, total?, totalPages? } }).
   * Some lists (listings, orders, sales, inbox) omit the totals: the end is a page shorter than the limit.
   * `maxItems` 0 = everything.
   */
  async function* paginate(path, { query = {}, pageSize = MAX_PAGE_SIZE, maxItems = 0, dataKey = 'data' } = {}) {
    const limit = Math.max(1, Math.min(MAX_PAGE_SIZE, maxItems > 0 ? Math.min(pageSize, maxItems) : pageSize));
    let page = 1;
    let seen = 0;
    for (;;) {
      const data = await get(path, { ...query, page, limit });
      const rows = Array.isArray(data?.[dataKey]) ? data[dataKey] : [];
      for (const row of rows) {
        yield row;
        seen += 1;
        if (maxItems > 0 && seen >= maxItems) return;
      }
      const totalPages = data?.pagination?.totalPages ?? data?.pagination?.pages;
      if (rows.length < limit || (Number.isFinite(totalPages) && page >= totalPages)) return;
      page += 1;
    }
  }

  /** Walks a keyset list endpoint: pass meta.nextCursor back as `cursor` until it is null. */
  async function* paginateCursor(path, { query = {}, pageSize = MAX_PAGE_SIZE, maxItems = 0 } = {}) {
    let cursor;
    let seen = 0;
    for (;;) {
      const data = await get(path, { ...query, limit: pageSize, cursor });
      const rows = Array.isArray(data?.data) ? data.data : [];
      for (const row of rows) {
        yield row;
        seen += 1;
        if (maxItems > 0 && seen >= maxItems) return;
      }
      cursor = data?.meta?.nextCursor;
      if (!cursor || rows.length === 0) return;
    }
  }

  return {
    request,
    get,
    write,
    paginate,
    paginateCursor,
    /** GET /v1/me (getMe): { userId, email, displayName, subscriptionTier, subscriptionStatus, patPrefix, scopes[] } */
    async getMe() {
      return (await get('/v1/me')) ?? {};
    },
  };
}
