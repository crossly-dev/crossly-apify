<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">__TITLE__ for Apify</h1>
<p align="center">SCAFFOLD-TODO one line: what this Actor does for a seller, without naming a marketplace.</p>

## What is __TITLE__?

SCAFFOLD-TODO two short paragraphs. [Crossly](https://crossly.net) is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place. Say what this Actor reads or changes in a Crossly account and who needs that.

### What can this Actor do?

- SCAFFOLD-TODO three to six bullets, each a real capability.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the scopes this Actor needs: SCAFFOLD-TODO name them. No account yet? [Create a free one](https://crossly.net/register).
2. Open **__TITLE__** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. SCAFFOLD-TODO the remaining steps.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. |
| SCAFFOLD-TODO | one row per input field |

```json
{
  "crosslyToken": "crossly_pat_..."
}
```

## Output

SCAFFOLD-TODO what one row is, then a real sample.

```json
[
  { "id": "3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d" }
]
```

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example every morning at 7:00). SCAFFOLD-TODO say what a scheduled run is good for.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
SCAFFOLD-TODO answer plainly: read only, or exactly what it changes and what that pushes to live listings.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
