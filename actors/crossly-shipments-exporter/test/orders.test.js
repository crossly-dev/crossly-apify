import assert from 'node:assert/strict';
import { test } from 'node:test';
import { orderRow, scrub, shipTo } from '../src/orders.js';

test('an order row keeps city, region and country and drops every other buyer field', () => {
  const order = {
    id: 'o1', platform: 'ebay', status: 'needs_fulfillment', quantity: 1, buyerEmail: 'jo@example.com',
    buyerUsername: 'jo_buyer', buyerAddress: { name: 'Jo Doe', line1: '1 Main St', city: 'Austin', state: 'TX', zip: '78701', country: 'US', phone: '555-0100' },
  };
  const row = orderRow(order);
  assert.deepEqual([row.shipToCity, row.shipToRegion, row.shipToCountry], ['Austin', 'TX', 'US']);
  const text = JSON.stringify(row);
  for (const secret of ['jo@example.com', 'jo_buyer', 'Jo Doe', '1 Main St', '78701', '555-0100']) assert.equal(text.includes(secret), false, secret);
  assert.deepEqual(shipTo({}), { shipToCity: null, shipToRegion: null, shipToCountry: null });
});

test('scrub removes emails and phone numbers from free text', () => {
  assert.equal(scrub('Mail me at jo@example.com or call +1 (512) 555-0100 please'), 'Mail me at [removed] or call [removed] please');
  assert.equal(scrub('Too small'), 'Too small');
  assert.equal(scrub(''), null);
});
