<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Crossposter for Apify</h1>
<p align="center">Publish the listings in your Crossly account to the marketplaces you choose, in bulk and with a preview first.</p>

## What is Crossly Crossposter?

**Crossly Crossposter** publishes the listings you already have in your [Crossly](https://crossly.net) account to the marketplaces you name. Crossly is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place.

### What can this Actor do?

- **Choose listings several ways.** By listing id, by SKU, from rows of an Apify dataset, or with a filter (listed on a marketplace, tag, how long listed).
- **Name the marketplaces.** You must list them; there is no "all". A listing already live on a marketplace you named is left alone there.
- **Preview first.** A dry run reads where each listing is live now and shows what a run would publish, without publishing anything.
- **Stay in control.** A cap on listings per run (10 by default), one Idempotency-Key per listing so a retry never publishes twice, and a result row for every listing.

> **Safe by default.** Every run is a dry run until you turn **Dry run** off *and* tick **Confirm changes**. A dry run reports what would happen and changes nothing in your account. A confirmed run changes real data, as described under the FAQ.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the scopes this Actor needs. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Crossposter** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Create a token with the `listings:read` and `listings:write` scopes (`listings:read` is enough for a dry run).
4. Name the **Marketplaces to publish to** and choose the listings.
5. Run it as a dry run and read the table: the *Before* column shows where each listing is live now, *After* what would be published.
6. Turn **Dry run** off, tick **Confirm changes** and run again.

Without a token the Actor does an offline dry run on the prefilled input, so you can see what the output looks like before you add one.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Optional only in a dry run. |
| **Marketplaces to publish to (`platforms`)** | Required. Marketplace ids as Crossly shows them, lower case. `all` is refused. |
| **Listing ids / SKUs / Dataset of listings** | Which listings. At least one way of choosing is needed: nothing is selected by default. |
| **Filters (`platform`, `status`, `tag`, `listedDaysMin`, `listedDaysMax`, `noPriceChangeDays`)** | Choose listings from your account instead of naming them. |
| **Listing text (`textMode`)** | `keep` (default), `shorten_ai` or `write_ai`. |
| **Accept per-listing fees (`acceptOverageFee`)** | Accept a marketplace fee for listings beyond its free allowance. Default off. |
| **Dry run / Confirm changes / Maximum changes** | The safety switches. Default: dry run, 10 listings per run. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "skus": [
    "TEE-001",
    "TEE-002"
  ],
  "platforms": [
    "ebay",
    "etsy"
  ],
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
    "action": "publish",
    "targetType": "listing",
    "targetId": "9d1c2b4e-6f3a-4c70-8e21-5a7b1d0c9e42",
    "label": "TEE-001",
    "before": {
      "liveOn": [
        "etsy"
      ]
    },
    "after": {
      "publishTo": [
        "ebay"
      ],
      "bulkJobId": "5b7f0c1e-2d44-4a68-9a0f-3c6e8d1b7a55"
    },
    "note": "Queued"
  },
  {
    "result": "unchanged",
    "action": "publish",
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
      "publishTo": []
    },
    "note": "Already live on every marketplace you named"
  }
]
```

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule. Pair it with a dataset or a filter: for example every morning publish the listings tagged `ready` to your chosen marketplaces. Because only listings not yet live on a named marketplace are sent, a repeated schedule does not double-publish. Keep **Maximum changes** low so a bad filter cannot publish your whole catalogue in one run.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
Only in a confirmed run (**Dry run** off and **Confirm changes** ticked). Then, for each listing, it asks Crossly to publish the listing to the marketplaces you named. **Those listings go live on the marketplaces**, and marketplace fees may apply. A dry run reads your listings and sends nothing.

**What exactly is created?**
Crossly queues one publishing task per listing and marketplace (visible in the Publishing queue in Crossly, and returned here as `bulkJobId`). This Actor does not wait for the marketplaces: use the Publish Retrier Actor, or the queue in Crossly, to follow failures.

**Can it publish to a marketplace I did not name?**
No. `platforms` is required and `all` is refused. Only the marketplaces you list are sent.

**What if I run it twice?**
A listing already live on a named marketplace is skipped, and every write carries an Idempotency-Key, so a retry inside one run never publishes twice.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
