// Source of truth: /shared/format.js. The copies in actors/*/src/shared are written by scripts/sync-shared.mjs:
// never edit a copy.
//
// Small value helpers for building dataset rows. The API mixes decimal strings ("12.50"), dollars as numbers
// and integer cents: rows always carry plain numbers in the currency's main unit, or null.

/** "12.50" | 12.5 -> 12.5; null, '' or anything unreadable -> null. */
export function toNumber(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Integer cents -> main unit (1250 -> 12.5), or null. */
export function centsToAmount(v) {
  const n = toNumber(v);
  return n === null ? null : Math.round(n) / 100;
}

/** Rounds to cents, so sums of floats do not print 12.499999. */
export const round2 = (n) => (n === null || n === undefined ? null : Math.round(n * 100) / 100);

/** a - b - c..., null when the first value is missing; missing later values count as 0. */
export function minus(first, ...rest) {
  const a = toNumber(first);
  if (a === null) return null;
  return round2(rest.reduce((acc, v) => acc - (toNumber(v) ?? 0), a));
}

/** null instead of undefined, so every row has the same columns. */
export const orNull = (v) => (v === undefined ? null : v);

/** Escapes text for HTML reports. */
export const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** 1234.5 -> "1,234.50" */
export const money = (n) =>
  n === null || n === undefined ? '-' : Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
