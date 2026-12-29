# Changelog

## 1.0.0

- First release of Crossly Inventory CSV Importer.
- Creates inventory items from CSV rows (`POST /v1/inventory`), dedupes by SKU (`GET /v1/inventory/sku-exists`), dry run first.
