<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Listing Sharer for Apify</h1>
<p align="center">Share the listings you pick on every marketplace that has sharing, previewed first and capped per run.</p>

## What is Crossly Listing Sharer?

[Crossly](https://crossly.net) is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place. Some marketplaces let you share a listing to put it back in front of followers. This Actor runs Crossly's own share automation on the listings you select, so you can share a hand-picked set on demand or on a schedule.

**A live run shares your listings publicly on the marketplaces.** A dry run (the default) only previews: it reads each listing, shows which marketplaces it is live on, which of them have sharing and when it was last shared, and shares nothing.

### What can this Actor do?

- Pick the listings by id, and optionally limit the marketplaces.
- Preview first: live marketplaces, which have sharing, last shared time, per listing.
- Shares only on marketplaces Crossly reports as able to share; the rest are listed in the note.
- Skip a marketplace shared within the last N hours, so a schedule does not over-share.
- Crossly's automation guardrails (pacing, daily caps, plan limits) still apply to every share. The Actor adds a low cap on listings per run (10 by default, 100 at most) and an idempotency key on every call.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `listings:read` and `listings:write` scopes. Add `automation:read` if you want the preview to name the marketplaces that cannot share; without it Crossly still leaves them out when the run is live. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Listing Sharer** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Paste the listing ids and press **Start** with Dry run on. Read the rows.
4. When the preview looks right, run again with **Dry run** off and **Confirm changes** ticked.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Leave it empty for a demo run with sample data. |
| **Listing ids** (`listingIds`) | The listings to share, one id per line. |
| **Marketplaces** (`platforms`) | Only these marketplace ids. Empty = all the listing is live on that have sharing. |
| **Minimum hours since last share** (`minHoursSinceShared`) | Skip a marketplace shared more recently than this. Default 0 (no check). |
| **Dry run** (`dryRun`) | On by default: the run reports what would happen and changes nothing. |
| **Confirm changes** (`confirmChanges`) | Tick it, with Dry run off, to act on your account. A run with Dry run off and no confirmation stops without doing anything. |
| **Maximum listings** (`maxChanges`) | Cap per run. Default 10, at most 100. Further listings are reported as skipped. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "listingIds": [
    "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d"
  ],
  "platforms": [
    "poshmark"
  ],
  "minHoursSinceShared": 6,
  "dryRun": true,
  "confirmChanges": false
}
```

## Output

One row per attempted change: `action`, `targetType`, `targetId`, `label`, `before`, `after`, `result` (`changed`, `would_change`, `unchanged`, `skipped` or `failed`), `error` and `note`. One row per listing. `before` holds the marketplaces it is live on and when it was last shared; `after.sharedOn` holds the marketplaces it is (or would be) shared on. In a live run, `after.runs` lists the Crossly automation run ids.

```json
[
  {
    "action": "share",
    "targetType": "listing",
    "targetId": "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d",
    "label": "Vintage denim jacket, size M",
    "before": {
      "liveOn": [
        "poshmark",
        "ebay"
      ],
      "lastSharedAt": "2026-12-28T08:00:00.000Z"
    },
    "after": {
      "sharedOn": [
        "poshmark"
      ]
    },
    "result": "would_change",
    "note": "Preview. No sharing on: ebay"
  }
]
```

A run summary is saved under the key `SUMMARY` in the run's key-value store.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example every morning at 7:00). A run every morning with a fixed list of ids keeps them near the top. Use "Minimum hours since last share" so a listing is not shared twice in a day.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
Only with Dry run off and Confirm changes ticked. Then Crossly starts a share run that shares the listings on the marketplaces. A share cannot be undone by this Actor.

**Which marketplaces can share?**
Those Crossly reports as sharing-capable in your account. The preview shows them per listing; a marketplace without sharing is skipped, not an error.

**Why is a row failed with "shared nothing"?**
Crossly found nothing eligible, for example a daily cap was reached. The reason is in the row.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
