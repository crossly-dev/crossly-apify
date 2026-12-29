<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Publish Retrier for Apify</h1>
<p align="center">Retry the publishes that failed for a temporary reason, and tidy the ones that never will.</p>

## What is Crossly Publish Retrier?

**Crossly Publish Retrier** finds the failed publish tasks in your [Crossly](https://crossly.net) account and retries or discards them by rule. Crossly is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place.

### What can this Actor do?

- **Rules by failure reason.** Retry the temporary ones (default: rate limited and unreachable), discard the ones you choose. Everything else is reported and left alone.
- **Narrow it.** By kind of task (default: publishes only), marketplace, and how recently it failed.
- **Every task is one row.** The failure reason and headline in *Before*, the action in *After*.
- **Guarded.** A retry is a real publish attempt, so it needs **Confirm changes**; a discard also needs **Allow deletions**. 10 tasks per run by default.

> **Safe by default.** Every run is a dry run until you turn **Dry run** off *and* tick **Confirm changes**. A dry run reports what would happen and changes nothing in your account. A confirmed run changes real data, as described under the FAQ.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the scopes this Actor needs. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Publish Retrier** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Create a token with the `listings:read` and `listings:write` scopes (`listings:read` is enough for a dry run).
4. Choose the **Retry these failure reasons** (and, if you want, **Discard these failure reasons**).
5. Run it as a dry run and read the table.
6. Turn **Dry run** off, tick **Confirm changes** (and **Allow deletions** to discard) and run again.

Without a token the Actor does an offline dry run on the prefilled input, so you can see what the output looks like before you add one.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Optional only in a dry run. |
| **Retry these failure reasons (`retryReasons`)** | Default `rate_limited` and `unreachable`. |
| **Discard these failure reasons (`discardReasons`)** | Default none. Needs **Allow deletions**. |
| **Kinds of task (`verbs`)** | `crosspost` (default), `relist`, `delist`, `update`. |
| **Only this marketplace (`platform`), Failed within (days) (`failedWithinDays`), Only these task ids (`taskIds`)** | Narrow the tasks. |
| **Dry run / Confirm changes / Allow deletions / Maximum changes** | The safety switches. Default: dry run, 10 tasks per run, no discards. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "retryReasons": [
    "rate_limited",
    "unreachable"
  ],
  "discardReasons": [
    "invalid_details"
  ],
  "failedWithinDays": 3,
  "dryRun": false,
  "confirmChanges": true,
  "allowDelete": true,
  "maxChanges": 10
}
```

## Output

One row per attempted change in the run's dataset: `result` (`changed`, `would_change`, `unchanged`, `skipped` or `failed`), `action`, `targetType`, `targetId`, `label`, `before`, `after`, `error` and `note`. A `SUMMARY` record holds the totals. Rows over the cap are `skipped`, never silently dropped.

```json
[
  {
    "result": "changed",
    "action": "retry_publish",
    "targetType": "publish_task",
    "targetId": "6a1f3c9e-8b2d-4e70-9c45-2d7e0b1a5f83",
    "label": "Vintage band tee on ebay",
    "before": {
      "verb": "crosspost",
      "result": "failed",
      "reason": "rate_limited",
      "headline": "The marketplace asked us to slow down"
    },
    "after": {
      "result": "retried",
      "bulkJobId": "5b7f0c1e-2d44-4a68-9a0f-3c6e8d1b7a55"
    },
    "note": "A new attempt was queued"
  },
  {
    "result": "unchanged",
    "action": "none",
    "targetType": "publish_task",
    "targetId": "0c8a1f7d-3b52-4e19-a6d4-7e2f9b3c1d08",
    "label": "Denim jacket on etsy",
    "before": {
      "verb": "crosspost",
      "result": "failed",
      "reason": "reconnect_required"
    },
    "note": "No rule matches the failure reason \"reconnect_required\""
  }
]
```

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule. Run it every few hours with the default rules and a low **Maximum changes**. Temporary failures are retried without you watching the queue; reasons that need you (such as reconnecting an account) stay in the report.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
Only in a confirmed run. A retry **queues a new publish attempt, which can make a listing go live on a marketplace**. A discard closes a failed task in Crossly's queue and sends nothing to a marketplace. A dry run only reads.

**Which failures are worth retrying?**
Temporary ones: `rate_limited` and `unreachable`. A failure such as `reconnect_required` or `invalid_details` fails again until you fix the cause, so it is not in the default rules.

**Will it retry the same task forever?**
No. A retried task leaves the failed list. If the new attempt fails, it comes back as a new failed task, and your **Maximum changes** and schedule decide how often it is tried.

**Does a discard delete the listing?**
No. It only closes the failed task.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
