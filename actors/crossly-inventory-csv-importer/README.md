<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Inventory CSV Importer for Apify</h1>
<p align="center">Load a spreadsheet of stock into Crossly in one safe, previewed step.</p>

## What is Crossly Inventory CSV Importer?

Most sellers already keep their stock in a spreadsheet. This Actor reads a CSV, from pasted text or from an https link, and creates the matching [Crossly](https://crossly.net) inventory items: title, SKU, quantity, cost, price, brand, condition, labels and more.

Dry run is the default and shows every line with the item it would create. A live run needs **Confirm changes**, creates at most 25 items unless you raise the cap, and skips any SKU you already have, so running it twice does not create twins.

### What can this Actor do?

- Reads comma, semicolon, tab or pipe separated files with quoted fields, a byte order mark and Windows or Unix line endings.
- Finds common columns by name (title, name, sku, qty, cost, price, brand ...) or uses your **Column mapping**.
- Skips SKUs already in your inventory and repeated SKUs inside the file.
- Cleans prices like `$1,299.50`, maps conditions like "new with tags", and checks lengths before sending.
- One result row per CSV line, with the line number in every message.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the scopes `inventory:read` and `inventory:write`. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Inventory CSV Importer** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Paste the CSV into **CSV text** (or give a **CSV URL**) and run it as a dry run.
4. Fix any failed lines, then turn **Dry run** off, tick **Confirm changes** and run again.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. |
| **CSV text** (`csvText`) / **CSV URL** (`csvUrl`) | The file, pasted or at an https link. Give one of them. |
| **Delimiter** (`delimiter`) | Auto by default. |
| **Column mapping** (`columnMapping`) | JSON such as `{"title": "Product name", "sku": "Code", "cost": "Paid"}`. |
| **SKU prefix** (`skuPrefix`) | Put in front of every SKU. |
| **Labels for every item** (`defaultLabels`) | Comma separated. |
| **Skip SKUs you already have** (`skipExistingSku`) | On by default. |
| **Dry run** (`dryRun`) | On by default: lists what would change and changes nothing. |
| **Confirm changes** (`confirmChanges`) | Must be ticked, with Dry run off, before anything is written. |
| **Maximum changes** (`maxChanges`) | Cap on changes per run (default 25). Rows over the cap are reported as skipped. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "csvUrl": "https://example.com/stock.csv",
  "columnMapping": {
    "title": "Product name",
    "cost": "Paid"
  },
  "defaultLabels": "import-2026-12",
  "dryRun": false,
  "confirmChanges": true
}
```

## Output

One row per CSV line, in file order. `after` is the item as sent to Crossly (`costBasisCents` is the cost in cents, `originalPrice` the price). The note of a created item holds its Crossly id.

```json
[
  {
    "action": "create_inventory_item",
    "targetType": "inventory_item",
    "label": "TEE-BLK-M",
    "after": {
      "defaultTitle": "Black cotton tee M",
      "sku": "TEE-BLK-M",
      "quantity": 3,
      "originalPrice": 18,
      "costBasisCents": 450,
      "brand": "Basics Co",
      "condition": "like_new",
      "labels": [
        "basics",
        "spring"
      ]
    },
    "result": "would_change",
    "note": "Dry run: nothing was changed"
  }
]
```

**What a live run changes:** it creates new inventory items in your Crossly account. It never edits or deletes an existing item. Items without a SKU cannot be recognised on a second run, so import those once.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example every morning at 7:00). Use a schedule only with a CSV URL that always holds new rows; SKU dedupe makes a repeated run safe, but keep a low **Maximum changes** and a dry run first.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
Only on a live run, and only by creating items. A dry run, the default, changes nothing.

**Why does a line say the SKU already exists?**
An item with that SKU is already in your inventory (archived items count too). The line is left alone; this Actor does not update existing items.

**What if a line has no SKU?**
It is created, and it is created again if you run the same file a second time: without a SKU there is nothing to recognise it by. Give every line a SKU if you plan to re-run a file.

**Does a new item count toward my plan?**
Yes. Each created item counts toward your Crossly plan's monthly item limit; when the limit is reached Crossly refuses the next item and the run stops with the reason. Creating an item lists nothing on a marketplace.

**How big can the file be?**
Up to 5 MB and 5,000 lines per run. A live run creates at most **Maximum changes** items, so import big files in batches.

**Is the CSV URL fetched with my token?**
No. The file is downloaded without credentials and only from a public https address.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
