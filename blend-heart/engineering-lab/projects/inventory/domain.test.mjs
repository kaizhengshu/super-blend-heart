import assert from 'node:assert/strict';
import { test } from 'node:test';
import { availability } from './domain.mjs';
test('availability never includes already reserved stock', () => {
  assert.deepEqual(availability({ onHand: 8, reserved: 3, requested: 6 }), { status: 200, available: 5, canReserve: false });
  assert.equal(availability({ onHand: 8, reserved: 3, requested: 5 }).canReserve, true);
  for (const args of [{}, { onHand: -1, reserved: 0, requested: 1 }, { onHand: 5, reserved: -1, requested: 1 },
    { onHand: 5, reserved: 6, requested: 1 }, { onHand: 5, reserved: 0, requested: 0 }]) {
    assert.equal(availability(args).code, 'INVALID_QUANTITY');
  }
});
