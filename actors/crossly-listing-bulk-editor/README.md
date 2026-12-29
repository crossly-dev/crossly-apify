<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Listing Bulk Editor for Apify</h1>
<p align="center">Update many listings from dataset rows, with before and after for every change, and nothing saved until you confirm.</p>

## What is Crossly Listing Bulk Editor?

**Crossly Listing Bulk Editor** applies field changes to the listings in your [Crossly](https://crossly.net) account from rows you supply: a listing id or SKU, and the fields to change. Crossly is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place.

### What can this Actor do?

- **Rows in, updates out.** Each row names a listing by `listingId` or `sku` and the fields to change: title, description, price, condition, brand, quantity, tags, colors, cost, or one marketplace's own price.
- **Before and after for every row.** Crossly previews each change and the Actor reports the values before and after. A row that would change nothing, or that Crossly refuses, is reported and not sent.
- **Changes reach live listings.** A confirmed run saves the change and Crossly pushes it to the marketplace listings. This is stated here because it cannot be undone by this Actor.
- **Capped and idempotent.** 25 rows per run by default, one Idempotency-Key per row, a result row for each.
- **Source rows from anywhere.** Paste rows, or point at the dataset another Actor produced.

> **Safe by default.** Every run is a dry run until you turn **Dry run** off *and* tick **Confirm changes**. A dry run reports what would happen and changes nothing in your account. A confirmed run changes real data, as described under the FAQ.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the scopes this Actor needs. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Listing Bulk Editor** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Create a token with the `listings:read` and `listings:write` scopes (`listings:read` is enough for a dry run).
4. Paste **Rows** or give a **Dataset of rows**.
5. Run it as a dry run and read the table: *Before* and *After* are the listing's values.
6. Turn **Dry run** off, tick **Confirm changes** and run again.

Without a token the Actor does an offline dry run on the prefilled input, so you can see what the output looks like before you add one.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Optional only in a dry run. |
| **Rows (`rows`) and Dataset of rows (`datasetId`)** | One of them is required. Pasted rows are read first. |
| **Row: listing** | `listingId` (or `id`), or `sku` (must match exactly one listing). |
| **Row: fields** | `title`, `description`, `price` (set), `condition`, `brand`, `quantity` (set), `tags` (replace; not together with `addTags` / `removeTags`), `addTags`, `removeTags`, `colors`, `cogs` (what you paid), `platform` with `platformPrice`, or `fields` in the API's own shape. Other columns are ignored and named in the note. |
| **Dry run / Confirm changes / Maximum changes** | The safety switches. Default: dry run, 25 rows per run. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "rows": [
    {
      "sku": "TEE-001",
      "price": 19.99,
      "addTags": [
        "sale"
      ]
    },
    {
      "listingId": "9d1c2b4e-6f3a-4c70-8e21-5a7b1d0c9e42",
      "title": "Vintage band tee, size M",
      "quantity": 2
    }
  ],
  "dryRun": false,
  "confirmChanges": true,
  "maxChanges": 25
}
```

## Output

One row per attempted change in the run's dataset: `result` (`changed`, `would_change`, `unchanged`, `skipped` or `failed`), `action`, `targetType`, `targetId`, `label`, `before`, `after`, `error` and `note`. A `SUMMARY` record holds the totals. Rows over the cap are `skipped`, never silently dropped.

```json
[
  {
    "result": "changed",
    "action": "update_fields",
    "targetType": "listing",
    "targetId": "9d1c2b4e-6f3a-4c70-8e21-5a7b1d0c9e42",
    "label": "TEE-001",
    "before": {
      "price": "24.00",
      "tags": [
        "vintage"
      ]
    },
    "after": {
      "price": "19.99",
      "tags": [
        "vintage",
        "sale"
      ]
    },
    "note": "Saved; Crossly is pushing it to the live marketplace listings"
  },
  {
    "result": "failed",
    "action": "update_fields",
    "targetType": "listing",
    "label": "TEE-404",
    "error": "No listing has the SKU \"TEE-404\""
  }
]
```

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule. Chain it after another Actor that writes a dataset of rows (for example a repricing calculation), with a webhook on that Actor's success. Keep **Maximum changes** low until you trust the rows.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
Only in a confirmed run. Then each row is saved to the listing and **Crossly pushes the change to the live marketplace listings** that carry the field. Treat a confirmed run as editing live listings. A dry run previews with Crossly's own preview and saves nothing.

**Can it be undone?**
This Actor has no undo. Crossly keeps each save as a change set you can undo in Crossly, and the before values are in the run's output.

**What if a SKU matches two listings?**
The row is reported as failed and nothing is changed for it: use `listingId`.

**Which fields can it change?**
The ones in the table above. Anything else you need can be passed in the API's own shape in `fields`, which Crossly validates.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
