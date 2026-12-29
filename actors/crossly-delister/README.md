<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Delister for Apify</h1>
<p align="center">End stale or unwanted listings on the marketplaces you name, with a preview first and two confirmations to go live.</p>

## What is Crossly Delister?

**Crossly Delister** ends the marketplace listings of the Crossly listings you select, on the marketplaces you name. Crossly is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place.

### What can this Actor do?

- **Choose listings several ways.** By listing id, by SKU list, from an Apify dataset, or by filter: listed for at least N days (`listedDaysMin`), on a marketplace, with a tag, no price change for N days.
- **Name the marketplaces.** The list is required and `all` is refused.
- **Never ends a listing where you did not say so.** The Actor asks Crossly which marketplaces each listing is live on, and only sends a listing when all of them are ones you named. The delist it sends also names those marketplaces, so nothing else is touched. Listings that are live anywhere else are left alone and reported.
- **Two confirmations.** Ending a listing needs **Dry run** off, **Confirm changes** ticked and **Allow deletions** ticked.
- **Capped and idempotent.** 10 listings per run by default, one Idempotency-Key per listing, a result row for each.

> **Safe by default.** Every run is a dry run until you turn **Dry run** off *and* tick **Confirm changes**. A dry run reports what would happen and changes nothing in your account. A confirmed run changes real data, as described under the FAQ.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the scopes this Actor needs. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Delister** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. The token needs the `listings:read` and `listings:write` scopes, for a dry run too: the preview Crossly offers for a delist asks for `listings:write`, although it changes nothing.
4. Name the **Marketplaces to end listings on** and choose the listings, for example `listedDaysMin: 90`.
5. Run it as a dry run and read the table: each row shows the marketplaces the listing is live on now, and whether it would be ended.
6. Turn **Dry run** off, tick **Confirm changes** and **Allow deletions**, and run again.

Without a token the Actor does an offline dry run on the prefilled input, so you can see what the output looks like before you add one.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Optional only in a dry run. |
| **Marketplaces to end listings on (`platforms`)** | Required. Marketplace ids as Crossly shows them, lower case. `all` is refused. |
| **Listing ids / SKUs / Dataset of listings** | Which listings. |
| **Filters (`platform`, `status`, `tag`, `listedDaysMin`, `listedDaysMax`, `noPriceChangeDays`)** | Choose listings from your account, for example `listedDaysMin: 90` for listings older than 90 days. |
| **Dry run / Confirm changes / Allow deletions / Maximum changes** | The safety switches. Default: dry run, 10 listings per run, no deletions. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "platforms": [
    "ebay"
  ],
  "listedDaysMin": 90,
  "tag": "clearance",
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
    "action": "delist",
    "targetType": "listing",
    "targetId": "9d1c2b4e-6f3a-4c70-8e21-5a7b1d0c9e42",
    "label": "TEE-001",
    "before": {
      "liveOn": [
        "ebay"
      ]
    },
    "after": {
      "liveOn": [],
      "bulkJobId": "5b7f0c1e-2d44-4a68-9a0f-3c6e8d1b7a55"
    },
    "note": "Delist queued"
  },
  {
    "result": "unchanged",
    "action": "delist",
    "targetType": "listing",
    "targetId": "0c8a1f7d-3b52-4e19-a6d4-7e2f9b3c1d08",
    "label": "TEE-002",
    "before": {
      "liveOn": [
        "ebay",
        "etsy"
      ]
    },
    "after": {
      "liveOn": [
        "ebay",
        "etsy"
      ]
    },
    "note": "Left alone: it is also live on etsy, which you did not name, and a delist ends a listing everywhere it is live"
  }
]
```

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule. Save the input as a task with a filter such as `listedDaysMin: 90` and a low **Maximum changes**, then add a schedule (for example weekly). Review the first dry runs before you enable **Allow deletions** on a schedule.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
Only in a confirmed run with **Allow deletions** ticked. Then it asks Crossly to delist each listing: **the listing is taken down on the marketplaces you named** (ended, or unlisted where a marketplace has a reversible take-down). Crossly queues the work and returns a job id (`after.bulkJobId`); the take-down itself happens in the background, and a marketplace can still refuse it, which you see in Crossly's Publishing queue. A dry run asks Crossly which marketplaces a delist would touch (a preview that changes nothing) and sends no delist.

**Can it end a listing on a marketplace I did not name?**
No. If a listing is live anywhere you did not name, it is left alone and the row says which marketplace stopped it. A listing that is sent is sent with the list of marketplaces to take it down on.

**Can I undo it?**
An ended listing is not restored by this Actor. You can publish the listing again from Crossly, or with the Crossposter Actor.

**Does it delete listings from Crossly?**
No. It ends the marketplace listings; the listing and its inventory item stay in your account.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
