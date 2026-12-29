<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Listing Scheduler for Apify</h1>
<p align="center">Book publishes, delists and relists for a time, or drip listings out over several days.</p>

## What is Crossly Listing Scheduler?

**Crossly Listing Scheduler** books listings in your [Crossly](https://crossly.net) account to be published, delisted or relisted at a time you choose, or dripped out a few a day. Crossly is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place.

### What can this Actor do?

- **Three actions.** Publish, delist or relist.
- **At a time or dripped.** Everything at one time, or a number a day from a start time, optionally at set times of day in your time zone.
- **One booking call.** All selected listings are booked together so a drip spreads across them. You get one result row per listing, and the *Before* column shows an existing booking, which a new one moves.
- **Delists are guarded.** Scheduling a delist needs **Allow deletions** on top of **Confirm changes**, and the marketplaces must be named.
- **Capped and idempotent.** 25 listings per run by default and a result row for each.

> **Safe by default.** Every run is a dry run until you turn **Dry run** off *and* tick **Confirm changes**. A dry run reports what would happen and changes nothing in your account. A confirmed run changes real data, as described under the FAQ.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the scopes this Actor needs. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Listing Scheduler** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Create a token with the `listings:read` and `listings:write` scopes (`listings:read` is enough for a dry run).
4. Choose **What to schedule**, **When**, and the listings.
5. Run it as a dry run and read the table.
6. Turn **Dry run** off, tick **Confirm changes** (and **Allow deletions** for a delist) and run again. Crossly carries out each booking at its time; you can see and clear the bookings in Crossly.

Without a token the Actor does an offline dry run on the prefilled input, so you can see what the output looks like before you add one.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Optional only in a dry run. |
| **What to schedule (`verb`)** | `publish` (default), `delist` or `relist`. |
| **When (`mode`)** | `at` with **Run at** (`at`), or `drip` with **Drip starts at** (`startAt`), **Listings per day** (`perDay`), optional **Times of day** (`times`) and **Time zone** (`tz`). |
| **Marketplaces (`platforms`)** | Required for delist. For publish: where to publish. `all` is refused. |
| **Listing ids / SKUs / Dataset of listings and filters** | Which listings. |
| **Dry run / Confirm changes / Allow deletions / Maximum changes** | The safety switches. Default: dry run, 25 listings per run. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "verb": "publish",
  "mode": "drip",
  "startAt": "2027-06-01T09:00:00Z",
  "perDay": 5,
  "times": [
    "09:00",
    "18:00"
  ],
  "tz": "America/New_York",
  "platforms": [
    "ebay"
  ],
  "tag": "ready",
  "dryRun": false,
  "confirmChanges": true,
  "maxChanges": 25
}
```

## Output

One row per attempted change in the run's dataset: `result` (`changed`, `would_change`, `unchanged`, `skipped` or `failed`), `action`, `targetType`, `targetId`, `label`, `before`, `after`, `error` and `note`. A `SUMMARY` record holds the totals. Rows over the cap are `skipped`, never silently dropped.

```json
[
  {
    "result": "changed",
    "action": "schedule_publish",
    "targetType": "listing",
    "targetId": "9d1c2b4e-6f3a-4c70-8e21-5a7b1d0c9e42",
    "label": "TEE-001",
    "before": {
      "booked": null
    },
    "after": {
      "startAt": "2027-06-01T09:00:00Z",
      "perDay": 5,
      "firstAt": "2027-06-01T09:00:00.000Z",
      "lastAt": "2027-06-03T18:00:00.000Z"
    },
    "note": "12 listings booked over 3 days"
  },
  {
    "result": "failed",
    "action": "schedule_publish",
    "targetType": "listing",
    "targetId": "0c8a1f7d-3b52-4e19-a6d4-7e2f9b3c1d08",
    "label": "TEE-002",
    "after": {
      "startAt": "2027-06-01T09:00:00Z",
      "perDay": 5
    },
    "error": "Not booked: no_platforms"
  }
]
```

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule. Run it when you have a batch ready, for example a weekly run that drips the listings tagged `ready` out over the next days. A listing booked again is moved, so repeating a run does not double-book.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
Only in a confirmed run. Then it books the selected listings in Crossly's scheduled queue. **Nothing goes live or ends now: Crossly publishes, delists or relists each listing at its booked time**, and those changes reach the live marketplaces then. A dry run only reads.

**Can I cancel a booking?**
Yes, in Crossly (the scheduled queue). This Actor only books.

**What happens to a listing that is already booked?**
Booking it again moves it. The *Before* column shows the existing booking time.

**What time zone is used?**
Times in **Run at** and **Drip starts at** are absolute (use a `Z` or an offset). **Times of day** use **Time zone**.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
