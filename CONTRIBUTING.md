# Adding an Actor

This repository is built so that many people (and agents) can add Actors at the same time without touching each
other's files. One Actor is one folder under `actors/`. Nothing lists the Actors by hand: CI, the publish workflow
and the generated tables all discover the folders.

## The short version

```bash
git pull --rebase origin main
npm install                                   # once, at the repo root (Node 22)
npm run new -- crossly-returns-exporter       # a read-only Actor
npm run new -- crossly-tracking-sync --write  # an Actor that changes data in Crossly
# ...write it (see below)...
npm run gen                                   # refresh the tables in STORE.md and README.md
npm run check && npm test && npm run smoke && npm run validate
git add actors/crossly-returns-exporter STORE.md README.md
git commit -m "Add Crossly Returns Exporter"
git pull --rebase origin main                 # see "When a rebase conflicts"
git push origin main
```

Commit **only** your Actor's folder plus `STORE.md` and `README.md`. Do not edit another Actor, `shared/`,
`scripts/` or the workflows in the same commit as a new Actor (see "Changing shared code").

## What a folder holds

```
actors/crossly-returns-exporter/
  .actor/actor.json            name (= folder name), title, description, version, memory (256 / 256 / 1024)
  .actor/input_schema.json     input fields; crosslyToken is a secret and is never required
  .actor/dataset_schema.json   every field of an output row, and at least one table view
  .actor/output_schema.json    links to the dataset view and the SUMMARY record
  src/main.js                  four lines: hands run() to the shared runtime
  src/run.js                   the logic. All I/O comes in through `io`, so it is tested without Apify
  src/shared/                  a COPY of /shared. Never edit it. `npm run sync` writes it
  test/*.test.js               node --test, stand-in fetch only
  README.md                    the Store page
  store-listing.json           title, seoTitle, seoDescription, description, categories (sent to Apify as is)
  CHANGELOG.md, Dockerfile, package.json, .actorignore
```

`package.json` carries `"crossly": { "mode": "read" }` or `{ "mode": "write" }`. The check uses it.

Why a copy of `/shared` in every Actor: `apify push` uploads only the Actor's own folder, and the Docker build can
see nothing outside it, so each folder must be complete on its own. The copies are byte-identical and CI fails when
one drifts.

## Rules for the code

1. **Only the Crossly API and Apify storage.** No scraping of any marketplace or other site. No secret other than
   the user's Crossly token, plus an optional notification URL the user supplies. All HTTP goes through
   `src/shared/client.js` (or `src/shared/notify.js` for the notification URL); a direct `fetch(` fails the check.
2. **Only operations that exist.** Before using an endpoint, find it in `https://crossly.net/openapi/seller.json`
   (about 15 MB: download it once and query it with a script) and read its parameters and response there. Do not
   guess shapes. List the operations (method, path, operationId) in the comment at the top of `src/run.js`.
3. **Lists.** `client.paginate(path, { query, maxItems })` walks `page` / `limit` lists (limit is capped at 100,
   some lists have no totals: the helper handles both). `client.paginateCursor` walks `meta.nextCursor` lists.
4. **The first run needs no token and succeeds.** Apify requires one successful run before publishing, and the
   Console starts it with the prefilled input. A read Actor without a token calls `runDemo(io, DEMO_ROWS)` and
   writes sample rows shaped like real output. A write Actor without a token does an offline dry run on its
   prefilled rows. `npm run smoke` proves it.
5. **Writes go through the rails in `src/shared/writes.js`.** Read the options with `readWriteOptions(input)` and
   apply with `applyChanges(...)`. That gives every write Actor the same behaviour:
   - dry run is the default (`dryRun: true`);
   - a write needs `dryRun: false` **and** `confirmChanges: true`;
   - every write carries an `Idempotency-Key` (the client refuses a write without one);
   - one output row per attempted change: `action`, `targetType`, `targetId`, `label`, `before`, `after`, `result`
     (`changed`, `would_change`, `unchanged`, `skipped`, `failed`), `error`, `note`;
   - at most `maxChanges` changes per run (default 25 or lower, never above 100 by default);
   - anything that deletes, archives, ends or cancels is marked `destructive: true` and runs only with
     `allowDelete: true`.
   Say in the README, plainly, what each write pushes to live marketplace listings.
6. **Never log a secret.** Not the token, not the notification URL, not an Authorization header. Result rows and
   errors must not contain them either. Each Actor has a test that asserts `io.everything()` does not contain the
   token.
7. **Small files, no heavy dependencies.** `apify` and at most two small packages. Source files stay under 450
   lines.

## Rules for the public text

They apply to the title, SEO title, SEO description and description (`store-listing.json`, `actor.json`), to
input field titles, and to the README outside code blocks. `npm run check` enforces them.

- **No marketplace names.** Say "the marketplaces you sell on". A marketplace id may appear only as a data value
  inside a code example (`"platform": "ebay"`).
- **No claim of partnership** with any marketplace or with Apify.
- **Never describe how Crossly connects to a marketplace.**
- Lengths: title up to 50, `seoTitle` 40-50, `seoDescription` 140-156, `description` up to 300 characters.
  `actor.json` title and description must equal the ones in `store-listing.json`.
- `categories`: 1 to 3 Apify category keys (`ECOMMERCE`, `INTEGRATIONS`, `AUTOMATION`, `BUSINESS`,
  `DEVELOPER_TOOLS`, ...; the full list is in `scripts/lib.mjs`).
- The README needs: what it does, how to use it, `## Input`, `## Output` with a sample, how to schedule it, a cost
  section (no Actor fee), `## FAQ`. Copy the tone of `actors/crossly-importer/README.md`.

## Tests every Actor needs

With `fakeIo` and `routeFetch` / `fakeFetch` from `src/shared/testing.js` (never the network):

- the run without a token (demo rows or offline dry run) calls nothing;
- pagination: more than one page is read, and `maxItems` stops it;
- bad input is refused with a message that names the field;
- the token appears nowhere in rows, records, status or logs;
- for a write Actor: a dry run sends no write; an unconfirmed live run is refused; a confirmed run sends each
  write once with an `Idempotency-Key`; the cap holds; a failed write is reported and the run goes on.

Retries on 429 and 5xx, `Retry-After`, the rate-limit bucket and idempotent replays are tested once, in
`shared/test/`, and need no repeat per Actor.

## The checks

| Command | What it proves |
| --- | --- |
| `npm run check` | `src/shared` copies match `/shared`; every Actor has its files, valid JSON, a secret token field, listing text within the limits and the wording rules, unique names and titles; the write rails for write Actors; no leftover `SCAFFOLD-TODO`; the generated tables are current |
| `npm test` | every unit test in `shared/test` and `actors/*/test` |
| `npm run smoke` | each Actor's prefilled first run exits 0 and writes at least one row |
| `npm run validate` | Apify's own `validate-schema` for each Actor |

CI runs all four on every push, plus a scaffold probe.

## When a rebase conflicts

Your Actor's folder cannot conflict with someone else's. Only the generated tables can:

```bash
npm run gen      # rewrites the whole table block, conflict markers included
git add STORE.md README.md && git rebase --continue
```

`.gitattributes` already merges those two files line by line, so most of the time there is no conflict and
`npm run gen` only puts the rows back in order. Run `npm run gen && npm run check` after every rebase, and commit
the result if it changed anything.

## Changing shared code

`shared/` is used by every Actor, so a change there changes every Actor's folder and the publish workflow rebuilds
all of them. Keep it rare and in its own commit:

1. Edit `shared/*.js` and its tests in `shared/test/`. Additions are safe; do not change the behaviour of an
   existing export without checking every Actor that uses it.
2. `npm run sync`, then the four checks.
3. Commit `shared/` and all `actors/*/src/shared/` copies together, with nothing else.

## Publishing

You do not publish. A push to `main` runs "Publish to Apify" for the Actors whose folder changed (when the
`APIFY_TOKEN` secret is set): `apify push` from the Actor's folder, then the listing text. Making an Actor public is
a manual step for the account owner, described in [STORE.md](STORE.md).
