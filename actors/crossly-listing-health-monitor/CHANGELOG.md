# Changelog

## 1.0.0

- First release of Crossly Listing Health Monitor.
- Lists open listing issues (`GET /v1/listings/issues`) and recently failed publish tasks (`GET /v1/listings/publish-tasks?state=failed&order=failedAt`), each with the reason and the suggested fix.
- Optional notification to a Slack or Discord incoming webhook, or any https endpoint.
- Read only on Crossly. Without a token it writes sample rows.
