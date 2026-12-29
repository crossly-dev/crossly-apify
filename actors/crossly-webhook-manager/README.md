<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Webhook Manager for Apify</h1>
<p align="center">Keep the outbound webhooks of your Crossly account equal to a list you maintain.</p>

## What is Crossly Webhook Manager?

[Crossly](https://crossly.net) is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place. Crossly can call your own systems when something happens (an order is created, a sale is detected, stock changes). Those calls go to **webhooks** you register.

**Crossly Webhook Manager** compares the webhooks in your Crossly account with a list in the Actor input and makes the account match it. It is for developers and teams who keep their integration settings in code or in a spreadsheet and do not want to click through Settings every time an endpoint moves.

### What can this Actor do?

- **Create missing webhooks.** An entry in your list with no matching webhook in the account is created.
- **Fix existing ones.** When the events, name, description or enabled flag differ, only the differing fields are updated.
- **Remove extras, only on request.** Webhooks that are not in the list are reported. They are deleted only when you turn on **Allow deletions**, and never when their URL matches a protected fragment or when they belong to a connected app.
- **Dry run first.** The default run changes nothing and shows what would happen. A change needs **Dry run** off and **Confirm changes** ticked.
- **Keep secrets out of sight.** Webhook URLs often act as secrets, so rows show only the host and a short fingerprint. The signing secret Crossly returns when a webhook is created is never read, stored or logged.
- **Be careful by default.** At most 10 changes per run, every write carries an `Idempotency-Key`, and a failed change does not stop the others.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `webhooks:read` scope, plus `webhooks:write` to apply changes. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Webhook Manager** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Put your list into **Webhooks the account should have**. Each entry is matched to an existing webhook by its `url`.
4. Run it once as a dry run and read the results table.
5. Turn **Dry run** off, tick **Confirm changes** and run again.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Optional only in a dry run, which then checks the list offline. |
| **Webhooks the account should have** (`webhooks`) | JSON array. Each entry: `url` (https), `events` (list of event names), optional `kind` (`json`, `slack`, `discord`, `teams`, `google_chat`, `mattermost`, `basecamp`, `zapier`; default `json`), `name`, `description`, `enabled`. |
| **Never remove URLs containing** (`protectedUrlPatterns`) | Text fragments. A webhook whose URL contains one is never removed. |
| **Dry run** (`dryRun`) | Default on. Reports only. |
| **Confirm changes** (`confirmChanges`) | Must be on, with Dry run off, to change anything. |
| **Maximum changes** (`maxChanges`) | The most changes per run (default 10, up to 200). Creations, updates and removals all count. |
| **Allow deletions** (`allowDelete`) | Default off. Needed to remove webhooks that are not in the list. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "webhooks": [
    { "url": "https://example.com/hooks/crossly-orders", "events": ["order.created", "order.shipped"], "name": "Order alerts" },
    { "url": "https://example.com/hooks/crossly-stock", "events": ["inventory.quantity_changed"] }
  ],
  "protectedUrlPatterns": ["hooks.zapier.com"],
  "dryRun": false,
  "confirmChanges": true,
  "allowDelete": false
}
```

Event names come from Crossly's webhook event list; the Actor checks every name against it and reports an unknown one on that row.

## Output

One row per attempted change in the run's dataset, and a `SUMMARY` record with the totals. `result` is `would_change` (dry run), `changed`, `unchanged`, `skipped` (over the limit, or a removal that is not allowed) or `failed`.

```json
[
  {
    "action": "update_webhook",
    "targetType": "webhook",
    "targetId": "40c8f1c2-ca8e-418a-bca4-29036baa6c73",
    "label": "example.com/…a41c09",
    "before": { "events": ["order.created"] },
    "after": { "events": ["order.created", "order.shipped"] },
    "result": "would_change",
    "note": "Dry run: nothing was changed"
  },
  {
    "action": "create_webhook",
    "targetType": "webhook",
    "label": "example.com/…7be213",
    "before": null,
    "after": { "kind": "json", "events": ["inventory.quantity_changed"], "name": null, "enabled": true },
    "result": "would_change",
    "note": "Dry run: nothing was changed"
  }
]
```

## What a change does

Webhooks only decide where Crossly sends event messages. Changing them does not touch your inventory, listings or orders on any marketplace. Removing a webhook stops its messages at once, so check the dry run before turning on **Allow deletions**. A new signed webhook gets a signing secret that is shown only once by Crossly; this Actor does not keep it, so rotate the secret in Crossly (Settings → API & developers) when you need to read it.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example every night). A scheduled run with **Confirm changes** on pulls the account back to your list whenever somebody edits a webhook by hand. Without **Allow deletions** it only ever adds and corrects.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
Only webhooks, and only on a confirmed run. The default run is a dry run.

**How does it decide that two webhooks are the same?**
By URL. If you change a URL in your list, the old one counts as not in the list and the new one as missing: create the new one first, then remove the old one with **Allow deletions**.

**Can it change the type of a webhook?**
No. The type is fixed when a webhook is created. The row fails with a message; remove the webhook and create it again.

**Will it remove webhooks made by other tools?**
Only if you allow deletions and the URL is not protected. Webhooks that belong to a connected app are never touched. Always read the dry run first.

**Does it support webhooks that need a bot token or custom headers?**
No. Those carry secrets of their own, and this Actor takes no secret other than your Crossly token.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits) · [Webhooks](https://crossly.net/docs/api-webhooks)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
