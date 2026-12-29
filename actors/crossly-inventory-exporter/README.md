<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Inventory Exporter for Apify</h1>
<p align="center">Export your Crossly inventory to a dataset you can download, chart or sync to a sheet.</p>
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

## What is Crossly Inventory Exporter?

**Crossly Inventory Exporter** copies the inventory of your [Crossly](https://crossly.net) account into an Apify dataset, one row per item. Crossly is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place.

Use it to get your stock out of Crossly and into a spreadsheet, a BI tool or your own scripts: a stock count for your accountant, a cost-of-goods sheet, a nightly backup, or a feed for another system.

### What can this Actor do?

- **Export everything or a slice.** Filter by status, by a search text, by a SKU prefix, by what changed since a date, or by whether an item is live on given marketplaces.
- **Give you clean columns.** SKU, title, stock (on hand, available, reserved, sold), unit cost, price floor, brand, condition, size, category, tags, labels, storage location and bin, photo, dates.
- **Download in any format.** Apify datasets export as CSV, Excel, JSON, XML or HTML, and are readable over the Apify API.
- **Run on a schedule.** Export every night, or only what changed since the last run.
- **Stay read only.** It never changes anything in Crossly.

## How to export your inventory

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `inventory:read` scope. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Inventory Exporter** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Set any filters you want, or leave them empty to export everything, and press **Start**.
4. Open the **Output** tab and press **Export** to download CSV, Excel or JSON.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token with `inventory:read`. Secret. Empty = demo run with sample rows. |
| **Status** (`status`) | Only items with this status, for example `active` or `archived`. |
| **Changed since** (`updatedSince`) | Only items created or changed at or after this date. |
| **Search text** (`search`) | The same search as the Crossly inventory page. |
| **SKU starts with** (`skuPrefix`) | Only items whose SKU starts with this text. Case sensitive. |
| **Marketplaces** (`platforms`) | Marketplace ids. With the next field, items live (or not live) on any of them. |
| **Marketplace filter means** (`platformMode`) | `listed` (default) or `not_listed`. |
| **Maximum items** (`maxItems`) | Stop after this many exported items. `0` = no limit (default). |

```json
{
  "crosslyToken": "crossly_pat_...",
  "status": "active",
  "updatedSince": "2026-12-01",
  "skuPrefix": "SHOE-"
}
```

Find active stock that is not yet live on two marketplaces:

```json
{
  "crosslyToken": "crossly_pat_...",
  "status": "active",
  "platforms": ["ebay", "vinted"],
  "platformMode": "not_listed"
}
```

## Output

One row per inventory item. Money is a plain number in your currency's main unit. Empty values are `null`, so every row has the same columns.

```json
[
  {
    "id": "3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d",
    "sku": "LV-501-3232",
    "title": "Levi's 501 Original Fit Jeans 32x32",
    "status": "active",
    "quantity": 3,
    "quantityAvailable": 2,
    "quantityReserved": 1,
    "quantitySold": 4,
    "brand": "Levi's",
    "condition": "good_used",
    "size": "32x32",
    "color": ["blue"],
    "categoryMain": "clothing",
    "categorySub": "jeans",
    "tags": ["denim"],
    "labels": ["spring-haul"],
    "originalPrice": 98,
    "costBasis": 12,
    "priceFloor": 25,
    "supplierName": "Estate sale",
    "warehouseLocation": "Garage",
    "storageBin": "B-12",
    "reorderPoint": null,
    "weightLb": null,
    "weightOz": null,
    "imageUrl": "https://example.com/photos/lv-501-front.jpg",
    "imageCount": 2,
    "notes": null,
    "source": "manual",
    "firstListedAt": "2026-11-02T15:04:11.000Z",
    "createdAt": "2026-11-01T18:22:40.000Z",
    "updatedAt": "2026-12-20T09:10:05.000Z"
  }
]
```

The dataset has two views: **Inventory** (the main columns) and **Stock levels** (SKU and counters). A `SUMMARY` record holds the number of items read and exported.

An inventory item has no selling price: a price belongs to each listing. Use the Crossly Listings Exporter for prices and per-marketplace status.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule, for example every night at 2:00. For an incremental export, schedule it daily and set **Changed since** to a recent date; for a full snapshot leave it empty. Connect the task to Google Sheets, Make, Zapier or n8n with Apify's integrations to push each run's dataset onward.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Its calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited instead of failing.

## FAQ

**Does it change anything in my Crossly account?**
No. It only reads, and the token needs only `inventory:read`.

**Where is the selling price?**
Crossly keeps the price on each listing, not on the inventory item, because one item can sell at different prices in different places. This export carries the unit cost, the original price and the price floor. Listing prices are in the Crossly Listings Exporter.

**How many items can it export?**
All of them. It reads 100 items per request and waits when your Crossly plan's rate limit asks it to, so a large inventory takes longer but does not fail.

**Can I export only what changed?**
Yes: set **Changed since**. Items come back oldest change first.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes this Actor needs and revoke it in Crossly at any time.

**What does a run without a token do?**
It writes a few sample rows so you can see the output. Nothing is read from Crossly.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
