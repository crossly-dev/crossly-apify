<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Orders &amp; Sales Exporter for Apify</h1>
<p align="center">Export your sales and orders for any date range, with fees and net profit on every row.</p>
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

## What is Crossly Orders & Sales Exporter?

**Crossly Orders & Sales Exporter** writes the sales and orders of a date range from your [Crossly](https://crossly.net) account into an Apify dataset. Crossly is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place.

Every row carries the money: sale price, marketplace fee, shipping charged and paid, tax collected, cost of goods, refunds and net profit. It is built for bookkeeping: month-end exports, a profit sheet, a feed for your accountant or accounting tool.

### What can this Actor do?

- **Export sales, orders or both.** Sales are the accounting records (one per sale, with net profit). Orders are what you ship (status, carrier, tracking). Both go into one dataset with the same columns.
- **Any date range.** The last N days for a schedule, or exact From and To dates for a closed month.
- **Totals included.** A `SUMMARY` record adds up price, fees, shipping, cost of goods, refunds and net profit, cancelled rows left out.
- **Filter.** By marketplace, and by order status.
- **Keep personal data out.** Buyer addresses and emails are never exported; the buyer's username only when you ask.
- **Stay read only.** It never changes an order or a sale.

## How to export your sales

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `sales:read` scope, plus `orders:read` if you export orders. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Orders & Sales Exporter** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Choose **What to export** and the date range, then press **Start**.
4. Open the **Output** tab and press **Export** for CSV, Excel or JSON.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Empty = demo run with sample rows. |
| **What to export** (`records`) | `sales` (default), `orders` or `both`. |
| **Days back** (`daysBack`) | Export this many days up to now. Default `30`. Ignored when **From** is set. |
| **From** / **To** (`from`, `to`) | An exact range. **To** includes the whole day; empty means up to now. |
| **Marketplace** (`platform`) | Only rows of this marketplace id. |
| **Order status** (`orderStatus`) | Only orders with this status, for example `needs_fulfillment`. |
| **Include the buyer's username** (`includeBuyer`) | Adds `buyerUsername` to order rows. Default off. |
| **Maximum rows** (`maxItems`) | `0` = no limit (default). |

A closed month, for the books:

```json
{
  "crosslyToken": "crossly_pat_...",
  "records": "sales",
  "from": "2026-11-01",
  "to": "2026-11-30"
}
```

## Output

One row per sale or order. Money is a plain number; a value Crossly does not have is `null`.

```json
[
  {
    "recordType": "sale",
    "id": "5c1e0a52-7d5c-4f0e-9d1c-3a2b1c0d9e8f",
    "date": "2026-11-18T16:42:10.000Z",
    "platform": "ebay",
    "orderId": "a7f3c2d1-0b9e-4c8d-8f7a-6e5d4c3b2a19",
    "orderNumber": null,
    "platformOrderId": "12-34567-89012",
    "status": "sale",
    "channel": null,
    "sku": "LV-501-3232",
    "itemTitle": "Levi's 501 Original Fit Jeans 32x32",
    "quantity": null,
    "currency": "USD",
    "salePrice": 45,
    "platformFee": 5.96,
    "feeSource": "exact",
    "shippingCharged": 6.5,
    "shippingCost": 5.2,
    "taxCollected": 3.71,
    "costOfGoods": 12,
    "refunded": null,
    "netProfit": 28.34,
    "detailsPending": false,
    "cancelledAt": null,
    "shippedAt": null,
    "deliveredAt": null,
    "carrier": null,
    "trackingNumber": null,
    "buyerUsername": null,
    "listingId": "8a1d2e3f-4a5b-6c7d-8e9f-0a1b2c3d4e5f",
    "inventoryItemId": "3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d"
  }
]
```

The `SUMMARY` record:

```json
{
  "from": "2026-11-01T00:00:00.000Z",
  "to": "2026-11-30T23:59:59.999Z",
  "records": "sales",
  "exported": 212,
  "totals": {
    "sale": { "count": 212, "cancelled": 3, "salePrice": 9120.5, "platformFee": 1184.2, "shippingCharged": 990, "shippingCost": 871.4, "costOfGoods": 2710, "refunded": 85, "netProfit": 5259.9 }
  }
}
```

Where the numbers come from: `netProfit` is Crossly's own figure for the sale, not something this Actor calculates, and it is filled on sale rows only. `feeSource` says whether the fee is the exact one the marketplace charged or an estimate. A row with `detailsPending: true` was recorded before its price loaded: its money is `null` until Crossly has it, so re-export recent days later.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule. Two set-ups that work well: daily with **Days back** `1` to append yesterday to a sheet, or on the 1st of each month with **Days back** `31` for a month-end file. Send each run's dataset to Google Sheets, Make, Zapier or n8n with Apify's integrations.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Its calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited instead of failing.

## FAQ

**What is the difference between a sale and an order?**
An order is the thing you ship: it has a status, a carrier and a tracking number. A sale is the accounting record of that order's money. For bookkeeping export sales; for fulfilment export orders.

**Which date decides whether a row is in the range?**
For a sale, the time Crossly recorded it. For an order, the time the order was created.

**Why is a price or fee empty?**
Either the row has `detailsPending: true` (the details have not loaded yet), or Crossly does not hold that value, for example cost of goods on an item with no cost entered.

**Does it export buyer names and addresses?**
No addresses, no emails. The buyer's username is exported only when **Include the buyer's username** is on.

**Does it change anything?**
No. It only reads, with `sales:read` and `orders:read`.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes this Actor needs and revoke it in Crossly at any time.

**What does a run without a token do?**
It writes a few sample rows so you can see the output. Nothing is read from Crossly.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
