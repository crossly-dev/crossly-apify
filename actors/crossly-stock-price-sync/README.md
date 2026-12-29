<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Stock &amp; Price Sync for Apify</h1>
<p align="center">Update stock and listing prices in Crossly by SKU, from any dataset, safely.</p>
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

## What is Crossly Stock & Price Sync?

**Crossly Stock & Price Sync** takes rows of **SKU + quantity and/or price** and applies them to your [Crossly](https://crossly.net) account: the quantity becomes the item's stock, the price becomes the listing's price. Crossly is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place.

Use it to keep Crossly in step with something else: a supplier's stock feed, a stocktake sheet, a repricing list. It is careful by design, because these changes reach your live listings.

### What can this Actor do?

- **Set stock by SKU.** From a dataset or pasted rows.
- **Set listing prices by SKU.** In the same run or on their own.
- **Show before and after.** Every change is a row with the old value, the new value and the result.
- **Dry run by default.** Nothing changes until you turn **Dry run** off *and* tick **Confirm changes**.
- **Touch only what you name.** A SKU that is not in your rows is never read or changed. A row with only a price never changes stock.
- **Stop at a cap.** At most **Maximum changes** per run (default 25).
- **Refuse the risky case.** Stock 0 that would end live listings needs its own tick.

## What exactly gets changed (read this once)

| Your row has | The Actor calls | What that does in Crossly and on the marketplaces you sell on |
| --- | --- | --- |
| a quantity | `POST /v1/inventory/bulk-quantity` (mode `set`, one item) | Sets the item's **available** stock to that number; units held by open orders are kept on top. Stock changes at once. With **Push stock to live listings** on (default), your live listings are then updated in the background, and an item that drops to 0 is **delisted** where it is live. |
| a price | `PATCH /v1/listings/{id}` with `{ "changes": { "price": ... } }` | Changes the listing's price and pushes the new price everywhere that listing is live. Only listings that are `active` or `draft` are changed; a sold or ended listing is reported and left alone. |

Nothing else is written. The Actor never creates, ends or deletes a listing or an item itself; the one indirect case (stock 0 delists) is off until you tick **Allow stock 0 to end live listings**.

## How to sync stock and prices

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`). Scopes: `inventory:read` + `inventory:write` for stock, `listings:read` + `listings:write` for prices. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Stock & Price Sync** on Apify, paste the token into **Crossly token**, and choose a **Source dataset** or paste **Rows**.
3. Run it as it is: a dry run. Read the results table: each row shows `before`, `after` and `would_change`, `unchanged` or `failed`.
4. When it looks right, turn **Dry run** off, tick **Confirm changes**, set **Maximum changes** high enough, and run again.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Optional only in a dry run (then nothing is looked up). |
| **Source dataset** (`datasetId`) | An Apify dataset of rows. |
| **Rows** (`rows`) | A JSON array of rows, instead of or after the dataset. |
| **SKU / Quantity / Price field** (`skuField`, `quantityField`, `priceField`) | Field names in your rows. Defaults `sku`, `quantity`, `price`. |
| **Push stock to live listings** (`syncMarketplaces`) | Default on. Off changes stock in Crossly only. |
| **Dry run** (`dryRun`) | Default on: report only. |
| **Confirm changes** (`confirmChanges`) | Must be on, with Dry run off, for anything to change. |
| **Maximum changes** (`maxChanges`) | Cap per run. Default `25`, at most `1000`. |
| **Allow stock 0 to end live listings** (`allowDelete`) | Needed for a quantity of 0 while stock is pushed to live listings. |

A dry run:

```json
{
  "crosslyToken": "crossly_pat_...",
  "rows": [
    { "sku": "LV-501-3232", "quantity": 3, "price": 44.99 },
    { "sku": "AS-CREW-M", "quantity": 1 }
  ]
}
```

Applying a supplier feed with its own field names:

```json
{
  "crosslyToken": "crossly_pat_...",
  "datasetId": "WkzbQMuFYuxGcsHyS",
  "skuField": "partNumber",
  "quantityField": "inStock",
  "dryRun": false,
  "confirmChanges": true,
  "maxChanges": 200
}
```

## Output

One row per attempted change.

```json
[
  { "action": "set_quantity", "targetType": "inventory_item", "targetId": "3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d", "label": "LV-501-3232", "before": 2, "after": 3, "result": "changed", "note": "Live listings are being updated (bulk job 0d3c...)" },
  { "action": "set_price", "targetType": "listing", "targetId": "8a1d2e3f-4a5b-6c7d-8e9f-0a1b2c3d4e5f", "label": "LV-501-3232", "before": 45, "after": 44.99, "result": "changed", "note": "Pushed to 2 live marketplace listing(s)" },
  { "action": "set_quantity", "targetType": "inventory_item", "targetId": "5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e", "label": "AS-CREW-M", "before": 1, "after": 1, "result": "unchanged", "note": "Already at this value" },
  { "action": "set_quantity", "targetType": "inventory_item", "label": "NO-SUCH-SKU", "after": 4, "result": "failed", "error": "No inventory item has this SKU" }
]
```

| `result` | Meaning |
| --- | --- |
| `changed` | Applied. |
| `would_change` | Dry run: this would be applied. |
| `unchanged` | Already at that value, or a listing that can no longer sell. Nothing sent. |
| `skipped` | Over **Maximum changes**, or stock 0 without its tick. Nothing sent. |
| `failed` | The row is invalid, the SKU was not found or is not unique, or Crossly refused the change. `error` says why. |

A `SUMMARY` record holds the totals and whether the run was a dry run.

## How to schedule it

Save your input as a task with **Dry run** off and **Confirm changes** on, then add a schedule in the task's **Schedules** tab, or trigger the task when the Actor that produces your source dataset finishes (an Apify integration or webhook passing `{{resource.defaultDatasetId}}` as `datasetId`). Keep **Maximum changes** close to what a normal run changes: if a broken feed suddenly wants to change 5,000 items, the cap stops it and the rest are reported as skipped.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Its calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited instead of failing.

## FAQ

**Will it change items that are not in my rows?**
No. It looks up only the SKUs you give it, and changes only the field (stock or price) each row carries.

**Is re-running safe?**
Yes. A row that already matches is `unchanged` and sends nothing. Each write carries an `Idempotency-Key`, so a retry after a network error inside a run is applied once.

**What if a SKU matches two inventory items?**
The row fails with a message and nothing is changed: make the SKU unique in Crossly first. For prices, every active or draft listing with that SKU gets the new price, one result row each.

**Which currency is the price in?**
The listing's own currency. The number is sent as it is.

**Why was my stock 0 row skipped?**
With stock pushed to live listings, 0 delists the item where it is live. Tick **Allow stock 0 to end live listings** if that is what you want, or turn **Push stock to live listings** off.

**Which errors stop the run?**
A rejected token, a missing scope, a reached plan limit and Crossly's rate-limit pause end the run with the reason in the status. Anything else fails only that row.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes this Actor needs and revoke it in Crossly at any time.

**What does a run without a token do?**
An offline dry run: it checks the rows you gave (is there a SKU, is the quantity a whole number, is the price a number) and reports what it would try. It looks nothing up and changes nothing.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
