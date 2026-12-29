<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Duplicate Finder for Apify</h1>
<p align="center">Spot items you entered twice before they oversell or split your stock.</p>

## What is Crossly Duplicate Finder?

The same item added twice splits its stock, double-lists it and skews your reports. This Actor reads your [Crossly](https://crossly.net) inventory and/or listings and groups records that share a SKU or the same title.

It only reports. Nothing is merged, archived or deleted: review the groups and clean up in Crossly.

### What can this Actor do?

- Groups records with the same SKU (ignoring case and spaces).
- Groups records with the same title after removing case, accents and punctuation.
- Checks inventory items, listings, or both, and skips archived records unless you ask.
- Marks the oldest record in each group as the one to keep.
- Adds a SUMMARY with the group and record counts.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the scopes `inventory:read` and `listings:read`. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Duplicate Finder** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Choose **What to check** and **Match by**, then run it.
4. Work through the dataset group by group in Crossly.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. |
| **What to check** (`scope`) | `inventory` (default), `listings` or `both`. |
| **Match by** (`matchBy`) | `sku`, `title` or `both` (default). |
| **Include archived items** (`includeArchived`) | Default off. |
| **Shortest title to compare** (`minTitleLength`) | Default 8 characters. |
| **Maximum records per source** (`maxItems`) | 0 means no limit. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "scope": "both",
  "matchBy": "both"
}
```

## Output

One row per record in a duplicate group. A record that matches by SKU and by title appears once in each group.

```json
[
  {
    "groupId": "inventory:sku:TEE-BLK-M",
    "matchType": "sku",
    "matchKey": "TEE-BLK-M",
    "groupSize": 2,
    "role": "keep_suggestion",
    "recordType": "inventory",
    "id": "3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d",
    "sku": "TEE-BLK-M",
    "title": "Black cotton tee M",
    "status": "active",
    "quantityAvailable": 3,
    "createdAt": "2026-10-02T08:00:00.000Z"
  }
]
```

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example every morning at 7:00). A weekly run catches duplicates created by imports or bulk edits.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
No. It is read only.

**Does it use a duplicate check built into Crossly?**
No. It compares the records already in your account by SKU and title. Crossly's own per-item duplicate check works on one new title or photo at a time and is not used here.

**Are all groups real duplicates?**
They are likely duplicates. Variants can share a title, so check before you merge or archive.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
