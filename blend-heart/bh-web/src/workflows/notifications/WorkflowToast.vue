<script setup>
import { onBeforeUnmount, watch } from "vue";
import { ArrowRight, Bell, Close } from "@element-plus/icons-vue";

const props = defineProps({ rows: { type: Array, required: true } });
const emit = defineEmits(["dismiss", "open"]);
let timer;
function pause() { clearTimeout(timer); }
function resume() {
  pause();
  if (props.rows.length) timer = setTimeout(() => emit("dismiss"), 12000);
}
watch(() => props.rows, resume, { immediate: true });
onBeforeUnmount(pause);
</script>

<template>
  <Teleport to="body">
    <Transition name="slide-notice">
      <aside v-if="rows.length" role="status" aria-label="流程待办" aria-live="polite" aria-atomic="true"
        class="flow-toast" @pointerenter="pause" @pointerleave="resume" @focusin="pause" @focusout="resume"
        @keydown.esc.stop="emit('dismiss')">
        <div class="toast-mark"><Bell aria-hidden="true" /></div>
        <div class="toast-body">
          <span class="toast-type">流程待办</span>
          <h3>{{ rows.length > 1 ? '有 ' + rows.length + ' 条新的流程提醒' : rows[0].heading }}</h3>
          <p>{{ rows.length > 1 ? rows.slice(0, 3).map(row => row.heading).join("、") : rows[0].body }}</p>
          <button type="button" class="toast-open" @click="emit('open', rows)">
            {{ rows.length > 1 ? "查看待办" : rows[0].action }}<ArrowRight aria-hidden="true" />
          </button>
        </div>
        <button type="button" aria-label="关闭提醒" class="toast-close" @click="emit('dismiss')">
          <Close aria-hidden="true" />
        </button>
      </aside>
    </Transition>
  </Teleport>
</template>

<style scoped>
.flow-toast {
  position: fixed; z-index: 1999; bottom: calc(92px + env(safe-area-inset-bottom)); right: clamp(14px, 2vw, 28px);
  width: min(365px, calc(100vw - 28px)); box-sizing: border-box;
  display: flex; align-items: flex-start; gap: 12px; padding: 16px 12px 11px 16px; border-radius: 16px;
  background: var(--bh-surface, white); color: var(--bh-ink, #243340);
  border: 1px solid var(--bh-line, #d3dce2); box-shadow: 0 14px 44px #1f3b4a20, 0 2px 7px #1f3b4a0c;
}
.toast-mark { flex: none; display: grid; place-items: center; width: 36px; height: 36px; border-radius: 11px; color: var(--bh-cyan-deep,#07717e); background: #0e8a9614; }
.toast-mark svg { width: 20px; }
.toast-body { min-width: 0; flex: 1; overflow-wrap: anywhere; }
.toast-type { color: var(--bh-cyan-deep,#07717e); font-size: 12px; font-weight: 600; }
h3, p { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
h3 { margin: 4px 0; font-size: 16px; line-height: 1.45; }
p { margin: 0; font-size: 13px; line-height: 1.6; color: var(--bh-ink-soft,#546476); }
button { display: inline-flex; align-items: center; justify-content: center; gap: 5px; border: 0; border-radius: 7px; padding: 0; min-height: 32px; background: transparent; color: var(--bh-cyan-deep, #07717e); font-size: 13px; font-weight: 600; cursor: pointer; }
button:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
.toast-open { margin-top: 7px; }
.toast-open svg { width: 12px; }
.toast-open:hover { text-decoration: underline; }
.toast-close { margin: -6px -3px 0 0; width: 32px; color: var(--bh-ink-soft, #546476); }
.toast-close svg { width: 16px; }
.toast-close:hover { background: #66788c12; }
@media (prefers-reduced-motion: no-preference) {
  .slide-notice-enter-active, .slide-notice-leave-active { transition: opacity .2s, transform .2s; }
  .slide-notice-enter-from, .slide-notice-leave-to { opacity: 0; transform: translateY(-8px); }
}
</style>
