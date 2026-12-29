<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Shipments Exporter for Apify</h1>
<p align="center">Export shipments and tracking per order for any date range, ready for reconciling postage and delivery.</p>

## What is Crossly Shipments Exporter?

[Crossly](https://crossly.net) is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place. This Actor reads the orders that have shipped and writes one dataset row per order (or per parcel) with the carrier, tracking number, carrier status, ship and delivery dates and what the label cost. Use it to reconcile postage, find parcels that never arrived, or hand tracking data to another tool.

### What can this Actor do?

- Export shipments for a date range, filtered on the ship date or the order date.
- Show carrier, service, tracking number, the latest carrier status, estimated and actual delivery.
- Show the label cost, and when the tracking was sent on to the marketplace order.
- Give one row per parcel for orders that shipped in several boxes (turn on **Every parcel**), with voided labels marked.
- Filter to one marketplace.
- Keep buyer data out: rows show only the destination city, region and country. A buyer's name, email, phone number and street address are never output.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `orders:read` scope. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Shipments Exporter** on Apify and paste the token into **Crossly token** (Apify stores it encrypted). Without a token the Actor writes a sample row so you can see the output first.
3. Choose the dates and start the run.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Empty means a demo run. |
| **From date** (`since`) / **Until date** (`until`) | The range, for example `2026-12-01`. |
| **Days back** (`daysBack`) | The last N days, used when From date is empty. |
| **Date to filter on** (`dateField`) | `shippedAt` (default) or `createdAt`. |
| **Marketplace** (`platform`) | Only orders from this marketplace id. |
| **Every parcel** (`includeParcels`) | One row per parcel. One extra call per order. Off by default. |
| **Only orders that shipped** (`onlyWithTracking`) | On by default: skip orders with no tracking number and no ship date. |
| **Maximum rows** (`maxItems`) | Stop after this many rows, default 1000. 0 means no limit. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "since": "2026-12-01",
  "until": "2026-12-31",
  "includeParcels": false
}
```

## Output

One dataset row per order (or parcel), plus a `SUMMARY` record with the number of orders and rows and the range used.

```json
[
  {
    "orderId": "7c1e5b9a-3d42-4f60-9a1b-2e8d4c6f0a11",
    "orderNumber": "CR-10482",
    "platform": "ebay",
    "orderStatus": "delivered",
    "itemTitle": "Vintage Levi 501 Jeans 32x30",
    "parcel": 1,
    "parcels": 1,
    "carrier": "USPS",
    "trackingNumber": "9400111899223197428490",
    "carrierStatus": "delivered",
    "shippedAt": "2026-12-27T16:20:00.000Z",
    "deliveredAt": "2026-12-29T10:05:00.000Z",
    "labelCost": 5.62,
    "shipToCity": "Austin",
    "shipToRegion": "TX",
    "shipToCountry": "US"
  }
]
```

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example every Monday at 6:00 with **Days back** set to 7). The dataset can feed a spreadsheet or an accounting tool through an Apify integration.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited. **Every parcel** makes one extra call per order.

## FAQ

**Does it change anything in my Crossly account?**
No. It only reads orders and their parcels.

**Does it output buyer personal data?**
No. Rows hold order ids, the item, carrier, tracking, dates, label cost and the destination city, region and country. A buyer's email, phone number, name and street address are never output.

**Why does an order with two boxes show one row?**
By default a row shows the order's main parcel. Turn on **Every parcel** to get one row per box.

**Why is an order missing?**
The range is applied to the date you choose (ship date by default). Orders with neither a tracking number nor a ship date are skipped unless you turn off **Only orders that shipped**.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
