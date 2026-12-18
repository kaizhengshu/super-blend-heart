<script setup>
import { ref } from "vue";
import { Monitor } from "@element-plus/icons-vue";
import { desktop, permission, toggleDesktop } from "./desktop.js";

const requesting = ref(false);
async function toggle() {
  requesting.value = true;
  try { await toggleDesktop(); }
  finally { requesting.value = false; }
}
</script>

<template>
  <div class="desktop-reminder">
    <button v-if="permission === 'default' || permission === 'granted'" role="switch" type="button"
      :disabled="requesting" :aria-checked="desktop" aria-label="桌面提醒"
      title="当 BH 在后台时，通过浏览器提醒你有新流程待办" @click="toggle">
      <Monitor aria-hidden="true" />桌面提醒<i aria-hidden="true" />
    </button>
    <span v-else-if="permission === 'denied'" title="可在浏览器的网站权限中重新允许通知">桌面提醒已被浏览器阻止</span>
    <span v-else>当前浏览器仅支持网页提醒</span>
  </div>
</template>

<style scoped>
.desktop-reminder { font-size: 12px; color: var(--bh-ink-soft); }
button { display: inline-flex; align-items: center; gap: 7px; color: inherit; padding: 4px 0; min-height: 34px; cursor: pointer; background: none; border: 0; font: inherit; }
button:is(:hover,:focus-visible) { color: var(--bh-cyan-deep); }
button:focus-visible { outline: 2px solid var(--bh-cyan-deep); outline-offset: 3px; }
button:disabled { cursor: wait; }
svg { width: 16px; height: 16px; }
i { height: 18px; width: 32px; display: flex; align-items: center; border-radius: 99px; background: #85919b; }
i::after { content: ""; width: 12px; height: 12px; border-radius: 50%; margin-left: 3px; background: white; }
[aria-checked=true] i { background: var(--bh-cyan-deep); }
[aria-checked=true] i::after { transform: translateX(14px); }
@media (prefers-reduced-motion: no-preference) { i::after { transition: transform .18s; } }
</style>
