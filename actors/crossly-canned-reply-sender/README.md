<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Canned Reply Sender for Apify</h1>
<p align="center">Send one of your saved replies, or a text you give, to every buyer conversation that matches a filter, with a dry run first and a low cap.</p>

## What is Crossly Canned Reply Sender?

[Crossly](https://crossly.net) is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock, orders and buyer messages in one place. This Actor takes one saved reply from your Crossly inbox (or a text you type) and sends it to the conversations that match your filter, for example every buyer waiting for an answer about a shipping delay.

**In a live run the buyer receives the message,** on the marketplace the conversation is on, and it cannot be recalled by this Actor. A dry run (the default) only lists what would be sent, to whom and with which words.

### What can this Actor do?

- Use a saved reply by name or id, or give a text. `{{buyer}}` becomes the buyer's username.
- Filter by marketplace, listing, username text and date, and by default only conversations still waiting for your reply.
- A low cap per run (5 by default, 25 at most), one result row per conversation and an idempotency key on every send, so a retry never sends the same message twice.
- A conversation that cannot take a reply is reported in its row and the run goes on. Delivery to the marketplace happens in the background after Crossly accepts the message.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `inbox:read` and `messages:write` scopes (`inbox:write` also works for sending). No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Canned Reply Sender** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Choose the saved reply (or type the text) and the filter.
4. Press **Start** with Dry run on. Read the rows: each shows the conversation and the exact message the buyer would get.
5. When you are happy, run again with **Dry run** off and **Confirm changes** ticked. Raise **Maximum messages** only as far as you need.

## What it never outputs

Buyer personal data is never read into the output. There is no buyer email address, phone number or postal address in a row, and incoming message text is not read at all. A row has the buyer's marketplace username, the marketplace and the message you are sending.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Leave it empty for a demo run with sample data. |
| **Saved reply name** (`cannedResponseName`) / **Saved reply id** (`cannedResponseId`) | The reply to send, from your Crossly inbox. |
| **Text** (`text`) | A message to send instead. `{{buyer}}` is replaced with the username. |
| **Marketplace**, **Listing id**, **Search username**, **Days back**, **Since** | Narrow which conversations get the message. |
| **Only conversations waiting for a reply** (`onlyUnanswered`) | On by default. |
| **Maximum conversations to read** (`maxConversationsToScan`) | Default 200. |
| **Dry run** (`dryRun`) | On by default: the run reports what would happen and changes nothing. |
| **Confirm changes** (`confirmChanges`) | Tick it, with Dry run off, to act on your account. A run with Dry run off and no confirmation stops without doing anything. |
| **Maximum messages** (`maxChanges`) | Cap per run. Default 5, at most 25. Further conversations are reported as skipped. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "cannedResponseName": "Shipping delay",
  "platform": "ebay",
  "onlyUnanswered": true,
  "dryRun": true,
  "confirmChanges": false,
  "maxChanges": 5
}
```

## Output

One row per attempted change: `action`, `targetType`, `targetId`, `label`, `before`, `after`, `result` (`changed`, `would_change`, `unchanged`, `skipped` or `failed`), `error` and `note`. `after.message` is the exact text the buyer gets; in a live run `after.deliveryStatus` is what Crossly reported.

```json
[
  {
    "action": "send_reply",
    "targetType": "conversation",
    "targetId": "3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d",
    "label": "vintage_fan_22 (ebay)",
    "before": {
      "lastMessageAt": "2026-12-20T09:15:00.000Z",
      "waitingForReply": true
    },
    "after": {
      "message": "Hi vintage_fan_22, your item ships tomorrow."
    },
    "result": "would_change",
    "note": "Dry run: the buyer receives this message only in a live run"
  }
]
```

A run summary is saved under the key `SUMMARY` in the run's key-value store.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example every morning at 7:00). Schedule it only with a narrow filter and a low cap, for example a daily run for one listing. Each live run messages the matching conversations again unless "Only conversations waiting for a reply" is on, so keep it on.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
Only with Dry run off and Confirm changes ticked. Then it sends the message to each matching conversation. **The buyer receives it** on the marketplace, and a sent message cannot be unsent by this Actor.

**Can it message the same buyer twice?**
Not within a run: each send carries an idempotency key. A later run reads the conversations again; with "Only conversations waiting for a reply" on, a conversation you already answered is skipped.

**Why was a conversation marked failed?**
The marketplace thread cannot take a reply (for example a no-reply sender). The reason is in the row. The Actor does not wait for delivery: Crossly accepts the message, puts it in the thread as `sending` and delivers it in the background, so `after.deliveryStatus` is normally `sending`. A message the marketplace refuses later shows as failed in your Crossly inbox, not in this run.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
