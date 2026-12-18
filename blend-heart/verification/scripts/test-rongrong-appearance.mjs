import assert from 'node:assert/strict';
import fs from 'node:fs';
import { APPEARANCE_STORAGE_KEY, appearanceCatalog, createAppearanceController, resolveAppearance } from '../../bh-web/src/features/personal/appearance.js';

// Only bundled appearances are supported. No user browser storage is touched.
class Storage {
  values = new Map(); fail = false;
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { if (this.fail) throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' }); this.values.set(key, value); }
}
class Surface {
  listeners = new Set();
  addEventListener(type, listener) { assert.equal(type, 'storage'); this.listeners.add(listener); }
  removeEventListener(type, listener) { this.listeners.delete(listener); }
  emit(event) { for (const listener of this.listeners) listener(event); }
}
let checks = 0;
function pass(message) { checks++; console.log(`PASS ${message}`); }
const disposers = [];
function controller(options) { const value = createAppearanceController(options); disposers.push(value); return value; }
const defaultId = controller({ storage: new Storage() }).getState().selectedId;
assert.ok(appearanceCatalog.some(item => item.id === defaultId), 'the current default must remain a registered built-in');

try {
  function verifyCatalogAndAssets() {
    for (const id of ['fox', 'cloud', 'treasure', 'portrait', 'toolbox']) assert.ok(appearanceCatalog.some(item => item.id === id));
    for (const item of appearanceCatalog) {
      assert.ok(['sprite', 'portrait'].includes(item.kind), `${item.id} must use a supported bundled format`);
      assert.ok(/^\/(?:agent|brand)\/[\w-]+\.png$/.test(item.src), `${item.id} must use a bundled asset`);
      const png = fs.readFileSync(new URL(`../../bh-web/public${item.src}`, import.meta.url));
      assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
      const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
      assert.equal(width, height);
      assert.ok(width >= 128);
    }
    assert.ok(fs.existsSync(new URL('../../bh-web/public/agent/rongrong-avatar.png', import.meta.url)));
    assert.ok(fs.existsSync(new URL('../../bh-web/public/brand/rongrong-toolbox.png', import.meta.url)));
    pass('required and additional built-in appearances use bundled PNG atlases without removing original assets');
  }
  {
    const storage = new Storage(), value = controller({ storage });
    assert.equal(value.getState().selectedId, defaultId);
    value.select('portrait'); value.setAnimated(false);
    const restored = controller({ storage });
    assert.equal(restored.getState().selectedId, 'portrait');
    assert.equal(restored.getState().animated, false);
    assert.ok(Object.isFrozen(restored.getState()));
    assert.deepEqual(Object.keys(JSON.parse(storage.getItem(APPEARANCE_STORAGE_KEY))).sort(), ['animated', 'selectedId', 'version']);
    assert.throws(() => value.select('custom'));
    assert.throws(() => value.select('https://example.test/pet.svg'));
    assert.equal(value.getState().selectedId, 'portrait');
    assert.equal(resolveAppearance({ id: 'portrait', src: 'https://example.test/evil.svg' }).src, appearanceCatalog.find(item => item.id === 'portrait').src);
    assert.equal(resolveAppearance({ id: 'custom', src: 'data:image/svg+xml,evil' }).id, defaultId);
    for (const item of appearanceCatalog) assert.equal(resolveAppearance({ id: item.id, src: 'https://example.test/evil.svg' }).src, item.src);
    pass('current built-in default is preserved; selection and animation persist without arbitrary sources');
  }
  {
    const storage = new Storage(); storage.setItem(APPEARANCE_STORAGE_KEY, '{broken');
    const value = controller({ storage });
    assert.equal(value.getState().selectedId, defaultId);
    assert.ok(value.getError());
    value.select('cloud');
    assert.equal(value.getError(), '');
    const denied = controller({ storage: { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } } });
    assert.equal(denied.getState().selectedId, defaultId);
    assert.throws(() => denied.select('treasure'), error => error.code === 'storage_failed');
    assert.equal(denied.getState().selectedId, defaultId);
    pass('corrupt or inaccessible browser storage falls back safely without pretending a save succeeded');
  }
  {
    const storage = new Storage(), value = controller({ storage });
    value.select('toolbox'); value.setAnimated(false);
    const saved = storage.getItem(APPEARANCE_STORAGE_KEY);
    storage.fail = true;
    assert.throws(() => value.select('cloud'), error => error.code === 'storage_failed');
    assert.throws(() => value.setAnimated(true), error => error.code === 'storage_failed');
    assert.equal(value.getState().selectedId, 'toolbox');
    assert.equal(value.getState().animated, false);
    assert.equal(storage.getItem(APPEARANCE_STORAGE_KEY), saved);
    storage.fail = false; value.select('treasure');
    assert.equal(value.getError(), '');
    assert.equal(value.getState().selectedId, 'treasure');
    pass('quota failure preserves selected skin and animation preference until a real save succeeds');
  }
  {
    const storage = new Storage(), surface = new Surface(), value = controller({ storage, eventTarget: surface });
    value.select('treasure');
    let updates = 0;
    const unsubscribe = value.subscribe(() => updates++);
    surface.emit({ key: APPEARANCE_STORAGE_KEY, storageArea: storage, newValue: JSON.stringify({ version: 1, selectedId: 'cloud', animated: false }) });
    assert.equal(value.getState().selectedId, 'cloud');
    assert.equal(value.getState().animated, false);
    surface.emit({ key: APPEARANCE_STORAGE_KEY, storageArea: storage, newValue: '{bad' });
    assert.equal(value.getState().selectedId, 'cloud');
    assert.ok(value.getError());
    const before = updates;
    surface.emit({ key: 'unrelated', storageArea: storage, newValue: null });
    surface.emit({ key: APPEARANCE_STORAGE_KEY, storageArea: new Storage(), newValue: null });
    assert.equal(updates, before);
    surface.emit({ key: null, storageArea: storage, newValue: null });
    assert.equal(value.getState().selectedId, defaultId);
    assert.equal(value.getState().animated, true);
    assert.equal(value.getError(), '');
    unsubscribe(); value.destroy();
    assert.equal(surface.listeners.size, 0);
    pass('cross-tab changes synchronize valid preferences and preserve current state on corruption');
  }
  {
    const storage = new Storage();
    storage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify({ version: 1, selectedId: 'custom', animated: false, custom: { src: 'data:image/png;base64,removed-legacy-image', kind: 'sprite', width: 1024, height: 1024 } }));
    const value = controller({ storage });
    assert.equal(value.getState().selectedId, 'fox');
    assert.equal(Object.hasOwn(value.getState(), 'custom'), false);
    value.select('toolbox');
    const saved = JSON.parse(storage.getItem(APPEARANCE_STORAGE_KEY));
    assert.equal(saved.selectedId, 'toolbox');
    assert.equal(Object.hasOwn(saved, 'custom'), false);
    assert.ok(!storage.getItem(APPEARANCE_STORAGE_KEY).includes('removed-legacy-image'));
    assert.equal(typeof value.setCustom, 'undefined');
    assert.equal(typeof value.removeCustom, 'undefined');
    pass('legacy custom settings fall back to fox and are omitted from newly saved preferences');
  }
  {
    for (const { id } of appearanceCatalog) {
      const storage = new Storage();
      storage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify({ version: 1, selectedId: id, animated: false }));
      const value = controller({ storage });
      assert.equal(value.getState().selectedId, id);
      assert.equal(value.getState().animated, false);
    }
    pass('existing selections and disabled animation survive additional catalog entries and default changes');
  }
  verifyCatalogAndAssets();
  console.log(`ALL PASS (${checks} built-in appearance behavior groups)`);
} finally {
  for (const value of disposers) value.destroy();
}
