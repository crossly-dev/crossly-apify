<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Importer for Apify</h1>
<p align="center">Turn any Apify dataset into Crossly inventory, ready to crosslist on the marketplaces you sell on.</p>
<p align="center">
  <a href="https://crossly.net"><img src="https://raw.githubusercontent.com/crossly-dev/.github/main/badges/official-integration.svg" alt="Official Crossly integration" height="28"></a><br>
  <a href="https://github.com/crossly-dev/crossly-apify/actions/workflows/ci.yml"><img src="https://github.com/crossly-dev/crossly-apify/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/crossly-dev/crossly-apify/releases"><img src="https://img.shields.io/github/v/release/crossly-dev/crossly-apify" alt="Release"></a>
  <a href="https://github.com/crossly-dev/crossly-apify/blob/main/LICENSE"><img src="https://img.shields.io/github/license/crossly-dev/crossly-apify" alt="License"></a>
</p>
<p align="center">
  <a href="https://crossly.net/docs">Docs</a> ·
  <a href="https://crossly.net/docs/api-quickstart">API quickstart</a> ·
  <a href="https://crossly.net/register">Free account</a> ·
  <a href="https://github.com/crossly-dev">All Crossly repos</a>
</p>

## What is Crossly Importer?

**Crossly Importer** takes the items in an Apify dataset (the output of any product scraper, or a list you paste in) and creates them as **inventory items in your [Crossly](https://crossly.net) account**. Crossly is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place.

Use it to move sourcing data into your store without retyping it: scrape a supplier or retailer, run this Actor on the result, and the items are waiting in Crossly.

### What can this Actor do?

- **Import a dataset or pasted items.** Pick a dataset from your Apify account, paste a JSON array, or both.
- **Map fields automatically.** It recognises the usual scraper output (`title` or `name`, `price` or `priceAmount`, `images` or `image` or `imageUrl`, `description`, `brand`, `sku` or `id`, `url`) and lets you override any field with a name or dot path such as `offers.0.price`.
- **Re-run safely.** With **Skip SKUs already in Crossly** on, items whose SKU you already have are skipped. Every create also carries an `Idempotency-Key` built from the item itself, so a retry or a repeated run never makes a second copy.
- **Dry run by default.** `dryRun` applies your mapping and reports what would be created, without creating anything. Without a token it runs fully offline. Creating items takes the mode **Create inventory items** plus **Confirm changes**, so nothing is created by accident.
- **Respect the API.** It honours HTTP 429 `Retry-After`, waits out empty rate-limit buckets, retries temporary errors, and stops cleanly when your Crossly plan limit is reached.
- **Report every item.** One row per item in the run's dataset: `sku`, `title`, `status` (`created`, `skipped` or `failed`), `crosslyItemId` and `error`.
- **Use the Apify platform.** Schedule it, call it from the API, chain it after a scraper, and connect it to webhooks, Make, Zapier or n8n.

## How to import a dataset into Crossly

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`). Give it the `inventory:write` scope, plus `inventory:read` for SKU de-duplication. Don't have an account yet? [Create a free one](https://crossly.net/register).
2. Run a scraper (or have a dataset ready) and note its dataset.
3. Open **Crossly Importer** on Apify, paste the token into **Crossly token** (Apify stores it encrypted) and choose the **Source dataset**.
4. Keep **Mode** on **Dry run** for the first run and check the results table. Fix the **Field mapping** if a field was missed.
5. Switch **Mode** to **Create inventory items**, tick **Confirm changes** and run again. Your items appear in Crossly under Inventory, labelled `apify-import`.
6. From Crossly, choose the marketplaces and crosslist as usual.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Optional only in dry run mode. |
| **Source dataset** (`datasetId`) | The Apify dataset to import. |
| **Items** (`items`) | A JSON array of items, instead of or in addition to a dataset (dataset first). |
| **Mode** (`mode`) | `dryRun` validates and reports only (default). `inventory` creates items, together with **Confirm changes**. |
| **Confirm changes** (`confirmChanges`) | Must be `true` for the mode `inventory` to create anything. Default `false`. |
| **Maximum items** (`maxItems`) | Stop after this many source items. `0` = no limit. Default `100`. |
| **Skip SKUs already in Crossly** (`skipExistingBySku`) | Look each SKU up first and skip existing items. Default on. |
| **Field mapping** (`fieldMapping`) | Per Crossly field, a dataset field name, dot path or list of them. Keys: `title`, `description`, `price`, `quantity`, `sku`, `brand`, `condition`, `images`, `tags`, `url`, `size`, `color`. |
| **Where the price goes** (`priceTarget`) | `originalPrice` (MSRP, default), `costBasis` (your unit cost, used for profit) or `ignore`. |
| **Where the description goes** (`descriptionTarget`) | `notes` (private notes, default) or `ignore`. |
| **Add the source URL to the notes** | Starts the notes with `Source: <url>`. Default on. |
| **SKU prefix** (`skuPrefix`) | Text put before every SKU, so a scraper `id` can never clash with your own SKUs. |
| **Default condition / quantity / extra tags / labels** | Applied to every item. Labels default to `apify-import`. |

### Example: import a scraper's dataset

```json
{
  "crosslyToken": "crossly_pat_...",
  "datasetId": "WkzbQMuFYuxGcsHyS",
  "mode": "inventory",
  "confirmChanges": true,
  "maxItems": 50,
  "skuPrefix": "shop-",
  "priceTarget": "costBasis",
  "defaultCondition": "new_without_tags"
}
```

### Example: paste items directly

```json
{
  "crosslyToken": "crossly_pat_...",
  "mode": "inventory",
  "confirmChanges": true,
  "items": [
    {
      "name": "Levi's 501 Original Fit Jeans 32x32",
      "brand": "Levi's",
      "price": "$45.00",
      "sku": "LV-501-3232",
      "condition": "Pre-owned",
      "images": ["https://example.com/photos/lv-501-front.jpg"],
      "url": "https://example.com/products/lv-501-3232"
    }
  ]
}
```

### Example: custom field names

```json
{
  "datasetId": "WkzbQMuFYuxGcsHyS",
  "mode": "dryRun",
  "fieldMapping": {
    "title": "productTitle",
    "price": "pricing.salePrice",
    "images": "gallery",
    "sku": "variantId"
  }
}
```

## What happens to each field

Crossly inventory items hold the facts about the physical item. Price and description are properties of each **marketplace listing** (the same item can sell at different prices on different sites), so Crossly's inventory endpoint does not store them. The Actor therefore never invents fields:

| Dataset field | Becomes in Crossly |
| --- | --- |
| title | `defaultTitle` (1 to 140 characters, longer titles are shortened) |
| sku (or id, asin, upc, gtin...) | `sku` (up to 80 characters) |
| price | `originalPrice` (default), or `costBasisCents`, or dropped |
| description | the item's private `notes` (HTML removed), or dropped |
| url | a `Source: <url>` line in the notes |
| quantity | `quantity` (default 1) |
| brand, size, color | `brand`, `size`, `color` |
| condition | `condition`, translated to `new_with_tags`, `new_without_tags`, `like_new`, `good_used` or `fair` |
| images | `images` (https URLs only, in order, first is the primary photo) |
| tags | `tags` (plus your extra tags); your **Labels** go to `labels` |

## Output

Every source item produces one row in the run's default dataset, and a `SUMMARY` record holds the totals.

```json
[
  {
    "index": 0,
    "sku": "shop-LV-501-3232",
    "title": "Levi's 501 Original Fit Jeans 32x32",
    "status": "created",
    "crosslyItemId": "3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d",
    "sourceUrl": "https://example.com/products/lv-501-3232"
  },
  {
    "index": 1,
    "sku": "shop-AS-CREW-M",
    "title": "Acne Studios Wool Crewneck M",
    "status": "skipped",
    "crosslyItemId": "8a1d2e3f-4a5b-6c7d-8e9f-0a1b2c3d4e5f",
    "note": "SKU already in Crossly"
  },
  {
    "index": 2,
    "status": "failed",
    "error": "No title found. Looked at: title, name, productName, ..."
  }
]
```

`created` means a new Crossly item was made. `skipped` means nothing was created: the SKU already exists, the row repeats an earlier one, it was a dry run, or an earlier run already created it. `failed` carries the reason in `error`.

## Pair it with any scraper

Run any product scraper from the Apify Store (a retailer, a supplier, an online store, a marketplace), then run Crossly Importer on its default dataset: put the scraper run's `defaultDatasetId` in **Source dataset**. To automate it, create a saved task for Crossly Importer with your token, and trigger it when the scraper's run succeeds with an Apify integration or webhook that passes `{{resource.defaultDatasetId}}` as `datasetId`. To run it on a timer instead, open the saved task's **Schedules** tab and add a schedule (for example every morning). Or call the Actor from the Apify API:

```bash
curl -X POST "https://api.apify.com/v2/acts/USERNAME~crossly-importer/runs" \
  -H "Authorization: Bearer $APIFY_TOKEN" -H "Content-Type: application/json" \
  -d '{"crosslyToken":"crossly_pat_...","datasetId":"WkzbQMuFYuxGcsHyS","mode":"inventory","confirmChanges":true,"maxItems":50}'
```

## How much does it cost?

The Actor itself is free: there is no per-item or monthly Actor fee. You pay only Apify platform usage (a small run is a few seconds of the smallest 256 MB container) and whatever your **Crossly plan** allows. Crossly limits how many new items you can add per month (Free 25, Starter 150, Pro 500, Business 10,000, Scale 100,000; resets on the 1st, UTC) and how many writes per minute (Free 15, Starter 60, Pro 240, Business 1,000, Scale 2,000). The Actor waits when it is rate limited, so a big import on a small plan is slow but safe. When the monthly item limit is reached it stops and says when it resets.

## FAQ

**Does it list my items on marketplaces?**
No. Version 1 only creates inventory items. Listing on a marketplace needs a price and a description per marketplace and publishes live listings, so it stays a deliberate step: do it in Crossly, or with the Crossly API (`POST /v1/listings`). A listing mode may come in a later version.

**Will re-running create duplicates?**
No. Items with a SKU are looked up first (if **Skip SKUs already in Crossly** is on). Every create also sends an `Idempotency-Key` derived from the item's content, so even without SKUs the same item sent twice within 24 hours is created once. Rows that repeat inside one dataset are also created once.

**Where did my price and description go?**
See [What happens to each field](#what-happens-to-each-field). Pick `costBasis` if the scraped price is what the item costs you.

**An `id` field is used as the SKU. Can it clash with my own SKUs?**
It can, and a clash means that item is skipped. Set **SKU prefix** (for example `amz-`) to keep imported SKUs separate.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

**Can I use images and text I scraped?**
Check that you have the right to resell the items and to reuse their photos and text before listing them. Scraped content is your responsibility.

**Which errors stop the run?**
A rejected token, a token without `inventory:write`, a reached plan limit, and Crossly's own retry-storm pause end the run early with the reason in the status message. Anything else fails only that item.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits) · [Webhooks](https://crossly.net/docs/api-webhooks)
- Other Crossly integrations: [Zapier](https://github.com/crossly-dev/crossly-zapier), [Make](https://github.com/crossly-dev/crossly-make), [n8n](https://github.com/crossly-dev/crossly-n8n), [SDK](https://github.com/crossly-dev/crossly-sdk)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
