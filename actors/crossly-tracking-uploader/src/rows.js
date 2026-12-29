// Reading tracking rows from the three places a seller keeps them: pasted JSON, pasted CSV, an Apify dataset.
import { FatalRunError } from './shared/input.js';

const normKey = (k) => String(k).toLowerCase().replace(/[^a-z0-9]/g, '');
const ALIASES = {
  orderId: ['orderid', 'crosslyorderid', 'id', 'order'],
  trackingNumber: ['trackingnumber', 'tracking', 'trackingno', 'trackingcode', 'trackingid'],
  carrier: ['carrier', 'shippingcarrier', 'courier'],
};

/** Splits CSV text into rows of cells. Handles quotes, doubled quotes, commas, semicolons and tabs as separators. */
export function parseCsv(text) {
  const src = String(text ?? '').replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = [',', ';', '\t'].map((s) => [s, firstLine.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i += 1;
      row.push(cell);
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

/** CSV text with a header row -> objects keyed by the header. */
export function csvToObjects(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new FatalRunError('"csv" needs a header row and at least one data row (order id, tracking number, carrier).');
  const header = rows[0].map((h) => h.trim());
  return rows.slice(1).map((cells) => Object.fromEntries(header.map((h, i) => [h, (cells[i] ?? '').trim()])));
}

/** One input row (any column naming) -> { orderId, trackingNumber, carrier, index }. Fields stay as text. */
export function normalizeRow(raw, index) {
  const keys = Object.keys(raw && typeof raw === 'object' ? raw : {});
  const pick = (name) => {
    const key = keys.find((k) => ALIASES[name].includes(normKey(k)));
    const v = key === undefined ? undefined : raw[key];
    return v === undefined || v === null ? '' : String(v).trim();
  };
  return { index, orderId: pick('orderId'), trackingNumber: pick('trackingNumber').replace(/\s+/g, ''), carrier: pick('carrier') };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The reason a row cannot be uploaded, or null. */
export function rowProblem(row) {
  if (!row.orderId) return 'The row has no order id (column "orderId")';
  if (!UUID.test(row.orderId)) return 'The order id must be the Crossly order id (a UUID, the "orderId" of the Orders and sales exporter)';
  if (!row.trackingNumber) return 'The row has no tracking number (column "trackingNumber")';
  if (row.trackingNumber.length > 100) return 'The tracking number is longer than 100 characters';
  if (!row.carrier) return 'The row has no carrier (column "carrier", for example USPS, UPS or FedEx)';
  if (row.carrier.length > 60) return 'The carrier is longer than 60 characters';
  return null;
}
