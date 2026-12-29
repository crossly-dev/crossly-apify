<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Ship Queue Monitor for Apify</h1>
<p align="center">The orders still waiting to ship, most urgent first, with ship-by dates, hours left and overdue flags.</p>

## What is Crossly Ship Queue Monitor?

[Crossly](https://crossly.net) is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place. This Actor reads the orders in your Crossly ship queue and writes one row per order that has not shipped yet, sorted so that what is late comes first. It can also post a short summary to a Slack or Discord channel (or any URL that accepts JSON), so a missed ship-by date does not surprise you.

Run it once to see the queue, or schedule it every few hours as an early warning.

### What can this Actor do?

- List every order that still needs to ship: no label yet, label ready but not scanned, or flagged as a late shipment.
- Show the ship-by deadline, the hours left (negative once it has passed) and `overdue` and `dueSoon` flags. An order without a deadline is never called overdue.
- Sort by urgency: longest overdue first, orders without a deadline last.
- Filter to one marketplace, or write only the overdue and due-soon orders.
- Post a summary (counts plus the most urgent orders) to a notification URL, only when something is late if you prefer.
- Show only what a seller needs to ship: order id and number, item, SKU, marketplace, dates, status, and the destination city, region and country. It never outputs a buyer's email, phone number, name or street address.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `orders:read` scope. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Ship Queue Monitor** on Apify and paste the token into **Crossly token** (Apify stores it encrypted). Without a token the Actor writes sample rows so you can see the output first.
3. Optional: paste a Slack or Discord incoming-webhook URL into **Notification URL**.
4. Start the run, then open the **Ship queue** table in the output tab.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Empty means a demo run. |
| **Queue statuses** (`statuses`) | Which statuses count as waiting: `needs_fulfillment`, `label_purchased`, `late_shipment` (all three by default). |
| **Marketplace** (`platform`) | Only orders from this marketplace id. Empty means all. |
| **Due soon within (hours)** (`dueWithinHours`) | Window for the `dueSoon` flag, default 24. |
| **Only overdue and due soon** (`onlyLate`) | Write only urgent rows. The summary still counts the whole queue. |
| **Maximum rows** (`maxItems`) | Stop after this many orders, default 1000. 0 means no limit. |
| **Notification URL** (`notifyUrl`) | Optional https URL that receives a short text summary. Secret, never logged. |
| **Notify when** (`notifyWhen`) | `lateOrDueSoon` (default) or `always`. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "dueWithinHours": 24,
  "notifyUrl": "https://hooks.slack.com/services/..."
}
```

## Output

One dataset row per order, plus a `SUMMARY` record with the totals (`total`, `overdue`, `dueSoon`, `noDeadline`, `notificationSent`).

```json
[
  {
    "orderId": "7c1e5b9a-3d42-4f60-9a1b-2e8d4c6f0a11",
    "orderNumber": "CR-10482",
    "platform": "ebay",
    "status": "needs_fulfillment",
    "itemTitle": "Vintage Levi 501 Jeans 32x30",
    "sku": "LEVI-501-3230",
    "quantity": 1,
    "orderedAt": "2026-12-26T09:12:00.000Z",
    "shipByAt": "2026-12-28T23:59:00.000Z",
    "carrier": null,
    "trackingNumber": null,
    "shipToCity": "Austin",
    "shipToRegion": "TX",
    "shipToCountry": "US",
    "hoursUntilShipBy": -36,
    "overdue": true,
    "dueSoon": false
  }
]
```

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example every 4 hours, or every weekday at 8:00 and 14:00). With a **Notification URL** and **Notify when** left on `lateOrDueSoon`, the schedule stays silent while the queue is healthy and posts as soon as something is overdue or about to be.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
No. It only reads orders. The only thing it sends anywhere else is the summary text to the notification URL you give it.

**Does it output buyer personal data?**
No. Rows and the notification hold the order id and number, the item, SKU, marketplace, dates, status, tracking and the destination city, region and country. The Actor never outputs a buyer email, phone number, name or street address.

**Why is an order not marked overdue?**
Some marketplaces send no ship-by date. An order without one has `hoursUntilShipBy` empty and is never flagged, because unknown is not the same as late.

**What does the notification contain?**
A heading with the counts and up to ten lines for the most urgent orders (order number, marketplace, item title, hours late or left). Slack and Discord webhooks are recognised; any other URL receives JSON with `text`, `content` and the counts.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. The notification URL is also a secret and is never logged. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
