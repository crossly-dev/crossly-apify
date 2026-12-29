# Changelog

## 1.0.0

- First release of Crossly Sales Report.
- Reads `GET /v1/analytics/summary`, `/v1/analytics/by-platform` and `/v1/analytics/timeseries` for the last N days in a chosen time zone.
- Writes a tidy dataset (summary, per marketplace, per day) and a self-contained `REPORT.html` or `REPORT.md`.
- Read only. Without a token it writes a sample report.
