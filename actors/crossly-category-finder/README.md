<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Category Finder for Apify</h1>
<p align="center">Find the matching Crossly category and its required item specifics for every title in a dataset.</p>

## What is Crossly Category Finder?

[Crossly](https://crossly.net) is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place. A listing needs a category, and each category has **item specifics** (color, size, department and so on), some of them required. Picking the right category by hand for hundreds of items is slow.

**Crossly Category Finder** takes rows that have a title (and optionally a brand) and looks up, for each one, the best matching Crossly category and the item specifics that category requires. It is read-only: it only calls Crossly's category search and item specifics operations.

### What can this Actor do?

- **Match titles to categories.** It searches Crossly's categories with the words that name the item, scores each candidate against the whole title (including a women's or men's department) and picks the best one.
- **Say how sure it is.** Every row has a `confidence` of `high`, `medium` or `low`, the score behind it and the runner-up categories, so you can review only the doubtful ones.
- **List the required item specifics.** For the best category you get each required specific with the marketplaces that require it, whether one or several values are allowed, whether any text is accepted, and a few sample values.
- **Work on any rows.** Read a dataset (a scraper output, a Crossly export) or paste a JSON array; pick which fields hold the title and brand.
- **Stay light on the API.** Searches and item specifics are cached across rows of a run, so a dataset of similar items costs few calls.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `listings:read` scope. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Category Finder** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Choose a **Source dataset** or paste **Items**, and set **Title field** and **Brand field** if your rows use other names.
4. Run it. Without a token the Actor writes two sample rows.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Leave it empty for a demo run. |
| **Source dataset** (`datasetId`) | The dataset whose rows have a title. |
| **Items** (`items`) | A JSON array of objects, instead of or in addition to a dataset (dataset first). |
| **Title field** (`titleField`) | Field with the title. Dot paths work (`product.name`). If empty in a row, `title`, `name` and `defaultTitle` are tried. |
| **Brand field** (`brandField`) | Field with the brand. The brand is left out of the search words. |
| **Look up required item specifics** (`includeItemSpecifics`) | Default on. |
| **Alternative categories** (`alternatives`) | Runner-ups to list per row, 0 to 5. Default 2. |
| **Maximum rows** (`maxItems`) | Stop after this many rows. Default 100, `0` = no limit. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "items": [
    { "title": "Patagonia Better Sweater Fleece Jacket, Women's M, Navy", "brand": "Patagonia" },
    { "title": "Levi's 501 Original Fit Jeans 32x32", "brand": "Levi's" }
  ],
  "alternatives": 2
}
```

## Output

One row per input row, in the same order, and a `SUMMARY` record with the counts.

```json
[
  {
    "index": 0,
    "title": "Patagonia Better Sweater Fleece Jacket, Women's M, Navy",
    "brand": "Patagonia",
    "status": "matched",
    "categoryId": "mercari:176",
    "categoryPath": "Women > Sweaters > Sweatercoat",
    "confidence": "medium",
    "score": 7,
    "alternatives": [{ "id": "mercari:1424", "path": "Handmade > Knitting > Sweater", "score": 4 }],
    "requiredSpecifics": [
      { "name": "Color", "key": "color", "requiredOn": ["eBay"], "cardinality": "SINGLE", "freeText": false, "sampleValues": ["Black", "Blue", "Navy"] }
    ],
    "optionalSpecificCount": 12,
    "error": null
  }
]
```

`status` is `matched`, `no_match` (nothing in Crossly's categories fits the title) or `failed` (no title in the row, or Crossly refused the call; the reason is in `error`). `categoryId` is the value a listing takes as its category.

## How accurate is it?

The match is a text match between your title and Crossly's category names and paths. It is good at ordinary items with a clear noun in the title ("fleece jacket", "straight leg jeans") and weaker for titles that are mostly model names. That is why every row carries a confidence and the runner-ups: treat `high` as ready to use, and look at `medium` and `low` yourself.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule. A typical setup chains it after a product scraper or an export, with a webhook or schedule that passes the new dataset id as **Source dataset**.

## How much does it cost?

The Actor itself is free: there is no per-row or monthly Actor fee. You pay only Apify platform usage (a run is seconds to a few minutes of the smallest 256 MB container). Each row makes up to six category searches and one item-specifics call, fewer when results are cached. Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
No. It only reads categories.

**Does it create or change listings?**
No. It only tells you which category and item specifics to use. Put the `categoryId` into your listing yourself or with another tool.

**Why is a required item specific listed with sample values only?**
The category can have hundreds of allowed values. The Actor lists the first few so rows stay small; free-text specifics accept any text.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
