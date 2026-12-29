# Changelog

## 1.0.0

- First release of Crossly Offers & Messages Monitor.
- Lists open buyer offers (`GET /v1/offers/received`) and conversations waiting for a reply (`GET /v1/inbox?filter=needs_reply`), with how long each has waited, plus the inbox counts (`GET /v1/inbox/counts`).
- Optional notification to a Slack or Discord incoming webhook, or any https endpoint.
- Read only on Crossly. Without a token it writes sample rows.
