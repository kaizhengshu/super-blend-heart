// P05 · a bundle has no inventory of its own. Expand its locked bill of
// materials (BOM) into the same stock units used by ordinary cart items.
const maxQuantity = 20;
const maxComponents = 12;
const skuPattern = /^[a-z0-9][a-z0-9-]{0,63}$/;
const isSku = value => typeof value === 'string' && skuPattern.test(value) &&
  !['constructor', 'prototype', '__proto__'].includes(value);
const isQuantity = value => Number.isSafeInteger(value) && value >= 1 && value <= maxQuantity;
const isVersion = value => Number.isSafeInteger(value) && value >= 1;
const compare = (a, b) => a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : 0;
const record = value => value !== null && typeof value === 'object' &&
  !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const exact = (value, keys) => record(value) && Object.keys(value).every(key => keys.includes(key));
const frozen = values => Object.freeze(values.map(row => Object.freeze(row)));
const error = (status, code, details) => { throw Object.assign(new Error(code), { status, code, ...details }); };
const sameComponents = (a, b) => a.length === b.length && a.every((row, index) =>
  row.sku === b[index].sku && row.quantity === b[index].quantity);

export function createBundlePlanner({ componentSkus = [], bundles = [], snapshot: saved } = {}) {
  if (!Array.isArray(componentSkus) || !componentSkus.length || !componentSkus.every(isSku) ||
      new Set(componentSkus).size !== componentSkus.length || !Array.isArray(bundles))
    error(422, 'INVALID_BUNDLE_CATALOG');

  const stockSkus = new Set(componentSkus), bundleSkus = new Set(), current = new Map();
  // Register all bundle IDs before checking components so declaration order
  // cannot permit a forward reference, nested bundle or indirect cycle.
  for (const row of bundles) {
    if (!exact(row, ['sku', 'components']) || !isSku(row.sku) || stockSkus.has(row.sku) || bundleSkus.has(row.sku))
      error(422, 'INVALID_BUNDLE_SKU');
    bundleSkus.add(row.sku);
  }

  function make(sku, version, components) {
    if (!Array.isArray(components) || !components.length || components.length > maxComponents)
      error(422, 'INVALID_BUNDLE_COMPONENTS');
    const seen = new Set();
    const rows = [];
    for (const line of components) {
      if (!exact(line, ['sku', 'quantity']) || !isSku(line.sku) || !isQuantity(line.quantity))
        error(422, 'INVALID_BUNDLE_COMPONENT');
      if (line.sku === sku) error(422, 'BUNDLE_CYCLE');
      if (bundleSkus.has(line.sku)) error(422, 'NESTED_BUNDLE_NOT_ALLOWED');
      if (!stockSkus.has(line.sku)) error(422, 'UNKNOWN_BUNDLE_COMPONENT');
      if (seen.has(line.sku)) error(422, 'DUPLICATE_BUNDLE_COMPONENT');
      seen.add(line.sku);
      rows.push({ sku: line.sku, quantity: line.quantity });
    }
    return Object.freeze({ sku, version, components: frozen(rows.sort(compare)) });
  }
  for (const row of bundles) current.set(row.sku, make(row.sku, 1, row.components));

  // This is a restart boundary for the service's own durable state, never
  // a way to import a client BOM or bypass the configured stock SKU list.
  if (saved !== undefined) {
    if (!exact(saved, ['format', 'bundles']) || saved.format !== 1 ||
        !Array.isArray(saved.bundles) || saved.bundles.length !== bundleSkus.size)
      error(422, 'INVALID_BUNDLE_SNAPSHOT');
    const restored = new Map();
    for (const row of saved.bundles) {
      if (!exact(row, ['sku', 'version', 'components']) || !bundleSkus.has(row.sku) ||
          !isVersion(row.version) || restored.has(row.sku))
        error(422, 'INVALID_BUNDLE_SNAPSHOT');
      const value = make(row.sku, row.version, row.components);
      if (row.version === 1 && !sameComponents(value.components, current.get(row.sku).components))
        error(422, 'INVALID_BUNDLE_SNAPSHOT');
      restored.set(row.sku, value);
    }
    for (const [sku, value] of restored) current.set(sku, value);
  }

  function snapshot() {
    return Object.freeze({ format: 1, bundles: Object.freeze([...current.values()].sort(compare)) });
  }

  function get(sku) { return current.get(sku) || null; }

  function replace(sku, change) {
    const previous = get(sku);
    if (!previous) error(404, 'UNKNOWN_BUNDLE');
    if (!exact(change, ['expectedVersion', 'components']) || !isVersion(change.expectedVersion))
      error(422, 'INVALID_BUNDLE_VERSION');
    if (change.expectedVersion !== previous.version)
      error(409, 'BUNDLE_VERSION_CHANGED', { version: previous.version });
    if (!isVersion(previous.version + 1)) error(409, 'BUNDLE_VERSION_EXHAUSTED');
    const next = make(sku, previous.version + 1, change.components);
    if (sameComponents(next.components, previous.components)) return previous;
    current.set(sku, next);
    return next;
  }

  function available(sku, stock) {
    if (typeof stock !== 'function') error(500, 'INVALID_COMPONENT_STOCK');
    const bom = get(sku);
    if (!bom && !stockSkus.has(sku)) error(404, 'UNKNOWN_SKU');
    const quantityOf = component => {
      const value = stock(component);
      if (!Number.isSafeInteger(value) || value < 0) error(502, 'INVALID_COMPONENT_STOCK');
      return value;
    };
    return bom ? Math.min(...bom.components.map(row => Math.floor(quantityOf(row.sku) / row.quantity))) : quantityOf(sku);
  }

  function plan(lines) {
    if (!Array.isArray(lines) || !lines.length || lines.length > 20) error(422, 'INVALID_BUNDLE_CART');
    const ordered = new Map(), inventory = new Map(), snapshots = [];
    for (const line of lines) {
      if (!exact(line, ['sku', 'quantity', 'revision', 'bomVersion']) || !isSku(line.sku) || !isQuantity(line.quantity))
        error(422, 'INVALID_BUNDLE_CART');
      const bom = get(line.sku);
      if (!bom && !stockSkus.has(line.sku)) error(404, 'UNKNOWN_SKU');
      if (line.bomVersion !== undefined) {
        if (!bom || !isVersion(line.bomVersion)) error(422, 'INVALID_BUNDLE_VERSION');
        if (line.bomVersion !== bom.version) error(409, 'BUNDLE_VERSION_CHANGED', { sku: line.sku, version: bom.version });
      }
      const prior = ordered.get(line.sku);
      if (prior && prior.revision !== line.revision) error(422, 'CONFLICTING_BUNDLE_CART_LINE');
      const quantity = (prior?.quantity || 0) + line.quantity;
      if (!isQuantity(quantity)) error(422, 'BUNDLE_CART_QUANTITY_LIMIT');
      ordered.set(line.sku, { sku: line.sku, quantity, revision: line.revision, bom });
    }
    const add = (sku, quantity) => {
      const next = (inventory.get(sku) || 0) + quantity;
      if (!Number.isSafeInteger(next)) error(422, 'BUNDLE_CART_QUANTITY_LIMIT');
      inventory.set(sku, next);
    };
    for (const { sku, quantity, bom } of [...ordered.values()].sort(compare)) {
      if (!bom) {
        add(sku, quantity);
        continue;
      }
      snapshots.push({ sku, quantity, bomVersion: bom.version, components: bom.components });
      for (const component of bom.components) add(component.sku, quantity * component.quantity);
    }
    return Object.freeze({
      reservationLines: frozen([...inventory].map(([sku, quantity]) => ({ sku, quantity })).sort(compare)),
      bundleSnapshots: frozen(snapshots),
    });
  }
  return Object.freeze({ get, replace, available, plan, snapshot });
}
