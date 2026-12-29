<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Sales Time Series Exporter for Apify</h1>
<p align="center">Revenue, units sold and net profit per day or per week, one row per period, ready for a chart.</p>

## What is Crossly Sales Time Series Exporter?

**Crossly Sales Time Series Exporter** reads your sales history from your [Crossly](https://crossly.net) account and writes it as a time series: one row per day or per week with units, revenue, net profit, average sale price and a running revenue total. Crossly is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place.

Use it to feed a chart, a spreadsheet or a dashboard, or to watch a trend week over week without opening Crossly.

### What can this Actor do?

- **Daily or weekly buckets.** Weeks start on Monday and are rolled up from daily figures.
- **Zero-filled.** Days with no sales appear as rows with zero, so a chart has no gaps.
- **Revenue, units and profit** for each bucket, plus average sale price and running revenue.
- **Your time zone.** Choose where a day ends.
- **Read only.** Nothing in your account is changed.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `analytics:read` scope. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Sales Time Series Exporter** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Choose the number of **Days**, the **Bucket size** and your **Time zone**, then run it.
4. Download the dataset as CSV, Excel or JSON, or connect it to your charting tool.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Leave empty to see a demo run with sample rows. |
| **Days** (`days`) | How many days back to export, 1 to 730. Default `30`. |
| **Bucket size** (`granularity`) | `day` (default) or `week`. |
| **Time zone** (`timezone`) | An IANA zone such as `America/New_York`. Default UTC. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "days": 90,
  "granularity": "week",
  "timezone": "America/New_York"
}
```

## Output

One row per bucket, oldest first. Money is in your currency's main unit (dollars, not cents). A `SUMMARY` record holds the totals and the best period.

```json
[
  {
    "periodStart": "2026-12-21",
    "granularity": "week",
    "units": 15,
    "revenue": 702.9,
    "netProfit": 289.75,
    "avgSalePrice": 46.86,
    "cumulativeRevenue": 1215.3,
    "note": null
  }
]
```

For very long windows Crossly groups the figures into coarser buckets than days. The rows then carry the real bucket size in `granularity`, and `note` says so. Use a shorter window when you need daily rows.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example every Monday at 06:00 with `days` set to `90` and `granularity` set to `week`). Point your spreadsheet or dashboard at the task's latest dataset.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds of the smallest 256 MB container). It makes one data call, which counts toward your Crossly plan's API rate limit.

## FAQ

**Does it change anything in my Crossly account?**
No. It only reads your sales. It never creates, edits or deletes anything and never touches your marketplace listings.

**Why is net profit empty for a period?**
Crossly can only work out profit when it knows what the items cost you. With no cost data for a period the value is `null` rather than a made-up number.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scope you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
