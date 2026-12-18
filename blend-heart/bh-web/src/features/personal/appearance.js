import { computed, readonly, shallowRef } from "vue";
import { readPreferences, savePreferences } from './preferencesApi.js';

export const APPEARANCE_STORAGE_KEY = "bh-rongrong-appearance-v1";
export const appearanceCatalog = Object.freeze([
  Object.freeze({ id: "sheep-toolbox", name: "宝盒羊融融", description: "捧着一箱好工具，陪你把事情做成", kind: "sprite", src: "/agent/rongrong-toolbox-atlas.png", pixelated: true }),
  Object.freeze({ id: "fox", name: "狐狸融融", description: "熟悉的小狐狸，一直陪着你", kind: "sprite", src: "/agent/rongrong-pet-atlas.png", pixelated: true }),
  Object.freeze({ id: "cloud", name: "云团融融", description: "一朵轻轻飘来的小云团", kind: "sprite", src: "/agent/rongrong-cloud-atlas.png", pixelated: true }),
  Object.freeze({ id: "treasure", name: "宝盒融融", description: "代码和金币，都藏在宝盒里", kind: "sprite", src: "/agent/rongrong-treasure-atlas.png", pixelated: true }),
  Object.freeze({ id: "portrait", name: "最初的融融", description: "最初的熟悉模样，也有了小动作", kind: "sprite", src: "/agent/rongrong-original-atlas.png", pixelated: true }),
  Object.freeze({ id: "toolbox", name: "工具宝盒融融", description: "把趁手的工具，都装进宝盒", kind: "sprite", src: "/agent/rongrong-toolbox-atlas.png", pixelated: true }),
]);
const defaults = () => Object.freeze({ version: 1, selectedId: "sheep-toolbox", animated: true });
const known = (id) => appearanceCatalog.some((item) => item.id === id);
export class AppearanceError extends Error {
  constructor(message, code = "invalid_appearance") { super(message); this.name = "AppearanceError"; this.code = code; }
}
function readStored(raw) {
  if (raw === null || raw === undefined || raw === "") return defaults();
  if (typeof raw !== "string" || raw.length > 4 * 1024 * 1024) throw new AppearanceError("外观配置超过读取上限。");
  let value;
  try { value = JSON.parse(raw); } catch { throw new AppearanceError("外观配置内容无法读取。"); }
  if (!value || value.version !== 1 || typeof value.animated !== "boolean") throw new AppearanceError("外观配置版本无效。");
  // Only allow catalog IDs. Legacy image data is never decoded, rendered, or copied into new state.
  return Object.freeze({ version: 1, selectedId: known(value.selectedId) ? value.selectedId : "fox", animated: value.animated });
}
export function resolveAppearance(value) {
  return appearanceCatalog.find((item) => item.id === (value && typeof value === "object" ? value.id : value)) || appearanceCatalog[0];
}

/** Browser preferences stay separate from personal memories and the backend settings. */
export function createAppearanceController({ storage = null, eventTarget = null } = {}) {
  let state = defaults(), error = "";
  const listeners = new Set();
  const notify = () => { for (const listener of listeners) listener(state, error); };
  try { state = readStored(storage?.getItem(APPEARANCE_STORAGE_KEY)); } catch { error = "外观配置暂时无法读取，先使用默认形象。"; }
  function commit(selectedId, animated) {
    const next = Object.freeze({ version: 1, selectedId, animated });
    try {
      if (!storage) throw new Error("storage_unavailable");
      storage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(next));
    } catch (cause) {
      error = cause?.name === "QuotaExceededError" || cause?.code === 22 || cause?.code === 1014 ? "浏览器存储空间不足，当前形象已保留。请释放空间后重试。" : "浏览器未能保存外观，当前形象已保留。请检查本地存储权限。";
      notify();
      throw new AppearanceError(error, "storage_failed");
    }
    state = next; error = ""; notify();
    return state;
  }
  function onStorage(event) {
    if (event.key !== APPEARANCE_STORAGE_KEY && event.key !== null || event.storageArea && event.storageArea !== storage) return;
    try { state = readStored(event.newValue); error = ""; }
    catch { error = "其他页面的外观配置无效，已保留当前形象。"; }
    notify();
  }
  eventTarget?.addEventListener("storage", onStorage);
  return {
    getState: () => state, getError: () => error,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    select(id) {
      if (!known(id)) throw new AppearanceError("这个形象暂时不可用。");
      return commit(id, state.animated);
    },
    setAnimated(animated) {
      if (typeof animated !== "boolean") throw new AppearanceError("动画偏好须为开或关。");
      return commit(state.selectedId, animated);
    },
    clearError() { error = ""; notify(); },
    destroy() { eventTarget?.removeEventListener("storage", onStorage); listeners.clear(); },
  };
}

let cachedPreference = null;
const browserStorage = { getItem: () => cachedPreference, setItem: (_key,value) => { cachedPreference = value; } };
const shared = createAppearanceController({ storage: browserStorage });
const appearanceState = shallowRef(shared.getState());
const appearanceError = shallowRef(shared.getError());
shared.subscribe((state, error) => { appearanceState.value = state; appearanceError.value = error; });
let revision = 0;
async function syncPreferences() {
  const expected = revision;
  try {
    const result = await readPreferences();
    if (expected !== revision) return;
    let appearance = result.appearance;
    if (!appearance) {
      const legacy = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
      if (legacy) {
        appearance = readStored(legacy);
        await savePreferences({appearance});
        window.localStorage.removeItem(APPEARANCE_STORAGE_KEY);
      }
    }
    if (appearance) { const value = readStored(JSON.stringify(appearance)); shared.select(value.selectedId); shared.setAnimated(value.animated); }
  } catch (error) { appearanceError.value = error.message; }
}
if (typeof window !== 'undefined') {
  void syncPreferences();
  window.addEventListener('focus', () => void syncPreferences());
  setInterval(() => { if (!document.hidden) void syncPreferences(); },15000);
}
let saving = Promise.resolve();
function persistAppearance(patch) {
  revision++;
  const operation = saving.catch(()=>{}).then(async()=>{
    const next = {...shared.getState(),...patch};
    await savePreferences({appearance:next});
    shared.select(next.selectedId); shared.setAnimated(next.animated);
  });
  saving = operation;
  return operation;
}
export function useRongrongAppearance() {
  return {
    state: readonly(appearanceState), error: readonly(appearanceError),
    selected: computed(() => resolveAppearance(appearanceState.value.selectedId)),
    animated: computed(() => appearanceState.value.animated),
    select: (id) => persistAppearance({selectedId:id}), setAnimated: (value) => persistAppearance({animated:value}), clearError: () => shared.clearError(),
  };
}
