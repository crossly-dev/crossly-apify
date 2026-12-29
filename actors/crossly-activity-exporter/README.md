<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Activity Exporter for Apify</h1>
<p align="center">Export your Crossly activity log for a date range: what happened, when, who did it and what went wrong.</p>

## What is Crossly Activity Exporter?

[Crossly](https://crossly.net) is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place. Every action in your account, whether you, a team member, an app or an automation rule did it, is written to an **activity log**: an item was added, a listing was delisted, a price changed, an order shipped, something failed.

**Crossly Activity Exporter** reads that log for a date range and writes it to an Apify dataset, so you can keep it, filter it in a spreadsheet, audit a team or find every failure of last week. It is read-only.

### What can this Actor do?

- **Export any date range**, from a start and end date or simply the last N days.
- **Filter** by area (listings, inventory, orders, shipping, messages, automations, connections, settings, billing, account, emails), by outcome (for example only failures) and by marketplace.
- **Plain-language rows.** Each event has its time, area, action, outcome, a title, one sentence, the marketplace, what it was about, who did it and, for failures, the failure headline and error text.
- **Walk the whole log.** It follows Crossly's paging to the end and waits out rate limits.
- **Schedule it** to keep a running archive or to feed an alert on failures.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `activity:read` scope. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Activity Exporter** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Set the date range and filters and run. Without a token the Actor writes two sample rows.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Leave it empty for a demo run. |
| **From date** (`since`) | Start of the range, inclusive. If empty, **Days back** is used. |
| **To date** (`until`) | End of the range, exclusive. Empty means up to now. |
| **Days back** (`daysBack`) | The last N days when From date is empty. Default 7. |
| **Area** (`area`) | Only one area of your account. Default all. |
| **Outcome** (`status`) | `any` (default), `success`, `failure`, `partial`, `pending` or `skipped`. |
| **Marketplace id** (`platform`) | Only events about one marketplace, lowercase id. |
| **Maximum events** (`maxItems`) | Stop after this many, newest first. Default 1000, `0` = no limit. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "since": "2026-12-01",
  "until": "2027-01-01",
  "status": "failure",
  "maxItems": 0
}
```

## Output

One row per event, newest first, and a `SUMMARY` record with the number exported and how many events matched in Crossly.

```json
[
  {
    "id": "bbcc1452-fc96-45e7-a1f9-674c50f9eef1",
    "at": "2026-12-28T18:20:11.000Z",
    "area": "listings",
    "action": "listing.delist",
    "status": "failure",
    "title": "Delist failed",
    "sentence": "Could not delist Levi's 501 Jeans",
    "platform": "ebay",
    "account": "demo-seller",
    "targetType": "listing",
    "targetId": "8a1d2e3f-4a5b-6c7d-8e9f-0a1b2c3d4e5f",
    "by": "Automation rule",
    "source": "automation",
    "failure": "The marketplace did not accept the request",
    "errorMessage": "rejected"
  }
]
```

Events that Crossly marks as internal are not exported. The raw technical detail of an event is not copied; the rows hold the same plain-language fields you see in Crossly.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule, for example every morning with **Days back** set to 1. With **Outcome** set to `failure` and a dataset webhook, you get a feed of what went wrong. To keep a complete archive, run it daily and keep the datasets.

## How much does it cost?

The Actor itself is free: there is no per-event or monthly Actor fee. You pay only Apify platform usage (a run is seconds of the smallest 256 MB container). The log is read 200 events per call and counts toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
No. It only reads.

**Does it include my team's activity?**
It exports what your token is allowed to see in the activity log, which is your account's log.

**Why is a row missing that I see in Crossly?**
Check the date range, the filters and **Maximum events**. The summary says whether the limit was reached.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
