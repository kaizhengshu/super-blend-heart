import assert from 'node:assert/strict';
import { test } from 'node:test';
import { quote } from './domain.mjs';

const item = (sku, quantity) => ({ sku, quantity });
const quoteAt = (items, coupon, iso = '2026-10-01T00:00:00Z') => quote({ items, coupon }, Date.parse(iso));

test('server prices and floors cents, normalizes coupon code', () => {
  const actual = quoteAt([{ ...item('mug', 2), price: 10 }], ' save10 ');
  assert.deepEqual(actual, { status: 200, currency: 'CNY', subtotalCents: 5198, discountCents: 519, totalCents: 4679 });
});
test('discount is capped and never changes the pre-discount subtotal', () => {
  assert.deepEqual(quoteAt([item('keyboard', 2)], 'SAVE10'), {
    status: 200, currency: 'CNY', subtotalCents: 25998, discountCents: 1500, totalCents: 24498,
  });
});
test('coupon is optional', () => assert.equal(quoteAt([item('mug', 1)]).totalCents, 2599));
test('minimum, unknown and exact expiry', () => {
  const input = [item('mug', 1)];
  assert.deepEqual(quoteAt(input, 'SAVE10'), { status: 422, code: 'COUPON_MINIMUM', minimumCents: 5000 });
  assert.equal(quoteAt(input, 'constructor').code, 'COUPON_UNKNOWN');
  assert.equal(quoteAt(input, 'SAVE10', '2031-01-01T00:00:00Z').code, 'COUPON_EXPIRED');
});
test('invalid input is rejected with no partial quote', () => {
  assert.equal(quote(null).code, 'INVALID_ITEMS');
  assert.equal(quoteAt(Array(51).fill(item('mug', 1))).code, 'INVALID_ITEMS');
  for (const row of [null, item('toString', 1), item('mug', 0), item('mug', 0.5), item(['mug'], 20)]) {
    assert.equal(quoteAt([row]).code, 'INVALID_ITEM');
  }
  assert.equal(quoteAt([item('mug', 15), item('mug', 6)]).code, 'QUANTITY_LIMIT');
  assert.equal(quoteAt([item('mug', 20)], 10).code, 'INVALID_COUPON');
});
