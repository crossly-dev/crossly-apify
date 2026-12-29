<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Listing Health Monitor for Apify</h1>
<p align="center">Listings that need attention and publishes that failed, in one list, with an alert.</p>
<p align="center">
  <a href="https://crossly.net"><img src="https://raw.githubusercontent.com/crossly-dev/.github/main/badges/official-integration.svg" alt="Official Crossly integration" height="28"></a><br>
  <a href="https://github.com/crossly-dev/crossly-apify/actions/workflows/ci.yml"><img src="https://github.com/crossly-dev/crossly-apify/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/crossly-dev/crossly-apify/blob/main/LICENSE"><img src="https://img.shields.io/github/license/crossly-dev/crossly-apify" alt="License"></a>
</p>
<p align="center">
  <a href="https://crossly.net/docs">Docs</a> ·
  <a href="https://crossly.net/docs/api-quickstart">API quickstart</a> ·
  <a href="https://crossly.net/register">Free account</a> ·
  <a href="https://github.com/crossly-dev/crossly-apify">All Crossly Actors</a>
</p>

## What is Crossly Listing Health Monitor?

**Crossly Listing Health Monitor** asks your [Crossly](https://crossly.net) account two questions: **which listings need attention**, and **which publishes failed**. Crossly is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place.

When you sell in several places, small problems hide: an item that sold but is still live somewhere, a quantity that no longer matches your stock, a crosspost that never went through. Crossly detects these; this Actor brings them to you on a schedule, as a dataset and as an alert.

### What can this Actor do?

- **List open listing issues**, most severe first, each with what is wrong and the fix Crossly suggests.
- **List failed publishes** of the last hours: crossposts, updates, delists and relists that did not go through, with the reason.
- **Alert you.** Give it a notification URL and it posts a short summary when something is found.
- **Filter.** By issue type and by marketplace.
- **Link to the fix.** Every row carries the listing's page in Crossly.
- **Stay read only.** It never fixes, retries or dismisses anything.

The issue types Crossly reports:

```
sold_but_live        sold, but a copy is still live somewhere (risk of a double sale)
partially_delisted   delisted in some places, still live in others
qty_mismatch         the marketplace shows a different quantity than your stock
price_drift          the marketplace shows a different price than the listing
missing_sku          the listing has no SKU
publish_failed       the listing could not be published somewhere
stale_sync           the copy has not been checked for a long time
unlinked_live        a live copy that is not linked to an inventory item
platform_hidden      the marketplace is hiding the copy
ebay_multi_variation a multi-variation copy that needs resolving
```

## How to monitor your listings

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `listings:read` scope. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Listing Health Monitor** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Optional: paste a Slack or Discord incoming-webhook URL, or your own https endpoint, into **Notification URL**.
4. Press **Start**, then schedule it (see below).

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token with `listings:read`. Secret. Empty = demo run with sample rows. |
| **Watch listing issues** (`includeIssues`) | Default on. |
| **Issue types** (`issueTypes`) | Only these types. Empty = all. |
| **Watch failed publishes** (`includeFailedPublishes`) | Default on. |
| **Failed within (hours)** (`failedWithinHours`) | How far back to look for failed publishes. Default `24`. |
| **Marketplace** (`platform`) | Only this marketplace id. |
| **Maximum rows** (`maxItems`) | Default `200`. |
| **Notification URL** (`notifyUrl`) | Optional https URL. Secret. |
| **Notify** (`notifyWhen`) | `found` (default) or `always`. |

Only the two problems that lose money, every hour:

```json
{
  "crosslyToken": "crossly_pat_...",
  "issueTypes": ["sold_but_live", "qty_mismatch"],
  "failedWithinHours": 1,
  "notifyUrl": "https://hooks.slack.com/services/T000/B000/XXXX"
}
```

## Output

One row per issue or failed publish:

```json
[
  {
    "kind": "issue",
    "id": "sold_but_live:8a1d2e3f:depop",
    "type": "sold_but_live",
    "severity": "high",
    "platform": "depop",
    "listingId": "8a1d2e3f-4a5b-6c7d-8e9f-0a1b2c3d4e5f",
    "title": "Levi's 501 Original Fit Jeans 32x32",
    "reason": "This item sold but one marketplace copy is still live",
    "suggestedFix": "Delist the remaining copy",
    "detail": null,
    "listedQuantity": null,
    "expectedQuantity": null,
    "listedPrice": null,
    "suggestedPrice": null,
    "currency": null,
    "since": "2026-12-29T08:00:00.000Z",
    "marketplaceUrl": "https://example.com/products/lv-501",
    "dashboardUrl": "https://crossly.net/listings/8a1d2e3f-4a5b-6c7d-8e9f-0a1b2c3d4e5f/edit"
  },
  {
    "kind": "failed_publish",
    "id": "5d4c3b2a-1908-4f7e-8d6c-5b4a39281706",
    "type": "crosspost",
    "severity": "error",
    "platform": "ebay",
    "listingId": "1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9",
    "title": "Leather Belt 34",
    "reason": "The marketplace needs more details",
    "suggestedFix": "Add the missing item specifics and retry",
    "detail": "invalid_details: Brand is required",
    "listedQuantity": null,
    "expectedQuantity": null,
    "listedPrice": null,
    "suggestedPrice": null,
    "currency": null,
    "since": "2026-12-29T10:05:00.000Z",
    "marketplaceUrl": null,
    "dashboardUrl": "https://crossly.net/listings/1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9/edit"
  }
]
```

The wording of `reason` and `suggestedFix` is Crossly's own. A `SUMMARY` record holds the counts, a count per type, and whether the notification was delivered.

### The notification

A JSON `POST` to your URL. A Slack incoming webhook receives `{ "text": ... }`, a Discord webhook `{ "content": ... }`, and any other URL receives `text`, `content`, `source` and `data` (the counts and up to 50 rows):

```
Crossly: 1 listing issue and 1 failed publish need attention
- Levi's 501 Original Fit Jeans 32x32 (depop): This item sold but one marketplace copy is still live. Delist the remaining copy
- Leather Belt 34 (ebay): The marketplace needs more details. Add the missing item specifics and retry
```

Only the summary goes to that URL. Your Crossly token is never sent there.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule. Set **Failed within (hours)** to the gap between runs, so each failed publish is reported once: `1` for an hourly run, `24` for a daily one. Open issues are listed on every run until they are fixed or dismissed in Crossly, which is what you want from a monitor. With **Notify** on `found`, a clean run sends nothing.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Its calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited instead of failing.

## FAQ

**Does it fix or retry anything?**
No. It only reads. Fix an issue, retry a publish or dismiss an issue in Crossly; `dashboardUrl` takes you to the listing.

**Does it check the marketplaces itself?**
No. It reads what your Crossly account already knows, through the Crossly API.

**Why does the same issue appear in every run?**
It is still open. Fix it or dismiss it in Crossly and it disappears. To be alerted only about some types, use **Issue types**.

**What is sent to the notification URL, and is the URL safe?**
A short text summary and the rows. The URL is an Apify secret input, used for that one request and never written to logs, the dataset or the summary. If the request fails the run still succeeds, and the summary says the notification was not delivered.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes this Actor needs and revoke it in Crossly at any time.

**What does a run without a token do?**
It writes a few sample rows so you can see the output. Nothing is read from Crossly.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
