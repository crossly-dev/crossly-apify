// Source of truth: /shared/notify.js. The copies in actors/*/src/shared are written by scripts/sync-shared.mjs:
// never edit a copy.
//
// Optional notification to a URL the user supplies (a Slack or Discord incoming webhook, or any https endpoint).
// The URL is a credential in itself: it is never logged and never written to a dataset.

/** The JSON a notification URL receives. Slack reads `text`, Discord reads `content`, anything else gets both plus `data`. */
export function notificationBody(url, { text, data }) {
  const host = new URL(url).hostname;
  if (host === 'hooks.slack.com') return { text };
  if (host === 'discord.com' || host === 'discordapp.com') return { content: text.slice(0, 1900) };
  return { text, content: text, source: 'crossly-apify', data };
}

/**
 * POSTs the notification. Never throws: a failed notification must not lose the run's data.
 * @returns {Promise<{sent:boolean, status?:number, error?:string}>}
 */
export async function sendNotification({ url, text, data, fetchImpl = globalThis.fetch, timeoutMs = 15_000 }) {
  if (!url) return { sent: false };
  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'crossly-apify' },
      body: JSON.stringify(notificationBody(url, { text, data })),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return { sent: false, status: response.status, error: `The notification URL answered HTTP ${response.status}` };
    return { sent: true, status: response.status };
  } catch (err) {
    // The message of a fetch error can quote the URL: report the kind of failure only.
    return { sent: false, error: `The notification URL could not be reached (${err?.name ?? 'error'})` };
  }
}
