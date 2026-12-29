<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Offer Auto Responder for Apify</h1>
<p align="center">Accept, counter or decline open buyer offers by simple price rules, with a dry run first and your offer floor always respected.</p>

## What is Crossly Offer Auto Responder?

[Crossly](https://crossly.net) is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place. This Actor reads your open offers, from the marketplaces you sell on and from your own Crossly shop, and answers each one by the rules you set, as a percent of the listing price: accept at or above X%, counter at Y%, decline below Z%.

**Accepting an offer completes a sale at that price.** The buyer is told, and the item sells. **A counter or a decline is seen by the buyer too.** None of the three can be taken back by this Actor. That is why every run is a dry run first: you read the rows, then run again with Dry run off and Confirm changes ticked.

### How each offer is answered

- **An offer a buyer made on a marketplace** is answered in the buyer's conversation in your Crossly inbox. The Actor finds that conversation by the marketplace, your listing and the offered amount, and only when exactly one conversation fits. The offer list itself carries no conversation id, so an offer whose conversation is not found, or is ambiguous, is not answered.
- **An offer on your own Crossly shop** is answered on the offer itself. Bundles are left for you, and so are your own counters that may be waiting on the buyer.
- **An offer that cannot be answered** is never attempted. It gets a row with the result `unchanged` and a note that starts with "Not answered" and says why: no conversation found, more than one conversation fits, the marketplace takes no answer through Crossly (or accepts only, not a counter or a decline), the listing is priced in a currency other than US dollars, or your floor could not be read.

### What can this Actor do?

- Three rules, all optional: accept at or above a percent, counter at a percent, decline below a percent.
- Never accepts or counters below the listing's offer floor (the lowest price Crossly lets an offer be accepted at). An offer that meets the accept rule but sits under the floor is countered at the floor.
- Declining needs its own tick, "Allow deletions".
- A low cap on answers per run (10 by default, 100 at most), one result row per offer saying the rule that matched, and an idempotency key on every answer so a retry never answers twice.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `inbox:read`, `inbox:write` and `listings:read` scopes (`listings:read` is used only to find the floor of offers on your own shop). No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Offer Auto Responder** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Set the rules, for example accept at 90, counter at 85, decline below 50.
4. Press **Start** with Dry run on. Read the rows: each shows the offer, the listing price, your floor and what the Actor would do.
5. When you are happy, run again with **Dry run** off and **Confirm changes** ticked. Tick **Allow deletions** only if you want offers declined.

## What it never outputs

Buyer personal data is never read into the output. There is no buyer name, email address, phone number or postal address, and offer messages are not read. Rows carry only the offer amounts, the listing and the decision.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Leave it empty for a demo run with sample data. |
| **Accept at or above** (`acceptAtOrAbovePercent`) | Accept offers at least this percent of the listing price. Completes a sale. Empty = never accept. |
| **Counter at** (`counterAtPercent`) | Counter the offers in between at this percent of the price, never below your floor. Empty = never counter. |
| **Decline below** (`declineBelowPercent`) | Decline offers under this percent. Needs Allow deletions. Empty = never decline. |
| **Marketplace** (`platform`) | Only answer offers on this marketplace id, or `crossly` for offers on your own Crossly shop. Empty = both. |
| **Maximum offers to read** (`maxOffersToScan`) | How many marketplace offers to read per run (default 200). Only open offers are answered. |
| **Maximum conversations to read** (`maxConversationsToScan`) | How many conversations to read to find the one each offer was made in (default 500). |
| **Dry run** (`dryRun`) | On by default: the run reports what would happen and changes nothing. |
| **Confirm changes** (`confirmChanges`) | Tick it, with Dry run off, to act on your account. A run with Dry run off and no confirmation stops without doing anything. |
| **Maximum offers answered** (`maxChanges`) | Cap per run. Default 10, at most 100. Further offers are reported as skipped. |
| **Allow deletions** (`allowDelete`) | Off by default. Needed for the decline rule. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "acceptAtOrAbovePercent": 90,
  "counterAtPercent": 85,
  "declineBelowPercent": 50,
  "dryRun": true,
  "confirmChanges": false,
  "maxChanges": 10
}
```

## Output

One row per attempted change: `action`, `targetType`, `targetId`, `label`, `before`, `after`, `result` (`changed`, `would_change`, `unchanged`, `skipped` or `failed`), `error` and `note`. `before` holds the offer (`kind` is `marketplace` or `own_shop`, plus the marketplace id and the amount in cents), the listing price, your floor and the offer as a percent of the price; `after` holds the new status, the counter price in cents and the `rule` that matched. A counter on a marketplace is sent in whole currency units, the same amount.

```json
[
  {
    "action": "counter_offer",
    "targetType": "offer",
    "targetId": "3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d",
    "label": "Vintage denim jacket, size M",
    "before": {
      "status": "open",
      "kind": "marketplace",
      "platform": "ebay",
      "offerCents": 4200,
      "listingPriceCents": 5500,
      "floorCents": 3500,
      "offerPercent": 76.4
    },
    "after": {
      "status": "countered",
      "counterCents": 4675,
      "rule": "counter at 85%"
    },
    "result": "would_change",
    "note": "76.4% of the price: countered at 4675 cents"
  }
]
```

A run summary is saved under the key `SUMMARY` in the run's key-value store.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example every morning at 7:00). A run every hour or two answers new offers while you are away. Keep the cap low and read the first live run's rows before you rely on it.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
Only with Dry run off and Confirm changes ticked. Then it accepts, counters or declines open offers. **An accepted offer is a sale at that price and cannot be taken back by this Actor**, and a counter or a decline is sent to the buyer.

**What is "the floor"?**
The lowest price Crossly allows an offer to be accepted or countered at for that listing (your listing floor, the item floor or break-even). The Actor reads it per listing and never goes under it; Crossly checks it again when the answer is sent.

**What happens to offers no rule covers?**
They are reported as unchanged with the reason and left open. So are offers that cannot be answered (see above): the note says "Not answered" and why.

**Can an answer be sent twice?**
No. Each answer carries an idempotency key, so a retry inside a run is replayed, not repeated. A later run reads the offers again, and answered offers are no longer open.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
