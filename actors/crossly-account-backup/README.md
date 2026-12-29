<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Account Backup for Apify</h1>
<p align="center">Save a snapshot of your Crossly inventory, listings and orders to Apify storage, for your own records.</p>

## What is Crossly Account Backup?

[Crossly](https://crossly.net) is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place. Your catalogue and sales history live there, and many sellers want a second copy: before a big edit, for the accountant, for a migration, or just to sleep well.

**Crossly Account Backup** reads your inventory, listings and orders through the Crossly API and writes them to Apify storage as one dataset plus a manifest. It is read-only and changes nothing in Crossly.

### What can this Actor do?

- **Back up three record types:** inventory items, listings and orders. Tick only what you need.
- **Keep it complete.** Every status is included (active, sold, archived). Pages are walked until the end, and rate limits are waited out.
- **Leave buyer details out.** The buyer's email, phone, street address, username, company, delivery notes and shipping label are never written. Anything else named like an email, phone or address is removed too.
- **Write a manifest.** The `MANIFEST` record in the key-value store holds the time, the options, the number of records of each type, whether a limit may have cut the backup short, and the list of fields that were left out.
- **Take only what changed.** **Orders changed since** limits orders to a date, so a nightly run can stay small.
- **Schedule it** and keep a history of runs in your Apify account.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the scopes `inventory:read`, `listings:read` and `orders:read` (only the ones for what you back up). No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Account Backup** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Choose what to back up and run it. Without a token the Actor writes three sample rows and a sample manifest.
4. Open the **Storage** tab of the run: the dataset holds the records, the key-value store holds `MANIFEST` and `SUMMARY`. Download the dataset as JSON, CSV or Excel.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Leave it empty for a demo run. |
| **Back up inventory** (`includeInventory`) | Default on. Needs `inventory:read`. |
| **Back up listings** (`includeListings`) | Default on. Needs `listings:read`. |
| **Back up orders** (`includeOrders`) | Default on. Needs `orders:read`. |
| **Orders changed since** (`ordersSince`) | Optional date such as `2026-01-01`. Only orders created or changed at or after it. |
| **Maximum records per type** (`maxItemsPerType`) | Stop after this many of each type. `0` (default) means no limit. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "includeInventory": true,
  "includeListings": true,
  "includeOrders": true,
  "ordersSince": "2026-12-01"
}
```

## Output

Each row of the dataset is one record: its type, its Crossly id, when it last changed, and the record itself as Crossly returns it.

```json
[
  {
    "recordType": "orders",
    "id": "5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e",
    "updatedAt": "2026-12-28T12:30:00.000Z",
    "record": { "id": "5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e", "platform": "ebay", "status": "shipped", "salePrice": 45, "platformFee": 5.9, "trackingNumber": "9400100000000000000000" }
  }
]
```

The `MANIFEST` record looks like this:

```json
{
  "generatedAt": "2026-12-29T03:00:00.000Z",
  "includes": ["inventory", "listings", "orders"],
  "counts": { "inventory": 412, "listings": 398, "orders": 1260 },
  "mayBeIncomplete": false,
  "leftOut": { "orders": ["userId", "buyerEmail", "buyerAddress", "buyerUsername", "notes", "shippingLabelUrl"] }
}
```

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule, for example every night at 3:00. Each run is its own dataset, so you keep one backup per night for as long as your Apify plan keeps run storage; download the ones you want to keep for longer. Use **Orders changed since** with a date to keep nightly runs small.

## How much does it cost?

The Actor itself is free: there is no per-record or monthly Actor fee. You pay only Apify platform usage (a run is seconds to a few minutes of the smallest 256 MB container, plus storage for the dataset). A backup reads the lists at 100 records per call and counts toward your Crossly plan's API rate limit; the Actor waits when it is rate limited, so a big account takes longer on a small plan.

## FAQ

**Does it change anything in my Crossly account?**
No. It only reads.

**Which fields are left out of orders?**
The buyer's email, address, phone, username and company, pickup point, delivery location and signature, delivery photos, the shipping label, the order notes, the carrier scan history, and your account id. The `MANIFEST` lists them.

**Can I restore from it?**
It is a record for you, not a restore tool. To bring items back into Crossly you can feed inventory rows to the Crossly Importer Actor or use the Crossly API.

**Is a snapshot a consistent point in time?**
It is read page by page, so records that change during a long run can be read at slightly different moments. For most accounts a run takes under a minute.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. The backup is stored in your Apify account, so protect that account as you would a spreadsheet of your sales. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
