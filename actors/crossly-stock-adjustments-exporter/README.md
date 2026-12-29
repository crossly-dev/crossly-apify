<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Stock Adjustments Exporter for Apify</h1>
<p align="center">Your stock movement history, ready for a spreadsheet or an audit.</p>

## What is Crossly Stock Adjustments Exporter?

Every change to your stock is written to a ledger in [Crossly](https://crossly.net): goods received, sold, lost, damaged, found and recounted. This Actor exports that ledger for a date range, with quantities before and after each move and the write-off amount where there is one.

It only reads. Use it for month-end stock reconciliation, for shrinkage reports, or to feed another tool.

### What can this Actor do?

- Exports adjustments between two dates (UTC days, inclusive) or for the last N days.
- Filters by reason (for example `damaged` or `written_off`) or by one item.
- Walks the whole ledger page by page and honours rate limits.
- Adds a SUMMARY with the row count, net unit change, total write-off and a count per reason.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the scope `inventory:read`. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Stock Adjustments Exporter** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Choose a date range or leave **Days back** at 30 and run it.
4. Download the dataset as CSV, JSON or Excel from the Output tab.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. |
| **From date** / **To date** (`from`, `to`) | UTC days, inclusive. Both empty means the last **Days back** days. |
| **Days back** (`daysBack`) | Default 30. |
| **Reason** (`reason`) | Optional reason filter. |
| **Item id** (`itemId`) | Optional single item. |
| **Maximum rows** (`maxItems`) | Default 10000, 0 means no limit. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "from": "2026-12-01",
  "to": "2026-12-31",
  "reason": "damaged"
}
```

## Output

One row per adjustment, newest first. `writeOff` is in your account currency.

```json
[
  {
    "id": "6d70c2af-01a7-4624-90fe-3d5b1f7e91c9",
    "createdAt": "2026-12-26T09:12:00.000Z",
    "inventoryItemId": "2cd21586-3e83-46c8-b792-fca5436ede9d",
    "sku": "MUG-WHT-01",
    "itemTitle": "White ceramic mug",
    "type": "quantity_adjusted",
    "reason": "damaged",
    "delta": -1,
    "quantityBefore": 4,
    "quantityAfter": 3,
    "platform": null,
    "note": "Chipped in storage",
    "writeOff": 4.5,
    "actorUserId": null
  }
]
```

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example every morning at 7:00). A monthly run on the first day (with From and To empty and Days back 31) gives a rolling month-end export.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
No. It is read only.

**Why is reason empty on some rows?**
Older stock moves were recorded before reasons existed and Crossly cannot work one out for them.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
