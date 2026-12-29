<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Order Status Updater for Apify</h1>
<p align="center">Set the status and the private note of many orders in one run, from a dataset or a pasted list.</p>

## What is Crossly Order Status Updater?

[Crossly](https://crossly.net) is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place. This Actor changes the status and the private note of orders in a Crossly account, in bulk, from rows you give it. Typical uses: mark a batch of orders delivered after a carrier report, move orders to completed at the end of the week, or add the same note to a list of orders.

Every order is read first, so the result table shows what each order says now and what it will say after the run.

### What can this Actor do?

- Read rows from a JSON list or an Apify dataset (for example the output of another Actor). Column names such as `order_id` also work.
- Set the status to `needs_fulfillment`, `label_purchased`, `shipped`, `in_transit`, `delivered`, `completed` or `disputed`.
- Append a private note to the order's existing note (the default, skipped when it is already there) or replace it.
- Run as a dry run by default, with one row per order showing before and after.
- Skip orders that are already in the state you asked for, so a run can be repeated safely.
- Refuse cancelled and refunded orders. The status `refunded` is not offered: refunds go through a refund, not a status.
- Keep buyer data out: the Actor never reads or outputs a buyer email, phone number or street address.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `orders:read` and `orders:write` scopes. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Order Status Updater** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Add rows in **Rows** or give a **Dataset id**. A row needs the Crossly order id and a status, a note, or both.
4. Start the run. It is a dry run: check the table.
5. Turn **Dry run** off, tick **Confirm changes** and run again to apply.

To submit tracking numbers, use the Crossly Tracking Uploader Actor: it sets the tracking and the carrier together with the shipped status.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Optional in a dry run, which then checks the rows offline. |
| **Rows** (`rows`) | JSON array of objects with `orderId` and `status` and/or `note`. |
| **Dataset id** (`datasetId`) | An Apify dataset whose items have the same fields. |
| **Note mode** (`noteMode`) | `append` (default) or `replace`. |
| **Dry run** (`dryRun`) | On by default. Nothing changes while it is on. |
| **Confirm changes** (`confirmChanges`) | Must be ticked, with Dry run off, to change orders. |
| **Maximum changes** (`maxChanges`) | Most orders changed per run, default 25, at most 200. Rows beyond it are reported as skipped. |

A run takes at most 1000 rows in total. The order id is the Crossly order id (a UUID), not the marketplace's order number.

```json
{
  "crosslyToken": "crossly_pat_...",
  "rows": [
    { "orderId": "7c1e5b9a-3d42-4f60-9a1b-2e8d4c6f0a11", "status": "delivered", "note": "Left at the front desk" }
  ],
  "dryRun": true
}
```

## Output

One dataset row per input row and a `SUMMARY` record with the totals. `result` is `changed`, `would_change` (dry run), `unchanged`, `skipped` (over the cap) or `failed` (with an `error`).

```json
[
  {
    "action": "update_order",
    "targetType": "order",
    "targetId": "7c1e5b9a-3d42-4f60-9a1b-2e8d4c6f0a11",
    "label": "order 7c1e5b9a-3d42-4f60-9a1b-2e8d4c6f0a11",
    "before": { "status": "shipped", "note": "Fragile" },
    "after": { "status": "delivered", "note": "Fragile\nLeft at the front desk" },
    "result": "would_change",
    "note": "Dry run: nothing was changed"
  }
]
```

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example every Friday at 17:00). A scheduled run suits a dataset that another task refreshes before it, such as a list of delivered orders. Keep **Maximum changes** at a number you are happy to see applied unattended.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
Yes, but only when you turn Dry run off and tick Confirm changes. Each change sets the status and/or the private note of one order. What each status does, the same as changing it inside Crossly:

- `shipped`, on an order that is not shipped yet: Crossly **marks the order shipped on the marketplace it came from** (with the tracking number already on the order, if there is one), fires your shipped webhooks and automations once, releases the item's reserved stock, and moves the other orders of the same parcel to shipped too. This cannot be taken back from here. If you have a tracking number, use the Crossly Tracking Uploader Actor instead.
- `delivered`: marks the order delivered in Crossly, with the other orders of the same parcel. Nothing is sent to the marketplace.
- `needs_fulfillment`, `label_purchased`, `in_transit`, `completed`, `disputed`: change the status in Crossly only.
- A note changes only the private note in Crossly. It is never sent to the buyer or the marketplace.

Nothing is deleted and no money moves, so check the dry run first.

**Does it output buyer personal data?**
No. Result rows hold the order id, the status and your own note. The Actor does not read or output a buyer email, phone number or street address.

**What if I run it twice with the same rows?**
Orders already in the requested state, with the note already present, are reported as `unchanged` and nothing is sent. Each change carries an idempotency key, so a retried request is not applied twice.

**What if one row is wrong?**
It is reported as `failed` with the reason (unknown status, order not found, order cancelled) and the run goes on.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
