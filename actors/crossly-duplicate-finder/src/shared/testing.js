// Source of truth: /shared/testing.js. The copies in actors/*/src/shared are written by scripts/sync-shared.mjs:
// never edit a copy.
//
// Stand-ins for tests: a fetch that answers from a queue or a router, and an `io` that records what a run did.
// Tests never touch the network or Apify.

export const TEST_TOKEN = 'crossly_pat_SECRET_VALUE_123';

const respond = ({ status = 200, body, headers = {} } = {}) =>
  new Response(body === undefined ? '' : JSON.stringify(body), { status, headers });

const record = (url, init = {}) => {
  const u = new URL(String(url));
  return {
    url: String(url),
    method: init.method ?? 'GET',
    path: u.pathname.replace(/^\/api/, ''),
    query: Object.fromEntries(u.searchParams),
    headers: init.headers ?? {},
    body: init.body === undefined ? undefined : JSON.parse(init.body),
    rawBody: init.body,
  };
};

/** Answers from a queue ({ status, body, headers } or an Error to throw) and records every call in `.calls`. */
export function fakeFetch(...answers) {
  const fn = async (url, init) => {
    fn.calls.push(record(url, init));
    const next = answers.shift();
    if (!next) throw new Error('fakeFetch: no more answers');
    if (next instanceof Error) throw next;
    return respond(next);
  };
  fn.calls = [];
  return fn;
}

/** Answers by calling `handler(call)` (call = { method, path, query, headers, body }) and records every call. */
export function routeFetch(handler) {
  const fn = async (url, init) => {
    const call = record(url, init);
    fn.calls.push(call);
    const answer = await handler(call);
    if (answer instanceof Error) throw answer;
    return respond(answer ?? { status: 404, body: { error: { code: 'not_found', message: `no route for ${call.method} ${call.path}` } } });
  };
  fn.calls = [];
  fn.writes = () => fn.calls.filter((c) => c.method !== 'GET');
  return fn;
}

/** A page of a list endpoint, cut from `all` by the call's page and limit. */
export function pageOf(all, call, { totals = true } = {}) {
  const page = Number(call.query.page ?? 1);
  const limit = Number(call.query.limit ?? 25);
  const pagination = { page, limit };
  if (totals) Object.assign(pagination, { total: all.length, totalPages: Math.ceil(all.length / limit) });
  return { body: { data: all.slice((page - 1) * limit, page * limit), pagination } };
}

/** An `io` like the one runActor builds, recording rows, key-value records, status lines and log lines. */
export function fakeIo({ input = {}, fetchImpl, datasets = {} } = {}) {
  const io = {
    input,
    rows: [],
    values: {},
    statuses: [],
    logs: [],
    sleeps: [],
    fetchImpl: fetchImpl ?? (async () => {
      throw new Error('fakeIo: this run was not expected to call the network');
    }),
    sleep: async (ms) => void io.sleeps.push(ms),
    now: () => Date.parse('2026-12-29T12:00:00Z'),
    userAgent: 'crossly-apify/test',
    runScope: 'run-test-1',
    push: async (row) => void io.rows.push(row),
    setValue: async (key, value, options) => {
      io.values[key] = value;
      io.valueOptions = { ...io.valueOptions, [key]: options };
    },
    status: (msg) => void io.statuses.push(String(msg)),
    async *readDataset(id) {
      if (!datasets[id]) throw new Error(`Could not open dataset "${id}"`);
      yield* datasets[id];
    },
  };
  const logger = (level) => (...args) => void io.logs.push(`${level}: ${args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}`);
  io.log = { info: logger('info'), warning: logger('warning'), error: logger('error'), debug: logger('debug') };
  /** Everything a run made visible anywhere: use it to assert a secret never leaks. */
  io.everything = () => JSON.stringify([io.rows, io.values, io.statuses, io.logs]);
  return io;
}
