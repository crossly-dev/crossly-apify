<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Returns Exporter for Apify</h1>
<p align="center">Export your returns and open buyer return requests for any date range, ready for a spreadsheet or a report.</p>

## What is Crossly Returns Exporter?

[Crossly](https://crossly.net) is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place. This Actor reads the returns in your Crossly account and writes one dataset row per return, so you can count them, reconcile refunds, or find out which items and marketplaces send the most back.

### What can this Actor do?

- Export your return records (open, closed or both) for a date range, by created date.
- Include the open return requests buyers made on Crossly's own marketplace, with the deadline to respond and whether you can act on them now.
- Show the return parcel's carrier, tracking number, tracking status and delivery date.
- Download as JSON, CSV or Excel from the Apify dataset, or feed another Actor.
- Keep buyer data out: free text is limited to the return reason, with any email address or phone number removed. Buyer notes, photos and return label links are not copied, and no buyer email, phone number, name or street address is ever output.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `orders:read` scope. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Returns Exporter** on Apify and paste the token into **Crossly token** (Apify stores it encrypted). Without a token the Actor writes sample rows so you can see the output first.
3. Choose the dates (**From date** and **Until date**, or **Days back**) and start the run.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Empty means a demo run. |
| **From date** (`since`) | Only returns created on or after this date. Overrides Days back. |
| **Days back** (`daysBack`) | Only returns created in the last N days. |
| **Until date** (`until`) | Only returns created on or before this date. |
| **Return records** (`status`) | `all` (default), `open` or `closed`. |
| **Include open return requests** (`includeRequests`) | On by default. Adds the buyer requests waiting for your answer, marked `kind: request`. |
| **Maximum rows** (`maxItems`) | Stop after this many rows, default 1000. 0 means no limit. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "since": "2026-12-01",
  "until": "2026-12-31",
  "status": "all"
}
```

## Output

One dataset row per return, plus a `SUMMARY` record (`rows`, `records`, `requests`, and the date range used).

```json
[
  {
    "returnId": "5d2c8e1a-7b34-4c0e-8f19-3a6b2d4e9c01",
    "kind": "record",
    "platform": "ebay",
    "orderId": "7c1e5b9a-3d42-4f60-9a1b-2e8d4c6f0a11",
    "reason": "Item not as described",
    "state": "open",
    "awaitingParty": "seller",
    "actionable": false,
    "respondBy": null,
    "returnCarrier": "USPS",
    "returnTrackingCode": "9400111899223197428490",
    "returnTrackingStatus": "in_transit",
    "createdAt": "2026-12-20T14:02:00.000Z"
  }
]
```

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example the first of every month at 6:00 with **From date** set by an earlier step, or every Monday with **Days back** set to 7). Send the dataset on to a spreadsheet with an Apify integration.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
No. It only reads returns. It does not accept, decline or refund anything.

**Does it output buyer personal data?**
No. Rows hold ids, the marketplace, the reason, state, deadlines and return tracking. The reason is the only free text, and email addresses and phone numbers in it are replaced with `[removed]`. Buyer notes, photos and return label links are left out.

**Why is a return missing from my date range?**
The range is applied to the date the return was created. A return created before **From date** is not exported even if it changed later.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
