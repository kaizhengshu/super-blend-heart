import test from 'node:test';
import assert from 'node:assert/strict';
import { createBundlePlanner } from './bundle-plan.mjs';

const item = (sku, quantity) => ({ sku, quantity });
const bundle = (sku, ...components) => ({ sku, components });
const stockSkus = ['keyboard', 'mug', 'bearing'];
const original = bundle('desk-kit', item('mug', 2), item('keyboard', 1));
const planner = (...extras) => createBundlePlanner({ componentSkus: stockSkus, bundles: [original, ...extras] });
const failure = (status, message) => ({ status, message });

test('bundle availability is the minimum component quotient rounded down', () => {
  const b = planner(), stock = { keyboard: 5, mug: 7 };
  const remaining = sku => stock[sku];
  assert.equal(b.available('desk-kit', remaining), 3);
  assert.equal(b.available('keyboard', remaining), 5);
  stock.mug = 1;
  assert.equal(b.available('desk-kit', remaining), 0);
  assert.throws(() => b.available('unknown', remaining), failure(404, 'UNKNOWN_SKU'));
  assert.throws(() => b.available('desk-kit', () => undefined), failure(502, 'INVALID_COMPONENT_STOCK'));
  assert.throws(() => b.available('desk-kit', () => -1), failure(502, 'INVALID_COMPONENT_STOCK'));
});

test('same inventory plan aggregates ordinary items and shared components across bundles', () => {
  const b = planner(bundle('gift-kit', item('mug', 1), item('bearing', 3)));
  const input = [item('gift-kit', 1), item('keyboard', 1), item('desk-kit', 2), item('mug', 1)];
  const planned = b.plan(input);
  assert.deepEqual(planned.reservationLines, [item('bearing', 3), item('keyboard', 3), item('mug', 6)]);
  assert.deepEqual(planned.bundleSnapshots, [
    { sku: 'desk-kit', quantity: 2, bomVersion: 1, components: [item('keyboard', 1), item('mug', 2)] },
    { sku: 'gift-kit', quantity: 1, bomVersion: 1, components: [item('bearing', 3), item('mug', 1)] },
  ]);
  assert.deepEqual(b.plan([...input].reverse()), planned);
  assert.deepEqual(b.plan([item('mug', 20), item('desk-kit', 20)]).reservationLines, [item('keyboard', 20), item('mug', 60)]);
});

test('CAS edits new catalog version but cannot rewrite the previous reservation or its BOM', () => {
  const b = planner();
  const before = b.plan([{ ...item('desk-kit', 1), bomVersion: 1 }]);
  const current = b.replace('desk-kit', { expectedVersion: 1, components: [item('bearing', 2)] });
  assert.equal(current.version, 2);
  assert.deepEqual(b.plan([{ ...item('desk-kit', 1), bomVersion: 2 }]).reservationLines, [item('bearing', 2)]);
  assert.deepEqual(before.reservationLines, [item('keyboard', 1), item('mug', 2)]);
  assert.deepEqual(before.bundleSnapshots[0].components, [item('keyboard', 1), item('mug', 2)]);
  assert.throws(() => { before.reservationLines[0].quantity += 1; }, TypeError);
  assert.throws(() => { before.bundleSnapshots[0].components[0].quantity += 1; }, TypeError);
  assert.throws(() => b.plan([{ ...item('desk-kit', 1), bomVersion: 1 }]), failure(409, 'BUNDLE_VERSION_CHANGED'));
  assert.throws(() => b.replace('desk-kit', { expectedVersion: 1, components: [item('keyboard', 1)] }),
    failure(409, 'BUNDLE_VERSION_CHANGED'));
  assert.equal(b.replace('desk-kit', { expectedVersion: 2, components: [item('bearing', 2)] }).version, 2);
});

test('only known physical SKUs may be BOM components; cycles and nested bundles fail before use', () => {
  assert.throws(() => planner(bundle('empty')), failure(422, 'INVALID_BUNDLE_COMPONENTS'));
  assert.throws(() => planner(bundle('nested', item('desk-kit', 1))), failure(422, 'NESTED_BUNDLE_NOT_ALLOWED'));
  assert.throws(() => planner(bundle('a', item('b', 1)), bundle('b', item('a', 1))),
    failure(422, 'NESTED_BUNDLE_NOT_ALLOWED'));
  assert.throws(() => planner(bundle('cycle', item('cycle', 1))), failure(422, 'BUNDLE_CYCLE'));
  assert.throws(() => planner(bundle('missing', item('not-stocked', 1))), failure(422, 'UNKNOWN_BUNDLE_COMPONENT'));
  assert.throws(() => planner(bundle('unsafe', item('../keyboard', 1))), failure(422, 'INVALID_BUNDLE_COMPONENT'));
  assert.throws(() => planner(bundle('duplicate', item('mug', 1), item('mug', 2))), failure(422, 'DUPLICATE_BUNDLE_COMPONENT'));
  assert.throws(() => planner(bundle('mug', item('keyboard', 1))), failure(422, 'INVALID_BUNDLE_SKU'));
});

test('invalid updates leave old version intact; carts cannot provide custom components or oversize ordinary lines', () => {
  const b = planner();
  assert.throws(() => b.replace('desk-kit', { expectedVersion: 1, components: [item('unknown', 1)] }),
    failure(422, 'UNKNOWN_BUNDLE_COMPONENT'));
  assert.equal(b.get('desk-kit').version, 1);
  assert.throws(() => b.plan([{ ...item('desk-kit', 1), components: [item('mug', 1)] }]),
    failure(422, 'INVALID_BUNDLE_CART'));
  assert.throws(() => b.plan([{ ...item('mug', 1), bomVersion: 1 }]), failure(422, 'INVALID_BUNDLE_VERSION'));
  assert.throws(() => b.plan([item('desk-kit', 20), item('desk-kit', 1)]), failure(422, 'BUNDLE_CART_QUANTITY_LIMIT'));
});

test('durable snapshots restore exact current BOM versions without mutating historical orders', () => {
  const b = planner();
  const order = JSON.parse(JSON.stringify(b.plan([{ ...item('desk-kit', 2), bomVersion: 1 }])));
  b.replace('desk-kit', { expectedVersion: 1, components: [item('mug', 1), item('bearing', 2)] });
  const saved = JSON.parse(JSON.stringify(b.snapshot()));
  const recovered = createBundlePlanner({ componentSkus: stockSkus, bundles: [original], snapshot: saved });
  assert.deepEqual(recovered.snapshot(), b.snapshot());
  assert.equal(recovered.get('desk-kit').version, 2);
  assert.throws(() => recovered.replace('desk-kit', { expectedVersion: 1, components: original.components }),
    failure(409, 'BUNDLE_VERSION_CHANGED'));
  assert.deepEqual(recovered.plan([item('desk-kit', 2)]).reservationLines, [item('bearing', 4), item('mug', 2)]);
  assert.deepEqual(order.reservationLines, [item('keyboard', 2), item('mug', 4)]);
  assert.equal(order.bundleSnapshots[0].bomVersion, 1);
  saved.bundles[0].components[0].quantity = 20;
  assert.equal(recovered.get('desk-kit').components[0].quantity, 2);
});

test('restore rejects unknown bundle IDs, changed seed versions, and unauthorized component references', () => {
  const restore = snapshot => createBundlePlanner({ componentSkus: stockSkus, bundles: [original], snapshot });
  assert.throws(() => restore({format: 1, bundles: [{...original, sku: 'foreign', version: 1}]}),
    failure(422, 'INVALID_BUNDLE_SNAPSHOT'));
  assert.throws(() => restore({format: 1, bundles: [{...original, components: [item('keyboard', 2)], version: 1}]}),
    failure(422, 'INVALID_BUNDLE_SNAPSHOT'));
  assert.throws(() => restore({format: 1, bundles: [{...original, components: [item('missing', 1)], version: 2}]}),
    failure(422, 'UNKNOWN_BUNDLE_COMPONENT'));
  assert.throws(() => restore({format: 1, bundles: []}), failure(422, 'INVALID_BUNDLE_SNAPSHOT'));
  assert.throws(() => restore({format: 99, bundles: [{...original, version: 2}]}), failure(422, 'INVALID_BUNDLE_SNAPSHOT'));
});
