<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Conversations Exporter for Apify</h1>
<p align="center">Your buyer conversations with message counts and last-message details in one dataset, without message text unless you ask for it.</p>

## What is Crossly Conversations Exporter?

[Crossly](https://crossly.net) is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock, orders and buyer messages in one place. This Actor reads your buyer conversations and writes one dataset row per conversation: marketplace, buyer username, the listing or order it is about, offer status, how many messages each side sent, and when and from whom the last message came.

It only reads. It never sends a message and changes nothing in your account.

### What can this Actor do?

- Counts of messages from the buyer and from you, per conversation, and a "needs reply" flag with the time the buyer has been waiting.
- Last-message time, sender, length, attachment flag and delivery status, without the text.
- Filters: days back or a date, marketplace, listing, username text, only conversations waiting for a reply.
- An explicit switch to add message text, with contact details removed best-effort.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `messages:read` scope (`inbox:read` also works). No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Conversations Exporter** on Apify and paste the token into **Crossly token** (Apify stores it encrypted).
3. Set the date range and any filter, then press **Start**.
4. Read the rows in the **Conversations** view or export the dataset.

## What it never outputs

Buyer personal data stays out. The Actor never outputs a buyer's email address, phone number, postal address, avatar or the conversation's subject. Message text is **off by default**: only the input "Include message text" turns it on. Even then email addresses, phone numbers and street addresses are removed best-effort, which cannot catch everything a buyer might write, so treat a dataset with text as private. A buyer's marketplace username is included.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Leave it empty for a demo run with sample data. |
| **Days back** (`daysBack`) / **Since** (`since`) | Only conversations with activity in that window. |
| **Marketplace** (`platform`) / **Listing id** (`listingId`) / **Search username** (`search`) | Narrow the conversations. |
| **Only conversations waiting for a reply** (`needsReplyOnly`) | Keep only threads where the buyer wrote last. |
| **Count messages** (`countMessages`) | On by default. Adds counts and last-message details. One extra call per conversation. |
| **Include message text** (`includeMessageText`) | Off by default. Adds `lastMessageText` and `messages` to each row. |
| **Messages per row** (`maxMessagesInRow`) | With text on: how many latest messages per row. Default 20. |
| **Maximum messages read per conversation** (`maxMessagesPerConversation`) | Default 500; longer threads are marked `messagesTruncated`. |
| **Maximum rows** (`maxItems`) | Stop after this many conversations. 0 means no limit. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "daysBack": 14,
  "needsReplyOnly": true,
  "includeMessageText": false
}
```

## Output

One row per conversation. With "Include message text" on, each row also has `lastMessageText` and `messages`.

```json
[
  {
    "id": "3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d",
    "platform": "ebay",
    "buyerUsername": "vintage_fan_22",
    "listingId": "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d",
    "orderId": null,
    "status": "open",
    "labels": [],
    "isRead": true,
    "isStarred": false,
    "isHidden": false,
    "hasOffer": true,
    "offerStatus": "pending",
    "offerAmount": "42.00",
    "createdAt": "2026-12-18T09:00:00.000Z",
    "lastMessageAt": "2026-12-20T09:15:00.000Z",
    "firstUnansweredAt": "2026-12-20T09:15:00.000Z",
    "needsReply": true,
    "messageCount": 3,
    "buyerMessageCount": 2,
    "sellerMessageCount": 1,
    "lastMessageSender": "buyer",
    "lastMessageChars": 48,
    "lastMessageHasAttachments": false,
    "lastDeliveryStatus": null,
    "messagesTruncated": false
  }
]
```

A run summary is saved under the key `SUMMARY` in the run's key-value store.

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example every morning at 7:00). A daily run with "Only conversations waiting for a reply" gives you a morning list of buyers to answer; the first `firstUnansweredAt` shows how long each has waited.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds to a few minutes of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
No. It is read only: it never sends or marks a message.

**Why are there no message bodies?**
They are buyer-written text and can hold personal data. You get counts and last-message metadata by default; turn on "Include message text" if you need the words.

**Is the text really free of personal data?**
Emails, phone numbers and street addresses are removed best-effort. A name or an address written in an unusual way can slip through, so keep a dataset with text private.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
