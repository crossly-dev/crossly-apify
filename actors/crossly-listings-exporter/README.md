<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Listings Exporter for Apify</h1>
<p align="center">Export your Crossly listings with the status and link of every marketplace copy.</p>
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

## What is Crossly Listings Exporter?

**Crossly Listings Exporter** copies the listings of your [Crossly](https://crossly.net) account into an Apify dataset. Crossly is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place.

For every listing you get its price, stock and quality score, and for each marketplace it is on: the status there, the link, the quantity, views and favorites. That is the sheet most sellers end up wanting: "what is live where, at what price, and is anything stuck".

### What can this Actor do?

- **Show where every listing is live.** Each listing carries its copies on the marketplaces you sell on, with status and a direct link.
- **Choose the row shape.** One row per listing (copies nested), or one flat row per listing and marketplace for easy filtering in a spreadsheet.
- **Filter.** By listing status, marketplace, tag, exact SKU, what changed since a date, or only listings still live somewhere.
- **Find problems.** Status `sold` plus **Only listings still live somewhere** lists sold items that are still buyable somewhere.
- **Stay read only.** It never changes a listing.

## How to export your listings

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `listings:read` scope. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Listings Exporter** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Pick filters and the row shape, then press **Start**.
4. Open the **Output** tab and press **Export** for CSV, Excel or JSON.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token with `listings:read`. Secret. Empty = demo run with sample rows. |
| **Listing status** (`status`) | For example `active`, `draft` or `sold`. |
| **Marketplace** (`platform`) | Only listings on this marketplace id. |
| **Changed since** (`updatedSince`) | Only listings created or changed at or after this date. |
| **SKU** (`sku`) | Only the listing with exactly this SKU. |
| **Tags** (`tags`) | Only listings carrying any of these tags. |
| **Only listings still live somewhere** (`stillLive`) | Only listings active on at least one marketplace. |
| **Include each marketplace copy** (`includeMarketplaces`) | Read each listing's marketplace copies (one extra request per listing). Default on. |
| **One row per** (`rowPer`) | `listing` (default) or `marketplace`. |
| **Maximum listings** (`maxItems`) | `0` = no limit (default). |

```json
{
  "crosslyToken": "crossly_pat_...",
  "status": "active",
  "rowPer": "marketplace"
}
```

## Output

With **One row per listing**, the marketplace copies are nested:

```json
[
  {
    "id": "8a1d2e3f-4a5b-6c7d-8e9f-0a1b2c3d4e5f",
    "sku": "LV-501-3232",
    "title": "Levi's 501 Original Fit Jeans 32x32",
    "status": "active",
    "price": 45,
    "currency": "USD",
    "quantity": 3,
    "quantityAvailable": 2,
    "brand": "Levi's",
    "condition": "good",
    "size": "32x32",
    "tags": ["denim"],
    "daysListed": 57,
    "stale": false,
    "qualityScore": 86,
    "avgAskingPrice": 46.5,
    "avgSalePrice": 41,
    "imageUrl": "https://example.com/photos/lv-501-front.jpg",
    "dashboardUrl": "https://crossly.net/listings/8a1d2e3f-4a5b-6c7d-8e9f-0a1b2c3d4e5f/edit",
    "clientReferenceId": null,
    "firstListedAt": "2026-11-02T15:04:11.000Z",
    "lastPriceChangeAt": "2026-12-01T10:00:00.000Z",
    "soldAt": null,
    "delistedAt": null,
    "createdAt": "2026-11-01T18:22:40.000Z",
    "updatedAt": "2026-12-20T09:10:05.000Z",
    "marketplaceCount": 2,
    "liveOn": ["ebay", "depop"],
    "marketplaces": [
      { "platform": "ebay", "status": "active", "url": "https://example.com/itm/1234567890", "marketplaceListingId": "1234567890", "quantity": 2, "views": 140, "favorites": 9, "listedAt": "2026-11-02T15:04:11.000Z", "soldAt": null, "delistedAt": null, "error": null }
    ]
  }
]
```

With **One row per marketplace copy**, the same listing fields repeat on every row and the copy is flat: `platform`, `marketplaceStatus`, `marketplaceUrl`, `marketplaceListingId`, `marketplaceQuantity`, `views`, `favorites`, `listedAt`, `marketplaceSoldAt`, `marketplaceDelistedAt`, `marketplaceError`. A listing that is on no marketplace keeps one row with those fields `null`.

A `SUMMARY` record holds the number of listings and rows exported.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule, for example every morning. A daily run with status `sold` and **Only listings still live somewhere** is a cheap safety net against selling the same item twice. Send each run's dataset to Google Sheets, Make, Zapier or n8n with Apify's integrations.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Its calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited instead of failing.

## FAQ

**Does it change anything in my Crossly account or on a marketplace?**
No. It only reads from Crossly, and the token needs only `listings:read`.

**Does it read the marketplaces directly?**
No. It reads your Crossly account through the Crossly API. The status, link, views and favorites are the ones Crossly holds for each copy.

**Why is the run slower with marketplace copies on?**
The list of listings comes 100 per request, but the marketplace copies are read one listing at a time. Turn **Include each marketplace copy** off when you only need listing fields, or filter with **Changed since**.

**What do the status values mean?**
`status` is the listing's status in Crossly. `marketplaces[].status` (or `marketplaceStatus`) is the status of that one copy, so a listing can be active overall while one copy is sold or delisted.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes this Actor needs and revoke it in Crossly at any time.

**What does a run without a token do?**
It writes a few sample rows so you can see the output. Nothing is read from Crossly.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
