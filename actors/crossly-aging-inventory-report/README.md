<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Aging Inventory Report for Apify</h1>
<p align="center">See which stock is stuck and how much cash it ties up.</p>

## What is Crossly Aging Inventory Report?

Slow stock hides in a long inventory list. This Actor reads your [Crossly](https://crossly.net) inventory and lists every item still in stock that has gone unsold for more than the number of days you choose, with its cost and age.

The dataset is sorted oldest first. A readable HTML report in the key-value store (`REPORT`) shows the totals, the age buckets and the 50 oldest items. It only reads.

### What can this Actor do?

- Finds in-stock items unsold for N days or more (first listing date; unlisted items count from acquisition).
- Adds unit cost, total cost and the original price where you recorded them.
- Groups items into age buckets and totals the cost tied up, counting items without a cost separately.
- Writes a `REPORT` HTML page and a `SUMMARY` record next to the dataset.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the scope `inventory:read`. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Aging Inventory Report** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Set **Unsold for at least (days)** and run it.
4. Open the **Readable report** link on the run, or download the dataset as CSV.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. |
| **Unsold for at least (days)** (`minDays`) | Default 90. |
| **Include unlisted items** (`includeUnlisted`) | Count never-listed items from their acquisition or creation date. Default on. |
| **Maximum items to check** (`maxItems`) | 0 means no limit. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "minDays": 90,
  "includeUnlisted": true
}
```

## Output

One row per aged item, oldest first. Costs are in your account currency and are `null` when no cost is recorded.

```json
[
  {
    "id": "3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d",
    "sku": "COAT-WOOL-L",
    "title": "Wool overcoat, size L",
    "status": "active",
    "quantityAvailable": 1,
    "daysUnsold": 212,
    "daysBasis": "listed",
    "bucket": "180-365",
    "firstListedAt": "2026-05-31T10:00:00.000Z",
    "unitCost": 22,
    "totalCost": 22,
    "originalPrice": 95,
    "labels": [
      "outerwear"
    ],
    "warehouseLocation": "Rack 3"
  }
]
```

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example every morning at 7:00). A weekly run on Monday morning keeps the slow-stock list current.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
No. It is read only.

**What about items I never listed?**
They are counted from the acquisition date, or the date they were created in Crossly. The `daysBasis` column tells you which. Turn off **Include unlisted items** to skip them.

**Why is the cost empty?**
The item has no cost recorded in Crossly. Such items are counted in the report but not in the cost total.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
