<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Fees Report for Apify</h1>
<p align="center">The marketplace fees and shipping costs of your year, grouped by month and by marketplace, ready for your bookkeeping.</p>

## What is Crossly Fees Report?

**Crossly Fees Report** reads the yearly books of your [Crossly](https://crossly.net) account and writes the cost side as rows: marketplace fees and shipping costs for each month, fees for each marketplace, and a year total, with fee rates against revenue. Crossly is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place.

Use it at month end, quarter end or tax time to hand an accountant (or your own spreadsheet) the fee and shipping lines, without exporting every sale.

### What can this Actor do?

- **Month by month.** Revenue, marketplace fees, shipping costs, fees plus shipping, and the rates against revenue.
- **Marketplace by marketplace.** Sales, revenue, fees, refunds and sales tax collected for each marketplace you sell on, for the whole year.
- **A year total row** that matches the totals in Crossly's bookkeeping.
- **Any calendar year.**
- **Read only.** Nothing in your account is changed.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `analytics:read` scope. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Fees Report** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Choose the **Year** and what to **Group by**, then run it.
4. Download the dataset as CSV or Excel. The `rowType` column (`month`, `platform`, `year`) lets you filter the groups.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Leave empty to see a demo run with sample rows. |
| **Year** (`year`) | The calendar year. Default: the current year. |
| **Group by** (`groupBy`) | `both` (default), `month` or `platform`. The year total is always added. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "year": 2026,
  "groupBy": "both"
}
```

## Output

Money is in your currency's main unit (dollars, not cents). Shipping costs are not split by marketplace in Crossly's books, so marketplace rows carry fees only and `shippingCosts` is `null` there. The `SUMMARY` record holds the year totals and the number of sales still waiting for their details.

```json
[
  {
    "rowType": "month",
    "year": 2026,
    "period": "2026-12",
    "label": "December",
    "platform": null,
    "sales": null,
    "revenue": 3613.2,
    "platformFees": 469.72,
    "shippingCosts": 598.8,
    "feesAndShipping": 1068.52,
    "feeRatePct": 13,
    "feesAndShippingPct": 29.6,
    "refunds": null,
    "taxCollected": null
  },
  {
    "rowType": "platform",
    "year": 2026,
    "period": "2026",
    "label": "ebay",
    "platform": "ebay",
    "sales": 310,
    "revenue": 14210,
    "platformFees": 1847.3,
    "shippingCosts": null,
    "feesAndShipping": null,
    "feeRatePct": 13,
    "feesAndShippingPct": null,
    "refunds": 210,
    "taxCollected": 0
  }
]
```

Revenue here is net sales (sales minus refunds). Fees on a sale that is still waiting for its price and buyer cannot be counted yet, so the summary reports how many such sales there are. Run again after they are filled in.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example the second day of every month). Each run reads the whole year, so the latest dataset always holds year-to-date figures.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds of the smallest 256 MB container). It makes one data call, which counts toward your Crossly plan's API rate limit.

## FAQ

**Does it change anything in my Crossly account?**
No. It only reads your books. It never creates, edits or deletes anything and never touches your marketplace listings.

**Is this tax advice?**
No. It reports the figures Crossly holds. Check them with your accountant.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scope you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
