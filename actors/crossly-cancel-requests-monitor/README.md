<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Cancel Requests Monitor for Apify</h1>
<p align="center">Know which buyer cancel requests are waiting for your answer, and how long you have left.</p>

## What is Crossly Cancel Requests Monitor?

[Crossly](https://crossly.net) is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place. When a buyer asks to cancel an order, the request waits for you and has a deadline. This Actor lists those open requests, with the deadline, the reason and what the buyer would get back, and can post a short summary to Slack, Discord or any URL that accepts JSON.

It only reads. It never approves or declines a request: you decide that in Crossly.

### What can this Actor do?

- List every buyer cancel request still waiting for your answer, newest first.
- Show the respond-by deadline, the hours left (negative once it has passed) and an `overdue` flag.
- Show the item, the reason, the refund amount and whether the order can still be cancelled (`canApprove`).
- Post a summary to a notification URL, only when at least one request is open if you prefer.
- Keep buyer data out: the buyer's name is not copied, and email addresses and phone numbers inside the reason text are removed. No buyer email, phone number or street address is ever output.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `orders:read` scope. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Cancel Requests Monitor** on Apify and paste the token into **Crossly token** (Apify stores it encrypted). Without a token the Actor writes a sample row so you can see the output first.
3. Optional: paste an incoming-webhook URL into **Notification URL**.
4. Start the run.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Empty means a demo run. |
| **Only open requests** (`onlyOpen`) | On by default. Turn off to also write requests in another state. |
| **Maximum rows** (`maxItems`) | Stop after this many rows, default 1000. 0 means no limit. |
| **Notification URL** (`notifyUrl`) | Optional https URL that receives a short text summary. Secret, never logged. |
| **Notify when** (`notifyWhen`) | `anyOpen` (default) or `always`. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "notifyUrl": "https://hooks.slack.com/services/..."
}
```

## Output

One dataset row per request, plus a `SUMMARY` record (`rows`, `open`, `overdue`, `notificationSent`).

```json
[
  {
    "eventId": "a1b2c3d4-0001-4000-8000-00000000e001",
    "orderId": "7c1e5b9a-3d42-4f60-9a1b-2e8d4c6f0a11",
    "platform": "ebay",
    "state": "open",
    "requestedAt": "2026-12-29T07:10:00.000Z",
    "respondBy": "2026-12-31T07:10:00.000Z",
    "hoursUntilRespondBy": 43.1,
    "overdue": false,
    "reason": "Ordered by mistake",
    "itemTitle": "Vintage Levi 501 Jeans 32x30",
    "refundAmount": 48,
    "refundCurrency": "USD",
    "canApprove": true
  }
]
```

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example every hour). With a **Notification URL** and **Notify when** on `anyOpen`, you hear about a new request within the hour and stay undisturbed when there are none. Each run reports everything that is open at that moment, so a request that stays open is mentioned again on the next run.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
No. It only reads cancel requests. It does not approve, decline, cancel or refund anything.

**Does it output buyer personal data?**
No. Rows hold ids, the marketplace, dates, the item, the reason and the refund amount. The buyer's name is left out, and email addresses and phone numbers in the reason text are replaced with `[removed]`. No buyer email, phone number or street address is ever output.

**What does the notification contain?**
A heading with the number of open requests and up to ten lines (order id, marketplace, item title, time left). Slack and Discord webhooks are recognised; any other URL receives JSON with `text`, `content` and the counts.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. The notification URL is also a secret and is never logged. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
