// __TITLE__. SCAFFOLD-TODO say what it reads.
// Crossly operations used (each one must exist in https://crossly.net/openapi/seller.json):
//   GET /v1/me          getMe          token and scope check
//   GET /v1/inventory   listInventory  SCAFFOLD-TODO replace with the operations this Actor really uses
import { checkToken, readInt, readToken } from './shared/input.js';
import { clientFor, runDemo } from './shared/runtime.js';

// What a run without a token writes: rows shaped exactly like real output, so the Store page shows a sample.
export const DEMO_ROWS = [
  { id: 'demo-0001', title: 'Demo item (sample data, not from your account)' },
];

export function readOptions(input) {
  return {
    token: readToken(input),
    maxItems: readInt(input, 'maxItems', { fallback: 1000, min: 0 }),
  };
}

/** One API row -> one dataset row. Keep every row the same shape (null, not missing). */
export const toRow = (item) => ({ id: item.id, title: item.defaultTitle ?? null });

export async function run(io) {
  const options = readOptions(io.input);
  if (!options.token) return runDemo(io, DEMO_ROWS, 'rows');

  const client = clientFor(io, options.token);
  await checkToken(client, { allOf: ['inventory:read'] });

  let count = 0;
  for await (const item of client.paginate('/v1/inventory', { maxItems: options.maxItems })) {
    await io.push(toRow(item));
    count += 1;
    if (count % 500 === 0) io.status(`Read ${count} rows...`);
  }
  await io.setValue('SUMMARY', { rows: count });
  return { message: `Exported ${count} row(s).` };
}
