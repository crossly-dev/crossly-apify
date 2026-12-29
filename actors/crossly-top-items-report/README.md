<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Top Items Report for Apify</h1>
<p align="center">Your best and worst sellers, ranked by revenue, by margin and by how fast they sold.</p>

## What is Crossly Top Items Report?

**Crossly Top Items Report** reads the sales in your [Crossly](https://crossly.net) account for a period, adds up the sales of each item, and ranks the items three ways. Crossly is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place.

Use it to see what is worth sourcing again, which items earned the most, which kept the most of their price, which sold in a day and which sat for months.

### What can this Actor do?

- **Three rankings.** By revenue, by margin (net profit as a share of revenue) and by speed (average days to sell, fewer is better).
- **Best, worst or both** ends of each, with as many items as you ask for.
- **One row per ranked item.** Sales of the same item are added up, with the marketplaces it sold on.
- **Honest margins.** An item with a sale that has no cost entered is left out of the margin ranking, because its margin would be overstated.
- **Read only.** Nothing in your account is changed.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `analytics:read` scope. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Top Items Report** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Choose the period and how many items per list, then run it.
4. Filter the dataset on `lens` and `side`, or open the **Top items** view.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Leave empty to see a demo run with sample rows. |
| **Days back** (`daysBack`) | Rank sales from the last N days. Default `90`. |
| **Since** (`since`) | Rank from this date on (`2026-10-01`). Overrides Days back. |
| **Items per list** (`topN`) | Items for each ranking and side. Default `10`. |
| **Best, worst or both** (`sides`) | `both` (default), `best` or `worst`. |
| **Maximum sales to read** (`maxSales`) | Safety limit, newest sales first. Default `5000`. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "daysBack": 180,
  "topN": 5,
  "sides": "best"
}
```

## Output

Each row is one item in one list. `value` is the number the list is ranked by. Money is in your currency's main unit.

```json
[
  {
    "lens": "revenue",
    "side": "best",
    "rank": 1,
    "value": 212,
    "itemKey": "3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d",
    "title": "Patagonia Better Sweater M",
    "brand": "Patagonia",
    "sku": "PG-1",
    "platforms": ["ebay"],
    "unitsSold": 4,
    "revenue": 212,
    "netProfit": 121.4,
    "marginPct": 57.3,
    "avgDaysToSell": 6,
    "costKnown": true,
    "lastSoldAt": "2026-12-22T10:00:00.000Z"
  }
]
```

The `SUMMARY` record counts the sales read, items ranked, sales left out because the marketplace has not yet given their price, items without cost, and whether the sales limit cut the period short.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example the first of every month with `daysBack` at `30`). Each run is a snapshot you can compare with the last.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a minute of the smallest 256 MB container). Reading sales takes one call per 100 sales, which counts toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
No. It only reads your sales. It never creates, edits or deletes anything and never touches your marketplace listings.

**Why does a "worst" list matter?**
The worst by revenue and margin show items that barely paid for the effort; the slowest by speed show what sat longest. Both help you decide what not to source again.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scope you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
