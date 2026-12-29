<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Relister for Apify</h1>
<p align="center">Relist the listings that have been live too long, with a preview of every one before anything is sent.</p>

## What is Crossly Relister?

**Crossly Relister** relists the stale listings in your [Crossly](https://crossly.net) account (live for at least a number of days you choose) using Crossly's own relist automation. Crossly is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place.

### What can this Actor do?

- **Find stale listings.** Name listings by id, SKU or dataset, or leave them out and the Actor selects your active listings that have been live for at least **Minimum days live** (optionally on one marketplace, or with a tag).
- **Uses Crossly's relist.** It does not relist by itself: it asks Crossly's relist automation, which applies the automation guardrails and plan limits.
- **Preview first, always.** Each listing is previewed before it is sent, in a dry run and in a confirmed run. A listing Crossly says is not eligible is reported with the reason and not sent.
- **Capped and idempotent.** 10 listings per run by default, one Idempotency-Key per listing, a result row for each.

> **Safe by default.** Every run is a dry run until you turn **Dry run** off *and* tick **Confirm changes**. A dry run reports what would happen and changes nothing in your account. A confirmed run changes real data, as described under the FAQ.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the scopes this Actor needs. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Relister** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. The token needs the `listings:read` and `listings:write` scopes, for a dry run too: the preview Crossly offers for a relist asks for `listings:write`, although it changes nothing.
4. Set **Minimum days live**, and optionally choose listings or a marketplace.
5. Run it as a dry run and read the table: *After* shows the marketplaces each listing would be relisted on, and ineligible listings show why.
6. Turn **Dry run** off, tick **Confirm changes** and run again.

Without a token the Actor does an offline dry run on the prefilled input, so you can see what the output looks like before you add one.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Optional only in a dry run. |
| **Minimum days live (`minAgeDays`)** | Default 30. Only listings live at least this long are relisted. |
| **Only relist on these marketplaces (`platforms`)** | Optional. Empty = every marketplace the listing is live on. |
| **Listing ids / SKUs / Dataset of listings** | Name the listings instead of selecting by age. |
| **Filters (`platform`, `tag`, `noPriceChangeDays`)** | Narrow the stale listings that are selected from your account. |
| **Dry run / Confirm changes / Maximum changes** | The safety switches. Default: dry run, 10 listings per run. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "minAgeDays": 45,
  "platform": "ebay",
  "dryRun": false,
  "confirmChanges": true,
  "maxChanges": 10
}
```

## Output

One row per attempted change in the run's dataset: `result` (`changed`, `would_change`, `unchanged`, `skipped` or `failed`), `action`, `targetType`, `targetId`, `label`, `before`, `after`, `error` and `note`. A `SUMMARY` record holds the totals. Rows over the cap are `skipped`, never silently dropped.

```json
[
  {
    "result": "changed",
    "action": "relist",
    "targetType": "listing",
    "targetId": "9d1c2b4e-6f3a-4c70-8e21-5a7b1d0c9e42",
    "label": "TEE-001",
    "before": {
      "daysListed": 61
    },
    "after": {
      "relist": [
        "ebay"
      ],
      "runIds": [
        "e0c4b6a2-7d1f-4f93-8b25-1a9c3d5e7f60"
      ]
    },
    "note": "Relist started on ebay"
  },
  {
    "result": "unchanged",
    "action": "relist",
    "targetType": "listing",
    "targetId": "0c8a1f7d-3b52-4e19-a6d4-7e2f9b3c1d08",
    "label": "TEE-002",
    "before": {
      "daysListed": 12
    },
    "after": {
      "relist": "every marketplace it is live on"
    },
    "note": "Not relisted: listed less than 45 days"
  }
]
```

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule. Run it weekly with a low **Maximum changes** so a small batch of the stalest listings is refreshed each time. The marketplaces' own relist rules and fees apply to what Crossly relists.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
Only in a confirmed run. Then it starts Crossly's relist automation for each eligible listing, which **ends and relists the listing on the marketplaces it is live on** (only the copies that have been live for at least **Minimum days live**, counted per marketplace). A relist can take a listing offline briefly, and the marketplace's own relist rules and fees apply. It cannot be undone. A dry run only previews.

**What does the preview tell me?**
Crossly's own answer to "is this listing eligible, and on which marketplaces": the marketplaces it would be relisted on, or the reason it is left out.

**Can it relist a listing that is not stale?**
Not with **Minimum days live** set: Crossly is sent that limit with every listing and leaves younger ones out.

**Where do I see the result?**
Each run Crossly starts is listed in your Automation run history in Crossly. The run ids are in the `after` column.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
