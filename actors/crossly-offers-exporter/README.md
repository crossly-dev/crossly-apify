<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Offers Exporter for Apify</h1>
<p align="center">Every offer buyers made on your listings, with amount, listing price and status, in one dataset.</p>

## What is Crossly Offers Exporter?

[Crossly](https://crossly.net) is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place. This Actor reads the offers buyers made on your listings and writes one dataset row per offer, so you can see how far below your price buyers go, which offers expired and which you accepted.

It only reads. It never answers an offer and changes nothing in your account.

### What can this Actor do?

- Offers received on the marketplaces you sell on, and offers on your Crossly storefront (bundles included), or both.
- A date range (days back, or an exact since and until), a status filter and a marketplace filter.
- The listing price next to each offer and the offer as a percent of that price.
- Export to JSON, CSV or Excel from Apify, or read the dataset from Make, n8n or Zapier.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `inbox:read` scope. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Offers Exporter** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Choose which offers, the date range and, if you like, a status or marketplace filter.
4. Press **Start**. Read the rows in the **Offers** view or export the dataset.

## What it never outputs

Buyer personal data is never written to the dataset. There is no buyer name, email address, phone number or postal address, and the text of an offer message is not read. Each row carries only the offer, the listing and the dates.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Leave it empty for a demo run with sample data. |
| **Which offers** (`source`) | `received` (default), `crossly` or `all`. |
| **Days back** (`daysBack`) / **Since** (`since`) / **Until** (`until`) | The date range, by when the buyer made the offer. A date without a time includes the whole day. |
| **Statuses** (`statuses`) | Keep only `open`, `accepted`, `declined`, `expired`, `countered` or `withdrawn`. |
| **Marketplace** (`platform`) | Only this marketplace id, for example `ebay`. |
| **Add the listing price** (`includeListingPrice`) | Looks up each listing once for its price. On by default. |
| **Maximum rows** (`maxItems`) | Stop after this many offers. 0 means no limit. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "source": "received",
  "daysBack": 30,
  "statuses": [
    "open",
    "countered"
  ]
}
```

## Output

One row per offer. Amounts are in cents; `offerPercentOfPrice` is the offer divided by the listing price.

```json
[
  {
    "source": "received",
    "id": "3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d",
    "platform": "ebay",
    "listingId": "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d",
    "title": "Vintage denim jacket, size M",
    "offerCents": 4200,
    "counterCents": null,
    "listingPriceCents": 5500,
    "offerPercentOfPrice": 76.4,
    "status": "open",
    "isBundle": false,
    "receivedAt": "2026-12-20T09:15:00.000Z",
    "expiresAt": "2026-12-21T09:15:00.000Z"
  }
]
```

A run summary is saved under the key `SUMMARY` in the run's key-value store.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example every morning at 7:00). A weekly run keeps a spreadsheet of offers up to date; use "Days back" of 7 and append the dataset to your sheet.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
No. It is read only: it never accepts, declines or counters an offer.

**Why is the listing price empty on some rows?**
The offer has no listing attached, the listing was deleted, or the run reached "Maximum listing lookups".

**Does it include the buyer?**
No. Buyer names, contact details and messages are left out on purpose.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
