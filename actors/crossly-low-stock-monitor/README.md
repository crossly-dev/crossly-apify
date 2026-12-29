<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Low Stock Monitor for Apify</h1>
<p align="center">Know which items are running out before they sell out.</p>

## What is Crossly Low Stock Monitor?

Selling stock that runs out costs you sales and, on some channels, cancelled orders. This Actor reads your [Crossly](https://crossly.net) inventory and lists every item whose available quantity is at or below a threshold you choose, or at or below the reorder point you set on the item.

It only reads. Run it on a schedule and send the result to a Slack or Discord webhook, or read the dataset from your own tools.

### What can this Actor do?

- Finds items at or below a quantity threshold, lowest stock first.
- Optionally also uses each item's own reorder point and par level.
- Filters by label and skips kits and archived items by default.
- Sends one short message to a notification URL you supply when something is low.
- Writes a SUMMARY record with the totals.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the scope `inventory:read`. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Low Stock Monitor** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Set **Low stock threshold** (for example 2) and run it.
4. Optional: paste a webhook into **Notification URL**, then schedule the task.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. |
| **Low stock threshold** (`threshold`) | Low means available quantity at or below this number. |
| **Also use each item reorder point** (`useReorderPoint`) | Also flag items at or below their own reorder point. |
| **Items to check** (`status`) | `active` (default) or `any`. |
| **Only this label** (`label`) | Optional label filter. |
| **Notification URL** (`notifyUrl`) | Optional https webhook. Secret. |
| **Maximum items to check** (`maxItems`) | 0 means no limit. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "threshold": 2,
  "useReorderPoint": true,
  "status": "active"
}
```

## Output

One row per low item, lowest available quantity first. The `SUMMARY` record holds `checked`, `lowStock`, `outOfStock`, `threshold` and `notified`.

```json
[
  {
    "id": "3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d",
    "sku": "TEE-BLK-M",
    "title": "Black cotton tee, size M",
    "status": "active",
    "quantityAvailable": 0,
    "quantity": 0,
    "quantityReserved": 0,
    "reorderPoint": 2,
    "parLevel": 10,
    "threshold": 2,
    "reason": "both",
    "labels": [
      "basics"
    ],
    "preferredSupplier": "Sample Wholesale",
    "warehouseLocation": "Shelf A2",
    "updatedAt": "2026-12-20T10:00:00.000Z"
  }
]
```

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example every morning at 7:00). A daily morning run with a notification URL works as a restock reminder.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
No. It is read only: it lists inventory and, if you set one, posts a message to your notification URL.

**Why is an item missing?**
Kits, archived items (unless you pick all items) and items above both the threshold and their reorder point are left out.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
