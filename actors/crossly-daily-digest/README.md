<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Daily Digest for Apify</h1>
<p align="center">One short summary of your resale day: sales, revenue, profit, orders to ship, unread messages and open offers.</p>

## What is Crossly Daily Digest?

**Crossly Daily Digest** reads a few numbers from your [Crossly](https://crossly.net) account and turns them into one row, and, if you give it a URL, one message. Crossly is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place.

Schedule it for the morning and you start the day knowing what sold yesterday and what needs you today, without opening anything.

### What can this Actor do?

- **Summarise a day.** Sales, revenue and net profit for yesterday (or today so far).
- **Show what is waiting.** Orders to ship, unread messages and open offers right now, plus drafts waiting and listings old enough to relist.
- **Post it anywhere.** Give it a Slack or Discord incoming webhook, or any `https` endpoint that accepts JSON, and the digest is posted there. The URL is stored as a secret and never logged.
- **Stay quiet on slow days.** Optionally skip the notification when there is nothing to report.
- **Read only.** Nothing in your account is changed.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `analytics:read` scope, plus `inbox:read` if you want open offers. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Daily Digest** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Optional: paste a webhook URL into **Notification URL**, and set your **Time zone**.
4. Run it once, then save the input as a task and schedule it (see below).

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Leave empty to see a demo run with a sample row. |
| **Day to report** (`day`) | `yesterday` (default, a finished day) or `today` (so far). |
| **Time zone** (`timezone`) | An IANA zone such as `America/New_York`. Decides where a day ends. Default UTC. |
| **Notification URL** (`notifyUrl`) | Optional `https` URL that receives the digest as a POST. Secret. |
| **Only notify when there is something to report** (`notifyOnlyIfActive`) | Skip the notification on a quiet day. Default off. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "day": "yesterday",
  "timezone": "America/New_York",
  "notifyUrl": "https://hooks.slack.com/services/...",
  "notifyOnlyIfActive": true
}
```

## Output

One row per run, and the same fields in the `SUMMARY` record together with the message text. Money is in your currency's main unit.

```json
[
  {
    "date": "2026-12-28",
    "day": "yesterday",
    "sales": 3,
    "revenue": 142.5,
    "netProfit": 61.2,
    "ordersToShip": 2,
    "unreadMessages": 4,
    "openOffers": 1,
    "draftsWaiting": 6,
    "listingsReadyToRelist": 12,
    "notified": false,
    "notifyNote": null
  }
]
```

The posted message reads like: `Crossly digest for 2026-12-28: 3 sales, revenue 142.50, net profit 61.20. 2 orders to ship, 4 unread messages, 1 open offer.` Slack and Discord webhooks get their own format; any other URL receives JSON with `text`, `content` and a `data` object holding the row.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule, for example every day at 07:00. Because orders to ship and unread messages are read at run time, the digest is always current.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds of the smallest 256 MB container). It makes four calls to Crossly, which count toward your Crossly plan's API rate limit.

## FAQ

**Does it change anything in my Crossly account?**
No. It only reads. It never creates, edits or deletes anything and never touches your marketplace listings.

**What if the notification fails?**
The row is still written, `notified` is `false` and `notifyNote` says why. A failed notification never fails the run.

**Why are open offers empty?**
The token has no `inbox:read` scope. The rest of the digest still works.

**Are my token and webhook URL safe?**
Both are Apify secret inputs. The token is sent only to `https://crossly.net/api` as a bearer token and the webhook URL only to itself. Neither is written to logs or output.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
