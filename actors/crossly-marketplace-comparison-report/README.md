<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Marketplace Comparison Report for Apify</h1>
<p align="center">See which of the marketplaces you sell on earns the most: sales, revenue, fees, margin and sell-through, side by side.</p>

## What is Crossly Marketplace Comparison Report?

**Crossly Marketplace Comparison Report** reads your [Crossly](https://crossly.net) account and writes one row per marketplace for the period you choose, plus a readable HTML report. Crossly is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place.

Use it to decide where to spend your listing time: which marketplace brings the most revenue, which keeps the most after fees, where items sell fastest and where listings go stale.

### What can this Actor do?

- **Compare every marketplace in one table.** Units sold, revenue (net of refunds), net profit, fees, average price, share of revenue, fee rate, margin, sell-through, median days to sell, cancel and return rates, active and stale listings.
- **Any period.** Last 7, 30 or 90 days, last year, year to date, all time, or your own dates.
- **A report you can open.** The `REPORT` record in the run's key-value store is a self-contained HTML table you can open in a browser, print or save as PDF.
- **Filter.** Compare only the marketplaces you name, and hide marketplaces with no activity.
- **Read only.** Nothing in your account is changed.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `analytics:read` scope. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Marketplace Comparison Report** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Choose the period and run it.
4. Read the **Marketplace comparison** view of the dataset, or open the `REPORT` record in the key-value store.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Leave empty to see a demo run with sample rows. |
| **Period** (`range`) | `7d`, `30d` (default), `90d`, `1y`, `ytd`, `all` or `custom`. |
| **From / To** (`from`, `to`) | First and last day of a `custom` period, for example `2026-11-01`. |
| **Marketplaces** (`platforms`) | Only these marketplace ids. Empty means all. |
| **Include marketplaces with no activity** (`includeEmpty`) | Off by default. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "range": "custom",
  "from": "2026-11-01",
  "to": "2026-11-30"
}
```

## Output

One row per marketplace, highest revenue first. Money is in your currency's main unit (dollars, not cents) and rates are percentages. Rates that need enough data (such as sell-through) are `null` when there is not enough. A `SUMMARY` record holds the totals and Crossly's data-quality counts (for example sales still waiting for details).

```json
[
  {
    "platform": "ebay",
    "connected": true,
    "unitsSold": 41,
    "revenue": 1893.5,
    "netProfit": 811.2,
    "fees": 246.16,
    "avgSalePrice": 46.18,
    "revenueSharePct": 52.4,
    "takeRatePct": 13,
    "marginPct": 42.8,
    "sellThroughPct": 38.5,
    "medianDaysToSell": 12,
    "cancelRatePct": 2.4,
    "returnRatePct": 4.9,
    "shippingSubsidy": 3.1,
    "activeListings": 212,
    "staleListings": 61,
    "periodFrom": "2026-11-30",
    "periodTo": "2026-12-29"
  }
]
```

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example the first of every month with the period `30d`). Each run keeps its own dataset and report, so you can compare months.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds of the smallest 256 MB container). It makes one data call, which counts toward your Crossly plan's API rate limit.

## FAQ

**Does it change anything in my Crossly account?**
No. It only reads your analytics. It never creates, edits or deletes anything and never touches your marketplace listings.

**Why is sell-through empty for a marketplace?**
Sell-through compares the items you listed with how many sold at the same age. With no matching items yet there is nothing to compare, so the value is `null` rather than zero.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scope you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
