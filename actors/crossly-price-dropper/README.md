<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Price Dropper for Apify</h1>
<p align="center">Drop prices on the listings you select by a percent or an amount, never under your floor, with a preview of every new price.</p>

## What is Crossly Price Dropper?

**Crossly Price Dropper** lowers the prices of the listings in your [Crossly](https://crossly.net) account by a percent or an amount, with a floor price it never goes below, using Crossly's own price-drop automation. Crossly is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place.

### What can this Actor do?

- **A floor you must set.** `floorPrice` is required. The new price is previewed for every listing and a listing whose preview is under the floor is not sent.
- **Percent or amount.** One of `dropPercent` or `dropAmount`.
- **Choose listings several ways.** By listing id, SKU or dataset, or by filter: no price change for N days, listed for at least N days, a marketplace, a tag.
- **Preview first, always.** Each listing is previewed before it is sent, in a dry run and in a confirmed run. The row shows the price before and after.
- **Capped and idempotent.** 10 listings per run by default, one Idempotency-Key per listing, a result row for each.

> **Safe by default.** Every run is a dry run until you turn **Dry run** off *and* tick **Confirm changes**. A dry run reports what would happen and changes nothing in your account. A confirmed run changes real data, as described under the FAQ.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the scopes this Actor needs. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Price Dropper** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. The token needs the `listings:read` and `listings:write` scopes, for a dry run too: the preview Crossly offers for a price drop asks for `listings:write`, although it changes nothing.
4. Set the drop (**Drop by percent** or **Drop by amount**) and the **Floor price**, and choose the listings, for example `noPriceChangeDays: 14`.
5. Run it as a dry run and read the table: *Before* and *After* are the price now and the price the drop would set.
6. Turn **Dry run** off, tick **Confirm changes** and run again.

Without a token the Actor does an offline dry run on the prefilled input, so you can see what the output looks like before you add one.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Optional only in a dry run. |
| **Drop by percent (`dropPercent`) or amount (`dropAmount`)** | Exactly one. Percent is 0.1 to 90; the amount is in the listing currency. |
| **Floor price (`floorPrice`)** | Required. No price goes below it. |
| **Only change prices on these marketplaces (`platforms`)** | Optional. Empty = every marketplace the listing is live on. |
| **Listing ids / SKUs / Dataset of listings** | Name the listings. |
| **Filters (`platform`, `status`, `tag`, `listedDaysMin`, `listedDaysMax`, `noPriceChangeDays`)** | Choose listings from your account, for example not repriced for 14 days. |
| **Dry run / Confirm changes / Maximum changes** | The safety switches. Default: dry run, 10 listings per run. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "dropPercent": 10,
  "floorPrice": 12.5,
  "noPriceChangeDays": 14,
  "tag": "clearance",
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
    "action": "price_drop",
    "targetType": "listing",
    "targetId": "9d1c2b4e-6f3a-4c70-8e21-5a7b1d0c9e42",
    "label": "TEE-001",
    "before": 24,
    "after": 21.6,
    "note": "Price drop started on ebay"
  },
  {
    "result": "unchanged",
    "action": "price_drop",
    "targetType": "listing",
    "targetId": "0c8a1f7d-3b52-4e19-a6d4-7e2f9b3c1d08",
    "label": "TEE-002",
    "before": 13,
    "after": 12.5,
    "note": "Already at or below the floor, or the drop would not lower the price"
  }
]
```

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule. Run it weekly with `noPriceChangeDays` set to 7 or more: each listing then drops at most once in that period, and the floor stops a long run of drops from going too low.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
Only in a confirmed run. Then it starts Crossly's price-drop automation for each listing, which **lowers the price on the live marketplace listings**. The drop is taken from each marketplace copy's own price, so a copy with its own price gets its own new price; the row's `after` is the new price of the first copy Crossly reports and `before` is the listing's price in Crossly. A dry run only previews.

**Can a price go below my floor?**
The floor is sent to Crossly with every drop, and the Actor refuses to send a listing whose previewed price is under it. A floor you set on the listing or its item in Crossly also applies: Crossly uses the higher of the two.

**Will it drop a price again on the next run?**
Yes, if you run it again and the listing still matches your filter. Use `noPriceChangeDays` so a listing that was just repriced is left out.

**Which currency are the amounts in?**
The listing's own currency. The Actor does not convert.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
