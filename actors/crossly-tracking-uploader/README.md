<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Tracking Uploader for Apify</h1>
<p align="center">Mark many orders shipped with tracking numbers in one run, from a dataset, a CSV or a pasted list.</p>

## What is Crossly Tracking Uploader?

[Crossly](https://crossly.net) is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place. This Actor takes a list of order ids with a tracking number and a carrier for each and submits them to Crossly, which marks each order shipped and passes the tracking number on to the marketplace order, so the buyer sees it there.

It is built for sellers who buy postage somewhere else (a carrier website, a shipping spreadsheet, another Actor) and do not want to paste tracking numbers one order at a time.

### What can this Actor do?

- Read rows from a JSON list, CSV text or an Apify dataset, in any mix. Column names such as `order_id`, `tracking_number` and `courier` work too.
- Preview first: the default is a dry run that reads each order and shows what would be uploaded, with the tracking already on the order next to it.
- Skip orders that already carry this exact tracking number and carrier, so a run can be repeated without duplicates.
- Refuse cancelled or refunded orders and report them instead of uploading.
- Upload with an idempotency key per order, a cap on changes per run (25 by default) and one result row per order.
- Keep buyer data out: the Actor never reads or outputs a buyer email, phone number or street address.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `orders:read` and `orders:write` scopes (the narrower `fulfillment:write` works in place of `orders:write`). No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Tracking Uploader** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Add your rows: paste a JSON list into **Rows**, CSV text into **CSV text**, or give the id of a dataset in **Dataset id**. Each row needs the Crossly order id, the tracking number and the carrier.
4. Start the run. It is a dry run: read the result table and check every row.
5. When it looks right, turn **Dry run** off, tick **Confirm changes** and run again.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Optional in a dry run, which then checks the rows offline without reading orders. |
| **Rows** (`rows`) | JSON array of objects with `orderId`, `trackingNumber`, `carrier`. |
| **CSV text** (`csv`) | CSV with a header row naming the same three columns. |
| **Dataset id** (`datasetId`) | An Apify dataset whose items have the same three fields. |
| **Dry run** (`dryRun`) | On by default. Nothing is uploaded while it is on. |
| **Confirm changes** (`confirmChanges`) | Must be ticked, with Dry run off, to upload. |
| **Maximum changes** (`maxChanges`) | Most uploads per run, default 25, at most 200. Rows beyond it are reported as skipped. |

A run takes at most 1000 rows in total. The order id is the Crossly order id (a UUID, the `orderId` column of an order export), not the marketplace's order number.

```json
{
  "crosslyToken": "crossly_pat_...",
  "rows": [
    { "orderId": "7c1e5b9a-3d42-4f60-9a1b-2e8d4c6f0a11", "trackingNumber": "9400111899223197428490", "carrier": "USPS" }
  ],
  "dryRun": true
}
```

## Output

One dataset row per input row, and a `SUMMARY` record with the totals. `result` is one of `changed`, `would_change` (dry run), `unchanged`, `skipped` (over the cap) or `failed` (with an `error`).

```json
[
  {
    "action": "upload_tracking",
    "targetType": "order",
    "targetId": "7c1e5b9a-3d42-4f60-9a1b-2e8d4c6f0a11",
    "label": "order 7c1e5b9a-3d42-4f60-9a1b-2e8d4c6f0a11",
    "before": { "trackingNumber": null, "carrier": null, "status": "needs_fulfillment" },
    "after": { "trackingNumber": "9400111899223197428490", "carrier": "USPS" },
    "result": "would_change",
    "note": "Dry run: nothing was changed"
  }
]
```

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example every evening at 18:00). Pair it with a dataset that another task fills with the day's tracking numbers: the Actor then uploads them without anyone opening it. Keep **Maximum changes** at a number you are happy to see applied unattended.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
Yes, but only when you turn Dry run off and tick Confirm changes. Each upload sets the tracking number and carrier on one order, marks it shipped and records the parcel on the order (the same as typing a tracking number in Crossly, so your shipped webhooks and automations fire once). Crossly then sends the tracking number to the marketplace the order came from, so the buyer sees it on their order; that hand-over runs in the background and the row's note carries its job id. An order Crossly recorded without a marketplace order (a manual sale) is only updated in Crossly. It cannot be unsent from here: check the dry run first. Nothing is deleted.

**Does it output buyer personal data?**
No. Result rows hold the order id, the tracking number, the carrier and the order status. The Actor does not read or output a buyer email, phone number or street address.

**What if I run it twice with the same rows?**
Orders that already carry the same tracking number and carrier are reported as `unchanged` and nothing is sent. Every upload also carries an idempotency key, so a retried request is not applied twice.

**What if one row is wrong?**
It is reported as `failed` with the reason (missing field, order not found, order cancelled) and the run goes on with the other rows.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
