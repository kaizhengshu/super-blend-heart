import { readonly, ref } from "vue";
import { defaultTheme, resolveTheme } from "./core.js";

const key = "bh-ui-theme-v2";
const current = ref(defaultTheme);
const saved = ref(true);

function apply(value) {
  current.value = resolveTheme(value);
  document.documentElement.dataset.bhTheme = current.value;
}

export function initializeThemes() {
  try { apply(localStorage.getItem(key)); }
  catch { apply(defaultTheme); saved.value = false; }
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) apply(event.newValue);
  });
}

function select(value) {
  apply(value);
  try {
    if (current.value === defaultTheme) localStorage.removeItem(key);
    else localStorage.setItem(key, current.value);
    saved.value = true;
  } catch { saved.value = false; }
}

export function useTheme() {
  return { id: readonly(current), saved: readonly(saved), select };
}
