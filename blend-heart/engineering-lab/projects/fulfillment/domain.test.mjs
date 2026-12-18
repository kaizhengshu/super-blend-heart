import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rate } from './domain.mjs';
test('base shipping and rounding for additional kilograms', () => {
  assert.equal(rate({ grams: 1000, region: 'local' }).shippingCents, 600);
  assert.equal(rate({ grams: 1001, region: 'remote' }).shippingCents, 1400);
  for (const args of [{}, { grams: 0, region: 'local' }, { grams: 30001, region: 'remote' }, { grams: 200, region: 'invalid' }]) {
    assert.equal(rate(args).code, 'INVALID_SHIPMENT');
  }
});
