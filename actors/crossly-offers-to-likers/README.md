<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Offers to Likers for Apify</h1>
<p align="center">Send a private offer to the buyers who liked or watch your listings, previewed first and never below your offer floor.</p>

## What is Crossly Offers to Likers?

[Crossly](https://crossly.net) is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place. This Actor uses Crossly's own "offer to likers" automation on the listings you select: buyers who liked an item, and on marketplaces that support it buyers who watch it, get a private offer at your percent off.

**A live run sends real offers to real buyers on the marketplaces.** If a buyer accepts, the item sells at that price. A dry run (the default) only previews: it reads each listing and shows the offer price, the likes it has and your offer floor, and sends nothing.

### What can this Actor do?

- Pick the listings by id, set a percent off (of the current or the original price) and an optional message.
- Preview first: price, likes, live marketplaces and the resulting offer price per listing.
- Crossly applies each marketplace's own minimum discount, cooldown and per-listing limit, and never sends an offer below your offer floor or break-even. The Actor also skips a listing whose offer price would fall below your floor.
- A low cap on listings per run (10 by default, 100 at most) and an idempotency key on every call, so a retry never sends twice.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `listings:read` and `listings:write` scopes. Add `inbox:read` if you want the preview to show your offer floor; without it Crossly still applies the floor when the run is live. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Offers to Likers** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Paste the listing ids, choose the percent off and press **Start** with Dry run on. Read the rows.
4. When the preview looks right, run again with **Dry run** off and **Confirm changes** ticked.

## What it never outputs

Buyers are never read or output. The Actor does not list who liked an item and the dataset has no buyer name, email address, phone number or postal address. Crossly finds the likers itself and sends the offers.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Leave it empty for a demo run with sample data. |
| **Listing ids** (`listingIds`) | The listings to send offers for, one id per line. |
| **Percent off** (`percentOff`) | How far below the price the offer is. Default 10. |
| **Percent of which price** (`base`) | `current` (default) or `original`. |
| **Message** (`message`) | Optional note sent with the offer, up to 250 characters. Only the marketplaces that carry a note with an offer show it. |
| **Marketplaces** (`platforms`) | Only these marketplace ids. Empty = all the listing is live on. |
| **Minimum likes** (`minLikes`) | Skip listings with fewer likes. Default 0 (no check). |
| **Dry run** (`dryRun`) | On by default: the run reports what would happen and changes nothing. |
| **Confirm changes** (`confirmChanges`) | Tick it, with Dry run off, to act on your account. A run with Dry run off and no confirmation stops without doing anything. |
| **Maximum listings** (`maxChanges`) | Cap per run. Default 10, at most 100. Further listings are reported as skipped. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "listingIds": [
    "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d"
  ],
  "percentOff": 10,
  "platforms": [
    "ebay"
  ],
  "dryRun": true,
  "confirmChanges": false
}
```

## Output

One row per attempted change: `action`, `targetType`, `targetId`, `label`, `before`, `after`, `result` (`changed`, `would_change`, `unchanged`, `skipped` or `failed`), `error` and `note`. One row per listing. `before` holds the listing price, the likes, the live marketplaces and your floor; `after` holds the percent off and the offer price. In a live run, `after.runs` lists the Crossly automation run ids.

```json
[
  {
    "action": "offer_likers",
    "targetType": "listing",
    "targetId": "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d",
    "label": "Vintage denim jacket, size M",
    "before": {
      "listingPriceCents": 10000,
      "likes": 5,
      "platforms": [
        "ebay",
        "poshmark"
      ],
      "floorCents": 5000
    },
    "after": {
      "percentOff": 10,
      "base": "current",
      "offerPriceCents": 9000,
      "platforms": [
        "ebay",
        "poshmark"
      ]
    },
    "result": "would_change",
    "note": "Preview: Crossly finds the likers and applies each marketplace's own limits when this runs for real"
  }
]
```

A run summary is saved under the key `SUMMARY` in the run's key-value store.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example every morning at 7:00). Run it by hand after a price review, or weekly on your slowest listings. Offers to the same buyers are limited by each marketplace's cooldown, so a frequent schedule does not send more.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
Only with Dry run off and Confirm changes ticked. Then Crossly starts an automation run that sends private offers to buyers on the marketplaces. Offers cannot be unsent by this Actor, and an accepted offer is a sale at that price.

**Can I see which buyers got an offer?**
Not here: buyers are never output. The offers appear in your Crossly activity and your inbox.

**What if a listing has no likes?**
Crossly does not count likers before it starts: the run starts, finds nobody to send to and sends nothing (you see that in Crossly's Automation run history, not in this row). Use "Minimum likes" to skip such listings up front. A row is marked failed only when Crossly refuses the listing itself, for example the discount is under a marketplace's minimum, an offer was sent too recently, or the offer would be under your floor.

**Does it go below my price floor?**
No. Crossly never sends an offer below your offer floor or break-even, and the Actor skips a listing whose offer price would be under it.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
