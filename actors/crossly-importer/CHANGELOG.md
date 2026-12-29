# Changelog

## 1.1.0

- Dry run is now the default mode. Creating items needs the mode `inventory` and the new **Confirm changes** (`confirmChanges: true`), so a run can never create items by accident.
- Moved to `actors/crossly-importer` and onto the Crossly client shared by every Actor in this repository. The import itself is unchanged.

## 1.0.0

- First release of the Crossly Importer Actor.
- Imports an Apify dataset and/or inline items as Crossly inventory (`POST /v1/inventory`).
- Auto-detects common scraper fields, with a per-field mapping override (field names and dot paths).
- `inventory` and `dryRun` modes; `dryRun` also works offline without a token.
- Skips SKUs already in Crossly (`GET /v1/inventory?sku=`); content-derived `Idempotency-Key` on every create.
- Verifies the token and its scopes up front with `GET /v1/me`.
- Honours `Retry-After` on HTTP 429, retries 5xx and network errors, stops on plan limits.
- One result row per item (`created`, `skipped`, `failed`) plus a `SUMMARY` record.
