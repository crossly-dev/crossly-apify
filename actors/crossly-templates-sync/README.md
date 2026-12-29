<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Templates Sync for Apify</h1>
<p align="center">Export your Crossly listing templates to a dataset, or create and update templates from dataset rows.</p>

## What is Crossly Templates Sync?

[Crossly](https://crossly.net) is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place. **Templates** are how sellers stop retyping: a listing template pre-fills a title pattern, brand, condition, tags, weight and more, and a description template is a reusable snippet.

**Crossly Templates Sync** moves those templates in and out of Apify. Export them to keep a copy, review them in a spreadsheet or copy them to a second Crossly account. Or write templates as rows and let the Actor create the missing ones and update the ones that changed.

### What can this Actor do?

- **Export** every template (or only listing or only description templates) as one dataset row. Rows are importable as they are.
- **Import** from a dataset (for example an earlier export run) or from a JSON array you paste.
- **Match by name.** A row is matched to a template with the same scope (`listing` or `description`) and name. No match creates a template, a match updates only the fields that differ.
- **Dry run first.** An import reports what it would create or change, with before and after for every field, and changes nothing until you turn **Dry run** off and tick **Confirm changes**.
- **Never delete.** There is no delete in this Actor. Templates that are not in your rows stay as they are.
- **Stay within limits.** At most 25 changes per run by default, and a clear message instead of a failure when an account is at Crossly's limit of 200 templates.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `inventory:read` scope, plus `inventory:write` to import. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Templates Sync** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. To export: leave **Direction** on export and run. To import: set **Direction** to import, give it a **Source dataset** or **Templates**, run once as a dry run, then turn **Dry run** off, tick **Confirm changes** and run again.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Without it an export writes sample rows and an import is checked offline. |
| **Direction** (`direction`) | `export` (default) or `import`. |
| **Export: which templates** (`scope`) | `all` (default), `listing` or `description`. |
| **Import: source dataset** (`datasetId`) | A dataset of template rows, read before the pasted rows. |
| **Import: templates** (`templates`) | A JSON array of templates. Each needs `scope` and `name`. |
| **Update existing templates** (`updateExisting`) | Default on. Off skips rows that match an existing template. |
| **Dry run** / **Confirm changes** | Import only. A change needs Dry run off and Confirm changes ticked. |
| **Maximum changes** (`maxChanges`) | The most templates one import run may create or change (default 25, up to 200). |

The fields a template row can carry are `notes`, `description`, `descriptionVariants`, `title`, `titleVariants`, `brand`, `condition` (`new`, `like_new`, `good`, `fair`, `poor`), `color`, `material`, `size`, `sizeSystem`, `weightOz`, `dimensions`, `categoryPath`, `department`, `gender`, `style`, `pattern`, `itemType`, `tags`, `platformOverrides`, `defaultForCategory`, `isDefault`, `defaultForAll`, `sortOrder` and `extras`. A field you leave out is not touched.

```json
{
  "crosslyToken": "crossly_pat_...",
  "direction": "import",
  "templates": [
    { "scope": "listing", "name": "Denim jackets", "title": "{brand} Denim Jacket {size}", "condition": "good", "tags": ["denim", "jacket"], "weightOz": 28 },
    { "scope": "description", "name": "Smoke-free home", "description": "Comes from a smoke-free, pet-free home. Ships within 2 business days." }
  ],
  "dryRun": false,
  "confirmChanges": true
}
```

## Output

An export writes one row per template; the template itself is in `template`. An import writes one row per attempted change: what, before, after and result.

```json
[
  {
    "action": "export",
    "targetType": "template",
    "targetId": "3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d",
    "label": "Denim jackets",
    "result": "exported",
    "template": { "scope": "listing", "name": "Denim jackets", "title": "{brand} Denim Jacket {size}", "condition": "good", "tags": ["denim", "jacket"], "weightOz": 28 }
  },
  {
    "action": "update_template",
    "targetType": "template",
    "targetId": "3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d",
    "label": "Denim jackets",
    "before": { "weightOz": 28 },
    "after": { "weightOz": 30 },
    "result": "would_change",
    "note": "Dry run: nothing was changed"
  }
]
```

`result` is `exported`, `would_change` (dry run), `changed`, `unchanged`, `skipped` (over the limit) or `failed`. A `SUMMARY` record holds the totals.

## What an import changes

Templates only pre-fill new and edited listings inside Crossly. Creating or changing a template does not change any existing listing and does not publish anything on a marketplace. Be aware that `isDefault`, `defaultForCategory` and `defaultForAll` decide which template new listings start from: changing them changes the starting point of listings you create afterwards.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule. A weekly export gives you a history of your templates in Apify. A scheduled import with **Confirm changes** keeps the templates in Crossly equal to a dataset you maintain.

## How much does it cost?

The Actor itself is free: there is no per-template or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does an export change anything in my Crossly account?**
No. It only reads, and the Dry run setting does not apply to it.

**How are templates matched?**
By scope and name, exactly. Rename a template in your rows and it is a new template.

**Can I copy templates to another Crossly account?**
Yes. Export from the first account, then run an import with the second account's token and the first run's dataset as **Source dataset**.

**What do `isDefault` and `defaultForAll` do on import?**
They are real settings, not labels. A template imported with `defaultForAll: true` becomes the template every new listing starts from, and one with `isDefault: true` and a `defaultForCategory` becomes the default for that category; Crossly clears the flag on the template that held it before. Exported rows carry these flags, so remove them from the rows if you only want a copy.

**What if two rows have the same scope and name?**
The second one fails with a message and the first one is used.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
