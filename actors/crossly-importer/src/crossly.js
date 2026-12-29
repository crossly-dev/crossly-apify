// The Importer's Crossly calls, on top of the shared client (src/shared/client.js):
//   GET  /v1/me                 getMe           identity + scopes (used to fail fast on a bad token)
//   GET  /v1/inventory?sku=     listInventory   exact-SKU lookup
//   POST /v1/inventory          createInventory create an item (always sent with an Idempotency-Key)
import { createCrosslyClient as createBaseClient, idempotencyKeyFor } from './shared/client.js';

export { CrosslyError, DEFAULT_BASE_URL, canonicalJson, idempotencyKeyFor, parseRetryAfter } from './shared/client.js';

/** Same options as the shared client. */
export function createCrosslyClient(options) {
  const base = createBaseClient(options);
  return {
    getMe: base.getMe,

    /** GET /v1/inventory?sku= (listInventory): the existing, non-archived item with exactly this SKU, or null. */
    async findBySku(sku) {
      const data = await base.get('/v1/inventory', { sku, limit: 25 });
      const rows = Array.isArray(data?.data) ? data.data : [];
      const row = rows.find((r) => r && r.sku === sku && r.status !== 'archived');
      return row ? { id: row.id, status: row.status } : null;
    },

    /**
     * POST /v1/inventory (createInventory). The API answers 201 with the inserted row. The key comes from the
     * item's content alone, so the same item sent by two runs within 24 h is created once.
     */
    async createInventory(body, idempotencyKey = idempotencyKeyFor(body)) {
      const { data, replayed } = await base.write('POST', '/v1/inventory', body, idempotencyKey);
      const id = data?.id ?? data?.data?.id ?? data?.item?.id;
      return { id: id === undefined ? undefined : String(id), replayed, raw: data };
    },
  };
}
