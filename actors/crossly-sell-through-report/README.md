<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Sell-Through Report for Apify</h1>
<p align="center">What share of your listed items sold, and how many days they took, by marketplace, category and brand.</p>

## What is Crossly Sell-Through Report?

**Crossly Sell-Through Report** reads your [Crossly](https://crossly.net) account and writes one row per group (a marketplace, a category, a brand...) with its sell-through rate and its median days to sell. Crossly is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place.

Use it to decide what to list more of: a category that sells half of what you list is a better bet than one that sells one in ten, however pretty the revenue looks.

### What can this Actor do?

- **Group by** marketplace, category, subcategory, brand, condition or department, any combination in one run.
- **Fair rates.** Sell-through counts the items listed in the period that sold within the same age window (`maturityDays`), so an old batch cannot beat a new one just by being older. Items too new to judge are counted separately in `immatureItems`.
- **Days to sell.** The median days from listing to sale for each group.
- **Small groups flagged.** A group with only a few items gets `lowSample: true`, or can be dropped.
- **Read only.** Nothing in your account is changed.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `analytics:read` scope. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Sell-Through Report** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Choose the groupings and the period, then run it.
4. Filter the dataset on `dimension`, or open the **Sell-through** view.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Leave empty to see a demo run with sample rows. |
| **Group by** (`groupBy`) | A list of `marketplace`, `category`, `subcategory`, `brand`, `condition`, `department`. Default: marketplace, category, brand. |
| **Period** (`range`) | `30d`, `90d` (default), `1y`, `ytd`, `all` or `custom`. |
| **From / To** (`from`, `to`) | First and last day of a `custom` period. |
| **Minimum items per group** (`minSample`) | Groups with fewer items are marked `lowSample`. Default `3`. |
| **Leave out small groups** (`dropLowSample`) | Drop the marked groups instead of keeping them. Default off. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "groupBy": ["category", "brand"],
  "range": "1y",
  "minSample": 5
}
```

## Output

Within each grouping the best sell-through comes first. `sellThroughPct` is `null` when a group has nothing to measure yet. Money is in your currency's main unit.

```json
[
  {
    "dimension": "category",
    "key": "Clothing",
    "label": "Clothing",
    "listed": 188,
    "active": 120,
    "unitsSold": 64,
    "sellThroughPct": 41.2,
    "cohortSize": 170,
    "immatureItems": 18,
    "maturityDays": 60,
    "medianDaysToSell": 14,
    "netSales": 2810,
    "marginPct": 44.1,
    "lowSample": false
  }
]
```

A group named `other` rolls up the groups too small to list. The `SUMMARY` record counts the rows and the small groups.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example every month with `range` set to `90d`). Compare runs to see whether a category is improving.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds of the smallest 256 MB container). It makes one data call per grouping, which counts toward your Crossly plan's API rate limit.

## FAQ

**Does it change anything in my Crossly account?**
No. It only reads your analytics. It never creates, edits or deletes anything and never touches your marketplace listings.

**Why median and not average days to sell?**
Crossly reports the median, which one very slow item cannot distort.

**Why is a rate empty?**
There are no items old enough in that group to judge yet, so the rate is `null` rather than zero.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scope you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
