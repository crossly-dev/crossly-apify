<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Offers &amp; Messages Monitor for Apify</h1>
<p align="center">Open offers and unanswered buyer messages in one list, with an alert when something needs you.</p>
<p align="center">
  <a href="https://crossly.net"><img src="https://raw.githubusercontent.com/crossly-dev/.github/main/badges/official-integration.svg" alt="Official Crossly integration" height="28"></a><br>
  <a href="https://github.com/crossly-dev/crossly-apify/actions/workflows/ci.yml"><img src="https://github.com/crossly-dev/crossly-apify/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/crossly-dev/crossly-apify/blob/main/LICENSE"><img src="https://img.shields.io/github/license/crossly-dev/crossly-apify" alt="License"></a>
</p>
<p align="center">
  <a href="https://crossly.net/docs">Docs</a> ·
  <a href="https://crossly.net/docs/api-quickstart">API quickstart</a> ·
  <a href="https://crossly.net/register">Free account</a> ·
  <a href="https://github.com/crossly-dev/crossly-apify">All Crossly Actors</a>
</p>

## What is Crossly Offers & Messages Monitor?

**Crossly Offers & Messages Monitor** checks your [Crossly](https://crossly.net) inbox and lists what is waiting for you: buyer **offers that are still open** and **conversations that need a reply**. Crossly is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place.

Offers expire and buyers move on. Run this on a schedule and it tells you, in one place and optionally in Slack, Discord or your own system, what needs an answer and how long it has waited.

### What can this Actor do?

- **List open offers.** Amount, listing, marketplace, when it was made and how many hours are left before it expires.
- **List unanswered conversations.** Subject, buyer, marketplace, a link, and how long the buyer has waited.
- **Alert you.** Give it a notification URL and it posts a short summary when something is found.
- **Stay quiet when all is well.** By default it notifies only when there is something to do.
- **Act as an escalation.** Set **Waiting at least** to 12 or 24 hours to hear only about what was missed.
- **Stay read only.** It never answers an offer or sends a message.

## How to monitor your offers and messages

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `inbox:read` scope. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Offers & Messages Monitor** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Optional: paste a Slack or Discord incoming-webhook URL, or your own https endpoint, into **Notification URL**.
4. Press **Start**, then schedule it (see below).

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token with `inbox:read`. Secret. Empty = demo run with sample rows. |
| **Watch offers** / **Watch conversations** (`includeOffers`, `includeConversations`) | What to include. Both on by default. |
| **Offer statuses** (`offerStatuses`) | Default `open`. Also `accepted`, `declined`, `expired`, `countered`. |
| **Offers from the last days** (`daysBack`) | How far back to look for offers. Default `14`. |
| **Waiting at least (hours)** (`minHoursWaiting`) | Only items that have waited this long. Default `0`. |
| **Marketplace** (`platform`) | Only this marketplace id. |
| **Maximum rows** (`maxItems`) | Default `200`. |
| **Notification URL** (`notifyUrl`) | Optional https URL. Secret. |
| **Notify** (`notifyWhen`) | `found` (default) or `always`. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "minHoursWaiting": 12,
  "notifyUrl": "https://hooks.slack.com/services/T000/B000/XXXX"
}
```

## Output

One row per open offer or waiting conversation:

```json
[
  {
    "kind": "offer",
    "id": "0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e",
    "platform": "ebay",
    "title": "Levi's 501 Original Fit Jeans 32x32",
    "buyerUsername": null,
    "amount": 38,
    "counterAmount": null,
    "status": "open",
    "receivedAt": "2026-12-29T07:30:00.000Z",
    "hoursWaiting": 4.5,
    "expiresAt": "2026-12-30T07:30:00.000Z",
    "hoursToExpiry": 19.5,
    "url": null,
    "listingId": "8a1d2e3f-4a5b-6c7d-8e9f-0a1b2c3d4e5f",
    "orderId": null
  },
  {
    "kind": "conversation",
    "id": "7e6d5c4b-3a29-4180-9f8e-7d6c5b4a3928",
    "platform": "depop",
    "title": "Is this still available?",
    "buyerUsername": "vintage_fan",
    "amount": null,
    "counterAmount": null,
    "status": "open",
    "receivedAt": "2026-12-28T21:15:00.000Z",
    "hoursWaiting": 14.75,
    "expiresAt": null,
    "hoursToExpiry": null,
    "url": "https://example.com/messages/123",
    "listingId": "1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9",
    "orderId": null
  }
]
```

A `SUMMARY` record holds how many were found, your inbox counts (unread, needs reply, open offers) and whether the notification was delivered.

### The notification

A JSON `POST` to your URL. A Slack incoming webhook receives `{ "text": ... }`, a Discord webhook `{ "content": ... }`, and any other URL receives `text`, `content`, `source` and `data` (the counts and up to 50 rows). The text looks like this:

```
Crossly: 1 open offer and 1 conversation waiting for a reply
- Message from vintage_fan: "Is this still available?" (depop, waiting 15 h)
- Offer 38 on "Levi's 501 Original Fit Jeans 32x32" (ebay, waiting 5 h)
```

Only the summary goes to that URL. Your Crossly token is never sent there.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule: every hour during your working day is a good start (cron `0 8-20 * * *`). With **Notify** on `found`, a run that finds nothing sends nothing. For a second, stricter monitor, copy the task and set **Waiting at least** to `24`.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Its calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited instead of failing.

## FAQ

**Does it answer offers or send messages?**
No. It only reads from Crossly. Answer in Crossly, where the buyer and the item are in front of you.

**Does it read my marketplace inboxes directly?**
No. It reads the inbox of your Crossly account through the Crossly API.

**What is sent to the notification URL, and is the URL safe?**
A short text summary and the rows. The URL is an Apify secret input: it is used for that one request and never written to logs, the dataset or the summary. If the request fails, the run still succeeds and the summary says the notification was not delivered.

**Why did I get no notification?**
Nothing was found and **Notify** is on `found`, or the URL refused the request: check `notification` in the `SUMMARY` record.

**An offer shows a negative "hours left".**
It expired after Crossly last recorded its status. It will stop appearing once its status changes from `open`.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes this Actor needs and revoke it in Crossly at any time.

**What does a run without a token do?**
It writes a few sample rows so you can see the output. Nothing is read from Crossly.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
