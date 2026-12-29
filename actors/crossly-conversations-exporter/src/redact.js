// Best-effort removal of contact details from message text, used only when the run was asked to output text.
// It cannot find every postal address or name: that is why message text is off by default.
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE = /(?<![\w.])\+?\d[\d\s().-]{7,}\d(?![\w.])/g;
const STREET = /\b\d{1,6}\s+(?:[A-Za-z0-9.'-]+\s+){1,4}(?:street|st|avenue|ave|road|rd|boulevard|blvd|lane|ln|drive|dr|court|ct|way|place|pl)\b\.?(?:[\s,]+(?:apt|apartment|unit|suite|ste|#)\s*[\w-]+)?/gi;

export function redactText(text, { max = 2000 } = {}) {
  if (typeof text !== 'string') return null;
  const clean = text.replace(EMAIL, '[email removed]').replace(PHONE, '[phone removed]').replace(STREET, '[address removed]');
  return clean.length > max ? `${clean.slice(0, max)}...` : clean;
}
