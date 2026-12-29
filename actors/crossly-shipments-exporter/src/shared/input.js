// Source of truth: /shared/input.js. The copies in actors/*/src/shared are written by scripts/sync-shared.mjs:
// never edit a copy.
//
// Reading Actor input, the token check and error wording shared by every Actor.
import { CrosslyError } from './client.js';

/** A problem that makes the rest of the run pointless. Its message is shown as the run's status, so write it for the user. */
export class FatalRunError extends Error {
  constructor(message) {
    super(message);
    this.name = 'FatalRunError';
  }
}

export const TOKEN_HELP =
  'Create a Personal Access Token in Crossly at Settings > API & developers > Personal Access Tokens and paste it into "Crossly token".';

export const asObject = (raw) => (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {});

/** The token, trimmed, or '' when none was given. */
export function readToken(input, { required = false } = {}) {
  const token = typeof input?.crosslyToken === 'string' ? input.crosslyToken.trim() : '';
  if (!token && required) throw new FatalRunError(`Missing Crossly token. ${TOKEN_HELP}`);
  return token;
}

/** A whole number within [min, max]; `fallback` when the field is empty. */
export function readInt(input, key, { fallback, min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const raw = input?.[key];
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    const range = max === Number.MAX_SAFE_INTEGER ? `${min} or more` : `between ${min} and ${max}`;
    throw new FatalRunError(`"${key}" must be a whole number, ${range}.`);
  }
  return n;
}

/** One of `allowed`; `fallback` when the field is empty. */
export function readEnum(input, key, allowed, fallback) {
  const raw = input?.[key];
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (!allowed.includes(raw)) throw new FatalRunError(`Unknown ${key} "${raw}". Use one of: ${allowed.join(', ')}.`);
  return raw;
}

/** true only for a real boolean true (or `fallback` when the field is missing). "yes" and 1 are not consent. */
export function readBool(input, key, fallback = false) {
  const raw = input?.[key];
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw !== 'boolean') throw new FatalRunError(`"${key}" must be true or false.`);
  return raw;
}

export function readString(input, key, { fallback = '', maxLength = 500 } = {}) {
  const raw = input?.[key];
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw !== 'string') throw new FatalRunError(`"${key}" must be text.`);
  const s = raw.trim();
  if (s.length > maxLength) throw new FatalRunError(`"${key}" is longer than ${maxLength} characters.`);
  return s || fallback;
}

/** A list of trimmed, non-empty, de-duplicated strings (an array, or one comma separated string). */
export function readStringList(input, key) {
  const raw = input?.[key];
  if (raw === undefined || raw === null || raw === '') return [];
  const parts = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : null;
  if (!parts) throw new FatalRunError(`"${key}" must be a list of text values.`);
  return [...new Set(parts.map((p) => String(p ?? '').trim()).filter(Boolean))];
}

/** A list of objects ("rows" pasted as JSON). */
export function readObjectList(input, key) {
  const raw = input?.[key];
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new FatalRunError(`"${key}" must be a JSON array of objects.`);
  return raw;
}

/** An ISO 8601 date or date-time ("2026-12-01", "2026-12-01T08:00:00Z") as an ISO string, or undefined. */
export function readDate(input, key) {
  const raw = input?.[key];
  if (raw === undefined || raw === null || raw === '') return undefined;
  const t = typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}/.test(raw.trim()) ? Date.parse(raw.trim()) : NaN;
  if (!Number.isFinite(t)) throw new FatalRunError(`"${key}" must be a date such as 2026-12-01 or 2026-12-01T08:00:00Z.`);
  return new Date(t).toISOString();
}

/**
 * The start of the window a monitor or exporter reads: an explicit date wins, else `days` back from now.
 * Returns undefined when neither is set.
 */
export function readSince(input, { dateKey = 'since', daysKey = 'daysBack', now = Date.now(), maxDays = 3650 } = {}) {
  const date = readDate(input, dateKey);
  if (date) return date;
  const days = readInt(input, daysKey, { fallback: undefined, min: 1, max: maxDays });
  return days === undefined ? undefined : new Date(now - days * 86_400_000).toISOString();
}

/** An https URL the user supplies for notifications, or ''. Never log it: it is a credential in itself. */
export function readNotifyUrl(input, key = 'notifyUrl') {
  const raw = input?.[key];
  if (raw === undefined || raw === null || raw === '') return '';
  let url;
  try {
    url = new URL(String(raw).trim());
  } catch {
    throw new FatalRunError(`"${key}" is not a valid URL.`);
  }
  if (url.protocol !== 'https:') throw new FatalRunError(`"${key}" must start with https://.`);
  return url.toString();
}

/** '*' is everything; a write scope also reads its own domain. */
export function hasScope(scopes, wanted) {
  const [domain, level] = wanted.split(':');
  return (
    scopes.includes('*') ||
    scopes.includes(wanted) ||
    scopes.includes(`${domain}:*`) ||
    (level === 'read' && scopes.includes(`${domain}:write`))
  );
}

/**
 * GET /v1/me: fails the run early on a bad token, and on a token that lacks every scope in `anyOf`
 * (or any scope in `allOf`). Returns the identity.
 */
export async function checkToken(client, { allOf = [], anyOf = [] } = {}) {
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
    const missing = allOf.filter((s) => !hasScope(scopes, s));
    if (missing.length) {
      throw new FatalRunError(`This token lacks the "${missing.join('", "')}" scope. Create a Personal Access Token that has it.`);
    }
    if (anyOf.length && !anyOf.some((s) => hasScope(scopes, s))) {
      throw new FatalRunError(`This token needs one of these scopes: ${anyOf.join(', ')}. Create a Personal Access Token that has it.`);
    }
  }
  return me;
}

/** One line for a result row or the run status. Never contains the token. */
export function describeError(err) {
  if (err instanceof CrosslyError) {
    const parts = [`${err.code}${err.status ? ` (HTTP ${err.status})` : ''}: ${err.message}`];
    if (err.required) parts.push(`needs scope ${Array.isArray(err.required) ? err.required.join(' or ') : err.required}`);
    if (err.details?.resetsAt) parts.push(`resets at ${err.details.resetsAt}`);
    if (err.correlationId) parts.push(`correlationId ${err.correlationId}`);
    return parts.join('; ');
  }
  return err?.message ?? String(err);
}

/** Errors after which every further call would fail the same way (and repeating them trips Crossly's retry_storm). */
export const isFatalApiError = (err) =>
  err instanceof CrosslyError &&
  (err.status === 401 || err.status === 403 || err.status === 402 || err.code === 'plan_limit_reached' ||
    err.code === 'retry_storm' || err.code === 'rate_limited');

/** Drops undefined and '' so result rows stay small. null is kept: it is a value. */
export const compact = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ''));
