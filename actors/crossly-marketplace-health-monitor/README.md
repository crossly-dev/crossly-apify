<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Marketplace Health Monitor for Apify</h1>
<p align="center">See which of your marketplace accounts are working, which need attention and which are not connected.</p>

## What is Crossly Marketplace Health Monitor?

[Crossly](https://crossly.net) is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place. Crossly can only list, delist and sync on an account that is in working order. When an account drops out, listings stop updating until somebody notices.

**Crossly Marketplace Health Monitor** reads the state of every marketplace account in your Crossly account and writes one row per account: **working**, **needs attention**, **not connected** or **unknown**. It reports the state only. It is read-only and changes nothing in Crossly.

### What can this Actor do?

- **One row per account**, with marketplace, account name, state, a one-sentence reason, what to do next, last sync time, last use and the number of recent sign-in failures in a row.
- **List the marketplaces you have not connected** (on by default), so one table shows your whole coverage.
- **Send a message** to a Slack or Discord incoming webhook (or any https endpoint) when something needs attention.
- **Stay quiet when all is well.** With the default setting a scheduled run posts only when at least one account needs attention.
- **Feed other tools.** The dataset is available through the Apify API, so you can chain it into a spreadsheet, a dashboard or an alert rule.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `accounts:read` scope. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Marketplace Health Monitor** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Optionally paste a webhook URL into **Notification URL**.
4. Run it. Without a token it writes three sample rows so you can see the output.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Leave it empty for a demo run. |
| **Include marketplaces with no account** (`includeNotConnected`) | Default on. Adds a `not_connected` row for each supported marketplace where you have no account. |
| **Notification URL** (`notifyUrl`) | Optional https webhook URL. Secret: never logged or written to the output. |
| **Notify only when an account needs attention** (`notifyOnlyOnProblems`) | Default on. Off sends a message after every run. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "includeNotConnected": false,
  "notifyUrl": "https://hooks.slack.com/services/...",
  "notifyOnlyOnProblems": true
}
```

## Output

One row per account in the run's dataset and a `SUMMARY` record with the count of each state.

```json
[
  {
    "platform": "ebay",
    "platformName": "eBay",
    "account": "demo-seller",
    "accountSlot": 1,
    "state": "working",
    "reason": "The account is working.",
    "suggestion": null,
    "lastSyncedAt": "2026-12-29T07:55:00.000Z",
    "lastUsedAt": "2026-12-29T07:58:00.000Z",
    "recentFailures": 0,
    "checkedAt": "2026-12-29T08:00:00.000Z"
  },
  {
    "platform": "poshmark",
    "platformName": "Poshmark",
    "account": "demo-closet",
    "accountSlot": 1,
    "state": "needs_attention",
    "reason": "The account is signed out.",
    "suggestion": "Open Crossly, go to Settings > Platforms and reconnect the account.",
    "recentFailures": 4,
    "checkedAt": "2026-12-29T08:00:00.000Z"
  }
]
```

The states mean:

- `working`: the account is in order.
- `needs_attention`: it has to be reconnected in Crossly before it can list or sync again.
- `not_connected`: you have no account for that marketplace (or it is archived).
- `unknown`: Crossly has not checked the account yet. That is not a fault.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule, for example every morning at 7:00 or every hour. Add a **Notification URL** and leave **Notify only when an account needs attention** on: you hear nothing while everything works and get one line the moment an account needs you.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds of the smallest 256 MB container). One run makes two calls to the Crossly API.

## FAQ

**Does it change anything in my Crossly account?**
No. It is read-only: it reads the state of your accounts and writes rows to Apify storage.

**Does it log in to my marketplaces?**
No. It only asks the Crossly API for the state Crossly already holds. It never contacts a marketplace.

**Why does it not explain how an account is linked?**
It reports state only: whether the account works, and what to do. The fix is always to reconnect the account in Crossly.

**What does the notification contain?**
One line with the number of accounts in each state and the names of those that need attention. The URL you supply is a secret and is never logged.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
