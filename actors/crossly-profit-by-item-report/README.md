<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Profit By Item Report for Apify</h1>
<p align="center">See what each item you sold actually earned: price, fees, shipping, cost, net profit, margin and days to sell.</p>

## What is Crossly Profit By Item Report?

**Crossly Profit By Item Report** reads the sold items in your [Crossly](https://crossly.net) account and writes one row per sale to an Apify dataset. Crossly is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place.

Use it when you want the per-item answer rather than a total: which sales made money, which barely broke even, and how long each item took to sell. Download the dataset as CSV or Excel, or send it to a sheet, a dashboard or another Actor.

### What can this Actor do?

- **One row per sold item.** Sale price, marketplace fee, shipping cost, cost of goods, net profit, margin and days to sell, with the item's title, brand and SKU.
- **Pick the period.** The last N days, or everything since a date.
- **Sort the rows.** By date, net profit, margin, days to sell or sale price.
- **Filter by marketplace.** Report only the marketplaces you name.
- **Flag weak data.** `costKnown` is false when no cost is entered for the item, so you know which profits are overstated. Sales still waiting for their price and buyer are left out by default and counted in the summary.
- **Read only.** Nothing in your account is changed.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `analytics:read` scope. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Profit By Item Report** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Choose the period and sorting, then run it.
4. Open the **Profit by item** view of the dataset, or download it.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Leave empty to see a demo run with sample rows. |
| **Days back** (`daysBack`) | Report the last N days. Default `30`. |
| **Since** (`since`) | Report from this date on (`2026-12-01`). Overrides Days back. |
| **Marketplaces** (`platforms`) | Only these marketplace ids. Empty means all. |
| **Sort by** (`sortBy`) | `soldAt` (default), `netProfit`, `marginPct`, `daysToSell` or `salePrice`. |
| **Include sales still waiting for details** (`includePending`) | Off by default. |
| **Maximum rows** (`maxItems`) | Stop after this many rows. `0` means no limit. Default `1000`. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "daysBack": 90,
  "platforms": ["ebay", "poshmark"],
  "sortBy": "netProfit"
}
```

## Output

One row per sold item. Money is in your currency's main unit (dollars, not cents). A `SUMMARY` record holds the totals: revenue, fees, shipping, cost, net profit, overall margin, and how many sales were left out.

```json
[
  {
    "saleId": "demo-sale-1",
    "soldAt": "2026-12-20T15:04:00.000Z",
    "platform": "ebay",
    "orderId": "demo-order-1",
    "title": "Levi's 501 Original Fit Jeans 32x32",
    "brand": "Levi's",
    "sku": "demo-lv-501",
    "inventoryItemId": null,
    "salePrice": 54,
    "platformFee": 7.02,
    "shippingCost": 7.5,
    "costOfGoods": 12,
    "netProfit": 27.48,
    "marginPct": 50.9,
    "daysToSell": 9,
    "costKnown": true,
    "detailsPending": false
  }
]
```

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example the first of every month). A monthly run gives you a per-item profit file for bookkeeping or a review of what is worth sourcing again.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
No. It only reads your sales. It never creates, edits or deletes anything and never touches your marketplace listings.

**Why is a profit missing or too high?**
Crossly can only subtract a cost you entered. Rows with `costKnown: false` have no cost of goods. Rows still `detailsPending` are left out until the marketplace reports the price and buyer.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scope you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
