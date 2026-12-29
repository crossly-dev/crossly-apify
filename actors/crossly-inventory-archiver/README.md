<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Inventory Archiver for Apify</h1>
<p align="center">Clear out sold-out and dead stock safely, with a dry run first.</p>

## What is Crossly Inventory Archiver?

Old sold-out items clutter your inventory and your reports. This Actor archives the [Crossly](https://crossly.net) inventory items you point it at: items that have been sold out for a number of days, items on a SKU list, or items with a label.

It is built to be hard to misuse: dry run is the default, a live run needs three separate switches, it archives at most 25 items per run unless you raise the cap, and every item gets its own result row.

### What can this Actor do?

- Filters: sold out for N days (counted from the last change to the item), an exact SKU list, a label. Items must match every filter you set.
- Never archives items that still have units available unless you turn that guard off, and never items with reserved units.
- Archives only. It never calls the permanent delete operation, and archived items stay in Crossly.
- Dry run by default; each live write carries an idempotency key, so a retried request cannot archive twice.
- One row per item: the item, what it was, what it becomes, and the result.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the scopes `inventory:read` and `inventory:write`. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Inventory Archiver** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Set a filter and run it as a dry run. Read the rows.
4. When the list is right, turn **Dry run** off, tick **Confirm changes** and **Allow archiving**, and run it again.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. |
| **Sold out for at least (days)** (`soldOutDays`) | No units available and unchanged for this many days. |
| **SKUs** (`skus`) | Exact SKUs. |
| **Label** (`label`) | Items carrying this label. |
| **Only items with no units available** (`onlyOutOfStock`) | On by default. |
| **Dry run** (`dryRun`) | On by default: lists what would change and changes nothing. |
| **Confirm changes** (`confirmChanges`) | Must be ticked, with Dry run off, before anything is written. |
| **Maximum changes** (`maxChanges`) | Cap on changes per run (default 25). Rows over the cap are reported as skipped. |
| **Allow archiving** (`allowDelete`) | Off by default. Archiving only runs when this is ticked. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "soldOutDays": 90,
  "dryRun": false,
  "confirmChanges": true,
  "allowDelete": true,
  "maxChanges": 25
}
```

## Output

One row per matching item. In a dry run the result is `would_change`; after a live run it is `changed`, or `failed` with the reason.

```json
[
  {
    "action": "archive_item",
    "targetType": "inventory_item",
    "targetId": "3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d",
    "label": "COAT-WOOL-L",
    "before": {
      "status": "active",
      "quantityAvailable": 0
    },
    "after": {
      "status": "archived"
    },
    "result": "would_change",
    "note": "Dry run: nothing was changed"
  }
]
```

**What a live run changes:** it archives inventory items in your Crossly account (the `DELETE /v1/inventory/{id}` operation, which Crossly describes as a soft archive). It does not edit prices or quantities and does not call the permanent delete operation. Look at what archiving does to items that are still listed in Crossly before your first live run, and keep the default of items with no units available.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example every morning at 7:00). A weekly live run with a small cap is a tidy-up routine. Always keep the first schedule as a dry run.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
Only on a live run: it archives the matching items. A dry run, which is the default, changes nothing.

**Can I undo an archive?**
Archived items stay in Crossly and can be restored there. This Actor does not restore them.

**What happens to an item's live listings?**
Nothing. Archiving changes only the item's status in Crossly: it does not delist, end or edit a listing on any marketplace, and a listing of the item stays live. That is why **Only out of stock** is on by default. To take listings down, use the Crossly Delister Actor first.

**What does "sold out for N days" mean?**
No units available and no change to the item in Crossly for N days. Crossly does not keep a separate sold-out date on the item.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
