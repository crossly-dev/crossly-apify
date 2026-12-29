<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Import Runner for Apify</h1>
<p align="center">Start an import of your existing listings into Crossly and follow it to the end.</p>

## What is Crossly Import Runner?

[Crossly](https://crossly.net) is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place. When you start with Crossly you usually already have listings on a marketplace. Crossly can **import** them, so you do not retype anything.

**Crossly Import Runner** starts that import through the Crossly API and then follows the job until it ends, so a scheduled run, a script or a chain of Actors knows when it is done and how it went.

### What does an import create?

An import reads the listings that are already live on the marketplace you name and creates, in your Crossly account:

- **inventory items** for them, and
- **listing records** that mirror the listings you already have there.

Items and listings that match something Crossly already has (by SKU or by the marketplace's own listing id) are merged instead of duplicated, so running it again is safe. The import **publishes, edits and delists nothing** on the marketplace. It uses your Crossly plan's monthly allowance for new items.

### What can this Actor do?

- **Dry run by default.** It shows the latest import of each marketplace and whether one is already running, and starts nothing. Starting needs **Dry run** off and **Confirm changes** ticked.
- **Follow to the end.** It polls the job and reports found, imported, skipped and failed counts, or the reason it failed.
- **Join a running import.** Crossly allows one import per marketplace at a time: a second start joins the running one.
- **Pick country sites.** For a marketplace with several country sites you can choose which to import.
- **Follow a job later.** If a long import outlasts the wait, run the Actor again with its job id.

## How to use it

1. Connect the marketplace in Crossly first. Then open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `inventory:read` and `inventory:write` scopes. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Import Runner** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Put the marketplace id in **Marketplaces to import from** and run once as a dry run.
4. Turn **Dry run** off, tick **Confirm changes** and run again.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Optional only in a dry run, which then runs offline. |
| **Marketplaces to import from** (`platforms`) | Marketplace ids as Crossly shows them, lowercase. Up to 5, one after another. |
| **Country sites (optional)** (`sites`) | Site ids such as `EBAY_GB`, only with exactly one marketplace. Empty means every site. |
| **Follow an existing import** (`jobId`) | Follow a job instead of starting one. Read-only. |
| **Wait up to (minutes)** (`waitMinutes`) | How long to follow the job. Default 30, `0` = start and do not wait. The import keeps running either way. |
| **Dry run** / **Confirm changes** | A start needs Dry run off and Confirm changes ticked. |
| **Maximum imports** (`maxChanges`) | The most imports one run may start. Default 1, up to 5. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "platforms": ["ebay"],
  "waitMinutes": 30,
  "dryRun": false,
  "confirmChanges": true
}
```

## Output

One row per import, and a `SUMMARY` record. `result` is `would_change` (dry run), `changed` (the import was started; the note says how it ended), `skipped` (over the limit), `unchanged` (a followed job) or `failed` (the job failed, was cancelled or could not start).

```json
[
  {
    "action": "start_import",
    "targetType": "import_job",
    "label": "ebay",
    "before": { "jobId": "0b1c...", "status": "completed", "total": 212, "imported": 205, "skipped": 7, "errors": 0 },
    "after": { "jobId": "7d2e...", "status": "completed", "total": 214, "imported": 9, "skipped": 205, "errors": 0 },
    "result": "changed",
    "note": "Job 7d2e... completed: 9 imported, 205 skipped, 0 with errors, of 214 found"
  }
]
```

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule, for example every night, to bring in listings you create on the marketplace directly. Because matching items are merged, a repeat import mostly reports skipped listings.

## How much does it cost?

The Actor itself is free: there is no per-listing or monthly Actor fee. You pay only Apify platform usage: following a long import keeps the smallest 256 MB container running while it waits, so a short **Wait up to** keeps cost down (use `0` and a later follow run for very large stores). The import itself counts against your Crossly plan's monthly item allowance and API limits.

## FAQ

**Does it change my listings on the marketplace?**
No. It only reads what is there and creates records in Crossly.

**What if the import is already running?**
Starting again joins the running job and returns its id.

**What if it says "still running" at the end of the wait?**
The import continues in Crossly. Run the Actor again with that job id in **Follow an existing import**.

**Can it delete or undo an import?**
No. This Actor never deletes anything.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
