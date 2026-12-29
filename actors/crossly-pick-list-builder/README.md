<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly Pick List Builder for Apify</h1>
<p align="center">The pick list for orders to ship: item, SKU, bin and quantity, as a dataset and a page you can print.</p>

## What is Crossly Pick List Builder?

[Crossly](https://crossly.net) is a crosslisting platform for resellers: add an item once, list it on the marketplaces you sell on, and keep stock and orders in one place. This Actor builds the pick list for the orders still waiting to ship (or for the order ids you give it): which items to pull, from which bin, and for which order. You get the lines as a dataset, and a printable HTML page grouped by bin with a tick box per item, so you walk the shelves once.

### What can this Actor do?

- Build the list for every order still to ship, for one of your stores, or for a list of order ids (any number, sent 500 at a time).
- Group the items by storage bin and sort the bins naturally (A-9 before A-10), with items that have no bin last.
- Write one dataset row per line: bin, SKU, item, quantity, order number and marketplace.
- Write a printable page to the key-value store (`PICK_LIST.html`) where each item appears once per bin with its total quantity and the orders it is for.
- Keep buyer data out: no buyer name, email, phone number or street address is read into the output, in the dataset or on the page.

## How to use it

1. In Crossly open **Settings → API & developers → Personal Access Tokens** and create a token (it starts with `crossly_pat_`) with the `orders:read` scope. No account yet? [Create a free one](https://crossly.net/register).
2. Open **Crossly Pick List Builder** on Apify and paste the token into **Crossly token** (Apify stores it encrypted). Without a token the Actor writes a sample list and page so you can see the output first.
3. Optional: give **Order ids** or a **Store id** to narrow the list.
4. Start the run, open the **Printable pick list** link in the output tab and print it.

## Input

| Field | What it does |
| --- | --- |
| **Crossly token** (`crosslyToken`) | Your Personal Access Token. Secret. Empty means a demo run. |
| **Order ids** (`orderIds`) | Optional. Only these Crossly orders. Empty means every order still waiting to ship. |
| **Store id** (`storefrontId`) | Optional. Only orders from this one store (a UUID). |
| **Maximum lines** (`maxLines`) | Stop after this many lines, default 5000. 0 means no limit. |

```json
{
  "crosslyToken": "crossly_pat_...",
  "orderIds": ["7c1e5b9a-3d42-4f60-9a1b-2e8d4c6f0a11", "3f4a7d9c-2b8e-4a1f-9c6d-1e2f3a4b5c6d"]
}
```

## Output

One dataset row per pick line, the printable page `PICK_LIST.html`, and a `SUMMARY` record (`lines`, `orders`, `units`, `bins`).

```json
[
  {
    "bin": "A-01",
    "orderId": "7c1e5b9a-3d42-4f60-9a1b-2e8d4c6f0a11",
    "orderNumber": "CR-10482",
    "platform": "ebay",
    "title": "Vintage Levi 501 Jeans 32x30",
    "sku": "LEVI-501-3230",
    "quantity": 1
  }
]
```

## How to schedule it

Save your input as a task, open the task's **Schedules** tab and add a schedule (for example every weekday at 8:30, before you start packing). Leave **Order ids** empty so each run covers what is waiting at that moment. The printable page of the latest run is always at the link in the run's output tab.

## How much does it cost?

The Actor itself is free: there is no per-result or monthly Actor fee. You pay only Apify platform usage (a run is a few seconds of the smallest 256 MB container). Calls count toward your Crossly plan's API rate limit; the Actor waits when it is rate limited.

## FAQ

**Does it change anything in my Crossly account?**
No. It only reads the pick list. It does not mark anything picked, packed or shipped.

**Does it output buyer personal data?**
No. Rows and the page hold the bin, SKU, item, quantity, order number, order id and marketplace. A buyer's name, email, phone number and street address are never output.

**Where does the bin come from?**
From the bin or location you recorded on the item in Crossly. Items with no bin are listed last under "No bin recorded".

**Can I print the page as a PDF?**
Yes: open it in your browser and use Print, then choose Save as PDF.

**Are my token and data safe?**
The token is an Apify secret input, sent only to `https://crossly.net/api` as a bearer token, and never written to logs or output. Create a token with only the scopes you need and revoke it in Crossly at any time.

## Support and links

- [Crossly](https://crossly.net) · [Docs](https://crossly.net/docs) · [API quickstart](https://crossly.net/docs/api-quickstart) · [Errors and idempotency](https://crossly.net/docs/api-errors) · [Rate limits](https://crossly.net/docs/api-rate-limits)
- All Crossly Actors: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify)
- Bugs and ideas: [GitHub issues](https://github.com/crossly-dev/crossly-apify/issues)

Source code: [github.com/crossly-dev/crossly-apify](https://github.com/crossly-dev/crossly-apify) (MIT).
