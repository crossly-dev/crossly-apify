<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Sales Report for Apify</h1>
<p align="center">A weekly or monthly sales report from your Crossly account, as a page and as data.</p>
<p align="center">
  <a href="https://crossly.net"><img src="https://raw.githubusercontent.com/crossly-dev/.github/main/badges/official-integration.svg" alt="Official Crossly integration" height="28"></a><br>
  <a href="https://github.com/crossly-dev/crossly-apify/actions/workflows/ci.yml"><img src="https://github.com/crossly-dev/crossly-apify/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/crossly-dev/crossly-apify/blob/main/LICENSE"><img src="https://img.shields.io/github/license/crossly-dev/crossly-apify" alt="License"></a>
</p>
<p align="center">
  <a href="https://crossly.net/docs">Docs</a> ·
  <a href="https://crossly.net/docs/api-quickstart">API quickstart</a> ·
  <a href="https://crossly.net/register">Free account</a> ·
  <a href="https://github.com/crossly-dev/crossly-apify">All Crossly Actors</a>
</p>

## What is Crossly Sales Report?

**Crossly Sales Report** reads the analytics of your [Crossly](https://crossly.net) account and turns them into a report for the last N days. Crossly is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place.

One run gives you two things: a **ready-to-read report** (an HTML page or Markdown) with the headline numbers, the split by marketplace and a day-by-day table, and the **same numbers as a tidy dataset** for a spreadsheet or dashboard.

### What can this Actor do?

- **Headline numbers.** Sales, units sold, net sales, fees and net profit for the period.
- **By marketplace.** The same numbers for each marketplace you sold on, with its share of net sales.
- **By day.** A zero-filled row per calendar day, in your time zone.
- **A report you can forward.** A self-contained HTML page (no scripts, no external files) or Markdown.
- **Run itself.** Schedule it weekly or monthly.
- **Stay read only.** It never changes anything in Crossly.

## How to get a sales report

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `analytics:read` scope. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Sales Report** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Set **Days** (7 for a week, 30 for a month) and your **Time zone**, then press **Start**.
4. Open the **Output** tab: **Report (HTML)** is the page, **Report rows** is the data.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token with `analytics:read`. Secret. Empty = sample report. |
| **Days** (`days`) | Calendar days back, today included. Default `30`, at most `365`. |
| **Time zone** (`timeZone`) | IANA zone for day boundaries. Default `UTC`. |
| **Report format** (`reportFormat`) | `html` (default) or `markdown`. |
| **Report title** (`reportTitle`) | The report's heading. Default `Sales report`. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "days": 7,
  "timeZone": "America/New_York",
  "reportTitle": "Weekly sales"
}
```

## Output

**The report** is the record `REPORT.html` (or `REPORT.md`) in the run's key-value store. Its link is on the run's Output tab, and is stable for a task's last run:

```
https://api.apify.com/v2/actor-tasks/<TASK_ID>/runs/last/key-value-store/records/REPORT.html?token=<APIFY_TOKEN>
```

**The dataset** holds one `summary` row, one `marketplace` row per marketplace, and one `day` row per day:

```json
[
  { "section": "summary", "label": "Last 7 days", "salesCount": 18, "unitsSold": 19, "revenue": 693, "netSales": 603, "fees": 90, "netProfit": 342, "share": null, "pendingDetails": 0 },
  { "section": "marketplace", "label": "ebay", "salesCount": 11, "unitsSold": null, "revenue": 415.8, "netSales": 361.8, "fees": 57.6, "netProfit": 205.2, "share": 0.6, "pendingDetails": 0 },
  { "section": "marketplace", "label": "depop", "salesCount": 7, "unitsSold": null, "revenue": 277.2, "netSales": 241.2, "fees": 32.4, "netProfit": 136.8, "share": 0.4, "pendingDetails": 0 },
  { "section": "day", "label": "2026-12-22", "salesCount": 3, "unitsSold": null, "revenue": 115.5, "netSales": 100.5, "fees": null, "netProfit": 57, "share": null, "pendingDetails": null }
]
```

A `SUMMARY` record repeats the headline numbers as JSON, handy for a webhook or a chat message.

Amounts are plain numbers in your account's currency. `share` is a marketplace's part of net sales, from 0 to 1. Every number is Crossly's own: this Actor does not recalculate profit, it presents what Crossly's analytics report.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule: every Monday at 8:00 with **Days** `7`, or on the 1st of each month with **Days** `30`. To have the report sent to you, add an Apify integration to the task (email, Slack, Make, Zapier, n8n) that fires when the run succeeds and links to the `REPORT.html` record.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Its calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited instead of failing.

## FAQ

**Does it change anything in my Crossly account?**
No. It reads three analytics endpoints and needs only `analytics:read`.

**Why do my numbers differ from a marketplace's own dashboard?**
The report shows what Crossly has recorded. A sale whose details have not loaded yet is counted as a sale but its money is not in the totals; the report tells you how many such sales there are. Time zone matters too: set **Time zone** to yours.

**Can I report on an exact month?**
The report covers the last N days up to today. Run it on the 1st with the number of days of the month that just ended, or use the Crossly Orders & Sales Exporter with exact From and To dates.

**Can I get the report per marketplace only?**
The by-marketplace section is always included. In the dataset, filter on `section` = `marketplace`.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes this Actor needs and revoke it in Crossly at any time.

**What does a run without a token do?**
It writes a sample report and sample rows, clearly marked as sample data, so you can see the output. Nothing is read from Crossly.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
