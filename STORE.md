# Apify Store listing: Crossly Importer

Everything to paste into Apify (or send through the API) when publishing. Limits come from Apify's docs:
[Actor description & SEO description](https://docs.apify.com/academy/build-and-publish/apify-store/actor-description),
[Publish](https://docs.apify.com/platform/actors/publishing/publish),
[Listing requirements](https://docs.apify.com/platform/actors/publishing/listing),
[Update Actor API](https://docs.apify.com/api/v2/actor-put).

## Listing copy

| Field | Value | Limit |
| --- | --- | --- |
| Actor name (unique name) | `crossly-importer` | lowercase letters, numbers, hyphens |
| Title | `Crossly Importer` | 40-50 chars recommended for name |
| SEO title (`seoTitle`) | `Crossly Importer: Dataset to Resale Inventory` (45) | 40-50 chars |
| SEO description (`seoDescription`) | `Import any Apify dataset into Crossly inventory, ready to list on the marketplaces you sell on. Map fields, skip duplicate SKUs, dry-run first. Free Actor.` (155) | 140-156 chars |
| Description (`description`) | `Turn any Apify dataset or list of items into Crossly inventory: map fields, skip SKUs you already have, and re-run safely without duplicates. No Actor fee, you pay only Apify platform usage.` (190) | 300 chars |
| Categories (`categories`) | `ECOMMERCE`, `INTEGRATIONS`, `AUTOMATION` | keys of Apify's `ACTOR_CATEGORIES` ("E-commerce", "Integrations", "Automation") |
| Logo | https://crossly.net/logo.png (download it, upload as a square PNG) | |
| Permission level | `LIMITED_PERMISSIONS` (the Actor reads only the dataset the user selects) | |
| Source code | Public: https://github.com/crossly-dev/crossly-apify (untick "Hide source files" under Display information) | |

## Pricing: free

The Actor charges no fee of its own. Apify's current Store has two pricing models, pay per event and pay per usage
([monetization overview](https://docs.apify.com/platform/actors/monetize)). A free Actor is pay per usage with no
event prices defined: the user pays only Apify platform usage, the developer earns nothing, and Apify charges the
developer nothing. Do not add pay-per-event prices. If Console's Monetization section insists on a choice, pick the
free / pay-per-usage option.

## Publication checklist

The Apify account and token are yours to create. After that:

1. **Account.** Sign up at https://console.apify.com and accept the
   [Store Publishing Terms and Conditions](https://docs.apify.com/legal/store-publishing-terms-and-conditions).
2. **API token.** Console > Settings > API & Integrations > Create a new token. Keep it secret.
3. **First push**, either way:
   - GitHub: repo Settings > Secrets and variables > Actions > new secret `APIFY_TOKEN`, then push a tag
     (`git tag v1.0.0 && git push origin v1.0.0`) or run the "Publish to Apify" workflow by hand. It runs the tests,
     validates the schemas and runs `apify push`.
   - Local: `npm i -g apify-cli && apify login --token <token> && apify push`.

   `apify push` creates the Actor `crossly-importer` from `.actor/actor.json` and builds it with tag `latest`.
   (Alternatively create the Actor in Console from the Git URL `https://github.com/crossly-dev/crossly-apify` and
   Apify rebuilds on every push: [source types](https://docs.apify.com/platform/actors/development/deployment/source-types).)
4. **Wait for the build to succeed**, then do one run with the prefilled input. It is a dry run without a token, so it
   needs no Crossly account. Publishing requires at least one build and one run.
5. **Sample output.** The first run's dataset is picked up automatically as the sample output; confirm it in
   Publishing > Sample output.
6. **Make it public** (replace `USERNAME` with your Apify username, or use the Actor id):

   ```bash
   curl -X PUT "https://api.apify.com/v2/acts/USERNAME~crossly-importer" \
     -H "Authorization: Bearer $APIFY_TOKEN" -H "Content-Type: application/json" \
     -d '{
       "isPublic": true,
       "title": "Crossly Importer",
       "seoTitle": "Crossly Importer: Dataset to Resale Inventory",
       "seoDescription": "Import any Apify dataset into Crossly inventory, ready to list on the marketplaces you sell on. Map fields, skip duplicate SKUs, dry-run first. Free Actor.",
       "description": "Turn any Apify dataset or list of items into Crossly inventory: map fields, skip SKUs you already have, and re-run safely without duplicates. No Actor fee, you pay only Apify platform usage.",
       "categories": ["ECOMMERCE", "INTEGRATIONS", "AUTOMATION"],
       "actorPermissionLevel": "LIMITED_PERMISSIONS"
     }'
   ```

   The API requires `title` and `categories` when setting `isPublic: true`. Console's Publishing tab may also want the
   logo, a Monetization choice and the sample output marked complete first; if the call is refused, finish the
   sections the error names and repeat it (or use the "Publish on Store" button).
7. **Listing checks** (README present and not a template, input schema, output schema, custom name) run after
   publishing and can take up to 3 business days; see Publishing > "See what to fix" if it shows Not listed. They read
   the default build, so rebuild after fixes.
8. **Verify:** open `https://apify.com/USERNAME/crossly-importer` in a private window, or `GET /v2/acts/{id}` and
   check `isPublic: true`.
9. **Later releases:** bump `version` in `.actor/actor.json` and `package.json`, add a CHANGELOG entry, tag `vX.Y.Z`.
   Updating an already public Actor does not count toward the publishing limits (5 new Actors per day / month).
