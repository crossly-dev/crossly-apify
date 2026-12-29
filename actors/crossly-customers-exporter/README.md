<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Customers Exporter for Apify</h1>
<p align="center">Your buyers with order counts and totals in one dataset: usernames and numbers, never contact details.</p>

## What is Crossly Customers Exporter?

[Crossly](https://crossly.net) is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place. Crossly groups your orders by buyer. This Actor reads that customer list and writes one row per buyer, so you can find your repeat buyers and best customers.

It only reads. It changes nothing in your account.

### What can this Actor do?

- Username, the marketplaces the buyer bought on, order count, total spent and the best rating Crossly knows.
- Optional first and last order dates, days since the last order, average order value, repeat-buyer flag, returns, cancellations and offers.
- Filter by minimum orders, minimum total spent or part of a username.
- Export to JSON, CSV or Excel from Apify, or feed the dataset to your own tools.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `customers:read` scope. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Customers Exporter** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Choose your filters (for example minimum orders 2 for repeat buyers) and press **Start**.
4. Read the rows in the **Customers** view or export the dataset.

## What it never outputs

Buyer personal data stays out. The Actor never outputs a buyer's email address, phone number, postal address or real name, nor their photo or messages. A row holds the buyer's marketplace username and numbers only. The optional order lookup reads only the numeric stats block of a buyer, nothing else.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Leave it empty for a demo run with sample data. |
| **Search** (`search`) | Only usernames containing this text. |
| **Minimum orders** (`minOrders`) | Only buyers with at least this many orders. |
| **Minimum total spent** (`minTotalSpent`) | Only buyers who spent at least this much. |
| **Add order dates and repeat-buyer flag** (`includeOrderStats`) | One extra call per buyer. Off by default. |
| **Maximum order lookups** (`maxStatsLookups`) | The most buyers looked up per run. Default 200. |
| **Maximum rows** (`maxItems`) | Stop after this many buyers. 0 means no limit. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "minOrders": 2,
  "includeOrderStats": true
}
```

## Output

One row per buyer. The order-stat fields are `null` unless "Add order dates and repeat-buyer flag" is on.

```json
[
  {
    "handle": "vintage_fan_22",
    "platforms": [
      "ebay",
      "poshmark"
    ],
    "totalOrders": 4,
    "totalSpent": 212.5,
    "ratingValue": 4.9,
    "ratingCount": 31,
    "ratingPlatform": "ebay",
    "firstOrderAt": "2026-03-02T10:00:00.000Z",
    "lastOrderAt": "2026-12-01T16:20:00.000Z",
    "daysSinceLastOrder": 28,
    "avgOrderValue": 53.1,
    "repeatBuyer": true,
    "returnsCount": 0,
    "cancelledCount": 0,
    "offersCount": 3
  }
]
```

A run summary is saved under the key `SUMMARY` in the run's key-value store.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example every morning at 7:00). A monthly run with "Minimum orders" 2 gives you a fresh list of repeat buyers.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
No. It is read only.

**Why is there no email or address?**
On purpose. This Actor exports who your customers are and what they spent, not how to contact them. Contact details never appear in the dataset.

**Why are the order dates empty?**
They need "Add order dates and repeat-buyer flag", and are only read for the first "Maximum order lookups" buyers.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
