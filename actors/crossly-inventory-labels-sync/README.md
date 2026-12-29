<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Inventory Labels Sync for Apify</h1>
<p align="center">Keep inventory labels tidy at scale, with a preview before anything changes.</p>

## What is Crossly Inventory Labels Sync?

Labels are how many sellers group stock: seasons, suppliers, shelves, sale batches. Changing them item by item is slow. This Actor edits the labels in your [Crossly](https://crossly.net) inventory from a list of rows, an Apify dataset, or a rule, and can rename a label everywhere.

Dry run is the default. A live run needs **Confirm changes**, writes at most 25 items unless you raise the cap, and gives every item a row with its labels before and after.

### What can this Actor do?

- Add and/or remove labels on items named by SKU or id, from pasted rows or an Apify dataset.
- Rule mode: apply labels to every active item that has a label or whose SKU starts with a prefix (a condition is required).
- Rename a label across all items.
- Items already carrying the result are reported as unchanged and cost no write.
- Each live write has an idempotency key, so a retry cannot apply a change twice.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the scopes `inventory:read` and `inventory:write`. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Inventory Labels Sync** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Fill in **Rows**, **Renames** or a rule and run it as a dry run.
4. Check the before and after columns, then turn **Dry run** off and tick **Confirm changes**.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. |
| **Rows** (`rows`) | Items by `sku` or `id`, with `add` and/or `remove` labels. |
| **Dataset of rows** (`datasetId`) | Optional dataset with the same row shape. |
| **Renames** (`renames`) | `[{ "from": "old", "to": "new" }]`. |
| **Rule** fields (`ruleHasLabel`, `ruleSkuPrefix`, `ruleAddLabels`, `ruleRemoveLabels`, `ruleMaxItems`) | Apply labels to every active item that matches the condition. |
| **Dry run** (`dryRun`) | On by default: lists what would change and changes nothing. |
| **Confirm changes** (`confirmChanges`) | Must be ticked, with Dry run off, before anything is written. |
| **Maximum changes** (`maxChanges`) | Cap on changes per run (default 25). Rows over the cap are reported as skipped. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "rows": [
    {
      "sku": "TEE-BLK-M",
      "add": [
        "spring-sale"
      ],
      "remove": [
        "new-arrival"
      ]
    }
  ],
  "renames": [
    {
      "from": "winter",
      "to": "winter-2026"
    }
  ],
  "dryRun": false,
  "confirmChanges": true
}
```

## Output

One row per item (or rename). In a dry run the result is `would_change`.

```json
[
  {
    "action": "update_labels",
    "targetType": "inventory_item",
    "targetId": "3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d",
    "label": "TEE-BLK-M",
    "before": [
      "new-arrival"
    ],
    "after": [
      "spring-sale"
    ],
    "result": "would_change",
    "note": "Dry run: nothing was changed"
  }
]
```

**What a live run changes:** only the labels of the items it lists, in your Crossly account. It does not edit titles, prices or quantities, and it does not delete anything.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example every morning at 7:00). A rule-based task (for example add `clearance` to items labelled `old-stock`) can run daily once its dry run looks right.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
Only on a live run, and only labels. A dry run, the default, changes nothing.

**What if a SKU matches several items?**
Every item with that exact SKU gets its own row and change.

**What does a rename do if the new label exists?**
The two merge: every item that carried the old label now carries the new one, once (an item that had both keeps a single copy), and the old label is gone. The old label's colour moves to the new label when the new one has none. A rename cannot be split again by this Actor.

**In which order are labels stored?**
Crossly stores an item's labels in alphabetical order after a label is added or renamed, so the order in `after` can differ from the order in Crossly. The set of labels is the same.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
